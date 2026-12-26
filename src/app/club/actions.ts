"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { PushSub, isAppToken } from "@/lib/push-sub";
import { db } from "@/server/db";
import { cookies } from "next/headers";
import { COOKIE, getCustomer, getStaff, sha256, verifySecret } from "@/server/auth";
import { hit } from "@/server/throttle";
import { audit } from "@/server/audit";
import { actorOf } from "@/server/hq/guard";
import { INSIGHT_ROLES } from "@/server/insights";
import { COLLISION_REFUSED, collisionsUsedUp, noteCollision, setConsent } from "@/server/customers";
import { saveAppToken, savePushSubscription, vapidPublicKey } from "@/server/push";
import type { MsgChannel } from "@/generated/prisma/client";
import { HOME_STORE_STATUSES } from "@/server/shop/context";
import { isEmail } from "@/lib/email";
import { passwordProblem } from "@/lib/password";
import { hashSecret } from "@/server/crypto";
import { sealMember } from "@/lib/partner-token";
import { partnerKey, recordLink, shareWording } from "@/server/partners";

const CHANNELS: MsgChannel[] = ["WHATSAPP", "SMS", "EMAIL", "PUSH"];

// `values` echoes what was submitted: React resets the form after the action, so the member's input survives an error.
export type ProfileState = { ok?: boolean; error?: string; fields?: Partial<Record<"firstName" | "email" | "homeStoreId", string>>; values?: Record<"firstName" | "lastName" | "email" | "homeStoreId", string> };

/**
 * Keeps the Sales and Members tabs on this card after the staff sign-in ends. Owners and HQ aren't on a store's team
 * page, so they link their own card here, signed in both ways on the one phone. The figures still ask for a staff login.
 */
export async function linkOwnerCard() {
  const [c, staff] = await Promise.all([getCustomer(), getStaff()]);
  if (!c || !staff || !INSIGHT_ROLES.includes(staff.role) || staff.memberId) return;
  if (await db.user.findUnique({ where: { memberId: c.id }, select: { id: true } })) return;
  await db.user.update({ where: { id: staff.id }, data: { memberId: c.id } });
  await audit(db, actorOf(staff), "staff.member_link", { entity: "User", entityId: staff.id, data: { name: staff.name, memberNo: c.memberNo, before: null } });
  refresh();
}

export async function updateProfile(_: ProfileState, form: FormData): Promise<ProfileState> {
  const c = await getCustomer();
  if (!c) return { error: "Please sign in again" };
  const firstName = String(form.get("firstName") ?? "").trim();
  const lastName = String(form.get("lastName") ?? "").trim();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const homeStoreId = String(form.get("homeStoreId") ?? "");
  const fields: ProfileState["fields"] = {};
  if (!firstName || firstName.length > 60) fields.firstName = "Tell us your first name";
  if (email && !isEmail(email)) fields.email = "That email address doesn't look right";
  const store = homeStoreId ? await db.store.findFirst({ where: { id: homeStoreId, kind: "RETAIL", status: { in: HOME_STORE_STATUSES } }, select: { id: true } }) : null;
  if (!store) fields.homeStoreId = "Choose your home store";
  const values = { firstName, lastName, email, homeStoreId };
  if (Object.keys(fields).length) return { fields, values };
  // "Already linked to another member" says who's a member: a few a day, then nothing more is checked (customers.ts).
  const emailChanging = !!email && email !== (c.email ?? "");
  if (emailChanging && (await collisionsUsedUp(`member:${c.id}`))) return { fields: { email: COLLISION_REFUSED }, values };
  try {
    await db.customer.update({ where: { id: c.id }, data: { firstName, lastName: lastName || null, email: email || null, ...(emailChanging || !email ? { emailVerifiedAt: null } : {}), homeStoreId: store!.id } });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") {
      const allowed = await noteCollision(`member:${c.id}`, { type: "CUSTOMER", id: c.id, name: c.firstName }, "email");
      return { fields: { email: allowed ? "That email is already linked to another member" : COLLISION_REFUSED }, values };
    }
    throw e;
  }
  // Without an email address there is nowhere to send email marketing: withdraw that consent too.
  if (!email && c.consentEmail) await setConsent(c.id, "EMAIL", false, "CLUB_APP");
  await audit(db, { type: "CUSTOMER", id: c.id, name: firstName }, "customer.update_profile", {
    entity: "Customer", entityId: c.id, data: { emailChanged: (c.email ?? "") !== email, homeStoreChanged: c.homeStoreId !== store!.id },
  });
  refresh();
  return { ok: true };
}

