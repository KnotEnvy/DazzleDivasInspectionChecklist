import { useCallback, useEffect, useState } from "react";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { getOutboxCount } from "@/lib/offlineOutbox";

/**
 * Unsent outbox items for the signed-in user. Photos captured under another
 * account on a shared phone are excluded (same rule as `useOutboxItems`), so
 * switching accounts never leaves a phantom "X waiting" pill.
 */
export function useOutboxCount() {
  const [count, setCount] = useState(0);
  const { user } = useCurrentUser();
  const ownerId = user?._id ? String(user._id) : null;

  const refresh = useCallback(async () => {
    try {
      setCount(await getOutboxCount({ ownerId }));
    } catch {
      // IndexedDB unavailable (private mode, eviction): keep the last count.
    }
  }, [ownerId]);

  useEffect(() => {
    const handler = () => void refresh();
    window.addEventListener("dazzle:outbox-changed", handler);
    void refresh();

    return () => {
      window.removeEventListener("dazzle:outbox-changed", handler);
    };
  }, [refresh]);

  return {
    count,
    refresh,
  };
}
