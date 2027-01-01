"use server";
// Storefront server actions shared across pages: age gate, preferred store, the bag,
// promo codes and the phone-OTP sign-in / one-step registration flow.
import { getSettings } from "@/server/settings";
import { canBuyOnline, PHASE_CLOSED } from "@/lib/launch-phase";
import { cookies, headers } from "next/headers";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { endSession, getCustomer, startSession } from "@/server/auth";
import { hashSecret, needsRehash, NO_HASH, verifySecret } from "@/server/crypto";
import { IP_LOCKED, ipLocked, recordIpFailure, signInKey } from "@/server/lockout";
import { clear, count, record } from "@/server/throttle";
import { passwordProblem } from "@/lib/password";
import { normalisePhone } from "@/lib/sa";
import { audit } from "@/server/audit";
import { quote } from "@/server/pricing";
import { background } from "../background";
import { COLLISION_REFUSED, CollisionError, collisionsUsedUp, createCustomer, CustomerError, noteCollision, recordAgeCheck, requestOtp, sendWelcome, verifyOtp } from "@/server/customers";
import { getDispensaryAccess, getClasses } from "./access";
import { getCart, getRetailStores, HOME_STORE_STATUSES, saveAge, saveCart, savePreferredStore, savePromoCode, SHOP_COOKIE, shopPhase } from "./context";
import { openState, parseHours } from "./hours";
import { cartCount, withItem, withQty } from "./cart-codec";
import { readPhoneToken, signPhone } from "./phone-token";
import { checkSaId } from "@/lib/sa";
import type { MsgChannel } from "@/generated/prisma/client";
import type { PickerStore } from "@/components/shop/nav-client";
import { safePath } from "@/lib/safe-path";
import { appOnly, installStep } from "@/lib/install";
import { clientIpFrom } from "@/lib/client-ip";
import { passesTurnstile, TURNSTILE_FIELD, TURNSTILE_REFUSED } from "@/server/turnstile";
import { isEmail } from "@/lib/email";
import { arrivalWording, partnerArrival, recordLink, shareWording } from "@/server/partners";

/** Only same-site relative paths are accepted as post-sign-in destinations. */
const safeNext = safePath;

// ── Age gate ─────────────────────────────────────────────────────────────────
export async function confirmAge() {
  await saveAge(true);
}
export async function declineAge() {
  await saveAge(false);
}

// ── Preferred store ──────────────────────────────────────────────────────────
export async function choosePreferredStore(code: string) {
  const store = await db.store.findFirst({ where: { code, kind: "RETAIL", status: "ACTIVE" }, select: { code: true } });
  if (!store) return { error: "That store isn't trading yet" };
  await savePreferredStore(store.code);
  return { ok: true as const };
}

/** The store picker's list, fetched when the picker opens: it's too big to put on every page at network scale. */
export async function pickerStores(): Promise<PickerStore[]> {
  const closed = (await getSettings()).ecommerce.closedDates;
  return (await getRetailStores()).map((s) => {
    const o = openState(parseHours(s.hours), undefined, closed);
    return { code: s.code, name: s.name, suburb: s.suburb, city: s.city, province: s.province, lat: s.lat, lng: s.lng, status: s.status, sameDay: s.sameDay, open: o.open, openLabel: o.label };
  });
}

// ── Bag ──────────────────────────────────────────────────────────────────────
export type BagState = { ok?: boolean; error?: string; message?: string; count?: number; at?: number };

export async function addToBag(_: BagState, form: FormData): Promise<BagState> {
  if (!canBuyOnline(await shopPhase())) return { error: PHASE_CLOSED };
  const variantId = String(form.get("variantId") ?? "");
  const qty = Math.max(1, Math.min(20, Math.floor(Number(form.get("qty") ?? 1)) || 1));
  const v = await db.variant.findUnique({ where: { id: variantId }, include: { product: { select: { name: true, status: true, regClass: true } } } });
  if (!v?.active || v.product.status !== "ACTIVE") return { error: "That item is no longer available" };
  const classes = await getClasses();
  if (classes.licensed.includes(v.product.regClass)) {
    const access = await getDispensaryAccess();
    if (!access.allowed) return { error: access.mode === "MEDICAL" ? "Dispensary items are for registered patients. Sign in first" : "Sign in and verify your age to order this item" };
  }
  const items = withItem(await getCart(), v.id, qty);
  await saveCart(items);
  return { ok: true, message: `${v.product.name} · ${v.name} added`, count: cartCount(items), at: Date.now() };
}

