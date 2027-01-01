// Franchise statements for many stores at once: the same figures as `franchiseStatement` (../finance), read with a
// fixed number of queries however many stores there are. tests/integration/trade-finance.test.ts holds the two equal.
import { db } from "../db";
import { type franchiseStatement, monthRange, salesByStore } from "../finance";
import { receivedValue } from "../stock-orders";
import { buildStatement } from "@/lib/statement";
import { POINT_VALUE_CENTS } from "@/lib/loyalty-rules";

export async function franchiseStatements(ids: string[], month: string): Promise<Awaited<ReturnType<typeof franchiseStatement>>[]> {
  const r = monthRange(month);
  const [stores, sales, channels, orders] = await Promise.all([
    db.store.findMany({ where: { id: { in: ids } } }),
    salesByStore(ids, r),
    db.dailyStoreStat.groupBy({
      by: ["storeId", "channel"],
      where: { storeId: { in: ids }, date: { gte: r.fromDate, lte: r.toDate }, channel: { in: ["ONLINE", "WHOLESALE"] } },
      _sum: { grossCents: true, vatCents: true },
    }),
    // Every store's received orders of the month: the statements list covers nearly all of them anyway.
    db.stockOrder.findMany({
      where: { status: "RECEIVED", receivedAt: { gte: r.start, lt: r.end }, kind: { in: ["WHOLESALE", "NETWORK"] } },
      select: { kind: true, buyerId: true, sellerId: true, vatCents: true, lines: { select: { receivedQty: true, unitCostCents: true } } },
    }),
  ]);
  const byId = new Map(stores.map((s) => [s.id, s]));
  const net = new Map(channels.map((c) => [`${c.storeId}|${c.channel}`, (c._sum.grossCents ?? 0) - (c._sum.vatCents ?? 0)]));
  const received = new Map<string, number>();
  const add = (key: string, cents: number) => received.set(key, (received.get(key) ?? 0) + cents);
  for (const o of orders) {
    const cents = receivedValue(o);
    add(`${o.buyerId}|${o.kind}`, cents);
    if (o.kind === "NETWORK") add(`${o.sellerId}|SOLD`, cents);
  }
  return ids.map((id) => {
    const store = byId.get(id)!;
    const all = sales.get(id);
    const input = {
      netSalesExVatCents: all?.netCents ?? 0,
      onlineSalesExVatCents: net.get(`${id}|ONLINE`) ?? 0,
      tradeSalesExVatCents: net.get(`${id}|WHOLESALE`) ?? 0,
      onlineCollectedCents: all?.hqCollectedCents ?? 0,
      pointsIssuedCents: (all?.pointsIssued ?? 0) * POINT_VALUE_CENTS,
      pointsRedeemedCents: all?.loyaltyCents ?? 0,
      offersFundedCents: all?.offerCents ?? 0,
      wholesaleCents: received.get(`${id}|WHOLESALE`) ?? 0,
      networkSoldCents: received.get(`${id}|SOLD`) ?? 0,
      networkBoughtCents: received.get(`${id}|NETWORK`) ?? 0,
      royaltyBps: store.royaltyBps,
      levyBps: store.levyBps,
      ecomBps: store.ecomBps,
    };
    return { store, month, range: r, input, memberSavingsCents: all?.memberSavingsCents ?? 0, ...buildStatement(input) };
  });
}
