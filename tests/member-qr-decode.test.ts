// The till's camera fallback (jsQR) must read the member card's QR exactly as the card draws it: margin 1, and
// also when the colours come out inverted (a dark-mode screen).
import { describe, expect, it } from "vitest";
import jsQR from "jsqr";
import QRCode from "qrcode";

function pixels(value: string, margin: number, invert = false, scale = 6) {
  const { modules } = QRCode.create(value, { errorCorrectionLevel: "M" });
  const n = modules.size + margin * 2;
  const w = n * scale;
  const data = new Uint8ClampedArray(w * w * 4);
  for (let y = 0; y < w; y++)
    for (let x = 0; x < w; x++) {
      const mx = Math.floor(x / scale) - margin;
      const my = Math.floor(y / scale) - margin;
      const dark = mx >= 0 && my >= 0 && mx < modules.size && my < modules.size && !!modules.data[my * modules.size + mx];
      const v = dark !== invert ? 0 : 255;
      data.set([v, v, v, 255], (y * w + x) * 4);
    }
  return { data, w };
}

describe("member card QR on the till camera", () => {
  it("reads the card's member number (margin 1)", () => {
    const { data, w } = pixels("HH0100001", 1);
    expect(jsQR(data, w, w, { inversionAttempts: "attemptBoth" })?.data).toBe("HH0100001");
  });
  it("reads an inverted QR", () => {
    const { data, w } = pixels("HH0100042", 2, true);
    expect(jsQR(data, w, w, { inversionAttempts: "attemptBoth" })?.data).toBe("HH0100042");
  });
});
