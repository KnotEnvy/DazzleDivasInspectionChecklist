import { openOfflineDb, QUERY_CACHE_STORE } from "@/lib/offlineDb";
import { readBrowserLocalStorage } from "@/lib/offlineSession";

export type OfflineCacheCategory =
  | "user"
  | "schedule"
  | "jobDetail"
  | "inspection"
  | "room"
  | "template"
  | "properties"
  | "history"
  | "pay"
  | "admin";

export type CachedEnvelope<T = unknown> = {
  key: string;
  scope: string;
  category: OfflineCacheCategory;
  data: T;
  updatedAt: number;
  expiresAt: number;
};

export type CachedUserSnapshot = {
  _id: string;
  name: string;
  email: string;
  role: "ADMIN" | "CLEANER" | "INSPECTOR";
  isActive: boolean;
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const DEFAULT_TTL_BY_CATEGORY: Record<OfflineCacheCategory, number> = {
  user: 14 * DAY_MS,
  schedule: 7 * DAY_MS,
  // Sensitive property access / lockbox notes expire after 24 hours automatically.
  jobDetail: 24 * HOUR_MS,
  inspection: 7 * DAY_MS,
  room: 7 * DAY_MS,
  template: 7 * DAY_MS,
  properties: 7 * DAY_MS,
  history: 3 * DAY_MS,
  pay: 7 * DAY_MS,
  admin: 2 * DAY_MS,
};

const HOT_USER_STORAGE_KEY = "dazzle:offline:hot-user:v1";
const HOT_PACK_META_KEY = "dazzle:offline:pack-meta:v1";

/** Fast synchronous in-memory mirror keyed by full scoped key. */
const memoryCache = new Map<string, CachedEnvelope>();

let activeUserId: string | null = null;
let initializedFromStorage = false;

function getDeploymentNamespace(): string {
  try {
    const url = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
      ?.VITE_CONVEX_URL;
    if (url) {
      return new URL(url).host;
    }
  } catch {
    // Fallback below.
  }
  return "default";
}

function hydrateHotBootState() {
  if (initializedFromStorage) return;
  initializedFromStorage = true;
  const storage = readBrowserLocalStorage();
  if (!storage) return;

  try {
    const raw = storage.getItem(HOT_USER_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as {
      namespace?: string;
      user?: CachedUserSnapshot;
      updatedAt?: number;
      expiresAt?: number;
    };
    if (
      parsed.namespace === getDeploymentNamespace() &&
      parsed.user?._id &&
      (!parsed.expiresAt || parsed.expiresAt > Date.now())
    ) {
      activeUserId = parsed.user._id;
      const scope = buildScope(activeUserId);
      const fullKey = `${scope}::users.getMe`;
      memoryCache.set(fullKey, {
        key: fullKey,
        scope,
        category: "user",
        data: parsed.user,
        updatedAt: parsed.updatedAt ?? Date.now(),
        expiresAt: parsed.expiresAt ?? Date.now() + DEFAULT_TTL_BY_CATEGORY.user,
      });
    }
  } catch {
    // Ignore corrupted boot snapshot.
  }
}

function buildScope(userId: string): string {
  return `${getDeploymentNamespace()}::${userId}`;
}

export function getActiveCacheUserId(): string | null {
  hydrateHotBootState();
  return activeUserId;
}

export function getCachedHotUserSync(): CachedUserSnapshot | null {
  hydrateHotBootState();
  if (!activeUserId) return null;
  const entry = readCacheSync<CachedUserSnapshot>("users.getMe");
  return entry?.data ?? null;
}

function buildFullKey(cacheKey: string, explicitUserId?: string | null): string | null {
  hydrateHotBootState();
  const uid = explicitUserId ?? activeUserId;
  if (!uid) return null;
  return `${buildScope(uid)}::${cacheKey}`;
}

/**
 * Synchronizes the local cache scope with the authenticated Convex user.
 * If another user signs in on a shared phone, the prior user's cached views
 * are wiped immediately so zero operational data leaks across accounts.
 */
export async function syncOfflineCacheIdentity(
  user: CachedUserSnapshot | null | undefined
): Promise<void> {
  hydrateHotBootState();
  if (!user?._id) return;

  const previousUserId = activeUserId;
  if (previousUserId && previousUserId !== user._id) {
    await clearOfflineCacheForUser(previousUserId);
  }

  activeUserId = user._id;
  const now = Date.now();
  const expiresAt = now + DEFAULT_TTL_BY_CATEGORY.user;

  try {
    const storage = readBrowserLocalStorage();
    if (storage && "setItem" in storage) {
      (storage as Storage).setItem(
        HOT_USER_STORAGE_KEY,
        JSON.stringify({
          namespace: getDeploymentNamespace(),
          user: {
            _id: user._id,
            name: user.name,
            email: user.email,
            role: user.role,
            isActive: user.isActive,
          },
          updatedAt: now,
          expiresAt,
        })
      );
    }
  } catch {
    // Storage restricted; memory + IndexedDB still work.
  }

  await writeCache("users.getMe", user, {
    category: "user",
    userId: user._id,
    ttlMs: DEFAULT_TTL_BY_CATEGORY.user,
  });
}

export function readCacheSync<T>(
  cacheKey: string,
  options?: { userId?: string | null }
): { data: T; updatedAt: number } | null {
  const fullKey = buildFullKey(cacheKey, options?.userId);
  if (!fullKey) return null;

  const hit = memoryCache.get(fullKey);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    memoryCache.delete(fullKey);
    return null;
  }
  return { data: hit.data as T, updatedAt: hit.updatedAt };
}

export async function readCache<T>(
  cacheKey: string,
  options?: { userId?: string | null }
): Promise<{ data: T; updatedAt: number } | null> {
  const syncHit = readCacheSync<T>(cacheKey, options);
  if (syncHit) return syncHit;

  const fullKey = buildFullKey(cacheKey, options?.userId);
  if (!fullKey) return null;

  try {
    const database = await openOfflineDb();
    const record = (await database.get(QUERY_CACHE_STORE, fullKey)) as
      | CachedEnvelope<T>
      | undefined;
    if (!record) return null;

    if (record.expiresAt <= Date.now()) {
      void database.delete(QUERY_CACHE_STORE, fullKey).catch(() => undefined);
      return null;
    }

    memoryCache.set(fullKey, record);
    return { data: record.data, updatedAt: record.updatedAt };
  } catch {
    return null;
  }
}

export async function writeCache<T>(
  cacheKey: string,
  data: T,
  options: {
    category: OfflineCacheCategory;
    userId?: string | null;
    ttlMs?: number;
  }
): Promise<void> {
  hydrateHotBootState();
  const uid = options.userId ?? activeUserId;
  if (!uid) return;

  const scope = buildScope(uid);
  const fullKey = `${scope}::${cacheKey}`;
  const now = Date.now();
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_BY_CATEGORY[options.category];
  const record: CachedEnvelope<T> = {
    key: fullKey,
    scope,
    category: options.category,
    data,
    updatedAt: now,
    expiresAt: now + ttlMs,
  };

  memoryCache.set(fullKey, record);

  try {
    const database = await openOfflineDb();
    await database.put(QUERY_CACHE_STORE, record);
  } catch {
    // Non-fatal (quota/private mode): in-memory cache still speeds up navigation.
  }
}

export async function writeCacheBatch(
  entries: Array<{
    cacheKey: string;
    data: unknown;
    category: OfflineCacheCategory;
    ttlMs?: number;
  }>,
  userId?: string | null
): Promise<void> {
  hydrateHotBootState();
  const uid = userId ?? activeUserId;
  if (!uid || entries.length === 0) return;

  const scope = buildScope(uid);
  const now = Date.now();
  const records: CachedEnvelope[] = entries.map((entry) => {
    const fullKey = `${scope}::${entry.cacheKey}`;
    const ttlMs = entry.ttlMs ?? DEFAULT_TTL_BY_CATEGORY[entry.category];
    const record: CachedEnvelope = {
      key: fullKey,
      scope,
      category: entry.category,
      data: entry.data,
      updatedAt: now,
      expiresAt: now + ttlMs,
    };
    memoryCache.set(fullKey, record);
    return record;
  });

  try {
    const database = await openOfflineDb();
    const tx = database.transaction(QUERY_CACHE_STORE, "readwrite");
    for (const record of records) {
      await tx.store.put(record);
    }
    await tx.done;
  } catch {
    // Memory cache still updated.
  }
}

export async function pruneExpiredCacheEntries(): Promise<number> {
  const now = Date.now();
  let removed = 0;

  for (const [key, entry] of memoryCache.entries()) {
    if (entry.expiresAt <= now) {
      memoryCache.delete(key);
    }
  }

  try {
    const database = await openOfflineDb();
    const tx = database.transaction(QUERY_CACHE_STORE, "readwrite");
    const index = tx.store.index("expiresAt");
    let cursor = await index.openCursor(IDBKeyRange.upperBound(now));
    while (cursor) {
      await cursor.delete();
      removed += 1;
      cursor = await cursor.continue();
    }
    await tx.done;
  } catch {
    // Non-fatal.
  }

  return removed;
}

export async function clearOfflineCacheForUser(userId?: string | null): Promise<void> {
  const targetUserId = userId ?? activeUserId;
  if (!targetUserId) return;

  const scope = buildScope(targetUserId);
  for (const [key, entry] of memoryCache.entries()) {
    if (entry.scope === scope) {
      memoryCache.delete(key);
    }
  }

  try {
    const database = await openOfflineDb();
    const tx = database.transaction(QUERY_CACHE_STORE, "readwrite");
    const index = tx.store.index("scope");
    let cursor = await index.openCursor(IDBKeyRange.only(scope));
    while (cursor) {
      await cursor.delete();
      cursor = await cursor.continue();
    }
    await tx.done;
  } catch {
    // Non-fatal.
  }
}

export async function clearAllOfflineCachesOnSignOut(): Promise<void> {
  const prevUserId = activeUserId;
  activeUserId = null;
  memoryCache.clear();

  try {
    const storage = readBrowserLocalStorage();
    if (storage && "removeItem" in storage) {
      (storage as Storage).removeItem(HOT_USER_STORAGE_KEY);
      (storage as Storage).removeItem(HOT_PACK_META_KEY);
    }
  } catch {
    // Non-fatal.
  }

  if (prevUserId) {
    await clearOfflineCacheForUser(prevUserId);
  } else {
    try {
      const database = await openOfflineDb();
      await database.clear(QUERY_CACHE_STORE);
    } catch {
      // Non-fatal.
    }
  }
}

export type OfflinePackSummary = {
  status: "idle" | "warming" | "ready" | "partial";
  jobCount: number;
  activeChecklistCount: number;
  roomCount: number;
  templateCount: number;
  lastSyncedAt: number | null;
  storagePersisted: boolean;
  storageUsageBytes: number | null;
};

export function readStoredPackSummary(): OfflinePackSummary | null {
  try {
    const storage = readBrowserLocalStorage();
    const raw = storage?.getItem(HOT_PACK_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      namespace?: string;
      userId?: string;
      summary?: OfflinePackSummary;
    };
    if (
      parsed.namespace === getDeploymentNamespace() &&
      parsed.userId &&
      parsed.userId === getActiveCacheUserId() &&
      parsed.summary
    ) {
      return parsed.summary;
    }
  } catch {
    // Ignore parse errors.
  }
  return null;
}

export function saveStoredPackSummary(summary: OfflinePackSummary, userId?: string | null) {
  const uid = userId ?? getActiveCacheUserId();
  if (!uid) return;
  try {
    const storage = readBrowserLocalStorage();
    if (storage && "setItem" in storage) {
      (storage as Storage).setItem(
        HOT_PACK_META_KEY,
        JSON.stringify({
          namespace: getDeploymentNamespace(),
          userId: uid,
          summary,
        })
      );
    }
  } catch {
    // Non-fatal.
  }
}

export function resetOfflineCacheForTests() {
  memoryCache.clear();
  activeUserId = null;
  initializedFromStorage = false;
}
