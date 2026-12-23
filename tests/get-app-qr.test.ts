import { describe, expect, it } from "vitest";
import { getAppTarget } from "@/lib/install";

// The social QR code (/get): Android to Google Play once the listing is live, everyone else to the PWA install page.
describe("get-the-app QR", () => {
  const android = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36";
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1";
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15";

  const play = "https://play.google.com/store/apps/details?id=com.herbalholland.app";

  it("Android goes to the install page while there is no Play listing", () => {
    expect(getAppTarget(android, null)).toBe("/app/install");
    expect(getAppTarget(android, "social")).toBe("/app/install?src=social");
  });

  it("Android goes to Google Play with the source as referrer once PLAY_STORE_URL is set", () => {
    expect(getAppTarget(android, null, play)).toBe(play);
    const u = new URL(getAppTarget(android, "social", play));
    expect(u.searchParams.get("id")).toBe("com.herbalholland.app");
    expect(u.searchParams.get("referrer")).toBe("utm_source=social&utm_medium=qr");
  });

  it("iPhone and desktop get the PWA install page", () => {
    expect(getAppTarget(iphone, null, play)).toBe("/app/install");
    expect(getAppTarget(mac, "social")).toBe("/app/install?src=social");
  });

  it("strips anything odd from the source", () => {
    expect(getAppTarget(iphone, "ig<script>")).toBe("/app/install?src=igscript");
  });
});
