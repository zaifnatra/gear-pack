"use client";

import { useEffect } from "react";

export const INBOX_CHANGED = "gearpack:inbox-changed";
export function refreshInbox() {
  window.dispatchEvent(new Event(INBOX_CHANGED));
}

/** Pause hidden/offline tabs, prevent overlapping requests, and resume immediately. */
export function useVisiblePolling(
  refresh: () => Promise<unknown>,
  intervalMs: number,
  event?: string,
) {
  useEffect(() => {
    let stopped = false;
    let running = false;
    let queued = false;
    const run = async (event?: Event) => {
      if (
        stopped ||
        document.visibilityState === "hidden" ||
        navigator.onLine === false
      )
        return;
      if (running) {
        if (event) queued = true;
        return;
      }
      running = true;
      try {
        await refresh();
      } catch {
        /* The caller owns error presentation. */
      } finally {
        running = false;
        if (queued && !stopped) {
          queued = false;
          void run();
        }
      }
    };
    void run();
    const interval = window.setInterval(run, intervalMs);
    document.addEventListener("visibilitychange", run);
    window.addEventListener("online", run);
    if (event) window.addEventListener(event, run);
    return () => {
      stopped = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", run);
      window.removeEventListener("online", run);
      if (event) window.removeEventListener(event, run);
    };
  }, [refresh, intervalMs, event]);
}
