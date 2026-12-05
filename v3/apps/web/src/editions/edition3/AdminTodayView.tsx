import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  DollarSign,
  Eye,
  EyeOff,
  FileText,
  Inbox,
  Mail,
  ShieldCheck,
  Sparkles,
  Sun,
  UserCheck,
  Users,
} from "lucide-react";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { WorkOrderDesk } from "@/components/WorkOrderDesk";
import type {
  ActiveInspectionSummary,
  AdminDispatchJob,
  JobStatus,
  PulseFilter,
} from "@/editions/shared/types";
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
  isOpenDispatchWork,
  isUnassignedActiveJob,
  sameLocalDay,
  staffInitials,
  useAdminTodayController,
} from "@/editions/shared/useAdminTodayController";

function jobStatusTone(status: JobStatus) {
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

function formatStatusName(status: JobStatus) {
  switch (status) {
    case "IN_PROGRESS":
      return "In Progress";
    case "COMPLETED":
      return "Completed";
    case "BLOCKED":
      return "Blocked";
    case "CANCELLED":
      return "Cancelled";
    case "SCHEDULED":
    default:
      return "Scheduled";
  }
}

function scrollToSection(id: string) {
  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  document.getElementById(id)?.scrollIntoView({
    behavior: prefersReducedMotion ? "auto" : "smooth",
    block: "start",
  });
}

export function Edition3AdminTodayView({
  active,
  userName,
}: {
  active?: ActiveInspectionSummary[];
  userName?: string;
}) {
  const ctrl = useAdminTodayController(active);
  const firstName = userName ? adminFirstName(userName) : null;
  const liveCount = ctrl.activeInspections?.length ?? ctrl.inProgressToday.length;
  const pendingDecisions = ctrl.decisionsCount ?? 0;

  const pulseFilters: Array<{ key: PulseFilter; label: string }> = [
    { key: "ALL", label: "All Stops" },
    { key: "HOLDER", label: `Held by ${ctrl.holderFirst}` },
    { key: "NEEDS_DISPATCH", label: "Needs Dispatch" },
    { key: "ACTIVE", label: "Live Now" },
    { key: "COMPLETED", label: "Signed Off" },
  ];

  const briefingSummary = (() => {
    const todayTotal = ctrl.todayJobs.length;
    const turnoverWord = todayTotal === 1 ? "turnover is" : "turnovers are";
    const mailSentence =
      ctrl.decisionsCount === undefined
        ? "checking incoming work-order emails"
        : pendingDecisions === 0
          ? "your inbox decisions are all clear"
          : `${pendingDecisions} email update${pendingDecisions === 1 ? " needs" : "s need"} your decision`;
    const holderSentence =
      ctrl.holderQueue.length === 0
        ? `${ctrl.holderFirst} has no unassigned holds`
        : `${ctrl.holderFirst} is holding ${ctrl.holderQueue.length} open clean${ctrl.holderQueue.length === 1 ? "" : "s"}`;
    const liveSentence =
      liveCount === 0
        ? "no cleans are active on checklists yet"
        : `${liveCount} clean${liveCount === 1 ? " is" : "s are"} live right now`;

    return `Today, ${todayTotal} ${turnoverWord} on the schedule, ${mailSentence}, ${holderSentence}, and ${liveSentence}.`;
  })();

  return (
    <div className="space-y-8 pb-10 animate-fade-in">
      {/* ── Editorial Morning Briefing Hero ── */}
      <section className="relative overflow-hidden rounded-[34px] border border-brand-200/80 bg-gradient-to-br from-[#fffdf9] via-brand-50/75 to-accent-50/65 p-5 shadow-[0_20px_50px_-24px_rgba(190,24,93,0.3)] sm:p-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-amber-200/25 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-12 left-10 h-44 w-44 rounded-full bg-cyan-200/30 blur-2xl"
        />

        <div className="relative space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-white/95 px-3.5 py-1 text-xs font-extrabold text-amber-900 shadow-xs">
              <Sun aria-hidden className="h-3.5 w-3.5 text-amber-500" />
              Editorial Morning Briefing · Live Operations River
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-brand-200 bg-white/95 px-3.5 text-xs font-extrabold text-brand-800 hover:bg-brand-50"
                to="/schedule"
              >
                <CalendarDays aria-hidden className="h-3.5 w-3.5" />
                Dispatch Board
              </Link>
              <Link
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-cyan-200 bg-white/95 px-3.5 text-xs font-extrabold text-cyan-900 hover:bg-cyan-50"
                to="/admin/inbox"
              >
                <Inbox aria-hidden className="h-3.5 w-3.5" />
                Mail Inbox
              </Link>
            </div>
          </div>

          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
            <div className="shrink-0">
              <DazzleButterfly
                celebrateKey={ctrl.celebration?.seq}
                interactive
                mood={ctrl.urgentTodayCount > 0 ? "flutter" : "guiding"}
                size="lg"
                whisper={
                  ctrl.celebration?.message ??
                  (pendingDecisions > 0
                    ? `${pendingDecisions} mail decision${pendingDecisions === 1 ? "" : "s"} waiting`
                    : "River flowing smoothly!")
                }
              />
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              <h1 className="font-display text-2xl font-extrabold leading-tight tracking-tight text-slate-900 sm:text-[1.85rem]">
                {ctrl.greeting}
                {firstName ? `, ${firstName}` : ""} — here’s today’s operations story.
              </h1>
              <p className="max-w-3xl text-sm font-medium leading-relaxed text-slate-700 sm:text-base">
                {briefingSummary}
              </p>
            </div>
          </div>

          {/* Interactive Jump & Pulse Pills */}
          <div className="flex flex-wrap gap-2.5">
            <button
              className="press-tactile focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-full border border-brand-200 bg-white/95 px-4 text-xs font-extrabold text-brand-800 shadow-xs transition hover:bg-brand-50"
              onClick={() => scrollToSection("ed3-mail-stage")}
              type="button"
            >
              <Mail aria-hidden className="h-3.5 w-3.5 text-brand-600" />
              Stage 1: Mail &amp; Decisions
              {pendingDecisions > 0 ? (
                <span className="rounded-full bg-brand-600 px-2 py-0.5 text-[10px] font-extrabold text-white tabular-nums">
                  {pendingDecisions}
                </span>
              ) : null}
            </button>

            <button
              className="press-tactile focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-full border border-amber-200 bg-white/95 px-4 text-xs font-extrabold text-amber-900 shadow-xs transition hover:bg-amber-50"
              onClick={() => {
                ctrl.setPulseFilter("HOLDER");
                scrollToSection("ed3-horizon-stage");
              }}
              type="button"
            >
              <Sparkles aria-hidden className="h-3.5 w-3.5 text-amber-600" />
              {ctrl.holderFirst} Holds ({ctrl.holderQueue.length})
            </button>

            <button
              className="press-tactile focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-full border border-cyan-200 bg-white/95 px-4 text-xs font-extrabold text-cyan-900 shadow-xs transition hover:bg-cyan-50"
              onClick={() => {
                ctrl.setOperationsDay(ctrl.todayStart);
                ctrl.setPulseFilter("ALL");
                scrollToSection("ed3-horizon-stage");
              }}
              type="button"
            >
              <Clock aria-hidden className="h-3.5 w-3.5 text-cyan-700" />
              Today’s River ({ctrl.todayJobs.length})
            </button>

            <button
              className="press-tactile focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-full border border-emerald-200 bg-white/95 px-4 text-xs font-extrabold text-emerald-900 shadow-xs transition hover:bg-emerald-50"
              onClick={() => scrollToSection("ed3-crew-stage")}
              type="button"
            >
              <Users aria-hidden className="h-3.5 w-3.5 text-emerald-600" />
              Crew &amp; Sign-Off ({liveCount} live)
            </button>
          </div>
        </div>
      </section>

      {/* ── Stage 1: Incoming Mail & Decisions ── */}
      <section
        aria-label="Stage 1: Incoming Mail and Decisions"
        className="space-y-3 scroll-mt-6"
        id="ed3-mail-stage"
      >
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-brand-600 text-xs font-extrabold text-white">
            1
          </span>
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-brand-700">
              Stage 1 · Morning Intake
            </p>
            <h2 className="font-display text-lg font-extrabold text-slate-900">
              Incoming Mail &amp; Work-Order Decisions
            </h2>
          </div>
        </div>

        <div className="rounded-[28px] border border-brand-200/75 bg-gradient-to-br from-[#fffdf9] via-white to-brand-50/35 p-4 shadow-sm sm:p-6">
          <WorkOrderDesk view="today" />
        </div>
      </section>

      {/* ── Stage 2: The 7-Day Horizon & Today's Turnovers ── */}
      <section
        aria-label="Stage 2: The 7-Day Horizon and Turnovers"
        className="space-y-4 scroll-mt-6"
        id="ed3-horizon-stage"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-amber-500 text-xs font-extrabold text-white">
              2
            </span>
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-amber-700">
                Stage 2 · Chronological Operations River
              </p>
              <h2 className="font-display text-xl font-extrabold text-slate-900">
                The 7-Day Horizon &amp; {ctrl.selectedDayLabel}’s Turnovers
              </h2>
            </div>
          </div>

          <Link
            className="inline-flex items-center gap-1 text-xs font-extrabold text-brand-700 hover:underline"
            to={`/schedule?on=${ctrl.selectedDayIso}`}
          >
            Open {ctrl.selectedDayLabel} in Dispatch
            <ArrowRight aria-hidden className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* Flowing 7-day selector */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {ctrl.weekDays.map((dayInfo) => {
            const ts = dayInfo.date.getTime();
            const isSelected = sameLocalDay(ts, ctrl.operationsDay);
            const isToday = sameLocalDay(ts, ctrl.todayStart);
            const barWidth = Math.max(
              10,
              Math.round((dayInfo.jobs.length / ctrl.maxJobsInDay) * 100)
            );

            return (
              <button
                key={dayInfo.date.toISOString()}
                aria-pressed={isSelected}
                className={`press-tactile focus-ring flex flex-col justify-between gap-2 rounded-[22px] border p-3 text-left transition ${
                  isSelected
                    ? "border-brand-500 bg-gradient-to-br from-brand-600 to-brand-700 text-white shadow-[0_12px_26px_-12px_rgba(190,24,93,0.65)]"
                    : "border-slate-200/90 bg-white text-slate-800 hover:border-brand-200 hover:bg-brand-50/35"
                }`}
                onClick={() => {
                  ctrl.setOperationsDay(ts);
                  if (ctrl.pulseFilter === "HOLDER") {
                    ctrl.setPulseFilter("ALL");
                  }
                }}
                type="button"
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`text-[11px] font-extrabold uppercase tracking-wider ${
                      isSelected ? "text-brand-100" : "text-slate-500"
                    }`}
                  >
                    {isToday
                      ? "Today"
                      : dayInfo.date.toLocaleDateString(undefined, { weekday: "short" })}
                  </span>
                  <span className="font-display text-base font-extrabold tabular-nums">
                    {dayInfo.date.getDate()}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-extrabold">
                    <span>
                      {dayInfo.jobs.length} job{dayInfo.jobs.length === 1 ? "" : "s"}
                    </span>
                    {dayInfo.b2b > 0 ? (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                          isSelected
                            ? "bg-white/20 text-white"
                            : "bg-rose-100 text-rose-800"
                        }`}
                      >
                        {dayInfo.b2b} B2B
                      </span>
                    ) : null}
                  </div>
                  <div
                    className={`h-1.5 overflow-hidden rounded-full ${
                      isSelected ? "bg-white/25" : "bg-slate-100"
                    }`}
                  >
                    <div
                      className={`h-full rounded-full ${
                        isSelected
                          ? "bg-white"
                          : "bg-gradient-to-r from-brand-400 to-cyan-500"
                      }`}
                      style={{ width: dayInfo.jobs.length > 0 ? `${barWidth}%` : "0%" }}
                    />
                  </div>
                  {dayInfo.held > 0 || dayInfo.unassigned > 0 ? (
                    <p
                      className={`text-[10px] font-bold ${
                        isSelected ? "text-brand-100" : "text-amber-700"
                      }`}
                    >
                      {dayInfo.held > 0 ? `${dayInfo.held} held` : ""}
                      {dayInfo.held > 0 && dayInfo.unassigned > 0 ? " · " : ""}
                      {dayInfo.unassigned > 0 ? `${dayInfo.unassigned} open` : ""}
                    </p>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>

        {/* River Filter Pills */}
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter operations river">
          {pulseFilters.map((tab) => {
            const activeTab = ctrl.pulseFilter === tab.key;
            const count = ctrl.tabCounts[tab.key];
            return (
              <button
                key={tab.key}
                aria-pressed={activeTab}
                className={`press-tactile focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-xs font-extrabold transition ${
                  activeTab
                    ? "border-brand-600 bg-brand-600 text-white shadow-xs"
                    : "border-slate-200 bg-white text-slate-700 hover:border-brand-200 hover:bg-brand-50/40"
                }`}
                onClick={() => ctrl.setPulseFilter(tab.key)}
                type="button"
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] tabular-nums ${
                    activeTab
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Chronological River of Jobs */}
        {ctrl.adminDispatchLoading ? (
          <div className="space-y-3">
            <div className="skeleton h-28 rounded-[26px]" />
            <div className="skeleton h-28 rounded-[26px]" />
          </div>
        ) : ctrl.filteredJobs.length === 0 ? (
          <div className="rounded-[28px] border border-dashed border-brand-200 bg-white/85 p-8 text-center">
            <div className="mx-auto flex justify-center">
              <DazzleButterfly mood="resting" size="md" />
            </div>
            <h3 className="mt-2 font-display text-lg font-extrabold text-slate-900">
              Quiet stretch on the river
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              No turnovers match this filter for{" "}
              {ctrl.pulseFilter === "HOLDER" ? "the 7-day holder queue" : ctrl.selectedDayLabel}.
            </p>
          </div>
        ) : (
          <ol className="relative space-y-3 pl-5 before:absolute before:bottom-4 before:left-[15px] before:top-4 before:w-0.5 before:bg-gradient-to-b before:from-amber-300 before:via-brand-300 before:to-cyan-300 before:content-['']">
            {ctrl.filteredJobs.map((job) => (
              <RiverJobCard
                key={job._id}
                activeStaff={ctrl.activeStaff}
                holderFirst={ctrl.holderFirst}
                isHeld={ctrl.isHeldByHolder(job)}
                onReassign={(nextId) => void ctrl.reassignJob(job, nextId)}
                saving={ctrl.savingAssignJobId === job._id}
                job={job}
              />
            ))}
          </ol>
        )}
      </section>

      {/* ── Stage 3: The Dazzle Crew & Quality Sign-Off ── */}
      <section
        aria-label="Stage 3: The Dazzle Crew and Quality Sign-Off"
        className="space-y-5 scroll-mt-6"
        id="ed3-crew-stage"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-xs font-extrabold text-white">
              3
            </span>
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-emerald-700">
                Stage 3 · People, Sign-Off &amp; Financial Pulse
              </p>
              <h2 className="font-display text-xl font-extrabold text-slate-900">
                The Dazzle Crew &amp; Quality Sign-Off
              </h2>
            </div>
          </div>

          <Link
            className="inline-flex items-center gap-1 text-xs font-extrabold text-brand-700 hover:underline"
            to="/history"
          >
            All completed reviews
            <ArrowRight aria-hidden className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* Crew Portrait Cards */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ctrl.staffWithCounts.map((member) => (
            <div
              key={member._id}
              className="flex items-center justify-between gap-3 rounded-[24px] border border-brand-200/75 bg-gradient-to-br from-[#fffdf9] via-white to-brand-50/40 p-4 shadow-xs"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full font-display text-sm font-extrabold text-white shadow-xs ${
                    member.role === "INSPECTOR"
                      ? "bg-gradient-to-br from-cyan-500 to-teal-600"
                      : "bg-gradient-to-br from-brand-500 to-rose-600"
                  }`}
                >
                  {staffInitials(member.name)}
                </span>
                <div className="min-w-0">
                  <p className="truncate font-display text-sm font-extrabold text-slate-900">
                    {member.name}
                  </p>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {member.role === "INSPECTOR" ? "Inspector" : "Cleaner"}
                  </p>
                </div>
              </div>

              <div className="text-right">
                <p className="font-display text-base font-extrabold text-slate-900 tabular-nums">
                  {member.dayJobCount}{" "}
                  <span className="text-xs font-bold text-slate-500">
                    {member.dayJobCount === 1 ? "job" : "jobs"}
                  </span>
                </p>
                {member.inProgressCount > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-extrabold text-brand-800">
                    <span className="h-1.5 w-1.5 rounded-full bg-brand-600" />
                    {member.inProgressCount} live
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-slate-400">
                    {ctrl.selectedDayLabel}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Live & Completed Checklists Review Stream */}
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Running Checklists */}
          <div className="space-y-3 rounded-[28px] border border-brand-200/75 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-display text-base font-extrabold text-slate-900">
                <Sparkles aria-hidden className="h-4 w-4 text-brand-500" />
                Live Field Checklists ({ctrl.activeInspections?.length ?? 0})
              </h3>
              <Link
                className="text-xs font-extrabold text-brand-700 hover:underline"
                to="/checklists/active"
              >
                View active
              </Link>
            </div>

            {!ctrl.activeInspections ? (
              <div className="skeleton h-20 rounded-2xl" />
            ) : ctrl.activeInspections.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-xs font-semibold text-slate-500">
                No checklists are running in the field right now.
              </p>
            ) : (
              <div className="space-y-2.5">
                {ctrl.activeInspections.map((item) => (
                  <Link
                    key={item._id}
                    className="press-tactile focus-ring flex items-center justify-between gap-3 rounded-2xl border border-brand-100 bg-brand-50/40 p-3.5 transition hover:border-brand-300"
                    to={`/checklists/${item._id}`}
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-extrabold uppercase tracking-wider text-brand-700">
                        {item.type} · Live
                      </p>
                      <p className="truncate font-bold text-slate-900">
                        {item.propertyName}
                      </p>
                      {item.assigneeName ? (
                        <p className="text-xs text-slate-600">{item.assigneeName}</p>
                      ) : null}
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-extrabold text-brand-800 ring-1 ring-brand-200">
                      Inspect
                      <ArrowRight aria-hidden className="h-3.5 w-3.5" />
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Completed Sign-Off Stream */}
          <div className="space-y-3 rounded-[28px] border border-emerald-200/75 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-display text-base font-extrabold text-slate-900">
                <ClipboardCheck aria-hidden className="h-4 w-4 text-emerald-600" />
                Recent Sign-Offs
                {ctrl.awaitingFinance > 0 ? (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-900">
                    {ctrl.awaitingFinance} awaiting finance
                  </span>
                ) : null}
              </h3>
              <Link
                className="text-xs font-extrabold text-emerald-700 hover:underline"
                to="/history"
              >
                Full history
              </Link>
            </div>

            {ctrl.completedStatus === "LoadingFirstPage" ? (
              <div className="skeleton h-24 rounded-2xl" />
            ) : ctrl.recentCompleted.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-xs font-semibold text-slate-500">
                No completed checklists yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {ctrl.recentCompleted.map((item) => {
                  const when = item.completedAt ?? item._creationTime;
                  const crew =
                    item.assigneeNames && item.assigneeNames.length > 0
                      ? item.assigneeNames.map(adminFirstName).join(" + ")
                      : item.assigneeName
                        ? adminFirstName(item.assigneeName)
                        : "Crew";

                  return (
                    <Link
                      key={item._id}
                      className="press-tactile focus-ring flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-[#fffdf9] p-3.5 transition hover:border-emerald-300"
                      to={`/checklists/${item._id}`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-extrabold text-emerald-700">
                            {formatCompletedWhen(when, ctrl.todayStart)}
                          </span>
                          {item.financialApproved ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
                              <CheckCircle2 aria-hidden className="h-3 w-3" />
                              Approved
                            </span>
                          ) : (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-900">
                              Review finance
                            </span>
                          )}
                          {(item.issueCount ?? 0) > 0 ? (
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-extrabold text-rose-800">
                              {item.issueCount} issue{item.issueCount === 1 ? "" : "s"}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate font-bold text-slate-900">
                          {item.propertyName}
                        </p>
                        <p className="text-xs text-slate-500">
                          {item.type} · {crew}
                        </p>
                      </div>
                      <ArrowRight aria-hidden className="h-4 w-4 shrink-0 text-slate-400" />
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* ── Privacy-Shielded Finance & Receivables Card ── */}
        <section
          aria-label="Privacy-shielded finance and receivables"
          className="rounded-[28px] border border-slate-200/90 bg-gradient-to-br from-[#fffdf9] via-white to-cyan-50/45 p-5 shadow-xs sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-cyan-100 text-cyan-800">
                <ShieldCheck aria-hidden className="h-5 w-5" />
              </span>
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-cyan-800">
                  Privacy-Shielded Ledger Pulse
                </p>
                <h3 className="font-display text-lg font-extrabold text-slate-900">
                  Finance &amp; Receivables
                </h3>
              </div>
            </div>

            <button
              className="press-tactile focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-full border border-slate-200 bg-white px-4 text-xs font-extrabold text-slate-800 shadow-xs transition hover:border-brand-200 hover:bg-brand-50/50"
              onClick={() => ctrl.setShowFinanceTotals(!ctrl.showFinanceTotals)}
              type="button"
            >
              {ctrl.showFinanceTotals ? (
                <>
                  <EyeOff aria-hidden className="h-4 w-4 text-brand-600" />
                  Hide Finance Totals
                </>
              ) : (
                <>
                  <Eye aria-hidden className="h-4 w-4 text-cyan-700" />
                  Reveal Finance Totals
                </>
              )}
            </button>
          </div>

          {!ctrl.showFinanceTotals ? (
            <p className="mt-3 rounded-2xl border border-dashed border-slate-200 bg-white/80 px-4 py-3 text-xs font-semibold text-slate-600">
              Financial figures are shielded by default so screens can be shared safely in the field. Tap “Reveal Finance Totals” when you are ready to review revenue, payroll, and receivables.
            </p>
          ) : (
            <div className="animate-fade-in mt-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/60 p-4">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-800">
                    Realized Revenue
                  </p>
                  <p className="mt-1 font-display text-xl font-extrabold text-slate-900 tabular-nums">
                    {formatAdminCurrency(ctrl.financeOverview?.realizedRevenue)}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-emerald-900/80">
                    Forecast: {formatAdminCurrency(ctrl.financeOverview?.forecastRevenue)}
                  </p>
                </div>

                <div className="rounded-2xl border border-amber-200/80 bg-amber-50/60 p-4">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-800">
                    Pending Review
                  </p>
                  <p className="mt-1 font-display text-xl font-extrabold text-slate-900 tabular-nums">
                    {formatAdminCurrency(ctrl.financeOverview?.pendingReviewRevenue)}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-amber-900/80">
                    {ctrl.financeOverview?.pendingReviewCount ?? "…"} completed jobs awaiting review
                  </p>
                </div>

                <div className="rounded-2xl border border-brand-200/80 bg-brand-50/55 p-4">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-brand-800">
                    Approved Payroll
                  </p>
                  <p className="mt-1 font-display text-xl font-extrabold text-slate-900 tabular-nums">
                    {formatAdminCurrency(ctrl.financeOverview?.approvedPayroll)}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-brand-900/80">
                    Approved for payroll, not a payout record
                  </p>
                </div>

                <div className="rounded-2xl border border-cyan-200/80 bg-cyan-50/60 p-4">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-cyan-800">
                    Open Receivables
                  </p>
                  <p className="mt-1 font-display text-xl font-extrabold text-slate-900 tabular-nums">
                    {formatAdminCurrency(ctrl.invoiceSummary?.outstandingAmount)}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-cyan-900/85">
                    {ctrl.invoiceSummary?.openCount ?? "…"} OPEN (issued &amp; awaiting payment — nothing is emailed from here)
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-semibold">
                  <span>
                    Gross Margin:{" "}
                    <strong className="text-slate-900">
                      {formatAdminCurrency(ctrl.financeOverview?.grossMargin)}
                    </strong>
                  </span>
                  <span>
                    Paid This Month:{" "}
                    <strong className="text-emerald-700">
                      {formatAdminCurrency(ctrl.invoiceSummary?.paidThisMonthAmount)}
                    </strong>
                  </span>
                  <span>
                    Overdue:{" "}
                    <strong className="text-rose-700">
                      {formatAdminCurrency(ctrl.invoiceSummary?.overdueAmount)} (
                      {ctrl.invoiceSummary?.overdueCount ?? 0})
                    </strong>
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Link
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-3.5 font-extrabold text-brand-800 hover:bg-brand-100"
                    to="/finance"
                  >
                    <DollarSign aria-hidden className="h-3.5 w-3.5" />
                    Finance Desk
                  </Link>
                  <Link
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-cyan-200 bg-cyan-50 px-3.5 font-extrabold text-cyan-900 hover:bg-cyan-100"
                    to="/invoices"
                  >
                    <FileText aria-hidden className="h-3.5 w-3.5" />
                    Invoices
                  </Link>
                </div>
              </div>
            </div>
          )}
        </section>
      </section>
    </div>
  );
}

function RiverJobCard({
  job,
  activeStaff,
  holderFirst,
  isHeld,
  saving,
  onReassign,
}: {
  job: AdminDispatchJob;
  activeStaff: ReturnType<typeof useAdminTodayController>["activeStaff"];
  holderFirst: string;
  isHeld: boolean;
  saving: boolean;
  onReassign: (nextAssigneeId: string) => void;
}) {
  const requiredRole = eligibleRoleForJob(job);
  const eligibleStaff = requiredRole
    ? activeStaff.filter((m) => m.role === requiredRole)
    : activeStaff;
  const assigneeIds = getJobAssigneeIds(job);
  const currentAssigneeId = assigneeIds[0] ?? "";
  const unassigned = isUnassignedActiveJob(job);
  const assigneeLabel = formatJobAssigneeLabel(job);
  const openDispatch = isOpenDispatchWork(job);
  const canInlineReassign = openDispatch && assigneeIds.length <= 1;
  const hasCurrentAssigneeInOptions =
    !currentAssigneeId || eligibleStaff.some((member) => member._id === currentAssigneeId);

  return (
    <li className="relative pl-5">
      <span
        aria-hidden="true"
        className={`absolute -left-[5px] top-5 flex h-7 w-7 items-center justify-center rounded-full border-2 shadow-xs ${
          job.status === "COMPLETED"
            ? "border-emerald-500 bg-emerald-500 text-white"
            : job.status === "IN_PROGRESS"
              ? "border-brand-500 bg-brand-500 text-white"
              : job.status === "BLOCKED"
                ? "border-rose-500 bg-rose-50 text-rose-700"
                : isHeld
                  ? "border-amber-500 bg-amber-100 text-amber-900"
                  : "border-cyan-400 bg-white text-cyan-700"
        }`}
      >
        {job.status === "COMPLETED" ? (
          <CheckCircle2 className="h-4 w-4" />
        ) : job.status === "BLOCKED" ? (
          <AlertTriangle className="h-3.5 w-3.5" />
        ) : (
          <span className="h-2.5 w-2.5 rounded-full bg-current" />
        )}
      </span>

      <article
        className={`rounded-[26px] border p-4 transition sm:p-5 ${
          job.isBackToBack
            ? "b2b-card-accent border-rose-200 bg-white shadow-xs"
            : job.status === "COMPLETED"
              ? "border-emerald-200/80 bg-gradient-to-r from-emerald-50/55 via-white to-white"
              : isHeld
                ? "border-amber-200 bg-gradient-to-r from-amber-50/50 via-white to-white shadow-xs"
                : "border-slate-200/90 bg-white shadow-xs"
        }`}
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold text-brand-700">
                {formatAdminTime(job.scheduledStart)} – {formatAdminTime(job.scheduledEnd)}
              </span>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${jobStatusTone(job.status)}`}
              >
                {formatStatusName(job.status)}
              </span>
              {job.isBackToBack ? (
                <span className="b2b-badge">
                  B2B
                  {job.arrivalDeadline
                    ? ` · Guest ${formatAdminTime(job.arrivalDeadline)}`
                    : ""}
                </span>
              ) : null}
              {isHeld ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100/90 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-950">
                  <UserCheck aria-hidden className="h-3 w-3" />
                  Held by {holderFirst}
                </span>
              ) : null}
              {unassigned ? (
                <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-extrabold text-rose-800">
                  Unassigned
                </span>
              ) : null}
            </div>

            <h3 className="font-display text-lg font-extrabold text-slate-900">
              {job.propertyName}
            </h3>
            <p className="text-xs font-medium text-slate-500">
              {job.propertyAddress} · {job.jobType}
              {assigneeLabel ? ` · Crew: ${assigneeLabel}` : ""}
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {!openDispatch ? (
              <span className="text-xs font-semibold text-slate-600">
                {assigneeLabel || "Unassigned"}
              </span>
            ) : assigneeIds.length > 1 ? (
              <Link
                to={buildAdminJobDestination(job)}
                className="text-xs font-bold text-brand-700 hover:underline"
              >
                {formatJobAssigneeLabel(job)} · edit crew
              </Link>
            ) : canInlineReassign ? (
              <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                <span className="sr-only">Assign crew for {job.propertyName}</span>
                <select
                  aria-label={`Assign crew for ${job.propertyName}`}
                  className="input min-w-[185px] rounded-full py-2 text-xs font-bold text-slate-800"
                  disabled={saving}
                  onChange={(e) => onReassign(e.target.value)}
                  value={currentAssigneeId}
                >
                  <option value="">
                    {saving ? "Saving…" : "Unassigned"}
                  </option>
                  {currentAssigneeId && !hasCurrentAssigneeInOptions ? (
                    <option value={currentAssigneeId}>
                      {job.assigneeName ?? "Current assignee"}
                    </option>
                  ) : null}
                  {eligibleStaff.map((member) => (
                    <option key={member._id} value={member._id}>
                      {member.name} ({member.role === "INSPECTOR" ? "Inspector" : "Cleaner"})
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <Link
              className="press-tactile focus-ring inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-brand-200 bg-brand-50/70 px-4 text-xs font-extrabold text-brand-800 transition hover:bg-brand-100"
              to={buildAdminJobDestination(job)}
            >
              {getAdminJobActionLabel(job)}
              <ArrowRight aria-hidden className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </article>
    </li>
  );
}
