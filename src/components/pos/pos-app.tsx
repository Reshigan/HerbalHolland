"use client";
// The till. A client app over /api/pos/* that keeps selling offline: the bootstrap is
// cached locally, cash sales queue in an outbox and sync (idempotently) when back online.
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Boxes, CloudOff, History, Loader2, Lock, RefreshCw, ShieldCheck, ShoppingBag, Store, UploadCloud, Wallet, Wifi } from "lucide-react";
import { Mark } from "@/components/brand/logo";
import { AppUpdate } from "./app-update";
import { useAutoUpdate } from "@/components/ui/auto-update";
import { useKeepAwake } from "@/components/ui/keep-awake";
import { cn } from "@/lib/cn";
import { zar } from "@/lib/money";
import { dayKey, fmtDate, fmtTime } from "@/lib/format";
import { api, ApiError, errorText, OfflineError, onPosEvent, setTrainingGuard } from "./lib/api";
import {
  claimDevice, commitSeq as storeCommitSeq, enqueue, EMPTY_CART, loadAuth, loadBoot, loadCart, loadOutbox, loadSession, peekSeq,
  saveAuth, saveBoot, saveCart, saveSession, updateQueued, type AuthState, type Cart, type OutboxItem, type SalePayload,
  loadAuditQueue, loadDisplay, loadIdleMs, loadPrinter, loadTraining, loadTrainingSales, saveAuditQueue, saveDisplay, saveIdleMs, savePrinter, saveTraining, saveTrainingSales,
  outboxUnsaved, retryOutboxSave, type DisplaySettings, type QueuedAudit,
} from "./lib/storage";
import { rememberPin, verifyOffline, canUnlockOffline, forgetPin } from "./lib/pin";
import { freshOrders, memberNoFrom, ordersWaitingText, parseOrderQr, receiptNumber, rsvpTicketFrom, uuid } from "./lib/rules";
import { chime } from "./lib/chime";
import { voucherCodeFrom } from "@/lib/vouchers";
import { DEFAULT_PRINTER, kickDrawer, printerPaired, sendBytes, type PrinterSettings } from "./lib/print";
import { receiptBytes } from "./lib/receipt";
import { zReportBytes } from "./lib/print-z";
import { TRAINING_SHIFT, trainingNumber, type TrainingState } from "./lib/training";
import { DISPLAY_CHANNEL, DISPLAY_HEARTBEAT_MS, idleMessages as buildIdleMessages, idleSnapshot, type DisplaySnapshot } from "./lib/display";
import { idleDelay, saleIsOpen } from "./lib/idle";
import { incentiveExcluded } from "@/lib/compliance";
import { PosContext, type OrderScan, type PosCtx, type PosTab, type PrintDoc } from "./context";
import { LockScreen, initials } from "./lock-screen";
import { SellScreen, type SellApi } from "./sell/sell-screen";
import { OrdersBoard } from "./orders-board";
import { SalesHistory } from "./sales-history";
import { OpeningCount } from "./opening-count";
import { StockLookup } from "./stock-lookup";
import { ShiftPanel } from "./shift-panel";
import { PrintArea } from "./print";
import { TrainingBanner, TrainingOutline, TrainingTour } from "./training";
import { LessonsSheet } from "./lessons";
import { lessonsDue } from "./lib/lessons";
import { loadLessons } from "./lib/storage";
import { QuietScreen } from "./quiet-screen";
import { Chip, PosButton, Sheet, Alert, UnsavedSales } from "./ui";
import type { BootData, BootShift, OrderCard, ReceiptDTO, SessionInfo, StaffTile } from "@/server/pos/types";

const IDLE_LOCK_MS = 5 * 60_000;
const SYNC_EVERY_MS = 15_000;
// Prices are live: the till re-reads the catalogue every minute and whenever the tablet wakes or a cashier unlocks.
const BOOT_EVERY_MS = 60_000;
const ORDERS_EVERY_MS = 20_000;

type Toast = { id: number; msg: string; tone: "ok" | "warn" | "error" };

const TABS: { key: PosTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: "sell", label: "Sell", icon: ShoppingBag },
  { key: "orders", label: "Orders", icon: Store },
  { key: "sales", label: "Sales", icon: History },
  { key: "stock", label: "Stock", icon: Boxes },
  { key: "shift", label: "Shift", icon: Wallet },
];

