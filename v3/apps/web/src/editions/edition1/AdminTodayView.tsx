import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ClipboardCheck,
  Eye,
  EyeOff,
  Flame,
  Inbox,
  LoaderCircle,
  MapPin,
  Play,
  ReceiptText,
  ShieldCheck,
  Timer,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { WorkOrderDesk } from "@/components/WorkOrderDesk";
import {
  adminFirstName,
  buildAdminJobDestination,
  eligibleRoleForJob,
  formatAdminCurrency,
  formatAdminTime,
  formatCompletedWhen,
  formatJobAssigneeLabel,
  getAdminJobActionLabel,
  getJobAssigneeIds,
  getJobChecklistCardAction,
  isJobNeedingDispatch,
  isUnassignedActiveJob,
  sameLocalDay,
  staffInitials,
  useAdminTodayController,
} from "@/editions/shared/useAdminTodayController";
import type {
  ActiveInspectionSummary,
  AdminDispatchJob,
  CelebrationSignal,
  JobStatus,
  PulseFilter,
} from "@/editions/shared/types";

type AdminController = ReturnType<typeof useAdminTodayController>;

const DEFAULT_GUEST_ARRIVAL_HOUR = 16;

function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

function useTransientWhisper(signal: CelebrationSignal | null, ms = 2600) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    if (!signal) return;
    setText(signal.message);
    const id = window.setTimeout(() => setText(null), ms);
    return () => window.clearTimeout(id);
  }, [signal?.seq, ms]); // eslint-disable-line react-hooks/exhaustive-deps
  return text;
}

function guestArrival(job: Pick<AdminDispatchJob, "scheduledStart" | "arrivalDeadline">) {
  if (job.arrivalDeadline) return job.arrivalDeadline;
  const date = new Date(job.scheduledStart);
  date.setHours(DEFAULT_GUEST_ARRIVAL_HOUR, 0, 0, 0);
  return date.getTime();
}

