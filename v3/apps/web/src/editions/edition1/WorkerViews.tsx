import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  Eye,
  EyeOff,
  Home,
  KeyRound,
  LoaderCircle,
  MapPin,
  OctagonAlert,
  Play,
  Search,
  Sparkles,
  StickyNote,
  Timer,
} from "lucide-react";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { ButterflyEmptyState } from "@/components/ButterflyEmptyState";
import { OfflineQueuePanel } from "@/components/OfflineQueuePanel";
import {
  EntryCopyButton,
  JobQuickActions,
  NavigateLink,
  useEntryAccess,
  useEntryReveal,
} from "@/components/JobQuickActions";
import { normalizeNavigationAddress } from "@/lib/mapsNavigation";
import { getTimeGreeting } from "@/lib/motivation";
import {
  canLaunchJobChecklist,
  formatCrewLabel,
  formatRoomCounts,
  formatWorkerDayLabel,
  formatWorkerJobType,
  formatWorkerStatus,
  formatWorkerTime,
  formatWorkerTimeRange,
  getChecklistCtaLabel,
  guestArrivalFor,
  startOfDayLocal,
  useWorkerDashboardController,
} from "@/editions/shared/useWorkerDashboardController";
import type { JobStatus, WorkerJobDetail, WorkerScheduleJob } from "@/editions/shared/types";

type WorkerController = ReturnType<typeof useWorkerDashboardController>;

/* ───────────────────────────── helpers ───────────────────────────── */

function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

function formatCountdown(ms: number) {
  if (ms <= 0) return "Guests due now";
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    return `Guests in ${days}d ${hours % 24}h`;
  }
  if (hours > 0) return `Guests in ${hours}h ${minutes}m`;
  return `Guests in ${minutes}m`;
}

function firstNameOf(name?: string | null) {
  if (!name) return null;
  return name.trim().split(/\s+/)[0] || null;
}

const STATUS_PILL: Record<JobStatus, string> = {
  SCHEDULED: "pill-badge neutral",
  IN_PROGRESS: "pill-badge accent",
  BLOCKED: "pill-badge danger",
  COMPLETED: "pill-badge success",
  CANCELLED: "pill-badge neutral",
};

function StatusPill({ status }: { status: JobStatus }) {
  return (
    <span className={STATUS_PILL[status]}>
      {status === "IN_PROGRESS" ? (
        <span className="relative flex h-1.5 w-1.5">
          <span className="absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75 motion-safe:animate-ping" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-cyan-500" />
        </span>
      ) : null}
      {formatWorkerStatus(status)}
    </span>
  );
}

function B2BCountdownBadge({ job, now }: { job: WorkerScheduleJob; now: number }) {
  if (!job.isBackToBack || job.status === "COMPLETED") return null;
  const remaining = guestArrivalFor(job) - now;
  const urgent = remaining < 90 * 60_000;
  return (
    <span
      className={
        urgent
          ? "inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-1 text-[11px] font-extrabold text-white shadow-sm"
          : "inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-extrabold text-amber-800 ring-1 ring-amber-200"
      }
    >
      <Timer aria-hidden className="h-3.5 w-3.5 shrink-0" />
      B2B · {formatCountdown(remaining)}
    </span>
  );
}

function ctaBlockedReason(job: WorkerScheduleJob) {
  if (job.status === "COMPLETED") return "This job is complete — beautiful work!";
  if (job.status === "CANCELLED") return "This job was cancelled.";
  if (!job.checklistType) return "No checklist for this job type.";
  if (!job.assigneeId) return "Waiting on an assignment from the office.";
  return job.checklistStartBlockReason ?? "This checklist isn't ready to start yet.";
}

/* ───────────────────────── One-tap launch CTA ───────────────────────── */

