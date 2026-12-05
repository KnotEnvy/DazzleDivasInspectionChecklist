import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  KeyRound,
  MapPin,
  Navigation,
  Play,
  Sparkles,
  Sun,
  Timer,
  WifiOff,
} from "lucide-react";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { ButterflyEmptyState } from "@/components/ButterflyEmptyState";
import { OfflineQueuePanel } from "@/components/OfflineQueuePanel";
import { getDailyMessage, getTimeGreeting } from "@/lib/motivation";
import type { JobStatus, WorkerScheduleJob } from "@/editions/shared/types";
import {
  buildDirectionsHref,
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
  sameLocalDate,
  useWorkerDashboardController,
} from "@/editions/shared/useWorkerDashboardController";

function firstNameOf(name?: string | null) {
  const trimmed = name?.trim();
  if (!trimmed) return null;
  return trimmed.split(/\s+/)[0] || trimmed;
}

function statusPillClasses(status: JobStatus) {
  switch (status) {
    case "IN_PROGRESS":
      return "border-brand-200 bg-brand-50 text-brand-800";
    case "COMPLETED":
      return "border-emerald-200 bg-emerald-50 text-emerald-800";
    case "BLOCKED":
      return "border-rose-200 bg-rose-50 text-rose-800";
    case "CANCELLED":
      return "border-slate-200 bg-slate-100 text-slate-600";
    case "SCHEDULED":
    default:
      return "border-amber-200 bg-amber-50/90 text-amber-900";
  }
}

