// Herbal Holland Rewards membership: phone OTP sign-in, adult-only enrolment, consent ledger,
// age verification and the SAHPRA patient register.
import { createHmac } from "node:crypto";
import { db, tx } from "./db";
import { send } from "./messaging";
import { APP_URL } from "./invoices";
import { addPoints } from "./loyalty";
import { assignFounding } from "./launch";
import { getSettings } from "./settings";
import { audit, type Actor } from "./audit";
import { nextNumber, shortCode } from "./counters";
import { checkCodeSentTo, issueCode, OtpLimitError, reviewLogin } from "./otp";
import { graphConfigured } from "./graph-mail";
import { count, hit } from "./throttle";
import { ageOn, checkSaId, normalisePhone } from "@/lib/sa";
import type { AgeCheck, MsgChannel } from "@/generated/prisma/client";
import { DEALS_QUESTION, TERMS_VERSION } from "@/lib/terms";
import { interestsFrom } from "@/lib/rfm";
import { isEmail } from "@/lib/email";
import { appSecret } from "./secret";

export class CustomerError extends Error {}

/** Why a sign-in code didn't work (members and trade buyers alike). */
export const CODE_PROBLEM = { wrong: "That code isn't right", expired: "That code has expired. Request a new one", locked: "Too many wrong codes. Try again in an hour" } as const;

const idHash = (id: string) => createHmac("sha256", appSecret()).update(id).digest("hex");

/**
 * Sends a sign-in code: by SMS, or by email when asked (`email`). The number stays the member's identity, so an email
 * code goes only to a new number's own address or to the email already on the member's account, never to an address
 * someone types for a number that isn't theirs. Requests pass the requester's IP (clientIpFrom) for the per-connection
 * limit (src/server/otp.ts).
 */
export async function requestOtp(raw: string, opts?: { ip: string | null; email?: string | null }) {
  const phone = normalisePhone(raw);
  if (!phone) throw new CustomerError("Enter a valid South African mobile number");
  const email = opts?.email?.trim().toLowerCase() || null;
  if (email) {
    if (!isEmail(email)) throw new CustomerError("That email address doesn't look right");
    if (!graphConfigured() && process.env.DEMO_MODE !== "true") throw new CustomerError("Codes by email aren't available right now. Get your code by SMS");
    const member = await db.customer.findUnique({ where: { phone }, select: { email: true, emailVerifiedAt: true } });
    // Only an email that once received this member's code can carry another: an address typed into the profile hasn't.
    if (member && !(member.email === email && member.emailVerifiedAt)) throw new CustomerError(!member.email ? "There's no email on your account yet. Get your code by SMS" : member.email === email ? "That email isn't confirmed yet, so this time get your code by SMS" : "That isn't the email you joined with. Use that one, or get your code by SMS");
  }
  const code = await issueCode({ phone }, { ip: opts?.ip ?? null, sentTo: email }).catch((e) => {
    throw e instanceof OtpLimitError ? new CustomerError(e.message) : e;
  });
  if (!code) throw new CustomerError("Too many codes requested. Try again in 10 minutes");
  // Short and plain on purpose: South African networks silently dropped a longer wording ("sign-in code… don't share it",
  // with the browser-autofill line), while this one is delivered.
  const text = (c: string) => `Herbal Holland: ${c} is your code. Valid 10 minutes.`;
  if (!email && reviewLogin()?.phone === phone) return { phone, email: undefined, demoCode: undefined }; // the Play reviewer's number: no text
  const sent = email
    ? await send({ channel: "EMAIL", to: email, subject: "Your Herbal Holland sign-in code", body: `${text(code)}\n\nIf you didn't ask for a code, you can ignore this email.`, logBody: text("••••••"), kind: "TRANSACTIONAL" })
    : await send({ channel: "SMS", to: phone, body: text(code), logBody: text("••••••"), kind: "TRANSACTIONAL" });
  if (sent.status === "FAILED") throw new CustomerError("We couldn't send your code just now. Please try again in a minute");
  return { phone, email: email ?? undefined, demoCode: process.env.DEMO_MODE === "true" ? code : undefined };
}

