"use server";
// HQ → Trade → Targets: the month's wholesale target and each customer's. A past month keeps the target it was
// measured against, so only this month and later ones can be set.
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { guard, DENIED, fail, done, type ActionState } from "@/server/hq/guard";
import { str, parseInt10, parseRand } from "@/server/hq/form";
import { setTradeTarget, thisMonth } from "@/server/trade/targets";
import { isMonth } from "@/lib/trade-targets";
import { zarWhole } from "@/lib/money";
import { fmtMonth } from "@/lib/format";

const MAX_CENTS = 1_000_000_000_00;
const PAST = "A past month keeps its target. Choose this month or a later one.";
const name = (month: string) => fmtMonth(`${month}-15T12:00:00Z`);
const open = (month: string) => isMonth(month) && month >= thisMonth();
const refresh = () => (revalidatePath("/hq/trade/targets"), revalidatePath("/hq/trade"));

export async function saveChannelTarget(month: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const g = await guard("network");
  if (!g) return DENIED;
  if (!open(month)) return fail(PAST);
  const fields: Record<string, string> = {};
  const salesCents = str(fd, "sales") ? parseRand(str(fd, "sales")) : 0;
  if (salesCents == null || salesCents < 0 || salesCents > MAX_CENTS) fields.sales = "An amount in rand";
  const whole = (key: string) => {
    const n = str(fd, key) ? parseInt10(str(fd, key)) : 0;
    if (n == null || n < 0 || n > 100_000) fields[key] = "A whole number";
    return n ?? 0;
  };
  const orders = whole("orders"), newAccounts = whole("newAccounts");
  if (Object.keys(fields).length) return fail("Check the highlighted fields.", fields);
  await setTradeTarget(g.actor, month, null, { salesCents: salesCents!, orders, newAccounts });
  refresh();
  return done(`Saved from ${name(month)} on.`);
}

export async function saveAccountTarget(month: string, accountId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const g = await guard("network");
  if (!g) return DENIED;
  if (!open(month)) return fail(PAST);
  const salesCents = str(fd, "sales") ? parseRand(str(fd, "sales")) : 0;
  if (salesCents == null || salesCents < 0 || salesCents > MAX_CENTS) return fail("Enter an amount in rand, like 15000.", { sales: "An amount in rand" });
  const a = await db.tradeAccount.findUnique({ where: { id: accountId }, select: { id: true, name: true } });
  if (!a) return fail("That account no longer exists.");
  await setTradeTarget(g.actor, month, a.id, { salesCents });
  refresh();
  return done(salesCents ? `${zarWhole(salesCents)} a month from ${name(month)}.` : `No target from ${name(month)}.`);
}
