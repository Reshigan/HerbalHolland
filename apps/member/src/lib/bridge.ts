// What the app tells the web app, and what the web app tells the app. The web app (shop.herbalholland.com) is the
// product; this shell gives it what a browser tab cannot: haptics and a bright screen for the card's QR.
import Constants from "expo-constants";

export const HOST = "shop.herbalholland.com";
export const BASE = process.env.EXPO_PUBLIC_API ?? `https://${HOST}`;
export const PLAY = Constants.expoConfig?.extra?.build === "play";
/** First address: marks the device as the app (and the Play build as Rewards only), then lands on the card. */
export const START = `${BASE}/api/app?${PLAY ? "src=play&" : ""}next=${encodeURIComponent("/club")}`;

/**
 * Runs before the page's own scripts. The web app shows its app layout (tab bar, gestures, opening screen) when it is
 * an installed app; a web view never reports that by itself, so say so here: <html data-native> for the styles, and
 * matchMedia for the scripts. Then report taps and the address, so the shell can answer with haptics and brightness.
 */
export const INJECT = `(() => {
  // This runs before the document has an <html> element, so mark it the moment it exists.
  const mark = () => document.documentElement && (document.documentElement.dataset.native = "1");
  if (!mark()) new MutationObserver((_, o) => mark() && o.disconnect()).observe(document, { childList: true });
  const mm = window.matchMedia.bind(window);
  window.matchMedia = (q) => (/display-mode:\\s*(standalone|fullscreen)/.test(q) ? mm("all") : mm(q));
  const send = (m) => window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(m));
  const path = () => send({ t: "path", path: location.pathname });
  for (const k of ["pushState", "replaceState"]) { const f = history[k]; history[k] = function () { const r = f.apply(this, arguments); path(); return r; }; }
  addEventListener("popstate", path);
  addEventListener("DOMContentLoaded", path);
  addEventListener("click", (e) => { const el = e.target.closest && e.target.closest("a, button, [role=tab], summary"); if (el) send({ t: "tap", strong: !!el.closest("form") || el.matches("[data-haptic=strong]") }); }, true);
})(); true;`;

export type Msg = { t: "path"; path: string } | { t: "tap"; strong: boolean } | { t: "push"; ask: boolean };
export const parse = (raw: string): Msg | null => { try { return JSON.parse(raw) as Msg; } catch { return null; } };
/** Push needs the Expo project the build was made under (EAS_PROJECT_ID at build time); a build without one has none. */
export const PROJECT: string | undefined = Constants.expoConfig?.extra?.eas?.projectId;
/** Where a tapped notification lands: a path on our own site, or the card. */
export const landing = (url: unknown) => `${BASE}${typeof url === "string" && /^\/(?!\/)/.test(url) ? url : "/club"}`;
/** Our own pages stay in the app (and the card payment page, which returns here); everything else opens in the browser. */
export const inApp = (url: string) => { try { const h = new URL(url).hostname; return h === new URL(BASE).hostname || h.endsWith(".yoco.com"); } catch { return false; } };
/** Whether a card payment is under way: from the payment page until our own pages are back. The bank's 3-D Secure pages come in between, on hosts of their own. */
export const paying = (url: string, was: boolean) => { try { const h = new URL(url).hostname; return h === new URL(BASE).hostname ? false : h.endsWith(".yoco.com") || was; } catch { return was; } };
