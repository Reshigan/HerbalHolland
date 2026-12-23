"use server";
// A member cancels their own order: only one that is still waiting (not yet being picked) and not paid for, so nothing
// has to be refunded. The same step staff use (advanceOrder) releases the stock hold and returns any points spent.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { getCustomer } from "@/server/auth";
import { advanceOrder, OrderError } from "@/server/orders";

export async function cancelMyOrder(code: string) {
  const customer = await getCustomer();
  if (!customer) redirect(`/club?next=/orders/${code}`);
  const o = await db.order.findFirst({ where: { code, customerId: customer.id }, select: { id: true, status: true, paymentStatus: true } });
  // Anything further along goes through the store: staff may already be packing it, or money may have moved.
  if (!o || o.status !== "PLACED" || o.paymentStatus !== "UNPAID") redirect(`/orders/${code}?cancel=no`);
  try {
    await advanceOrder(o.id, "CANCELLED", { type: "CUSTOMER", id: customer.id, name: customer.firstName }, { note: "Cancelled by the member in the app" });
  } catch (e) {
    if (e instanceof OrderError) redirect(`/orders/${code}?cancel=no`);
    throw e;
  }
  revalidatePath(`/orders/${code}`);
  redirect(`/orders/${code}`);
}
