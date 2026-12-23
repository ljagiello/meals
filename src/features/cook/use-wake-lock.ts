"use client";

import { useEffect } from "react";

/** Keeps the screen on while this is shown. Browsers without it, or a phone that saves power, simply go dark as usual. */
export function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    let isGone = false;
    const hold = async () => {
      if (!("wakeLock" in navigator) || document.visibilityState !== "visible")
        return;
      if (lock && !lock.released) return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (isGone) await next.release();
        else lock = next;
      } catch {
        // Refused. The next tap or the next return to the page tries again.
      }
    };
    void hold();
    // The browser lets go of it whenever the page is hidden.
    document.addEventListener("visibilitychange", hold);
    document.addEventListener("pointerdown", hold);
    return () => {
      isGone = true;
      document.removeEventListener("visibilitychange", hold);
      document.removeEventListener("pointerdown", hold);
      void lock?.release().catch(() => {});
    };
  }, []);
}
