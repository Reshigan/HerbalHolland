import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { db } from "./db";
import type { Role } from "@/generated/prisma/client";

export { hashSecret, verifySecret, sha256, newToken } from "./crypto";
import { hashSecret, needsRehash, sha256, newToken } from "./crypto";
import { pruneThrottle } from "./throttle";

// ── Cookies & sessions ───────────────────────────────────────────────────────
export const COOKIE = { staff: "hh_staff", pos: "hh_pos", device: "hh_device", customer: "hh_customer", trade: "hh_trade", phone: "hh_phone", team: "hh_team" } as const;

const cookieOpts = (maxAgeSec: number) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: maxAgeSec,
});

export async function startSession(
  name: keyof typeof COOKIE,
  who: { userId?: string; customerId?: string; storeId?: string; deviceId?: string; tradeBuyerId?: string },
  hours: number,
) {
  const token = newToken();
  await db.session.create({ data: { id: sha256(token), ...who, expiresAt: new Date(Date.now() + hours * 3_600_000) } });
  if (who.userId) await db.user.update({ where: { id: who.userId }, data: { lastLoginAt: new Date() } });
  (await cookies()).set(COOKIE[name], token, cookieOpts(hours * 3600));
}

export async function endSession(name: keyof typeof COOKIE) {
  const jar = await cookies();
  const token = jar.get(COOKIE[name])?.value;
  if (token) await db.session.deleteMany({ where: { id: sha256(token) } });
  jar.delete(COOKIE[name]);
}

// Back-office and trade sessions also end after 12 hours without use (an unattended office PC). lastSeenAt is
// refreshed at most every 5 minutes, so a busy session costs one UPDATE now and then, not one per request.
const IDLE_MS = 12 * 3_600_000;
const TOUCH_MS = 5 * 60_000;

/** The session if it's still good: before its expiry and, when `idle` applies, used in the last 12 hours. */
async function live<S extends { id: string; expiresAt: Date; lastSeenAt: Date }>(s: S | null, idle: boolean, now = Date.now()) {
  if (!s || s.expiresAt.getTime() < now) return null;
  if (!idle) return s;
  const quiet = now - s.lastSeenAt.getTime();
  if (quiet > IDLE_MS) return null;
  if (quiet > TOUCH_MS) await db.session.updateMany({ where: { id: s.id }, data: { lastSeenAt: new Date(now) } });
  return s;
}

async function readSession(name: keyof typeof COOKIE) {
  const token = (await cookies()).get(COOKIE[name])?.value;
  if (!token) return null;
  return live(await db.session.findUnique({ where: { id: sha256(token) } }), name === "staff" || name === "trade");
}

/**
 * After a right password or PIN: replaces a hash stored at an older cost with one at today's. Compare-and-set on the
 * old hash, so a change made in the meantime (a reset, a new PIN) is never overwritten.
 */
export async function upgradeHash(userId: string, field: "passwordHash" | "pinHash", stored: string | null, secret: string) {
  if (!stored || !needsRehash(stored)) return;
  await db.user.updateMany({ where: { id: userId, [field]: stored }, data: { [field]: await hashSecret(secret) } });
}

/**
 * Daily housekeeping (jobs.ts): sessions past their expiry, sign-in codes over a day old, rate-limit rows past the
 * longest window, and payment webhook ids over 90 days old (gateways redeliver within days).
 */
export async function purgeAuthRecords(now = new Date()) {
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
  return {
    sessions: (await db.session.deleteMany({ where: { expiresAt: { lt: now } } })).count,
    codes: (await db.otp.deleteMany({ where: { createdAt: { lt: ago(1) } } })).count,
    throttle: (await pruneThrottle(now)).count,
    paymentEvents: (await db.paymentEvent.deleteMany({ where: { createdAt: { lt: ago(90) } } })).count,
  };
}

// ── Staff (back office, HQ) ──────────────────────────────────────────────────
/** The signed-in staff member, even one who must still choose their own password (only the password page wants that). */
export const getStaffChangingPassword = cache(async () => {
  const s = await readSession("staff");
  // A till's PIN session (it carries the device) only ever works at that till, never as a back-office sign-in.
  if (!s?.userId || s.deviceId) return null;
  const user = await db.user.findUnique({
    where: { id: s.userId },
    include: { region: { select: { name: true } } },
  });
  return user?.active ? user : null;
});
/** The signed-in staff member; nobody until a temporary password has been replaced. */
export const getStaff = cache(async () => {
  const user = await getStaffChangingPassword();
  return user && !user.mustChangePassword ? user : null;
});
export type Staff = NonNullable<Awaited<ReturnType<typeof getStaff>>>;

export async function requireStaff(roles?: Role[]) {
  const user = await getStaffChangingPassword();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/account/password");
  // Signed in but outside their role: a not-found inside the shell ("sits outside what you look after"), not the
  // sign-in page, which reads like being signed out. Anonymous visitors still go to /login above.
  if (roles && !roles.includes(user.role)) notFound();
  return user;
}

export const HQ_ROLES: Role[] = ["HQ_ADMIN", "HQ_STAFF", "AREA_MANAGER"];
export const isHq = (u: { role: Role }) => HQ_ROLES.includes(u.role);

// ── POS device + staff PIN ───────────────────────────────────────────────────
/** A till sells; a PHONE (the Team app) only looks things up, packs orders and counts stock. */
export type DeviceKind = "TILL" | "PHONE";
export const getDevice = cache(async () => {
  const token = (await cookies()).get(COOKIE.device)?.value;
  if (!token) return null;
  const d = await db.device.findUnique({ where: { tokenHash: sha256(token) }, include: { store: true } });
  return d?.active ? d : null;
});

