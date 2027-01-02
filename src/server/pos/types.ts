// JSON shapes exchanged between the POS client (/pos) and its route handlers (/api/pos/*).
// Type-only: safe to import from client components.
import type { Guest } from "@/lib/guest";
import type { ComplianceSettings, RegClass } from "@/lib/compliance";
import type { PromoInput } from "@/lib/promotions";
import type { PriceListRule } from "@/lib/pricing-rules";
import type { MoneyPart } from "@/lib/pos-refund";

export type { TierKey } from "@/lib/loyalty-rules";
import type { TierKey } from "@/lib/loyalty-rules";
export type AgeCheckKind = "NONE" | "ID_SIGHTED" | "ID_NUMBER" | "VERIFIED";
/**
 * VOUCHER is a gift voucher (its code in `reference`): looked up and redeemed on the server, so never on a queued sale.
 * ACCOUNT is a trade account's credit terms (trade-sale mode only; `reference` = the account number): invoiced on the
 * account's ledger, never money at the till, so never on a queued sale either.
 */
export type TenderMethod = "CARD" | "CASH" | "PAYSHAP" | "EFT" | "VOUCHER" | "ACCOUNT";
export type TapProviderKind = "SIMULATED" | "HALO_APPLINK" | "YOCO" | "EXTERNAL";

export type StaffTile = { id: string; name: string; role: string; canDispense: boolean };

export type SessionInfo = {
  device: { id: string; name: string; prefix: string };
  store: { id: string; code: string; name: string; suburb: string; city: string };
  staff: StaffTile[];
  me: StaffTile | null;
  demo: boolean;
  /** Medical mode: only then do dispensers and licensed medicines exist. Adult use has neither. */
  medical?: boolean;
};

export type BootVariant = {
  id: string;
  sku: string;
  code: string | null; // product code from the category's number range
  barcode: string | null;
  name: string;
  grams: number | null;
  rrpCents: number;
  shelfCents: number | null; // franchisee's own shelf price
  markdownPct: number; // near-expiry markdown on the next lot to sell
  onHand: number;
  available: number; // on hand − open online reservations
};

export type BootProduct = {
  id: string;
  slug: string;
  name: string;
  brand: string;
  tagline: string | null;
  categoryId: string;
  regClass: RegClass;
  strain: string | null;
  tobaccoRelated: boolean;
  featured: boolean;
  image?: string | null; // main product photo (tills cached before photos have none: generated art shows)
  variants: BootVariant[];
  facts?: BootFacts | null; // food, supplements and skin care (tills cached before product facts have none)
};

/** What's in a pack, for members who ask at the counter: net content, ingredients and declared allergens. */
export type BootFacts = { netContent: number | null; netUnit: string | null; ingredients: string | null; allergens: string[] };

/** Promotion as cached on the till: engine input plus its schedule (evaluated at sale time offline). */
export type BootPromotion = PromoInput & {
  description: string | null;
  startsAt: string;
  endsAt: string;
  days: number[];
  startMinute: number | null;
  endMinute: number | null;
  firstPurchaseOnly?: boolean; // welcome gift: only the server can tell a member has never bought (never applied offline)
};

/** Limited release governing some of this till's variants (live, or opening later). The server enforces its rules. */
export type BootDrop = {
  id: string;
  slug: string;
  name: string;
  variantIds: string[];
  startsAt: string;
  endsAt: string | null;
  earlyTier: TierKey | null;
  earlyMinutes: number;
  perMemberLimit: number;
  membersOnly: boolean;
};

export type BootPriceList = Omit<PriceListRule, "startsAt" | "endsAt" | "createdAt"> & {
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
};

/** `unsynced`: opened on the till while it was offline, not on the server yet (the till sends it when it reconnects). */
export type BootShift = { id: string; openedAt: string; openingFloatCents: number; openedBy: string; unsynced?: { staffId: string; counts?: Record<string, number> } };

