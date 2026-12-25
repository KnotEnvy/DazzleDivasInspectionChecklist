import { useEffect } from "react";

type WakeLockSentinelLike = {
  released?: boolean;
  release: () => Promise<void>;
};

/**
 * Keeps the phone screen awake during active checklist execution so cleaners
 * don't have to keep unlocking their phone with wet hands between tasks & photos.
 * Automatically releases on unmount or when backgrounded, and reacquires on resume.
 */
export function useWakeLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof navigator === "undefined") return;
    const wakeLockApi = (
      navigator as Navigator & {
        wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
      }
    ).wakeLock;

    if (!wakeLockApi || typeof wakeLockApi.request !== "function") {
      return;
    }

    let cancelled = false;
    let sentinel: WakeLockSentinelLike | null = null;

    async function acquire() {
      if (cancelled || document.visibilityState !== "visible") return;
      try {
        sentinel = await wakeLockApi!.request("screen");
      } catch {
        // Battery saver / unsupported browser state: silently ignore.
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState === "visible") {
        void acquire();
      } else if (sentinel && !sentinel.released) {
        void sentinel.release().catch(() => undefined);
        sentinel = null;
      }
    }

    void acquire();
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (sentinel && !sentinel.released) {
        void sentinel.release().catch(() => undefined);
        sentinel = null;
      }
    };
  }, [enabled]);
}
