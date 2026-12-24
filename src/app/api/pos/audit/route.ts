// Audit trail for sensitive till actions that have no record of their own: the cash drawer opened outside a sale
// (manager PIN), training mode started or ended, a queued offline sale discarded (manager PIN) after the server refused it, a sale approved without the member's QR (manager PIN). The till posts them at once when online and queues them in
// localStorage when offline (storage.QueuedAudit), replaying the queue on sync. Each entry carries its own id so a
// retry never writes twice.
import { z } from "zod";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { actorOf, json, readBody, withStaff } from "@/server/pos/http";
import { Uuid } from "@/server/pos/schemas";

const ACTIONS = { "drawer.open": "pos.drawer_open", "training.start": "pos.training_start", "training.end": "pos.training_end", "outbox.discard": "pos.outbox_discard", "sale.member_qr_override": "pos.member_qr_override" } as const;

const Entry = z.object({
  id: Uuid,
  action: z.enum(["drawer.open", "training.start", "training.end", "outbox.discard", "sale.member_qr_override"]),
  at: z.string().datetime({ offset: true }),
  staffId: z.string().max(64).optional(), // who the till says did it: recorded as a claim (data.claimedBy), never as the actor
  staffName: z.string().max(80).optional(),
  note: z.string().trim().max(200).optional(),
});
const Body = z.object({ entries: z.array(Entry).min(1).max(50) });

export const POST = withStaff(async (req, pos) => {
  const b = await readBody(req, Body);
  const storeId = pos.device.storeId;
  let written = 0;
  for (const e of b.entries) {
    const dup = await db.auditLog.findFirst({ where: { entity: "Device", entityId: pos.device.id, action: ACTIONS[e.action], data: { path: "$.clientId", equals: e.id } }, select: { id: true } });
    if (dup) continue;
    // The actor is always who is signed in; what the till says about who did it is a claim, kept beside it.
    const claimedBy = e.staffId && e.staffId !== pos.user.id ? { id: e.staffId, ...(e.staffName && { name: e.staffName }) } : null;
    const late = Date.now() - Date.parse(e.at) > 60_000;
    await audit(db, actorOf(pos), ACTIONS[e.action], {
      storeId,
      entity: "Device",
      entityId: pos.device.id,
      data: { clientId: e.id, at: e.at, device: pos.device.name, ...(e.note && { note: e.note }), ...(late && { offline: true }), ...(claimedBy && { claimedBy }) },
    });
    written++;
  }
  return json({ ok: true, written });
});
