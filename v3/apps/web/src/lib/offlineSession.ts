/**
 * Convex Auth persists the session JWT in localStorage as `__convexAuthJWT_<namespace>`.
 * On an offline cold start (PWA relaunch with no signal) `useConvexAuth()` stays in
 * `isLoading` forever because the handshake needs the network. When a session was stored
 * on this device we can still mount the app shell so cleaners see the Offline pill and
 * their phone-saved work instead of an endless loading screen. Data stays server-gated:
 * queries simply wait, and the real auth check resumes the moment the device reconnects.
 */
export const CONVEX_AUTH_JWT_STORAGE_PREFIX = "__convexAuthJWT";

type StorageLike = Pick<Storage, "length" | "key" | "getItem">;

export function hasStoredConvexSession(storage: StorageLike | null | undefined): boolean {
  if (!storage) return false;
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key && key.startsWith(CONVEX_AUTH_JWT_STORAGE_PREFIX) && storage.getItem(key)) {
        return true;
      }
    }
  } catch {
    // Restricted storage (private mode / embedded webviews): treat as no session.
  }
  return false;
}

/** `window.localStorage` itself can throw (SecurityError) in restricted webviews. */
export function readBrowserLocalStorage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function shouldRenderOfflineShell({
  isOnline,
  isAuthLoading,
  hasStoredSession,
}: {
  isOnline: boolean;
  isAuthLoading: boolean;
  hasStoredSession: boolean;
}): boolean {
  return !isOnline && isAuthLoading && hasStoredSession;
}
