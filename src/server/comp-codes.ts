import { db } from "@/server/db";
import { audit, type Actor } from "@/server/audit";
import { SaleError } from "@/server/sales";
import { compExpiry, newCompCode } from "@/lib/comp-codes";

type Client = Pick<typeof db, "compCode">;

/** A fresh one-time code for the store; never the same digits as another live code there. */
export async function createCompCode(storeId: string, actor: Actor & { id: string; name: string }) {
  const now = new Date();
  const live = await db.compCode.findMany({ where: { storeId, usedAt: null, expiresAt: { gt: now } }, select: { code: true } });
  const taken = new Set(live.map((c) => c.code));
  let code = newCompCode();
  while (taken.has(code)) code = newCompCode();
  const row = await db.compCode.create({ data: { storeId, code, createdById: actor.id, createdBy: actor.name, expiresAt: compExpiry(now) } });
  await audit(db, actor, "comp.code_created", { storeId, entity: "CompCode", entityId: row.id, data: { expiresAt: row.expiresAt.toISOString() } });
  return row;
}

/** Use up a code on a sale. The guarded update means two tills can't spend the same code. */
export async function claimCompCode(t: Client, storeId: string, code: string, saleId: string, valueCents: number) {
  const row = await t.compCode.findFirst({ where: { storeId, code: code.trim(), usedAt: null, expiresAt: { gt: new Date() } } });
  if (!row) throw new SaleError("That comp code is wrong, used or expired", "COMP_CODE");
  if (row.saleId === saleId) return row; // a retried sync of the same sale
  const { count } = await t.compCode.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date(), saleId, valueCents } });
  if (!count) throw new SaleError("That comp code is wrong, used or expired", "COMP_CODE");
  return row;
}
