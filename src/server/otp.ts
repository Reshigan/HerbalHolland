// One-time sign-in codes: members by SMS, trade buyers by email. D1 serialises writes, so each step for an address
// counts in order however many requests arrive at once: five codes per address per 10 minutes, five
// tries per code, and ten wrong tries per address and connection per hour across all its codes (then that connection
// waits out the hour, so a stranger guessing at a member's number can't lock the member out), with thirty tries an
// hour per address from everywhere as a backstop.
// Two wider limits stop anyone running up the SMS bill (src/server/throttle.ts): thirty codes an hour from one connection (CODES_PER_IP_HOUR),
// and a network-wide ceiling on texts an hour (OTP_SMS_HOURLY_MAX, default 500) that pauses SMS codes when reached.
import { randomInt } from "node:crypto";
import { headers } from "next/headers";
import { clientIpFrom } from "@/lib/client-ip";
import { db, tx } from "./db";
import { sha256 } from "./crypto";
import { hit, ipKey } from "./throttle";
import { audit, SYSTEM } from "./audit";
import { normalisePhone } from "@/lib/sa";

export type OtpAddress = { phone: string } | { email: string };
export const OTP_MINUTES = 10;
const CODES_PER_WINDOW = 5;
const TRIES_PER_CODE = 5;
const WRONG_PER_HOUR = 10; // per address and connection
const TRIES_PER_ADDRESS_HOUR = 30; // per address, whatever the connection
const HOUR_MS = 3_600_000;
const CODES_PER_IP_HOUR = 30; // mobile networks put many shoppers behind one address (carrier-grade NAT)

/** A wider limit refused the code (the connection's, or the SMS ceiling); the message says what to do. */
export class OtpLimitError extends Error {}

/**
 * The Google Play reviewer's sign-in: PLAY_REVIEW_LOGIN = "<SA mobile>:<six digits>" (a Worker secret). That number never
 * gets a text; its code is the fixed one, issued and checked like any other (same expiry, tries and hourly lock).
 */
export function reviewLogin(): { phone: string; code: string } | null {
  const [raw, code] = (process.env.PLAY_REVIEW_LOGIN ?? "").split(":");
  const phone = normalisePhone(raw ?? "");
  return phone && /^\d{6}$/.test(code ?? "") ? { phone, code } : null;
}
const isReview = (a: OtpAddress) => "phone" in a && reviewLogin()?.phone === a.phone;

const value = (a: OtpAddress) => ("phone" in a ? a.phone : a.email);
const hashOf = (a: OtpAddress, code: string) => sha256(`${value(a)}:${code}`);

/**
 * A new six-digit code for the address, or null when five went out in the last 10 minutes. Pass the requester's IP
 * (clientIpFrom) from a request; it's only left out by scripts and tests. Throws OtpLimitError past the wider limits.
 */
export async function issueCode(a: OtpAddress, opts?: { ip: string | null; sentTo?: string | null }): Promise<string | null> {
  if (opts && !(await hit(`otp-ip:${ipKey(opts.ip)}`, CODES_PER_IP_HOUR, HOUR_MS))) throw new OtpLimitError("Too many codes requested. Try again in an hour");
  if ("phone" in a && !opts?.sentTo && !isReview(a)) await smsCeiling(); // a member's code by email isn't a text
  return tx(async (t) => {
    const recent = await t.otp.count({ where: { ...a, createdAt: { gte: new Date(Date.now() - OTP_MINUTES * 60_000) } } });
    if (recent >= CODES_PER_WINDOW) return null;
    const code = isReview(a) ? reviewLogin()!.code : String(randomInt(100_000, 1_000_000));
    await t.otp.create({ data: { ...a, sentTo: opts?.sentTo ?? null, codeHash: hashOf(a, code), expiresAt: new Date(Date.now() + OTP_MINUTES * 60_000) } });
    return code;
  });
}

/** Counts one text against the hourly ceiling; when it's reached, says so once an hour (log + audit) and refuses. */
async function smsCeiling() {
  const max = Number(process.env.OTP_SMS_HOURLY_MAX ?? 500);
  if (await hit("otp-sms:all", max, HOUR_MS)) return;
  if (await hit("otp-sms:alerted", 1, HOUR_MS)) {
    console.error(`[otp] SMS ceiling reached: ${max} sign-in codes in the last hour. New SMS codes are refused until the hour passes (OTP_SMS_HOURLY_MAX)`);
    await audit(db, SYSTEM, "otp.ceiling", { data: { max } });
  }
  throw new OtpLimitError("We can't send codes right now. Please try again shortly");
}

export type CodeCheck = "ok" | "wrong" | "expired" | "locked";

/** Checks a code against the address's latest unexpired one; a right one uses up every code the address has. */
export const checkCode = async (a: OtpAddress, code: string): Promise<CodeCheck> => (await checkCodeSentTo(a, code)).result;

/** checkCode, and for a right code where it was sent (`sentTo`: the email a member's code went to, else null). */
export async function checkCodeSentTo(a: OtpAddress, code: string): Promise<{ result: CodeCheck; sentTo: string | null }> {
  // The requester's connection (a keyed hash); "unknown" outside a request (scripts and tests).
  const ip = await (async () => clientIpFrom(await headers()))().catch(() => null);
  const key = `otp-wrong:${sha256(value(a)).slice(0, 32)}:${ipKey(ip)}`;
  return tx(async (t) => {
    const now = Date.now();
    const hourAgo = new Date(now - HOUR_MS);
    const tries = await t.otp.aggregate({ where: { ...a, createdAt: { gte: hourAgo } }, _sum: { attempts: true } });
    if ((tries._sum.attempts ?? 0) >= TRIES_PER_ADDRESS_HOUR || (await t.throttle.count({ where: { key, createdAt: { gte: hourAgo } } })) >= WRONG_PER_HOUR) return { result: "locked", sentTo: null };
    const otp = await t.otp.findFirst({ where: { ...a, expiresAt: { gt: new Date(now) } }, orderBy: { createdAt: "desc" } });
    if (!otp || otp.attempts >= TRIES_PER_CODE) return { result: "expired", sentTo: null };
    // Claim the try before comparing, in one statement: D1 has no transaction here, so guesses sent at the same moment
    // would otherwise all read the same count and each get a free try.
    const claimed = await t.otp.updateMany({ where: { id: otp.id, attempts: { lt: TRIES_PER_CODE } }, data: { attempts: { increment: 1 } } });
    if (!claimed.count) return { result: "expired", sentTo: null };
    if (otp.codeHash !== hashOf(a, code.trim())) {
      await t.throttle.create({ data: { key } });
      return { result: "wrong", sentTo: null };
    }
    await t.otp.deleteMany({ where: a });
    return { result: "ok", sentTo: otp.sentTo };
  });
}
