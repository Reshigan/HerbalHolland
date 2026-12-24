// A manager adds stock the catalogue doesn't have during a back-office stock take: the item is created with its price
// and deal, put on the store's list, and joins the count.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { db, tx } from "@/server/db";
import { buildWorld, resetDb } from "./world";

const who = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/server/auth", async (orig) => ({ ...(await orig<object>()), requireStaff: async () => who.user }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { addTakeItem } from "@/app/store/[code]/stock-takes/actions";
import { approveStockTake, startStockTake } from "@/server/inventory";

let w: Awaited<ReturnType<typeof buildWorld>>;
beforeAll(async () => {
  await resetDb();
  w = await buildWorld();
  await db.category.create({ data: { slug: "accessories", name: "Accessories", icon: "Package" } });
  who.user = { ...w.manager, storeId: w.store.id };
});
afterAll(() => db.$disconnect());

const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.set(k, v);
  return fd;
};

it("adds a new item with its price and deal to the count", async () => {
  const st = await startStockTake(w.store.id, "FULL", false, w.manager.id, "ST-91001");
  const pipe = { name: "glass pipe", variant: "small", category: "accessories", price: "50", counted: "6" };

  const bad = await addTakeItem(w.store.code, st.id, null as never, form({ ...pipe, dealQty: "2", dealPrice: "100" }));
  expect(bad?.error).toMatch(/must cost less/);
  expect(await db.product.count({ where: { name: "Glass Pipe" } })).toBe(0);

  const ok = await addTakeItem(w.store.code, st.id, null as never, form({ ...pipe, dealQty: "2", dealPrice: "90" }));
  expect(ok?.error).toBeFalsy();
  const v = await db.variant.findFirstOrThrow({ where: { product: { name: "Glass Pipe" } } });
  expect(v.priceCents).toBe(5000);
  expect(await db.storeVariant.count({ where: { storeId: w.store.id, variantId: v.id } })).toBe(1);
  const promo = await db.promotion.findFirstOrThrow({ where: { kind: "MULTIBUY", buyQty: 2, value: 9000 } });
  expect(promo.productIds).toEqual([v.productId]);
  const line = await db.stockTakeLine.findFirstOrThrow({ where: { stockTakeId: st.id, variantId: v.id } });
  expect(line).toMatchObject({ expectedQty: 0, countedQty: 6 });

  // Approving the count puts the six on hand.
  await tx((t) => approveStockTake(t, st.id, w.manager.id));
  const level = await db.stockLevel.findFirstOrThrow({ where: { storeId: w.store.id, variantId: v.id } });
  expect(level.onHand).toBe(6);
});