export type PasswordState = { ok?: "set" | "removed"; error?: string };

const CODE_PROOF_MS = 10 * 60_000;

/** Whether this session began in the last 10 minutes with a one-time code (not a password or passkey): proof enough to replace a forgotten password. */
async function justSignedInByCode(customerId: string, sessionId: string) {
  const since = new Date(Date.now() - CODE_PROOF_MS);
  const s = await db.session.findFirst({ where: { id: sessionId, customerId, createdAt: { gte: since } }, select: { createdAt: true } });
  if (!s) return false;
  const last = await db.auditLog.findFirst({ where: { action: "customer.sign_in", entityId: customerId }, orderBy: { at: "desc" }, select: { at: true, data: true } });
  const how = (last?.data ?? {}) as { by?: string; passkey?: boolean };
  return !!last && last.at >= since && how.by !== "password" && !how.passkey;
}

/**
 * Sets, changes or removes the member's password (sign-in with mobile or email + password). Changing or removing one
 * needs the current password (eight wrong tries in 15 minutes pause it), or a sign-in by one-time code in the last 10
 * minutes, which is how a forgotten password is replaced. A change signs the member out everywhere else.
 */
export async function setPassword(_: PasswordState, form: FormData): Promise<PasswordState> {
  const c = await getCustomer();
  if (!c) return { error: "Please sign in again" };
  const sessionId = sha256((await cookies()).get(COOKIE.customer)?.value ?? "");
  if (c.passwordHash && !(await justSignedInByCode(c.id, sessionId))) {
    const current = String(form.get("current") ?? "");
    if (!current) return { error: "Enter your current password. Forgot it? Sign out, sign in with a code, then change it here within 10 minutes" };
    if (!(await hit(`member-pw-current:${c.id}`, 8, 15 * 60_000))) return { error: "Too many tries. Wait 15 minutes, or sign out and sign in with a code" };
    if (!(await verifySecret(current, c.passwordHash))) return { error: "That isn't your current password" };
  }
  const signOutElsewhere = () => db.session.deleteMany({ where: { customerId: c.id, id: { not: sessionId } } });
  if (form.get("remove") === "1") {
    await db.customer.update({ where: { id: c.id }, data: { passwordHash: null } });
    await signOutElsewhere();
    await audit(db, { type: "CUSTOMER", id: c.id, name: c.firstName }, "customer.password_removed", { entity: "Customer", entityId: c.id });
    refresh();
    return { ok: "removed" };
  }
  const password = String(form.get("password") ?? "");
  const problem = passwordProblem(password, { email: c.email ?? undefined, name: [c.firstName, c.lastName].filter(Boolean).join(" ") });
  if (problem) return { error: problem };
  await db.customer.update({ where: { id: c.id }, data: { passwordHash: await hashSecret(password) } });
  if (c.passwordHash) await signOutElsewhere();
  await audit(db, { type: "CUSTOMER", id: c.id, name: c.firstName }, "customer.password_set", { entity: "Customer", entityId: c.id, data: { changed: !!c.passwordHash } });
  refresh();
  return { ok: "set" };
}

/** POPIA s69: every change is written to the consent ledger with the wording shown. */
export async function setChannelConsent(channel: MsgChannel, granted: boolean): Promise<{ error?: string }> {
  const c = await getCustomer();
  if (!c) return { error: "Please sign in again" };
  if (!CHANNELS.includes(channel)) return { error: "Unknown channel" };
  if (channel === "EMAIL" && granted && !c.email) return { error: "Add an email address to your profile first" };
  await setConsent(c.id, channel, granted, "CLUB_APP");
  refresh();
  return {};
}

