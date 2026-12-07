import { useEffect, useState } from "react";
import { Activity, ArrowRight, CalendarDays, ClipboardCheck, Gauge, Inbox, LoaderCircle, LockKeyhole, MapPin, Play, ShieldCheck, UsersRound, Zap } from "lucide-react";
import { Link } from "react-router-dom";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { WorkOrderDesk } from "@/components/WorkOrderDesk";
import type { ActiveInspectionSummary, AdminDispatchJob, PulseFilter } from "@/editions/shared/types";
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
  isOpenDispatchWork,
  sameLocalDay,
  staffInitials,
  useAdminTodayController,
} from "@/editions/shared/useAdminTodayController";
import { formatWorkerStatus, guestArrivalFor } from "@/editions/shared/useWorkerDashboardController";

type Controller = ReturnType<typeof useAdminTodayController>;

const panel = "min-w-0 rounded-[26px] border border-slate-200 bg-white p-4 shadow-sm sm:p-5";
const overline = "text-[11px] font-extrabold uppercase tracking-[0.18em]";
const tabClass = "focus-ring press-tactile inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-extrabold";
const statusTone = {
  SCHEDULED: "pill-badge neutral",
  IN_PROGRESS: "pill-badge accent",
  COMPLETED: "pill-badge success",
  CANCELLED: "pill-badge neutral",
  BLOCKED: "pill-badge danger",
};
type ReviewScope = "completed" | "active";

