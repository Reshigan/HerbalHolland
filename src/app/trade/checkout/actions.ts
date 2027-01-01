"use server";
// Placing a trade order from the cart cookie: courier from the DC (which of the account's addresses) or click &
// collect (which store), EFT or on account, the buyer's reference and notes. placeTradeOrder re-checks everything
// (status, classes, whole cases, the minimum, credit); its plain-English refusal comes back inline. The store list
// for click & collect is fetched here too (province, search, page) so the picker never loads the whole network.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { prismaCode } from "@/server/db";
import { getTradeBuyer } from "@/server/trade/auth";
import { collectStoresFor, placeTradeOrder, TradeOrderError, type CollectStore } from "@/server/trade/orders";
import { TradeAccountError } from "@/server/trade/accounts";
import { TradeLedgerError } from "@/server/trade/ledger";
import { quote } from "@/server/pricing";
import { PROVINCES } from "@/lib/sa";
import { getTradeCart, updateTradeCart } from "../_lib/cart";
import { rangeStoreFor } from "../_lib/context";

export type CheckoutState = { error?: string; fields?: { storeId?: string; payMethod?: string }; values?: Record<string, string> };

export async function placeOrderAction(_: CheckoutState, form: FormData): Promise<CheckoutState> {
  const values = Object.fromEntries(["fulfilment", "payMethod", "storeId", "deliver", "reference", "notes"].map((k) => [k, String(form.get(k) ?? "").slice(0, 1_000)]));
  const buyer = await getTradeBuyer();
  if (!buyer) return { error: "Your session has ended. Sign in again.", values };
  const items = await getTradeCart();
  if (!items.length) return { error: "Your cart is empty", values };
  const fulfilment = values.fulfilment === "COLLECT" ? "COLLECT" : values.fulfilment === "COURIER" ? "COURIER" : null;
  if (!fulfilment) return { error: "Choose courier or click & collect", values };
  // Pay and collect: an order collected at a store is paid there by card.
  const payMethod = fulfilment === "COLLECT" ? "CARD" : values.payMethod === "ACCOUNT" ? "ACCOUNT" : values.payMethod === "EFT" ? "EFT" : null;
  if (!payMethod) return { error: "Choose how to pay", fields: { payMethod: "Choose EFT or on account" }, values };
  if (fulfilment === "COLLECT" && !values.storeId) return { error: "Choose the store to collect from", fields: { storeId: "Choose a store" }, values };
  // The try's own id: sent twice, it finds the order the first one placed (and never another account's).
  const tryId = /^[0-9a-f-]{36}$/.test(String(form.get("try") ?? "")) ? `co-${form.get("try")}` : undefined;
  const already = async () => (tryId ? db.tradeOrder.findFirst({ where: { id: tryId, tradeAccountId: buyer.tradeAccountId, status: { not: "CANCELLED" } }, select: { id: true } }) : null);
  const dup = await already();
  if (dup) redirect(`/trade/orders/${dup.id}?placed=1`);
  const total = Number(form.get("total"));
  let id: string;
  try {
    const order = await placeTradeOrder({
      id: tryId,
      expectCents: form.get("total") && Number.isInteger(total) ? total : null,
      accountId: buyer.tradeAccountId,
      buyerId: buyer.id,
      lines: items,
      payMethod,
      fulfilment,
      storeId: fulfilment === "COLLECT" ? values.storeId : null,
      deliver: values.deliver === "BILLING" ? "BILLING" : "DELIVERY",
      reference: values.reference || null,
      notes: values.notes || null,
    });
    id = order.id;
  } catch (e) {
    if (e instanceof TradeOrderError || e instanceof TradeAccountError || e instanceof TradeLedgerError) {
      revalidatePath("/trade/checkout");
      return { error: e.message, values };
    }
    const first = prismaCode(e) === "P2002" ? await already() : null;
    if (!first) throw e;
    id = first.id;
  }
  // What was ordered leaves the cart; anything another buyer added meanwhile stays.
  const ordered = new Set(items.map((l) => l.variantId));
  await updateTradeCart((cur) => cur.filter((l) => !ordered.has(l.variantId)));
  redirect(`/trade/orders/${id}?placed=1`);
}

export type StoreQuery = { province?: string | null; q?: string | null; page?: number };
export type StoreList = { rows: CollectStore[]; total: number; page: number; pageSize: number };

/** Click & collect stores for the cart as it stands: the account's province first, filtered by province or a search, a page at a time. */
export async function collectStoresAction(input: StoreQuery): Promise<StoreList | { error: string }> {
  const buyer = await getTradeBuyer();
  if (!buyer) return { error: "Your session has ended. Sign in again." };
  const items = await getTradeCart();
  const store = await rangeStoreFor(buyer.account.dcId);
  if (!items.length || !store) return { rows: [], total: 0, page: 1, pageSize: 8 };
  const q = await quote({ channel: "WHOLESALE", storeId: store.id, tradeAccountId: buyer.tradeAccountId, items });
  const province = input.province && input.province in PROVINCES ? input.province : null;
  return collectStoresFor(
    q.lines.map((l) => ({ variantId: l.variantId, qty: l.qty, regClass: l.regClass })),
    buyer.account,
    { province, q: input.q?.slice(0, 60) ?? null, page: Math.max(1, Math.floor(input.page ?? 1)), pageSize: 8 },
  );
}