/** The welcome to a new member who gave an email: their card, the app, and what to do first. */
export async function sendWelcome(c: { id: string; firstName: string; email: string | null; memberNo: string; referralCode: string; consentEmail: boolean }) {
  if (!c.email) return;
  const url = APP_URL();
  const { loyalty } = await getSettings();
  const invite = `${url}/club/join?ref=${c.referralCode}`;
  // The first thing a new member can do for us and for themselves: bring the people they'd shop with. It's a promotion,
  // so only for a member who said yes to email marketing; the welcome itself stays transactional for everyone.
  const share = !c.consentEmail
    ? null
    : `Bring your people: when a friend (18+) joins with your link and makes their first purchase, you each get ${loyalty.referralBonus} points. Your link: ${invite}`;
  await send({
    channel: "EMAIL", to: c.email, customerId: c.id, kind: "TRANSACTIONAL",
    subject: `Welcome to Herbal Holland Rewards, ${c.firstName}`,
    body: [
      `Hi ${c.firstName},`,
      `You're in. Your member number is ${c.memberNo}, and your card is ready at ${url}/club. Show it in any store to earn points on every purchase.`,
      `Keep it on your phone: open ${url}/club, then add Herbal Holland to your Home Screen (on iPhone, Share → Add to Home Screen; on newer iPhones Share is under ⋯ at the bottom of Safari). You can switch on notifications there too, so you hear about drops and events first.`,
      ...(share ? [share] : []),
      `Sign in any time with your mobile number: we send a one-time code, no password to remember.`,
      `See you in store.`,
    ].join("\n\n"),
  });
}

/**
 * Checks the code; `sentTo` is the email it went to (null: SMS). A code to the phone itself proves the number: a member
 * whose number was never proved (joined by email code) is claimed by whoever holds the phone, and the email that joined
 * it is dropped, so a number registered through someone else's inbox comes back to its owner (without the joiner's
 * name, date of birth, ID or age check when the account has never bought anything).
 */
export async function verifyOtp(raw: string, code: string) {
  const phone = normalisePhone(raw);
  if (!phone) throw new CustomerError("Invalid phone number");
  const { result, sentTo } = await checkCodeSentTo({ phone }, code);
  if (result !== "ok") throw new CustomerError(CODE_PROBLEM[result]);
  let customer = await db.customer.findUnique({ where: { phone } });
  if (customer && !sentTo && !customer.phoneVerifiedAt) {
    // With no purchases the profile is only what the joiner typed: their name, date of birth, ID and age check go too,
    // so the number's owner starts clean (and proves their own age). An account that has bought keeps its records;
    // consent records are never touched.
    const bought = (await db.sale.count({ where: { customerId: customer.id } })) + (await db.order.count({ where: { customerId: customer.id } })) > 0;
    const profile = bought ? {} : { firstName: "Member", lastName: null, dob: null, idHash: null, idLast4: null, ageCheck: "NONE" as const, ageVerifiedAt: null };
    customer = await db.customer.update({ where: { id: customer.id }, data: { phoneVerifiedAt: new Date(), email: null, emailVerifiedAt: null, passwordHash: null, ...profile } });
    // Whoever joined this number through their own inbox keeps nothing: no password, no fingerprint, no open session.
    await db.passkey.deleteMany({ where: { customerId: customer.id } });
    await db.session.deleteMany({ where: { customerId: customer.id } });
    await audit(db, { type: "CUSTOMER", id: customer.id, name: customer.firstName }, "customer.phone_claimed", { entity: "Customer", entityId: customer.id, data: { droppedEmail: true, clearedProfile: !bought } });
  }
  return { phone, customer, sentTo };
}

// ── Someone else's ID number or email ──────────────────────────────────────────
// "That ID number is already linked to a member" tells whoever typed it something about another person, so online it
// is rationed: three a day per phone being joined or per signed-in member, then nothing more can be checked that way
// (staff in a store can still help). Every collision is audited.
const COLLISIONS_PER_DAY = 3;
const DAY_MS = 86_400_000;
export const COLLISION_REFUSED = "We can't check that right now. Try again tomorrow, or visit a store with your ID";

/** An ID number already linked to another member (a CustomerError, so staff screens show it as before). */
export class CollisionError extends CustomerError {}

/** Whether this phone (joining) or member (signed in) has used up today's collisions. */
export const collisionsUsedUp = async (key: string) => (await count(`collision:${key}`, DAY_MS)) >= COLLISIONS_PER_DAY;

