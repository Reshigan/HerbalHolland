// Monthly wholesale targets: what HQ set, and what came in against it. Sales are counted the way a rep's are (see
// repSales): orders taken in the month and sales made without an order (a rep's own stock, a till), ex VAT, cancelled
// orders left out and credits not taken off.
import { db, Prisma } from "@/server/db";
import { audit, type Actor } from "@/server/audit";
import { dayKey } from "@/lib/format";
import { inBatches } from "@/lib/json-list";
import { NO_TARGETS, monthBounds, shiftMonth, targetFor, type Targets } from "@/lib/trade-targets";

export const thisMonth = (now = new Date()) => dayKey(now).slice(0, 7);

export type MonthSales = { month: string; accountId: string | null; cents: number; orders: number };

/** Wholesale sales per month and account, from one month through another. */
export async function wholesaleByMonth(from: string, to: string, accountIds?: string[]): Promise<MonthSales[]> {
  const { start } = monthBounds(from), { end } = monthBounds(to);
  const only = (col: string) => (accountIds ? Prisma.sql`AND ${Prisma.raw(col)} IN (SELECT value FROM json_each(${JSON.stringify(accountIds)}))` : Prisma.empty);
  return db.$queryRaw<MonthSales[]>`
    SELECT strftime('%Y-%m', x.at, '+2 hours') AS month, x."accountId", cast(SUM(x.cents) AS real) AS cents, cast(COUNT(*) AS real) AS orders
    FROM (
      SELECT o."createdAt" AS at, o."tradeAccountId" AS "accountId", o."subtotalCents" AS cents
      FROM "TradeOrder" o
      WHERE o.status <> 'CANCELLED' AND o."createdAt" >= ${start} AND o."createdAt" < ${end} ${only('o."tradeAccountId"')}
      UNION ALL
      SELECT s."createdAt", s."tradeAccountId", s."totalCents" - s."vatCents"
      FROM "Sale" s
      WHERE s.channel = 'WHOLESALE' AND s.kind = 'SALE' AND s."createdAt" >= ${start} AND s."createdAt" < ${end} ${only('s."tradeAccountId"')}
        AND NOT EXISTS (SELECT 1 FROM "TradeOrder" o WHERE o."saleId" = s.id)
    ) x
    GROUP BY 1, 2`;
}

const sum = (rows: MonthSales[]) => rows.reduce((t, r) => ({ cents: t.cents + r.cents, orders: t.orders + r.orders }), { cents: 0, orders: 0 });

export type ChannelMonth = { month: string; salesCents: number; orders: number; newAccounts: number; target: Targets };

/** All of wholesale, month by month up to `month`, newest first, each against the target that held for it. */
export async function channelMonths(month: string, count = 1): Promise<ChannelMonth[]> {
  const from = shiftMonth(month, 1 - count);
  const { start } = monthBounds(from), { end } = monthBounds(month);
  const [sales, targets, approved] = await Promise.all([
    wholesaleByMonth(from, month),
    db.tradeTarget.findMany({ where: { tradeAccountId: null, month: { lte: month } } }),
    db.tradeAccount.findMany({ where: { approvedAt: { gte: start, lt: end } }, select: { approvedAt: true } }),
  ]);
  return Array.from({ length: count }, (_, i) => {
    const m = shiftMonth(month, -i);
    const s = sum(sales.filter((r) => r.month === m));
    return { month: m, salesCents: s.cents, orders: s.orders, newAccounts: approved.filter((a) => dayKey(a.approvedAt!).startsWith(m)).length, target: targetFor(targets, m) ?? NO_TARGETS };
  });
}

/** What each account bought in the month and its target for it (0 = none). */
export async function accountMonth(accountIds: string[], month: string) {
  const [sales, targets] = await Promise.all([
    wholesaleByMonth(month, month, accountIds),
    inBatches(accountIds, (part) => db.tradeTarget.findMany({ where: { tradeAccountId: { in: part }, month: { lte: month } } })),
  ]);
  return new Map(
    accountIds.map((id) => {
      const s = sum(sales.filter((r) => r.accountId === id));
      return [id, { salesCents: s.cents, orders: s.orders, targetCents: targetFor(targets.filter((t) => t.tradeAccountId === id), month)?.salesCents ?? 0 }] as const;
    }),
  );
}

/** Sets the target that holds from a month on: all of wholesale, or one account. Saving again replaces it. */
export async function setTradeTarget(actor: Actor, month: string, tradeAccountId: string | null, target: Partial<Targets>) {
  const data = { ...NO_TARGETS, ...target };
  const id = `${month}:${tradeAccountId ?? "all"}`;
  await db.tradeTarget.upsert({ where: { id }, create: { id, month, tradeAccountId, ...data }, update: data });
  await audit(db, actor, "trade.target", { entity: tradeAccountId ? "TradeAccount" : "TradeTarget", entityId: tradeAccountId ?? id, data: { month, ...data } });
}