function CapacityBento({ ctrl }: { ctrl: Controller }) {
  const selected = ctrl.weekDays.find((item) => sameLocalDay(item.date.getTime(), ctrl.operationsDay));
  return (
    <aside className="min-w-0 space-y-3 sm:space-y-4" aria-label="Capacity and crew">
      <section className={`${panel} bg-linear-to-br from-white to-accent-50`} aria-labelledby="edition2-capacity-title">
        <p className={`${overline} text-cyan-800`}>7-day load</p>
        <h3 className="mt-1 font-display text-lg font-extrabold text-slate-950" id="edition2-capacity-title">Capacity heatmap</h3>
        <p className="mt-1 text-sm text-slate-600">Darker tiles carry more jobs. Select a day to filter dispatch.</p>
        {/* One glanceable row of 7 on phones: ~40px tiles at 360px, so padding and type stay tight. */}
        <div aria-label="Pick a dispatch day" className="mt-3 grid grid-cols-7 gap-1 sm:gap-1.5 lg:grid-cols-4 xl:grid-cols-7" role="group">
          {ctrl.weekDays.map(({ date, jobs, unassigned, held, b2b }, index) => {
            const chosen = sameLocalDay(ctrl.operationsDay, date.getTime());
            const weight = jobs.length / ctrl.maxJobsInDay;
            const heat = weight >= 0.75 ? "border-cyan-800 bg-cyan-900 text-white" : weight >= 0.5 ? "border-cyan-600 bg-cyan-700 text-white" : jobs.length ? "border-cyan-200 bg-cyan-100 text-cyan-950" : "border-slate-200 bg-white text-slate-700";
            return (
              <button
                aria-label={`${date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}: ${jobs.length} jobs, ${unassigned} unassigned, ${held} held, ${b2b} back-to-back`}
                aria-pressed={chosen}
                className={`focus-ring press-tactile min-h-[72px] min-w-0 rounded-lg border px-0.5 py-2 text-center sm:rounded-xl sm:px-1 sm:py-1.5 ${heat} ${chosen ? "ring-2 ring-brand-600 ring-offset-1" : "hover:ring-1 hover:ring-cyan-700"}`}
                key={date.toISOString()}
                onClick={() => {
                  ctrl.setOperationsDay(date.getTime());
                  if (ctrl.pulseFilter === "HOLDER") ctrl.setPulseFilter("ALL");
                }}
                type="button"
              >
                <span className="block text-[9px] font-extrabold uppercase leading-tight tracking-tight min-[380px]:text-[10px] sm:tracking-normal">{index === 0 ? "Today" : date.toLocaleDateString(undefined, { weekday: "short" })}</span>
                <span className="block font-display text-base font-extrabold tabular-nums sm:text-lg">{ctrl.adminDispatchLoading ? "—" : jobs.length}</span>
                <span className="block text-[9px] font-bold tabular-nums leading-tight min-[380px]:text-[10px]">{date.getMonth() + 1}/{date.getDate()}</span>
              </button>
            );
          })}
        </div>
        {selected && !ctrl.adminDispatchLoading && (
          <div className="mt-3 flex flex-wrap gap-1.5" aria-label={`${ctrl.selectedDayLabel} dispatch highlights`}>
            <span className="pill-badge warn">{selected.unassigned} unassigned</span>
            <span className="pill-badge neutral">{selected.held} held</span>
            <span className="pill-badge accent">{selected.b2b} B2B</span>
          </div>
        )}
      </section>
      <section className={panel} aria-labelledby="edition2-crew-title">
        <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className={`${overline} text-brand-700`}>Crew board · {ctrl.selectedDayLabel}</p><h3 className="mt-1 font-display text-lg font-extrabold text-slate-950" id="edition2-crew-title">Crew availability</h3></div><UsersRound aria-hidden className="mt-1 size-5 shrink-0 text-brand-700" /></div>
        <p className="mt-1 text-sm text-slate-600">Assignment counts, not shift availability.</p>
        {ctrl.allStaff === undefined || ctrl.adminDispatchLoading ? <p className="mt-3 text-sm text-slate-600" role="status">Loading crew board…</p> : ctrl.staffWithCounts.length ? (
          <ul className="mt-3 grid grid-cols-1 gap-1.5">
            {ctrl.staffWithCounts.map((member) => <li className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-slate-50 p-2" key={member._id}>
              <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-100 text-xs font-extrabold text-brand-900">{staffInitials(member.name)}</span>
              <span className="break-words text-sm font-extrabold leading-tight text-slate-950">{member.name}<span className="mt-0.5 block text-xs font-semibold text-slate-600">{member.role === "INSPECTOR" ? "Inspector" : "Cleaner"}</span></span>
              <span className="text-right text-xs font-extrabold tabular-nums text-slate-700">{member.dayJobCount ? `${member.dayJobCount} assigned` : "No stops"}{member.inProgressCount > 0 && <span className="block text-cyan-800">{member.inProgressCount} live</span>}</span>
            </li>)}
          </ul>
        ) : <p className="mt-3 text-sm text-slate-600">No active crew members.</p>}
      </section>
    </aside>
  );
}

function InlineAssignment({ ctrl, job }: { ctrl: Controller; job: AdminDispatchJob }) {
  const ids = getJobAssigneeIds(job);
  const assignee = formatJobAssigneeLabel(job);
  if (!isOpenDispatchWork(job) || ids.length > 1) return <p className="break-words text-sm font-semibold text-slate-700">{assignee || "Unassigned"}{ids.length > 1 ? " · Crew" : ""}</p>;

  const current = ids[0] ?? "";
  const role = eligibleRoleForJob(job);
  const options = ctrl.activeStaff.filter((member) => !role || member.role === role);
  const currentMissing = current !== "" && !options.some((member) => member._id === current);
  const saving = ctrl.savingAssignJobId === job._id;
  return (
    <label className="block w-full min-w-0">
      <span className="mb-1 block text-xs font-extrabold text-slate-700">{saving ? "Saving assignment…" : "Assign crew"}<span className="sr-only"> for {job.propertyName}</span></span>
      <select aria-busy={saving} className={`focus-ring min-h-12 w-full min-w-0 max-w-full truncate rounded-xl border px-2.5 text-sm font-extrabold sm:min-h-11 disabled:opacity-65 ${current ? "border-slate-300 bg-white text-slate-900" : "border-amber-300 bg-amber-50 text-amber-950"}`} disabled={ctrl.savingAssignJobId !== null || ctrl.allStaff === undefined} onChange={(event) => void ctrl.reassignJob(job, event.target.value)} value={current}>
        <option value="">Unassigned</option>
        {currentMissing && <option disabled value={current}>{job.assigneeNames?.[0] ?? job.assigneeName ?? "Current assignee"}</option>}
        {options.map((member) => <option key={member._id} value={member._id}>{member.name}</option>)}
      </select>
    </label>
  );
}