export type BootStore = {
  id: string;
  code: string;
  name: string;
  legalName: string;
  vatNumber: string | null;
  vatRegistered: boolean;
  addressLine: string;
  suburb: string;
  city: string;
  postalCode: string;
  phone: string | null;
  email: string | null;
  licences: RegClass[];
  licenceRef: string | null;
  receiptFooter: string | null;
  regionId: string;
  /** The ShapID the store's bank issued (store settings): the till offers PayShap only when it's set. Tills cached before this field have none. */
  payshapId?: string | null;
};

export type BootData = {
  version: 1;
  fetchedAt: string;
  device: { id: string; name: string; prefix: string; seq: number };
  store: BootStore;
  staff: StaffTile[];
  categories: { id: string; slug: string; name: string; icon: string }[];
  products: BootProduct[];
  promotions: BootPromotion[];
  priceLists: BootPriceList[];
  drops?: BootDrop[]; // optional: tills cached before drops existed
  settings: {
    compliance: ComplianceSettings;
    loyalty: { earnPer100: number; minRedeem: number; maxRedeemPct: number; tierSavingsPct: Record<TierKey, number>; affiliateCashMinCents?: number; noStackOnSpecials?: boolean }; // optional: tills cached before it existed
  };
  shift: BootShift | null;
  /** The store's next event (for the till's quiet-hours dashboard); tills cached before this field have none. */
  nextEvent?: { title: string; startsAt: string; endsAt: string } | null;
  tapProvider: TapProviderKind;
  joinUrl: string; // Herbal Holland Rewards self-registration link for this store
};

// ── Trade (wholesale) ───────────────────────────────────────────────────────

/**
 * A trade account as the till's lookup returns it (POST /api/pos/trade/accounts): approved accounts, and those on
 * hold (who may still pay in money), with their terms and what may still go on account right now.
 */
export type TradeAccountDTO = {
  id: string;
  number: string; // TA-000123
  name: string; // trading name
  legalName: string;
  vatNumber: string | null;
  status: "APPROVED" | "ON_HOLD";
  terms: "PREPAID" | "ACCOUNT";
  classes: string[]; // the ranges it may buy (never THC)
  creditLimitCents: number;
  paymentDays: number;
  balanceCents: number; // what it owes on its ledger
  availableCents: number; // what may still go on account (0 unless APPROVED on ACCOUNT terms)
  licenceProblem: string | null; // a required licence missing, waiting for HQ or lapsed: no trade sale until it's sorted
};

/** A trade click & collect order on the till's order board (alongside consumer orders, tagged "Trade · TO-…"). */
export type TradeOrderInfo = {
  id: string;
  number: string; // TO-000123
  account: { number: string; name: string };
  payMethod: "EFT" | "ACCOUNT" | "CARD"; // CARD: taken at this till when the order is handed over
  handlingCents: number; // the store's handling fee, ex VAT (invoiced with the lines at handover)
  reference: string | null; // the buyer's own PO number
};

// ── Pricing ─────────────────────────────────────────────────────────────────

export type QuoteLineDTO = {
  variantId: string;
  qty: number;
  unitPriceCents: number; // after price rules, before promotions
  shelfCents: number;
  rrpCents: number;
  priceRule: string | null;
  grossCents: number;
  discountCents: number;
  totalCents: number;
  vatCents: number;
  promoId?: string;
  noEarn: boolean;
  noPoints?: "special" | "floor"; // "special": deal price (still earns); "floor": earns no points, below the margin floor
  memberSavingsCents: number; // instant Rewards saving vs the walk-in price
  offerCents: number; // My Deals part of discountCents (online only)
  offerName: string | null; // e.g. "15% off Calm CBD Oil"
  exCents?: number; // the line ex VAT (trade quotes: unitPriceCents is the ex-VAT trade price and totalCents = ex + VAT)
  blocked?: string | null; // trade quotes: why this line can't be sold to the account (the trade basket rule), in plain English
};

