"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { notifyCustomer, sendBulk } from "@/server/messaging";
import { guard, DENIED, fail, done, flashTo, type ActionState } from "@/server/hq/guard";
import { affectedCustomers, affectedGuests } from "@/server/hq/batches";
import { str, opt, parseNum } from "@/server/hq/form";
import type { Prisma } from "@/generated/prisma/client";
import { inBatches } from "@/lib/json-list";

const RESULTS = ["PASS", "FAIL", "PENDING", "N/A"];

export async function saveLabResults(batchId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const g = await guard("network");
  if (!g) return DENIED;
  const fields: Record<string, string> = {};
  const pct = (k: string) => {
    const v = parseNum(str(fd, k));
    if (v != null && (v < 0 || v > 100)) fields[k] = "0–100%";
    return v;
  };
  const thc = pct("thc"), cbd = pct("cbd"), moisturePct = pct("moisturePct");
  const panel = Object.fromEntries(["microbials", "mycotoxins", "pesticides", "heavyMetals", "residualSolvents"].map((k) => [k, RESULTS.includes(str(fd, k)) ? str(fd, k) : "PENDING"]));
  const terpenes = fd.getAll("terpName").map((n, i) => ({ name: String(n).trim(), pct: parseNum(String(fd.getAll("terpPct")[i] ?? "")) })).filter((t) => t.name && t.pct != null);
  if (Object.keys(fields).length) return fail("Check the highlighted fields.", fields);
  const batch = await db.batch.findUnique({ where: { id: batchId } });
  if (!batch) return fail("Batch not found.");
  const labResults = { ...((batch.labResults as Record<string, unknown>) ?? {}), ...panel, moisturePct, terpenes } as Prisma.InputJsonValue;
  await db.batch.update({ where: { id: batchId }, data: { thc, cbd, labName: opt(fd, "labName"), coaRef: opt(fd, "coaRef"), labResults } });
  const failed = Object.entries(panel).filter(([, v]) => v === "FAIL").map(([k]) => k);
  await audit(db, g.actor, "batch.lab_results", { entity: "Batch", entityId: batchId, data: { code: batch.code, thc, cbd, coaRef: opt(fd, "coaRef"), failed } });
  revalidatePath(`/hq/batches/${batchId}`);
  return done(failed.length && batch.status === "RELEASED" ? `Saved. ${failed.join(", ")} failed, so quarantine the batch below.` : "Lab results saved.");
}

export async function setBatchStatus(batchId: string, to: "QUARANTINE" | "RELEASED" | "RECALLED", _: ActionState, fd: FormData): Promise<ActionState> {
  const g = await guard("network");
  if (!g) return DENIED;
  const batch = await db.batch.findUnique({ where: { id: batchId }, include: { variant: { include: { product: { select: { name: true } } } } } });
  if (!batch) return fail("Batch not found.");
  const reason = str(fd, "reason");
  if (to !== "RELEASED" && reason.length < 5) return fail("Give a reason. It's shown to stores and kept on the audit trail.", { reason: "Required" });
  if (to === "RELEASED" && batch.status !== "QUARANTINE") return fail(batch.status === "RECALLED" ? "A recalled batch can't be released." : "Only quarantined batches can be released.");
  if (to === "QUARANTINE" && batch.status !== "RELEASED") return fail("Only released batches can be quarantined.");
  if (to === "RECALLED") {
    if (batch.status === "RECALLED") return fail("This batch is already recalled.");
    if (str(fd, "confirm").toUpperCase() !== batch.code.toUpperCase()) return fail(`Type the batch code ${batch.code} to confirm the recall.`);
  }

  // Only from the status it was read at: a second submit of the same form finds it moved and stops, so a recall
  // posts its notice and texts its buyers once.
  const moved = await db.batch.updateMany({ where: { id: batchId, status: batch.status }, data: { status: to, statusReason: to === "RELEASED" ? (reason || "Released after review") : reason } });
  if (!moved.count) return fail("This batch was changed a moment ago. Refresh to see it.");
  const name = `${batch.variant.product.name} · ${batch.variant.name}`;
  let notified = 0;
  let announcementId: string | undefined;
  if (to === "RECALLED") {
    announcementId = await recallNotice(batch.code, name, reason);
    notified = await notifyRecall(batch, name, reason);
  }
  const action = { QUARANTINE: "batch.quarantine", RELEASED: "batch.release", RECALLED: "batch.recall" }[to];
  await audit(db, g.actor, action, { entity: "Batch", entityId: batchId, data: { code: batch.code, from: batch.status, reason, notified, announcementId } });
  revalidatePath(`/hq/batches/${batchId}`);
  revalidatePath("/hq/batches");
  if (to === "RECALLED") flashTo(`/hq/batches/${batchId}`, `Batch recalled. ${notified} customer${notified === 1 ? "" : "s"} notified by SMS and every store has a recall notice to acknowledge.`);
  flashTo(`/hq/batches/${batchId}`, to === "QUARANTINE" ? "Batch quarantined. It can't be sold or shipped until released." : "Batch released for sale.");
}

