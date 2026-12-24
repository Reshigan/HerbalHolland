import { afterEach, expect, test, vi } from "vitest";
import { deliveryLive, onlinePaymentLive } from "@/server/payments";

afterEach(() => vi.unstubAllEnvs());

test("live Yoco keys open online payment, but delivery waits for its own switch", () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("DEMO_MODE", "false");
  vi.stubEnv("ONLINE_GATEWAY", "YOCO");
  vi.stubEnv("YOCO_SECRET_KEY", "sk_test_x");
  expect(onlinePaymentLive()).toBe(false);
  vi.stubEnv("DELIVERY_OPEN", "true");
  expect(deliveryLive()).toBe(false); // never without live payment
  vi.stubEnv("DELIVERY_OPEN", "");
  vi.stubEnv("YOCO_SECRET_KEY", "sk_live_x");
  expect(onlinePaymentLive()).toBe(true);
  expect(deliveryLive()).toBe(false);
  vi.stubEnv("DELIVERY_OPEN", "true");
  expect(deliveryLive()).toBe(true);
});