function formatGuestCountdown(ms: number) {
  if (ms <= 0) return "Guests due now";
  const minutes = Math.floor(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return `Guests in ${Math.floor(hours / 24)}d ${hours % 24}h`;
  if (hours > 0) return `Guests in ${hours}h ${minutes % 60}m`;
  return `Guests in ${minutes}m`;
}

function scrollToId(id: string) {
  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById(id)?.scrollIntoView({
    behavior: prefersReducedMotion ? "auto" : "smooth",
    block: "start",
  });
}

const STATUS_STYLE: Record<JobStatus, { label: string; className: string }> = {
  SCHEDULED: { label: "Scheduled", className: "pill-badge neutral" },
  IN_PROGRESS: { label: "Running", className: "pill-badge accent" },
  BLOCKED: { label: "Blocked", className: "pill-badge danger" },
  COMPLETED: { label: "Done", className: "pill-badge success" },
  CANCELLED: { label: "Cancelled", className: "pill-badge neutral" },
};

const FILTERS: ReadonlyArray<{ key: PulseFilter; label: (holder: string) => string }> = [
  { key: "ALL", label: () => "All" },
  { key: "HOLDER", label: (holder) => `Held by ${holder}` },
  { key: "NEEDS_DISPATCH", label: () => "Needs dispatch" },
  { key: "ACTIVE", label: () => "Running" },
  { key: "COMPLETED", label: () => "Done" },
];

/* ───────────────────────── Command deck header ───────────────────────── */

function DeckCard({
  title,
  value,
  hint,
  icon,
  tone,
  active,
  onClick,
}: {
  title: string;
  value: number | undefined;
  hint: string;
  icon: ReactNode;
  tone: "brand" | "amber" | "rose" | "cyan";
  active?: boolean;
  onClick: () => void;
}) {
  const toneClass = {
    brand: "bg-brand-50 text-brand-700",
    amber: "bg-amber-50 text-amber-700",
    rose: "bg-rose-50 text-rose-700",
    cyan: "bg-cyan-50 text-cyan-700",
  }[tone];
  const activeRing = {
    brand: "ring-2 ring-brand-400 shadow-glow-brand",
    amber: "ring-2 ring-amber-400",
    rose: "ring-2 ring-rose-400",
    cyan: "ring-2 ring-cyan-400",
  }[tone];
  const hot = (value ?? 0) > 0;

  return (
    <button
      aria-pressed={active}
      className={`press-tactile focus-ring flex min-h-[96px] min-w-0 flex-col justify-between gap-1.5 rounded-2xl bg-white p-2.5 text-left transition sm:p-3 ${
        active ? activeRing : "shadow-soft ring-1 ring-slate-200 hover:ring-brand-200"
      }`}
      onClick={onClick}
      type="button"
    >
      <span className="flex items-center justify-between gap-2">
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${toneClass}`}>{icon}</span>
        <span
          className={`font-display text-2xl font-extrabold tabular-nums ${hot ? "text-slate-900" : "text-slate-300"}`}
        >
          {value === undefined ? "…" : value}
        </span>
      </span>
      <span className="min-w-0">
        <span className="block break-words text-sm font-extrabold leading-tight text-slate-900">{title}</span>
        <span className="block break-words text-[11px] font-semibold leading-snug text-slate-500">{hint}</span>
      </span>
    </button>
  );
}

/* ───────────────────────── Dispatch job card ───────────────────────── */

function DispatchJobCard({
  ctrl,
  job,
  now,
  showDay,
}: {
  ctrl: AdminController;
  job: AdminDispatchJob;
  now: number;
  showDay: boolean;
}) {
  const role = eligibleRoleForJob(job);
  const assigneeIds = getJobAssigneeIds(job);
  const unassigned = isUnassignedActiveJob(job);
  const needsDispatch = isJobNeedingDispatch(job);
  const saving = ctrl.savingAssignJobId === job._id;
  const eligible = ctrl.activeStaff.filter((member) => (role ? member.role === role : true));
  const editable = (job.status === "SCHEDULED" || job.status === "BLOCKED") && assigneeIds.length <= 1;
  const status = STATUS_STYLE[job.status];
  const b2bLive = job.isBackToBack && job.status !== "COMPLETED";
  const remaining = guestArrival(job) - now;
  const held = ctrl.isHeldByHolder(job) && (job.status === "SCHEDULED" || job.status === "BLOCKED");
  const checklistAction = getJobChecklistCardAction(job);
  const startingChecklist = ctrl.startingChecklistJobId === job._id;

  return (
    <li
      className={`overflow-hidden rounded-2xl bg-white shadow-soft ring-1 transition ${
        job.status === "BLOCKED"
          ? "ring-rose-300"
          : unassigned
            ? "ring-amber-300"
            : b2bLive
              ? "ring-rose-200"
              : "ring-slate-200"
      }`}
    >
      <div className="flex min-w-0 gap-2.5 p-3 sm:gap-3">
        <div className="flex w-[3.75rem] shrink-0 flex-col sm:w-16 items-center justify-center rounded-xl bg-slate-50 py-2 text-slate-800 ring-1 ring-slate-100">
          {showDay ? (
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-brand-700">
              {new Date(job.scheduledStart).toLocaleDateString(undefined, { weekday: "short" })}
            </span>
          ) : null}
          <span className="text-xs font-extrabold tabular-nums">{formatAdminTime(job.scheduledStart)}</span>
          <span className="text-[10px] font-semibold tabular-nums text-slate-400">
            {formatAdminTime(job.scheduledEnd)}
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={status.className}>{status.label}</span>
            {unassigned ? <span className="pill-badge warn">Unassigned</span> : null}
            {held ? <span className="pill-badge">Held · {ctrl.holderFirst}</span> : null}
            {job.priority === "URGENT" || job.priority === "HIGH" ? (
              <span className="pill-badge danger">{job.priority.toLowerCase()}</span>
            ) : null}
            {b2bLive ? (
              <span
                className={
                  remaining < 90 * 60_000
                    ? "inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-extrabold text-white"
                    : "inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-extrabold text-amber-800"
                }
              >
                <Timer aria-hidden className="h-3 w-3 shrink-0" />
                B2B · {formatGuestCountdown(remaining)}
              </span>
            ) : null}
          </div>
          <p className="mt-1 line-clamp-2 break-words font-display text-[15px] font-extrabold leading-snug text-slate-900">{job.propertyName}</p>
          <p className="flex min-w-0 items-center gap-1 text-xs text-slate-500">
            <MapPin aria-hidden className="h-3 w-3 shrink-0" />
            <span className="truncate">{job.propertyAddress}</span>
          </p>
        </div>
      </div>

      {/* Phones: assignment picker gets its own full-width row; the action sits below it. */}
      <div className="flex flex-col items-stretch gap-2 border-t border-slate-100 bg-slate-50/60 px-3 py-2 sm:flex-row sm:items-center">
        {editable && role ? (
          <label className="flex min-w-0 flex-1 items-center gap-2">
            <span className="sr-only">Assign {job.propertyName}</span>
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                assigneeIds.length ? "bg-brand-100 text-brand-800" : "bg-amber-100 text-amber-700"
              }`}
            >
              {saving ? (
                <LoaderCircle aria-hidden className="h-4 w-4 motion-safe:animate-spin" />
              ) : assigneeIds.length ? (
                staffInitials(job.assigneeName ?? formatJobAssigneeLabel(job))
              ) : (
                <UserRound aria-hidden className="h-4 w-4" />
              )}
            </span>
            <select
              className={`min-h-[44px] w-full min-w-0 max-w-full flex-1 truncate rounded-xl border bg-white px-3 text-sm font-bold outline-none focus:ring-2 focus:ring-brand-200 disabled:opacity-60 ${
                needsDispatch ? "border-amber-300 text-amber-900" : "border-slate-200 text-slate-800"
              }`}
              disabled={saving}
              onChange={(event) => void ctrl.reassignJob(job, event.target.value)}
              value={assigneeIds[0] ?? ""}
            >
              <option value="">{role === "INSPECTOR" ? "Pick an inspector…" : "Pick a cleaner…"}</option>
              {eligible.map((member) => (
                <option key={member._id} value={member._id}>
                  {member.name}
                </option>
              ))}
              {assigneeIds[0] && !eligible.some((m) => m._id === assigneeIds[0]) ? (
                <option value={assigneeIds[0]}>{formatJobAssigneeLabel(job) || "Current assignee"}</option>
              ) : null}
            </select>
          </label>
        ) : (
          <span className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 text-sm font-bold text-slate-700">
            <Users aria-hidden className="h-4 w-4 shrink-0 text-slate-400" />
            <span className="truncate">{formatJobAssigneeLabel(job) || "Unassigned"}</span>
          </span>
        )}
        <Link
          className={`press-tactile focus-ring inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-extrabold ${
            job.status === "IN_PROGRESS"
              ? "bg-cyan-600 text-white"
              : needsDispatch
                ? "bg-brand-600 text-white"
                : "bg-white text-slate-700 ring-1 ring-slate-200"
          }`}
          to={buildAdminJobDestination(job)}
        >
          {getAdminJobActionLabel(job)}
          <ArrowRight aria-hidden className="h-4 w-4 shrink-0" />
        </Link>
        {checklistAction === "start" ? (
          <button
            aria-label={`Start checklist: ${job.propertyName}`}
            className="press-tactile focus-ring inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand-800 px-3 text-sm font-extrabold text-white disabled:opacity-70"
            disabled={startingChecklist}
            onClick={() => void ctrl.startJobChecklist(job)}
            type="button"
          >
            {startingChecklist ? (
              <LoaderCircle aria-hidden className="h-4 w-4 shrink-0 motion-safe:animate-spin" />
            ) : (
              <Play aria-hidden className="h-4 w-4 shrink-0" />
            )}
            {startingChecklist ? "Starting…" : "Start Checklist"}
          </button>
        ) : checklistAction === "resume" ? (
          <Link
            className="press-tactile focus-ring inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-cyan-600 px-3 text-sm font-extrabold text-white"
            to={`/checklists/${job.linkedInspectionId}`}
          >
            <ClipboardCheck aria-hidden className="h-4 w-4 shrink-0" />
            Live checklist
          </Link>
        ) : null}
      </div>
    </li>
  );
}

