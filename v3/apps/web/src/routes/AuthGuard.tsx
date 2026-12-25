import { useEffect } from "react";
import { Navigate } from "react-router-dom";
import { useConvexAuth } from "convex/react";
import { LoadingQuip } from "@/components/LoadingQuip";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import {
  hasStoredConvexSession,
  readBrowserLocalStorage,
  shouldRenderOfflineShell,
} from "@/lib/offlineSession";
import {
  clearAllOfflineCachesOnSignOut,
  getCachedHotUserSync,
} from "@/lib/offlineCache";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const isOnline = useNetworkStatus();

  // If online auth finishes and confirms the session is invalid/revoked, wipe
  // any local user cache immediately so nothing stale lingers on the device.
  useEffect(() => {
    if (!isLoading && !isAuthenticated && isOnline) {
      void clearAllOfflineCachesOnSignOut();
    }
  }, [isAuthenticated, isLoading, isOnline]);

  if (isLoading) {
    const hasStoredSession = hasStoredConvexSession(readBrowserLocalStorage());
    const hasHotUser = Boolean(getCachedHotUserSync());
    // Instant warm boot: when this device already has a stored session + cached
    // identity (or is offline with a stored session), render the shell on frame 0
    // while Convex finishes reconnecting in the background.
    if (
      shouldRenderOfflineShell({
        isOnline,
        isAuthLoading: isLoading,
        hasStoredSession,
      }) ||
      (hasStoredSession && hasHotUser)
    ) {
      return <>{children}</>;
    }
    return <LoadingQuip />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}
