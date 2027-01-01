"use server";
// HQ → Trade → Sales reps: adding a rep (they sign in to the rep app with a temporary password), their pay, targets
// and incentive, switching a rep off, and which rep looks after an account. HQ administrators only for people and
// pay; the HQ team may assign accounts.
import { forgetSignInFailures } from "@/server/lockout";
import { revalidatePath } from "next/cache";
import { db, Prisma } from "@/server/db";
import { audit } from "@/server/audit";
import { hashSecret } from "@/server/auth";
import { guard, DENIED, fail, done, type ActionState } from "@/server/hq/guard";
import { str, parseRand, parsePctToBps } from "@/server/hq/form";
import { temporaryPassword, temporaryPin, tempPasswordUntil, TEMP_PASSWORD_HOURS } from "@/server/passwords";
import { normaliseTradePhone } from "@/lib/trade";
import { isEmail } from "@/lib/email";
import { isRepPay } from "@/lib/rep";
import { decideClaim, SaleError, VisitError } from "@/server/trade/visits";

// An agent with a mobile number signs in with it and a 6-digit PIN; one with only an email, with a password.
const temporary = async (pin = false) => {
  const password = pin ? temporaryPin() : temporaryPassword();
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
  const rawPhone = str(fd, "phone");
  const phone = rawPhone ? normaliseTradePhone(rawPhone) : null;
  if (rawPhone && !/^\+27[6-8]/.test(phone ?? "")) fields.phone = "A South African mobile number, like 082 123 4567";
  else if (phone && (await db.user.count({ where: { phone } }))) fields.phone = "Someone already signs in with this number";
  if (!rawPhone && !email) fields.phone = "Their mobile number (or an email address)";
  if (email && !isEmail(email)) fields.email = "Their email address";
  else if (email && (await db.user.count({ where: { email } }))) fields.email = "Someone already signs in with this email";
  if (Object.keys(fields).length) return fail("Check the highlighted fields.", fields);
  const hq = await db.company.findFirst({ where: { kind: "FRANCHISOR" }, select: { id: true } });
  const { password, data } = await temporary(!!phone);
  const u = await db.user.create({ data: { name, email: email || null, phone, role: "TRADE_REP", companyId: hq?.id ?? null, ...data } });
  await audit(db, g.actor, "user.create", { entity: "User", entityId: u.id, data: { email: email || null, phone, role: "TRADE_REP" } });
  refresh();
  return done(`${name} can now sign in to the rep app with ${phone ? `the mobile number ${rawPhone} and the temporary PIN` : `${email} and the temporary password`}  ${password}  (share it privately, as it isn't shown again). They choose their own ${phone ? "6-digit PIN" : "password"} at first sign-in, within ${TEMP_PASSWORD_HOURS} hours.`);
}

export async function resetRepPassword(repId: string, _: ActionState): Promise<ActionState> {
  const g = await guard("admin");
  if (!g) return DENIED;
  const u = await repById(repId);
  if (!u) return fail("Rep not found.");
  const { password, data } = await temporary(!!u.phone);
  await db.user.update({ where: { id: u.id }, data: { ...data, passwordFails: 0, passwordLockedAt: null } });
  await forgetSignInFailures(u.id);
  await db.session.deleteMany({ where: { userId: u.id } });
  await audit(db, g.actor, "user.password_reset", { entity: "User", entityId: u.id, data: { email: u.email } });
  refresh();
  return done(`New temporary ${u.phone ? "PIN" : "password"} for ${u.name}:  ${password}  (share it privately). They choose their own at sign-in, within ${TEMP_PASSWORD_HOURS} hours.`);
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

/** Where a rep keeps the stock they sell on the spot: a warehouse set up for their vehicle (empty: orders only). */
export async function setRepStock(repId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const g = await guard("admin");
  if (!g) return DENIED;
  const u = await repById(repId);
  if (!u) return fail("Rep not found.");
  const storeId = str(fd, "storeId") || null;
  const store = storeId ? await db.store.findFirst({ where: { id: storeId, kind: "WAREHOUSE", status: "ACTIVE" }, select: { id: true, code: true } }) : null;
  if (storeId && !store) return fail("Choose an active warehouse.", { storeId: "Not an active warehouse" });
  await db.user.update({ where: { id: u.id }, data: { storeId: store?.id ?? null } });
  await audit(db, g.actor, "trade.rep.stock", { entity: "User", entityId: u.id, data: { store: store?.code ?? null } });
  refresh();
  return done(store ? `${u.name} sells from ${store.code}.` : `${u.name} takes orders only.`);
}

/** HQ's decision on a claim (goods returned, damaged, lost in transit). Approving posts the credit. */
export async function decideClaimAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const g = await guard("network");
  if (!g) return DENIED;
  const approve = str(fd, "decision") === "approve";
  try {
    await decideClaim({ id: g.user.id, name: g.user.name }, id, { approve, restock: fd.get("restock") === "on", note: str(fd, "note") });
  } catch (e) {
    if (e instanceof VisitError || e instanceof SaleError) return fail(e.message);
    throw e;
  }
  revalidatePath("/hq/trade/claims");
  return done(approve ? "Approved and credited." : "Declined.");
}

/** The stores a rep sells for: their orders are collected at one of these. None ticked: any store. */
export async function setRepStores(repId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const g = await guard("admin");
  if (!g) return DENIED;
  const u = await repById(repId);
  if (!u) return fail("Rep not found.");
  const picked = fd.getAll("stores").map(String);
  const stores = picked.length ? await db.store.findMany({ where: { id: { in: picked }, kind: "RETAIL" }, select: { id: true, code: true } }) : [];
  await db.user.update({ where: { id: u.id }, data: { repStores: stores.length ? stores.map((s) => s.id) : Prisma.DbNull } });
  await audit(db, g.actor, "trade.rep.stores", { entity: "User", entityId: u.id, data: { stores: stores.map((s) => s.code) } });
  refresh();
  return done(stores.length ? `${u.name} sells for ${stores.map((s) => s.code).join(", ")}.` : `${u.name} sells for any store.`);
}
