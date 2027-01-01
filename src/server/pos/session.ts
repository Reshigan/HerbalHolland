// Till identity: which stores a signed-in manager may pair a device to, the staff tiles
// on the lock screen, and PIN sign-in (rate limited, audited).
import { db } from "@/server/db";
import { getSettings } from "@/server/settings";
import { endSession, pairDevice, startSession, upgradeHash, verifySecret, type DeviceKind } from "@/server/auth";
import { randomInt } from "node:crypto";
import { hashSecret, NO_HASH, sha256 } from "@/server/crypto";
import { passwordProblem } from "@/lib/password";
import { audit, type Actor } from "@/server/audit";
import { scopeOf, storeWhere } from "@/server/scope";
import { PosError, type PosDevice } from "./http";
import { beginTry, clearFailures, clearSignInFailures, IP_LOCKED, ipLocked, isLocked, lock, PIN_DISABLED, pinDisabled, pinTimedOut, recordIpFailure, recordPinFailure, recordSignInFailure, signInKey, signInLocked } from "../lockout";
import type { Role } from "@/generated/prisma/client";
import type { SessionInfo, StaffTile } from "./types";

/** Roles that may pair a till to a store. */
export const PAIR_ROLES: Role[] = ["HQ_ADMIN", "HQ_STAFF", "AREA_MANAGER", "OWNER", "MANAGER"];
const POS_SESSION_HOURS = 12;
const LAST_MANAGER_LOCKED = "Too many wrong PINs. Wait 15 minutes and try again";

export async function staffTiles(storeId: string): Promise<StaffTile[]> {
  const users = await db.user.findMany({
    where: { storeId, active: true, pinHash: { not: null } },
    select: { id: true, name: true, role: true, canDispense: true },
  });
  const rank = (r: string) => (r === "MANAGER" ? 0 : 1);
  return users.sort((a, b) => rank(a.role) - rank(b.role) || a.name.localeCompare(b.name));
}

export async function sessionInfo(device: PosDevice, me: { id: string; name: string; role: string; canDispense: boolean } | null): Promise<SessionInfo> {
  return {
    device: { id: device.id, name: device.name, prefix: device.prefix },
    store: { id: device.store.id, code: device.store.code, name: device.store.name, suburb: device.store.suburb, city: device.store.city },
    staff: await staffTiles(device.storeId),
    me: me && { id: me.id, name: me.name, role: me.role, canDispense: me.canDispense },
    demo: process.env.DEMO_MODE === "true",
    medical: (await getSettings()).compliance.thcMode === "MEDICAL",
  };
}

export async function pinSignIn(device: PosDevice, userId: string, pin: string) {
  return pinAttempt(device, userId, pin);
}

async function pinAttempt(device: PosDevice, userId: string, pin: string) {
  const user = await db.user.findFirst({ where: { id: userId, storeId: device.storeId, active: true } });
  if (!user?.pinHash) throw new PosError("That staff member can't use this till", 403);
  if (pinDisabled(user)) throw new PosError(PIN_DISABLED, 403, "PIN_DISABLED");
  if (isLocked(user, "pin")) throw new PosError("Too many wrong PINs. Wait 5 minutes or ask your manager", 429);
  if (await pinTimedOut(user.id)) throw new PosError(LAST_MANAGER_LOCKED, 429);
  const attempt = await beginTry(user.id, "pin");
  if (!attempt) throw new PosError("Too many wrong PINs. Wait 5 minutes or ask your manager", 429);
  if (!/^\d{4,6}$/.test(pin) || !(await verifySecret(pin, user.pinHash))) {
    const till = { type: "DEVICE" as const, id: device.id, name: device.name };
    if (attempt.last && (await lock(user.id, "pin"))) await audit(db, till, "pos.pin_lockout", { storeId: device.storeId, entity: "User", entityId: user.id });
    // Ten wrong in a day (across the 5-minute locks): the PIN stays off until a manager sets a new one. The store's
    // last manager or owner is never switched off (nobody could reset it): 15 minutes instead.
    const off = await recordPinFailure(user.id);
    if (off === "disabled") {
      await audit(db, till, "pos.pin_disabled", { storeId: device.storeId, entity: "User", entityId: user.id });
      throw new PosError(PIN_DISABLED, 403, "PIN_DISABLED");
    }
    if (off === "timed") {
      await audit(db, till, "pos.pin_lockout", { storeId: device.storeId, entity: "User", entityId: user.id, data: { lastManager: true, minutes: 15 } });
      throw new PosError(LAST_MANAGER_LOCKED, 429);
    }
    throw new PosError("That PIN isn't right", 401, "BAD_PIN");
  }
  const app = device.kind === "PHONE" ? "team" : "pos"; // the Team app and the till sign in separately
  await Promise.all([clearFailures(user.id, "pin"), upgradeHash(user.id, "pinHash", user.pinHash, pin), endSession(app)]);
  await startSession(app, { userId: user.id, storeId: device.storeId, deviceId: device.id }, POS_SESSION_HOURS);
  await Promise.all([
    db.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } }),
    audit(db, { type: "USER", id: user.id, name: user.name }, "pos.sign_in", { storeId: device.storeId, entity: "Device", entityId: device.id }),
  ]);
  return user;
}

