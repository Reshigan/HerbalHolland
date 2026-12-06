"use server";
import { requireStaff } from "@/server/auth";
import { storeForUser } from "@/server/scope";
import { actorOf } from "@/server/store/context";
import { createCompCode } from "@/server/comp-codes";

export type CompResult = { code: string; expiresAt: string } | { error: string };

/** A fresh one-time comp code for this store. Owners and HQ admin only; each one is audited. */
export async function generateComp(code: string): Promise<CompResult> {
  const user = await requireStaff(["OWNER", "HQ_ADMIN"]);
  const store = await storeForUser(user, code);
  try {
    const row = await createCompCode(store.id, { ...actorOf(user), id: user.id, name: user.name });
    return { code: row.code, expiresAt: row.expiresAt.toISOString() };
  } catch {
    return { error: "Couldn't make a code. Please try again." };
  }
}
