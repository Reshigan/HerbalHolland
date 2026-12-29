// Cancelled orders are a list of their own: never mixed with the member's live orders, never lost.
import { expect, it } from "vitest";
import { db } from "@/server/db";
import { memberOrders } from "@/server/shop/club";
import { buildWorld, resetDb } from "./world";

it("keeps cancelled orders apart from the rest", async () => {
  await resetDb();
  const w = await buildWorld();
  const c = w.walkIn;
  for (const status of ["PLACED", "CANCELLED", "COMPLETED"] as const)
    await db.order.create({ data: { code: `CX${status}`, collectionCode: "1234", customerId: c.id, storeId: w.store.id, status, fulfilment: "COLLECT", subtotalCents: 100, vatCents: 13, totalCents: 100, payMethod: "CARD", events: [] } });
  const [live, gone] = await Promise.all([memberOrders(c.id, 1), memberOrders(c.id, 1, 10, true)]);
  expect(live.rows.map((o) => o.status).sort()).toEqual(["COMPLETED", "PLACED"]);
  expect([live.total, gone.total, gone.rows[0].status]).toEqual([2, 1, "CANCELLED"]);
});
