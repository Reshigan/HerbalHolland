"use client";
import { createContext, useContext } from "react";
import type { BootData, BootShift, OrderCard, ReceiptDTO, StaffTile, ZReport } from "@/server/pos/types";
import type { DisplaySettings, OutboxItem, QueuedAudit, SalePayload } from "./lib/storage";
import type { PrinterSettings } from "./lib/print";
import type { TrainingState } from "./lib/training";
import type { DisplaySnapshot } from "./lib/display";

export type OrderScan = string | { order: OrderCard; memberNo: string };

/** `drawer`: kick the cash drawer with the receipt (cash sales on a paired printer). */
export type PrintDoc = { kind: "receipt"; receipt: ReceiptDTO; changeCents?: number; drawer?: boolean } | { kind: "z"; report: ZReport };

export type PosCtx = {
  boot: BootData;
  me: StaffTile;
  online: boolean;
  outbox: OutboxItem[];
  /** Queued sales the tablet could not save (storage full): held in memory, so the till must stay open until they sync. */
  unsaved: boolean;
  syncing: boolean;
  orders: OrderCard[] | null;
  ordersAt: string | null;
  setShift: (s: BootShift | null) => void;
  refreshBoot: () => Promise<unknown>;
  refreshOrders: () => Promise<void>;
  syncNow: () => Promise<void>;
  /** Queues a paid sale to sync later. False when the tablet could not save it (it is kept in memory for this session). */
  queueSale: (p: SalePayload, totalCents: number) => boolean;
  /** Drops a queued offline sale the server refused (e.g. one tendered with a gift voucher): manager PIN, audited. */
  discardQueued: (id: string) => void;
  /** Writes a sensitive till action to the audit log as whoever is signed in (queued while offline). */
  recordAudit: (action: QueuedAudit["action"], note?: string) => void;
  adjustStock: (moves: { variantId: string; qty: number }[]) => void;
  commitSeq: (seq: number) => void;
  nextNumber: () => { seq: number; number: string };
  lock: () => void;
  /** Hands the till to a dispenser or a manager (PIN), then runs `then`. Who was signed in is offered the till back:
   *  `handBack` "now" right after `then` (a quick approval; the default for a manager), "later" on handoffDone(). */
  switchUser: (reason: "dispenser" | "manager", then?: () => void, opts?: { handBack?: "now" | "later" }) => void;
  /** The sale or refund a switched-in person finished: offer "Back to <name>" (PIN) or lock. No-op without a hand-off. */
  handoffDone: () => void;
  /** Who built the basket when a dispenser stepped in to complete the sale (null otherwise): the sale carries them as
   *  `soldById`, so commission credits the seller; the dispenser stays on the sale as staff. */
  soldBy: StaffTile | null;
  print: (doc: PrintDoc) => void;
  setBusy: (busy: boolean) => void;
  goTo: (tab: PosTab) => void;
  /** A scanned order collection QR ("HHORDER:…") waiting for the Orders board to open its handover, or an order picked from a scanned member's list. */
  orderScan: OrderScan | null;
  openOrderScan: (scan: OrderScan) => void;
  clearOrderScan: () => void;
  toast: (msg: string, tone?: "ok" | "warn" | "error") => void;
  // ── Till hardware & modes ──
  /** Receipt printer set-up on this device (lib/print.ts); prints fall back to the browser dialog when none is paired. */
  printer: PrinterSettings;
  setPrinter: (p: PrinterSettings) => void;
  /** Kicks the cash drawer: "cash" after a cash tender (honours the setting), "manual" needs the manager PIN and is audited. */
  openDrawer: (reason: "cash" | "manual") => void;
  /** Training mode (sandbox): null when off. Starting and exiting need a manager's PIN. */
  training: TrainingState | null;
  startTraining: () => void;
  exitTraining: () => void;
  showTour: () => void;
  /** Keeps a practice receipt so the Sales tab can show and re-print it (never posted). */
  trainingSale: (receipt: ReceiptDTO) => void;
  /** Customer display: publish what the customer may see (BroadcastChannel + the paired screen's feed). */
  display: (snapshot: DisplaySnapshot) => void;
  displaySettings: DisplaySettings | null;
  setDisplaySettings: (d: DisplaySettings | null) => void;
  /** Idle messages for the customer display (brand lines, deals never on medicines, the next event). */
  idleMessages: string[];
};

export type PosTab = "sell" | "orders" | "sales" | "stock" | "shift";

export const PosContext = createContext<PosCtx | null>(null);

export function usePos() {
  const c = useContext(PosContext);
  if (!c) throw new Error("usePos must be used inside the till");
  return c;
}