function LaunchChecklistButton({
  ctrl,
  job,
  size = "hero",
}: {
  ctrl: WorkerController;
  job: WorkerScheduleJob;
  size?: "hero" | "compact";
}) {
  const queued = !job.linkedInspectionId && ctrl.queuedChecklistByJobId.has(job._id);
  const launchable = canLaunchJobChecklist(job, { isAdmin: ctrl.isAdmin }) && !queued;
  const starting = ctrl.startingJobId === job._id;
  const label = getChecklistCtaLabel(job, ctrl.isInspector, queued);
  const resuming = Boolean(job.linkedInspectionId);

  if (size === "compact") {
    return (
      <button
        aria-label={`${label}: ${job.propertyName}`}
        className="press-tactile focus-ring inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-glow-brand transition hover:bg-brand-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
        disabled={!launchable || starting}
        onClick={(event) => {
          event.stopPropagation();
          void ctrl.openOrStartChecklist(job);
        }}
        type="button"
      >
        {starting ? (
          <LoaderCircle aria-hidden className="h-5 w-5 motion-safe:animate-spin" />
        ) : resuming ? (
          <ArrowRight aria-hidden className="h-5 w-5" />
        ) : (
          <Play aria-hidden className="h-5 w-5" />
        )}
      </button>
    );
  }

  return (
    <div className="space-y-2">
      <button
        className={`press-tactile focus-ring group relative flex min-h-[60px] w-full items-center justify-center gap-2.5 overflow-hidden rounded-2xl px-4 py-2 text-center text-base font-extrabold leading-tight text-white min-[400px]:text-lg sm:gap-3 sm:px-5 transition disabled:cursor-not-allowed disabled:bg-none disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none ${
          resuming
            ? "bg-[linear-gradient(135deg,#0891b2_0%,#06b6d4_55%,#ec4899_130%)] shadow-[0_10px_28px_-10px_rgba(8,145,178,0.65)]"
            : "bg-[linear-gradient(135deg,#ec4899_0%,#db2777_45%,#be185d_100%)] shadow-glow-brand"
        }`}
        disabled={!launchable || starting}
        onClick={() => void ctrl.openOrStartChecklist(job)}
        type="button"
      >
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 skew-x-[-18deg] bg-white/25 opacity-0 transition duration-700 group-hover:left-full group-hover:opacity-100"
        />
        {starting ? (
          <LoaderCircle aria-hidden className="h-6 w-6 shrink-0 motion-safe:animate-spin" />
        ) : resuming ? (
          <ClipboardCheck aria-hidden className="h-6 w-6 shrink-0" />
        ) : (
          <Play aria-hidden className="h-6 w-6 shrink-0 fill-current" />
        )}
        <span className="min-w-0 break-words">{starting ? "Opening your checklist…" : label}</span>
        {!starting && launchable ? <ArrowRight aria-hidden className="h-5 w-5 shrink-0" /> : null}
      </button>
      {!launchable && !queued ? (
        <p className="text-center text-xs font-semibold text-slate-500">{ctaBlockedReason(job)}</p>
      ) : null}
      {queued ? (
        <p className="text-center text-xs font-semibold text-sky-700">
          Saved on this phone — it opens automatically once signal returns.
        </p>
      ) : null}
    </div>
  );
}

/* ───────────────────────── Access / lockbox card ───────────────────────── */

