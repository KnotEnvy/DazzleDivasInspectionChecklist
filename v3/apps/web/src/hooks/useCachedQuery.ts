import { useEffect, useRef, useState } from "react";
import { useQuery } from "convex/react";
import type { FunctionReference, FunctionArgs, FunctionReturnType } from "convex/server";
import {
  readCache,
  readCacheSync,
  writeCache,
  type OfflineCacheCategory,
} from "@/lib/offlineCache";

type UseCachedQueryOptions = {
  cacheKey: string | null;
  category: OfflineCacheCategory;
  ttlMs?: number;
  userId?: string | null;
};

export type CachedQueryResult<T> = {
  data: T | undefined;
  isLive: boolean;
  isFromCache: boolean;
  cachedAt: number | null;
};

/**
 * Stale-While-Revalidate wrapper around Convex `useQuery`.
 * - Returns live Convex data immediately whenever available and mirrors it into
 *   the user-scoped memory + IndexedDB cache.
 * - While offline, reconnecting, or switching tabs, serves the cached snapshot
 *   on frame 0 (0ms latency) instead of flashing loading spinners.
 */
export function useCachedQuery<Query extends FunctionReference<"query">>(
  query: Query,
  args: FunctionArgs<Query> | "skip",
  options: UseCachedQueryOptions
): CachedQueryResult<FunctionReturnType<Query>> {
  type T = FunctionReturnType<Query>;
  const { cacheKey, category, ttlMs, userId } = options;

  const liveData = useQuery(query, args as never) as T | undefined;

  const [cachedState, setCachedState] = useState<{
    key: string | null;
    data: T | undefined;
    updatedAt: number | null;
  }>(() => {
    if (!cacheKey || args === "skip") {
      return { key: cacheKey, data: undefined, updatedAt: null };
    }
    const syncHit = readCacheSync<T>(cacheKey, { userId });
    return syncHit
      ? { key: cacheKey, data: syncHit.data, updatedAt: syncHit.updatedAt }
      : { key: cacheKey, data: undefined, updatedAt: null };
  });

  // Hydrate asynchronously from IndexedDB when memory mirror doesn't have it yet.
  useEffect(() => {
    if (!cacheKey || args === "skip") {
      setCachedState({ key: null, data: undefined, updatedAt: null });
      return;
    }

    const syncHit = readCacheSync<T>(cacheKey, { userId });
    if (syncHit) {
      setCachedState({ key: cacheKey, data: syncHit.data, updatedAt: syncHit.updatedAt });
      return;
    }

    let cancelled = false;
    setCachedState((prev) =>
      prev.key === cacheKey ? prev : { key: cacheKey, data: undefined, updatedAt: null }
    );

    void readCache<T>(cacheKey, { userId }).then((hit) => {
      if (cancelled || !hit) return;
      setCachedState({ key: cacheKey, data: hit.data, updatedAt: hit.updatedAt });
    });

    return () => {
      cancelled = true;
    };
  }, [args === "skip", cacheKey, userId]);

  // Persist fresh live Convex responses whenever the reference changes.
  const lastWrittenRef = useRef<{ key: string | null; data: T | undefined }>({
    key: null,
    data: undefined,
  });

  useEffect(() => {
    if (!cacheKey || args === "skip" || liveData === undefined) {
      return;
    }
    if (lastWrittenRef.current.key === cacheKey && lastWrittenRef.current.data === liveData) {
      return;
    }
    lastWrittenRef.current = { key: cacheKey, data: liveData };
    void writeCache(cacheKey, liveData, { category, ttlMs, userId });
  }, [args === "skip", cacheKey, category, liveData, ttlMs, userId]);

  if (args === "skip") {
    return {
      data: undefined,
      isLive: false,
      isFromCache: false,
      cachedAt: null,
    };
  }

  if (liveData !== undefined) {
    return {
      data: liveData,
      isLive: true,
      isFromCache: false,
      cachedAt: null,
    };
  }

  const matchesKey = cachedState.key === cacheKey;
  return {
    data: matchesKey ? cachedState.data : undefined,
    isLive: false,
    isFromCache: matchesKey && cachedState.data !== undefined,
    cachedAt: matchesKey ? cachedState.updatedAt : null,
  };
}
