import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { Bell, BellRing, CheckCheck, CheckCircle2, ChevronRight, PlayCircle, X } from "lucide-react";
import { useClickOutside } from "@/hooks/useClickOutside";

type AdminNotification = {
  _id: Id<"adminNotifications">;
  jobId: Id<"jobs">;
  eventType: "JOB_STARTED" | "JOB_COMPLETED";
  title: string;
  message: string;
  createdAt: number;
  readAt?: number;
};

type NotificationResult = {
  notifications: AdminNotification[];
  unreadCount: number;
};

const EVENT_STYLE: Record<AdminNotification["eventType"], { icon: typeof PlayCircle; label: string; tile: string }> = {
  JOB_STARTED: {
    icon: PlayCircle,
    label: "Started",
    tile: "bg-cyan-50 text-cyan-700 ring-cyan-100",
  },
  JOB_COMPLETED: {
    icon: CheckCircle2,
    label: "Completed",
    tile: "bg-emerald-50 text-emerald-700 ring-emerald-100",
  },
};

function formatWhen(timestamp: number, now: number) {
  const minutes = Math.round((now - timestamp) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24 && new Date(timestamp).toDateString() === new Date(now).toDateString()) return `${hours}h ago`;
  return new Date(timestamp).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function AdminNotificationBell() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(containerRef, close);

  const result = useQuery(api.notifications.listMine, {}) as NotificationResult | undefined;
  const markRead = useMutation(api.notifications.markRead);
  const markAllRead = useMutation(api.notifications.markAllRead);
  const unreadCount = result?.unreadCount ?? 0;
  const now = Date.now();

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus({ preventScroll: true });
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const BellIcon = unreadCount > 0 ? BellRing : Bell;

  return (
    <div className="relative" ref={containerRef}>
      <button
        ref={buttonRef}
        aria-expanded={open}
        aria-controls="admin-notification-panel"
        aria-label={`${unreadCount} unread admin notifications`}
        className={`icon-button relative h-9 w-9 ${open ? "border-brand-300 text-brand-700 shadow-[0_6px_16px_-10px_rgba(190,24,93,0.45)]" : ""}`}
        onClick={() => setOpen((current) => !current)}
        type="button"
      >
        <BellIcon aria-hidden className={`h-4 w-4 ${unreadCount > 0 ? "text-brand-700" : ""}`} />
        {unreadCount > 0 ? (
          <span aria-hidden className="absolute -right-1.5 -top-1.5 flex">
            <span className="count-badge animate-pop">{unreadCount > 9 ? "9+" : unreadCount}</span>
          </span>
        ) : null}
      </button>

      {open ? (
        <>
          {/* Phone scrim: taps here close the drawer (it sits inside the container, so click-outside won't). */}
          <div aria-hidden className="scrim animate-fade-in fixed inset-0 z-40 sm:hidden" onClick={close} />
          <div
            aria-label="Admin notifications"
            className="animate-dropdown-in fixed inset-x-2 top-2 z-50 flex max-h-[calc(100dvh-1rem)] flex-col overflow-hidden rounded-[22px] border border-white bg-white shadow-[0_24px_60px_-20px_rgba(131,24,67,0.4),0_0_0_1px_rgba(219,229,239,0.9)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:max-h-[min(34rem,calc(100dvh-7rem))] sm:w-[23rem]"
            id="admin-notification-panel"
            role="dialog"
          >
            <div className="relative overflow-hidden border-b border-slate-100 bg-[linear-gradient(135deg,#fdf2f8_0%,#ffffff_55%,#ecfeff_100%)] px-4 pb-3 pt-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-display text-[15px] font-bold text-slate-900">Admin Notifications</p>
                    {unreadCount > 0 ? <span className="pill-badge solid">{unreadCount} new</span> : null}
                  </div>
                  <p className="mt-0.5 text-xs font-medium text-slate-500">Job starts and completions</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {unreadCount > 0 ? (
                    <button
                      className="focus-ring press-tactile inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-xs font-bold text-brand-700 transition-colors hover:bg-white"
                      onClick={() => void markAllRead({})}
                      type="button"
                    >
                      <CheckCheck aria-hidden className="h-3.5 w-3.5" /> Read all
                    </button>
                  ) : null}
                  <button
                    aria-label="Close admin notifications"
                    className="focus-ring inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-white hover:text-slate-800"
                    onClick={close}
                    type="button"
                  >
                    <X aria-hidden className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
              {result === undefined ? (
                <div className="space-y-2 p-1">
                  <div className="skeleton h-[68px] rounded-2xl" />
                  <div className="skeleton h-[68px] rounded-2xl" />
                  <div className="skeleton h-[68px] rounded-2xl" />
                </div>
              ) : result.notifications.length === 0 ? (
                <div className="flex flex-col items-center px-6 py-10 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                    <Bell aria-hidden className="h-5 w-5" />
                  </span>
                  <p className="mt-3 text-sm font-bold text-slate-800">All quiet for now</p>
                  <p className="mt-1 text-sm text-slate-500">No job notifications yet.</p>
                </div>
              ) : (
                <ul className="stagger-children space-y-1">
                  {result.notifications.map((notification) => {
                    const style = EVENT_STYLE[notification.eventType] ?? EVENT_STYLE.JOB_STARTED;
                    const Icon = style.icon;
                    const unread = !notification.readAt;
                    return (
                      <li key={notification._id}>
                        <Link
                          className={`group focus-ring press-tactile relative flex gap-3 rounded-2xl border p-3 transition-colors ${
                            unread
                              ? "border-brand-100 bg-brand-50/60 hover:border-brand-200 hover:bg-brand-50"
                              : "border-transparent bg-white hover:border-slate-200 hover:bg-slate-50"
                          }`}
                          onClick={() => {
                            void markRead({ notificationId: notification._id });
                            setOpen(false);
                          }}
                          to={`/schedule?jobId=${notification.jobId}#dispatch-drawer`}
                        >
                          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ${style.tile}`}>
                            <Icon aria-hidden className="h-[18px] w-[18px]" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-start justify-between gap-2">
                              <span className={`min-w-0 break-words text-sm leading-snug text-slate-900 ${unread ? "font-bold" : "font-semibold"}`}>
                                {notification.title}
                              </span>
                              <span className="mt-0.5 shrink-0 text-[10.5px] font-semibold tabular-nums text-slate-400">
                                {formatWhen(notification.createdAt, now)}
                              </span>
                            </span>
                            <span className="mt-1 block break-words text-xs leading-relaxed text-slate-600">
                              {notification.message}
                            </span>
                            <span className="mt-1.5 flex items-center gap-1 text-[11px] font-bold text-brand-700 opacity-80 transition-opacity group-hover:opacity-100">
                              {style.label} · Open in Dispatch
                              <ChevronRight aria-hidden className="h-3 w-3 transition-transform duration-300 ease-spring group-hover:translate-x-0.5" />
                            </span>
                          </span>
                          {unread ? <span aria-hidden className="pulse-dot absolute left-1.5 top-1.5" /> : null}
                          {unread ? <span className="sr-only">Unread.</span> : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
