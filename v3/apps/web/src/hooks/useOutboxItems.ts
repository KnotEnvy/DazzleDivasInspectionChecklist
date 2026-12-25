import { useCallback, useEffect, useMemo, useState } from "react";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { getOutboxItems, type OutboxItem } from "@/lib/offlineOutbox";

export function useOutboxItems(options?: { includeResolved?: boolean }) {
  const includeResolved = options?.includeResolved === true;
  const [items, setItems] = useState<OutboxItem[]>([]);
  const { user } = useCurrentUser();
  const visibleItems = useMemo(() => items.filter((item) => item.type !== "UPLOAD_PHOTO" || !item.payload.ownerId || item.payload.ownerId === user?._id), [items, user?._id]);

  const refresh = useCallback(async () => {
    setItems(await getOutboxItems({ includeResolved }));
  }, [includeResolved]);

  useEffect(() => {
    const handler = () => void refresh();
    window.addEventListener("dazzle:outbox-changed", handler);
    void refresh();

    return () => {
      window.removeEventListener("dazzle:outbox-changed", handler);
    };
  }, [refresh]);

  return {
    items: visibleItems,
    refresh,
  };
}
