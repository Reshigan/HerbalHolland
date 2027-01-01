// Wrong staff passwords and till PINs are counted in the database, so the limits hold however many servers run.
// Password sign-in and till pairing count per account AND connection (src/server/throttle.ts): 8 wrong from one
// connection in 15 minutes lock that connection out of that account, so someone who knows an owner's email can't keep
// the owner out; 50 wrong in 15 minutes from anywhere lock the account as a backstop. The signed-in "current password"
// check (account/password) still counts on the account: 8 wrong lock it for 15 minutes. 5 wrong PINs lock the account
// out of every till for 5. A right one clears the count. Each lock is audited by the caller.
// Two longer counts sit on top: 30 wrong passwords from one connection in 15 minutes, whatever the accounts, pause
// password sign-in from there; 10 wrong PINs in a day switch the PIN off until a manager resets it (the last manager
// or owner at a store is never switched off: 15 minutes instead).
import { headers } from "next/headers";
import { db } from "./db";
import { clear, count, record, ipKey } from "./throttle";
import { clientIpFrom } from "@/lib/client-ip";

const RULES = {
  password: { fails: "passwordFails", at: "passwordLockedAt", max: 8, minutes: 15 },
  pin: { fails: "pinFails", at: "pinLockedAt", max: 5, minutes: 5 },
} as const;
export type LockKind = keyof typeof RULES;

type Counted = { passwordFails: number; passwordLockedAt: Date | null; pinFails: number; pinLockedAt: Date | null };

/** Whether the account is still locked out (of password sign-in or of the tills). */
export function isLocked(user: Counted, kind: LockKind, now = Date.now()) {
  const at = user[RULES[kind].at];
  return !!at && now - at.getTime() < RULES[kind].minutes * 60_000;
}

const COUNTS = { passwordFails: true, passwordLockedAt: true, pinFails: true, pinLockedAt: true } as const;
const unlocked = (kind: LockKind) => ({ OR: [{ [RULES[kind].at]: null }, { [RULES[kind].at]: { lte: new Date(Date.now() - RULES[kind].minutes * 60_000) } }] });
/** Locks the account; true for the one request that did it. */
export const lock = async (userId: string, kind: LockKind) =>
  (await db.user.updateMany({ where: { id: userId, ...unlocked(kind) }, data: { [RULES[kind].fails]: 0, [RULES[kind].at]: new Date() } })).count > 0;

/**
 * Counts a try at a PIN before the PIN is looked at, in one statement: a burst of guesses sent together would otherwise
 * all be checked against the same old count. Null: locked, don't check it. `last`: if this one is wrong, lock(); a right
 * one clears the count (clearFailures).
 */
export async function beginTry(userId: string, kind: LockKind): Promise<{ last: boolean } | null> {
  const r = RULES[kind];
  const u: Counted = await db.user.update({ where: { id: userId }, data: { [r.fails]: { increment: 1 } }, select: COUNTS });
  if (isLocked(u, kind)) return null;
  if (u[r.fails] <= r.max) return { last: u[r.fails] >= r.max };
  await lock(userId, kind); // more tries than allowed are in flight, or one of them died before it could lock
  return null;
}

/** Counts a wrong try; true when it has just locked the account. */
export async function recordFailure(userId: string, kind: LockKind): Promise<boolean> {
  const r = RULES[kind];
  const u: Counted = await db.user.update({ where: { id: userId }, data: { [r.fails]: { increment: 1 } }, select: COUNTS });
  return u[r.fails] >= r.max && lock(userId, kind);
}

/** A right password or PIN: the count starts again. */
export const clearFailures = (userId: string, kind: LockKind) =>
  db.user.update({ where: { id: userId }, data: { [RULES[kind].fails]: 0, [RULES[kind].at]: null } });

// ── Per connection: password sign-in and till pairing ─────────────────────────
const IP_WINDOW_MS = 15 * 60_000;
const IP_MAX = 30;
export const IP_LOCKED = "Too many attempts from here. Try again in 15 minutes.";