function TurnoverPill({ job, now }: { job: AdminDispatchJob; now: number }) {
  const deadline = guestArrivalFor(job);
  const minutes = Math.ceil((deadline - now) / 60_000);
  const timeLeft = minutes >= 1_440 ? `${Math.floor(minutes / 1_440)}d ${Math.floor(minutes % 1_440 / 60)}h left` : minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m left` : minutes > 0 ? `${minutes}m left` : "Arrival time passed";
  return <span className={minutes <= 0 ? "pill-badge danger" : "pill-badge warn"}><Zap aria-hidden className="size-3" /> B2B · {formatAdminTime(deadline)} · {timeLeft}</span>;
}

const dispatchFilters: PulseFilter[] = ["ALL", "HOLDER", "NEEDS_DISPATCH", "ACTIVE", "COMPLETED"];

function JobChecklistAction({ ctrl, job }: { ctrl: Controller; job: AdminDispatchJob }) {
  const action = getJobChecklistCardAction(job);
  if (action === "resume") {
    return <Link className={`${tabClass} w-full justify-between border-brand-200 bg-brand-50 text-brand-900 hover:bg-brand-100`} to={`/checklists/${job.linkedInspectionId}`}><span className="inline-flex min-w-0 items-center gap-2"><ClipboardCheck aria-hidden className="size-4 shrink-0" /> Live checklist</span><ArrowRight aria-hidden className="size-4 shrink-0" /></Link>;
  }
  if (action !== "start") return null;
  const starting = ctrl.startingChecklistJobId === job._id;
  return (
    <button aria-label={`Start checklist: ${job.propertyName}`} className={`${tabClass} w-full justify-between border-brand-800 bg-brand-800 text-white hover:bg-brand-900 disabled:opacity-70`} disabled={starting} onClick={() => void ctrl.startJobChecklist(job)} type="button">
      <span className="inline-flex min-w-0 items-center gap-2">{starting ? <LoaderCircle aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" /> : <Play aria-hidden className="size-4 shrink-0" />} {starting ? "Starting…" : "Start Checklist"}</span>
      <ArrowRight aria-hidden className="size-4 shrink-0" />
    </button>
  );
}

function DispatchMatrix({ ctrl }: { ctrl: Controller }) {
  const [now, setNow] = useState(Date.now);
  const hasTurnovers = ctrl.filteredJobs.some((job) => job.isBackToBack && job.status !== "COMPLETED");
  useEffect(() => {
    if (!hasTurnovers) return;
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(interval);
  }, [hasTurnovers]);
  const filterLabels: Record<PulseFilter, string> = { ALL: "All", HOLDER: `${ctrl.holderFirst} queue`, NEEDS_DISPATCH: "Needs dispatch", ACTIVE: "Active", COMPLETED: "Completed" };

  return (
    <section aria-labelledby="edition2-dispatch-title" className={`${panel} scroll-mt-24 bg-linear-to-br from-white via-white to-brand-50/60`} id="edition2-dispatch">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><p className={`${overline} text-brand-700`}>02 / Assign &amp; track</p><h2 className="mt-1 font-display text-xl font-extrabold text-slate-950" id="edition2-dispatch-title">Live dispatch matrix</h2><p className="mt-1 text-sm text-slate-600">{ctrl.pulseFilter === "HOLDER" ? `${ctrl.holderName}’s open queue across the next seven days` : `${ctrl.selectedDayLabel} · scheduled operations`}</p></div>
        <Link className={`${tabClass} border-brand-200 bg-brand-50 text-brand-900 hover:bg-brand-100`} to={`/schedule?on=${ctrl.selectedDayIso}`}><CalendarDays aria-hidden className="size-4" /> Full schedule</Link>
      </div>
      {/* Phones: one swipeable row of filters instead of three wrapped rows. */}
      <div aria-label="Filter dispatch jobs" className="scrollbar-none -mx-1 mb-4 mt-3 flex snap-x gap-2 overflow-x-auto overscroll-x-contain px-1 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0" role="group">
        {dispatchFilters.map((filter) => (
          <button aria-pressed={ctrl.pulseFilter === filter} className={`${tabClass} shrink-0 snap-start whitespace-nowrap ${ctrl.pulseFilter === filter ? "border-cyan-800 bg-cyan-900 text-white" : "border-slate-200 bg-white text-slate-800 hover:border-cyan-500"}`} key={filter} onClick={() => ctrl.setPulseFilter(filter)} type="button">{filterLabels[filter]} <span className={`rounded-md px-1.5 py-0.5 text-xs tabular-nums ${ctrl.pulseFilter === filter ? "bg-white/20" : "bg-slate-100"}`}>{ctrl.adminDispatchLoading ? "—" : ctrl.tabCounts[filter]}</span></button>
        ))}
      </div>
      {ctrl.adminDispatchLoading ? <p className="rounded-2xl bg-slate-100 p-4 text-sm text-slate-700" role="status">Loading dispatch jobs…</p> : ctrl.filteredJobs.length ? (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {ctrl.filteredJobs.map((job) => (
            <article className={`flex min-w-0 flex-col justify-between gap-3 rounded-2xl border bg-white p-3 shadow-sm ${isJobNeedingDispatch(job) ? "border-amber-300" : job.status === "COMPLETED" ? "border-emerald-200" : "border-cyan-200"}`} key={job._id}>
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={statusTone[job.status]}>{formatWorkerStatus(job.status)}</span>
                  {ctrl.isHeldByHolder(job) && isOpenDispatchWork(job) && <span className="pill-badge">{ctrl.holderFirst} holder</span>}
                  {job.priority === "URGENT" && <span className="pill-badge danger">Urgent</span>}
                  {job.isBackToBack && job.status !== "COMPLETED" && <TurnoverPill job={job} now={now} />}
                </div>
                <h3 className="break-words font-display text-base font-extrabold text-slate-950">{job.propertyName}</h3>
                <p className="break-words text-xs font-extrabold text-slate-700">{!sameLocalDay(ctrl.operationsDay, job.scheduledStart) && `${new Date(job.scheduledStart).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · `}{formatAdminTime(job.scheduledStart)}–{formatAdminTime(job.scheduledEnd)} · {job.jobType.toLowerCase().replaceAll("_", " ")}</p>
                {job.propertyAddress && <p className="flex items-start gap-1.5 text-xs font-semibold text-slate-600"><MapPin aria-hidden className="mt-0.5 size-3.5 shrink-0 text-cyan-800" /><span className="break-words">{job.propertyAddress}</span></p>}
              </div>
              <div className="flex flex-col items-stretch gap-2 border-t border-slate-100 pt-2">
                <InlineAssignment ctrl={ctrl} job={job} />
                <JobChecklistAction ctrl={ctrl} job={job} />
                <Link className={`${tabClass} w-full justify-between border-cyan-200 bg-accent-50 text-cyan-900 hover:bg-accent-100`} to={buildAdminJobDestination(job)}>{getAdminJobActionLabel(job)}<ArrowRight aria-hidden className="size-4 shrink-0" /></Link>
              </div>
            </article>
          ))}
        </div>
      ) : <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-600">No jobs match this view.</p>}
    </section>
  );
}

function ReviewDock({ ctrl, scope, setScope }: { ctrl: Controller; scope: ReviewScope; setScope: (value: ReviewScope) => void }) {
  const running = ctrl.activeInspections?.filter((item) => item.status === "IN_PROGRESS");
  const reviewLink = (row: { _id: string; propertyName: string; detail: string; badge: string; tone: string }) => (
    <Link className="focus-ring press-tactile flex min-h-[62px] flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 hover:border-brand-300 hover:bg-brand-50" key={row._id} to={`/checklists/${row._id}`}>
      <span className="min-w-0 flex-1"><span className="block break-words text-sm font-extrabold text-slate-950">{row.propertyName}</span><span className="block break-words text-xs font-semibold text-slate-600">{row.detail}</span></span>
      <span className={`shrink-0 ${row.tone}`}>{row.badge}</span><ArrowRight aria-hidden className="size-4 shrink-0 text-brand-700" />
    </Link>
  );
  return (
    <section aria-labelledby="edition2-quality-title" className={panel}>
      <p className={`${overline} text-brand-700`}>03 / Inspection quality</p>
      <h2 className="mt-1 font-display text-xl font-extrabold text-slate-950" id="edition2-quality-title">Checklist review dock</h2>
      <div aria-label="Review checklist status" className="my-3 flex flex-wrap gap-2" role="group">
        {(["completed", "active"] as const).map((name) => <button aria-pressed={scope === name} className={`${tabClass} capitalize ${scope === name ? "border-brand-800 bg-brand-800 text-white" : "border-slate-200 bg-white text-slate-800 hover:bg-brand-50"}`} key={name} onClick={() => setScope(name)} type="button">{name}</button>)}
      </div>
      <div className="grid grid-cols-1 gap-2">
        {scope === "completed" ? (
          ctrl.completedStatus === "LoadingFirstPage" ? <p className="text-sm text-slate-600" role="status">Loading completed checklists…</p> : ctrl.recentCompleted.length ? ctrl.recentCompleted.map((item) => reviewLink({ _id: item._id, propertyName: item.propertyName, detail: [formatCompletedWhen(item.completedAt ?? item._creationTime, ctrl.todayStart), item.type === "INSPECTION" ? "Inspection" : "Clean", formatJobAssigneeLabel(item)].filter(Boolean).join(" · "), badge: item.issueCount ? `${item.issueCount} ${item.issueCount === 1 ? "issue" : "issues"}` : "Complete", tone: item.issueCount ? "pill-badge warn" : "pill-badge success" })) : <p className="text-sm text-slate-600">No completed checklists yet.</p>
        ) : running === undefined ? <p className="text-sm text-slate-600" role="status">Loading live checklists…</p> : running.length ? running.slice(0, 6).map((item) => reviewLink({ _id: item._id, propertyName: item.propertyName, detail: [item.type === "INSPECTION" ? "Inspection" : "Clean", item.assigneeName].filter(Boolean).join(" · "), badge: "Live", tone: "pill-badge accent" })) : <p className="text-sm text-slate-600">No active checklists right now.</p>}
      </div>
      <Link className={`${tabClass} mt-3 border-brand-200 bg-brand-50 text-brand-900 hover:bg-brand-100`} to={scope === "completed" ? "/history" : "/checklists/active"}>{scope === "completed" ? "Open checklist history" : "All active checklists"} <ArrowRight aria-hidden className="size-4" /></Link>
    </section>
  );
}

function FinanceBento({ ctrl }: { ctrl: Controller }) {
  const displayAmount = (amount?: number) => amount === undefined ? "Loading…" : formatAdminCurrency(amount);
  const totals = [
    ["Realized revenue", ctrl.financeOverview?.realizedRevenue],
    ["Approved payroll", ctrl.financeOverview?.approvedPayroll],
    ["Outstanding invoices", ctrl.invoiceSummary?.outstandingAmount],
    ["Overdue invoices", ctrl.invoiceSummary?.overdueAmount],
  ] as const;
  return (
    <section aria-labelledby="edition2-finance-title" className={`${panel} bg-linear-to-br from-emerald-50 via-white to-accent-50`}>
      <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className={`${overline} text-emerald-900`}>Private by default</p><h2 className="mt-1 font-display text-xl font-extrabold text-slate-950" id="edition2-finance-title">Finance &amp; invoices</h2></div><span className="shrink-0 rounded-xl bg-emerald-100 p-2.5 text-emerald-900"><LockKeyhole aria-hidden className="size-5" /></span></div>
      <button aria-expanded={ctrl.showFinanceTotals} aria-controls="edition2-finance-totals" className={`${tabClass} mt-3 w-full border-emerald-200 bg-white text-emerald-900 hover:bg-emerald-100 sm:w-auto`} onClick={() => ctrl.setShowFinanceTotals((visible) => !visible)} type="button"><ShieldCheck aria-hidden className="size-4" />{ctrl.showFinanceTotals ? "Hide financial totals" : "Reveal financial totals"}</button>
      <div className="mt-3" id="edition2-finance-totals">
        {ctrl.showFinanceTotals ? (
          <dl className="grid grid-cols-2 gap-2">
            {totals.map(([label, value]) => <div className="min-w-0 rounded-xl border border-emerald-200 bg-white p-2.5 sm:p-3" key={label}><dt className="break-words text-xs font-extrabold leading-tight text-emerald-900">{label}</dt><dd className="mt-1 break-words font-display text-sm font-extrabold tabular-nums text-slate-950 sm:text-base">{displayAmount(value)}</dd></div>)}
          </dl>
        ) : <p className="rounded-xl border border-dashed border-emerald-300 bg-white/80 p-3 text-sm font-semibold text-slate-700">Amounts stay hidden until you choose to reveal them.</p>}
      </div>
      <div className="mt-3 space-y-2 text-sm text-slate-700">
        <p><strong className="text-slate-950">Approved payroll</strong> means approved for payroll, not a payout record.</p>
        <p><strong className="text-slate-950">OPEN</strong> means issued and awaiting payment. Payments apply to the linked invoice, which may cover several jobs. Nothing is emailed from here.</p>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link className={`${tabClass} border-emerald-200 bg-white text-emerald-900 hover:bg-emerald-100`} to="/finance">Finance <ArrowRight aria-hidden className="size-4" /></Link>
        <Link className={`${tabClass} border-emerald-200 bg-white text-emerald-900 hover:bg-emerald-100`} to="/invoices">Invoices <ArrowRight aria-hidden className="size-4" /></Link>
      </div>
    </section>
  );
}

export function Edition2AdminTodayView({ active, userName }: { active?: ActiveInspectionSummary[]; userName?: string }) {
  const ctrl = useAdminTodayController(active);
  const [reviewScope, setReviewScope] = useState<ReviewScope>("completed");
  const name = userName?.trim();
  const liveCleans = ctrl.activeInspections?.filter((item) => item.type === "CLEANING" && item.status === "IN_PROGRESS").length;
  const additionalUrgent = ctrl.todayJobs.filter((job) => job.priority === "URGENT" && !job.isBackToBack && !isJobNeedingDispatch(job) && job.status !== "COMPLETED").length;
  const urgentCount = ctrl.urgentTodayCount + additionalUrgent;
  const openFilter = (filter: PulseFilter) => {
    ctrl.setOperationsDay(ctrl.todayStart);
    ctrl.setPulseFilter(filter);
  };
  const kpis = [
    { label: "Actionable intake", value: ctrl.decisionsCount, note: "Awaiting a decision", icon: Inbox, href: "#edition2-intake" },
    { label: `${ctrl.holderFirst} queue`, value: ctrl.adminDispatchLoading ? undefined : ctrl.holderQueue.length, note: "Open held jobs · 7 days", icon: UsersRound, href: "#edition2-dispatch", onClick: () => openFilter("HOLDER") },
    { label: "Urgent / B2B", value: ctrl.adminDispatchLoading ? undefined : urgentCount, note: "Turnovers and urgent stops today", icon: Zap, href: "#edition2-dispatch", onClick: () => openFilter("ALL") },
    { label: "Live cleans", value: liveCleans, note: "Cleaning checklists running", icon: Activity, href: "#edition2-quality", onClick: () => setReviewScope("active") },
  ];
  return (
    <div className="mx-auto min-w-0 max-w-7xl space-y-3 font-body sm:space-y-4">
      <header className="relative isolate overflow-hidden rounded-[26px] bg-slate-950 bg-[radial-gradient(ellipse_at_100%_0%,#155e75_0%,transparent_60%),radial-gradient(ellipse_at_0%_100%,#831843_0%,transparent_62%)] p-4 text-white shadow-lg sm:p-6">
        <div aria-hidden className="pointer-events-none absolute -right-20 -top-20 -z-10 size-64 rotate-12 rounded-[3rem] border border-accent-200/25 ring-16 ring-accent-100/5" />
        <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-3">
          <div className="min-w-0 flex-1"><p className={`${overline} text-accent-100`}>Edition 02 / Dazzle operations</p><h1 className="mt-1 break-words font-display text-2xl font-extrabold leading-tight sm:text-3xl">Today’s command deck</h1><p className="mt-1 text-sm font-semibold text-slate-200">{ctrl.greeting}{name ? `, ${adminFirstName(name)}` : ""} · {ctrl.todayDate.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</p></div>
          <DazzleButterfly interactive celebrateKey={ctrl.celebration?.seq} whisper={ctrl.celebration?.message} size="md" />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
          {kpis.map(({ label, value, note, icon: Icon, href, onClick }) => (
            <a className="focus-ring press-tactile min-w-0 rounded-2xl border border-white/20 bg-white/10 p-2.5 hover:bg-white/20 sm:p-3" href={href} key={label} onClick={onClick}>
              <span className="flex items-start justify-between gap-1.5"><span className="break-words text-[11px] font-extrabold uppercase tracking-wide text-accent-100">{label}</span><Icon aria-hidden className="size-4 shrink-0 text-brand-200" /></span>
              <span className="mt-1 block font-display text-xl font-extrabold tabular-nums sm:text-2xl">{value ?? "—"}</span><span className="mt-0.5 block break-words text-xs font-semibold leading-snug text-slate-200">{note}</span>
            </a>
          ))}
        </div>
        <nav aria-label="Operations shortcuts" className="mt-3 flex flex-wrap gap-2">
          <Link className={`${tabClass} border-white/25 bg-white/10 text-white hover:bg-white/20`} to="/admin/inbox"><Inbox aria-hidden className="size-4" /> Inbox</Link>
          <a className={`${tabClass} border-white/25 bg-white/10 text-white hover:bg-white/20`} href="#edition2-dispatch"><Gauge aria-hidden className="size-4" /> Dispatch</a>
          <a className={`${tabClass} border-white/25 bg-white/10 text-white hover:bg-white/20`} href="#edition2-quality"><ClipboardCheck aria-hidden className="size-4" /> Quality &amp; finance</a>
        </nav>
      </header>
      <div className="grid scroll-mt-24 grid-cols-1 items-start gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]" id="edition2-intake">
        <section className={panel} aria-labelledby="edition2-intake-title">
          <p className={`${overline} text-cyan-800`}>01 / Intake &amp; capacity</p>
          <h2 className="mb-3 mt-1 font-display text-xl font-extrabold text-slate-950" id="edition2-intake-title">Work order desk</h2>
          <WorkOrderDesk view="today" />
        </section>
        <CapacityBento ctrl={ctrl} />
      </div>
      <DispatchMatrix ctrl={ctrl} />
      <div className="grid scroll-mt-24 grid-cols-1 items-start gap-3 sm:gap-4 lg:grid-cols-2" id="edition2-quality">
        <ReviewDock ctrl={ctrl} scope={reviewScope} setScope={setReviewScope} />
        <FinanceBento ctrl={ctrl} />
      </div>
    </div>
  );
}
