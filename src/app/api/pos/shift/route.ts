// Till shift: current shift with a live X-report (GET), open with a counted float, and
// close with a denomination count → Z-report, printed at the till and emailed to the store.
import { z } from "zod";
import { json, PosError, readBody, withStaff, withTill } from "@/server/pos/http";
import { Uuid } from "@/server/pos/schemas";
import { currentShift } from "@/server/pos/bootstrap";
import { blindReport, cashMovement, closeShift, openShift, referralPayout, zReport } from "@/server/pos/shift";
import { EXPENSE_CATEGORIES } from "@/lib/expenses";
import { canApproveAtTill, isTillManager } from "@/lib/pos-refund";
import { countCash, DENOMINATIONS } from "@/components/pos/lib/rules";

export const GET = withStaff(async (_req, pos) => {
  const shift = await currentShift(pos.device);
  const report = shift ? await zReport(shift.id) : null;
  // Blind cash-up: only a manager sees what the drawer should hold while the shift is open.
  return json({ shift, report: report && !isTillManager(pos.user.role) ? blindReport(report) : report });
});

// Denomination (cents) → number of notes/coins; unknown denominations are ignored.
const Counts = z
  .record(z.string(), z.number().int().min(0).max(100_000))
  .transform((c) => Object.fromEntries(DENOMINATIONS.map((d) => [String(d), c[String(d)] ?? 0])));

const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("open"), floatCents: z.number().int().min(0).max(5_000_000).optional(), counts: Counts.optional(),
    // The till's own id for the shift, so a repeat finds it; `openedAt` and who opened it come with one opened offline.
    id: Uuid.optional(), openedAt: z.string().datetime().optional(), staffId: z.string().min(1).max(64).optional(),
  }),
  z.object({ action: z.literal("close"), shiftId: z.string().min(1), counts: Counts, notes: z.string().trim().max(500).optional() }),
  z.object({
    action: z.literal("movement"),
    shiftId: z.string().min(1),
    kind: z.enum(["PAID_OUT", "DROP", "CASH_IN"]),
    amountCents: z.number().int().min(1).max(5_000_000),
    reason: z.string().trim().min(1).max(200),
    category: z.enum(EXPENSE_CATEGORIES).optional(),
    id: Uuid.optional(), // the till's own id for it, so a repeat isn't booked twice
  }),
  z.object({ action: z.literal("referral_payout"), shiftId: z.string().min(1), customerId: z.string().min(1), amountCents: z.number().int().min(1).max(200_000) }),
]);

export const POST = withTill(async (req, pos) => {
  const b = await readBody(req, Body);
  if (b.action === "open") {
    const floatCents = b.counts ? countCash(b.counts) : (b.floatCents ?? 100_000);
    await openShift(pos, floatCents, b.counts, b.id ? { id: b.id, openedAt: b.openedAt, staffId: b.staffId } : undefined);
    return json({ shift: await currentShift(pos.device) }, 201);
  }
  if (b.action === "movement") {
    // Cash in or out of the drawer mid-shift is a manager's call (they sign for it), like a refund.
    if (!canApproveAtTill(pos.user.role)) throw new PosError("A manager has to sign in to move cash in or out of the drawer", 403, "MANAGER_REQUIRED");
    await cashMovement(pos, b.shiftId, b.kind, b.amountCents, b.reason, b.category, b.id);
    const report = await zReport(b.shiftId);
    return json({ report }, 201);
  }
  if (b.action === "referral_payout") {
    if (!canApproveAtTill(pos.user.role)) throw new PosError("A manager has to sign in to pay referral credit out in cash", 403, "MANAGER_REQUIRED");
    const paid = await referralPayout(pos, b.shiftId, b.customerId, b.amountCents);
    return json({ ...paid, report: await zReport(b.shiftId) }, 201);
  }
  return json({ report: await closeShift(pos, b.shiftId, b.counts, b.notes) });
});