/** This phone's pairing for the Team app: its own cookie, so one phone can be a till and carry the Team app too. */
export const getPhone = cache(async () => {
  const token = (await cookies()).get(COOKIE.phone)?.value;
  if (!token) return null;
  const d = await db.device.findUnique({ where: { tokenHash: sha256(token) }, include: { store: true } });
  return d?.active && d.kind === "PHONE" ? d : null;
});

/** Pairs this browser to a store: a till (a receipt-number letter) or a staff phone (the Team app: "PH1", "PH2"…, never on a receipt). */
export async function pairDevice(storeId: string, name: string, kind: DeviceKind = "TILL") {
  const token = newToken();
  const used = new Set((await db.device.findMany({ where: { storeId }, select: { prefix: true } })).map((d) => d.prefix));
  const prefix =
    kind === "PHONE"
      ? `PH${Array.from({ length: used.size + 1 }, (_, i) => i + 1).find((n) => !used.has(`PH${n}`))}`
      : ("ABCDEFGHJKLMNPQRSTUVWXYZ".split("").find((p) => !used.has(p)) ?? `D${used.size}`);
  const device = await db.device.create({ data: { storeId, name, prefix, kind, tokenHash: sha256(token) } });
  (await cookies()).set(kind === "PHONE" ? COOKIE.phone : COOKIE.device, token, cookieOpts(365 * 24 * 3600));
  return device;
}

const pinStaff = async (device: Awaited<ReturnType<typeof getDevice>>, name: "pos" | "team") => {
  const s = await readSession(name);
  if (!device || !s?.userId || s.deviceId !== device.id) return null;
  const user = await db.user.findUnique({ where: { id: s.userId } });
  return user?.active ? { user, device } : null;
};
/** Who is signed in on this till with their PIN. */
export const getPosStaff = cache(async () => pinStaff(await getDevice(), "pos"));
/** Who is signed in on this staff phone (the Team app) with the same PIN. */
export const getTeamStaff = cache(async () => pinStaff(await getPhone(), "team"));

// ── Customers (storefront, Herbal Holland Rewards) ──────────────────────────────────────
export const getCustomer = cache(async () => {
  const s = await readSession("customer");
  if (!s?.customerId) return null;
  return db.customer.findUnique({ where: { id: s.customerId } });
});

// ── Trade buyers (the trade portal, cookie hh_trade) ────────────────────────
export const TRADE_SESSION_HOURS = 12;

/**
 * The buyer a trade session token belongs to, with their account, or null when the session is missing, expired or
 * unused for 12 hours, the buyer was removed, or the account is closed. Every trade page and action starts here;
 * mutations re-check the account's status themselves (src/server/trade/*).
 */
export async function tradeBuyerForToken(token: string | null | undefined) {
  if (!token) return null;
  const s = await live(await db.session.findUnique({ where: { id: sha256(token) }, select: { id: true, tradeBuyerId: true, expiresAt: true, lastSeenAt: true } }), true);
  if (!s?.tradeBuyerId) return null;
  const buyer = await db.tradeBuyer.findUnique({ where: { id: s.tradeBuyerId }, include: { account: true } });
  return buyer?.active && buyer.account.status !== "CLOSED" ? buyer : null;
}
export type TradeBuyerSession = NonNullable<Awaited<ReturnType<typeof tradeBuyerForToken>>>;

export const getTradeBuyer = cache(async () => tradeBuyerForToken((await cookies()).get(COOKIE.trade)?.value));

/** Where a staff member lands after signing in. */
export async function homeFor(u: { role: Role; storeId: string | null; companyId: string | null }) {
  if (isHq(u)) return "/hq";
  if (u.role === "BUDTENDER") return "/pos";
  if (u.role === "TRADE_REP") return "/rep";
  if (u.role === "ACCOUNTANT") return u.companyId ? `/books/${u.companyId}` : "/login?nostore=1";
  if (u.storeId) {
    const store = await db.store.findUnique({ where: { id: u.storeId }, select: { code: true } });
    return store ? `/store/${store.code}` : "/login?nostore=1";
  }
  // Owners land on all their stores together (a single-store owner just sees that store).
  const stores = await db.store.findMany({ where: { companyId: u.companyId ?? "", kind: "RETAIL", status: "ACTIVE" }, orderBy: { code: "asc" }, select: { code: true }, take: 2 });
  return stores.length ? `/store/${stores[0].code}${stores.length > 1 ? "?stores=company" : ""}` : "/login?nostore=1";
}

/**
 * Bearer sessions for the mobile app: the same `Session` row a cookie login makes, but the raw token goes back to the
 * app (kept in the phone's secure store) instead of into a cookie. Revoke with `endSession`'s row delete (sha256 of token).
 */
export async function startBearerSession(customerId: string, hours = 24 * 30) {
  const token = newToken();
  await db.session.create({ data: { id: sha256(token), customerId, expiresAt: new Date(Date.now() + hours * 3_600_000) } });
  return token;
}

export async function customerForToken(token: string | null | undefined) {
  if (!token) return null;
  const s = await live(await db.session.findUnique({ where: { id: sha256(token) }, select: { id: true, customerId: true, expiresAt: true, lastSeenAt: true } }), false);
  return s?.customerId ? db.customer.findUnique({ where: { id: s.customerId } }) : null;
}

/** The customer behind an `Authorization: Bearer` header, or null. */
export const bearerCustomer = (req: Request) => customerForToken(req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1]);
