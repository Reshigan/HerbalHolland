// Herbal Holland Team (/team): the store team's phone app. Member advisors and managers sign in with their till PIN
// on a phone paired to the store, for orders to pack, pre-orders, price checks, stock takes and notifications. It never
// sells, takes payments or refunds (the till's routes refuse a PHONE device). Dark, one hand, large targets.
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: { default: "Herbal Holland Team", template: "%s · HH Team" },
  robots: { index: false, follow: false },
  manifest: "/team/manifest.webmanifest",
  appleWebApp: { capable: true, title: "HH Team", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = { themeColor: "#0c0a09" };

export default function TeamRoot({ children }: { children: React.ReactNode }) {
  return <div className="min-h-dvh bg-ink-950 text-ink-100">{children}</div>;
}