export type QuoteDTO = {
  lines: QuoteLineDTO[];
  subtotalCents: number;
  discountCents: number; // all deals, My Deals included
  offerCents: number; // My Deals total
  totalCents: number;
  vatCents: number;
  pointsMultiplier: number;
  applied: { id: string; name: string; discountCents: number }[];
  suggestions: { promoId: string; name: string; message: string; productIds: string[]; categoryIds: string[] }[];
  codeError?: string;
  pointsEstimate: number;
  memberSavingsCents: number; // "Rewards savings" on this basket (members)
  joinSavingsCents: number; // walk-ins: what joining Rewards (Seed) would save on this basket now
  /** Trade-sale mode (WHOLESALE quote for a trade account): the lines ex VAT, the account and every blocked line's reason. */
  exCents?: number;
  tradeAccountId?: string | null;
  blocks?: string[];
};

// ── Customers ───────────────────────────────────────────────────────────────

// Each store sees only its own trading: visits and last visit are counted at this till's store.
export type CustomerHit = {
  id: string;
  memberNo: string;
  name: string;
  phone: string; // masked
  tier: TierKey;
  points: number;
  patient: boolean;
  visitsHere: number;
  lastVisitHere: string | null;
};

export type CustomerDetail = {
  id: string;
  memberNo: string;
  firstName: string;
  lastName: string | null;
  phone: string; // masked
  email: string | null;
  tier: TierKey;
  points: number;
  ageCheck: AgeCheckKind;
  ageVerified: boolean;
  age: number | null;
  homeStore: string | null;
  visitsHere: number; // sales at this store only
  lastVisitHere: string | null;
  foundingNo: number | null; // Founding Member number
  tierFloor: { tier: TierKey; until: string } | null; // active guaranteed minimum tier (a founding floor or a referral boost, whichever holds higher)
  offers: { id: string; title: string; endsAt: string }[]; // My Deals on the card (auto-apply online)
  referralCredit?: { code: string; balanceCents: number } | null; // the affiliate wallet voucher, spent as a VOUCHER tender
  patient: {
    authNumber: string;
    prescriber: string;
    prescriberRegNo: string;
    scope: string;
    monthlyLimitGrams: number;
    remainingGrams: number;
    validTo: string;
  } | null;
  offline?: boolean; // taken from the member's card while the till was offline: checked when it reconnects
};

/** A gift voucher looked up at the till (POST /api/pos/vouchers), ready to tender. */
export type VoucherLookupDTO = { code: string; balanceCents: number; amountCents: number; expiresAt: string };

/** Door check-in from an event ticket (HHRSVP:{code}): the member to attach and their event. */
export type CheckInDTO = {
  customer: CustomerDetail;
  event: { id: string; title: string; startsAt: string; endsAt: string };
  first: boolean; // false = the ticket was already checked in
};

// ── Compliance ──────────────────────────────────────────────────────────────

export type BlockKind = "MEMBER" | "AGE" | "UNDERAGE" | "PATIENT" | "QUANTITY" | "DISPENSER" | "LICENCE" | "CHANNEL" | "DAILY_LIMIT" | "DROP" | "TRADE" | "OTHER";

export type ComplianceDTO = {
  ok: boolean;
  blocks: { kind: BlockKind; message: string }[];
  needsAgeCheck: boolean;
  needsPrescription: boolean;
  gramsInCart: number;
  staffCanDispense: boolean;
};

// ── Sales & receipts ────────────────────────────────────────────────────────

export type ReceiptLine = {
  id: string;
  variantId: string;
  name: string;
  variantName: string;
  sku: string;
  qty: number;
  unitPriceCents: number;
  discountCents: number;
  offerCents: number; // My Deals part of discountCents
  totalCents: number;
  vatCents: number;
  exCents?: number; // the line ex VAT (totalCents − vatCents): trade tax invoices print unit ex VAT, VAT and incl (receipts cached before it have none)
  refundedQty: number;
  refundedCents?: number; // what refunds of this line already gave back (its last units come back to exactly what's left)
};

