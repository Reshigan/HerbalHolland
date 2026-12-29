// The wholesale app (/rep): its own installable app, with its own icon, sign-in and PIN page inside its scope, so an
// installed phone never leaves the app to sign in. The signed-in screens are in (app).
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: { default: "Herbal Holland Wholesale", template: "%s · HH Wholesale" },
  robots: { index: false, follow: false },
  manifest: "/rep/manifest.webmanifest",
  appleWebApp: { capable: true, title: "HH Wholesale", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = { themeColor: "#0c0a09" };

export default function RepRoot({ children }: { children: React.ReactNode }) {
  return children;
}
