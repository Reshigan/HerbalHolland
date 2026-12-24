// A new stock item from the till, during the store's opening count only. Without `confirm` it answers with the tidied
// item and what is wrong with it; with `confirm` it checks everything again, then loads it. `{ variantId }` puts an item
// the catalogue already has on this store's list.
import { z } from "zod";
import { openingCountOpen } from "@/server/inventory";
import { actorOf, json, PosError, readBody, withStaff } from "@/server/pos/http";
import { addStoreItem, ItemError, useExistingItem } from "@/server/store-items";

const Item = z.object({
  name: z.string().max(200),
  variant: z.string().max(100),
  category: z.string().max(60),
  priceCents: z.number().int().max(100_000_000),
  // "5 for R100": the units bought together and what they cost together. Optional.
  dealQty: z.number().int().min(2).max(1000).nullish(),
  dealCents: z.number().int().min(1).max(100_000_000).nullish(),
  confirm: z.boolean().optional(),
});
const Body = z.union([z.object({ variantId: z.string().min(1).max(60) }), Item]);

export const POST = withStaff(async (req, pos) => {
  const storeId = pos.device.storeId;
  const body = await readBody(req, Body);
  if (!(await openingCountOpen(storeId))) throw new PosError("The opening count is closed: ask HQ to add new products", 409, "OPENING_CLOSED");
  const by = { storeId, actor: actorOf(pos), byName: pos.user.name, source: "opening count" };
  try {
    if ("variantId" in body) return json(await useExistingItem(by, body.variantId));
    const { confirm, ...item } = body;
    return json(await addStoreItem({ ...by, item, confirm }));
  } catch (e) {
    if (e instanceof ItemError) throw new PosError(e.message, e.status, e.code);
    throw e;
  }
});