// ── Pairing ────────────────────────────────────────────────────────────────

export type PairableStore = { id: string; code: string; name: string; suburb: string; city: string };

const storeSelect = { id: true, code: true, name: true, suburb: true, city: true } as const;

/** Trading retail stores the user may pair a till to (their scope; managers: their own store). */
export async function pairableStores(user: { role: Role; storeId: string | null; companyId: string | null; regionId: string | null }): Promise<PairableStore[]> {
  if (!PAIR_ROLES.includes(user.role)) return [];
  return db.store.findMany({
    where: { AND: [storeWhere(scopeOf(user)), { kind: "RETAIL", status: "ACTIVE" }] },
    select: storeSelect,
    orderBy: { code: "asc" },
  });
}

export const demoStores = () =>
  db.store.findMany({ where: { kind: "RETAIL", status: "ACTIVE" }, select: storeSelect, orderBy: { code: "asc" } });

/**
 * Verifies a manager's email + password for pairing: the same limits as signing in (wrong ones count towards the
 * account's lockout and the connection's), and someone still on a temporary password chooses their own first.
 */
export async function verifyPairingUser(email: string, password: string, newPassword?: string) {
  const from = await signInKey();
  if (await ipLocked(from)) throw new PosError(IP_LOCKED, 429);
  const user = await db.user.findUnique({ where: { email: email.trim().toLowerCase().slice(0, 254) } });
  if (user && (await signInLocked(user.id, from))) throw new PosError("Too many attempts. Try again in 15 minutes", 429);
  const right = await verifySecret(password, user?.passwordHash ?? NO_HASH);
  if (!user?.active || !right) {
    await recordIpFailure(from);
    if (user) {
      const who = { type: "USER" as const, id: user.id, name: user.name };
      await audit(db, who, "auth.failed", { storeId: user.storeId, entity: "User", entityId: user.id, data: { via: "till pairing", reason: right ? "account switched off" : "wrong password" } });
      if (!right && (await recordSignInFailure(user.id, from))) await audit(db, who, "auth.lockout", { storeId: user.storeId, entity: "User", entityId: user.id, data: { via: "till pairing" } });
    }
    throw new PosError("That email and password don't match", 401);
  }
  await clearSignInFailures(user.id, from);
  if (user.mustChangePassword) {
    // A temporary password is swapped for the manager's own right here, so pairing needs no trip to /login.
    if (user.tempPasswordUntil && user.tempPasswordUntil < new Date())
      throw new PosError("This temporary password has expired. Ask HQ or the owner for a new one", 403);
    if (!newPassword) throw new PosError("That password worked. Now choose your own below, at least 10 characters", 403, "CHOOSE_PASSWORD");
    const problem = passwordProblem(newPassword, { email: user.email, name: user.name });
    if (problem) throw new PosError(problem, 400, "CHOOSE_PASSWORD");
    if (newPassword === password) throw new PosError("Choose a new password, not the one you were given", 400, "CHOOSE_PASSWORD");
    await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashSecret(newPassword), mustChangePassword: false, tempPasswordUntil: null } });
    await audit(db, { type: "USER", id: user.id, name: user.name }, "auth.password_change", { storeId: user.storeId, data: { via: "till pairing" } });
  } else await upgradeHash(user.id, "passwordHash", user.passwordHash, password);
  if (!PAIR_ROLES.includes(user.role)) throw new PosError("Only a store manager, owner or HQ can pair a till", 403);
  return user;
}

