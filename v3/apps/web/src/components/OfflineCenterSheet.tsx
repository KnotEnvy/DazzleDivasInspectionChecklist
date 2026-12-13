import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import {
  AlertTriangle,
  CheckCircle2,
  CloudDownload,
  Download,
  HardDrive,
  RefreshCw,
  Share,
  ShieldCheck,
  Smartphone,
  Wifi,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { useConnectionDetails } from "@/hooks/useNetworkStatus";
import { useOutboxCount } from "@/hooks/useOutboxCount";
import { useOutboxConflicts } from "@/hooks/useOutboxConflicts";
import { useInstallPrompt } from "@/hooks/useInstallPrompt";
import { useOfflineSync } from "@/app/OfflineSyncProvider";
import { getOutboxReviewHref } from "@/lib/offlineReplay";
import { triggerHaptic } from "@/lib/nativeBridge";

function formatRelativeTime(timestamp: number | null): string {
  if (!timestamp) return "Not downloaded yet";
  const diffSec = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (diffSec < 45) return "Just now";
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return "Managed automatically";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB used`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB used`;
}

export function OfflineCenterSheet({
  open,
  onClose,
  onSyncNow,
}: {
  open: boolean;
  onClose: () => void;
  onSyncNow: () => Promise<void>;
}) {
  const { isOnline, connectionType } = useConnectionDetails();
  const { count } = useOutboxCount();
  const { conflicts, conflictCount } = useOutboxConflicts();
  const { syncing, offlinePack, refreshOfflinePack } = useOfflineSync();
  const install = useInstallPrompt();
  const [refreshingPack, setRefreshingPack] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeButtonRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  const isWarming = refreshingPack || offlinePack.status === "warming";

  async function handleDownloadShift() {
    if (!isOnline) {
      toast.error("Reconnect briefly to refresh your offline shift pack.");
      return;
    }
    triggerHaptic("medium");
    setRefreshingPack(true);
    try {
      const result = await refreshOfflinePack();
      if (result) {
        triggerHaptic("success");
        toast.success(
          `Offline ready: ${result.jobCount} job${result.jobCount === 1 ? "" : "s"}, ${result.activeChecklistCount} active checklist${result.activeChecklistCount === 1 ? "" : "s"}`
        );
      } else {
        toast("Already up to date");
      }
    } finally {
      setRefreshingPack(false);
    }
  }

  async function handleInstallClick() {
    triggerHaptic("medium");
    const outcome = await install.triggerInstall();
    if (outcome === "accepted") {
      triggerHaptic("success");
      toast.success("Dazzle Divas app installed on your phone!");
    }
  }

  const connectionLabel = !isOnline
    ? "Offline mode"
    : connectionType === "wifi"
      ? "Online · Wi-Fi"
      : connectionType === "cellular"
        ? "Online · Cellular"
        : "Online · Live";

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-4">
      <div
        aria-hidden
        className="scrim absolute inset-0 animate-fade-in"
        onClick={onClose}
      />
      <div
        aria-label="Offline and Phone App Center"
        aria-modal="true"
        className="relative z-10 max-h-[88dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[28px] border border-white bg-white px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-20px_50px_-20px_rgba(131,24,67,0.35)] animate-sheet-up sm:rounded-[28px] sm:p-6"
        role="dialog"
      >
        <div aria-hidden className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${
                  isOnline
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-slate-300 bg-slate-100 text-slate-700"
                }`}
              >
                {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                {connectionLabel}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-[11px] font-extrabold text-brand-800">
                <Smartphone className="h-3 w-3" />
                {install.runtimeLabel}
              </span>
            </div>
            <h2 className="mt-2 font-display text-xl font-extrabold text-slate-950">
              Offline & Sync Center
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">
              Start checklists, check tasks, and capture photos with zero cell signal.
            </p>
          </div>
          <button
            ref={closeButtonRef}
            aria-label="Close offline center"
            className="icon-button h-10 w-10 shrink-0"
            onClick={onClose}
            type="button"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Conflict alert if any */}
        {conflictCount > 0 ? (
          <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-3.5">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold text-rose-900">
                  {conflictCount} item{conflictCount === 1 ? "" : "s"} need{conflictCount === 1 ? "s" : ""} review
                </p>
                <p className="mt-0.5 text-xs text-rose-800">
                  Everything else on your phone is safe and keeps syncing normally.
                </p>
                {conflicts[0] ? (
                  <Link
                    className="mt-2 inline-flex min-h-[40px] items-center rounded-xl bg-rose-600 px-3.5 text-xs font-extrabold text-white hover:bg-rose-700"
                    onClick={onClose}
                    to={getOutboxReviewHref(conflicts[0])}
                  >
                    Open item to fix
                  </Link>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {/* Shift Offline Pack Card */}
        <section className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-brand-700">
                Offline Shift Pack
              </p>
              <p className="mt-0.5 text-sm font-bold text-slate-900">
                {offlinePack.lastSyncedAt
                  ? `Ready for no-signal properties · ${formatRelativeTime(offlinePack.lastSyncedAt)}`
                  : isWarming
                    ? "Downloading your shift for offline use…"
                    : "Tap below to preload today's shift"}
              </p>
            </div>
            {offlinePack.status === "ready" ? (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
            ) : (
              <CloudDownload className="h-5 w-5 shrink-0 text-brand-600" />
            )}
          </div>

          <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-slate-200/80 bg-white px-2 py-2">
              <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Jobs</dt>
              <dd className="mt-0.5 font-display text-lg font-extrabold tabular-nums text-slate-900">
                {offlinePack.jobCount}
              </dd>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-white px-2 py-2">
              <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Rooms</dt>
              <dd className="mt-0.5 font-display text-lg font-extrabold tabular-nums text-slate-900">
                {offlinePack.roomCount}
              </dd>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-white px-2 py-2">
              <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Templates</dt>
              <dd className="mt-0.5 font-display text-lg font-extrabold tabular-nums text-slate-900">
                {offlinePack.templateCount}
              </dd>
            </div>
          </dl>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <HardDrive className="h-3.5 w-3.5 text-slate-400" />
              {formatBytes(offlinePack.storageUsageBytes)}
            </span>
            {offlinePack.storagePersisted || install.isNative ? (
              <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" />
                {install.isNative ? "Native disk vault" : "Protected storage"}
              </span>
            ) : null}
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className="field-button primary min-h-[44px] flex-1 gap-2 px-4 text-sm"
              disabled={!isOnline || isWarming}
              onClick={() => void handleDownloadShift()}
              type="button"
            >
              <CloudDownload className={`h-4 w-4 ${isWarming ? "motion-safe:animate-bounce" : ""}`} />
              {isWarming ? "Downloading shift…" : "Download shift for offline"}
            </button>

            {count > 0 ? (
              <button
                className="field-button secondary min-h-[44px] gap-2 px-4 text-sm"
                disabled={!isOnline || syncing}
                onClick={() => void onSyncNow()}
                type="button"
              >
                <RefreshCw className={`h-4 w-4 ${syncing ? "motion-safe:animate-spin" : ""}`} />
                {syncing ? "Syncing…" : `Sync ${count} waiting`}
              </button>
            ) : null}
          </div>
        </section>

        {/* Download / Install Phone App Card (shown in browser) */}
        {!install.isNative && !install.isInstalled ? (
          <section className="mt-4 rounded-2xl border border-brand-200 bg-gradient-to-br from-brand-50 via-white to-accent-50 p-4">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
                <Zap className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-base font-extrabold text-slate-950">
                  Install Dazzle App (Phone & Desktop)
                </h3>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-700">
                  Faster full-screen launch, protected offline storage, instant camera capture,
                  and home-screen / desktop quick shortcuts.
                </p>

                {install.canPromptNativeInstall ? (
                  <button
                    className="field-button primary mt-3 min-h-[44px] w-full gap-2 px-4 text-sm"
                    onClick={() => void handleInstallClick()}
                    type="button"
                  >
                    <Download className="h-4 w-4" />
                    Install on this device
                  </button>
                ) : install.isIosBrowser ? (
                  <ol className="mt-2.5 space-y-1.5 rounded-xl border border-brand-100 bg-white/90 p-3 text-xs font-semibold text-slate-700">
                    <li className="flex items-center gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[11px] font-extrabold text-brand-800">
                        1
                      </span>
                      <span>
                        Tap the <Share className="mx-0.5 inline h-3.5 w-3.5 text-brand-700" />{" "}
                        <strong>Share</strong> button in Safari
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[11px] font-extrabold text-brand-800">
                        2
                      </span>
                      <span>
                        Tap <strong>Add to Home Screen</strong> → <strong>Add</strong>
                      </span>
                    </li>
                  </ol>
                ) : (
                  <p className="mt-2 text-xs font-semibold text-brand-800">
                    In Chrome, Edge, or Safari, click the address bar install icon or browser menu
                    and choose <strong>Install App</strong> / <strong>Add to Home Screen</strong>{" "}
                    (or <strong>Add to Dock</strong> on Mac).
                  </p>
                )}
              </div>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