export function PosApp({ deviceId }: { deviceId: string }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [boot, setBootState] = useState<BootData | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [auth, setAuthState] = useState<AuthState>({ me: null, locked: true, at: 0 });
  const [switching, setSwitching] = useState<"dispenser" | "manager" | null>(null);
  // Hand-off: who was at the till before a dispenser or manager stepped in, why, and whether to offer them the till back.
  const [handoff, setHandoff] = useState<{ prev: StaffTile; ask: boolean; reason: "dispenser" | "manager" } | null>(null);
  const [preselect, setPreselect] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [online, setOnline] = useState(true);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [tab, setTab] = useState<PosTab>("sell");
  const [cart, setCartState] = useState<Cart>(EMPTY_CART);
  const [orders, setOrders] = useState<OrderCard[] | null>(null);
  const [ordersAt, setOrdersAt] = useState<string | null>(null);
  /** New orders waiting, as the locked till knows it: a count only, asked for with the device's pairing (no PIN). */
  const [lockedWaiting, setLockedWaiting] = useState(0);
  /** Queued sales the tablet's storage refused: they live in memory until a write sticks or they sync. */
  const [unsaved, setUnsaved] = useState(false);
  const [printDoc, setPrintDoc] = useState<{ doc: PrintDoc; n: number } | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [outboxOpen, setOutboxOpen] = useState(false);
  const [orderScan, setOrderScan] = useState<OrderScan | null>(null);
  // Till hardware & modes (device-local): printer, training sandbox, customer display, quiet hours.
  const [printer, setPrinterState] = useState<PrinterSettings>(DEFAULT_PRINTER);
  const [training, setTrainingState] = useState<TrainingState | null>(null);
  const [tour, setTour] = useState(false);
  const [lessonsOpen, setLessonsOpen] = useState(false);
  const [displaySettings, setDisplayState] = useState<DisplaySettings | null>(null);
  const [quiet, setQuiet] = useState(false);
  const [idleMs, setIdleMs] = useState(3 * 60_000);

  const authRef = useRef(auth);
  authRef.current = auth;
  const switchingRef = useRef(switching);
  switchingRef.current = switching;
  const bootRef = useRef(boot);
  bootRef.current = boot;
  const onlineRef = useRef(online);
  onlineRef.current = online;
  const busyRef = useRef(false);
  const syncingRef = useRef(false);
  /** Till data requests under way: the timed and sign-in refreshes skip while one runs; a sale or a count always asks again. */
  const bootAsks = useRef(0);
  const afterUnlock = useRef<(() => void) | null>(null);
  const handoffRef = useRef<{ prev: StaffTile | null; when: "now" | "later" }>({ prev: null, when: "later" });
  const sellApi = useRef<SellApi | null>(null);
  const printerRef = useRef(printer);
  printerRef.current = printer;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const trainingRef = useRef(training);
  trainingRef.current = training;
  const displayRef = useRef(displaySettings);
  displayRef.current = displaySettings;
  const cartRef = useRef(cart);
  cartRef.current = cart;
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const channelRef = useRef<BroadcastChannel | null>(null);
  const lastSnapRef = useRef<DisplaySnapshot | null>(null);
  const remotePost = useRef<{ timer: ReturnType<typeof setTimeout> | null; pending: DisplaySnapshot | null }>({ timer: null, pending: null });
  /** Waiting orders already announced on this till (null until the board is first read). */
  const seenOrders = useRef<Set<string> | null>(null);

  const setAuth = useCallback((a: AuthState) => {
    setAuthState(a);
    saveAuth(a);
  }, []);
  const setBoot = useCallback((b: BootData, dropUnsynced = false) => {
    // A shift opened offline is not on the server yet: what the server sends must not wipe it before it is sent.
    const mine = bootRef.current?.shift;
    if (!b.shift && mine?.unsynced && !dropUnsynced) b = { ...b, shift: mine };
    bootRef.current = b;
    setBootState(b);
    saveBoot(b);
  }, []);
  const setCart = useCallback((c: Cart | ((c: Cart) => Cart)) => {
    setCartState((prev) => {
      const next = typeof c === "function" ? c(prev) : c;
      saveCart(next);
      return next;
    });
  }, []);
  const setPrinter = useCallback((p: PrinterSettings) => {
    setPrinterState(p);
    savePrinter(p);
  }, []);
  const setTraining = useCallback((t: TrainingState | null) => {
    setTrainingState(t);
    saveTraining(t);
    setTrainingGuard(!!t);
  }, []);
  const setDisplaySettings = useCallback((d: DisplaySettings | null) => {
    setDisplayState(d);
    saveDisplay(d);
  }, []);

  const toast = useCallback((msg: string, tone: Toast["tone"] = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, msg, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "error" ? 6000 : 3500);
  }, []);

  // ── Data ────────────────────────────────────────────────────────────────
  const refreshBoot = useCallback(async () => {
    bootAsks.current++;
    const before = bootRef.current?.shift?.id;
    try {
      let b = await api<BootData>("/api/pos/bootstrap");
      // Asked before a shift opened offline reached the server, answered after: the answer is older than the till.
      const now = bootRef.current?.shift;
      if (!b.shift && now && now.id !== before) b = { ...b, shift: now };
      setBoot(b);
      setBootError(null);
      return b;
    } catch (e) {
      if (!(e instanceof OfflineError) && !(e instanceof ApiError && e.status === 401)) setBootError(errorText(e));
    } finally {
      bootAsks.current--;
    }
  }, [setBoot]);

  const refreshOrders = useCallback(async () => {
    try {
      const r = await api<{ orders: OrderCard[]; at: string }>("/api/pos/orders");
      setOrders(r.orders);
      setOrdersAt(r.at);
      // A new order since the last read (also the ones that came in while the till was locked): say so, out loud.
      const waiting = r.orders.filter((o) => o.status === "PLACED" && !o.trade).map((o) => o.id);
      const fresh = freshOrders(seenOrders.current, waiting);
      seenOrders.current = new Set(waiting);
      if (fresh) {
        toast(`${ordersWaitingText(fresh)}. Open Orders to pack ${fresh === 1 ? "it" : "them"}.`, "warn");
        chime();
      }
    } catch {
      /* keep the last board; the indicator shows we're offline */
    }
  }, [toast]);

  /** Sensitive actions taken offline (drawer opened, training started/ended) reach the audit log on the next sync. */
  const flushAudit = useCallback(async () => {
    const q = loadAuditQueue().filter((e) => e.deviceId === deviceId);
    if (!q.length) return;
    try {
      await api("/api/pos/audit", { body: { entries: q.map(({ deviceId: _d, ...e }) => e) }, quiet401: true, sync: true });
      saveAuditQueue(loadAuditQueue().filter((e) => e.deviceId !== deviceId));
    } catch {
      /* still offline or locked: it stays queued */
    }
  }, [deviceId]);

  /** A shift opened offline goes to the server first: the queued sales carry its id. */
  const flushShift = useCallback(async () => {
    const b = bootRef.current;
    const s = b?.shift;
    if (!b || !s?.unsynced) return;
    const { counts, staffId } = s.unsynced;
    try {
      const r = await api<{ shift: BootShift }>("/api/pos/shift", {
        body: { action: "open", id: s.id, openedAt: s.openedAt, staffId, ...(counts ? { counts } : { floatCents: s.openingFloatCents }) },
        quiet401: true,
        sync: true,
      });
      setBoot({ ...bootRef.current!, shift: r.shift });
    } catch (e) {
      // Offline, signed out, throttled or a server error: it waits and is sent again. Any other refusal (409: another
      // shift is open or this one is closed; 400/403/404: the server will never take it) would block every queued sale
      // behind it for good, so the till lets go of the offline shift.
      if (!(e instanceof ApiError) || e.status >= 500 || [401, 408, 429].includes(e.status)) return;
      // The server has another shift open on this till, or this one is closed: take the server's, sales fall to it.
      setBoot({ ...bootRef.current!, shift: null }, true);
      toast(`The shift opened offline wasn't saved: ${errorText(e)}`, "warn");
      await refreshBoot();
    }
  }, [refreshBoot, setBoot, toast]);

  const syncNow = useCallback(async () => {
    if (syncingRef.current) return;
    void flushAudit();
    syncingRef.current = true; // before the shift goes: a second call must not send it again
    try {
      await flushShift();
    } finally {
      syncingRef.current = false;
    }
    if (bootRef.current?.shift?.unsynced) return; // the shift first: a sale sent ahead of it would land on no shift
    const items = loadOutbox();
    setOutbox((cur) => (cur.length || items.length ? items : cur)); // an empty outbox stays the same one: no redraw every 15 s
    if (!items.length) return;
    syncingRef.current = true;
    setSyncing(true);
    let synced = 0;
    for (const item of items) {
      if (item.deviceId && item.deviceId !== deviceId) continue; // queued on this browser under a previous pairing
      try {
        await api("/api/pos/sales", { body: item.payload, quiet401: true, timeoutMs: 30_000, sync: true });
        updateQueued(item.payload.id, () => null);
        synced++;
      } catch (e) {
        if (e instanceof OfflineError || (e instanceof ApiError && e.status === 401)) break;
        updateQueued(item.payload.id, (i) => ({ ...i, attempts: i.attempts + 1, error: errorText(e) }));
      }
    }
    setOutbox(loadOutbox());
    setUnsaved(outboxUnsaved());
    syncingRef.current = false;
    setSyncing(false);
    if (synced) {
      toast(`${synced} offline sale${synced === 1 ? "" : "s"} synced`);
      void refreshBoot();
    }
  }, [refreshBoot, toast, deviceId, flushAudit, flushShift]);

  /** Checks the server session still matches who the till thinks is signed in. */
  const revalidate = useCallback(
    async (initial = false) => {
      try {
        const asked = authRef.current.at;
        const s = await api<SessionInfo>("/api/pos/session");
        setSession(s);
        saveSession(s);
        const cur = authRef.current;
        // Someone signed in or locked the till while this was on its way: the answer describes the session before
        // that (a PIN sign-in replaces the session), so it must not lock the till on the person who just signed in.
        if (cur.at !== asked) return;
        if (s.me && cur.me?.id === s.me.id && !cur.locked) {
          setAuth({ me: s.me, locked: false, at: Date.now() });
          if (!bootAsks.current) await refreshBoot();
        } else if (!cur.locked || (initial && cur.me && !s.me)) {
          // Signed in offline, or the session expired: ask for the PIN again.
          setExpired(!!cur.me && !cur.locked);
          setAuth({ me: null, locked: true, at: Date.now() });
        }
      } catch {
        /* offline: keep going with the cached session */
      }
    },
    [refreshBoot, setAuth],
  );

  // ── Boot sequence ───────────────────────────────────────────────────────
  useEffect(() => {
    claimDevice(deviceId);
    setSession(loadSession());
    setBootState(loadBoot());
    setOutbox(loadOutbox());
    setCartState(loadCart());
    const a = loadAuth();
    if (a) setAuthState(a);
    authRef.current = a ?? authRef.current;
    setOnline(navigator.onLine);
    // Device-local settings and modes. The training guard is armed before the first request goes out.
    const pr = loadPrinter();
    if (pr) setPrinterState({ ...DEFAULT_PRINTER, ...pr });
    const tr = loadTraining();
    setTrainingState(tr);
    trainingRef.current = tr;
    setTrainingGuard(!!tr);
    setDisplayState(loadDisplay());
    const ms = idleDelay(window.location.search, loadIdleMs());
    if (new URLSearchParams(window.location.search).has("idleMs")) saveIdleMs(ms);
    setIdleMs(ms);
    setReady(true);
    void revalidate(true);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/pos" })
        .then(() => navigator.serviceWorker.ready)
        .then((reg) => {
          // Warm the offline cache with the shell and every asset this page loaded.
          const urls = [location.pathname, ...performance.getEntriesByType("resource").map((e) => e.name)].filter((u) => {
            const url = new URL(u, location.href);
            return url.origin === location.origin && !url.pathname.startsWith("/api/");
          });
          reg.active?.postMessage({ type: "CACHE_URLS", urls });
        })
        .catch(() => undefined);
    }
  }, [deviceId, revalidate]);

  // Connectivity: browser events + request outcomes.
  useEffect(() => {
    const up = () => {
      const was = onlineRef.current;
      setOnline(true);
      if (!was) {
        void revalidate();
        void syncNow();
      }
    };
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    const off = onPosEvent((e, asked) => {
      if (e === "offline") down();
      else if (e === "online") {
        if (!onlineRef.current && navigator.onLine) up();
      } else if (e === "locked") {
        // Sent before the last sign-in, so refused for the session that PIN replaced: not a reason to lock out who just signed in.
        if (asked < authRef.current.at) return;
        setExpired(!!authRef.current.me);
        setAuth({ me: null, locked: true, at: Date.now() });
      } else if (e === "unpaired") window.location.assign("/pos/pair");
    });
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
      off();
    };
  }, [revalidate, syncNow, setAuth]);

  const unlocked = !!auth.me && !auth.locked;

  // Background loops: outbox sync, bootstrap refresh, order board.
  useEffect(() => {
    if (!ready) return;
    void syncNow();
    const t = setInterval(() => {
      setUnsaved(!retryOutboxSave()); // a queued sale the storage refused: try the write again
      if (!navigator.onLine) return;
      // Offline after a server hiccup: probe cheaply; a success flips the till back online (and syncs).
      if (!onlineRef.current) void api("/api/pos/session", { quiet401: true, timeoutMs: 8_000 }).catch(() => undefined);
      else void syncNow();
    }, SYNC_EVERY_MS);
    return () => clearInterval(t);
  }, [ready, syncNow]);
  useEffect(() => {
    if (!unlocked) return;
    const fresh = () => navigator.onLine && !busyRef.current && !bootAsks.current && void refreshBoot();
    const wake = () => document.visibilityState === "visible" && fresh();
    fresh();
    const t = setInterval(fresh, BOOT_EVERY_MS);
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [unlocked, refreshBoot]);
  useEffect(() => {
    if (!unlocked || !online) return;
    void refreshOrders();
    const t = setInterval(() => void refreshOrders(), ORDERS_EVERY_MS);
    return () => clearInterval(t);
  }, [unlocked, online, refreshOrders]);
  // Locked: a quiet store still hears about a new click and collect order. Only a count crosses the lock.
  useEffect(() => {
    if (!ready || unlocked || !online) return;
    let last: number | null = null; // the first answer after locking is the baseline
    const ask = async () => {
      try {
        const { waiting } = await api<{ waiting: number }>("/api/pos/orders/waiting", { quiet401: true, timeoutMs: 8_000 });
        if (last !== null && waiting > last) chime();
        last = waiting;
        setLockedWaiting(waiting);
      } catch {
        /* offline or unpaired: the count stays as it was */
      }
    };
    void ask();
    const t = setInterval(() => void ask(), ORDERS_EVERY_MS);
    return () => clearInterval(t);
  }, [ready, unlocked, online]);
  // Sales held only in memory: warn before the page is closed or reloaded.
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  // ── Locking ─────────────────────────────────────────────────────────────
  const lock = useCallback(() => {
    setSwitching(null);
    setHandoff(null);
    setExpired(false);
    setAuth({ me: null, locked: true, at: Date.now() });
    if (onlineRef.current) void api("/api/pos/session", { method: "DELETE", quiet401: true }).catch(() => undefined);
  }, [setAuth]);

  /** `handBack`: when to offer the till back to who was signed in, either "later" (after the sale or refund: handoffDone)
   *  or "now" (straight after a quick approval). Default: a dispenser finishes the sale; a manager approves and hands back. */
  const switchUser = useCallback((reason: "dispenser" | "manager", then?: () => void, opts?: { handBack?: "now" | "later" }) => {
    afterUnlock.current = then ?? null;
    handoffRef.current = { prev: authRef.current.me, when: opts?.handBack ?? (reason === "manager" ? "now" : "later") };
    setSwitching(reason);
  }, []);
  /** The switched sale or refund is done: offer "Back to <name>" (their PIN) or lock. */
  const handoffDone = useCallback(() => setHandoff((h) => (h ? { ...h, ask: true } : h)), []);

  const unlock = useCallback(
    async (staff: StaffTile, pin: string): Promise<string | null> => {
      const finish = (me: StaffTile, offline: boolean) => {
        setAuth({ me, locked: false, offline, at: Date.now() });
        const h = handoffRef.current;
        handoffRef.current = { prev: null, when: "later" };
        // A different person stepped in: remember who to hand the till back to (and, for a dispenser, whose sale it is).
        if (switchingRef.current && h.prev && h.prev.id !== me.id) setHandoff({ prev: h.prev, ask: false, reason: switchingRef.current });
        else if (!switchingRef.current) setHandoff(null);
        setSwitching(null);
        setExpired(false);
        setPreselect(null);
        const then = afterUnlock.current;
        afterUnlock.current = null;
        if (then) setTimeout(then, 50);
        // No shift yet: the first thing to do is count the float, so go straight there.
        else if (bootRef.current && !bootRef.current.shift && !trainingRef.current) setTab("shift");
        // Their own sign-in (not stepping in for a sale): open the till lessons while some are unread.
        const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
        if (!switchingRef.current && !then && !sessionRef.current?.demo && !trainingRef.current && lessonsDue(me.role, loadLessons(me.id), today)) setTimeout(() => setLessonsOpen(true), 150);
        if (switchingRef.current && h.prev && h.prev.id !== me.id && h.when === "now") setTimeout(() => setHandoff((x) => (x ? { ...x, ask: true } : x)), 120);
      };
      try {
        const r = await api<{ me: StaffTile }>("/api/pos/session", { body: { userId: staff.id, pin }, quiet401: true });
        void rememberPin(r.me.id, pin);
        const then = afterUnlock.current;
        finish(r.me, false);
        // The cached boot can still show a shift that has since closed: check again on the fresh one.
        void refreshBoot().then((b) => !then && b && !b.shift && !trainingRef.current && setTab("shift"));
        void syncNow();
        return null;
      } catch (e) {
        if (e instanceof OfflineError) {
          if (!canUnlockOffline(staff.id)) return "Offline: this staff member hasn't signed in on this till today";
          if (await verifyOffline(staff.id, pin)) {
            finish(staff, true);
            return null;
          }
          return "That PIN isn't right";
        }
        // The server's own words for a refused PIN (wrong, locked for a while, or disabled by a manager); a person the
        // server won't let use this till can't unlock it offline either.
        if (e instanceof ApiError && e.status === 403) forgetPin(staff.id);
        return errorText(e);
      }
    },
    [refreshBoot, setAuth, syncNow],
  );

  // Auto-lock after inactivity (never mid-payment).
  useEffect(() => {
    if (!unlocked) return;
    let t = setTimeout(() => !busyRef.current && lock(), IDLE_LOCK_MS);
    const reset = () => {
      clearTimeout(t);
      t = setTimeout(() => (busyRef.current ? reset() : lock()), IDLE_LOCK_MS);
    };
    const evs = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    evs.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      clearTimeout(t);
      evs.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [unlocked, lock]);

  // Keyboard: F2 search · F4 customer · F9 pay · keyboard-wedge barcode scanners.
  useEffect(() => {
    if (!unlocked) return;
    let buf = "";
    let last = 0;
    const onKey = (e: KeyboardEvent) => {
      if (switching) return;
      const dialog = !!document.querySelector("[role=dialog]");
      if (e.key === "F2" || e.key === "F4" || e.key === "F9") {
        if (dialog) return; // sheets own the keyboard (Esc closes them)
        e.preventDefault();
        setTab("sell");
        setTimeout(() => (e.key === "F2" ? sellApi.current?.focusSearch() : e.key === "F4" ? sellApi.current?.openCustomer() : sellApi.current?.pay()), 0);
        return;
      }
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      // Event creation time, not handling time: a busy main thread mustn't break up a fast scan.
      const now = e.timeStamp;
      if (e.key === "Enter") {
        const code = buf;
        buf = "";
        if (code.length < 4 || now - last >= 120) return;
        // Sheets own the keyboard, except a gift voucher scanned while the Sell tab's payment sheet is open, which
        // fills its tender (the handover sheet's voucher field takes a scan directly, as it has the focus).
        // Likewise a member's QR while the compliance sheet is asking for it.
        const wanted = voucherCodeFrom(code) || ((memberNoFrom(code) || rsvpTicketFrom(code)) && document.querySelector("[data-testid=block-MEMBER]"));
        if (dialog && (!wanted || tabRef.current !== "sell")) return;
        e.preventDefault();
        if (parseOrderQr(code)) {
          // Customer's collection QR → straight to that order's handover.
          setOrderScan(code);
          setTab("orders");
        } else {
          setTab("sell");
          setTimeout(() => sellApi.current?.scan(code, true), 0);
        }
      } else if (e.key.length === 1) {
        buf = now - last > 80 ? e.key : buf + e.key;
        last = now;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [unlocked, switching]);

  // Printing: the paired ESC/POS printer (Bluetooth / USB) when there is one; otherwise the document is rendered into
  // the print area and the browser's print dialog opens (receipt-styled print CSS in print.tsx).
  useEffect(() => {
    if (!printDoc) return;
    const t = setTimeout(() => window.print(), 60);
    return () => clearTimeout(t);
  }, [printDoc]);
  const classOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of boot?.products ?? []) for (const v of p.variants) m.set(v.id, p.regClass);
    return m;
  }, [boot?.products]);
  const classRef = useRef(classOf);
  classRef.current = classOf;
  const print = useCallback(
    async (doc: PrintDoc) => {
      const p = printerRef.current;
      const b = bootRef.current;
      if (printerPaired(p) && b) {
        try {
          const excluded = incentiveExcluded(b.settings.compliance);
          const medical = b.settings.compliance.thcMode === "MEDICAL"; // the dispensing wording is for medical mode only
          const licensed = (id: string) => medical && b.settings.compliance.licensedOnly.includes(classRef.current.get(id) as never);
          const noIncentive = (id: string) => excluded.includes(classRef.current.get(id) as never);
          const bytes =
            doc.kind === "receipt"
              ? receiptBytes(doc.receipt, { cols: p.cols, codePage: p.codePage, store: b.store, devicePrefix: b.device.prefix, licensed, noIncentive, training: !!trainingRef.current, drawer: doc.drawer && p.drawerOnCash ? p.drawerPin : null })
              : zReportBytes(doc.report, { cols: p.cols, codePage: p.codePage, medical });
          await sendBytes(p, bytes);
          toast(doc.kind === "receipt" ? "Receipt printed" : "Report printed");
          return;
        } catch (e) {
          const why = errorText(e);
          toast(`${/[.!?]$/.test(why) ? why : `${why}.`} Opening the print dialog instead.`, "warn");
        }
      }
      setPrintDoc((prev) => ({ doc, n: (prev?.n ?? 0) + 1 }));
    },
    [toast],
  );

  // ── Cash drawer, audit trail, training mode ─────────────────────────────
  const recordAudit = useCallback(
    (action: QueuedAudit["action"], note?: string) => {
      const me = authRef.current.me;
      if (!me) return;
      const entry: QueuedAudit = { id: uuid(), action, at: new Date().toISOString(), staffId: me.id, staffName: me.name, note, deviceId };
      const queue = () => saveAuditQueue([...loadAuditQueue(), entry]);
      if (!onlineRef.current) return queue();
      api("/api/pos/audit", { body: { entries: [{ id: entry.id, action, at: entry.at, staffId: me.id, staffName: me.name, note }] }, quiet401: true }).catch(queue);
    },
    [deviceId],
  );
  const kick = useCallback(async () => {
    const p = printerRef.current;
    if (!printerPaired(p)) {
      toast("No receipt printer is paired. The drawer opens through the printer (Shift → This till).", "warn");
      return;
    }
    try {
      await kickDrawer(p);
    } catch (e) {
      toast(errorText(e), "error");
    }
  }, [toast]);
  const openDrawer = useCallback(
    (reason: "cash" | "manual") => {
      if (trainingRef.current) {
        if (reason === "manual") toast("Training: the drawer stays shut", "warn");
        return;
      }
      if (reason === "cash") {
        // Tablets without a printer have no drawer to open: nothing to say.
        if (printerRef.current.drawerOnCash && printerPaired(printerRef.current)) void kick();
        return;
      }
      // Outside a sale: a manager's PIN, then the kick is logged under that manager.
      switchUser("manager", () => {
        void kick();
        recordAudit("drawer.open", "Opened outside a sale");
        toast("Drawer opened and logged");
      });
    },
    [kick, recordAudit, toast, switchUser],
  );

  /** A queued sale the server refused stays in the outbox until a manager discards it (the sale is rung up again). */
  const discardQueued = useCallback(
    (id: string) => {
      const item = loadOutbox().find((i) => i.payload.id === id);
      if (!item) return;
      switchUser("manager", () => {
        updateQueued(id, () => null);
        setOutbox(loadOutbox());
        recordAudit("outbox.discard", `${item.payload.number} · ${zar(item.totalCents)} · ${item.error ?? "discarded"}`.slice(0, 200));
        toast(`${item.payload.number} discarded and logged`);
      });
    },
    [recordAudit, switchUser, toast],
  );

  const startTraining = useCallback(() => {
    const go = () => {
      const me = authRef.current.me!;
      setTraining({ since: new Date().toISOString(), byId: me.id, byName: me.name, seq: 0, sales: 0, tourDone: false });
      saveTrainingSales([]);
      setCart(EMPTY_CART);
      setTab("sell");
      setTour(true);
      recordAudit("training.start");
      toast("Training mode on: nothing is real", "warn");
    };
    if (authRef.current.me?.role === "MANAGER") go();
    else switchUser("manager", go);
  }, [recordAudit, setCart, setTraining, switchUser, toast]);
  const exitTraining = useCallback(() => {
    switchUser("manager", () => {
      recordAudit("training.end", `${trainingRef.current?.sales ?? 0} practice sales`);
      setTraining(null);
      saveTrainingSales([]);
      setCart(EMPTY_CART);
      setTour(false);
      toast("Training mode off: the till is live again");
    });
  }, [recordAudit, setCart, setTraining, switchUser, toast]);
  const trainingSale = useCallback(
    (receipt: ReceiptDTO) => {
      saveTrainingSales([...loadTrainingSales(), receipt]);
      const t = trainingRef.current;
      if (t) setTraining({ ...t, sales: t.sales + 1 });
    },
    [setTraining],
  );

  // ── Customer display ────────────────────────────────────────────────────
  const idleMessages = useMemo(
    () => (boot ? buildIdleMessages({ promotions: boot.promotions, products: boot.products, compliance: boot.settings.compliance, nextEvent: boot.nextEvent }) : []),
    [boot],
  );
  const postRemote = useCallback((snap: DisplaySnapshot) => {
    const d = displayRef.current;
    if (!d?.remote || !onlineRef.current) return;
    const r = remotePost.current;
    r.pending = snap;
    if (r.timer) return; // trailing edge: the latest snapshot goes when the timer fires
    r.timer = setTimeout(() => {
      r.timer = null;
      const s = r.pending;
      r.pending = null;
      if (s) void api("/api/pos/display", { body: { key: d.key, snapshot: s }, quiet401: true }).catch(() => undefined);
    }, 300);
  }, []);
  const display = useCallback(
    (snap: DisplaySnapshot) => {
      lastSnapRef.current = snap;
      channelRef.current?.postMessage(snap);
      postRemote(snap);
    },
    [postRemote],
  );
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel(DISPLAY_CHANNEL);
    ch.onmessage = (e) => {
      if ((e.data as { type?: string })?.type === "hello" && lastSnapRef.current) ch.postMessage(lastSnapRef.current);
    };
    channelRef.current = ch;
    const t = setInterval(() => lastSnapRef.current && postRemote(lastSnapRef.current), DISPLAY_HEARTBEAT_MS);
    return () => {
      clearInterval(t);
      ch.close();
      channelRef.current = null;
    };
  }, [postRemote]);

  const openOrderScan = useCallback((scan: OrderScan) => {
    setOrderScan(scan);
    setTab("orders");
  }, []);
  const clearOrderScan = useCallback(() => setOrderScan(null), []);

  // Locked: the customer display goes back to its idle loop.
  useEffect(() => {
    if (unlocked || !boot) return;
    display(idleSnapshot({ name: boot.store.name, code: boot.store.code }, idleMessages, !!training));
  }, [unlocked, boot, idleMessages, training, display]);

  // Quiet hours: no sale open and nothing touched for a while → the calm dashboard over the Sell screen.
  useEffect(() => {
    if (!unlocked) return;
    let t: ReturnType<typeof setTimeout>;
    const arm = () => {
      if (!busyRef.current && !saleIsOpen(cartRef.current) && tabRef.current === "sell" && !document.querySelector("[role=dialog]")) setQuiet(true);
      else t = setTimeout(arm, idleMs);
    };
    const reset = () => {
      clearTimeout(t);
      setQuiet(false);
      t = setTimeout(arm, idleMs);
    };
    t = setTimeout(arm, idleMs);
    const evs = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    evs.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      clearTimeout(t);
      evs.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [unlocked, idleMs]);
  // A new deploy: reload only on a locked or idle till with no sale open. A reload asks for the PIN again, so never between customers.
  useKeepAwake();
  useAutoUpdate(() => !outboxUnsaved() && !busyRef.current && !saleIsOpen(cartRef.current) && !document.querySelector("[role=dialog]") && (!unlocked || quiet));

  const saleOpen = saleIsOpen(cart);
  useEffect(() => {
    if (saleOpen || tab !== "sell") setQuiet(false);
  }, [saleOpen, tab]);

  // ── Context ─────────────────────────────────────────────────────────────
  const ctx: PosCtx | null = useMemo(() => {
    if (!boot || !auth.me) return null;
    return {
      // Training: sell against the real shift's catalogue, or a sandbox shift when none is open.
      boot: training && !boot.shift ? { ...boot, shift: { ...TRAINING_SHIFT, openedAt: training.since } } : boot,
      me: auth.me,
      online,
      outbox,
      unsaved,
      syncing,
      orders,
      ordersAt,
      setShift: (s: BootShift | null) => bootRef.current && setBoot({ ...bootRef.current, shift: s }),
      refreshBoot,
      refreshOrders,
      syncNow,
      queueSale: (payload: SalePayload, totalCents: number) => {
        if (trainingRef.current) return true; // practice sales are never queued
        const saved = enqueue({ payload, deviceId, totalCents, queuedAt: new Date().toISOString(), attempts: 0 });
        setOutbox(loadOutbox());
        setUnsaved(!saved);
        return saved;
      },
      adjustStock: (moves) => {
        const b = bootRef.current;
        if (!b || trainingRef.current) return; // training never touches stock
        const delta = new Map(moves.map((m) => [m.variantId, m.qty]));
        setBoot({
          ...b,
          products: b.products.map((p) => ({
            ...p,
            variants: p.variants.map((v) => (delta.has(v.id) ? { ...v, onHand: v.onHand - delta.get(v.id)!, available: v.available - delta.get(v.id)! } : v)),
          })),
        });
      },
      // Training keeps its own sandbox sequence: the device's real receipt numbers are never used up.
      commitSeq: (seq: number) => {
        const t = trainingRef.current;
        if (t) setTraining({ ...t, seq: Math.max(t.seq, seq) });
        else storeCommitSeq(seq);
      },
      nextNumber: () => {
        const t = trainingRef.current;
        if (t) return { seq: t.seq + 1, number: trainingNumber(t.seq + 1) };
        const b = bootRef.current!;
        const seq = peekSeq(b.device.seq) + 1;
        return { seq, number: receiptNumber(b.store.code, b.device.prefix, seq) };
      },
      lock,
      switchUser,
      handoffDone,
      // A dispenser completing someone else's basket: the sale is credited to the person who built it.
      soldBy: handoff?.reason === "dispenser" && handoff.prev.id !== auth.me.id ? handoff.prev : null,
      print: (doc: PrintDoc) => void print(doc),
      setBusy: (b: boolean) => void (busyRef.current = b),
      goTo: setTab,
      toast,
      orderScan,
      openOrderScan,
      clearOrderScan,
      printer,
      setPrinter,
      openDrawer,
      discardQueued,
      recordAudit,
      training,
      startTraining,
      exitTraining,
      showTour: () => setTour(true),
      trainingSale,
      display,
      displaySettings,
      setDisplaySettings,
      idleMessages,
    };
  }, [boot, auth.me, online, outbox, unsaved, syncing, orders, ordersAt, setBoot, refreshBoot, refreshOrders, syncNow, lock, switchUser, handoffDone, handoff, toast, deviceId, recordAudit, orderScan, openOrderScan, clearOrderScan, printer, setPrinter, openDrawer, discardQueued, training, startTraining, exitTraining, trainingSale, display, displaySettings, setDisplaySettings, idleMessages, print, setTraining]);

  // ── Render ──────────────────────────────────────────────────────────────
  if (!ready) return <Splash />;

  const newOrders = orders?.filter((o) => o.status === "PLACED" && !o.trade).length ?? 0; // trade orders are picked in the back office
  const lockScreen = session && (auth.locked || !auth.me || switching) && (
    <LockScreen
      key={`${switching ?? "lock"}-${preselect ?? ""}`}
      session={session}
      online={online}
      queued={outbox.length}
      unsaved={unsaved}
      waiting={unlocked ? newOrders : lockedWaiting}
      reason={switching ?? (expired ? "expired" : null)}
      preselect={preselect}
      onUnlock={unlock}
      onCancel={switching ? () => (setSwitching(null), (afterUnlock.current = null), (handoffRef.current = { prev: null, when: "later" })) : undefined}
    />
  );

  if (!session) return <Splash message={online ? "Connecting to the store…" : "Offline: this till hasn't been set up on this device yet. Connect once to download the store."} />;
  if (!unlocked) return <>{lockScreen}</>;
  if (!boot || !ctx) return <Splash message={bootError ?? "Loading the catalogue…"} retry={bootError ? refreshBoot : undefined} />;

  const failed = outbox.filter((o) => o.error).length;

  return (
    <PosContext.Provider value={ctx}>
      <div className="fixed inset-0 flex flex-col bg-ink-950 text-ink-100 print:hidden">
        <AppUpdate />
        {/* Top bar */}
        <header className="box-content flex h-16 shrink-0 short:h-12 items-center gap-2 hh-metal hh-edge-b px-3 pt-[env(safe-area-inset-top)] sm:px-4">
          <div className="flex min-w-0 items-center gap-2.5 text-brand-500">
            <Mark className="h-9 w-9" />
            <div className="min-w-0 leading-tight">
              <div className="truncate font-display text-[0.95rem] font-semibold text-white">{boot.store.name}</div>
              <div className="hidden truncate text-[0.7rem] text-ink-450 xl:block">
                {boot.device.name} · {boot.store.code}-{boot.device.prefix}
              </div>
            </div>
          </div>
          <nav className="ml-4 hidden items-center gap-1 lg:flex" aria-label="Till sections">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                aria-current={tab === t.key ? "page" : undefined}
                className={cn(
                  "relative inline-flex h-12 items-center gap-2 rounded-full px-4 text-sm font-semibold transition",
                  tab === t.key ? "bg-ink-800 text-white" : "text-ink-400 hover:bg-ink-900 hover:text-ink-100",
                )}
              >
                <t.icon className="h-[18px] w-[18px]" />
                {t.label}
                {t.key === "orders" && newOrders > 0 && <span className="tnum rounded-full bg-brand-500 px-1.5 text-[0.7rem] font-semibold text-ink-950">{newOrders}</span>}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setOutboxOpen(true)}
              className={cn(
                "inline-flex h-12 items-center gap-2 rounded-full px-3 text-sm font-semibold ring-1 ring-inset transition",
                online ? "text-[#7fd49a] ring-leaf-500/30 hover:bg-leaf-500/10" : "text-[#f3c65a] ring-amber-500/40 hover:bg-amber-500/10",
              )}
              aria-label={`${online ? "Online" : "Offline"}${outbox.length ? `, ${outbox.length} sales waiting to sync` : ""}`}
              data-testid="connectivity"
            >
              {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : online ? <Wifi className="h-4 w-4" /> : <CloudOff className="h-4 w-4" />}
              <span className="hidden sm:inline">{online ? "Online" : "Offline"}</span>
              {outbox.length > 0 && (
                <span className={cn("tnum inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[0.7rem]", failed ? "bg-rose-500 text-white" : "bg-amber-500 text-ink-950")} data-testid="queued-count">
                  <UploadCloud className="h-3 w-3" />
                  {outbox.length}
                </span>
              )}
            </button>
            <div className="flex items-center gap-2 rounded-full bg-ink-900 p-1 ring-1 ring-ink-800 sm:pr-3" aria-label={`Signed in: ${auth.me!.name}`}>
              <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-500 font-display text-xs font-semibold text-ink-950">{initials(auth.me!.name)}</span>
              <span className="hidden max-w-32 truncate text-sm font-semibold text-white sm:inline">{auth.me!.name.split(" ")[0]}</span>
              {session.medical && auth.me!.canDispense && <ShieldCheck className="hidden h-4 w-4 text-brand-400 sm:block" aria-label="Authorised dispenser" />}
            </div>
            <PosButton variant="ghost" onClick={() => setLessonsOpen(true)} className="w-12 px-0" aria-label="Till lessons" data-testid="open-lessons">
              <BookOpen className="h-5 w-5" />
            </PosButton>
            <PosButton variant="ghost" onClick={lock} className="w-12 px-0" aria-label="Lock the till">
              <Lock className="h-5 w-5" />
            </PosButton>
          </div>
        </header>

        <TrainingBanner />
        {unsaved && <UnsavedSales className="shrink-0" />}
        {!boot.shift && !training && tab !== "shift" && (
          <div className="flex shrink-0 items-center justify-between gap-3 bg-amber-500/10 px-4 py-2 text-sm text-[#f3c65a]">
            <span>No shift is open on this till. Open one with a counted float to start selling.</span>
            <button type="button" onClick={() => setTab("shift")} className="h-12 shrink-0 rounded-full bg-amber-500 px-5 text-sm font-semibold text-ink-950">
              Open shift
            </button>
          </div>
        )}

        {/* A shift left open from an earlier day: yesterday's cash is still uncounted, and its sales sit in one long shift. */}
        {boot.shift && !training && tab !== "shift" && dayKey(new Date(boot.shift.openedAt)) < dayKey(new Date()) && (
          <div className="flex shrink-0 items-center justify-between gap-3 bg-amber-500/10 px-4 py-2 text-sm text-[#f3c65a]" data-testid="stale-shift">
            <span>This shift has been open since {fmtDate(boot.shift.openedAt)}. Count the cash and close it, then open today&apos;s shift.</span>
            <button type="button" onClick={() => setTab("shift")} className="h-12 shrink-0 rounded-full bg-amber-500 px-5 text-sm font-semibold text-ink-950">
              Cash up
            </button>
          </div>
        )}

        {tab !== "stock" && !training && <OpeningCount strip />}

        <main className="relative min-h-0 flex-1">
          <div className={cn("h-full", tab !== "sell" && "hidden")}>
            <SellScreen cart={cart} setCart={setCart} apiRef={sellApi} />
          </div>
          {quiet && tab === "sell" && (
            <QuietScreen
              onWake={(t) => {
                setQuiet(false);
                if (t) setTab(t);
              }}
            />
          )}
          {tab === "orders" && <OrdersBoard />}
          {tab === "sales" && <SalesHistory />}
          {tab === "stock" && <StockLookup onAdd={(variantId) => (setTab("sell"), setTimeout(() => sellApi.current?.add(variantId), 0))} />}
          {tab === "shift" && <ShiftPanel />}
        </main>

        {/* Phone navigation */}
        <nav className="grid shrink-0 grid-cols-5 hh-metal hh-edge-t pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Till sections">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              aria-current={tab === t.key ? "page" : undefined}
              className={cn("relative flex h-16 flex-col items-center justify-center gap-1 short:h-12 short:gap-0.5 text-[0.7rem] font-semibold", tab === t.key ? "text-brand-400" : "text-ink-400")}
            >
              <t.icon className="h-5 w-5" />
              {t.label}
              {t.key === "orders" && newOrders > 0 && <span className="tnum absolute right-[22%] top-2 rounded-full bg-brand-500 px-1.5 text-[0.65rem] font-semibold text-ink-950">{newOrders}</span>}
            </button>
          ))}
        </nav>
      </div>

      <OutboxSheet open={outboxOpen} onClose={() => setOutboxOpen(false)} />
      <Sheet
        open={!!handoff?.ask && !switching}
        onClose={() => setHandoff(null)}
        title={handoff ? `Back to ${handoff.prev.name.split(" ")[0]}?` : ""}
        subtitle={`${auth.me!.name.split(" ")[0]} is still signed in on this till`}
        size="sm"
      >
        <div className="grid gap-2" data-testid="handoff">
          <PosButton
            variant="primary"
            size="lg"
            onClick={() => {
              const prev = handoff!.prev;
              setHandoff(null);
              setPreselect(prev.id);
              lock();
            }}
          >
            Back to {handoff?.prev.name.split(" ")[0]} (PIN)
          </PosButton>
          <PosButton variant="outline" size="lg" onClick={() => (setHandoff(null), lock())}>
            <Lock className="h-4 w-4" /> Lock the till
          </PosButton>
          <PosButton variant="ghost" onClick={() => setHandoff(null)}>
            Stay signed in as {auth.me!.name.split(" ")[0]}
          </PosButton>
        </div>
      </Sheet>
      {training && <TrainingOutline />}
      {auth.me && !auth.locked && <LessonsSheet open={lessonsOpen} onClose={() => setLessonsOpen(false)} user={auth.me} />}
      <TrainingTour
        open={tour}
        onClose={() => {
          setTour(false);
          const t = trainingRef.current;
          if (t && !t.tourDone) setTraining({ ...t, tourDone: true });
        }}
      />
      {printDoc && <PrintArea key={printDoc.n} doc={printDoc.doc} boot={boot} />}
      <div className="pointer-events-none fixed inset-x-0 bottom-40 z-[60] flex flex-col items-center gap-2 px-4 lg:bottom-auto lg:top-16 print:hidden" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cn(
              "pointer-events-auto max-w-md rounded-2xl px-4 py-3 text-sm font-semibold shadow-2xl ring-1 animate-rise",
              t.tone === "ok" && "bg-ink-800 text-white ring-ink-700",
              t.tone === "warn" && "bg-amber-500 text-ink-950 ring-amber-500",
              t.tone === "error" && "bg-rose-500 text-white ring-rose-500",
            )}
          >
            {t.msg}
          </div>
        ))}
      </div>
      {lockScreen}
    </PosContext.Provider>
  );
}

