import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "convex/_generated/api";
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  ClipboardPenLine,
  Clock3,
  CloudDownload,
  DollarSign,
  Download,
  House,
  Inbox,
  LogOut,
  MoreHorizontal,
  ReceiptText,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  WalletCards,
  Wifi,
  WifiOff,
  X,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useCachedQuery } from "@/hooks/useCachedQuery";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { useOutboxCount } from "@/hooks/useOutboxCount";
import { useOutboxConflicts } from "@/hooks/useOutboxConflicts";
import { useInstallPrompt } from "@/hooks/useInstallPrompt";
import { useOfflineSync } from "@/app/OfflineSyncProvider";
import { AdminNotificationBell } from "@/components/AdminNotificationBell";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { OfflineCenterSheet } from "@/components/OfflineCenterSheet";
import { EditionSwitcher } from "@/editions/EditionSwitcher";
import { getOutboxReviewHref } from "@/lib/offlineReplay";
import { clearAllOfflineCachesOnSignOut } from "@/lib/offlineCache";
import { OFFLINE_CACHE_KEYS } from "@/lib/offlinePrewarmer";
import { prefetchCoreRoutesIdle, prefetchRoute } from "@/lib/routePrefetch";
import {
  exitNativeApp,
  subscribeNativeBackButton,
  triggerHaptic,
} from "@/lib/nativeBridge";

const statusPill =
  "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-bold shadow-[0_1px_2px_rgba(15,23,42,0.05)] transition-colors";

// Routes that live in the admin "More" menu on phones, so the More tab can show it holds the current page.
const ADMIN_MORE_PATHS = ["/admin", "/admin/inbox", "/admin/copilot", "/admin/templates", "/checklists/new", "/history", "/invoices", "/finance"];
const WORKER_MORE_PATHS = ["/history"];

const ROLE_LABEL: Record<string, string> = {
  ADMIN: "Admin",
  CLEANER: "Cleaner",
  INSPECTOR: "Inspector",
};

type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  badge?: number;
};

function isUnderPath(pathname: string, paths: string[]) {
  return paths.some((path) =>
    path === "/admin"
      ? pathname === "/admin" || pathname === "/admin/review-changes"
      : pathname === path || pathname.startsWith(`${path}/`)
  );
}

function initialsOf(name: string | undefined) {
  if (!name) return "·";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? `${parts[0]![0]}${parts[parts.length - 1]![0]}` : (parts[0] ?? "").slice(0, 2);
  return letters.toUpperCase() || "·";
}

