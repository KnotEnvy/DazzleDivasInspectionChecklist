import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";
import { useConvex, useConvexAuth, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import { flushOfflineOutbox, type OfflineReplayResult } from "@/lib/offlineReplay";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { useOutboxCount } from "@/hooks/useOutboxCount";
import {
  readStoredPackSummary,
  syncOfflineCacheIdentity,
  type CachedUserSnapshot,
  type OfflinePackSummary,
} from "@/lib/offlineCache";
import { prewarmOfflineShiftPack } from "@/lib/offlinePrewarmer";
import {
  requestPersistentStorage,
  subscribeNativeAppResume,
  updateAppBadge,
} from "@/lib/nativeBridge";

type FlushNowOptions = {
  /** User-initiated (Sync Now / pill tap): ignore backoff and retry limits. Defaults to true. */
  manual?: boolean;
};

type OfflineSyncContextValue = {
  syncing: boolean;
  lastReplayResult: OfflineReplayResult | null;
  flushNow: (options?: FlushNowOptions) => Promise<OfflineReplayResult>;
  offlinePack: OfflinePackSummary;
  refreshOfflinePack: () => Promise<OfflinePackSummary | null>;
};

type FlushRequest = {
  manual?: boolean;
  ignoreBackoff?: boolean;
  ignoreRetryLimit?: boolean;
};

/** Debounce after the outbox changes, so online work reaches other devices in ~1–2s. */
const AUTO_FLUSH_DEBOUNCE_MS = 120;
/** Follow-up flush for work requested while a flush was already running. */
const RERUN_DELAY_MS = 120;
/** Safety net: wake the sync loop so nothing can sit at "waiting" forever. */
const WATCHDOG_INTERVAL_MS = 30_000;
/** visibilitychange + focus + pageshow usually fire together on resume. */
const RESUME_THROTTLE_MS = 1_000;
/** Minimum interval between automatic shift pack refreshes while staying active. */
const AUTO_PREWARM_INTERVAL_MS = 5 * 60_000;
/** Concurrent photo upload lanes while online for ~3x faster room sync. */
const LIVE_PHOTO_CONCURRENCY = 3;

const OfflineSyncContext = createContext<OfflineSyncContextValue | null>(null);

function emptyReplayResult(): OfflineReplayResult {
  return {
    attempted: 0,
    synced: 0,
    failed: 0,
    conflicts: 0,
    stoppedByNetwork: false,
    heldCompletions: 0,
    nextRetryAt: null,
    hasMorePending: false,
  };
}

function defaultOfflinePackSummary(): OfflinePackSummary {
  return (
    readStoredPackSummary() ?? {
      status: "idle",
      jobCount: 0,
      activeChecklistCount: 0,
      roomCount: 0,
      templateCount: 0,
      lastSyncedAt: null,
      storagePersisted: false,
      storageUsageBytes: null,
    }
  );
}

/**
 * `navigator.onLine` is read directly (not only React state) so an `online`
 * event can flush before useNetworkStatus has re-rendered.
 */
function isDeviceOnline() {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

export function OfflineSyncProvider({ children }: PropsWithChildren) {
  const convex = useConvex();
  const { isAuthenticated } = useConvexAuth();
  const currentUser = useQuery(api.users.getMe, isAuthenticated ? {} : "skip") as
    | CachedUserSnapshot
    | null
    | undefined;
  const isOnline = useNetworkStatus();
  const { count } = useOutboxCount();
  const [syncing, setSyncing] = useState(false);
  const [lastReplayResult, setLastReplayResult] = useState<OfflineReplayResult | null>(null);
  const [offlinePack, setOfflinePack] = useState<OfflinePackSummary>(defaultOfflinePackSummary);
  const syncingRef = useRef(false);
  const warmingRef = useRef(false);
  const lastPrewarmAtRef = useRef(0);
  // A flush requested mid-flush is remembered, never dropped.
  const rerunRequestedRef = useRef(false);
  const rerunForceRef = useRef(false);
  const rerunWaitersRef = useRef<Array<(result: OfflineReplayResult) => void>>([]);
  const retryTimerRef = useRef<number | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const rerunTimerRef = useRef<number | null>(null);
  const lastResumeAtRef = useRef(0);
  const isMountedRef = useRef(true);
  const latestStateRef = useRef({ isAuthenticated, currentUser });
  latestStateRef.current = { isAuthenticated, currentUser };

  useEffect(() => {
    isMountedRef.current = true;
    void requestPersistentStorage();
    return () => {
      isMountedRef.current = false;
      for (const timerRef of [retryTimerRef, debounceTimerRef, rerunTimerRef]) {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
      }
      const waiters = rerunWaitersRef.current.splice(0);
      for (const resolve of waiters) resolve(emptyReplayResult());
    };
  }, []);

  // Keep OS home-screen badge in sync with pending offline items.
  useEffect(() => {
    updateAppBadge(count);
  }, [count]);

  // Synchronize user-scoped local cache identity whenever the live user resolves.
  useEffect(() => {
    if (!currentUser?._id) return;
    void syncOfflineCacheIdentity(currentUser).then(() => {
      const stored = readStoredPackSummary();
      if (stored && isMountedRef.current) {
        setOfflinePack((prev) => (prev.lastSyncedAt ? prev : stored));
      }
    });
  }, [currentUser]);

  const runPrewarm = useEffectEvent(
    async (options?: { force?: boolean }): Promise<OfflinePackSummary | null> => {
      const user = latestStateRef.current.currentUser;
      if (!isDeviceOnline() || !latestStateRef.current.isAuthenticated || !user?._id) {
        return null;
      }
      if (warmingRef.current) {
        return null;
      }
      const now = Date.now();
      if (!options?.force && now - lastPrewarmAtRef.current < AUTO_PREWARM_INTERVAL_MS) {
        return null;
      }

      warmingRef.current = true;
      lastPrewarmAtRef.current = now;
      if (isMountedRef.current) {
        setOfflinePack((prev) => ({ ...prev, status: "warming" }));
      }
      try {
        await syncOfflineCacheIdentity(user);
        const summary = await prewarmOfflineShiftPack(convex, user);
        if (isMountedRef.current) {
          setOfflinePack(summary);
        }
        return summary;
      } catch {
        if (isMountedRef.current) {
          setOfflinePack((prev) => ({
            ...prev,
            status: prev.lastSyncedAt ? "partial" : "idle",
          }));
        }
        return null;
      } finally {
        warmingRef.current = false;
      }
    }
  );

  const refreshOfflinePack = useCallback(() => runPrewarm({ force: true }), []);

  // Quietly pre-warm the full shift offline pack shortly after login / reconnect.
  useEffect(() => {
    if (!isOnline || !isAuthenticated || !currentUser?._id) {
      return;
    }
    const timer = window.setTimeout(() => {
      void runPrewarm({ force: false });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [currentUser?._id, isAuthenticated, isOnline]);

  function canSyncNow() {
    return (
      isMountedRef.current && isDeviceOnline() && latestStateRef.current.isAuthenticated
    );
  }

  function scheduleRetryTimer(nextRetryAt: number) {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
    }
    const delayMs = Math.max(500, nextRetryAt - Date.now());
    retryTimerRef.current = window.setTimeout(() => {
      retryTimerRef.current = null;
      void runFlush({});
    }, delayMs);
  }

  function scheduleRerun() {
    if (rerunTimerRef.current !== null) {
      return;
    }
    rerunTimerRef.current = window.setTimeout(() => {
      rerunTimerRef.current = null;
      const force = rerunForceRef.current;
      const waiters = rerunWaitersRef.current.splice(0);
      rerunRequestedRef.current = false;
      rerunForceRef.current = false;
      void runFlush({
        manual: force || waiters.length > 0,
        ignoreBackoff: force,
        ignoreRetryLimit: force,
      }).then((result) => {
        for (const resolve of waiters) resolve(result);
      });
    }, RERUN_DELAY_MS);
  }

  const runFlush = useEffectEvent(async (request: FlushRequest): Promise<OfflineReplayResult> => {
    const manual = request.manual ?? false;
    const force = Boolean(request.ignoreBackoff || request.ignoreRetryLimit);

    if (!isDeviceOnline() || !isAuthenticated) {
      return emptyReplayResult();
    }

    if (syncingRef.current) {
      // Record it; the running flush triggers a follow-up when it finishes.
      rerunRequestedRef.current = true;
      if (force) rerunForceRef.current = true;
      if (manual) {
        return await new Promise<OfflineReplayResult>((resolve) => {
          rerunWaitersRef.current.push(resolve);
        });
      }
      return emptyReplayResult();
    }

    let authenticatedUserId = currentUser?._id ? String(currentUser._id) : undefined;
    if (!authenticatedUserId) {
      if (!manual) {
        return emptyReplayResult();
      }
      const loadedUser = await convex.query(api.users.getMe, {});
      authenticatedUserId = loadedUser?._id ? String(loadedUser._id) : undefined;
      if (!authenticatedUserId || syncingRef.current) {
        return emptyReplayResult();
      }
    }

    // This flush covers whatever the pending backoff timer was waiting for;
    // `finally` schedules a fresh one from this run's result.
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    syncingRef.current = true;
    setSyncing(true);

    let result: OfflineReplayResult | null = null;
    try {
      result = await flushOfflineOutbox(convex, {
        authenticatedUserId,
        ignoreBackoff: request.ignoreBackoff ?? manual,
        ignoreRetryLimit: request.ignoreRetryLimit ?? manual,
        photoConcurrency: LIVE_PHOTO_CONCURRENCY,
      });
      if (isMountedRef.current) {
        setLastReplayResult(result);
      }
      return result;
    } finally {
      syncingRef.current = false;
      if (isMountedRef.current) {
        setSyncing(false);
      }

      if (canSyncNow()) {
        if (result?.nextRetryAt !== null && result?.nextRetryAt !== undefined) {
          scheduleRetryTimer(result.nextRetryAt);
        }
        if (rerunRequestedRef.current || result?.hasMorePending) {
          scheduleRerun();
        }
      } else {
        rerunRequestedRef.current = false;
        rerunForceRef.current = false;
        const waiters = rerunWaitersRef.current.splice(0);
        for (const resolve of waiters) resolve(result ?? emptyReplayResult());
      }
    }
  });

  const flushNowEvent = useEffectEvent(async (options?: FlushNowOptions) => {
    const manual = options?.manual ?? true;
    return await runFlush({ manual, ignoreBackoff: manual, ignoreRetryLimit: manual });
  });

  // Stable identity so callers can list it in hook dependencies.
  const flushNow = useCallback(
    (options?: FlushNowOptions) => flushNowEvent(options),
    []
  );

  // Outbox changed (new work, or items settled): flush shortly after.
  useEffect(() => {
    if (!isOnline || !isAuthenticated || !currentUser?._id || count === 0) {
      return;
    }

    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void runFlush({});
    }, AUTO_FLUSH_DEBOUNCE_MS);

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [count, currentUser?._id, isAuthenticated, isOnline]);

  // iOS/Android native app + PWA tab resume and reconnect: anything interrupted
  // by the camera, a locked screen, or a dead zone resumes immediately.
  const handleResume = useEffectEvent(() => {
    if (!isDeviceOnline() || !isAuthenticated) {
      return;
    }
    const now = Date.now();
    if (now - lastResumeAtRef.current < RESUME_THROTTLE_MS) {
      return;
    }
    lastResumeAtRef.current = now;
    void runFlush({ ignoreBackoff: true, ignoreRetryLimit: true });
    void runPrewarm({ force: false });
  });

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") handleResume();
    };
    const onResume = () => handleResume();

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onResume);
    window.addEventListener("pageshow", onResume);
    window.addEventListener("online", onResume);
    const unsubNative = subscribeNativeAppResume(onResume);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onResume);
      window.removeEventListener("pageshow", onResume);
      window.removeEventListener("online", onResume);
      unsubNative();
    };
  }, []);

  // Watchdog: while work is waiting, periodically wake the sync loop.
  useEffect(() => {
    if (!isOnline || !isAuthenticated || count === 0) {
      return;
    }

    const interval = window.setInterval(() => {
      if (!syncingRef.current) {
        void runFlush({ ignoreRetryLimit: true });
      }
    }, WATCHDOG_INTERVAL_MS);

    return () => window.clearInterval(interval);
  }, [count, isAuthenticated, isOnline]);

  const value = useMemo(
    () => ({ syncing, lastReplayResult, flushNow, offlinePack, refreshOfflinePack }),
    [flushNow, lastReplayResult, offlinePack, refreshOfflinePack, syncing]
  );

  return <OfflineSyncContext.Provider value={value}>{children}</OfflineSyncContext.Provider>;
}

export function useOfflineSync() {
  const value = useContext(OfflineSyncContext);

  if (!value) {
    throw new Error("useOfflineSync must be used within OfflineSyncProvider");
  }

  return value;
}