/** The throttle key for this request's connection (a keyed hash of its IP). */
export const signInKey = async () => `signin-ip:${ipKey(clientIpFrom(await headers()))}`;
/** Whether the connection has had 30 wrong passwords in the last 15 minutes: refuse before checking another. */
export const ipLocked = async (key: string) => (await count(key, IP_WINDOW_MS)) >= IP_MAX;
/** Counts a failed sign-in from the connection. */
export const recordIpFailure = (key: string) => record(key, IP_WINDOW_MS);

// ── Per account and connection: password sign-in and till pairing ─────────────
const PAIR_MAX = 8;
const ACCOUNT_MAX = 50;
const pairKey = (userId: string, from: string) => `pw:${userId}:${from}`; // `from` is signInKey(): a keyed hash, never the IP
const accountKey = (userId: string) => `pw:${userId}`;

/** Whether this connection is locked out of the account (8 wrong in 15 minutes), or the account from everywhere (50). */
export async function signInLocked(userId: string, from: string) {
  const [pair, all] = await Promise.all([count(pairKey(userId, from), IP_WINDOW_MS), count(accountKey(userId), IP_WINDOW_MS)]);
  return pair >= PAIR_MAX || all >= ACCOUNT_MAX;
}
/** Counts a wrong password from the connection; true when it has just locked (the connection out, or the account). */
export async function recordSignInFailure(userId: string, from: string) {
  const pair = await record(pairKey(userId, from), IP_WINDOW_MS);
  const all = await record(accountKey(userId), IP_WINDOW_MS);
  return pair === PAIR_MAX || all === ACCOUNT_MAX;
}
/** A right password: this connection's count against the account starts again (the account-wide count just ages out). */
export const clearSignInFailures = (userId: string, from: string) => clear(pairKey(userId, from));
/** A new password or PIN was set for them: every wrong try at the old one is forgotten, from every connection. */
export const forgetSignInFailures = (userId: string) => db.throttle.deleteMany({ where: { OR: [{ key: accountKey(userId) }, { key: { startsWith: `${accountKey(userId)}:` } }] } });

// ── Per PIN: ten wrong in a day ────────────────────────────────────────────────
const DAY_MS = 86_400_000;
const PIN_DAY_MAX = 10;
export const PIN_DISABLED = "Your PIN is locked. Ask a manager to reset it";
const pinKey = (userId: string) => `pin:${userId}`;

/** Whether the PIN has been switched off (ten wrong in 24 hours). It stays off until a manager sets a new one. */
export const pinDisabled = (user: { pinDisabledAt: Date | null }) => !!user.pinDisabledAt;
const LAST_MANAGER_LOCK_MS = 15 * 60_000;
/** Whether a last manager's PIN is in its 15-minute lock (ten wrong in a day, and one of them in the last 15 minutes). */
export const pinTimedOut = async (userId: string) => (await count(pinKey(userId), LAST_MANAGER_LOCK_MS)) > 0 && (await count(pinKey(userId), DAY_MS)) >= PIN_DAY_MAX;
/**
 * Counts a wrong PIN towards the daily ten. At ten the PIN is switched off ("disabled") until a manager sets a new one,
 * except for the store's last active manager or owner with a working PIN, whom anyone at the tablet could otherwise
 * lock out for good: theirs is locked for 15 minutes ("timed") after each further wrong try.
 */
export async function recordPinFailure(userId: string): Promise<false | "disabled" | "timed"> {
  if ((await record(pinKey(userId), DAY_MS)) < PIN_DAY_MAX) return false;
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { role: true, storeId: true } });
  const manages = u.role === "MANAGER" || u.role === "OWNER";
  const others = manages && u.storeId ? await db.user.count({ where: { storeId: u.storeId, id: { not: userId }, role: { in: ["MANAGER", "OWNER"] }, active: true, pinHash: { not: null }, pinDisabledAt: null } }) : 1;
  if (manages && !others) return "timed";
  await db.user.update({ where: { id: userId }, data: { pinDisabledAt: new Date() } });
  return "disabled";
}
/** A manager set a new PIN: the day's count against the old one is forgotten and the PIN works again. */
export async function resetPinFailures(userId: string) {
  await clear(pinKey(userId));
  await db.user.update({ where: { id: userId }, data: { pinDisabledAt: null } });
}