function useLiveNow(intervalMs = 30_000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

function formatGuestCountdown(arrivalMs: number, now: number) {
  const diffMin = Math.round((arrivalMs - now) / 60000);
  if (diffMin <= 0) return `Guest check-in window (${formatWorkerTime(arrivalMs)})`;
  if (diffMin < 60) return `Guest in ${diffMin}m (${formatWorkerTime(arrivalMs)})`;
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return mins > 0
    ? `Guest in ${hrs}h ${mins}m (${formatWorkerTime(arrivalMs)})`
    : `Guest in ${hrs}h (${formatWorkerTime(arrivalMs)})`;
}

function WorkerLoadingSkeleton() {
  return (
    <div className="space-y-5 animate-fade-in">
      <div className="skeleton h-52 rounded-[30px]" />
      <div className="skeleton h-28 rounded-[26px]" />
      <div className="space-y-3">
        <div className="skeleton h-24 rounded-[24px]" />
        <div className="skeleton h-24 rounded-[24px]" />
      </div>
    </div>
  );
}

function heroButtonCopy(
  job: WorkerScheduleJob,
  isInspector: boolean,
  queued: boolean
): string {
  if (queued) return `Queued: ${job.propertyName}`;
  if (job.linkedInspectionId) {
    return `Continue ${job.propertyName} ${isInspector || job.checklistType === "INSPECTION" ? "Inspection" : "Checklist"}`;
  }
  return `Begin ${job.propertyName} ${isInspector || job.checklistType === "INSPECTION" ? "Inspection" : "Checklist"}`;
}

export function Edition3WorkerDashboard() {
  const ctrl = useWorkerDashboardController();
  const now = useLiveNow();
  const dailySpark = useMemo(() => getDailyMessage(), []);
  const greeting = useMemo(() => getTimeGreeting(), []);
  const firstName = firstNameOf(ctrl.user?.name);

  if (ctrl.effectiveJobs === undefined && !ctrl.isAdmin) {
    return <WorkerLoadingSkeleton />;
  }

  const heroJob = ctrl.focusedJob ?? ctrl.prioritizedJob;
  const heroQueued = heroJob
    ? !heroJob.linkedInspectionId && ctrl.queuedChecklistByJobId.has(heroJob._id)
    : false;
  const heroLaunchable = heroJob ? canLaunchJobChecklist(heroJob) && !heroQueued : false;
  const unsyncedQueueItems = ctrl.scheduleQueueItems.filter((item) => item.status !== "SYNCED");
  const todayCount = ctrl.todayJobs.length;
  const remainingToday = Math.max(0, todayCount - ctrl.todayDone);
  const allDoneToday = todayCount > 0 && remainingToday === 0;

  const butterflyMood = allDoneToday
    ? "celebrate"
    : heroJob
      ? "guiding"
      : "idle";

  const heroNarrative = (() => {
    const namePart = firstName ? `, ${firstName}` : "";
    if (allDoneToday) {
      return `${greeting}${namePart}! Every clean on today's story is sparkling complete — take a proud breath!`;
    }
    if (todayCount > 0 && heroJob) {
      const noun = todayCount === 1 ? "stop" : "stops";
      const verb = heroJob.linkedInspectionId ? "waiting right where you left off" : "ready whenever you are";
      return `${greeting}${namePart}! You have ${todayCount} ${noun} on your story today — ${heroJob.propertyName} is ${verb}.`;
    }
    if (heroJob) {
      return `${greeting}${namePart}! Today is open, and your next story stop is ${heroJob.propertyName} (${formatWorkerDayLabel(heroJob.scheduledStart)}).`;
    }
    return `${greeting}${namePart}! Your story ribbon is clear right now — enjoy the calm or start an open checklist anytime.`;
  })();

  const detail = ctrl.selectedJobDetail;
  const focused = ctrl.focusedJob;
  const entryMethod = detail?.property?.entryMethod;
  const accessInstructions = detail?.property?.accessInstructions;
  const directionsHref = buildDirectionsHref(
    detail?.property?.address ?? focused?.propertyAddress
  );
  const arrivalMs = focused ? guestArrivalFor(focused) : null;
  const canToggleFocusedStatus = Boolean(
    focused &&
      ctrl.focusedJobIsMine &&
      focused.status !== "COMPLETED" &&
      focused.status !== "CANCELLED"
  );

  return (
    <div className="space-y-6 pb-8 animate-fade-in">
      {/* ── Sunlit Butterfly Morning/Shift Briefing ── */}
      <section className="relative overflow-hidden rounded-[32px] border border-brand-200/80 bg-gradient-to-br from-[#fffdf9] via-brand-50/70 to-accent-50/60 p-5 shadow-[0_18px_46px_-22px_rgba(190,24,93,0.28)] sm:p-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-amber-200/25 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-12 left-8 h-40 w-40 rounded-full bg-cyan-200/30 blur-2xl"
        />

        <div className="relative flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/90 bg-white/90 px-3 py-1 text-xs font-extrabold text-amber-900 shadow-xs">
              <Sun aria-hidden className="h-3.5 w-3.5 text-amber-500" />
              Butterfly Shift Story
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {!ctrl.isOnline ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-100/90 px-3 py-1 text-xs font-bold text-amber-950">
                  <WifiOff aria-hidden className="h-3.5 w-3.5" />
                  Offline — saves on phone
                </span>
              ) : null}
              {todayCount > 0 ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-white/90 px-3 py-1 text-xs font-extrabold text-brand-800">
                  <Sparkles aria-hidden className="h-3.5 w-3.5 text-brand-500" />
                  {ctrl.todayDone}/{todayCount} today
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
            <div className="shrink-0">
              <DazzleButterfly
                celebrateKey={ctrl.celebration?.seq}
                interactive
                mood={butterflyMood}
                size="lg"
                whisper={ctrl.celebration?.message ?? "Tap me for sparkle!"}
              />
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              <h1 className="font-display text-2xl font-extrabold leading-snug tracking-tight text-slate-900 sm:text-[1.75rem]">
                {heroNarrative}
              </h1>
              <p className="text-sm font-medium text-slate-600">
                “{dailySpark.text}”
              </p>
            </div>
          </div>

          {/* Story progress bar for today */}
          {todayCount > 0 ? (
            <div className="rounded-2xl border border-white/80 bg-white/75 p-3 shadow-xs">
              <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-slate-700">
                <span>Today’s Story Progress</span>
                <span className="tabular-nums text-brand-700">
                  {ctrl.progressPercent}% ({ctrl.todayDone} of {todayCount} complete)
                </span>
              </div>
              <div className="h-3 overflow-hidden rounded-full bg-brand-100/80">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 via-brand-500 to-emerald-500 transition-all duration-500"
                  style={{ width: `${ctrl.progressPercent}%` }}
                />
              </div>
            </div>
          ) : null}

          {/* Giant One-Tap Hero CTA */}
          {heroJob ? (
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <button
                className="press-tactile focus-ring inline-flex min-h-[60px] flex-1 items-center justify-center gap-2.5 rounded-full bg-gradient-to-r from-brand-600 via-brand-500 to-accent-600 px-6 py-3.5 text-base font-extrabold text-white shadow-[0_14px_30px_-12px_rgba(190,24,93,0.65)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={!heroLaunchable || ctrl.startingJobId === heroJob._id}
                onClick={() => void ctrl.openOrStartChecklist(heroJob)}
                type="button"
              >
                <Play aria-hidden className="h-5 w-5 fill-current" />
                <span className="truncate">
                  {ctrl.startingJobId === heroJob._id
                    ? `Opening ${heroJob.propertyName}…`
                    : heroButtonCopy(heroJob, ctrl.isInspector, heroQueued)}
                </span>
                <ArrowRight aria-hidden className="h-5 w-5 shrink-0" />
              </button>

              <Link
                className="press-tactile focus-ring inline-flex min-h-[54px] items-center justify-center gap-2 rounded-full border border-brand-200 bg-white/95 px-5 text-sm font-extrabold text-brand-800 shadow-xs transition hover:bg-brand-50"
                to="/my-schedule"
              >
                <CalendarDays aria-hidden className="h-4 w-4 text-brand-600" />
                7-Day Journal
              </Link>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2.5">
              <Link
                className="press-tactile focus-ring inline-flex min-h-[60px] flex-1 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-brand-600 to-accent-600 px-6 text-base font-extrabold text-white shadow-[0_14px_30px_-12px_rgba(190,24,93,0.55)]"
                to="/checklists/new"
              >
                <Sparkles aria-hidden className="h-5 w-5" />
                Start a Walkthrough Checklist
                <ArrowRight aria-hidden className="h-5 w-5" />
              </Link>
              <Link
                className="press-tactile focus-ring inline-flex min-h-[54px] items-center justify-center gap-2 rounded-full border border-brand-200 bg-white px-5 text-sm font-extrabold text-brand-800"
                to="/my-schedule"
              >
                <CalendarDays aria-hidden className="h-4 w-4" />
                View Schedule
              </Link>
            </div>
          )}

          {heroJob && !heroLaunchable && heroJob.checklistStartBlockReason ? (
            <p className="rounded-2xl border border-amber-200 bg-amber-50/95 px-4 py-2.5 text-xs font-semibold text-amber-900">
              {heroJob.checklistStartBlockReason}
            </p>
          ) : null}
        </div>
      </section>

      {/* ── Inline Arrival & Entry Companion Strip ── */}
      {focused ? (
        <section
          aria-label="Arrival and entry companion"
          className="rounded-[28px] border border-amber-200/75 bg-gradient-to-r from-[#fffdf7] via-white to-cyan-50/50 p-4 shadow-sm sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-amber-700">
                  Arrival &amp; Entry Companion
                </span>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${statusPillClasses(focused.status)}`}
                >
                  {formatWorkerStatus(focused.status)}
                </span>
                {focused.isBackToBack ? (
                  <span className="b2b-badge">B2B TURNOVER</span>
                ) : null}
              </div>
              <h2 className="font-display text-lg font-extrabold text-slate-900">
                {focused.propertyName}
              </h2>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                <Clock aria-hidden className="h-3.5 w-3.5 text-brand-500" />
                {formatWorkerDayLabel(focused.scheduledStart)} · {formatWorkerTimeRange(focused)}
                {formatRoomCounts({
                  bedrooms: focused.propertyBedrooms,
                  bathrooms: focused.propertyBathrooms,
                })
                  ? ` · ${formatRoomCounts({
                      bedrooms: focused.propertyBedrooms,
                      bathrooms: focused.propertyBathrooms,
                    })}`
                  : ""}
              </p>
            </div>

            {directionsHref ? (
              <a
                className="press-tactile focus-ring inline-flex min-h-[46px] items-center gap-2 rounded-full border border-cyan-200 bg-cyan-50 px-4 text-xs font-extrabold text-cyan-900 transition hover:bg-cyan-100"
                href={directionsHref}
                rel="noopener noreferrer"
                target="_blank"
              >
                <Navigation aria-hidden className="h-4 w-4 text-cyan-700" />
                1-Tap Directions
              </a>
            ) : null}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {/* Lockbox / Entry */}
            <div className="rounded-2xl border border-amber-200/80 bg-amber-50/55 p-3.5">
              <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-800">
                <KeyRound aria-hidden className="h-3.5 w-3.5" />
                Lockbox &amp; Entry
              </p>
              <p className="mt-1 text-sm font-bold text-slate-900">
                {entryMethod || "Check property notes"}
              </p>
              <p className="mt-0.5 text-xs font-medium text-slate-700">
                {accessInstructions ||
                  (detail === undefined ? "Loading access notes…" : "No extra entry code listed")}
              </p>
            </div>

            {/* Guest Check-in / B2B Countdown */}
            <div
              className={`rounded-2xl border p-3.5 ${
                focused.isBackToBack
                  ? "border-rose-200 bg-rose-50/65"
                  : "border-cyan-200/80 bg-cyan-50/55"
              }`}
            >
              <p
                className={`flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider ${
                  focused.isBackToBack ? "text-rose-800" : "text-cyan-800"
                }`}
              >
                <Timer aria-hidden className="h-3.5 w-3.5" />
                {focused.isBackToBack ? "B2B Guest Check-In" : "Guest Window"}
              </p>
              <p className="mt-1 text-sm font-bold text-slate-900">
                {arrivalMs ? formatGuestCountdown(arrivalMs, now) : "Standard arrival"}
              </p>
              <p className="mt-0.5 text-xs font-medium text-slate-600">
                Crew: {formatCrewLabel(focused)} · {formatWorkerJobType(focused)}
              </p>
            </div>

            {/* Quick Status Pills */}
            <div className="rounded-2xl border border-slate-200/90 bg-white/90 p-3.5">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                Quick Shift Status
              </p>
              {canToggleFocusedStatus ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    className={`press-tactile focus-ring inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-extrabold transition ${
                      focused.status === "IN_PROGRESS"
                        ? "border-brand-500 bg-brand-600 text-white shadow-xs"
                        : "border-brand-200 bg-brand-50/80 text-brand-800 hover:bg-brand-100"
                    }`}
                    disabled={ctrl.updatingStatus !== null}
                    onClick={() => void ctrl.changeJobStatus(focused._id, "IN_PROGRESS")}
                    type="button"
                  >
                    <Sparkles aria-hidden className="h-3.5 w-3.5" />
                    In Progress
                  </button>
                  <button
                    className={`press-tactile focus-ring inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-extrabold transition ${
                      focused.status === "BLOCKED"
                        ? "border-rose-600 bg-rose-600 text-white shadow-xs"
                        : "border-rose-200 bg-rose-50/80 text-rose-800 hover:bg-rose-100"
                    }`}
                    disabled={ctrl.updatingStatus !== null}
                    onClick={() => void ctrl.changeJobStatus(focused._id, "BLOCKED")}
                    type="button"
                  >
                    <AlertTriangle aria-hidden className="h-3.5 w-3.5" />
                    Blocked
                  </button>
                </div>
              ) : (
                <p className="mt-1.5 text-xs font-semibold text-slate-600">
                  Status: {formatWorkerStatus(focused.status)}
                </p>
              )}
            </div>
          </div>

          {detail?.notes || detail?.property?.serviceNotes ? (
            <div className="mt-3 rounded-2xl border border-brand-100 bg-white/85 px-4 py-3 text-xs text-slate-700">
              {detail.notes ? (
                <p>
                  <span className="font-extrabold text-brand-800">Dispatch note:</span>{" "}
                  {detail.notes}
                </p>
              ) : null}
              {detail.property?.serviceNotes ? (
                <p className={detail.notes ? "mt-1" : ""}>
                  <span className="font-extrabold text-cyan-800">Home note:</span>{" "}
                  {detail.property.serviceNotes}
                </p>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* ── Chronological Day Story Ribbon ── */}
      <section aria-label="Chronological day story ribbon" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-brand-700">
              Chronological Story Ribbon
            </p>
            <h2 className="font-display text-xl font-extrabold text-slate-900">
              Today &amp; Upcoming Stops
            </h2>
          </div>
          <Link
            className="inline-flex items-center gap-1 text-xs font-extrabold text-brand-700 hover:underline"
            to="/my-schedule"
          >
            Full 7-day journal
            <ArrowRight aria-hidden className="h-3.5 w-3.5" />
          </Link>
        </div>

        {ctrl.upcomingJobs.length === 0 ? (
          <ButterflyEmptyState
            action={
              <Link
                className="field-button primary inline-flex items-center gap-2 px-5"
                to="/checklists/new"
              >
                Open Walk-In Checklist
                <ArrowRight aria-hidden className="h-4 w-4" />
              </Link>
            }
            animated
            description="No scheduled cleans or inspections are waiting on your ribbon right now."
            eyebrow="All caught up"
            heading="Butterfly at rest"
          />
        ) : (
          <ol className="relative space-y-3 pl-5 before:absolute before:bottom-4 before:left-[15px] before:top-4 before:w-0.5 before:bg-gradient-to-b before:from-emerald-300 before:via-brand-300 before:to-cyan-300 before:content-['']">
            {ctrl.upcomingJobs.map((job) => {
              const isSelected = focused?._id === job._id;
              const isCompleted = job.status === "COMPLETED";
              const queued = !job.linkedInspectionId && ctrl.queuedChecklistByJobId.has(job._id);
              const canLaunch = canLaunchJobChecklist(job) && !queued;

              return (
                <li key={job._id} className="relative pl-5">
                  {/* Timeline blossom node */}
                  <span
                    aria-hidden="true"
                    className={`absolute -left-[5px] top-5 flex h-7 w-7 items-center justify-center rounded-full border-2 shadow-xs ${
                      isCompleted
                        ? "border-emerald-500 bg-emerald-500 text-white"
                        : job.status === "IN_PROGRESS"
                          ? "border-brand-500 bg-brand-500 text-white"
                          : job.status === "BLOCKED"
                            ? "border-rose-500 bg-rose-50 text-rose-700"
                            : "border-amber-400 bg-[#fffdf9] text-amber-700"
                    }`}
                  >
                    {isCompleted ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : job.status === "IN_PROGRESS" ? (
                      <Sparkles className="h-3.5 w-3.5" />
                    ) : (
                      <span className="h-2.5 w-2.5 rounded-full bg-current" />
                    )}
                  </span>

                  <div
                    className={`rounded-[24px] border p-4 transition ${
                      isCompleted
                        ? "border-emerald-200/80 bg-gradient-to-r from-emerald-50/75 via-white to-teal-50/50"
                        : isSelected
                          ? "border-brand-300 bg-gradient-to-r from-brand-50/75 via-white to-accent-50/60 shadow-sm ring-1 ring-brand-200/70"
                          : "border-slate-200/90 bg-white hover:border-brand-200"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <button
                        className="focus-ring min-w-0 flex-1 rounded-xl text-left"
                        onClick={() => ctrl.setSelectedJobId(job._id)}
                        type="button"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-extrabold text-brand-700">
                            {formatWorkerDayLabel(job.scheduledStart)} · {formatWorkerTimeRange(job)}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${statusPillClasses(job.status)}`}
                          >
                            {formatWorkerStatus(job.status)}
                          </span>
                          {job.isBackToBack ? <span className="b2b-badge">B2B</span> : null}
                        </div>
                        <h3 className="mt-1 font-display text-base font-extrabold text-slate-900">
                          {job.propertyName}
                        </h3>
                        <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-slate-500">
                          <MapPin aria-hidden className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <span className="truncate">{job.propertyAddress}</span>
                        </p>
                      </button>

                      {!isCompleted ? (
                        <button
                          className="press-tactile focus-ring inline-flex min-h-[48px] shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-brand-600 to-brand-500 px-4 text-xs font-extrabold text-white shadow-xs transition hover:brightness-105 disabled:opacity-55"
                          disabled={!canLaunch || ctrl.startingJobId === job._id}
                          onClick={() => void ctrl.openOrStartChecklist(job)}
                          type="button"
                        >
                          <Play aria-hidden className="h-3.5 w-3.5 fill-current" />
                          {ctrl.startingJobId === job._id
                            ? "Opening…"
                            : getChecklistCtaLabel(job, ctrl.isInspector, queued)}
                        </button>
                      ) : job.linkedInspectionId ? (
                        <Link
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-emerald-200 bg-white px-4 text-xs font-extrabold text-emerald-800 hover:bg-emerald-50"
                          to={`/checklists/${job.linkedInspectionId}`}
                        >
                          <CheckCircle2 aria-hidden className="h-4 w-4 text-emerald-600" />
                          Sparkling ✓
                        </Link>
                      ) : (
                        <span className="inline-flex min-h-[40px] items-center gap-1 rounded-full bg-emerald-100/80 px-3 text-xs font-extrabold text-emerald-800">
                          <CheckCircle2 aria-hidden className="h-3.5 w-3.5" />
                          Completed
                        </span>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* ── Active Checklists & Inspector Assigned Properties ── */}
      {ctrl.activeInspections && ctrl.activeInspections.length > 0 ? (
        <section aria-label="Active checklists" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-extrabold text-slate-900">
              In-Flight Checklists ({ctrl.activeInspections.length})
            </h2>
            <Link
              className="text-xs font-extrabold text-brand-700 hover:underline"
              to="/checklists/active"
            >
              See all
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {ctrl.activeInspections.map((item) => (
              <Link
                key={item._id}
                className="press-tactile focus-ring flex min-h-[68px] items-center justify-between gap-3 rounded-[22px] border border-brand-200/80 bg-gradient-to-r from-white to-brand-50/55 p-4 shadow-xs transition hover:border-brand-300"
                to={`/checklists/${item._id}`}
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-brand-700">
                    {item.type} · Open now
                  </p>
                  <p className="truncate font-display text-base font-extrabold text-slate-900">
                    {item.propertyName}
                  </p>
                </div>
                <span className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-brand-600 px-4 text-xs font-extrabold text-white">
                  Resume
                  <ArrowRight aria-hidden className="h-3.5 w-3.5" />
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {ctrl.isInspector && ctrl.assignedProperties && ctrl.assignedProperties.length > 0 ? (
        <section aria-label="Inspector assigned properties" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-extrabold text-slate-900">
              Assigned Inspector Properties
            </h2>
            <Link
              className="text-xs font-extrabold text-cyan-800 hover:underline"
              to="/checklists/new"
            >
              New inspection
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {ctrl.assignedProperties.map((assignment) => (
              <Link
                key={assignment._id}
                className="press-tactile focus-ring flex items-center justify-between gap-3 rounded-[22px] border border-cyan-200/80 bg-gradient-to-r from-white to-cyan-50/60 p-4 shadow-xs transition hover:border-cyan-300"
                to="/checklists/new"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-cyan-100 text-cyan-800">
                    <Building2 aria-hidden className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-bold text-slate-900">
                      {assignment.property?.name ?? "Assigned Property"}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {assignment.property?.address ?? "Tap to start inspection"}
                    </p>
                  </div>
                </div>
                <ArrowRight aria-hidden className="h-4 w-4 shrink-0 text-cyan-700" />
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* ── Offline Queue Panel when offline or items queued ── */}
      {!ctrl.isOnline || unsyncedQueueItems.length > 0 ? (
        <OfflineQueuePanel
          description="Your shift updates and checklist starts are tucked safely on this device and sync automatically when signal returns."
          items={unsyncedQueueItems}
          maxItems={5}
          title="Phone Sync Queue"
        />
      ) : null}
    </div>
  );
}

export function Edition3WorkerSchedule() {
  const ctrl = useWorkerDashboardController();
  const now = useLiveNow();
  const [expandedJobId, setExpandedJobId] = useState<string | null>(null);

  if (ctrl.effectiveJobs === undefined && !ctrl.isAdmin) {
    return <WorkerLoadingSkeleton />;
  }

  const activeDay = ctrl.weekDays[ctrl.selectedDayIndex] ?? ctrl.weekDays[0]!;
  const dayJobs = ctrl.jobsByDay[ctrl.selectedDayIndex] ?? [];
  const unsyncedQueueItems = ctrl.scheduleQueueItems.filter((item) => item.status !== "SYNCED");

  return (
    <div className="space-y-6 pb-8 animate-fade-in">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-[28px] border border-brand-200/80 bg-gradient-to-br from-[#fffdf9] via-brand-50/60 to-accent-50/60 p-5 shadow-xs">
        <div className="flex items-center gap-3.5">
          <DazzleButterfly
            celebrateKey={ctrl.celebration?.seq}
            interactive
            mood="guiding"
            size="md"
            whisper={ctrl.celebration?.message}
          />
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-brand-700">
              7-Day Story Journal
            </p>
            <h1 className="font-display text-2xl font-extrabold text-slate-900">
              My Schedule
            </h1>
            <p className="text-xs font-medium text-slate-600">
              Tap any day chapter, expand a stop for lockbox details, and launch in one tap.
            </p>
          </div>
        </div>
        <Link
          className="press-tactile focus-ring inline-flex min-h-[46px] items-center gap-2 rounded-full border border-brand-200 bg-white px-4 text-xs font-extrabold text-brand-800"
          to="/"
        >
          Back to Today Story
        </Link>
      </header>

      {/* Flowing 7-day journal strip */}
      <nav
        aria-label="7-day schedule journal"
        className="flex gap-2 overflow-x-auto pb-1 scrollbar-none"
      >
        {ctrl.weekDays.map((day, index) => {
          const jobs = ctrl.jobsByDay[index] ?? [];
          const selected = index === ctrl.selectedDayIndex;
          const isToday = index === 0;
          const doneCount = jobs.filter((j) => j.status === "COMPLETED").length;

          return (
            <button
              key={day.toISOString()}
              className={`press-tactile focus-ring flex min-h-[76px] min-w-[84px] flex-1 flex-col items-center justify-center gap-1 rounded-[22px] border px-3 py-2.5 text-center transition ${
                selected
                  ? "border-brand-500 bg-gradient-to-b from-brand-600 to-brand-700 text-white shadow-[0_10px_24px_-10px_rgba(190,24,93,0.65)]"
                  : "border-slate-200/90 bg-white text-slate-700 hover:border-brand-200 hover:bg-brand-50/40"
              }`}
              onClick={() => {
                ctrl.setSelectedDayIndex(index);
                const firstOfDay = jobs[0];
                if (firstOfDay) {
                  ctrl.setSelectedJobId(firstOfDay._id);
                  setExpandedJobId(firstOfDay._id);
                } else {
                  setExpandedJobId(null);
                }
              }}
              type="button"
            >
              <span
                className={`text-[10px] font-extrabold uppercase tracking-wider ${
                  selected ? "text-brand-100" : "text-slate-400"
                }`}
              >
                {isToday ? "Today" : day.toLocaleDateString(undefined, { weekday: "short" })}
              </span>
              <span className="font-display text-lg font-extrabold leading-none">
                {day.getDate()}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                  selected
                    ? "bg-white/20 text-white"
                    : jobs.length > 0
                      ? "bg-brand-50 text-brand-700"
                      : "bg-slate-100 text-slate-400"
                }`}
              >
                {jobs.length === 0
                  ? "Rest"
                  : doneCount === jobs.length
                    ? `${jobs.length} ✓`
                    : `${jobs.length} job${jobs.length === 1 ? "" : "s"}`}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Selected Day Chronological Timeline */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-extrabold text-slate-900">
            {sameLocalDate(activeDay.getTime(), new Date())
              ? "Today’s Timeline"
              : activeDay.toLocaleDateString(undefined, {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                })}
          </h2>
          <span className="text-xs font-bold text-slate-500">
            {dayJobs.length} stop{dayJobs.length === 1 ? "" : "s"}
          </span>
        </div>

        {dayJobs.length === 0 ? (
          <ButterflyEmptyState
            animated
            description="No cleans or inspections are scheduled for this day yet."
            eyebrow="Open Day"
            heading="Butterfly resting on this page"
          />
        ) : (
          <div className="space-y-3">
            {dayJobs.map((job) => {
              const isExpanded =
                expandedJobId === job._id ||
                (expandedJobId === null && ctrl.focusedJob?._id === job._id);
              const detail =
                ctrl.selectedJobDetail?._id === job._id ? ctrl.selectedJobDetail : null;
              const queued = !job.linkedInspectionId && ctrl.queuedChecklistByJobId.has(job._id);
              const canLaunch = canLaunchJobChecklist(job) && !queued;
              const directionsHref = buildDirectionsHref(
                detail?.property?.address ?? job.propertyAddress
              );
              const arrivalMs = guestArrivalFor(job);

              return (
                <article
                  key={job._id}
                  className={`overflow-hidden rounded-[26px] border transition ${
                    job.status === "COMPLETED"
                      ? "border-emerald-200 bg-gradient-to-br from-emerald-50/60 via-white to-teal-50/40"
                      : isExpanded
                        ? "border-brand-300 bg-white shadow-[0_14px_34px_-18px_rgba(190,24,93,0.28)]"
                        : "border-slate-200/90 bg-white"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
                    <button
                      aria-expanded={isExpanded}
                      className="focus-ring flex min-w-0 flex-1 items-center justify-between gap-3 rounded-xl text-left"
                      onClick={() => {
                        ctrl.setSelectedJobId(job._id);
                        setExpandedJobId(isExpanded ? "" : job._id);
                      }}
                      type="button"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-extrabold text-brand-700">
                            {formatWorkerTimeRange(job)}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${statusPillClasses(job.status)}`}
                          >
                            {formatWorkerStatus(job.status)}
                          </span>
                          {job.isBackToBack ? <span className="b2b-badge">B2B</span> : null}
                        </div>
                        <h3 className="font-display text-lg font-extrabold text-slate-900">
                          {job.propertyName}
                        </h3>
                        <p className="truncate text-xs font-medium text-slate-500">
                          {job.propertyAddress} · {formatWorkerJobType(job)} · {formatCrewLabel(job)}
                        </p>
                      </div>
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">
                        {isExpanded ? (
                          <ChevronUp className="h-5 w-5" />
                        ) : (
                          <ChevronDown className="h-5 w-5" />
                        )}
                      </span>
                    </button>

                    {job.status !== "COMPLETED" && job.status !== "CANCELLED" ? (
                      <button
                        className="press-tactile focus-ring inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-brand-600 to-brand-500 px-4 text-xs font-extrabold text-white shadow-xs transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-55"
                        disabled={!canLaunch || ctrl.startingJobId === job._id}
                        onClick={() => void ctrl.openOrStartChecklist(job)}
                        type="button"
                      >
                        <Play aria-hidden className="h-3.5 w-3.5 fill-current" />
                        {ctrl.startingJobId === job._id
                          ? "Opening…"
                          : getChecklistCtaLabel(job, ctrl.isInspector, queued)}
                      </button>
                    ) : job.status === "COMPLETED" && job.linkedInspectionId ? (
                      <Link
                        className="press-tactile focus-ring inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-emerald-200 bg-white px-4 text-xs font-extrabold text-emerald-800 hover:bg-emerald-50"
                        to={`/checklists/${job.linkedInspectionId}`}
                      >
                        <CheckCircle2 aria-hidden className="h-4 w-4 text-emerald-600" />
                        View
                      </Link>
                    ) : null}
                  </div>

                  {isExpanded ? (
                    <div className="animate-fade-in space-y-4 border-t border-brand-100/80 bg-gradient-to-b from-[#fffdf9] to-brand-50/35 p-4 sm:p-5">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="rounded-2xl border border-amber-200/80 bg-amber-50/55 p-3.5">
                          <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-800">
                            <KeyRound aria-hidden className="h-3.5 w-3.5" />
                            Entry Instructions
                          </p>
                          <p className="mt-1 text-sm font-bold text-slate-900">
                            {detail?.property?.entryMethod ?? "Standard entry"}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-700">
                            {detail?.property?.accessInstructions ??
                              (detail === null
                                ? "Loading entry details…"
                                : "No lockbox code notes provided.")}
                          </p>
                        </div>

                        <div className="rounded-2xl border border-cyan-200/80 bg-cyan-50/55 p-3.5">
                          <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-cyan-800">
                            <Timer aria-hidden className="h-3.5 w-3.5" />
                            Guest &amp; Property Info
                          </p>
                          <p className="mt-1 text-sm font-bold text-slate-900">
                            {formatGuestCountdown(arrivalMs, now)}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-600">
                            {formatRoomCounts({
                              bedrooms: job.propertyBedrooms,
                              bathrooms: job.propertyBathrooms,
                            }) ?? "Check property rooms inside checklist"}
                          </p>
                        </div>
                      </div>

                      {detail?.notes || detail?.property?.serviceNotes ? (
                        <div className="rounded-2xl border border-brand-100 bg-white p-3.5 text-xs text-slate-700">
                          {detail.notes ? (
                            <p>
                              <span className="font-extrabold text-brand-800">Shift note:</span>{" "}
                              {detail.notes}
                            </p>
                          ) : null}
                          {detail.property?.serviceNotes ? (
                            <p className={detail.notes ? "mt-1" : ""}>
                              <span className="font-extrabold text-cyan-800">Property note:</span>{" "}
                              {detail.property.serviceNotes}
                            </p>
                          ) : null}
                        </div>
                      ) : null}

                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                        {job.status !== "COMPLETED" ? (
                          <button
                            className="press-tactile focus-ring inline-flex min-h-[60px] flex-1 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-brand-600 via-brand-500 to-accent-600 px-6 text-base font-extrabold text-white shadow-[0_12px_26px_-12px_rgba(190,24,93,0.65)] disabled:opacity-55"
                            disabled={!canLaunch || ctrl.startingJobId === job._id}
                            onClick={() => void ctrl.openOrStartChecklist(job)}
                            type="button"
                          >
                            <Play aria-hidden className="h-5 w-5 fill-current" />
                            {ctrl.startingJobId === job._id
                              ? "Opening Checklist…"
                              : getChecklistCtaLabel(job, ctrl.isInspector, queued)}
                            <ArrowRight aria-hidden className="h-5 w-5" />
                          </button>
                        ) : job.linkedInspectionId ? (
                          <Link
                            className="press-tactile focus-ring inline-flex min-h-[56px] flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-6 text-sm font-extrabold text-white"
                            to={`/checklists/${job.linkedInspectionId}`}
                          >
                            <CheckCircle2 aria-hidden className="h-5 w-5" />
                            View Completed Checklist
                          </Link>
                        ) : null}

                        {directionsHref ? (
                          <a
                            className="press-tactile focus-ring inline-flex min-h-[54px] items-center justify-center gap-2 rounded-full border border-cyan-200 bg-white px-5 text-xs font-extrabold text-cyan-900 hover:bg-cyan-50"
                            href={directionsHref}
                            rel="noopener noreferrer"
                            target="_blank"
                          >
                            <Navigation aria-hidden className="h-4 w-4 text-cyan-700" />
                            Directions
                          </a>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {!ctrl.isOnline || unsyncedQueueItems.length > 0 ? (
        <OfflineQueuePanel
          description="Schedule changes and queued checklists stay safe on this device until connected."
          items={unsyncedQueueItems}
          maxItems={5}
          title="Schedule Sync Queue"
        />
      ) : null}
    </div>
  );
}

export function Edition3ActiveChecklists() {
  const ctrl = useWorkerDashboardController();
  const active = ctrl.activeInspections;

  if (active === undefined) {
    return <WorkerLoadingSkeleton />;
  }

  return (
    <div className="space-y-6 pb-8 animate-fade-in">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-[28px] border border-brand-200/80 bg-gradient-to-br from-[#fffdf9] via-brand-50/70 to-accent-50/60 p-5 shadow-xs">
        <div className="flex items-center gap-3.5">
          <DazzleButterfly
            celebrateKey={ctrl.celebration?.seq}
            interactive
            mood={active.length > 0 ? "guiding" : "idle"}
            size="md"
            whisper={
              active.length > 0
                ? `${active.length} story in motion!`
                : "Ready when you are!"
            }
          />
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-brand-700">
              Active Story Chapters
            </p>
            <h1 className="font-display text-2xl font-extrabold text-slate-900">
              In-Progress Checklists
            </h1>
            <p className="text-xs font-medium text-slate-600">
              Jump right back into any open property story with one tap.
            </p>
          </div>
        </div>
        <Link
          className="press-tactile focus-ring inline-flex min-h-[46px] items-center gap-2 rounded-full border border-brand-200 bg-white px-4 text-xs font-extrabold text-brand-800"
          to="/checklists/new"
        >
          <Sparkles aria-hidden className="h-4 w-4 text-brand-600" />
          New Checklist
        </Link>
      </header>

      {active.length === 0 ? (
        <ButterflyEmptyState
          action={
            <div className="flex flex-wrap justify-center gap-2.5">
              <Link
                className="field-button primary inline-flex items-center gap-2 px-5"
                to="/"
              >
                Back to Dashboard
              </Link>
              <Link
                className="field-button secondary inline-flex items-center gap-2 px-5"
                to="/checklists/new"
              >
                Start Checklist
              </Link>
            </div>
          }
          animated
          description="There are no open checklists right now. Start one from today's story or launch a fresh walkthrough."
          eyebrow="All rooms serene"
          heading="No active checklists"
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {active.map((item, idx) => (
            <article
              key={item._id}
              className="flex flex-col justify-between gap-4 rounded-[28px] border border-brand-200/80 bg-gradient-to-br from-[#fffdf9] via-white to-brand-50/45 p-5 shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-brand-800">
                    Chapter {idx + 1} · {item.type}
                  </span>
                  <h2 className="font-display text-xl font-extrabold text-slate-900">
                    {item.propertyName}
                  </h2>
                  {item.assigneeName ? (
                    <p className="text-xs font-semibold text-slate-500">
                      With {item.assigneeName}
                    </p>
                  ) : null}
                </div>
                <DazzleButterfly mood="flutter" size="sm" />
              </div>

              <Link
                className="press-tactile focus-ring inline-flex min-h-[60px] w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-brand-600 via-brand-500 to-accent-600 px-5 text-base font-extrabold text-white shadow-[0_12px_26px_-12px_rgba(190,24,93,0.6)] transition hover:brightness-105"
                to={`/checklists/${item._id}`}
              >
                <Play aria-hidden className="h-5 w-5 fill-current" />
                Resume {item.propertyName}
                <ArrowRight aria-hidden className="h-5 w-5" />
              </Link>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