export type ReceiptPayment = {
  method: string;
  amountCents: number;
  tenderedCents: number | null;
  changeCents: number | null;
  provider: string | null;
  reference: string | null; // a gift voucher's code on a VOUCHER tender; the account number on an ACCOUNT tender
  cardBrand: string | null;
  cardLast4: string | null;
  balanceCents?: number | null; // gift voucher: what's left on it (as of printing)
};

/** A gift voucher on a sale: what it paid and what refunds of the sale have already put back (the refund sheet's split). */
export type ReceiptVoucher = { code: string; paidCents: number; refundedCents: number };

/**
 * A WHOLESALE (trade) sale or its credit note: the account, what went on its ledger and when it's due, which is what the tax
 * invoice prints under "On account · due …" and the refund sheet needs for its split (the on-account part comes back
 * as a credit note before any money moves).
 */
export type ReceiptTrade = {
  accountId: string;
  number: string; // TA-000123
  name: string;
  terms: "PREPAID" | "ACCOUNT";
  paymentDays: number;
  onAccountCents: number; // the ACCOUNT tender on this document (negative on a credit note)
  creditedCents: number; // sales: what refunds of it have already put back on the account
  dueAt: string | null; // the ledger invoice's due date when something is on account
  orderNumber: string | null; // TO-… when the sale handed over a trade click & collect order
};

export type ReceiptDTO = {
  id: string;
  number: string;
  kind: "SALE" | "REFUND";
  channel: "POS" | "ONLINE" | "WHOLESALE";
  title: string;
  createdAt: string;
  offline: boolean;
  queued?: boolean; // client-side: not yet synced
  training?: boolean; // client-side: rung up in training mode, never posted, printed with a TRAINING watermark
  refundOf: { id: string; number: string } | null;
  staff: string | null;
  /** Who built the basket when a dispenser (`staff`) completed the sale: "Sold by X · dispensed by Y". Only when they differ. */
  soldBy?: string | null;
  customer: { id: string; name: string; memberNo: string; tier: TierKey; points: number } | null;
  guest?: Guest | null; // not a member: the name, and phone if given
  lines: ReceiptLine[];
  subtotalCents: number;
  discountCents: number; // all deals, My Deals included
  offerCents: number; // My Deals
  offers: string[]; // names of the My Deals used
  memberSavingsCents: number;
  totalCents: number;
  vatCents: number;
  pointsEarned: number;
  pointsRedeemed: number;
  payments: ReceiptPayment[];
  vouchers?: ReceiptVoucher[]; // gift vouchers that paid on this sale (sales only)
  /** Sales: each money tender (card, cash, PayShap, EFT), with what it paid and what refunds already gave back on it (the refund sheet's split). */
  money?: MoneyPart[];
  trade?: ReceiptTrade | null; // WHOLESALE: the trade account and the on-account part
  promoCode: string | null;
  invoiceEmail: string | null;
  buyer: { name: string; address: string; vatNumber?: string } | null;
  note: string | null;
  /** Refunds of this sale, each with where its money went (points as LOYALTY, in cents). */
  refunds: { id: string; number: string; totalCents: number; createdAt: string; payments?: RefundPayment[] }[];
  invoiceUrl: string | null;
};

export type RefundPayment = { method: string; amountCents: number; cardLast4: string | null; reference: string | null };

export type SaleRow = {
  id: string;
  number: string;
  kind: "SALE" | "REFUND";
  channel: "POS" | "ONLINE" | "WHOLESALE";
  createdAt: string;
  totalCents: number;
  customer: string | null;
  staff: string | null;
  soldBy?: string | null; // who built the basket when a dispenser (staff) completed the sale, when they differ
  methods: string[];
  items: number;
  refunded: boolean;
  offline: boolean;
};

// ── Shifts ──────────────────────────────────────────────────────────────────

