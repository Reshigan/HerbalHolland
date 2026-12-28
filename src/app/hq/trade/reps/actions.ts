"use server";
// HQ → Trade → Sales reps: adding a rep (they sign in to the rep app with a temporary password), their pay, targets
// and incentive, switching a rep off, and which rep looks after an account. HQ administrators only for people and
// pay; the HQ team may assign accounts.
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { hashSecret } from "@/server/auth";
import { guard, DENIED, fail, done, type ActionState } from "@/server/hq/guard";
import { str, parseRand, parsePctToBps } from "@/server/hq/form";
import { temporaryPassword, tempPasswordUntil, TEMP_PASSWORD_HOURS } from "@/server/passwords";
import { isEmail } from "@/lib/email";
import { isRepPay } from "@/lib/rep";

const temporary = async () => {
  const password = temporaryPassword();
  return { password, data: { passwordHash: await hashSecret(password), mustChangePassword: true, tempPasswordUntil: tempPasswordUntil() } };
};
const refresh = () => revalidatePath("/hq/trade/reps");
const repById = (id: string) => db.user.findFirst({ where: { id, role: "TRADE_REP" } });

export async function addRep(_: ActionState, fd: FormData): Promise<ActionState> {
  const g = await guard("admin");
  if (!g) return DENIED;
  const fields: Record<string, string> = {};
  const name = str(fd, "name");
  const email = str(fd, "email").toLowerCase();
  if (name.length < 2) fields.name = "Full name";
  if (!isEmail(email)) fields.email = "Their email address";
  else if (await db.user.count({ where: { email } })) fields.email = "Someone already signs in with this email";
  if (Object.keys(fields).length) return fail("Check the highlighted fields.", fields);
  const hq = await db.company.findFirst({ where: { kind: "FRANCHISOR" }, select: { id: true } });
  const { password, data } = await temporary();
  const u = await db.user.create({ data: { name, email, role: "TRADE_REP", companyId: hq?.id ?? null, ...data } });
  await audit(db, g.actor, "user.create", { entity: "User", entityId: u.id, data: { email, role: "TRADE_REP" } });
  refresh();
  return done(`${name} can now sign in to the rep app as ${email} with the temporary password  ${password}  (share it privately, as it isn't shown again). They choose their own password at first sign-in, within ${TEMP_PASSWORD_HOURS} hours.`);
}

export async function resetRepPassword(repId: string, _: ActionState): Promise<ActionState> {
  const g = await guard("admin");
  if (!g) return DENIED;
  const u = await repById(repId);
  if (!u) return fail("Rep not found.");
  const { password, data } = await temporary();
  await db.user.update({ where: { id: u.id }, data: { ...data, passwordFails: 0, passwordLockedAt: null } });
  await db.session.deleteMany({ where: { userId: u.id } });
  await audit(db, g.actor, "user.password_reset", { entity: "User", entityId: u.id, data: { email: u.email } });
  refresh();
  return done(`New temporary password for ${u.name}:  ${password}  (share it privately). They choose their own at sign-in, within ${TEMP_PASSWORD_HOURS} hours.`);
}

export async function setRepActive(repId: string, active: boolean, _: ActionState): Promise<ActionState> {
  const g = await guard("admin");
  if (!g) return DENIED;
  const u = await repById(repId);
  if (!u) return fail("Rep not found.");
  await db.user.update({ where: { id: u.id }, data: { active } });
  if (!active) await db.session.deleteMany({ where: { userId: u.id } });
  await audit(db, g.actor, active ? "user.reactivate" : "user.deactivate", { entity: "User", entityId: u.id, data: { email: u.email } });
  refresh();
  return done(active ? `${u.name} can sign in again.` : `${u.name} is signed out and can no longer sign in. Their visits and orders stay.`);
}

export async function saveRepPlan(repId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const g = await guard("admin");
  if (!g) return DENIED;
  const u = await repById(repId);
  if (!u) return fail("Rep not found.");
  const fields: Record<string, string> = {};
  const pay = str(fd, "pay");
  if (!isRepPay(pay)) return fail("Choose how the rep is paid.", { pay: "Choose one" });
  const money = (name: string, max = 100_000_000_00) => {
    const c = str(fd, name) ? parseRand(str(fd, name)) : 0;
    if (c == null || c < 0 || c > max) fields[name] = "An amount in rand";
    return c ?? 0;
  };
  const salaryCents = pay === "COMMISSION" ? 0 : money("salary");
  const [dayTargetCents, weekTargetCents, monthTargetCents, bonusCents] = [money("dayTarget"), money("weekTarget"), money("monthTarget"), money("bonus")];
  const commissionBps = pay === "SALARY" ? 0 : (parsePctToBps(str(fd, "commission") || "0") ?? -1);
  if (commissionBps < 0 || commissionBps > 5_000) fields.commission = "0% to 50%";
  if (bonusCents > 0 && !monthTargetCents) fields.monthTarget = "A bonus needs a monthly target";
  if (Object.keys(fields).length) return fail("Check the highlighted fields.", fields);
  const data = { pay, salaryCents, dayTargetCents, weekTargetCents, monthTargetCents, commissionBps, bonusCents };
  await db.tradeRepPlan.upsert({ where: { repId: u.id }, create: { repId: u.id, ...data }, update: data });
  await audit(db, g.actor, "trade.rep.plan", { entity: "User", entityId: u.id, data });
  refresh();
  return done(`Saved for ${u.name}.`);
}

/** Which rep looks after an account (empty: HQ). The rep then sees it under Customers and can take its orders. */
export async function setAccountRep(accountId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const g = await guard("network");
  if (!g) return DENIED;
  const repId = str(fd, "repId") || null;
  const u = repId ? await repById(repId) : null;
  if (repId && !u?.active) return fail("Choose an active rep.", { repId: "Not an active rep" });
  const a = await db.tradeAccount.update({ where: { id: accountId }, data: { repId }, select: { number: true } }).catch(() => null);
  if (!a) return fail("That account no longer exists.");
  await audit(db, g.actor, "trade.account.rep", { entity: "TradeAccount", entityId: accountId, data: { number: a.number, repId } });
  revalidatePath(`/hq/trade/accounts/${accountId}`);
  return done(u ? `${u.name} now looks after this account.` : "No rep on this account: HQ looks after it.");
}