/** The stores' recall notice for the batch: made once (a run that stopped before it gets it on the next). */
async function recallNotice(code: string, name: string, reason: string) {
  const title = `Recall: ${name}, batch ${code}`;
  const have = await db.announcement.findFirst({ where: { kind: "RECALL", title }, select: { id: true } });
  if (have) return have.id;
  const a = await db.announcement.create({
    data: {
      kind: "RECALL",
      audience: "ALL",
      requiresAck: true,
      title,
      body: `Stop selling batch ${code} of ${name} immediately. Reason: ${reason}\n\nThe tills and web shop already block this batch. Count what you hold, keep it aside, and return it on your next stock order or book it out as RECALL. Members who bought it have been contacted by SMS.`,
    },
  });
  return a.id;
}

/** Texts the batch's buyers who have no recall notice yet; returns how many it texted. Safe to run again after a run that stopped. */
async function notifyRecall(batch: { id: string; variantId: string; code: string }, name: string, reason: string) {
  const start = "Herbal Holland: important product notice.";
  const tag = `(batch ${batch.code})`; // the message log is searched for it to see who already has theirs
  const customers = await affectedCustomers(batch);
  const told = await inBatches(customers.map((c) => c.id), (part) =>
    db.messageLog.findMany({ where: { customerId: { in: part }, status: "SENT", body: { startsWith: start, contains: tag } }, select: { customerId: true }, distinct: ["customerId"] }),
  );
  const have = new Set(told.map((t) => t.customerId));
  const todo = customers.filter((c) => !have.has(c.id));
  const msg = `${start} Please stop using ${name} ${tag} and return it to any Herbal Holland store for a full refund. Reason: ${reason}`;
  for (let i = 0; i < todo.length; i += 50) await Promise.all(todo.slice(i, i + 50).map((c) => notifyCustomer(c, msg)));
  // Customers who bought without joining, by the number they left (a member's own number has the notice already).
  const members = new Set(customers.map((c) => c.phone));
  const guests = (await affectedGuests(batch)).filter((p) => !members.has(p));
  const toldGuests = await inBatches(guests, (part) => db.messageLog.findMany({ where: { to: { in: part }, status: "SENT", body: { startsWith: start, contains: tag } }, select: { to: true }, distinct: ["to"] }));
  const had = new Set(toldGuests.map((t) => t.to));
  const todoGuests = guests.filter((p) => !had.has(p));
  await sendBulk(todoGuests.map((to) => ({ to, channel: "SMS" as const, body: msg })), "TRANSACTIONAL");
  return todo.length + todoGuests.length;
}

/** For a recall whose texts were cut off midway: sends the notice to the buyers who have not had it. */
export async function resendRecallNotices(batchId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  void fd;
  const g = await guard("network");
  if (!g) return DENIED;
  const batch = await db.batch.findUnique({ where: { id: batchId }, include: { variant: { include: { product: { select: { name: true } } } } } });
  if (!batch) return fail("Batch not found.");
  if (batch.status !== "RECALLED") return fail("Only a recalled batch has recall notices to send.");
  const name = `${batch.variant.product.name} · ${batch.variant.name}`;
  const announcementId = await recallNotice(batch.code, name, batch.statusReason ?? "");
  const notified = await notifyRecall(batch, name, batch.statusReason ?? "");
  await audit(db, g.actor, "batch.recall_notices", { entity: "Batch", entityId: batchId, data: { code: batch.code, notified, announcementId } });
  revalidatePath(`/hq/batches/${batchId}`);
  return done(notified ? `${notified} customer${notified === 1 ? "" : "s"} who had no notice yet ${notified === 1 ? "was" : "were"} sent one by SMS.` : "Every customer we can text who bought from this batch already has the notice.");
}
