// A request sent before a PIN sign-in can be refused after it: the till must be able to tell it is old news.
import { afterEach, expect, it, vi } from "vitest";
import { api, onPosEvent } from "@/components/pos/lib/api";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("a LOCKED answer carries when its request was sent, not when it came back", async () => {
  vi.useFakeTimers({ now: 1_000 });
  vi.stubGlobal("fetch", async () => {
    vi.setSystemTime(5_000); // someone signs in while it is on its way
    return new Response(JSON.stringify({ error: "Enter your PIN to continue", code: "LOCKED" }), { status: 401 });
  });
  const seen: [string, number][] = [];
  const off = onPosEvent((e, asked) => seen.push([e, asked]));
  await expect(api("/api/pos/orders")).rejects.toThrow("Enter your PIN");
  off();
  expect(seen).toContainEqual(["locked", 1_000]);
});