export async function setBagQty(form: FormData) {
  const variantId = String(form.get("variantId") ?? "");
  const qty = Math.floor(Number(form.get("qty") ?? 0));
  if (!variantId || !Number.isFinite(qty)) return;
  await saveCart(withQty(await getCart(), variantId, qty));
}

export type PromoState = { error?: string; ok?: boolean; code?: string };

export async function applyPromoCode(_: PromoState, form: FormData): Promise<PromoState> {
  const code = String(form.get("code") ?? "").trim().toUpperCase();
  if (!code) return { error: "Enter a code" };
  if (!/^[A-Z0-9-]{3,32}$/.test(code)) return { error: "That code isn't valid right now", code };
  const customer = await getCustomer();
  const q = await quote({ channel: "ONLINE", items: await getCart(), code, customerId: customer?.id });
  if (q.codeError) return { error: q.codeError, code };
  await savePromoCode(code);
  return { ok: true };
}

export async function removePromoCode() {
  await savePromoCode(null);
}

// ── Sign in / join (phone OTP → one short registration step) ────────────────
type Field = "identifier" | "password" | "phone" | "code" | "firstName" | "lastName" | "email" | "idNumber" | "dob" | "homeStoreId" | "accept";
export type AuthState = {
  step: "phone" | "code" | "register" | "done";
  phone?: string;
  /** The address the code went to, when it went by email; registration starts with it filled in. */
  email?: string;
  demoCode?: string;
  error?: string;
  fields?: Partial<Record<Field, string>>;
  values?: Record<string, string>;
  /** Registration opened with details a partner brand sent. */
  prefilled?: boolean;
};

const CHANNELS: MsgChannel[] = ["WHATSAPP", "SMS", "EMAIL", "PUSH"];

// Members may also sign in with their mobile number or email plus a password they chose. 8 wrong passwords in 15 minutes
// lock that member's password sign-in (codes and the fingerprint still work); the connection's 30 apply on top.
const MEMBER_PW_WINDOW_MS = 15 * 60_000;
const MEMBER_PW_MAX = 8;
const MEMBER_PW_WRONG = "That mobile number or email and password don't match";
const memberPwKey = (customerId: string) => `member-pw:${customerId}`;

