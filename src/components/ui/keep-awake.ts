"use client";

import { useEffect } from "react";

/** Keep the screen on while mounted. The browser drops the lock when the tab is hidden, so ask again when it comes back. */
export function useKeepAwake() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let live = true;
    const ask = async () => {
      if (!("wakeLock" in navigator) || document.visibilityState !== "visible") return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (live) lock = next;
        else void next.release();
      } catch {
        /* not allowed here (http, battery saver): the device's own setting decides */
      }
    };
    void ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release();
    };
  }, []);
}
