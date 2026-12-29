// Home-screen icons for the installable apps: the same Mark in a different pairing of the brand colours, so a phone
// that carries more than one Herbal Holland app tells them apart at a glance. Rendered as PNG (Android launchers and
// iOS need bitmaps; some launchers ignore SVG-only manifests).
import { ImageResponse } from "next/og";
import { markDataUri } from "@/components/shop/mark-svg";

export const APP_ICONS = {
  rewards: { fg: "#f5913c", bg: "#0c0a09" }, // Holland orange on warm black (brand-500 on ink-950)
  till: { fg: "#0c0a09", bg: "#f5913c" }, // warm black on orange
  office: { fg: "#0c0a09", bg: "#fbf7f3" }, // warm black on cream (ink-50), like the back office itself
  // The two phone apps lead with their own symbol, so they never pass for the till or Rewards; the Mark sits above it.
  team: { fg: "#0c0a09", bg: "#fbf7f3", accent: "#d9621f", glyph: '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>' }, // clipboard on cream
  trade: { fg: "#fbf7f3", bg: "#0c0a09", accent: "#f5913c", glyph: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>' }, // delivery van on warm black
} satisfies Record<string, { fg: string; bg: string; accent?: string; glyph?: string }>;
export type AppIcon = keyof typeof APP_ICONS;

const glyphUri = (paths: string, colour: string) =>
  `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${colour}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`).toString("base64")}`;

/** A square PNG of `px` pixels with the Mark inset by `inset` of the width on each side (maskable icons need ≥ 0.2). */
export function appIcon(app: AppIcon, px: number, inset: number, headers?: Record<string, string>) {
  const c: { fg: string; bg: string; accent?: string; glyph?: string } = APP_ICONS[app];
  const box = Math.round(px * (1 - inset * 2));
  const mark = c.glyph ? Math.round(box * 0.36) : box;
  const glyph = Math.round(box * 0.6);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: c.bg }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={markDataUri({ fg: c.accent ?? c.fg, bg: null, size: mark, inset: 0 })} width={mark} height={mark} alt="" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {c.glyph && <img src={glyphUri(c.glyph, c.fg)} width={glyph} height={glyph} alt="" />}
      </div>
    ),
    { width: px, height: px, headers },
  );
}