/** Records a collision for `key` ("phone:+27…" or "member:<id>"); false when it's over today's limit. */
export async function noteCollision(key: string, actor: Actor, field: "idNumber" | "email") {
  const allowed = await hit(`collision:${key}`, COLLISIONS_PER_DAY, DAY_MS);
  await audit(db, actor, "member.collision", { ...(actor.id && { entity: "Customer", entityId: actor.id }), data: { field, by: key, refused: !allowed } });
  return allowed;
}

export type NewCustomer = {
  phone: string;
  firstName: string;
  lastName?: string;
  email?: string;
  idNumber?: string;
  dob?: Date;
  homeStoreId?: string | null;
  referralCode?: string;
  consents: Partial<Record<MsgChannel, boolean>>;
  source: string;
  joinedVia?: string | null; // raw ?src= tag; normalised by joinTag
  termsAccepted: boolean; // accepted the membership terms (TERMS_VERSION); required to join
  interests?: string[]; // what they told us they're into (INTERESTS keys), for relevant deals
  /** The email the join code went to, when it went by email: that address is proven, the phone isn't yet. */
  codeSentTo?: string | null;
  consentWording?: string; // what they were asked, for the consent ledger (default: the online wording)
  ageCheck?: AgeCheck; // e.g. ID_SIGHTED when a member advisor checked a passport in store
};

/** A join-link tag (`/club/join?src=flyer-hillcrest`): lowercase letters, digits and dashes, up to 40 characters. */
export const joinTag = (raw?: string | null) => {
  const t = raw?.trim().toLowerCase() ?? "";
  return /^[a-z0-9][a-z0-9-]{0,39}$/.test(t) ? t : null;
};

export async function createCustomer(a: NewCustomer, actor: Actor) {
  const settings = await getSettings();
  if (!a.termsAccepted) throw new CustomerError("Membership needs the member to accept the membership terms");
  const phone = normalisePhone(a.phone);
  if (!phone) throw new CustomerError("Enter a valid South African mobile number");
  if (await db.customer.findUnique({ where: { phone } })) throw new CustomerError("That number is already a member");

  let dob = a.dob ?? null;
  let ageCheck: AgeCheck = a.ageCheck ?? "NONE";
  let hash: string | null = null;
  let last4: string | null = null;
  if (a.idNumber) {
    const id = checkSaId(a.idNumber);
    if (!id.valid) throw new CustomerError(id.reason);
    dob = id.dob;
    hash = idHash(a.idNumber.replace(/\s/g, ""));
    last4 = a.idNumber.slice(-4);
    if (ageCheck === "NONE") ageCheck = "ID_NUMBER";
    if (await db.customer.findUnique({ where: { idHash: hash } })) throw new CollisionError("That ID number is already linked to a member");
  }
  if (dob && isNaN(+dob)) throw new CustomerError("Enter a valid date of birth");
  if (dob && ageOn(dob) > 120) throw new CustomerError("Check the year of birth");
  if (dob && ageOn(dob) < settings.compliance.minAge) throw new CustomerError(`Herbal Holland Rewards is for adults ${settings.compliance.minAge}+`);

  const referrer = a.referralCode ? await db.customer.findUnique({ where: { referralCode: a.referralCode.trim().toUpperCase() } }) : null;
  const channels: MsgChannel[] = ["WHATSAPP", "SMS", "EMAIL", "PUSH"];

  const made = await tx(async (t) => {
    const n = await nextNumber(t, "MEMBER");
    const c = await t.customer.create({
      data: {
        memberNo: `HH${String(100000 + n).padStart(7, "0")}`,
        phone,
        email: a.email?.trim().toLowerCase() || null,
        phoneVerifiedAt: a.codeSentTo ? null : new Date(),
        emailVerifiedAt: a.codeSentTo && a.codeSentTo === a.email?.trim().toLowerCase() ? new Date() : null,
        firstName: a.firstName.trim(),
        lastName: a.lastName?.trim() || null,
        dob,
        idHash: hash,
        idLast4: last4,
        ageCheck,
        ageVerifiedAt: ageCheck === "NONE" ? null : new Date(),
        homeStoreId: a.homeStoreId ?? null,
        referralCode: `${a.firstName.trim().slice(0, 4).toUpperCase().replace(/[^A-Z]/g, "X")}${shortCode(4)}`,
        referredById: referrer?.id ?? null,
        consentWhatsapp: !!a.consents.WHATSAPP,
        consentSms: !!a.consents.SMS,
        consentEmail: !!a.consents.EMAIL,
        consentPush: !!a.consents.PUSH,
        consentAt: new Date(),
        source: a.source,
        joinedVia: joinTag(a.joinedVia),
        termsVersion: TERMS_VERSION,
        interests: interestsFrom(a.interests ?? []),
        termsAcceptedAt: new Date(),
      },
    });
    await t.consentEvent.createMany({
      data: channels.map((ch) => ({ customerId: c.id, channel: ch, granted: !!a.consents[ch], source: a.source, wording: a.consentWording ?? CONSENT_WORDING })),
    });
    if (settings.loyalty.signupBonus) await addPoints(t, { customerId: c.id, points: settings.loyalty.signupBonus, kind: "SIGNUP", note: "Welcome to Herbal Holland Rewards" });
    await audit(t, actor, "customer.create", { storeId: a.homeStoreId, entity: "Customer", entityId: c.id, data: { source: a.source, ageCheck, termsVersion: TERMS_VERSION } });
    return c;
  });
  // The founding card is theirs as they join. A failure here never fails the join: the 15 minute job catches up.
  try {
    if ((await assignFounding()).assigned) return await db.customer.findUniqueOrThrow({ where: { id: made.id } });
  } catch (e) {
    console.error("founding number", e);
  }
  return made;
}

