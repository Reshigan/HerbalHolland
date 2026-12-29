// Route-handler plumbing for /api/pos/*: device + staff authentication, JSON bodies
// validated with zod, and domain errors mapped to { error } responses with proper codes.
import { NextResponse } from "next/server";
import { prismaCode } from "@/server/db";
import { ZodError, type ZodType } from "zod";
import { getDevice, getPosStaff } from "@/server/auth";
import { reportFailure } from "@/server/alerts";
import { background } from "@/server/background";
import { SaleError } from "@/server/sales";
import { OrderError } from "@/server/orders";
import { CustomerError } from "@/server/customers";
import { StockError } from "@/server/inventory";
import { LoyaltyError } from "@/server/loyalty";
import { EventError } from "@/server/events";
import { VoucherError } from "@/server/shop/vouchers";
import { TradeAccountError } from "@/server/trade/accounts";
import { TradeOrderError } from "@/server/trade/orders";
import { TradeLedgerError } from "@/server/trade/ledger";
import type { Actor } from "@/server/audit";
import { readCapped } from "@/lib/body";
import { sameOrigin } from "@/lib/same-origin";

export class PosError extends Error {
  constructor(message: string, public status = 400, public code?: string) {
    super(message);
  }
}

const NO_STORE = { "cache-control": "no-store" };

export const json = <T>(data: T, status = 200) => NextResponse.json(data, { status, headers: NO_STORE });
export const fail = (status: number, error: string, code?: string) => NextResponse.json({ error, ...(code && { code }) }, { status, headers: NO_STORE });

export type PosDevice = NonNullable<Awaited<ReturnType<typeof getDevice>>>;
export type PosStaff = NonNullable<Awaited<ReturnType<typeof getPosStaff>>>;

export const actorOf = (pos: PosStaff): Actor => ({ type: "USER", id: pos.user.id, name: pos.user.name });

function handleError(e: unknown) {
  if (e instanceof PosError) return fail(e.status, e.message, e.code);
  if (e instanceof ZodError) return fail(400, e.issues[0]?.message ?? "Invalid request");
  if (
    e instanceof SaleError || e instanceof OrderError || e instanceof CustomerError || e instanceof StockError || e instanceof LoyaltyError || e instanceof EventError || e instanceof VoucherError ||
    e instanceof TradeAccountError || e instanceof TradeOrderError || e instanceof TradeLedgerError
  )
    return fail(422, e.message);
  if (prismaCode(e) === "P2002") return fail(409, "That's already on record for another member or sale");
  if (prismaCode(e) === "P2025") return fail(404, "Not found");
  background("POS API report", reportFailure(e, "POS API")); // unexpected (a sale that won't sync, say): logged and emailed to ops, without holding up the answer
  return fail(500, "Something went wrong on our side. Please try again");
}

// The device and PIN cookies go with any request the browser makes, so a change (anything but a read) must come from
// the till's own pages, never from a page on another site.
const READS = new Set(["GET", "HEAD", "OPTIONS"]);
const crossSite = (req: Request) => !READS.has(req.method) && !sameOrigin(req.headers, req.url);
const CROSS_SITE = () => fail(403, "This request didn't come from the till", "CROSS_SITE");

/** Device-authenticated handler (pairing is done; no staff PIN needed, e.g. the lock screen). */
export function withDevice<C = unknown>(handler: (req: Request, device: PosDevice, ctx: C) => Promise<Response>) {
  return async (req: Request, ctx: C) => {
    if (crossSite(req)) return CROSS_SITE();
    try {
      const device = await getDevice();
      if (!device) return fail(401, "This device isn't paired to a store", "UNPAIRED");
      return await handler(req, device, ctx);
    } catch (e) {
      return handleError(e);
    }
  };
}

/** Device + staff session (PIN) authenticated handler. */
export function withStaff<C = unknown>(handler: (req: Request, pos: PosStaff, ctx: C) => Promise<Response>) {
  return async (req: Request, ctx: C) => {
    if (crossSite(req)) return CROSS_SITE();
    try {
      const pos = await getPosStaff(); // reads the device too, so it is only asked for again when nobody is signed in
      if (!pos && !(await getDevice())) return fail(401, "This device isn't paired to a store", "UNPAIRED");
      if (!pos || pos.user.storeId !== pos.device.storeId) return fail(401, "Enter your PIN to continue", "LOCKED");
      // A staff phone (the Team app) works through its own pages and /api/team; every till endpoint refuses it, so
      // a phone never reaches members, vouchers, shifts, sales or stock counts meant for the till.
      tillOnly(pos.device);
      return await handler(req, pos, ctx);
    } catch (e) {
      return handleError(e);
    }
  };
}

export const PHONE_DEVICE = "This is a staff phone. Shifts, sales, refunds, payments and handovers happen on the till";
/** Refuses a staff phone (the Team app) where only a till may act: shifts, sales, refunds, payments and handovers. */
export function tillOnly(device: { kind: string }) {
  if (device.kind === "PHONE") throw new PosError(PHONE_DEVICE, 403, "PHONE_DEVICE");
}

/** withStaff for a till's own work: a staff phone gets 403 PHONE_DEVICE. */
export function withTill<C = unknown>(handler: (req: Request, pos: PosStaff, ctx: C) => Promise<Response>) {
  return withStaff<C>(async (req, pos, ctx) => {
    tillOnly(pos.device);
    return handler(req, pos, ctx);
  });
}

/** Unauthenticated handler (pairing) with the same error mapping and cross-site check (pairing sets the device cookie). */
export function open<C = unknown>(handler: (req: Request, ctx: C) => Promise<Response>) {
  return async (req: Request, ctx: C) => {
    if (crossSite(req)) return CROSS_SITE();
    try {
      return await handler(req, ctx);
    } catch (e) {
      return handleError(e);
    }
  };
}

export async function readBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
  // JSON only: a page on another site can't send that without the browser asking first (no cross-site form posts).
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new PosError("Expected a JSON body", 415);
  const buf = await readCapped(req, 256_000); // a full 200-line sale is ~25 KB
  if (!buf) throw new PosError("That request is too large", 413);
  let raw: unknown;
  try {
    raw = JSON.parse(buf.toString("utf8"));
  } catch {
    throw new PosError("Expected a JSON body");
  }
  return schema.parse(raw);
}