// ── App notifications (Web Push) ─────────────────────────────────────────────
/** Saves this device's subscription and records consent to app notifications (POPIA ledger). */
export async function enablePush(sub: unknown): Promise<{ error?: string }> {
  const c = await getCustomer();
  if (!c) return { error: "Please sign in again" };
  if (!vapidPublicKey()) return { error: "App notifications aren't available yet" };
  const p = PushSub.safeParse(sub);
  if (!p.success) return { error: "Your browser didn't send a complete subscription. Please try again." };
  await savePushSubscription(c.id, p.data);
  await setConsent(c.id, "PUSH", true, "CLUB_APP");
  refresh();
  return {};
}

/** The phone app: saves this phone's token and records consent, as enablePush does for a browser. */
export async function enableAppPush(token: string): Promise<{ error?: string }> {
  const c = await getCustomer();
  if (!c) return { error: "Please sign in again" };
  if (typeof token !== "string" || !isAppToken(token)) return { error: "Your phone didn't send its notification address. Please try again." };
  await saveAppToken(c.id, token);
  await setConsent(c.id, "PUSH", true, "CLUB_APP");
  refresh();
  return {};
}

/** Whether this phone's token is saved for the signed-in member (the phone app's switch reads it). */
export async function appPushOn(token: string): Promise<boolean> {
  const c = await getCustomer();
  return !!c && typeof token === "string" && isAppToken(token) && !!(await db.pushSubscription.count({ where: { customerId: c.id, endpoint: token } }));
}

/** Turns notifications off: forgets this device's subscription and withdraws app-notification consent. */
export async function disablePush(endpoint: string | null): Promise<{ error?: string }> {
  const c = await getCustomer();
  if (!c) return { error: "Please sign in again" };
  if (endpoint) await db.pushSubscription.deleteMany({ where: { customerId: c.id, endpoint: String(endpoint).slice(0, 1000) } });
  await setConsent(c.id, "PUSH", false, "CLUB_APP");
  refresh();
  return {};
}

// ── My Deals (POPIA s11(3): members may object to personalised offers) ───────
export async function setPersonalisedOffers(on: boolean): Promise<{ error?: string }> {
  const c = await getCustomer();
  if (!c) return { error: "Please sign in again" };
  await db.customer.update({ where: { id: c.id }, data: { personalisedOffers: !!on } });
  await audit(db, { type: "CUSTOMER", id: c.id, name: c.firstName }, "customer.personalised_offers", { entity: "Customer", entityId: c.id, data: { on: !!on } });
  refresh();
  return {};
}

/** The member's own tap: records what they agreed to and carries them to the partner's join page, details sealed. */
export async function shareWithPartner(partnerId: string) {
  const c = await getCustomer();
  if (!c) redirect("/club/join?next=/club/partners");
  const p = await db.partnerBrand.findFirst({ where: { id: partnerId, active: true, joinUrl: { not: null } } });
  if (!p?.joinUrl) return refresh();
  await recordLink(c, p, "OUT", { wording: shareWording(p.name) });
  const token = sealMember({ firstName: c.firstName, lastName: c.lastName ?? undefined, phone: c.phone, email: c.email ?? undefined, externalId: c.memberNo }, partnerKey(p), Math.floor(Date.now() / 1000) + 3600);
  const url = new URL(p.joinUrl);
  url.searchParams.set("t", token);
  redirect(url.toString());
}

/** Stops future sharing. What the partner already has stays with them, and the page says so. */
export async function stopSharing(partnerId: string) {
  const c = await getCustomer();
  if (!c) redirect("/club/join?next=/club/partners");
  const r = await db.partnerLink.updateMany({ where: { customerId: c.id, partnerId, direction: "OUT", revokedAt: null }, data: { revokedAt: new Date() } });
  if (r.count) await audit(db, { type: "CUSTOMER", id: c.id, name: c.firstName }, "partner.revoke", { entity: "PartnerBrand", entityId: partnerId });
  refresh();
}