export async function authFlow(prev: AuthState, form: FormData): Promise<AuthState> {
  const intent = String(form.get("intent") ?? "");
  const next = safeNext(form.get("next"));
  const jar = await cookies();

  if (intent === "restart") {
    jar.delete(SHOP_COOKIE.phone);
    return { step: "phone" };
  }

  if (intent === "send") {
    const raw = String(form.get("phone") ?? "");
    const byEmail = form.get("by") === "email";
    const email = byEmail ? String(form.get("email") ?? "") : prev.email ?? "";
    const ip = clientIpFrom(await headers());
    if (!(await passesTurnstile(form.get(TURNSTILE_FIELD), ip, "member_code")))
      return prev.step === "code" ? { ...prev, error: TURNSTILE_REFUSED, fields: undefined } : { step: "phone", error: TURNSTILE_REFUSED, values: { phone: raw, email, by: byEmail ? "email" : "" } };
    try {
      const r = await requestOtp(raw, { ip, email: email || null });
      return { step: "code", phone: r.phone, email: r.email, demoCode: r.demoCode };
    } catch (e) {
      // Resending from the code step keeps the member where they are; a first send shows the error on the number (or the email).
      if (e instanceof CustomerError)
        return prev.step === "code" ? { ...prev, error: e.message, fields: undefined } : { step: "phone", fields: { [email && /email/i.test(e.message) ? "email" : "phone"]: e.message }, values: { phone: raw, email, by: byEmail ? "email" : "" } };
      throw e;
    }
  }

  if (intent === "password") {
    const identifier = String(form.get("identifier") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const back = (error: string): AuthState => ({ step: "phone", error, values: { identifier, by: "password" } });
    if (!identifier || !password) return { step: "phone", fields: { ...(!identifier && { identifier: "Enter your mobile number or email" }), ...(!password && { password: "Enter your password" }) }, values: { identifier, by: "password" } };
    const ipKey = await signInKey();
    if (await ipLocked(ipKey)) return back(IP_LOCKED);
    const phone = isEmail(identifier) ? null : normalisePhone(identifier);
    const member = isEmail(identifier)
      ? await db.customer.findUnique({ where: { email: identifier.toLowerCase() } })
      : phone ? await db.customer.findUnique({ where: { phone } }) : null;
    // A locked member answers like a wrong password, so the lock doesn't tell anyone the account exists.
    const locked = !!member && (await count(memberPwKey(member.id), MEMBER_PW_WINDOW_MS)) >= MEMBER_PW_MAX;
    const ok = (await verifySecret(password, member?.passwordHash ?? NO_HASH)) && !!member?.passwordHash && !locked;
    if (!ok || !member) {
      await recordIpFailure(ipKey);
      if (member) {
        await record(memberPwKey(member.id), MEMBER_PW_WINDOW_MS);
        await audit(db, { type: "CUSTOMER", id: member.id, name: member.firstName }, "customer.sign_in_failed", { entity: "Customer", entityId: member.id, data: { by: "password", locked } });
      }
      return back(MEMBER_PW_WRONG);
    }
    await clear(memberPwKey(member.id));
    if (needsRehash(member.passwordHash)) await db.customer.updateMany({ where: { id: member.id, passwordHash: member.passwordHash }, data: { passwordHash: await hashSecret(password) } });
    await startSession("customer", { customerId: member.id }, 24 * 30);
    await db.customer.update({ where: { id: member.id }, data: { lastSeenAt: new Date() } });
    await audit(db, { type: "CUSTOMER", id: member.id, name: member.firstName }, "customer.sign_in", { entity: "Customer", entityId: member.id, data: { by: "password" } });
    if (next) redirect(next);
    return { step: "done" };
  }

  if (intent === "verify") {
    const phone = prev.phone ?? String(form.get("phone") ?? "");
    const code = String(form.get("code") ?? "").replace(/\D/g, "");
    if (code.length !== 6) return { ...prev, step: "code", error: undefined, fields: { code: "Enter the 6-digit code we sent you" } };
    try {
      const r = await verifyOtp(phone, code);
      const arrival = await partnerArrival(form.get("partner"), form.get("t"));
      if (r.customer) {
        await startSession("customer", { customerId: r.customer.id }, 24 * 30);
        await db.customer.update({ where: { id: r.customer.id }, data: { lastSeenAt: new Date() } });
        await audit(db, { type: "CUSTOMER", id: r.customer.id, name: r.customer.firstName }, "customer.sign_in", { entity: "Customer", entityId: r.customer.id });
        if (arrival) await recordLink(r.customer, arrival.partner, "IN", { wording: arrivalWording(arrival.partner.name), externalId: arrival.member?.phone === r.phone ? arrival.member.externalId : undefined });
        if (next) redirect(next);
        return { step: "done" };
      }
      jar.set(SHOP_COOKIE.phone, signPhone(r.phone, 20, Date.now(), r.sentTo), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 20 * 60 });
      // A partner's details are released only now, and only to the person who proved the number they were sent for.
      const m = arrival?.member?.phone === r.phone ? arrival.member : null;
      const email = r.sentTo ?? m?.email;
      const values = { ...(m?.firstName && { firstName: m.firstName }), ...(m?.lastName && { lastName: m.lastName }), ...(email && { email }) };
      return { step: "register", phone: r.phone, email: r.sentTo ?? undefined, values: Object.keys(values).length ? values : undefined, prefilled: !!m };
    } catch (e) {
      if (e instanceof CustomerError) return { ...prev, step: "code", error: undefined, fields: { code: e.message } };
      throw e;
    }
  }

  if (intent === "register") {
    const proof = readPhoneToken(jar.get(SHOP_COOKIE.phone)?.value);
    if (!proof) return { step: "phone", error: "Your verification expired. Please confirm your number again" };
    const { phone, sentTo } = proof;
    // Three tries a day that hit someone else's ID number or email, then this number can't check any more online.
    const refused = (): AuthState => (jar.delete(SHOP_COOKIE.phone), { step: "phone", error: COLLISION_REFUSED });
    if (await collisionsUsedUp(`phone:${phone}`)) return refused();
    // Everything comes back with an error, ticks too: React resets the form after the action, and a lost opt-in goes unnoticed.
    const v = Object.fromEntries(["firstName", "lastName", "email", "password", "idType", "idNumber", "dob", "homeStoreId", "ref", "accept", ...CHANNELS.map((ch) => `consent_${ch}`)].map((k) => [k, String(form.get(k) ?? "").trim()]));
    v.interests = form.getAll("interest").map(String).join(" ");
    v.share = form.getAll("share").map(String).join(" ");
    const fields: AuthState["fields"] = {};
    if (!v.firstName || v.firstName.length > 60) fields.firstName = "Tell us your first name";
    if (!v.lastName || v.lastName.length > 60) fields.lastName = "Tell us your surname";
    if (v.email && !isEmail(v.email)) fields.email = "That email address doesn't look right";
    // Required, so every member can sign in with number or email + password, not only codes and the fingerprint. Never sent back to the page.
    const password = String(form.get("password") ?? "");
    delete v.password;
    const pwProblem = password ? passwordProblem(password, { email: v.email, name: `${v.firstName} ${v.lastName}` }) : "Create a password (10 characters or more)";
    if (pwProblem) fields.password = pwProblem;
    // The join form asks for a date of birth ("dob"); the SA ID is checked before the first online order or at a store.
    const byDob = v.idType === "dob" || v.idType === "passport";
    let dob: Date | undefined;
    if (byDob) {
      dob = /^\d{4}-\d{2}-\d{2}$/.test(v.dob) ? new Date(`${v.dob}T00:00:00Z`) : undefined;
      if (!dob || Number.isNaN(dob.getTime()) || dob.toISOString().slice(0, 10) !== v.dob || dob.getUTCFullYear() < 1900) fields.dob = "Enter your date of birth";
    } else {
      const id = checkSaId(v.idNumber);
      if (!id.valid) fields.idNumber = v.idNumber ? id.reason : "Enter your 13-digit SA ID number";
    }
    const store = v.homeStoreId ? await db.store.findFirst({ where: { id: v.homeStoreId, kind: "RETAIL", status: { in: HOME_STORE_STATUSES } }, select: { id: true } }) : null;
    if (!store) fields.homeStoreId = "Choose your home store";
    if (form.get("accept") !== "on") fields.accept = "Please confirm you're 18 or older and accept the terms";
    if (Object.keys(fields).length) return { step: "register", phone, fields, values: v };

    const referrer = v.ref ? await db.customer.findUnique({ where: { referralCode: v.ref.toUpperCase() }, select: { id: true } }) : null;
    const arrival = await partnerArrival(form.get("partner"), form.get("t"));
    let joined: { id: string; firstName: string };
    try {
      const c = await createCustomer(
        {
          phone,
          firstName: v.firstName,
          lastName: v.lastName,
          email: v.email || undefined,
          idNumber: byDob ? undefined : v.idNumber,
          dob: byDob ? dob : undefined,
          homeStoreId: store!.id,
          referralCode: referrer ? v.ref : undefined,
          consents: Object.fromEntries(CHANNELS.map((ch) => [ch, form.get(`consent_${ch}`) === "on"])),
          source: referrer ? "REFERRAL" : "WEB",
          joinedVia: arrival ? `partner-${arrival.partner.slug}` : String(form.get("src") ?? ""),
          termsAccepted: form.get("accept") === "on",
          interests: form.getAll("interest").map(String),
          codeSentTo: sentTo,
        },
        { type: "CUSTOMER", name: v.firstName },
      );
      if (password) await db.customer.update({ where: { id: c.id }, data: { passwordHash: await hashSecret(password) } });
      jar.delete(SHOP_COOKIE.phone);
      await startSession("customer", { customerId: c.id }, 24 * 30);
      await audit(db, { type: "CUSTOMER", id: c.id, name: c.firstName }, "customer.sign_in", { entity: "Customer", entityId: c.id, data: { firstVisit: true } });
      background("welcome email", sendWelcome(c));
      joined = c;
    } catch (e) {
      const collision = e instanceof CollisionError ? "idNumber" : (e as { code?: string }).code === "P2002" ? "email" : null;
      if (collision && !(await noteCollision(`phone:${phone}`, { type: "CUSTOMER", name: v.firstName }, collision))) return refused();
      if (collision === "email") return { step: "register", phone, fields: { email: "That email is already linked to another member" }, values: v };
      if (e instanceof CustomerError) {
        const msg = e.message;
        const field: Field | null = /ID number|Check digit|citizenship|13 digits|date of birth in id/i.test(msg) ? "idNumber" : /adults/i.test(msg) ? (byDob ? "dob" : "idNumber") : null;
        return field ? { step: "register", phone, fields: { [field]: msg }, values: v } : { step: "register", phone, error: msg, values: v };
      }
      throw e;
    }
    // After the try: its catch reads any unique-key clash as an email collision, and the member exists by now.
    if (arrival) await recordLink(joined, arrival.partner, "IN", { wording: arrivalWording(arrival.partner.name), externalId: arrival.member?.phone === phone ? arrival.member.externalId : undefined });
    const shares = await db.partnerBrand.findMany({ where: { id: { in: form.getAll("share").map(String) }, active: true, joinUrl: { not: null } } });
    for (const p of shares) await recordLink(joined, p, "OUT", { wording: shareWording(p.name) });
    // New members land with a welcome message wherever they were heading. In a browser, when the shop is app only,
    // installing the app is the last step of joining: the page they were heading to is closed to a browser.
    let dest: string | null = null;
    if (shares.length) dest = "/club/partners";
    else if (next) {
      const u = new URL(next, "http://local");
      u.searchParams.set("welcome", "1");
      dest = `${u.pathname}${u.search}${u.hash}`;
    }
    if (appOnly() && !jar.has("hh_app")) dest = installStep(dest ?? "/club");
    if (dest) redirect(dest);
    return { step: "done" };
  }

  return prev;
}

