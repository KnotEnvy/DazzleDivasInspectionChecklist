import { useEffect } from "react";
import { api } from "convex/_generated/api";
import { useCachedQuery } from "@/hooks/useCachedQuery";
import {
  getCachedHotUserSync,
  syncOfflineCacheIdentity,
  type CachedUserSnapshot,
} from "@/lib/offlineCache";

export function useCurrentUser() {
  const cachedHot = getCachedHotUserSync();
  const { data: queriedUser, isFromCache, isLive } = useCachedQuery(api.users.getMe, {}, {
    cacheKey: "users.getMe",
    category: "user",
    userId: cachedHot?._id ?? null,
  });

  const user = (queriedUser !== undefined ? queriedUser : cachedHot ?? undefined) as
    | (CachedUserSnapshot & Record<string, unknown>)
    | null
    | undefined;

  useEffect(() => {
    if (isLive && queriedUser && queriedUser._id) {
      void syncOfflineCacheIdentity(queriedUser as unknown as CachedUserSnapshot);
    }
  }, [isLive, queriedUser]);

  return {
    user,
    isLoading: user === undefined,
    isFromCache: isFromCache || (!isLive && Boolean(cachedHot)),
    isAdmin: user?.role === "ADMIN",
    isCleaner: user?.role === "CLEANER",
    isInspector: user?.role === "INSPECTOR",
  };
}