function Splash({ message, retry }: { message?: string; retry?: () => void }) {
  return (
    <div className="fixed inset-0 grid place-items-center bg-ink-950 px-6 text-center text-ink-200">
      <div className="flex flex-col items-center">
        <Mark className="h-16 w-16 text-brand-500" spin="fast" />
        <p className="mt-5 max-w-sm text-sm text-ink-400">{message ?? "Starting the till…"}</p>
        {retry && (
          <PosButton variant="primary" className="mt-5" onClick={retry}>
            <RefreshCw className="h-4 w-4" /> Try again
          </PosButton>
        )}
      </div>
    </div>
  );
}

function OutboxSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pos = usePosSafe();
  if (!pos) return null;
  const { outbox, online, syncing, syncNow, boot, discardQueued } = pos;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={online ? "Online" : "Offline"}
      subtitle={online ? "Connected to Herbal Holland" : "Cash and card-machine sales are saved on this till and sync automatically"}
      size="sm"
      footer={
        <div className="flex justify-between gap-2">
          <span className="self-center text-xs text-ink-400">Catalogue updated {fmtTime(boot.fetchedAt)}</span>
          <PosButton variant="primary" busy={syncing} disabled={!online || !outbox.length} onClick={() => void syncNow()}>
            <UploadCloud className="h-4 w-4" /> Sync now
          </PosButton>
        </div>
      }
    >
      {!outbox.length ? (
        <p className="text-sm text-ink-300">Nothing waiting: every sale on this till is synced.</p>
      ) : (
        <ul className="space-y-2">
          {outbox.map((o) => (
            <li key={o.payload.id} className="rounded-2xl bg-ink-850 px-4 py-3 ring-1 ring-ink-800">
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-sm font-semibold text-white">{o.payload.number}</span>
                <span className="tnum font-semibold text-white">{zar(o.totalCents)}</span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-3 text-xs text-ink-400">
                <span>Queued {fmtTime(o.queuedAt)}</span>
                {o.deviceId && o.deviceId !== boot.device.id ? (
                  <Chip tone="red">Another till</Chip>
                ) : o.error ? (
                  <Chip tone="red">Needs attention</Chip>
                ) : (
                  <Chip tone="amber">Waiting</Chip>
                )}
              </div>
              {o.deviceId && o.deviceId !== boot.device.id ? (
                <Alert className="mt-2">Rung up before this device was re-paired. Ask HQ support to post it for the original store (it won&apos;t sync here).</Alert>
              ) : (
                o.error && (
                  <Alert className="mt-2">
                    <div data-testid="outbox-error">{o.error}</div>
                    <PosButton variant="danger" size="sm" className="mt-2" onClick={() => discardQueued(o.payload.id)}>
                      Discard this queued sale (manager PIN)
                    </PosButton>
                  </Alert>
                )
              )}
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

function usePosSafe() {
  return useContext(PosContext);
}
