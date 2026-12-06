import { describe, expect, it } from "vitest";
import { getAppTarget, PLAY_LISTING } from "@/lib/install";

// The social QR code (/get): Android to Google Play, everyone else to the PWA install page.
describe("get-the-app QR", () => {
  const android = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36";
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1";
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15";

  it("Android goes to Google Play with the source as referrer", () => {
    expect(getAppTarget(android, null)).toBe(PLAY_LISTING);
    const u = new URL(getAppTarget(android, "social"));
    expect(u.searchParams.get("id")).toBe("com.herbalholland.app");
    expect(u.searchParams.get("referrer")).toBe("utm_source=social&utm_medium=qr");
  });

  it("PLAY_STORE_URL override is used", () => {
    expect(getAppTarget(android, null, "https://play.google.com/store/apps/details?id=x")).toContain("id=x");
  });

  it("iPhone and desktop get the PWA install page", () => {
    expect(getAppTarget(iphone, null)).toBe("/app/install");
    expect(getAppTarget(mac, "social")).toBe("/app/install?src=social");
  });

  it("strips anything odd from the source", () => {
    expect(getAppTarget(iphone, "ig<script>")).toBe("/app/install?src=igscript");
  });
});