// A one-time code that pairs a till or a staff phone (the Team app) without the manager's password being typed on it.
// Made in the back office by whoever may manage the store, for one named device, and kept only as a hash. A code works
// for the kind it was made for only: a phone's code never makes a till. The row is a push-event
// key (pruned with the rest); deleting it is what uses the code, so two devices can't both pair with it.
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
export const PAIR_CODE_MINUTES = 30;
const pairCodeKey = (kind: DeviceKind, code: string) => `${kind === "PHONE" ? "phone" : "till"}-code:${sha256(code.toUpperCase().replace(/[^A-Z0-9]/g, ""))}:`;

export async function createPairCode(kind: DeviceKind, storeId: string, name: string, actor: Actor) {
  const raw = Array.from({ length: 8 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join("");
  await db.staffPushEvent.create({ data: { key: `${pairCodeKey(kind, raw)}${storeId}:${name}` } });
  await audit(db, actor, kind === "PHONE" ? "device.phone_code" : "device.till_code", { storeId, entity: "Store", entityId: storeId, data: { name, minutes: PAIR_CODE_MINUTES } });
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/** Pairs this device with a one-time code. Wrong codes count towards the connection's sign-in limit. */
export async function pairWithCode(kind: DeviceKind, code: string, previous: PosDevice | null) {
  const from = await signInKey();
  if (await ipLocked(from)) throw new PosError(IP_LOCKED, 429);
  const prefix = pairCodeKey(kind, code);
  // A range, not startsWith: D1 refuses a LIKE pattern over 50 characters. ";" is the character after ":".
  const row = await db.staffPushEvent.findFirst({ where: { key: { gte: prefix, lt: `${prefix.slice(0, -1)};` }, sentAt: { gte: new Date(Date.now() - PAIR_CODE_MINUTES * 60_000) } } });
  if (!row || !(await db.staffPushEvent.deleteMany({ where: { key: row.key } })).count) {
    await recordIpFailure(from);
    throw new PosError("That code isn't right, or it has expired. Ask your manager or HQ for a new one", 401, "BAD_CODE");
  }
  const [storeId, ...name] = row.key.slice(prefix.length).split(":");
  return pairTill({ storeId, name: name.join(":"), actor: { type: "SYSTEM", name: "Pairing code" }, previous, kind });
}

export async function pairTill(opts: { storeId: string; name: string; actor: Actor; previous: PosDevice | null; kind?: DeviceKind }) {
  const store = await db.store.findFirst({ where: { id: opts.storeId, kind: "RETAIL", status: "ACTIVE" }, select: { id: true, code: true, name: true } });
  if (!store) throw new PosError("That store isn't trading", 404);
  if (opts.previous) {
    await db.device.update({ where: { id: opts.previous.id }, data: { active: false } });
    await audit(db, opts.actor, "device.unpair", { storeId: opts.previous.storeId, entity: "Device", entityId: opts.previous.id, data: { reason: "re-paired" } });
  }
  const kind = opts.kind ?? "TILL";
  await endSession(kind === "PHONE" ? "team" : "pos");
  const name = opts.name.trim() || (kind === "PHONE" ? "Staff phone" : "Counter");
  const device = await pairDevice(store.id, kind === "PHONE" && !name.startsWith("Phone · ") ? `Phone · ${name}`.slice(0, 60) : name, kind);
  await audit(db, opts.actor, "device.pair", { storeId: store.id, entity: "Device", entityId: device.id, data: { name: device.name, prefix: device.prefix, kind } });
  return { device, store };
}

