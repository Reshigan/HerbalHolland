// Till sales: history (GET) and posting (POST, idempotent on the client-generated Sale.id,
// so queued offline sales can be retried safely). Domain: sales.postPosSale, which hands a
// trade sale (`trade.tradeAccountId`) to postTradeSale: WHOLESALE, ex-VAT prices, the
// account's buyer block, "On account" within its credit terms, never offline.
import { db } from "@/server/db";
import { postPosSale, undoHalfSale, type PosSaleInput } from "@/server/sales";
import { quote } from "@/server/pricing";
import { actorOf, json, readBody, withStaff, PosError, withTill } from "@/server/pos/http";
import { audit } from "@/server/audit";
import { SaleBody } from "@/server/pos/schemas";
import { receipt, salesHistory } from "@/server/pos/receipts";
import { normalisePhone } from "@/lib/sa";
import { POINT_VALUE_CENTS } from "@/lib/loyalty-rules";

export const GET = withStaff(async (req, pos) => {
  const sp = new URL(req.url).searchParams;
  return json(await salesHistory(pos.device.storeId, { q: sp.get("q") ?? undefined, before: sp.get("before") ?? undefined }));
});

export const POST = withTill(async (req, pos) => {
  const b = await readBody(req, SaleBody);
  const storeId = pos.device.storeId;

  const [existing, open] = await Promise.all([
    db.sale.findUnique({ where: { id: b.id }, select: { storeId: true } }),
    db.shift.findFirst({ where: { storeId, deviceId: pos.device.id, closedAt: null }, select: { id: true } }),
  ]);
  if (existing) {
    if (existing.storeId !== storeId) throw new PosError("That sale belongs to another store", 409);
    if (!(await undoHalfSale(b.id))) return json({ receipt: await receipt(b.id, storeId), duplicate: true, invoiceTo: null });
  }

  // Attribution: offline sales keep the staff member who rang them up (same store, active).
  let staff = { id: pos.user.id, name: pos.user.name };
  if (b.offline && b.staffId && b.staffId !== pos.user.id) {
    const u = await db.user.findFirst({ where: { id: b.staffId, storeId, active: true }, select: { id: true, name: true } });
    if (u) staff = u;
  }

  let shiftId: string | null;
  let lateFor: string | null = null; // the closed shift an offline sale was rung up on
  if (!b.offline) {
    if (!open) throw new PosError("Open a shift on this till before selling", 409, "NO_SHIFT");
    shiftId = open.id;
  } else {
    // A queued sale keeps the shift it was rung up on, unless that shift was cashed up meanwhile: its count is
    // final, so the cash would be in no cash-up. It goes to the shift open on this till now, and is flagged either way.
    const given = b.shiftId ? await db.shift.findFirst({ where: { id: b.shiftId, storeId }, select: { id: true, closedAt: true } }) : null;
    lateFor = given?.closedAt ? given.id : null;
    shiftId = (lateFor ? open?.id : given?.id) ?? open?.id ?? given?.id ?? null;
  }

  // Trade-sale mode: the account's billing address gets the tax invoice (unless another address was given).
  const account = b.trade ? await db.tradeAccount.findUnique({ where: { id: b.trade.tradeAccountId }, select: { email: true } }) : null;
  if (b.trade && !account) throw new PosError("Unknown trade account", 404);

  // Medicines Act s18A: points (an incentive) can't pay for medicines (licensed, or the noIncentives classes).
  if (!b.offline && !b.trade && b.pointsRedeemed) {
    const q = await quote({ storeId, channel: "POS", items: b.lines, code: b.promoCode, customerId: b.customerId });
    const eligible = q.lines.filter((l) => !l.noEarn).reduce((s, l) => s + l.totalCents, 0);
    if (b.pointsRedeemed * POINT_VALUE_CENTS > eligible) throw new PosError("Points can't be used towards medicines (licensed or CBD supplements)", 422);
  }

  // A member taken offline by their mobile (not their card): resolved by phone here; member numbers by sales.postPosSale.
  let customerId = b.customerId ?? null;
  let memberNo = b.memberNo ?? null;
  const phone = !customerId && memberNo && !/^HH\d{7}$/i.test(memberNo) ? normalisePhone(memberNo) : null;
  if (phone) {
    customerId = (await db.customer.findUnique({ where: { phone }, select: { id: true } }))?.id ?? null;
    memberNo = null;
  }

  // A queued offline sale keeps the time it was rung up, from the last 7 days only (else it's dated when it arrives).
  const now = Date.now();
  const createdAt = b.createdAt && Date.parse(b.createdAt) < now && Date.parse(b.createdAt) > now - 7 * 86_400_000 ? b.createdAt : undefined;
  const input: PosSaleInput = {
    id: b.id,
    number: b.number,
    seq: b.seq,
    createdAt,
    offline: !!b.offline,
    shiftId,
    customerId,
    memberNo,
    guest: b.guest ?? null,
    soldById: b.soldById ?? null, // a dispenser completed the sale for whoever built the basket (checked: active here)
    lines: b.lines,
    promoCode: b.promoCode || null,
    pointsRedeemed: b.pointsRedeemed ?? 0,
    payments: b.payments,
    ageCheck: b.ageCheck,
    memberScanned: b.memberScanned ?? false, // the till's word: a request that leaves it out hasn't scanned (it can't be omitted to skip the rule)
    buyer: b.buyer ?? null,
    invoiceEmail: b.invoiceEmail || null,
    trade: b.trade ? { tradeAccountId: b.trade.tradeAccountId } : null,
    compCode: b.compCode || null,
  };
  const r = await postPosSale(input, { storeId, deviceId: pos.device.id, staffId: staff.id, staffName: staff.name });
  // The seller on an offline sale is whatever the till said: when it isn't who's signed in, record who synced it.
  if (!r.duplicate && staff.id !== pos.user.id)
    await audit(db, actorOf(pos), "sale.offline_attributed", { storeId, entity: "Sale", entityId: r.sale.id, data: { number: r.sale.number, claimedSeller: staff } });
  if (!r.duplicate && lateFor)
    await audit(db, actorOf(pos), "sale.after_cash_up", { storeId, entity: "Sale", entityId: r.sale.id, data: { number: r.sale.number, closedShift: lateFor, postedTo: shiftId, totalCents: r.sale.totalCents } });
  const [dto, customer] = await Promise.all([
    receipt(r.sale.id, storeId),
    customerId ? db.customer.findUnique({ where: { id: customerId }, select: { email: true } }) : null,
  ]);
  const invoiceTo = b.trade ? b.invoiceEmail || account!.email : b.invoiceEmail || customer?.email || null;
  return json({ receipt: dto, duplicate: r.duplicate, invoiceTo }, r.duplicate ? 200 : 201);
});
