import { Navigate } from "react-router-dom";
import { useConvexAuth } from "convex/react";
import { LoadingQuip } from "@/components/LoadingQuip";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import {
  hasStoredConvexSession,
  readBrowserLocalStorage,
  shouldRenderOfflineShell,
} from "@/lib/offlineSession";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const isOnline = useNetworkStatus();

  if (isLoading) {
    // Offline PWA cold start: the auth handshake can't finish without a connection, so
    // mount the shell (Offline pill + phone-saved work) for a device that has a session.
    if (
      shouldRenderOfflineShell({
        isOnline,
        isAuthLoading: isLoading,
        hasStoredSession: hasStoredConvexSession(readBrowserLocalStorage()),
      })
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