export async function signOut() {
  const c = await getCustomer();
  await endSession("customer");
  if (c) await audit(db, { type: "CUSTOMER", id: c.id, name: c.firstName }, "customer.sign_out", { entity: "Customer", entityId: c.id });
  redirect("/");
}

// ── Age verification (SA ID number: format, checksum and 18+ from the date of birth) ─
export type AgeCheckState = { ok?: boolean; error?: string };

export async function verifyAgeWithId(_: AgeCheckState, form: FormData): Promise<AgeCheckState> {
  const c = await getCustomer();
  if (!c) return { error: "Please sign in again" };
  const idNumber = String(form.get("idNumber") ?? "").replace(/\s/g, "");
  const id = checkSaId(idNumber);
  if (!id.valid) return { error: idNumber ? id.reason : "Enter your 13-digit SA ID number" };
  // Three tries a day that hit someone else's ID number, then the member checks it in a store instead.
  if (await collisionsUsedUp(`member:${c.id}`)) return { error: COLLISION_REFUSED };
  const me = { type: "CUSTOMER" as const, id: c.id, name: c.firstName };
  try {
    await recordAgeCheck(c.id, "ID_NUMBER", me, idNumber);
  } catch (e) {
    if (e instanceof CustomerError) return { error: e.message };
    if ((e as { code?: string }).code === "P2002") {
      if (!(await noteCollision(`member:${c.id}`, me, "idNumber"))) return { error: COLLISION_REFUSED };
      return { error: "That ID number is already linked to another member. Please visit a store so we can help." };
    }
    throw e;
  }
  refresh();
  return { ok: true };
}