/** How each mid-shift cash movement reads on a report. */
export const CASH_MOVE_LABEL = { PAID_OUT: "Petty cash", DROP: "Safe drop", CASH_IN: "Float top-up" } as const;

export type ZReport = {
  shiftId: string;
  closed: boolean;
  store: { code: string; name: string; legalName: string; vatNumber: string | null };
  device: { name: string; prefix: string } | null;
  openedAt: string;
  closedAt: string | null;
  openedBy: string;
  closedBy: string | null;
  sales: { count: number; grossCents: number; vatCents: number; netCents: number; discountCents: number; memberSavingsCents: number; units: number };
  refunds: { count: number; totalCents: number };
  /** Where the shift's refunds went, by tender (positive amounts): each refund payment line. Reports cached before it have none. */
  refundTenders?: { method: string; label: string; amountCents: number; count: number }[];
  online: { count: number; grossCents: number };
  tenders: { method: string; label: string; amountCents: number; count: number }[];
  points: { issued: number; redeemed: number };
  cash: {
    floatCents: number;
    cashNetCents: number;
    expectedCents: number;
    countedCents: number | null;
    varianceCents: number | null;
    counts: Record<string, number> | null;
    /** Cash movements in the shift: paid-outs (lower expected), safe drops (counted = drawer + drops) and float top-ups
     *  (already in floatCents). Reports cached before them have none. */
    roundingCents?: number; // cash rounded down to 10c, in the customers' favour
    paidOutCents?: number;
    droppedCents?: number;
    cashInCents?: number;
  };
  movements?: { kind: "PAID_OUT" | "DROP" | "CASH_IN"; amountCents: number; reason: string; by: string; at: string }[];
  takingsCents: number;
  /** A blind X-report (a shift still open, seen by someone other than a manager): what the drawer should hold (expected
   *  cash, cash takings and the cash tender) is left out until the count is in. */
  blind?: boolean;
  /** Licensed medicines dispensed in the shift (tills cached before this field carry none). */
  dispensing?: { count: number; units: number; grams: number; cents: number } | null;
  /** Trade sales in the shift (WHOLESALE: till trade sales and trade orders handed over): ex VAT, VAT, incl, and the part invoiced on account (not money). */
  trade?: { count: number; exCents: number; vatCents: number; inclCents: number; refundCents: number; onAccountCents: number } | null;
  notes: string | null;
  emailedTo: string | null;
};

// ── Online orders ───────────────────────────────────────────────────────────

export type OrderCard = {
  id: string;
  code: string;
  status: "PLACED" | "PICKING" | "READY" | "OUT_FOR_DELIVERY" | "COMPLETED";
  fulfilment: "COLLECT" | "SAME_DAY" | "COURIER";
  paid: boolean;
  dueCents: number;
  totalCents: number;
  pointsRedeemed: number;
  customer: { name: string; phone: string; memberNo: string; ageVerified: boolean };
  lines: { name: string; variantName: string; sku: string; qty: number; licensed: boolean }[];
  units: number;
  licensed: boolean;
  ageRestricted: boolean;
  placedAt: string;
  pickupAt?: string | null;
  readyAt: string | null;
  doneAt: string | null;
  address: string | null;
  deliveryNotes: string | null;
  courier: string | null;
  trackingNo: string | null;
  idChecked: boolean;
  /** A trade click & collect order (READY ones are handed over at the till; PLACED/PICKING are packed in the back office). */
  trade?: TradeOrderInfo | null;
};

// ── Stock lookup ────────────────────────────────────────────────────────────

export type StockHit = {
  variantId: string;
  productId: string;
  slug: string;
  name: string;
  variantName: string;
  sku: string;
  barcode: string | null;
  regClass: RegClass;
  strain: string | null;
  priceCents: number;
  here: { onHand: number; reserved: number; available: number };
  nearby: { code: string; name: string; suburb: string; distanceKm: number | null; available: number }[];
};
