// Launch hardening: offline PIN tries are limited, invoice links carry an expiry (older ones keep working), the signing
// key is never a fallback in production, and a blind X-report gives away no money totals.
import { afterEach, describe, expect, it, vi } from "vitest";
import { canUnlockOffline, rememberPin, verifyOffline } from "@/components/pos/lib/pin";
import { checkInvoiceToken, invoiceToken } from "@/server/invoices";
import { appSecret } from "@/server/secret";
import { blindReport } from "@/server/pos/shift";
import type { ZReport } from "@/server/pos/types";
import { createHmac } from "node:crypto";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Offline PIN unlock", () => {
  it("forgets the verifier after five wrong tries in a row; a right one resets the count", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    await rememberPin("s1", "4821");
    for (let i = 0; i < 4; i++) expect(await verifyOffline("s1", "0000")).toBe(false);
    expect(await verifyOffline("s1", "4821")).toBe(true); // resets
    for (let i = 0; i < 4; i++) expect(await verifyOffline("s1", "0000")).toBe(false);
    expect(canUnlockOffline("s1")).toBe(true);
    expect(await verifyOffline("s1", "0000")).toBe(false); // the fifth
    expect(canUnlockOffline("s1")).toBe(false);
    expect(await verifyOffline("s1", "4821")).toBe(false); // sign in online now
  });
});

describe("Invoice links", () => {
  const id = "0f7e2c4a-1111-4222-8333-444455556666";
  it("expire after 180 days, can't be re-dated, and links sent before the expiry keep working", () => {
    const now = Date.UTC(2026, 0, 1);
    const t = invoiceToken(id, now);
    expect(checkInvoiceToken(id, t, now + 179 * 86_400_000)).toBe("ok");
    expect(checkInvoiceToken(id, t, now + 181 * 86_400_000)).toBe("expired");
    expect(checkInvoiceToken("another-sale", t, now)).toBeNull();
    const [, mac] = t.split(".");
    expect(checkInvoiceToken(id, `zzzzzzz.${mac}`, now)).toBeNull(); // a later date on the same mac
    expect(checkInvoiceToken(id, undefined)).toBeNull();
    const legacy = createHmac("sha256", appSecret()).update(`invoice:${id}`).digest("base64url").slice(0, 22);
    expect(checkInvoiceToken(id, legacy, now + 1000 * 86_400_000)).toBe("ok");
    expect(checkInvoiceToken(id, `${legacy.slice(0, 21)}x`)).toBeNull();
  });
});

describe("The signing key", () => {
  it("throws in production when unset or an example value, and falls back only outside it", () => {
    vi.stubEnv("SESSION_SECRET", "");
    expect(appSecret()).toBe("dev");
    vi.stubEnv("NODE_ENV", "production");
    expect(() => appSecret()).toThrow(/SESSION_SECRET is not set/);
    vi.stubEnv("SESSION_SECRET", "change-me-to-32-plus-random-bytes-in-production");
    expect(() => appSecret()).toThrow(/example value/);
    vi.stubEnv("SESSION_SECRET", "k".repeat(40));
    expect(appSecret()).toBe("k".repeat(40));
  });
});

describe("A blind X-report", () => {
  it("keeps the counts and drops every total the drawer could be worked out from", () => {
    const r = {
      closed: false, takingsCents: 500_000,
      sales: { count: 12, grossCents: 520_000, vatCents: 67_826, netCents: 452_174, discountCents: 1000, memberSavingsCents: 500, units: 30 },
      refunds: { count: 1, totalCents: 20_000 },
      tenders: [{ method: "CARD", label: "Card", amountCents: 300_000, count: 7 }, { method: "CASH", label: "Cash", amountCents: 200_000, count: 5 }],
      refundTenders: [{ method: "CARD", label: "Card", amountCents: 20_000, count: 1 }],
      cash: { floatCents: 100_000, cashNetCents: 200_000, expectedCents: 300_000, countedCents: null, varianceCents: null, counts: null },
    } as unknown as ZReport;
    const b = blindReport(r);
    expect(b).toMatchObject({ blind: true, takingsCents: 0, tenders: [], refundTenders: [], sales: { count: 12, grossCents: 0, vatCents: 0, netCents: 0 }, refunds: { count: 1, totalCents: 0 }, cash: { floatCents: 100_000, cashNetCents: 0, expectedCents: 0 } });
    expect(blindReport({ ...r, closed: true })).toMatchObject({ takingsCents: 500_000 }); // a closed shift's Z-report is whole
  });
});
