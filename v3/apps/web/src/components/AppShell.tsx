import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuthActions } from "@convex-dev/auth/react";
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  ClipboardList,
  ClipboardPenLine,
  Clock3,
  DollarSign,
  House,
  Inbox,
  LogOut,
  MoreHorizontal,
  ReceiptText,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Smartphone,
  WalletCards,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useClickOutside } from "@/hooks/useClickOutside";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { useOutboxCount } from "@/hooks/useOutboxCount";
import { useOutboxItems } from "@/hooks/useOutboxItems";
import { useOfflineSync } from "@/app/OfflineSyncProvider";
import { AdminNotificationBell } from "@/components/AdminNotificationBell";
import { getOutboxReviewHref } from "@/lib/offlineReplay";

const baseLink = "rounded-xl px-3 py-2 text-sm font-semibold transition";

const statusPill = "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold";

// Routes that live in the admin "More" menu on phones, so the More tab can show it holds the current page.
const ADMIN_MORE_PATHS = ["/admin", "/admin/inbox", "/admin/templates", "/checklists/new", "/history", "/invoices", "/finance"];
const WORKER_MORE_PATHS = ["/history"];

function isUnderPath(pathname: string, paths: string[]) {
  return paths.some((path) =>
    path === "/admin"
      ? pathname === "/admin" || pathname === "/admin/review-changes"
      : pathname === path || pathname.startsWith(`${path}/`)
  );
}

/**
 * One plain-language sync pill instead of separate Online / Queue / Conflicts counters.
 * Order matters: a problem the cleaner must act on outranks "offline", which outranks "syncing".
 */
function SyncStatusPill({
  isOnline,
  syncing,
  unsentCount,
  attentionCount,
  attentionHref,
}: {
  isOnline: boolean;
  syncing: boolean;
  unsentCount: number;
  attentionCount: number;
  attentionHref: string | null;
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
      <Link aria-label={`${text}. Open it to fix.`} className={`${className} hover:bg-rose-100`} to={attentionHref}>
        {content}
      </Link>
    ) : (
      <span className={className} role="status">{content}</span>
    );
  }

  if (!isOnline) {
    return (
      <span
        aria-label={unsentCount > 0 ? `Offline. ${unsentCount} saved on this phone, waiting to sync.` : "Offline"}
        className={`${statusPill} border-slate-300 bg-slate-100 text-slate-700`}
        role="status"
        title={unsentCount > 0 ? "Saved on this phone. It will sync when you're back online." : undefined}
      >
        {unsentCount > 0 ? <Smartphone aria-hidden className="h-3.5 w-3.5" /> : <WifiOff aria-hidden className="h-3.5 w-3.5" />}
        {unsentCount > 0 ? `Offline · ${unsentCount} saved` : "Offline"}
      </span>
    );
  }

  if (syncing) {
    return (
      <span aria-label="Syncing now" className={`${statusPill} border-brand-200 bg-brand-50 text-brand-800`} role="status">
        <RefreshCw aria-hidden className="h-3.5 w-3.5 motion-safe:animate-spin" />
        Syncing now
      </span>
    );
  }

  if (unsentCount > 0) {
    return (
      <span
        aria-label={`${unsentCount} saved on this phone, waiting to sync`}
        className={`${statusPill} border-sky-200 bg-sky-50 text-sky-800`}
        role="status"
      >
        <Smartphone aria-hidden className="h-3.5 w-3.5" />
        {unsentCount} waiting
      </span>
    );
  }

  return (
    <span aria-label="Online, everything synced" className={`${statusPill} border-emerald-200 bg-emerald-50 text-emerald-800`} role="status">
      <Wifi aria-hidden className="h-3.5 w-3.5" />
      Online
    </span>
  );
}

