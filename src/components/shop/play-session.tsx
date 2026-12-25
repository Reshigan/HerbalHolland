"use client";
import { useEffect } from "react";

const KEY = "hh-play";
const TRIED = "hh-play-fixed";

/**
 * Keeps the Rewards-only mark where it belongs. The Google Play app sets the `hh_play` cookie so the proxy keeps it off
 * the shop, but on Android that app and the home-screen app share Chrome's cookies, so the cookie alone closed the shop
 * in the home-screen app too. Each app's own window remembers which it is (sessionStorage, set from the `#play` the
 * Play app's first page carries), and a page whose cookie says otherwise goes back through /api/app to put it right.
 * `play`: what the cookie said when the server rendered this page.
 */
export function PlaySession({ play }: { play: boolean }) {
  useEffect(() => {
    try {
      if (location.hash === "#play") {
        sessionStorage.setItem(KEY, "1");
        history.replaceState(null, "", location.pathname + location.search);
      }
      const mine = sessionStorage.getItem(KEY) === "1";
      if (mine === play) return sessionStorage.removeItem(TRIED);
      if (sessionStorage.getItem(TRIED)) return; // cookies refused: once is enough, never a loop
      sessionStorage.setItem(TRIED, "1");
      location.replace(`/api/app?${mine ? "src=play&" : ""}next=${encodeURIComponent(location.pathname + location.search)}`);
    } catch {
      /* storage blocked: leave the page as the server sent it */
    }
  }, [play]);
  return null;
}
