"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { getCustomer } from "@/server/auth";
import { asList } from "@/lib/json-list";
import { MUTABLE_KINDS, type InboxKind } from "@/lib/inbox";

/** Turns one kind of inbox message on or off for the signed-in member. */
export async function setInboxKind(kind: string, on: boolean) {
  const c = await getCustomer();
  if (!c || !MUTABLE_KINDS.includes(kind as InboxKind)) return;
  const muted = new Set(asList(c.inboxMuted));
  if (on) muted.delete(kind);
  else muted.add(kind);
  await db.customer.update({ where: { id: c.id }, data: { inboxMuted: [...muted] } });
  revalidatePath("/club/inbox");
}