/** Recorded for members who join in store: staff ask DEALS_QUESTION and record the answer. */
export const STORE_CONSENT_WORDING = `Asked in store: “${DEALS_QUESTION}”`;

export const CONSENT_WORDING =
  "I'd like to hear from Herbal Holland about drops, offers and events on the channels I've ticked. I can opt out at any time by replying STOP or in my Herbal Holland Rewards settings.";

export async function setConsent(customerId: string, channel: MsgChannel, granted: boolean, source: string) {
  const field = ({ WHATSAPP: "consentWhatsapp", SMS: "consentSms", EMAIL: "consentEmail", PUSH: "consentPush" } as const)[channel];
  await db.$transaction([
    db.customer.update({ where: { id: customerId }, data: { [field]: granted, consentAt: new Date() } }),
    db.consentEvent.create({ data: { customerId, channel, granted, source, wording: granted ? CONSENT_WORDING : "Opted out" } }),
  ]);
}

/** Records an age check. ID_NUMBER validates format + checksum only; VERIFIED needs a live provider (VerifyNow / Smile ID). */
export async function recordAgeCheck(customerId: string, method: AgeCheck, actor: Actor, idNumber?: string) {
  const settings = await getSettings();
  let dob: Date | undefined;
  if (idNumber) {
    const id = checkSaId(idNumber);
    if (!id.valid) throw new CustomerError(id.reason);
    dob = id.dob;
    if (ageOn(dob) < settings.compliance.minAge) throw new CustomerError(`Members must be ${settings.compliance.minAge} or older`);
  }
  const c = await db.customer.update({
    where: { id: customerId },
    data: {
      ageCheck: method,
      ageVerifiedAt: new Date(),
      ...(dob && { dob, idHash: idHash(idNumber!.replace(/\s/g, "")), idLast4: idNumber!.slice(-4) }),
    },
  });
  await audit(db, actor, "customer.age_check", { entity: "Customer", entityId: customerId, data: { method } });
  return c;
}

export async function addPatientAuthorisation(
  customerId: string,
  a: { authNumber: string; prescriber: string; prescriberRegNo: string; scope: string; monthlyLimitGrams: number; validFrom: Date; validTo: Date; documentRef?: string },
  actor: Actor,
) {
  if (a.validTo <= a.validFrom) throw new CustomerError("Authorisation end date must be after the start date");
  const auth = await db.patientAuth.create({ data: { customerId, ...a, verifiedById: actor.id ?? null } });
  await audit(db, actor, "patient.authorisation_add", { entity: "PatientAuth", entityId: auth.id, data: { authNumber: a.authNumber } });
  return auth;
}
