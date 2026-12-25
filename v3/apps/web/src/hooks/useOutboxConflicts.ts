import { useCallback, useEffect, useState } from "react";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { getOutboxConflicts, type OutboxItem } from "@/lib/offlineOutbox";

/**
 * Lightweight indexed hook that only reads `CONFLICT` outbox records, avoiding
 * full-table IndexedDB reads or photo payload hydration in global chrome.
 */
export function useOutboxConflicts() {
  const [conflicts, setConflicts] = useState<OutboxItem[]>([]);
  const { user } = useCurrentUser();
  const ownerId = user?._id ? String(user._id) : null;

  const refresh = useCallback(async () => {
    try {
      setConflicts(await getOutboxConflicts({ ownerId }));
    } catch {
      // IndexedDB unavailable: keep last state.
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
    conflicts,
    conflictCount: conflicts.length,
    refresh,
  };
}