function AccessCard({
  detail,
  propertyName,
}: {
  detail: WorkerJobDetail | null | undefined;
  propertyName: string;
}) {
  const [revealed, setRevealed] = useEntryReveal(detail?._id ?? null);
  const entryMethod = detail?.property?.entryMethod?.trim();
  const access = useEntryAccess(detail?.property?.entryMethod, detail?.property?.accessInstructions);

  if (detail === undefined) {
    return <div className="skeleton h-[60px] rounded-2xl" />;
  }
  if (!access) return null;

  return (
    <div className="overflow-hidden rounded-2xl border border-amber-200 bg-amber-50/80">
      <div className="flex min-w-0 items-center gap-1.5 pr-2">
        <button
          aria-expanded={revealed}
          className="press-tactile focus-ring flex min-h-[56px] min-w-0 flex-1 items-center gap-3 rounded-2xl pl-4 pr-1 text-left"
          onClick={() => setRevealed(!revealed)}
          type="button"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400 text-amber-950">
            <KeyRound aria-hidden className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[11px] font-extrabold uppercase tracking-[0.16em] text-amber-800">
              Lockbox & access
            </span>
            <span className="block truncate text-sm font-bold text-amber-950">
              {access.method ?? "Access instructions"}
              <span className="font-semibold text-amber-800"> · {revealed ? "tap to hide" : "tap to show"}</span>
            </span>
          </span>
          {revealed ? (
            <EyeOff aria-hidden className="h-5 w-5 shrink-0 text-amber-700" />
          ) : (
            <Eye aria-hidden className="h-5 w-5 shrink-0 text-amber-700" />
          )}
        </button>
        <EntryCopyButton
          access={access}
          className="press-tactile focus-ring inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-3 text-xs font-extrabold text-amber-950 transition hover:bg-amber-300"
          copiedClassName="press-tactile focus-ring inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 text-xs font-extrabold text-white transition"
          propertyName={propertyName}
        />
      </div>
      {revealed ? (
        <div className="animate-fade-in border-t border-amber-200 px-4 py-3 text-sm text-amber-950">
          {access.code ? (
            <p className="break-all font-mono text-2xl font-extrabold tabular-nums tracking-[0.18em]">
              <span className="sr-only">Entry code: </span>
              {access.code}
            </p>
          ) : null}
          {entryMethod ? (
            <p className="break-words font-display text-lg font-extrabold tracking-wide">{entryMethod}</p>
          ) : null}
          {access.instructions ? (
            <p className="mt-1 whitespace-pre-line break-words font-medium">{access.instructions}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* ───────────────────────── Focus Deck hero ───────────────────────── */

function FocusHeroCard({
  ctrl,
  job,
  now,
  eyebrow,
  stepper,
}: {
  ctrl: WorkerController;
  job: WorkerScheduleJob;
  now: number;
  eyebrow?: string;
  stepper?: ReactNode;
}) {
  const rawDetail = ctrl.focusedJob?._id === job._id ? ctrl.selectedJobDetail : null;
  // `undefined` = still loading; a detail for a different job means the query is catching up.
  const detail = rawDetail && rawDetail._id !== job._id ? undefined : rawDetail;
  const address = detail?.property?.address?.trim() || job.propertyAddress;
  const hasAddress = normalizeNavigationAddress(address) !== null;
  const rooms = formatRoomCounts({ bedrooms: job.propertyBedrooms, bathrooms: job.propertyBathrooms });
  const isMine = ctrl.focusedJob?._id === job._id && ctrl.focusedJobIsMine;
  const canEditStatus = isMine && job.status !== "COMPLETED" && job.status !== "CANCELLED";
  const live = job.status === "IN_PROGRESS";
  const notes = [detail?.notes?.trim(), detail?.property?.serviceNotes?.trim()].filter(
    (value): value is string => Boolean(value)
  );
  const heading =
    eyebrow ??
    (live ? "Right now" : job.scheduledStart <= now ? "Up now" : `Up next · ${formatWorkerDayLabel(job.scheduledStart)}`);

  return (
    <article
      className={`animate-scale-in relative min-w-0 overflow-hidden rounded-[28px] bg-white p-3.5 shadow-lift ring-1 sm:p-5 ${
        job.status === "BLOCKED" ? "ring-rose-300" : live ? "ring-cyan-300" : "ring-brand-200"
      }`}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-[radial-gradient(circle,#fbcfe8_0%,rgba(251,207,232,0)_70%)]"
      />
      <div className="relative flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.2em] text-white">
          <Sparkles aria-hidden className="h-3 w-3 text-brand-300" />
          {heading}
        </span>
        <StatusPill status={job.status} />
        <span className="pill-badge accent">{formatWorkerJobType(job)}</span>
        <B2BCountdownBadge job={job} now={now} />
        {stepper ? <span className="ml-auto shrink-0">{stepper}</span> : null}
      </div>

      <div className="relative mt-3">
        <h2 className="break-words font-display text-[1.5rem] font-extrabold leading-tight text-slate-900 min-[400px]:text-[1.65rem] sm:text-3xl">
          {job.propertyName}
        </h2>
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm font-semibold text-slate-600">
          <Clock3 aria-hidden className="h-4 w-4 shrink-0 text-brand-500" />
          <span>
            {formatWorkerDayLabel(job.scheduledStart)} · {formatWorkerTimeRange(job)}
          </span>
          {rooms ? <span className="text-slate-400">· {rooms}</span> : null}
        </p>
        <p className="mt-0.5 flex items-start gap-1.5 text-sm text-slate-500">
          <MapPin aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
          <span className="min-w-0 break-words">{address}</span>
        </p>
        {(job.assigneeNames?.length ?? 0) > 1 ? (
          <p className="mt-1 text-xs font-bold text-brand-700">Crew: {formatCrewLabel(job)}</p>
        ) : null}
      </div>

      <div className="relative mt-4 grid grid-cols-2 gap-2">
        {hasAddress ? (
          <NavigateLink
            address={address}
            className="press-tactile focus-ring flex min-h-[52px] items-center justify-center gap-2 rounded-2xl bg-slate-900 px-3 text-sm font-extrabold text-white"
            iconClassName="h-4 w-4 shrink-0"
            propertyName={job.propertyName}
          />
        ) : (
          <span className="flex min-h-[52px] items-center justify-center rounded-2xl bg-slate-100 px-3 text-sm font-bold text-slate-400">
            No address
          </span>
        )}
        <Link
          className="press-tactile focus-ring flex min-h-[52px] items-center justify-center gap-2 rounded-2xl bg-brand-50 px-3 text-sm font-extrabold text-brand-800 ring-1 ring-brand-200"
          to="/my-schedule"
        >
          <CalendarDays aria-hidden className="h-4 w-4" />
          Full week
        </Link>
      </div>

      <div className="relative mt-3 space-y-2">
        <AccessCard detail={detail} propertyName={job.propertyName} />
        {notes.length > 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.16em] text-slate-500">
              <StickyNote aria-hidden className="h-3.5 w-3.5" />
              Job notes
            </p>
            {notes.map((note, idx) => (
              <p key={idx} className="mt-1 whitespace-pre-line break-words text-sm font-medium text-slate-700">
                {note}
              </p>
            ))}
          </div>
        ) : null}
      </div>

      {canEditStatus ? (
        <div className="relative mt-3 grid grid-cols-2 gap-2">
          <button
            className={`press-tactile focus-ring flex min-h-[48px] items-center justify-center gap-2 rounded-2xl px-3 text-sm font-extrabold transition ${
              job.status === "IN_PROGRESS"
                ? "bg-cyan-500 text-white shadow-sm"
                : "bg-white text-cyan-800 ring-1 ring-cyan-200 hover:bg-cyan-50"
            }`}
            disabled={ctrl.updatingStatus !== null || job.status === "IN_PROGRESS"}
            onClick={() => void ctrl.changeJobStatus(job._id, "IN_PROGRESS")}
            type="button"
          >
            {ctrl.updatingStatus === "IN_PROGRESS" ? (
              <LoaderCircle aria-hidden className="h-4 w-4 shrink-0 motion-safe:animate-spin" />
            ) : job.status === "IN_PROGRESS" ? (
              <Check aria-hidden className="h-4 w-4 shrink-0" strokeWidth={3} />
            ) : (
              <Home aria-hidden className="h-4 w-4 shrink-0" />
            )}
            {job.status === "IN_PROGRESS" ? "On site" : "I'm on site"}
          </button>
          <button
            className={`press-tactile focus-ring flex min-h-[48px] items-center justify-center gap-2 rounded-2xl px-3 text-sm font-extrabold transition ${
              job.status === "BLOCKED"
                ? "bg-rose-600 text-white shadow-sm"
                : "bg-white text-rose-700 ring-1 ring-rose-200 hover:bg-rose-50"
            }`}
            disabled={ctrl.updatingStatus !== null || job.status === "BLOCKED"}
            onClick={() => void ctrl.changeJobStatus(job._id, "BLOCKED")}
            type="button"
          >
            {ctrl.updatingStatus === "BLOCKED" ? (
              <LoaderCircle aria-hidden className="h-4 w-4 motion-safe:animate-spin" />
            ) : (
              <OctagonAlert aria-hidden className="h-4 w-4 shrink-0" />
            )}
            {job.status === "BLOCKED" ? "Blocked" : "I'm blocked"}
          </button>
        </div>
      ) : null}

      <div className="relative mt-4">
        <LaunchChecklistButton ctrl={ctrl} job={job} />
      </div>
    </article>
  );
}

/* ───────────────────────── On-deck card ───────────────────────── */

function OnDeckCard({
  ctrl,
  job,
  now,
  onFocus,
  active,
  order,
  total,
}: {
  ctrl: WorkerController;
  job: WorkerScheduleJob;
  now: number;
  onFocus: () => void;
  active?: boolean;
  /** 1-based position in the day's sequence; shown instead of the day label. */
  order?: number;
  total?: number;
}) {
  const entry = ctrl.entryByJobId.get(job._id);
  const showQuickActions = job.status !== "COMPLETED" && job.status !== "CANCELLED";
  return (
    <div
      className={`min-w-0 rounded-2xl bg-white p-2.5 pl-3 ring-1 transition ${
        active ? "ring-2 ring-brand-400 shadow-glow-brand" : "ring-slate-200 shadow-soft"
      } ${job.status === "COMPLETED" ? "opacity-70" : ""}`}
    >
      <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
        <button
          aria-current={active ? "true" : undefined}
          className="press-tactile focus-ring flex min-h-[48px] min-w-0 flex-1 items-center gap-3 rounded-xl text-left"
          onClick={onFocus}
          type="button"
        >
          <span className="flex w-14 shrink-0 flex-col items-center rounded-xl bg-brand-50 py-1.5 text-brand-800">
            {order ? (
              <span className="mb-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-600 px-1 text-[11px] font-extrabold tabular-nums text-white">
                <span className="sr-only">Stop </span>
                {order}
                {total ? <span className="sr-only"> of {total}</span> : null}
              </span>
            ) : (
              <span className="text-[10px] font-extrabold uppercase tracking-wider">
                {formatWorkerDayLabel(job.scheduledStart).slice(0, 3)}
              </span>
            )}
            <span className="text-xs font-extrabold tabular-nums">{formatWorkerTime(job.scheduledStart)}</span>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-display text-[15px] font-extrabold text-slate-900">
              {job.propertyName}
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
              <StatusPill status={job.status} />
              {job.isBackToBack && job.status !== "COMPLETED" ? (
                <span className="text-[11px] font-extrabold text-rose-600">
                  {formatCountdown(guestArrivalFor(job) - now)}
                </span>
              ) : (
                <span className="truncate text-[11px] font-semibold text-slate-500">
                  {formatWorkerJobType(job)}
                </span>
              )}
            </span>
          </span>
        </button>
        <LaunchChecklistButton ctrl={ctrl} job={job} size="compact" />
      </div>
      {showQuickActions ? (
        <JobQuickActions
          accessInstructions={entry?.accessInstructions}
          address={entry?.address ?? job.propertyAddress}
          className="mt-2"
          entryMethod={entry?.entryMethod}
          propertyName={job.propertyName}
          resetKey={job._id}
          tone="edition1"
        />
      ) : null}
    </div>
  );
}

/* ───────────────────────── Shared sections ───────────────────────── */

function ActiveResumeStrip({ ctrl }: { ctrl: WorkerController }) {
  const active = (ctrl.activeInspections ?? []).filter((item) => item.status !== "COMPLETED");
  if (active.length === 0) return null;
  return (
    <section aria-label="Checklists in progress" className="space-y-2">
      <div className="flex items-center justify-between px-1">
        <h3 className="min-w-0 text-[11px] font-extrabold uppercase tracking-[0.18em] text-cyan-700">
          Pick up where you left off
        </h3>
        <Link className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-xs font-bold text-brand-700 hover:underline" to="/checklists/active">
          All active <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>
      <div className="scrollbar-none -mx-1 flex snap-x gap-2 overflow-x-auto overscroll-x-contain px-1 pb-1">
        {active.map((item) => (
          <Link
            key={item._id}
            className="press-tactile focus-ring flex min-h-[64px] w-[min(17rem,82%)] shrink-0 snap-start items-center gap-3 rounded-2xl bg-[linear-gradient(135deg,#ecfeff_0%,#ffffff_70%)] p-3 ring-1 ring-cyan-200"
            to={`/checklists/${item._id}`}
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cyan-500 text-white">
              <ClipboardCheck aria-hidden className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-extrabold text-slate-900">{item.propertyName}</span>
              <span className="block text-[11px] font-bold uppercase tracking-wide text-cyan-700">
                Resume {String(item.type).toLowerCase()}
              </span>
            </span>
            <ArrowRight aria-hidden className="h-4 w-4 shrink-0 text-cyan-700" />
          </Link>
        ))}
      </div>
    </section>
  );
}

const PROPERTY_PREVIEW_COUNT = 5;
const PROPERTY_FILTER_THRESHOLD = 8;

/**
 * Production inspectors can carry 40–139 properties. Show a short preview, with
 * "Show all" plus a quick filter for long lists, so the dashboard stays thumb-sized.
 */
function InspectorProperties({ ctrl }: { ctrl: WorkerController }) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const list = ctrl.assignedProperties;
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!list || !normalizedQuery) return list ?? [];
    return list.filter((item) =>
      `${item.property?.name ?? ""} ${item.property?.address ?? ""}`.toLowerCase().includes(normalizedQuery)
    );
  }, [list, normalizedQuery]);

  if (!ctrl.isInspector) return null;

  const total = list?.length ?? 0;
  const showFilter = total > PROPERTY_FILTER_THRESHOLD;
  const filtering = normalizedQuery.length > 0;
  const visible = expanded || filtering ? filtered : filtered.slice(0, PROPERTY_PREVIEW_COUNT);
  const canToggle = !filtering && total > PROPERTY_PREVIEW_COUNT;

  return (
    <section aria-labelledby="e1-inspector-properties" className="min-w-0 rounded-3xl bg-white p-3.5 shadow-soft ring-1 ring-slate-200 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="min-w-0 text-[11px] font-extrabold uppercase tracking-[0.18em] text-slate-500" id="e1-inspector-properties">
          Your inspection properties
        </h3>
        {total > 0 ? <span className="pill-badge neutral shrink-0 tabular-nums">{total}</span> : null}
      </div>
      {list === undefined ? (
        <div className="mt-3 space-y-2">
          <div className="skeleton h-12 rounded-xl" />
          <div className="skeleton h-12 rounded-xl" />
        </div>
      ) : list.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">No properties assigned to you yet.</p>
      ) : (
        <>
          {showFilter ? (
            <div className="relative mt-3">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                aria-label="Filter your properties"
                className="input pl-9"
                onChange={(event) => setQuery(event.target.value)}
                placeholder={`Filter ${total} properties`}
                type="search"
                value={query}
              />
            </div>
          ) : null}
          {visible.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500" role="status">No properties match "{query.trim()}".</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100">
              {visible.map((item) => {
                return (
                  <li key={item._id} className="flex min-h-[52px] min-w-0 items-center gap-3 py-2">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-50 text-accent-600">
                      <Home aria-hidden className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-slate-900">
                        {item.property?.name ?? "Property"}
                      </span>
                      {item.property?.address ? (
                        <span className="block truncate text-xs text-slate-500">{item.property.address}</span>
                      ) : null}
                    </span>
                    <NavigateLink
                      address={item.property?.address}
                      className="press-tactile focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700"
                      iconClassName="h-4 w-4"
                      iconOnly
                      propertyName={item.property?.name ?? "property"}
                    />
                  </li>
                );
              })}
            </ul>
          )}
          {filtering && visible.length > 0 ? (
            <p className="mt-1 text-xs font-semibold text-slate-500" role="status">
              {visible.length} of {total} properties
            </p>
          ) : null}
          {canToggle ? (
            <button
              aria-expanded={expanded}
              className="press-tactile focus-ring mt-2 flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-2xl bg-slate-50 px-4 text-sm font-extrabold text-brand-800 ring-1 ring-slate-200 hover:bg-brand-50"
              onClick={() => setExpanded((value) => !value)}
              type="button"
            >
              {expanded ? "Show fewer" : `Show all ${total} properties`}
              <ChevronRight aria-hidden className={`h-4 w-4 shrink-0 transition-transform ${expanded ? "-rotate-90" : "rotate-90"}`} />
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}

function WorkerSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="skeleton h-20 rounded-3xl" />
      <div className="skeleton h-[420px] rounded-[28px]" />
      <div className="skeleton h-16 rounded-2xl" />
      <div className="skeleton h-16 rounded-2xl" />
    </div>
  );
}

function scrollToTop() {
  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: prefersReducedMotion ? "auto" : "smooth" });
}

/* ───────────────────────── Dashboard ───────────────────────── */

export function Edition1WorkerDashboard() {
  const ctrl = useWorkerDashboardController();
  const now = useNow();
  const [greeting] = useState(getTimeGreeting);
  const firstName = firstNameOf(ctrl.user?.name);

  const hero = ctrl.focusedJob ?? null;
  const onDeck = useMemo(
    () => ctrl.actionableJobs.filter((job) => job._id !== hero?._id).slice(0, 5),
    [ctrl.actionableJobs, hero?._id]
  );

  const remainingToday = ctrl.todayJobs.length - ctrl.todayDone;
  const allDoneToday = ctrl.todayJobs.length > 0 && remainingToday === 0;
  const unsyncedItems = useMemo(
    () => ctrl.outboxItems.filter((item) => item.status !== "SYNCED"),
    [ctrl.outboxItems]
  );

  return (
    <div className="mx-auto min-w-0 max-w-2xl space-y-4 pb-4 sm:space-y-5">
      {/* Greeting header */}
      <header className="flex items-center gap-3">
        <DazzleButterfly
          celebrateKey={ctrl.celebration?.seq}
          interactive
          mood={allDoneToday ? "celebrate" : "idle"}
          size="md"
          whisper={ctrl.celebration?.message}
        />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-brand-700">
            {new Date().toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}
          </p>
          <h1 className="break-words font-display text-xl font-extrabold leading-tight text-slate-900 sm:text-2xl">
            {greeting}
            {firstName ? `, ${firstName}` : ""}!
          </h1>
        </div>
        <div
          aria-label={`${ctrl.todayDone} of ${ctrl.todayJobs.length} jobs done today`}
          className="flex shrink-0 flex-col items-end"
        >
          <span
            className={`rounded-full px-3 py-1 text-sm font-extrabold tabular-nums ${
              allDoneToday ? "bg-emerald-500 text-white" : "bg-white text-slate-900 ring-1 ring-brand-200"
            }`}
          >
            {ctrl.todayDone}/{ctrl.todayJobs.length}
          </span>
          <span className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">today</span>
        </div>
      </header>

      {ctrl.todayJobs.length > 0 ? (
        <div className="h-2 overflow-hidden rounded-full bg-brand-100">
          <div
            className="h-full rounded-full bg-[linear-gradient(90deg,#ec4899,#06b6d4)] transition-[width] duration-700 ease-spring"
            style={{ width: `${ctrl.progressPercent}%` }}
          />
        </div>
      ) : null}

      {/* Quick links */}
      <nav aria-label="Quick links" className="grid grid-cols-3 gap-2">
        <Link
          className="press-tactile focus-ring flex min-h-[52px] flex-col items-center justify-center rounded-2xl bg-white text-xs font-extrabold text-slate-700 shadow-soft ring-1 ring-slate-200"
          to="/my-schedule"
        >
          <CalendarDays aria-hidden className="mb-0.5 h-4 w-4 text-brand-600" />
          My week
        </Link>
        <Link
          className="press-tactile focus-ring flex min-h-[52px] flex-col items-center justify-center rounded-2xl bg-white text-xs font-extrabold text-slate-700 shadow-soft ring-1 ring-slate-200"
          to="/checklists/active"
        >
          <ClipboardCheck aria-hidden className="mb-0.5 h-4 w-4 text-cyan-600" />
          Active
          {ctrl.summary.readyToResume > 0 ? (
            <span className="sr-only"> ({ctrl.summary.readyToResume})</span>
          ) : null}
        </Link>
        <Link
          className="press-tactile focus-ring flex min-h-[52px] flex-col items-center justify-center rounded-2xl bg-white text-xs font-extrabold text-slate-700 shadow-soft ring-1 ring-slate-200"
          to="/history"
        >
          <Sparkles aria-hidden className="mb-0.5 h-4 w-4 text-amber-500" />
          History
        </Link>
      </nav>

      {!ctrl.isOnline || unsyncedItems.length > 0 ? (
        <OfflineQueuePanel
          description={
            ctrl.isOnline
              ? "Changes saved on this phone are syncing or need your attention."
              : "You're offline. Starts and status changes save on this phone and send when signal returns."
          }
          items={unsyncedItems}
          maxItems={4}
          title="Saved on this phone"
        />
      ) : null}

      {ctrl.effectiveJobs === undefined ? (
        <WorkerSkeleton />
      ) : hero ? (
        <FocusHeroCard ctrl={ctrl} job={hero} now={now} />
      ) : (
        <ButterflyEmptyState
          animated
          description="Nothing on deck right now. New jobs land here the moment the office assigns them."
          eyebrow="All clear"
          heading="Your deck is empty"
        />
      )}

      <ActiveResumeStrip ctrl={ctrl} />

      {onDeck.length > 0 ? (
        <section aria-label="On deck later" className="space-y-2">
          <h3 className="px-1 text-[11px] font-extrabold uppercase tracking-[0.18em] text-slate-500">
            On deck later
          </h3>
          <div className="space-y-2">
            {onDeck.map((job) => (
              <OnDeckCard
                key={job._id}
                ctrl={ctrl}
                job={job}
                now={now}
                onFocus={() => {
                  ctrl.setSelectedJobId(job._id);
                  scrollToTop();
                }}
              />
            ))}
          </div>
        </section>
      ) : null}

      <InspectorProperties ctrl={ctrl} />
    </div>
  );
}

/* ───────────────────────── Schedule ───────────────────────── */

export function Edition1WorkerSchedule() {
  const ctrl = useWorkerDashboardController();
  const now = useNow();
  const dayJobs = ctrl.jobsByDay[ctrl.selectedDayIndex] ?? [];
  const focusIndex = ctrl.focusedJob ? dayJobs.findIndex((job) => job._id === ctrl.focusedJob!._id) : -1;
  const focusInDay = focusIndex >= 0 ? dayJobs[focusIndex]! : null;
  const todayStartMs = startOfDayLocal().getTime();

  const carriedOver = useMemo(
    () =>
      (ctrl.upcomingJobs ?? []).filter(
        (job) => job.scheduledStart < todayStartMs && job.status !== "COMPLETED"
      ),
    [ctrl.upcomingJobs, todayStartMs]
  );
  const unsyncedScheduleItems = useMemo(
    () => ctrl.scheduleQueueItems.filter((item) => item.status !== "SYNCED"),
    [ctrl.scheduleQueueItems]
  );

  function selectDay(index: number) {
    ctrl.setSelectedDayIndex(index);
    const first = ctrl.jobsByDay[index]?.find((job) => job.status !== "COMPLETED") ?? ctrl.jobsByDay[index]?.[0];
    if (first) ctrl.setSelectedJobId(first._id);
  }

  function step(delta: number) {
    if (dayJobs.length === 0) return;
    const base = focusIndex >= 0 ? focusIndex : 0;
    const next = dayJobs[(base + delta + dayJobs.length) % dayJobs.length];
    if (next) ctrl.setSelectedJobId(next._id);
  }

  const stepper =
    dayJobs.length > 1 && focusInDay ? (
      <span className="inline-flex items-center gap-1">
        <button
          aria-label="Previous job"
          className="press-tactile focus-ring flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700"
          onClick={() => step(-1)}
          type="button"
        >
          <ChevronLeft aria-hidden className="h-5 w-5" />
        </button>
        <span className="min-w-[3rem] text-center text-xs font-extrabold tabular-nums text-slate-600">
          {focusIndex + 1} / {dayJobs.length}
        </span>
        <button
          aria-label="Next job"
          className="press-tactile focus-ring flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700"
          onClick={() => step(1)}
          type="button"
        >
          <ChevronRight aria-hidden className="h-5 w-5" />
        </button>
      </span>
    ) : null;

  return (
    <div className="mx-auto min-w-0 max-w-2xl space-y-4 pb-4">
      <header className="flex items-center gap-3">
        <DazzleButterfly celebrateKey={ctrl.celebration?.seq} interactive mood="guiding" size="sm" />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-brand-700">My schedule</p>
          <h1 className="font-display text-xl font-extrabold leading-tight text-slate-900 sm:text-2xl">Your week, one card at a time</h1>
        </div>
      </header>

      {/* 7-day thumb pill bar */}
      <div
        aria-label="Choose a day"
        className="scrollbar-none -mx-1 flex snap-x gap-1.5 overflow-x-auto overscroll-x-contain px-1 pb-1"
        role="group"
      >
        {ctrl.weekDays.map((day, index) => {
          const count = ctrl.jobsByDay[index]?.length ?? 0;
          const selected = index === ctrl.selectedDayIndex;
          const done = (ctrl.jobsByDay[index] ?? []).filter((job) => job.status === "COMPLETED").length;
          return (
            <button
              key={day.toISOString()}
              aria-pressed={selected}
              className={`press-tactile focus-ring flex min-h-[68px] min-w-[52px] flex-1 snap-start flex-col items-center justify-center rounded-2xl px-1.5 transition sm:px-2 ${
                selected
                  ? "bg-[linear-gradient(160deg,#ec4899_0%,#be185d_100%)] text-white shadow-glow-brand"
                  : "bg-white text-slate-700 shadow-soft ring-1 ring-slate-200"
              }`}
              onClick={() => selectDay(index)}
              type="button"
            >
              <span className={`text-[10px] font-extrabold uppercase tracking-wider ${selected ? "text-brand-100" : "text-slate-500"}`}>
                {index === 0 ? "Today" : day.toLocaleDateString(undefined, { weekday: "short" })}
              </span>
              <span className="font-display text-lg font-extrabold tabular-nums">{day.getDate()}</span>
              <span className="mt-0.5 flex h-2 items-center gap-0.5">
                {count === 0 ? (
                  <span className={`h-1 w-3 rounded-full ${selected ? "bg-white/40" : "bg-slate-200"}`} />
                ) : (
                  Array.from({ length: Math.min(count, 4) }, (_, dot) => (
                    <span
                      key={dot}
                      className={`h-1.5 w-1.5 rounded-full ${
                        dot < done ? "bg-emerald-400" : selected ? "bg-white" : "bg-brand-400"
                      }`}
                    />
                  ))
                )}
              </span>
            </button>
          );
        })}
      </div>

      {!ctrl.isOnline || unsyncedScheduleItems.length > 0 ? (
        <OfflineQueuePanel
          description="Job starts and status changes save on this phone first and send automatically when signal returns."
          items={unsyncedScheduleItems}
          maxItems={4}
          title="Schedule sync"
        />
      ) : null}

      {ctrl.effectiveJobs === undefined ? (
        <WorkerSkeleton />
      ) : focusInDay ? (
        <FocusHeroCard
          ctrl={ctrl}
          eyebrow={formatWorkerDayLabel(focusInDay.scheduledStart)}
          job={focusInDay}
          now={now}
          stepper={stepper}
        />
      ) : (
        <ButterflyEmptyState
          description="No jobs on this day. Pick another day above or rest those wings."
          eyebrow={ctrl.selectedDayIndex === 0 ? "Today" : formatWorkerDayLabel(ctrl.weekDays[ctrl.selectedDayIndex]!.getTime())}
          heading="Free day"
        />
      )}

      {dayJobs.length > 1 ? (
        <section aria-label="Stops this day, in order" className="space-y-2">
          <h3 className="px-1 text-[11px] font-extrabold uppercase tracking-[0.18em] text-slate-500">
            Day order · {dayJobs.length} stops
          </h3>
          <ol className="space-y-2">
            {dayJobs.map((job, index) => (
              <li key={job._id}>
                <OnDeckCard
                  active={job._id === focusInDay?._id}
                  ctrl={ctrl}
                  job={job}
                  now={now}
                  onFocus={() => {
                    ctrl.setSelectedJobId(job._id);
                    scrollToTop();
                  }}
                  order={index + 1}
                  total={dayJobs.length}
                />
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {carriedOver.length > 0 ? (
        <section aria-label="Carried over" className="space-y-2">
          <h3 className="px-1 text-[11px] font-extrabold uppercase tracking-[0.18em] text-rose-600">
            Carried over from earlier
          </h3>
          {carriedOver.map((job) => (
            <OnDeckCard
              key={job._id}
              active={job._id === ctrl.focusedJob?._id}
              ctrl={ctrl}
              job={job}
              now={now}
              onFocus={() => {
                ctrl.setSelectedJobId(job._id);
                scrollToTop();
              }}
            />
          ))}
        </section>
      ) : null}

      {ctrl.focusedJob && !focusInDay && carriedOver.every((job) => job._id !== ctrl.focusedJob!._id) ? (
        <section aria-label="Next focus" className="space-y-2">
          <h3 className="px-1 text-[11px] font-extrabold uppercase tracking-[0.18em] text-slate-500">
            Your next focus
          </h3>
          <OnDeckCard
            ctrl={ctrl}
            job={ctrl.focusedJob}
            now={now}
            onFocus={() => {
              const idx = ctrl.weekDays.findIndex(
                (day) => new Date(ctrl.focusedJob!.scheduledStart).toDateString() === day.toDateString()
              );
              if (idx >= 0) ctrl.setSelectedDayIndex(idx);
            }}
          />
        </section>
      ) : null}
    </div>
  );
}

/* ───────────────────────── Active checklists ───────────────────────── */

export function Edition1ActiveChecklists() {
  const ctrl = useWorkerDashboardController();
  const list = ctrl.activeInspections;

  return (
    <div className="mx-auto min-w-0 max-w-2xl space-y-4 pb-4">
      <header className="flex items-center gap-3">
        <DazzleButterfly interactive mood="guiding" size="sm" />
        <div className="min-w-0">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-cyan-700">In progress</p>
          <h1 className="font-display text-2xl font-extrabold text-slate-900">Active checklists</h1>
        </div>
      </header>

      {list === undefined ? (
        <div className="space-y-3" aria-busy="true">
          <div className="skeleton h-36 rounded-3xl" />
          <div className="skeleton h-36 rounded-3xl" />
        </div>
      ) : list.length === 0 ? (
        <ButterflyEmptyState
          action={
            <Link className="field-button primary inline-flex min-h-[52px] items-center gap-2 px-5" to="/my-schedule">
              Open my schedule
              <ArrowRight aria-hidden className="h-4 w-4" />
            </Link>
          }
          animated
          description="No checklists are open. Start one from your schedule and it will wait for you right here."
          eyebrow="All caught up"
          heading="Nothing in progress"
        />
      ) : (
        <ul className="space-y-3">
          {list.map((item, index) => {
            const completed = item.status === "COMPLETED";
            return (
              <li
                key={item._id}
                className={`animate-slide-up overflow-hidden rounded-3xl bg-white shadow-soft ring-1 ${
                  completed ? "ring-emerald-200" : "ring-cyan-200"
                } ${index === 1 ? "animate-delay-1" : index === 2 ? "animate-delay-2" : index >= 3 ? "animate-delay-3" : ""}`}
              >
                <div className="flex items-start gap-3 p-3.5 sm:p-4">
                  <span
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white ${
                      completed ? "bg-emerald-500" : "bg-[linear-gradient(135deg,#06b6d4,#0891b2)]"
                    }`}
                  >
                    <ClipboardCheck aria-hidden className="h-6 w-6" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display text-lg font-extrabold text-slate-900">{item.propertyName}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="pill-badge accent">{String(item.type).toLowerCase()}</span>
                      <span className={completed ? "pill-badge success" : "pill-badge"}>
                        {completed ? "Completed" : "In progress"}
                      </span>
                      {item.assigneeName ? (
                        <span className="text-xs font-semibold text-slate-500">· {item.assigneeName}</span>
                      ) : null}
                    </div>
                  </div>
                </div>
                <Link
                  className={`press-tactile focus-ring flex min-h-[56px] items-center justify-center gap-2 px-4 text-center text-base font-extrabold text-white ${
                    completed
                      ? "bg-emerald-600"
                      : "bg-[linear-gradient(135deg,#ec4899_0%,#be185d_100%)]"
                  }`}
                  to={`/checklists/${item._id}`}
                >
                  {completed ? "View checklist" : "Jump back into room"}
                  <ArrowRight aria-hidden className="h-5 w-5" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