function formatBadge(count: number, cap = 50) {
  return count >= cap ? `${cap}+` : String(count);
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Interactive plain-language sync pill. Tapping always opens the Offline & Sync
 * Center (or jumps straight to conflict review), giving crew 1-tap visibility
 * into offline shift readiness, queued uploads, and phone app installation.
 */
function SyncStatusPill({
  isOnline,
  syncing,
  unsentCount,
  attentionCount,
  attentionHref,
  offlineReady,
  onOpenCenter,
}: {
  isOnline: boolean;
  syncing: boolean;
  unsentCount: number;
  attentionCount: number;
  attentionHref: string | null;
  offlineReady: boolean;
  onOpenCenter: () => void;
}) {
  if (attentionCount > 0) {
    const text = `${attentionCount} need${attentionCount === 1 ? "s" : ""} attention`;
    const content = (
      <>
        <AlertTriangle aria-hidden className="h-3.5 w-3.5" />
        {text}
      </>
    );
    const className = `${statusPill} border-rose-300 bg-rose-50 text-rose-800`;
    return attentionHref ? (
      <Link aria-label={`${text}. Open it to fix.`} className={`${className} press-tactile focus-ring hover:bg-rose-100`} to={attentionHref}>
        {content}
      </Link>
    ) : (
      <button className={`${className} press-tactile focus-ring cursor-pointer hover:bg-rose-100`} onClick={onOpenCenter} type="button">
        {content}
      </button>
    );
  }

  if (!isOnline) {
    return (
      <button
        aria-label={unsentCount > 0 ? `Offline. ${unsentCount} saved on this phone, waiting to sync. Open offline center.` : "Offline. Open offline center."}
        className={`${statusPill} press-tactile focus-ring cursor-pointer border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200`}
        onClick={onOpenCenter}
        title="Tap to open Offline & Sync Center"
        type="button"
      >
        {unsentCount > 0 ? <Smartphone aria-hidden className="h-3.5 w-3.5" /> : <WifiOff aria-hidden className="h-3.5 w-3.5" />}
        {unsentCount > 0 ? `Offline · ${unsentCount} saved` : "Offline"}
      </button>
    );
  }

  if (syncing) {
    return (
      <button
        aria-label="Syncing now. Tap for details."
        className={`${statusPill} press-tactile focus-ring cursor-pointer border-brand-200 bg-brand-50 text-brand-800`}
        onClick={onOpenCenter}
        type="button"
      >
        <RefreshCw aria-hidden className="h-3.5 w-3.5 motion-safe:animate-spin" />
        Syncing now
      </button>
    );
  }

  if (unsentCount > 0) {
    return (
      <button
        aria-label={`${unsentCount} saved on this phone, waiting to sync. Tap to open sync center.`}
        className={`${statusPill} press-tactile focus-ring min-h-[44px] cursor-pointer border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 sm:min-h-0`}
        onClick={onOpenCenter}
        title="Tap to open sync center"
        type="button"
      >
        <Smartphone aria-hidden className="h-3.5 w-3.5" />
        {unsentCount} waiting
        <RefreshCw aria-hidden className="h-3 w-3 opacity-70" />
      </button>
    );
  }

  return (
    <button
      aria-label={offlineReady ? "Online, ready for offline use. Tap to open Offline Center." : "Online, everything synced. Tap to open Offline Center."}
      className={`${statusPill} press-tactile focus-ring cursor-pointer border-emerald-200 bg-white/80 text-emerald-800 hover:bg-emerald-50`}
      onClick={onOpenCenter}
      title={offlineReady ? "Shift downloaded for offline use — tap for details" : "Tap to open Offline Center"}
      type="button"
    >
      <span aria-hidden className="relative flex h-2 w-2">
        <span className="absolute inset-0 rounded-full bg-emerald-400 opacity-60 motion-safe:animate-ping [animation-duration:2.4s]" />
        <span className="relative h-2 w-2 rounded-full bg-emerald-500" />
      </span>
      <Wifi aria-hidden className="hidden h-3.5 w-3.5 sm:block" />
      Online
    </button>
  );
}

export function AppShell() {
  const { signOut } = useAuthActions();
  const navigate = useNavigate();
  const { user, isAdmin } = useCurrentUser();
  const isOnline = useNetworkStatus();
  const { count } = useOutboxCount();
  const { conflicts: conflictItems, conflictCount } = useOutboxConflicts();
  const { syncing, flushNow, offlinePack } = useOfflineSync();
  const install = useInstallPrompt();
  const { data: pendingUpdates } = useCachedQuery(
    api.workOrderUpdates.list,
    user?.role === "ADMIN" ? { view: "pending" } : "skip",
    {
      cacheKey: user?.role === "ADMIN" ? OFFLINE_CACHE_KEYS.workOrderPending : null,
      category: "admin",
      userId: user?._id ?? null,
    }
  );
  const pendingInboxCount = pendingUpdates?.length ?? 0;
  const { pathname } = useLocation();
  const moreIsActive = isUnderPath(pathname, isAdmin ? ADMIN_MORE_PATHS : WORKER_MORE_PATHS);

  const [offlineCenterOpen, setOfflineCenterOpen] = useState(false);

  // "More" bottom sheet: closed → open → closing (exit animation) → closed.
  const [sheet, setSheet] = useState<"closed" | "open" | "closing">("closed");
  const moreOpen = sheet === "open";
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);

  // Pre-warm the user's top route JS chunks during idle time for 0ms tab switches.
  useEffect(() => {
    if (!user?._id) return;
    prefetchCoreRoutesIdle(isAdmin);
  }, [isAdmin, user?._id]);

  // Native Android hardware back button support inside the Capacitor phone app.
  useEffect(() => {
    return subscribeNativeBackButton((canGoBack) => {
      if (offlineCenterOpen) {
        setOfflineCenterOpen(false);
        return;
      }
      if (sheet === "open") {
        setSheet("closed");
        return;
      }
      if (canGoBack && pathname !== "/") {
        navigate(-1);
      } else {
        exitNativeApp();
      }
    });
  }, [navigate, offlineCenterOpen, pathname, sheet]);

  const closeMore = useCallback((restoreFocus = true) => {
    setSheet((current) => {
      if (current !== "open") return current;
      if (prefersReducedMotion()) return "closed";
      window.clearTimeout(closeTimer.current);
      closeTimer.current = window.setTimeout(() => setSheet("closed"), 200);
      return "closing";
    });
    if (restoreFocus) moreButtonRef.current?.focus({ preventScroll: true });
  }, []);

  const toggleMore = useCallback(() => {
    triggerHaptic("selection");
    if (sheet === "open") {
      closeMore();
    } else {
      window.clearTimeout(closeTimer.current);
      setSheet("open");
    }
  }, [closeMore, sheet]);

  // Navigating anywhere closes the sheet instantly.
  useEffect(() => {
    window.clearTimeout(closeTimer.current);
    setSheet("closed");
  }, [pathname]);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  // While the sheet is open: lock page scroll, focus the first action, close on Escape.
  useEffect(() => {
    if (!moreOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const firstAction = sheetRef.current?.querySelector<HTMLElement>("[data-sheet-action]");
    firstAction?.focus({ preventScroll: true });
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") closeMore();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [closeMore, moreOpen]);

  const handleSignOut = useCallback(() => {
    setSheet("closed");
    setOfflineCenterOpen(false);
    void clearAllOfflineCachesOnSignOut().finally(() => {
      void signOut();
    });
  }, [signOut]);

  const desktopNav: NavItem[] = isAdmin
    ? [
        { to: "/", label: "Dashboard", icon: House, end: true },
        { to: "/my-schedule", label: "My Schedule", icon: CalendarDays },
        { to: "/checklists/new", label: "New Checklist", icon: ClipboardList },
        { to: "/history", label: "History", icon: Clock3 },
        { to: "/invoices", label: "Invoices", icon: ReceiptText },
        { to: "/schedule", label: "Dispatch", icon: SlidersHorizontal },
        { to: "/admin/inbox", label: "Inbox", icon: Inbox, badge: pendingInboxCount },
        { to: "/admin/copilot", label: "Copilot", icon: Sparkles },
        { to: "/admin", label: "Admin", icon: Shield, end: true },
        { to: "/admin/properties", label: "Properties", icon: Building2 },
        { to: "/admin/templates", label: "Templates", icon: ClipboardPenLine },
        { to: "/finance", label: "Finance", icon: DollarSign },
      ]
    : [
        { to: "/", label: "Dashboard", icon: House, end: true },
        { to: "/my-schedule", label: "My Schedule", icon: CalendarDays },
        { to: "/checklists/active", label: "Active Inspections", icon: ClipboardList },
        { to: "/history", label: "History", icon: Clock3 },
        { to: "/pay", label: "My Pay", icon: WalletCards },
      ];

  const dockNav: NavItem[] = isAdmin
    ? [
        { to: "/", label: "Dashboard", icon: House, end: true },
        { to: "/my-schedule", label: "Schedule", icon: CalendarDays },
        { to: "/schedule", label: "Dispatch", icon: SlidersHorizontal },
        { to: "/admin/properties", label: "Properties", icon: Building2 },
      ]
    : [
        { to: "/", label: "Dashboard", icon: House, end: true },
        { to: "/my-schedule", label: "Schedule", icon: CalendarDays },
        { to: "/checklists/active", label: "Active", icon: ClipboardList },
        { to: "/pay", label: "My Pay", icon: WalletCards },
      ];

  const moreNav: NavItem[] = isAdmin
    ? [
        { to: "/admin/inbox", label: "Inbox", icon: Inbox, badge: pendingInboxCount },
        { to: "/admin/copilot", label: "Copilot", icon: Sparkles },
        { to: "/checklists/new", label: "New Checklist", icon: ClipboardList },
        { to: "/history", label: "History", icon: Clock3 },
        { to: "/admin", label: "Admin", icon: Shield, end: true },
        { to: "/admin/templates", label: "Templates", icon: ClipboardPenLine },
        { to: "/invoices", label: "Invoices", icon: ReceiptText },
        { to: "/finance", label: "Finance", icon: DollarSign },
      ]
    : [{ to: "/history", label: "History", icon: Clock3 }];

  const handleSyncNow = useCallback(async () => {
    const plural = (n: number) => `${n} item${n === 1 ? "" : "s"}`;
    if (!isOnline || (typeof navigator !== "undefined" && navigator.onLine === false)) {
      toast("Still offline — work is saved on this phone");
      return;
    }
    triggerHaptic("medium");
    const toastId = toast.loading(`Syncing ${plural(count)}…`);
    try {
      const result = await flushNow({ manual: true });
      if (result.conflicts > 0) {
        triggerHaptic("warning");
        toast.error(`${plural(result.conflicts)} need${result.conflicts === 1 ? "s" : ""} attention`, { id: toastId });
      } else if (result.failed > 0 || result.stoppedByNetwork) {
        triggerHaptic("warning");
        toast.error(
          result.synced > 0
            ? `Synced ${plural(result.synced)} — weak signal, the rest is saved and will keep retrying`
            : "Weak signal — work is saved on this phone and will keep retrying",
          { id: toastId }
        );
      } else if (result.synced > 0) {
        triggerHaptic("success");
        toast.success(`Synced ${plural(result.synced)}`, { id: toastId });
      } else if (result.heldCompletions > 0) {
        toast("Finishing rooms after their photos upload", { id: toastId });
      } else {
        toast.success("Everything is synced", { id: toastId });
      }
    } catch {
      toast.error("Couldn't sync right now — work is saved on this phone", { id: toastId });
    }
  }, [count, flushNow, isOnline]);

  const roleLabel = user?.role ? ROLE_LABEL[user.role] ?? user.role : "…";
  const syncPill = (
    <SyncStatusPill
      attentionCount={conflictCount}
      attentionHref={conflictItems[0] ? getOutboxReviewHref(conflictItems[0]) : null}
      isOnline={isOnline}
      offlineReady={offlinePack.status === "ready"}
      onOpenCenter={() => {
        triggerHaptic("light");
        setOfflineCenterOpen(true);
      }}
      syncing={syncing}
      unsentCount={count}
    />
  );

  return (
    <div className="mx-auto flex min-h-screen w-full min-w-0 max-w-6xl flex-col px-3 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-4 md:px-6 md:pb-8 md:pt-5 lg:px-8">
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-xl focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-brand-800 focus:shadow-lg"
        href="#main-content"
      >
        Skip to content
      </a>

      {/* Command header (frosted; blur lives on a pseudo-element so fixed popovers keep viewport positioning) */}
      <header className="frost-backdrop z-[45] mb-3 rounded-[22px] md:mb-5 md:rounded-[26px]">
        <div className="flex items-center justify-between gap-2 p-2 pl-2.5 md:gap-4 md:p-3 md:pl-3.5">
          <Link
            aria-label="Dazzle Divas Cleaning Hub — go to dashboard"
            className="focus-ring group flex min-w-0 items-center gap-2.5 rounded-2xl md:gap-3"
            onPointerEnter={() => prefetchRoute("/")}
            to="/"
          >
            <span className="logo-halo flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] p-0.5 transition-transform duration-500 ease-spring group-hover:scale-105 md:h-12 md:w-12 md:rounded-2xl">
              <img
                alt="Dazzle Divas logo"
                className="h-full w-full object-contain"
                height={48}
                src="/pink-dazzleLogo.WEBP"
                width={48}
              />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[10px] font-extrabold uppercase tracking-[0.22em] text-brand-700 md:text-[11px]">
                Dazzle Divas
              </span>
              <span className="block truncate font-display text-[15px] font-bold leading-tight tracking-tight text-slate-900 md:text-lg">
                Cleaning Hub
              </span>
            </span>
            <span className="hidden shrink-0 sm:inline-flex">
              <DazzleButterfly mood="idle" size="xs" />
            </span>
          </Link>

          <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
            {install.canPromptNativeInstall ? (
              <button
                aria-label="Install Dazzle Divas app on this device"
                className={`${statusPill} press-tactile focus-ring hidden cursor-pointer border-brand-200 bg-brand-50 text-brand-800 hover:bg-brand-100 md:inline-flex`}
                onClick={() => {
                  triggerHaptic("medium");
                  void install.triggerInstall().then((outcome) => {
                    if (outcome === "accepted") {
                      triggerHaptic("success");
                      toast.success("Dazzle Divas app installed!");
                    }
                  });
                }}
                title="Install Dazzle Divas as a standalone app"
                type="button"
              >
                <Download aria-hidden className="h-3.5 w-3.5" />
                Install App
              </button>
            ) : null}
            {syncPill}
            {isAdmin ? <AdminNotificationBell /> : null}
            <div className="hidden items-center rounded-full border border-border bg-white/85 p-1 shadow-[0_1px_2px_rgba(15,23,42,0.05)] md:flex">
              <span className="flex items-center gap-2 pl-0.5 pr-2.5" title={user?.name ? `Signed in as ${user.name} (${roleLabel})` : undefined}>
                <span
                  aria-hidden
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-[linear-gradient(135deg,#f472b6_0%,#be185d_60%,#0891b2_130%)] text-[11px] font-extrabold tracking-wide text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]"
                >
                  {initialsOf(user?.name)}
                </span>
                <span className="hidden min-w-0 leading-tight lg:block">
                  <span className="block max-w-[10rem] truncate text-[13px] font-bold text-slate-900">{user?.name ?? "…"}</span>
                  <span className="block text-[10px] font-bold uppercase tracking-[0.14em] text-brand-700">{roleLabel}</span>
                </span>
                <span className="sr-only">Signed in as {user?.name ?? "…"} ({roleLabel})</span>
              </span>
              <button
                className="focus-ring press-tactile inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-bold text-slate-600 transition-colors hover:bg-brand-50 hover:text-brand-800"
                onClick={handleSignOut}
                type="button"
              >
                <LogOut aria-hidden className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </div>

        {/* Desktop / tablet segmented navigation */}
        <nav aria-label="Main" className="hidden px-2 pb-2 md:block md:px-3 md:pb-3">
          <div className="segmented-nav scrollbar-none bg-slate-100/70 ring-1 ring-inset ring-slate-200/70 [mask-image:linear-gradient(90deg,transparent_0,#000_6px,#000_calc(100%-6px),transparent_100%)]">
            {desktopNav.map((item) => (
              <NavLink
                key={item.to}
                className={({ isActive }) => `segmented-item${isActive ? " is-active" : ""}`}
                end={item.end}
                onFocus={() => prefetchRoute(item.to)}
                onPointerEnter={() => prefetchRoute(item.to)}
                to={item.to}
              >
                <item.icon aria-hidden className="h-4 w-4" />
                {item.label}
                {item.badge ? (
                  <span className="count-badge" aria-label={`${item.badge} pending`}>
                    {formatBadge(item.badge)}
                  </span>
                ) : null}
              </NavLink>
            ))}
          </div>
        </nav>
      </header>

      {/* Compact browser-only banner to install Dazzle Divas as a full-screen phone app */}
      {install.showInstallBanner ? (
        <div className="mb-3 flex items-center gap-2.5 rounded-2xl border border-brand-200 bg-gradient-to-r from-brand-50 via-white to-accent-50 px-3 py-2 shadow-sm">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white">
            <Download className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-extrabold text-slate-900">
              Install Dazzle Divas App
            </p>
            <p className="truncate text-[11px] font-semibold text-slate-600">
              Works on phones & desktop — faster launch, full offline checklists & camera vault
            </p>
          </div>
          <button
            className="focus-ring press-tactile shrink-0 rounded-xl bg-brand-600 px-3 py-2 text-xs font-extrabold text-white hover:bg-brand-700"
            onClick={() => {
              if (install.canPromptNativeInstall) {
                void install.triggerInstall();
              } else {
                setOfflineCenterOpen(true);
              }
            }}
            type="button"
          >
            {install.canPromptNativeInstall ? "Install" : "How to"}
          </button>
          <button
            aria-label="Dismiss install prompt"
            className="focus-ring inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            onClick={install.dismissBanner}
            type="button"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      <div className="mb-3 md:mb-4">
        <EditionSwitcher isAdmin={isAdmin} />
      </div>

      {/*
        Phones: no outer panel. Every route already renders its own cards, so a padded
        glass-panel here cost ~56px of width on a 375px screen and drew card-in-card borders.
        Tablet and up keep the framed workspace.
      */}
      <main className="app-main min-w-0 max-w-full flex-1 outline-none md:p-5 lg:p-6" id="main-content" tabIndex={-1}>
        <Outlet />
      </main>

      {/* Mobile floating dock */}
      <nav aria-label="Main" className="dock md:hidden">
        <div className="dock-bar surface-frost">
          {dockNav.map((item) => (
            <DockLink key={item.to} item={item} />
          ))}
          <button
            ref={moreButtonRef}
            aria-controls="more-sheet"
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            className={`dock-item${moreIsActive || moreOpen ? " is-active" : ""}`}
            onClick={toggleMore}
            type="button"
          >
            <span className="dock-icon relative">
              <MoreHorizontal aria-hidden className="h-[22px] w-[22px]" />
              {isAdmin && pendingInboxCount > 0 ? (
                <span aria-hidden className="pulse-dot absolute -right-1 -top-0.5" />
              ) : null}
            </span>
            <span className="dock-label">More</span>
            {isAdmin && pendingInboxCount > 0 ? (
              <span className="sr-only">, {pendingInboxCount} pending inbox updates</span>
            ) : null}
          </button>
        </div>
      </nav>

      {/* Mobile "More" bottom sheet */}
      {sheet !== "closed" ? (
        <div className="fixed inset-0 z-[60] md:hidden">
          <div
            aria-hidden
            className={`scrim absolute inset-0 ${sheet === "closing" ? "animate-fade-out" : "animate-fade-in"}`}
            onClick={() => closeMore()}
          />
          <div
            ref={sheetRef}
            aria-label="More"
            aria-modal="true"
            className={`absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-[28px] border-t border-white bg-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2 shadow-[0_-20px_50px_-20px_rgba(131,24,67,0.35)] ${
              sheet === "closing" ? "animate-sheet-down" : "animate-sheet-up"
            }`}
            id="more-sheet"
            role="dialog"
          >
            <div aria-hidden className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200" />

            <div className="mb-4 flex items-center gap-3">
              <span
                aria-hidden
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,#f472b6_0%,#be185d_60%,#0891b2_130%)] text-sm font-extrabold text-white shadow-[0_6px_16px_-8px_rgba(190,24,93,0.7)]"
              >
                {initialsOf(user?.name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-base font-bold text-slate-900">{user?.name ?? "…"}</p>
                <span className="pill-badge mt-0.5">{roleLabel}</span>
              </div>
              <button
                aria-label="Close menu"
                className="icon-button h-10 w-10"
                onClick={() => closeMore()}
                type="button"
              >
                <X aria-hidden className="h-4 w-4" />
              </button>
            </div>

            <div className="stagger-children grid grid-cols-3 gap-2">
              {moreNav.map((item) => (
                <NavLink
                  key={item.to}
                  className={({ isActive }) =>
                    `press-tactile focus-ring relative flex min-h-[84px] flex-col items-center justify-center gap-2 rounded-2xl border px-2 py-3 text-center text-[12px] font-bold leading-tight transition-colors ${
                      isActive
                        ? "border-brand-200 bg-brand-50 text-brand-800"
                        : "border-slate-200/80 bg-slate-50/70 text-slate-700 hover:border-brand-200 hover:bg-brand-50/60"
                    }`
                  }
                  data-sheet-action
                  end={item.end}
                  onClick={() => closeMore(false)}
                  onTouchStart={() => prefetchRoute(item.to)}
                  to={item.to}
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-brand-700 shadow-[0_1px_2px_rgba(15,23,42,0.06)] ring-1 ring-brand-100">
                    <item.icon aria-hidden className="h-[18px] w-[18px]" />
                  </span>
                  {item.label}
                  {item.badge ? (
                    <span className="count-badge absolute right-2 top-2" aria-label={`${item.badge} pending`}>
                      {formatBadge(item.badge)}
                    </span>
                  ) : null}
                </NavLink>
              ))}
              <button
                className="press-tactile focus-ring relative flex min-h-[84px] flex-col items-center justify-center gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/70 px-2 py-3 text-center text-[12px] font-bold leading-tight text-slate-700 transition-colors hover:border-brand-200 hover:bg-brand-50/60"
                data-sheet-action
                onClick={() => {
                  closeMore(false);
                  setOfflineCenterOpen(true);
                }}
                type="button"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-emerald-700 shadow-[0_1px_2px_rgba(15,23,42,0.06)] ring-1 ring-emerald-100">
                  <CloudDownload aria-hidden className="h-[18px] w-[18px]" />
                </span>
                Offline & App
              </button>
            </div>

            <button
              className="press-tactile focus-ring mt-3 flex min-h-[52px] w-full items-center gap-3 rounded-2xl border border-rose-100 bg-rose-50/60 px-4 text-left text-sm font-bold text-rose-700 transition-colors hover:bg-rose-50"
              data-sheet-action
              onClick={handleSignOut}
              type="button"
            >
              <LogOut aria-hidden className="h-[18px] w-[18px]" />
              <span className="flex-1">Sign Out</span>
              <ChevronRight aria-hidden className="h-4 w-4 opacity-60" />
            </button>
          </div>
        </div>
      ) : null}

      <OfflineCenterSheet
        onClose={() => setOfflineCenterOpen(false)}
        onSyncNow={handleSyncNow}
        open={offlineCenterOpen}
      />
    </div>
  );
}

function DockLink({ item }: { item: NavItem }) {
  const Icon = item.icon;
  return (
    <NavLink
      className={({ isActive }) => `dock-item${isActive ? " is-active" : ""}`}
      end={item.end}
      onClick={() => triggerHaptic("selection")}
      onFocus={() => prefetchRoute(item.to)}
      onPointerEnter={() => prefetchRoute(item.to)}
      onTouchStart={() => prefetchRoute(item.to)}
      to={item.to}
    >
      {({ isActive }) => (
        <>
          <span className="dock-icon">
            <Icon aria-hidden className="h-[22px] w-[22px]" strokeWidth={isActive ? 2.4 : 2} />
          </span>
          <span className="dock-label">{item.label}</span>
        </>
      )}
    </NavLink>
  );
}