/* ───────────────────────── Dispatch deck ───────────────────────── */

function DispatchDeck({ ctrl, now }: { ctrl: AdminController; now: number }) {
  return (
    <section aria-labelledby="e1-dispatch-title" className="scroll-mt-4 space-y-3" id="e1-dispatch">
      <div className="flex items-end justify-between gap-2 px-1">
        <div className="min-w-0">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-brand-700">Dispatch deck</p>
          <h2 className="break-words font-display text-xl font-extrabold leading-tight text-slate-900" id="e1-dispatch-title">
            {ctrl.pulseFilter === "HOLDER" ? `${ctrl.holderFirst}'s holding queue · 7 days` : ctrl.selectedDayLabel}
          </h2>
        </div>
        <Link className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-sm font-bold text-brand-700 hover:underline" to={`/schedule?on=${ctrl.selectedDayIso}`}>
          Full board <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>

      {/* 7-day focus strip */}
      <div className="scrollbar-none -mx-1 flex snap-x gap-1.5 overflow-x-auto overscroll-x-contain px-1 pb-1" role="group" aria-label="Choose a day">
        {ctrl.weekDays.map((day, index) => {
          const ts = day.date.getTime();
          const selected = sameLocalDay(ts, ctrl.operationsDay) && ctrl.pulseFilter !== "HOLDER";
          const fill = Math.round((day.jobs.length / ctrl.maxJobsInDay) * 100);
          return (
            <button
              key={ts}
              aria-pressed={selected}
              className={`press-tactile focus-ring relative flex min-h-[76px] min-w-[56px] flex-1 snap-start flex-col items-center justify-between overflow-hidden rounded-2xl px-1.5 py-2 transition sm:px-2 ${
                selected
                  ? "bg-slate-900 text-white shadow-lift"
                  : "bg-white text-slate-700 shadow-soft ring-1 ring-slate-200"
              }`}
              onClick={() => {
                ctrl.setOperationsDay(ts);
                if (ctrl.pulseFilter === "HOLDER") ctrl.setPulseFilter("ALL");
              }}
              type="button"
            >
              <span className={`text-[10px] font-extrabold uppercase tracking-wider ${selected ? "text-brand-300" : "text-slate-500"}`}>
                {index === 0 ? "Today" : day.date.toLocaleDateString(undefined, { weekday: "short" })}
              </span>
              <span className="font-display text-lg font-extrabold tabular-nums">{day.date.getDate()}</span>
              <span className="flex items-center gap-1 text-[10px] font-extrabold tabular-nums">
                <span>{day.jobs.length}</span>
                {day.unassigned > 0 ? (
                  <span className="rounded-full bg-amber-400 px-1 text-amber-950">{day.unassigned}</span>
                ) : null}
                {day.b2b > 0 ? <span className="rounded-full bg-rose-500 px-1 text-white">B2B</span> : null}
              </span>
              <span
                aria-hidden
                className={`absolute inset-x-0 bottom-0 h-1 origin-left ${selected ? "bg-brand-400" : "bg-brand-200"}`}
                style={{ transform: `scaleX(${fill / 100})` }}
              />
            </button>
          );
        })}
      </div>

      {/* Filter pills */}
      <div aria-label="Filter dispatch jobs" className="scrollbar-none -mx-1 flex snap-x gap-1.5 overflow-x-auto overscroll-x-contain px-1" role="group">
        {FILTERS.map((filter) => {
          const active = ctrl.pulseFilter === filter.key;
          return (
            <button
              key={filter.key}
              aria-pressed={active}
              className={`press-tactile focus-ring inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-extrabold transition ${
                active
                  ? "bg-[linear-gradient(135deg,#ec4899_0%,#be185d_100%)] text-white shadow-glow-brand"
                  : "bg-white text-slate-600 ring-1 ring-slate-200"
              }`}
              onClick={() => ctrl.setPulseFilter(filter.key)}
              type="button"
            >
              {filter.label(ctrl.holderFirst)}
              <span
                className={`rounded-full px-1.5 text-[11px] tabular-nums ${active ? "bg-white/25" : "bg-slate-100 text-slate-500"}`}
              >
                {ctrl.tabCounts[filter.key]}
              </span>
            </button>
          );
        })}
      </div>

      {ctrl.adminDispatchLoading ? (
        <div className="space-y-2" aria-busy="true">
          <div className="skeleton h-28 rounded-2xl" />
          <div className="skeleton h-28 rounded-2xl" />
          <div className="skeleton h-28 rounded-2xl" />
        </div>
      ) : ctrl.filteredJobs.length === 0 ? (
        <div className="flex items-center gap-3 rounded-3xl bg-[linear-gradient(135deg,#ecfdf5_0%,#ffffff_60%,#fdf2f8_100%)] p-4 ring-1 ring-emerald-200 sm:gap-4 sm:p-5">
          <DazzleButterfly mood="resting" size="md" />
          <div className="min-w-0">
            <p className="font-display text-lg font-extrabold text-slate-900">Inbox zero</p>
            <p className="text-sm text-slate-600">
              {ctrl.pulseFilter === "ALL"
                ? "Nothing scheduled for this day."
                : "Nothing in this lane — every decision is handled."}
            </p>
          </div>
        </div>
      ) : (
        <ul className="space-y-2">
          {ctrl.filteredJobs.map((job) => (
            <DispatchJobCard
              key={job._id}
              ctrl={ctrl}
              job={job}
              now={now}
              showDay={ctrl.pulseFilter === "HOLDER"}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/* ───────────────────────── Crew + review + finance ───────────────────────── */

function CrewLoad({ ctrl }: { ctrl: AdminController }) {
  return (
    <section aria-labelledby="e1-crew-title" className="space-y-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="min-w-0 text-[11px] font-extrabold uppercase tracking-[0.18em] text-slate-500" id="e1-crew-title">
          Crew load · {ctrl.selectedDayLabel}
        </h2>
        <Link className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-xs font-bold text-brand-700 hover:underline" to="/admin">
          Manage team <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>
      {ctrl.allStaff === undefined ? (
        <div className="skeleton h-20 rounded-2xl" />
      ) : ctrl.staffWithCounts.length === 0 ? (
        <p className="rounded-2xl bg-white p-4 text-sm text-slate-500 ring-1 ring-slate-200">No active crew yet.</p>
      ) : (
        <div className="scrollbar-none -mx-1 flex snap-x gap-2 overflow-x-auto overscroll-x-contain px-1 pb-1">
          {ctrl.staffWithCounts.map((member) => {
            const free = member.dayJobCount === 0;
            return (
              <div
                key={member._id}
                className={`flex min-w-[148px] shrink-0 snap-start items-center gap-2.5 rounded-2xl bg-white p-2.5 shadow-soft ring-1 ${
                  member.inProgressCount > 0 ? "ring-cyan-200" : "ring-slate-200"
                }`}
              >
                <span
                  className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                    member.role === "INSPECTOR" ? "bg-accent-100 text-accent-600" : "bg-brand-100 text-brand-800"
                  }`}
                >
                  {staffInitials(member.name)}
                  {member.inProgressCount > 0 ? (
                    <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full bg-cyan-500 ring-2 ring-white motion-safe:animate-pulse" />
                  ) : null}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-extrabold text-slate-900">
                    {adminFirstName(member.name)}
                  </span>
                  <span className={`block text-[11px] font-bold ${free ? "text-emerald-600" : "text-slate-500"}`}>
                    {free ? "Available" : `${member.dayJobCount} job${member.dayJobCount === 1 ? "" : "s"}`}
                    {member.inProgressCount > 0 ? " · live" : ""}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function ReviewDeck({ ctrl }: { ctrl: AdminController }) {
  const [tab, setTab] = useState<"ACTIVE" | "COMPLETED">("ACTIVE");
  const active: ActiveInspectionSummary[] = (ctrl.activeInspections ?? []).filter(
    (item) => item.status !== "COMPLETED"
  );

  return (
    <section aria-labelledby="e1-review-title" className="min-w-0 rounded-3xl bg-white p-3.5 shadow-soft ring-1 ring-slate-200 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg font-extrabold text-slate-900" id="e1-review-title">
          Checklists
        </h2>
        <div aria-label="Checklist view" className="flex rounded-xl bg-slate-100 p-1" role="group">
          {(["ACTIVE", "COMPLETED"] as const).map((key) => (
            <button
              key={key}
              aria-pressed={tab === key}
              className={`focus-ring min-h-[44px] rounded-lg px-3 text-xs font-extrabold transition ${
                tab === key ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
              }`}
              onClick={() => setTab(key)}
              type="button"
            >
              {key === "ACTIVE" ? `Running (${active.length})` : `Review${ctrl.awaitingFinance ? ` (${ctrl.awaitingFinance})` : ""}`}
            </button>
          ))}
        </div>
      </div>

      {tab === "ACTIVE" ? (
        ctrl.activeInspections === undefined ? (
          <div className="skeleton mt-3 h-14 rounded-xl" />
        ) : active.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No checklists running right now.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100">
            {active.map((item) => (
              <li key={item._id}>
                <Link
                  className="press-tactile focus-ring flex min-h-[56px] items-center gap-3 py-2"
                  to={`/checklists/${item._id}`}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-50 text-cyan-600">
                    <Play aria-hidden className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-extrabold text-slate-900">{item.propertyName}</span>
                    <span className="block text-xs text-slate-500">
                      {String(item.type).toLowerCase()}
                      {item.assigneeName ? ` · ${item.assigneeName}` : ""}
                    </span>
                  </span>
                  <ArrowRight aria-hidden className="h-4 w-4 shrink-0 text-slate-400" />
                </Link>
              </li>
            ))}
          </ul>
        )
      ) : ctrl.completedStatus === "LoadingFirstPage" ? (
        <div className="skeleton mt-3 h-14 rounded-xl" />
      ) : ctrl.recentCompleted.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">No completed checklists yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100">
          {ctrl.recentCompleted.map((item) => (
            <li key={item._id}>
              <Link
                className="press-tactile focus-ring flex min-h-[56px] items-center gap-3 py-2"
                to={`/checklists/${item._id}`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    item.financialApproved ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600"
                  }`}
                >
                  {item.financialApproved ? (
                    <ShieldCheck aria-hidden className="h-4 w-4" />
                  ) : (
                    <ClipboardCheck aria-hidden className="h-4 w-4" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-extrabold text-slate-900">{item.propertyName}</span>
                  <span className="block truncate text-xs text-slate-500">
                    {formatCompletedWhen(item.completedAt ?? item._creationTime, ctrl.todayStart)}
                    {item.issueCount ? ` · ${item.issueCount} issue${item.issueCount === 1 ? "" : "s"}` : ""}
                  </span>
                </span>
                <span className={`shrink-0 ${item.financialApproved ? "pill-badge success" : "pill-badge warn"}`}>
                  {item.financialApproved ? "Approved" : "Review"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function FinanceCard({ ctrl }: { ctrl: AdminController }) {
  const inv = ctrl.invoiceSummary;
  const fin = ctrl.financeOverview;
  return (
    <section aria-labelledby="e1-finance-title" className="min-w-0 rounded-3xl bg-white p-3.5 shadow-soft ring-1 ring-slate-200 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <Wallet aria-hidden className="h-4 w-4" />
          </span>
          <h2 className="font-display text-lg font-extrabold text-slate-900" id="e1-finance-title">
            Finance & invoices
          </h2>
        </div>
        <button
          aria-pressed={ctrl.showFinanceTotals}
          className="press-tactile focus-ring inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-slate-100 px-3 text-xs font-extrabold text-slate-700"
          onClick={() => ctrl.setShowFinanceTotals(!ctrl.showFinanceTotals)}
          type="button"
        >
          {ctrl.showFinanceTotals ? <EyeOff aria-hidden className="h-4 w-4" /> : <Eye aria-hidden className="h-4 w-4" />}
          {ctrl.showFinanceTotals ? "Hide totals" : "Show totals"}
        </button>
      </div>

      {!ctrl.showFinanceTotals ? (
        <p className="mt-3 rounded-2xl bg-slate-50 p-3 text-sm text-slate-500">
          Totals are hidden for privacy. Tap “Show totals” when no one is looking over your shoulder.
        </p>
      ) : (
        <div className="animate-fade-in mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-2xl bg-brand-50/70 min-w-0 p-2.5 sm:p-3 ring-1 ring-brand-100">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-brand-700">
                Open · {inv ? inv.openCount : "…"}
              </p>
              <p className="break-words font-display text-base font-extrabold tabular-nums text-slate-900 sm:text-lg">
                {formatAdminCurrency(inv?.outstandingAmount)}
              </p>
              <p className="text-[11px] text-slate-500">Issued and awaiting payment</p>
            </div>
            <div className="rounded-2xl bg-rose-50/70 min-w-0 p-2.5 sm:p-3 ring-1 ring-rose-100">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-rose-700">
                Overdue · {inv ? inv.overdueCount : "…"}
              </p>
              <p className="break-words font-display text-base font-extrabold tabular-nums text-slate-900 sm:text-lg">
                {formatAdminCurrency(inv?.overdueAmount)}
              </p>
              <p className="text-[11px] text-slate-500">Past due date</p>
            </div>
            <div className="rounded-2xl bg-emerald-50/70 min-w-0 p-2.5 sm:p-3 ring-1 ring-emerald-100">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">Paid this month</p>
              <p className="break-words font-display text-base font-extrabold tabular-nums text-slate-900 sm:text-lg">
                {formatAdminCurrency(inv?.paidThisMonthAmount)}
              </p>
              <p className="text-[11px] text-slate-500">{inv ? `${inv.draftCount} draft${inv.draftCount === 1 ? "" : "s"}` : "…"}</p>
            </div>
            <div className="rounded-2xl bg-slate-50 min-w-0 p-2.5 sm:p-3 ring-1 ring-slate-200">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600">Approved payroll</p>
              <p className="break-words font-display text-base font-extrabold tabular-nums text-slate-900 sm:text-lg">
                {formatAdminCurrency(fin?.approvedPayroll)}
              </p>
              <p className="text-[11px] text-slate-500">Approved for payroll — not a payout record</p>
            </div>
          </div>

          <dl className="grid grid-cols-3 gap-1.5 text-center sm:gap-2">
            <div className="min-w-0 rounded-xl bg-slate-50 px-1.5 py-2 sm:p-2">
              <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Forecast</dt>
              <dd className="text-sm font-extrabold tabular-nums text-slate-900">{formatAdminCurrency(fin?.forecastRevenue)}</dd>
            </div>
            <div className="min-w-0 rounded-xl bg-slate-50 px-1.5 py-2 sm:p-2">
              <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Realized</dt>
              <dd className="text-sm font-extrabold tabular-nums text-slate-900">{formatAdminCurrency(fin?.realizedRevenue)}</dd>
            </div>
            <div className="min-w-0 rounded-xl bg-slate-50 px-1.5 py-2 sm:p-2">
              <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                In review{fin ? ` · ${fin.pendingReviewCount}` : ""}
              </dt>
              <dd className="text-sm font-extrabold tabular-nums text-slate-900">
                {formatAdminCurrency(fin?.pendingReviewRevenue)}
              </dd>
            </div>
          </dl>
          <p className="text-[11px] font-semibold text-slate-500">
            Read-only snapshot. Nothing is emailed from here.
          </p>
        </div>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2">
        <Link
          className="press-tactile focus-ring flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-white text-sm font-extrabold text-slate-700 ring-1 ring-slate-200"
          to="/invoices"
        >
          <ReceiptText aria-hidden className="h-4 w-4" />
          Invoices
        </Link>
        <Link
          className="press-tactile focus-ring flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-white text-sm font-extrabold text-slate-700 ring-1 ring-slate-200"
          to="/finance"
        >
          <Wallet aria-hidden className="h-4 w-4" />
          Finance
        </Link>
      </div>
    </section>
  );
}

/* ───────────────────────── Page ───────────────────────── */

export function Edition1AdminTodayView({
  active,
  userName,
}: {
  active?: ActiveInspectionSummary[];
  userName?: string;
}) {
  const ctrl = useAdminTodayController(active);
  const now = useNow();
  const whisper = useTransientWhisper(ctrl.celebration);
  const firstName = userName ? adminFirstName(userName) : null;

  const runningNow = useMemo(
    () => (ctrl.activeInspections ?? []).filter((item) => item.status !== "COMPLETED").length,
    [ctrl.activeInspections]
  );

  const totalOpenDecisions =
    (ctrl.decisionsCount ?? 0) + ctrl.holderQueue.length + ctrl.urgentTodayCount;

  function focusLane(filter: PulseFilter) {
    if (filter !== "HOLDER") ctrl.setOperationsDay(ctrl.todayStart);
    ctrl.setPulseFilter(filter);
    window.requestAnimationFrame(() => scrollToId("e1-dispatch"));
  }

  return (
    <div className="min-w-0 space-y-4 pb-4 sm:space-y-5">
      {/* Command deck header */}
      <header className="relative min-w-0 overflow-hidden rounded-[28px] bg-[linear-gradient(135deg,#fdf2f8_0%,#ffffff_50%,#ecfeff_100%)] p-3.5 shadow-lift ring-1 ring-brand-100 sm:p-5">
        <div className="flex items-center gap-3">
          <DazzleButterfly
            celebrateKey={ctrl.celebration?.seq}
            interactive
            mood={totalOpenDecisions === 0 ? "celebrate" : "idle"}
            size="md"
            whisper={whisper}
          />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.2em] text-brand-700">
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 motion-safe:animate-ping" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              Live · {ctrl.todayDate.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}
            </p>
            <h1 className="break-words font-display text-xl font-extrabold leading-tight text-slate-900 min-[400px]:text-2xl sm:text-3xl">
              {ctrl.greeting}
              {firstName ? `, ${firstName}` : ""}
            </h1>
            <p className="text-sm font-semibold text-slate-600">
              {ctrl.todayJobs.length} job{ctrl.todayJobs.length === 1 ? "" : "s"} today ·{" "}
              {ctrl.completedToday.length} done ·{" "}
              {totalOpenDecisions === 0 ? "inbox zero" : `${totalOpenDecisions} decision${totalOpenDecisions === 1 ? "" : "s"} waiting`}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
          <DeckCard
            hint={ctrl.gmailStatus?.mailboxLabel ? `From ${ctrl.gmailStatus.mailboxLabel}` : "Email & Track work orders"}
            icon={<Inbox aria-hidden className="h-4 w-4" />}
            onClick={() => scrollToId("e1-intake")}
            title="Actionable intake"
            tone="brand"
            value={ctrl.decisionsCount}
          />
          <DeckCard
            active={ctrl.pulseFilter === "HOLDER"}
            hint="Waiting to hand off · 7 days"
            icon={<UserRound aria-hidden className="h-4 w-4" />}
            onClick={() => focusLane("HOLDER")}
            title={`Held by ${ctrl.holderFirst}`}
            tone="amber"
            value={ctrl.adminDispatchLoading ? undefined : ctrl.holderQueue.length}
          />
          <DeckCard
            active={ctrl.pulseFilter === "NEEDS_DISPATCH" && ctrl.operationsIsToday}
            hint="Unassigned, blocked & B2B today"
            icon={<Flame aria-hidden className="h-4 w-4" />}
            onClick={() => focusLane("NEEDS_DISPATCH")}
            title="Urgent / unassigned"
            tone="rose"
            value={ctrl.adminDispatchLoading ? undefined : ctrl.urgentTodayCount}
          />
          <DeckCard
            active={ctrl.pulseFilter === "ACTIVE" && ctrl.operationsIsToday}
            hint="Checklists in progress"
            icon={<Play aria-hidden className="h-4 w-4" />}
            onClick={() => focusLane("ACTIVE")}
            title="Running now"
            tone="cyan"
            value={ctrl.activeInspections === undefined ? undefined : runningNow}
          />
        </div>
      </header>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="min-w-0 space-y-5">
          {/* Priority triage: email / Track intake */}
          <section aria-labelledby="e1-intake-title" className="scroll-mt-4 space-y-2" id="e1-intake">
            <div className="flex items-end justify-between gap-2 px-1">
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-brand-700">Priority triage</p>
                <h2 className="font-display text-xl font-extrabold text-slate-900" id="e1-intake-title">
                  Work order decisions
                </h2>
              </div>
              <Link className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-sm font-bold text-brand-700 hover:underline" to="/admin/inbox">
                Inbox <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </div>
            <WorkOrderDesk view="today" />
          </section>

          <DispatchDeck ctrl={ctrl} now={now} />
        </div>

        <aside className="min-w-0 space-y-5">
          <CrewLoad ctrl={ctrl} />
          <ReviewDeck ctrl={ctrl} />
          <FinanceCard ctrl={ctrl} />
        </aside>
      </div>
    </div>
  );
}
