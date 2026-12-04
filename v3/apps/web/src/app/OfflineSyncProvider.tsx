import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";
import { useConvex, useConvexAuth, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import { flushOfflineOutbox, type OfflineReplayResult } from "@/lib/offlineReplay";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { useOutboxCount } from "@/hooks/useOutboxCount";

type OfflineSyncContextValue = {
  syncing: boolean;
  lastReplayResult: OfflineReplayResult | null;
  flushNow: (options?: { manual?: boolean }) => Promise<OfflineReplayResult>;
};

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
  };
}

export function OfflineSyncProvider({ children }: PropsWithChildren) {
  const convex = useConvex();
  const { isAuthenticated } = useConvexAuth();
  const currentUser = useQuery(api.users.getMe, isAuthenticated ? {} : "skip");
  const isOnline = useNetworkStatus();
  const { count } = useOutboxCount();
  const [syncing, setSyncing] = useState(false);
  const [lastReplayResult, setLastReplayResult] = useState<OfflineReplayResult | null>(null);
  const syncingRef = useRef(false);
  const retryTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);
  const latestStateRef = useRef({ isOnline, isAuthenticated });
  latestStateRef.current = { isOnline, isAuthenticated };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, []);

  function clearRetryTimer() {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }

  const runFlush = useEffectEvent(async (manual: boolean) => {
    if (!isOnline || !isAuthenticated || syncingRef.current) {
      return emptyReplayResult();
    }

    let authenticatedUserId = currentUser?._id ? String(currentUser._id) : undefined;
    if (!authenticatedUserId) {
      if (!manual) {
        return emptyReplayResult();
      }
      const loadedUser = await convex.query(api.users.getMe, {});
      authenticatedUserId = loadedUser?._id ? String(loadedUser._id) : undefined;
      if (!authenticatedUserId) {
        return emptyReplayResult();
      }
    }

    clearRetryTimer();
    syncingRef.current = true;
    setSyncing(true);

    let result: OfflineReplayResult | null = null;
    try {
      result = await flushOfflineOutbox(convex, {
        authenticatedUserId,
        ignoreBackoff: manual,
        ignoreRetryLimit: manual,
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
      if (
        isMountedRef.current &&
        latestStateRef.current.isOnline &&
        latestStateRef.current.isAuthenticated &&
        result?.nextRetryAt !== null &&
        result?.nextRetryAt !== undefined
      ) {
        const delayMs = Math.max(500, result.nextRetryAt - Date.now());
        clearRetryTimer();
        retryTimerRef.current = window.setTimeout(() => {
          retryTimerRef.current = null;
          void runFlush(false);
        }, delayMs);
      }
    }
  });

  const flushNow = useEffectEvent(async (options?: { manual?: boolean }) => {
    return await runFlush(options?.manual ?? true);
  });

  useEffect(() => {
    clearRetryTimer();

    if (!isOnline || !isAuthenticated || !currentUser?._id || count === 0) {
      return;
    }

    retryTimerRef.current = window.setTimeout(() => {
      retryTimerRef.current = null;
      void runFlush(false);
    }, 500);

    return () => {
      clearRetryTimer();
    };
  }, [count, currentUser?._id, isAuthenticated, isOnline]);

  return (
    <OfflineSyncContext.Provider
      value={{
        syncing,
        lastReplayResult,
        flushNow,
      }}
    >
      {children}
    </OfflineSyncContext.Provider>
  );
}

export function useOfflineSync() {
  const value = useContext(OfflineSyncContext);

  if (!value) {
    throw new Error("useOfflineSync must be used within OfflineSyncProvider");
  }

  return value;
}
