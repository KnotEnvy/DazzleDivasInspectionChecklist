import { OfflineSyncProvider } from "@/app/OfflineSyncProvider";
import { AppShell } from "@/components/AppShell";

export function AuthenticatedLayout() {
  return (
    <OfflineSyncProvider>
      <AppShell />
    </OfflineSyncProvider>
  );
}