export function AppShell() {
  const { signOut } = useAuthActions();
  const { user, isAdmin } = useCurrentUser();
  const isOnline = useNetworkStatus();
  const { count } = useOutboxCount();
  const { items } = useOutboxItems();
  const { syncing } = useOfflineSync();
  const conflictItems = items.filter((item) => item.status === "CONFLICT");
  const conflictCount = conflictItems.length;
  const { pathname } = useLocation();
  const moreIsActive = isUnderPath(pathname, isAdmin ? ADMIN_MORE_PATHS : WORKER_MORE_PATHS);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const closeMore = useCallback(() => setMoreOpen(false), []);
  useClickOutside(moreRef, closeMore);

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-4 pb-24 pt-4 lg:px-8 lg:pb-8">
      <header className="glass-panel relative z-[45] mb-4 flex items-center justify-between gap-3 p-3 lg:p-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white/90 p-0.5 shadow-sm ring-1 ring-brand-100 lg:h-14 lg:w-14">
            <img
              alt="Dazzle Divas logo"
              className="h-full w-full object-contain"
              src="/pink-dazzleLogo.WEBP"
            />
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold uppercase tracking-[0.2em] text-brand-700">
              Dazzle Divas
            </p>
            <h1 className="truncate text-lg font-bold lg:text-xl">Cleaning Hub</h1>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {isAdmin ? <AdminNotificationBell /> : null}
          <SyncStatusPill
            attentionCount={conflictCount}
            attentionHref={conflictItems[0] ? getOutboxReviewHref(conflictItems[0]) : null}
            isOnline={isOnline}
            syncing={syncing}
            unsentCount={count}
          />
          <button className="field-button secondary px-3 hidden lg:inline-flex" onClick={() => void signOut()}>
            Sign Out
          </button>
        </div>
      </header>

      {/* Desktop top nav */}
      <nav aria-label="Main" className="glass-panel mb-4 hidden flex-wrap items-center gap-2 p-2 lg:flex">
        <NavLink
          to="/"
          end
          className={({ isActive }) =>
            `${baseLink} ${isActive ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-brand-50"}`
          }
        >
          <House className="mr-1 inline-block h-4 w-4" /> Dashboard
        </NavLink>
        <NavLink
          to="/my-schedule"
          className={({ isActive }) =>
            `${baseLink} ${isActive ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-brand-50"}`
          }
        >
          <CalendarDays className="mr-1 inline-block h-4 w-4" /> My Schedule
        </NavLink>
        <NavLink
          to={isAdmin ? "/checklists/new" : "/checklists/active"}
          className={({ isActive }) =>
            `${baseLink} ${isActive ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-brand-50"}`
          }
        >
          <ClipboardList className="mr-1 inline-block h-4 w-4" /> {isAdmin ? "New Checklist" : "Active Inspections"}
        </NavLink>
        <NavLink
          to="/history"
          className={({ isActive }) =>
            `${baseLink} ${isActive ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-brand-50"}`
          }
        >
          <Clock3 className="mr-1 inline-block h-4 w-4" /> History
        </NavLink>
        {!isAdmin && (
          <NavLink
            to="/pay"
            className={({ isActive }) =>
              `${baseLink} ${isActive ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-brand-50"}`
            }
          >
            <WalletCards className="mr-1 inline-block h-4 w-4" /> My Pay
          </NavLink>
        )}
        {isAdmin && (
          <NavLink
            to="/invoices"
            className={({ isActive }) =>
              `${baseLink} ${isActive ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-brand-50"}`
            }
          >
            <ReceiptText className="mr-1 inline-block h-4 w-4" /> Invoices
          </NavLink>
        )}
        {isAdmin && (
          <NavLink
            to="/schedule"
            className={({ isActive }) =>
              `${baseLink} ${isActive ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-brand-50"}`
            }
          >
            <SlidersHorizontal className="mr-1 inline-block h-4 w-4" /> Dispatch
          </NavLink>
        )}
        {isAdmin && (
          <NavLink
            to="/admin/inbox"
            className={({ isActive }) =>
              `${baseLink} ${isActive ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-brand-50"}`
            }
          >
            <Inbox className="mr-1 inline-block h-4 w-4" /> Inbox
          </NavLink>
        )}
        {isAdmin && (
          <NavLink
            to="/admin"
            end
            className={({ isActive }) =>
              `${baseLink} ${isActive ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-brand-50"}`
            }
          >
            <Shield className="mr-1 inline-block h-4 w-4" /> Admin
          </NavLink>
        )}
        {isAdmin && (
          <NavLink
            to="/admin/properties"
            className={({ isActive }) =>
              `${baseLink} ${isActive ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-brand-50"}`
            }
          >
            <Building2 className="mr-1 inline-block h-4 w-4" /> Properties
          </NavLink>
        )}
        {isAdmin && (
          <NavLink
            to="/admin/templates"
            className={({ isActive }) =>
              `${baseLink} ${isActive ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-brand-50"}`
            }
          >
            <ClipboardPenLine className="mr-1 inline-block h-4 w-4" /> Templates
          </NavLink>
        )}
        {isAdmin && (
          <NavLink
            to="/finance"
            className={({ isActive }) =>
              `${baseLink} ${isActive ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-brand-50"}`
            }
          >
            <DollarSign className="mr-1 inline-block h-4 w-4" /> Finance
          </NavLink>
        )}
      </nav>

      <main className="glass-panel flex-1 p-4 lg:p-6">
        <Outlet />
      </main>

      <footer className="mt-3 hidden text-center text-xs text-slate-500 lg:block">
        Signed in as {user?.name ?? "..."} ({user?.role ?? "..."})
      </footer>

      {/* Mobile bottom nav */}
      <nav aria-label="Main" className="bottom-nav flex items-center justify-around px-2 py-2 lg:hidden">
        {isAdmin ? (
          <>
            <MobileNavItem to="/" icon={<House className="h-5 w-5" />} label="Dashboard" end />
            <MobileNavItem to="/my-schedule" icon={<CalendarDays className="h-5 w-5" />} label="Schedule" />
            <MobileNavItem to="/schedule" icon={<SlidersHorizontal className="h-5 w-5" />} label="Dispatch" />
            <MobileNavItem to="/admin/properties" icon={<Building2 className="h-5 w-5" />} label="Properties" />
            <div className="relative" ref={moreRef}>
              <button
                aria-expanded={moreOpen}
                aria-haspopup="true"
                className={`flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[11px] font-semibold transition ${
                  moreIsActive || moreOpen ? "bg-brand-50 text-brand-700" : "text-slate-500 hover:bg-brand-50"
                }`}
                onClick={() => setMoreOpen(!moreOpen)}
                onKeyDown={(e) => { if (e.key === "Escape") setMoreOpen(false); }}
                type="button"
              >
                <MoreHorizontal className="h-5 w-5" />
                More
              </button>
              {moreOpen && (
                <div className="absolute bottom-full right-0 mb-2 w-52 rounded-2xl border border-border bg-white p-2 shadow-lg" role="menu">
                  <NavLink
                    to="/admin/inbox"
                    className="block rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-brand-50"
                    onClick={() => setMoreOpen(false)}
                    role="menuitem"
                  >
                    <Inbox className="mr-2 inline-block h-4 w-4" /> Inbox
                  </NavLink>
                  <NavLink
                    to="/checklists/new"
                    className="block rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-brand-50"
                    onClick={() => setMoreOpen(false)}
                    role="menuitem"
                  >
                    <ClipboardList className="mr-2 inline-block h-4 w-4" /> New Checklist
                  </NavLink>
                  <NavLink
                    to="/history"
                    className="block rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-brand-50"
                    onClick={() => setMoreOpen(false)}
                    role="menuitem"
                  >
                    <Clock3 className="mr-2 inline-block h-4 w-4" /> History
                  </NavLink>
                  <NavLink
                    to="/admin"
                    end
                    className="block rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-brand-50"
                    onClick={() => setMoreOpen(false)}
                    role="menuitem"
                  >
                    <Shield className="mr-2 inline-block h-4 w-4" /> Admin
                  </NavLink>
                  <NavLink
                    to="/admin/templates"
                    className="block rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-brand-50"
                    onClick={() => setMoreOpen(false)}
                    role="menuitem"
                  >
                    <ClipboardPenLine className="mr-2 inline-block h-4 w-4" /> Templates
                  </NavLink>
                  <NavLink
                    to="/invoices"
                    className="block rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-brand-50"
                    onClick={() => setMoreOpen(false)}
                    role="menuitem"
                  >
                    <ReceiptText className="mr-2 inline-block h-4 w-4" /> Invoices
                  </NavLink>
                  <NavLink
                    to="/finance"
                    className="block rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-brand-50"
                    onClick={() => setMoreOpen(false)}
                    role="menuitem"
                  >
                    <DollarSign className="mr-2 inline-block h-4 w-4" /> Finance
                  </NavLink>
                  <button
                    className="mt-1 w-full rounded-xl px-3 py-2 text-left text-sm font-semibold text-slate-700 hover:bg-brand-50"
                    onClick={() => { setMoreOpen(false); void signOut(); }}
                    role="menuitem"
                    type="button"
                  >
                    <LogOut className="mr-2 inline-block h-4 w-4" /> Sign Out
                  </button>
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <MobileNavItem to="/" icon={<House className="h-5 w-5" />} label="Dashboard" end />
            <MobileNavItem to="/my-schedule" icon={<CalendarDays className="h-5 w-5" />} label="Schedule" />
            <MobileNavItem
              to="/checklists/active"
              icon={<ClipboardList className="h-5 w-5" />}
              label="Active"
            />
            <MobileNavItem to="/pay" icon={<WalletCards className="h-5 w-5" />} label="My Pay" />
            <div className="relative" ref={moreRef}>
              <button
                aria-expanded={moreOpen}
                aria-haspopup="true"
                className={`flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[11px] font-semibold transition ${
                  moreIsActive || moreOpen ? "bg-brand-50 text-brand-700" : "text-slate-500 hover:bg-brand-50"
                }`}
                onClick={() => setMoreOpen(!moreOpen)}
                onKeyDown={(event) => { if (event.key === "Escape") setMoreOpen(false); }}
                type="button"
              >
                <MoreHorizontal className="h-5 w-5" />
                More
              </button>
              {moreOpen ? (
                <div className="absolute bottom-full right-0 mb-2 w-48 rounded-2xl border border-border bg-white p-2 shadow-lg" role="menu">
                  <NavLink
                    className="block rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-brand-50"
                    onClick={() => setMoreOpen(false)}
                    role="menuitem"
                    to="/history"
                  >
                    <Clock3 className="mr-2 inline-block h-4 w-4" /> History
                  </NavLink>
                  <button
                    className="mt-1 w-full rounded-xl px-3 py-2 text-left text-sm font-semibold text-slate-700 hover:bg-brand-50"
                    onClick={() => { setMoreOpen(false); void signOut(); }}
                    role="menuitem"
                    type="button"
                  >
                    <LogOut className="mr-2 inline-block h-4 w-4" /> Sign Out
                  </button>
                </div>
              ) : null}
            </div>
          </>
        )}
      </nav>
    </div>
  );
}

function MobileNavItem({
  to,
  icon,
  label,
  end,
}: {
  to: string;
  icon: React.ReactNode;
  label: string;
  end?: boolean;
}) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[11px] font-semibold transition ${
          isActive ? "bg-brand-50 text-brand-700" : "text-slate-500 hover:bg-brand-50"
        }`
      }
    >
      {icon}
      {label}
    </NavLink>
  );
}
