import { useEffect, useMemo, useState } from "react";
import { ArrowDownRight, ArrowRight, CalendarDays, Check, ChevronDown, ClipboardCheck, Clock3, KeyRound, LoaderCircle, MapPin, Play, Search, Timer } from "lucide-react";
import { Link } from "react-router-dom";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { OfflineQueuePanel } from "@/components/OfflineQueuePanel";
import {
  EntryCodeControl,
  JobQuickActions,
  NavigateLink,
  useEntryAccess,
  useEntryReveal,
} from "@/components/JobQuickActions";
import { redactEntryCodes } from "@/lib/entryAccess";
import type { ActiveInspectionSummary, WorkerScheduleJob } from "@/editions/shared/types";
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
  useWorkerDashboardController,
} from "@/editions/shared/useWorkerDashboardController";

type Controller = ReturnType<typeof useWorkerDashboardController>;

const panel = "min-w-0 rounded-[26px] border border-slate-200 bg-white p-4 shadow-sm sm:p-5";
const overline = "text-[11px] font-extrabold uppercase tracking-[0.19em]";
const chipLink = "focus-ring press-tactile inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-extrabold";

function TurnoverClock({ job }: { job: WorkerScheduleJob }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(interval);
  }, []);
  const deadline = guestArrivalFor(job);
  const minutes = Math.ceil((deadline - now) / 60_000);
  const remaining = minutes >= 1_440
    ? `${Math.floor(minutes / 1_440)}d ${Math.floor(minutes % 1_440 / 60)}h left`
    : minutes >= 60
      ? `${Math.floor(minutes / 60)}h ${minutes % 60}m left`
      : minutes > 0 ? `${minutes}m left` : "Arrival time passed";
  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-extrabold ${minutes <= 0 ? "bg-rose-100 text-rose-900" : "bg-amber-100 text-amber-900"}`}>
      <Timer aria-hidden className="size-4 shrink-0" /> B2B · Guests {formatWorkerTime(deadline)} · {remaining}
    </span>
  );
}

function LaunchChecklist({ ctrl, job, onDark = false }: { ctrl: Controller; job: WorkerScheduleJob; onDark?: boolean }) {
  const queued = !job.linkedInspectionId && ctrl.queuedChecklistByJobId.has(job._id);
  const starting = ctrl.startingJobId === job._id;
  const eligible = canLaunchJobChecklist(job, { isAdmin: ctrl.isAdmin });
  if (!eligible && !queued) {
    return (
      <p className={`rounded-xl px-3.5 py-3 text-sm font-semibold ${onDark ? "bg-white/10 text-slate-100" : "bg-slate-100 text-slate-700"}`}>
        {job.status === "COMPLETED" ? "This stop is complete." : job.checklistStartBlockReason ?? (job.checklistType ? "This checklist isn’t ready to start yet." : "No checklist required for this stop.")}
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <button
        className={`focus-ring press-tactile flex min-h-[60px] w-full items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-left font-display text-base font-extrabold shadow-sm disabled:cursor-not-allowed disabled:opacity-70 ${onDark ? "bg-linear-to-r from-brand-100 to-accent-100 text-slate-950 hover:from-white hover:to-accent-50" : "bg-linear-to-r from-brand-800 to-brand-700 text-white hover:from-brand-900 hover:to-brand-800"}`}
        disabled={queued || ctrl.startingJobId !== null}
        onClick={() => void ctrl.openOrStartChecklist(job)}
        type="button"
      >
        <span className="flex min-w-0 items-center gap-2.5"><ClipboardCheck aria-hidden className="size-5 shrink-0" /><span className="min-w-0 break-words leading-tight">{starting ? "Opening checklist…" : getChecklistCtaLabel(job, ctrl.isInspector, queued)}</span></span>
        <ArrowRight aria-hidden className="size-5 shrink-0" />
      </button>
      {queued && <p role="status" className={`text-xs font-semibold ${onDark ? "text-accent-100" : "text-slate-600"}`}>Saved on this device. Your checklist will be available after sync.</p>}
    </div>
  );
}

function PropertyBrief({ ctrl, job, withLaunch = false }: { ctrl: Controller; job: WorkerScheduleJob | null; withLaunch?: boolean }) {
  const detail = job && ctrl.selectedJobDetail?._id === job._id ? ctrl.selectedJobDetail : null;
  const property = detail?.property;
  const address = property?.address?.trim() || job?.propertyAddress;
  const entryMethod = property?.entryMethod?.trim();
  const instructions = property?.accessInstructions?.trim();
  const access = useEntryAccess(property?.entryMethod, property?.accessInstructions);
  // Codes stay masked inside the instructions until the crew member taps "show".
  const [revealed, setRevealed] = useEntryReveal(job?._id ?? null);
  const roomCounts = formatRoomCounts({ bedrooms: property?.bedrooms ?? job?.propertyBedrooms, bathrooms: property?.bathrooms ?? job?.propertyBathrooms });
  return (
    <aside id={withLaunch ? "edition2-property-brief" : undefined} className={`${panel} scroll-mt-24 bg-linear-to-br from-white via-white to-accent-50`} aria-labelledby={withLaunch ? "edition2-property-brief-title" : "edition2-access-title"}>
      <div className="flex items-center gap-3">
        <div className="shrink-0 rounded-xl bg-accent-100 p-2.5 text-cyan-800"><KeyRound aria-hidden className="size-5" /></div>
        <div className="min-w-0">
          <p className={`${overline} text-cyan-800`}>{withLaunch ? "Live property brief" : "02 / Quick access"}</p>
          <h2 id={withLaunch ? "edition2-property-brief-title" : "edition2-access-title"} className="break-words font-display text-lg font-extrabold text-slate-950">{withLaunch ? job?.propertyName ?? "Select a stop" : "Entry vault"}</h2>
        </div>
      </div>
      {job ? (
        <div className="mt-4 space-y-3">
          {withLaunch && (
            <div className="space-y-2 text-sm font-semibold text-slate-700">
              <p>{formatWorkerDayLabel(job.scheduledStart)} · {formatWorkerTimeRange(job)}</p>
              <p className="break-words">{formatWorkerJobType(job)} · {formatCrewLabel(job)}</p>
              <LaunchChecklist ctrl={ctrl} job={job} />
              {job.isBackToBack && job.status !== "COMPLETED" && <TurnoverClock job={job} />}
            </div>
          )}
          <div className="rounded-2xl border border-cyan-200 bg-white/85 p-3.5">
            <p className={`${overline} text-cyan-800`}>Entry instructions</p>
            <p className="mt-1 break-words font-display text-base font-extrabold text-slate-950">{(revealed ? entryMethod : access?.method) || "Entry method not listed"}</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm font-semibold text-slate-700">
              {ctrl.selectedJobDetail === undefined ? "Loading entry details…" : instructions ? (revealed ? instructions : redactEntryCodes(instructions)) : "No lockbox or access instructions on file."}
            </p>
            {access?.copy && <EntryCodeControl access={access} className="mt-2.5" onRevealedChange={setRevealed} propertyName={job.propertyName} revealed={revealed} tone="edition2" />}
          </div>
          <p className="flex items-start gap-2 break-words text-sm font-semibold text-slate-700"><MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-cyan-800" /><span>{address || "Address not listed"}{roomCounts && <span className="block text-xs text-slate-600">{roomCounts}</span>}</span></p>
          <NavigateLink address={address} className={`${chipLink} w-full border border-cyan-200 bg-white text-cyan-900 hover:bg-accent-100 sm:w-auto`} propertyName={job.propertyName} />
          {withLaunch && (detail?.notes || property?.serviceNotes) && (
            <div className="space-y-1 border-t border-cyan-200 pt-3 text-sm text-slate-700">
              <p className="font-extrabold">Service brief</p>
              {detail?.notes && <p className="whitespace-pre-wrap break-words">{detail.notes}</p>}
              {property?.serviceNotes && <p className="whitespace-pre-wrap break-words">{property.serviceNotes}</p>}
            </div>
          )}
        </div>
      ) : <p className="mt-4 text-sm text-slate-600">Entry details appear here when a stop is selected.</p>}
    </aside>
  );
}

function StatusControls({ ctrl }: { ctrl: Controller }) {
  const job = ctrl.focusedJob;
  if (!job || !ctrl.focusedJobIsMine || job.status === "COMPLETED" || job.status === "CANCELLED") return null;
  return (
    <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-3">
      <p className="mb-2 break-words text-sm font-extrabold text-slate-800">Update {job.propertyName}</p>
      <div className="flex flex-wrap gap-2">
        {(["IN_PROGRESS", "BLOCKED"] as const).map((status) => (
          <button aria-pressed={job.status === status} className={`${chipLink} min-h-12 flex-1 border disabled:opacity-60 sm:flex-none ${job.status === status ? "border-cyan-200 bg-accent-100 text-cyan-900" : "border-slate-200 bg-white text-slate-800 hover:border-brand-300"}`} disabled={ctrl.updatingStatus !== null || job.status === status} key={status} onClick={() => void ctrl.changeJobStatus(job._id, status)} type="button">
            {job.status === status && <Check aria-hidden className="size-4" />}{ctrl.updatingStatus === status ? "Saving…" : formatWorkerStatus(status)}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * A runway stop. Laid out by its own width (container query), not the viewport:
 * below 24rem (360–393px phones, and the 2-up grids on tablet/desktop) the
 * Start/Resume CTA drops to a full-width row under the title, so long property
 * names never get squeezed into one-word columns beside the button.
 */
function RunwayJob({ ctrl, job, selected, onSelect, showDay = false, order, total }: { ctrl: Controller; job: WorkerScheduleJob; selected: boolean; onSelect: () => void; showDay?: boolean; order?: number; total?: number }) {
  const entry = ctrl.entryByJobId.get(job._id);
  const showQuickActions = job.status !== "COMPLETED" && job.status !== "CANCELLED";
  const showLaunch = canLaunchJobChecklist(job, { isAdmin: ctrl.isAdmin });
  const queued = !job.linkedInspectionId && ctrl.queuedChecklistByJobId.has(job._id);
  const starting = ctrl.startingJobId === job._id;
  const resuming = Boolean(job.linkedInspectionId);
  const ctaLabel = getChecklistCtaLabel(job, ctrl.isInspector, queued);
  const shortLabel = starting ? "Opening…" : queued ? "Queued" : resuming ? "Resume" : "Start";
  return (
    <div className="@container min-w-0">
      <div
        className={`min-h-[78px] w-full min-w-0 rounded-2xl border p-1.5 transition sm:p-2 ${
          selected
            ? "border-brand-300 bg-linear-to-br from-brand-50 to-accent-50 ring-1 ring-accent-200"
            : "border-slate-200 bg-white hover:border-brand-300"
        }`}
      >
        <div className="flex w-full min-w-0 flex-col items-stretch gap-1.5 @sm:flex-row @sm:items-center @sm:gap-2">
          <button
            aria-pressed={selected}
            className={`focus-ring press-tactile grid min-h-[60px] min-w-0 flex-1 items-center gap-2 rounded-xl px-1.5 py-1 text-left sm:gap-2.5 ${
              showLaunch ? "grid-cols-[4.25rem_minmax(0,1fr)]" : "grid-cols-[4.25rem_minmax(0,1fr)_auto]"
            }`}
            onClick={onSelect}
            type="button"
          >
            <span className="border-r border-slate-200 pr-2 text-xs font-extrabold tabular-nums text-slate-700">
              {order ? (
                <span className="mb-1 flex h-5 w-fit min-w-5 items-center justify-center rounded-full bg-brand-700 px-1 text-[11px] text-white">
                  <span className="sr-only">Stop </span>
                  {order}
                  {total ? <span className="sr-only"> of {total}</span> : null}
                </span>
              ) : null}
              {showDay && <span className="mb-0.5 block text-[10px] text-slate-600">{formatWorkerDayLabel(job.scheduledStart)}</span>}
              {formatWorkerTime(job.scheduledStart)}
            </span>
            <span className="min-w-0">
              <span className="block break-words font-display text-sm font-extrabold leading-snug text-slate-950">{job.propertyName}</span>
              <span className="mt-0.5 block break-words text-xs font-semibold text-slate-600">{formatWorkerJobType(job)} · {formatWorkerStatus(job.status)}</span>
            </span>
            {!showLaunch && (job.status === "COMPLETED" ? <Check aria-hidden className="size-4 shrink-0 text-emerald-700" /> : <ArrowDownRight aria-hidden className="size-4 shrink-0 text-brand-700" />)}
          </button>
          {showLaunch && (
            <button
              aria-label={`${ctaLabel}: ${job.propertyName}`}
              className={`focus-ring press-tactile inline-flex min-h-[44px] w-full min-w-0 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-extrabold shadow-xs transition disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none @sm:w-auto @sm:text-xs ${
                resuming
                  ? "bg-cyan-700 text-white hover:bg-cyan-800"
                  : "bg-brand-700 text-white hover:bg-brand-800"
              }`}
              disabled={queued || ctrl.startingJobId !== null}
              onClick={() => void ctrl.openOrStartChecklist(job)}
              type="button"
            >
              {starting ? (
                <LoaderCircle aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" />
              ) : resuming ? (
                <ClipboardCheck aria-hidden className="size-4 shrink-0" />
              ) : (
                <Play aria-hidden className="size-3.5 shrink-0 fill-current" />
              )}
              <span className="min-w-0 truncate @sm:hidden">{starting ? "Opening…" : ctaLabel}</span>
              <span className="hidden @sm:inline">{shortLabel}</span>
            </button>
          )}
        </div>
        {showQuickActions && (
          <JobQuickActions
            accessInstructions={entry?.accessInstructions}
            address={entry?.address ?? job.propertyAddress}
            className="mt-1.5"
            entryMethod={entry?.entryMethod}
            propertyName={job.propertyName}
            resetKey={job._id}
            tone="edition2"
          />
        )}
      </div>
    </div>
  );
}

const PROPERTY_PREVIEW_COUNT = 5;
const PROPERTY_FILTER_THRESHOLD = 8;

type AssignedProperties = Controller["assignedProperties"];

/** Inspectors can carry 40–139 properties: preview 5, expand on demand, filter long lists. */
function AssignedPropertiesCard({ properties }: { properties: AssignedProperties }) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!properties || !normalizedQuery) return properties ?? [];
    return properties.filter((item) =>
      `${item.property?.name ?? ""} ${item.property?.address ?? ""}`.toLowerCase().includes(normalizedQuery)
    );
  }, [properties, normalizedQuery]);
  const total = properties?.length ?? 0;
  const filtering = normalizedQuery.length > 0;
  const visible = expanded || filtering ? filtered : filtered.slice(0, PROPERTY_PREVIEW_COUNT);

  return (
    <div className="mt-3 border-t border-cyan-200 pt-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="min-w-0 text-sm font-extrabold text-slate-800">Assigned inspection properties</h3>
        {total > 0 && <span className="shrink-0 rounded-lg bg-cyan-100 px-2 py-0.5 text-xs font-extrabold tabular-nums text-cyan-900">{total}</span>}
      </div>
      {!total ? <p className="text-sm text-slate-600">{properties === undefined ? "Loading assigned properties…" : "No assigned properties yet."}</p> : <>
        {total > PROPERTY_FILTER_THRESHOLD && (
          <div className="relative mb-2">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input aria-label="Filter assigned properties" className="input pl-9" onChange={(event) => setQuery(event.target.value)} placeholder={`Filter ${total} properties`} type="search" value={query} />
          </div>
        )}
        {visible.length ? (
          <ul className="grid grid-cols-1 gap-2">
            {visible.map((item) => <li className="flex min-w-0 items-start gap-2 rounded-xl bg-white/80 p-2.5 text-sm" key={item._id}><MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-700" /><div className="min-w-0 break-words"><p className="font-extrabold text-slate-900">{item.property?.name || "Assigned property"}</p>{item.property?.address && <p className="text-xs text-slate-600">{item.property.address}</p>}</div></li>)}
          </ul>
        ) : <p className="text-sm text-slate-600" role="status">No properties match "{query.trim()}".</p>}
        {filtering && visible.length > 0 && <p className="mt-1 text-xs font-semibold text-slate-600" role="status">{visible.length} of {total} properties</p>}
        {!filtering && total > PROPERTY_PREVIEW_COUNT && (
          <button aria-expanded={expanded} className={`${chipLink} mt-2 w-full min-h-12 border border-cyan-200 bg-white text-cyan-900 hover:bg-accent-100`} onClick={() => setExpanded((value) => !value)} type="button">
            {expanded ? "Show fewer" : `Show all ${total} properties`}
            <ChevronDown aria-hidden className={`size-4 shrink-0 transition-transform ${expanded ? "rotate-180" : ""}`} />
          </button>
        )}
      </>}
    </div>
  );
}

function ActiveJewels({ inspections, compact = false }: { inspections: ActiveInspectionSummary[] | undefined; compact?: boolean }) {
  const running = inspections?.filter((item) => item.status === "IN_PROGRESS");
  if (running === undefined) return <p role="status" className="py-3 text-sm text-slate-600">Loading active checklists…</p>;
  if (!running.length) return <p className="rounded-2xl border border-dashed border-cyan-300 bg-white/70 p-4 text-sm text-slate-700">No checklists in progress. Start a checklist from your schedule when you’re ready.</p>;
  return (
    <div className={compact ? "grid grid-cols-1 gap-2" : "grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"}>
      {(compact ? running.slice(0, 3) : running).map((inspection) => (
        <Link className={`focus-ring press-tactile group flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-cyan-200 bg-linear-to-br from-white via-accent-50 to-emerald-50 p-3.5 shadow-sm hover:border-cyan-500 ${compact ? "min-h-[60px]" : "min-h-[124px] sm:p-5"}`} key={inspection._id} to={`/checklists/${inspection._id}`}>
          <div className="min-w-0">
            <p className={`${overline} text-cyan-800`}>{inspection.type === "INSPECTION" ? "Inspection" : "Clean"} · Live</p>
            <p className="mt-1 break-words font-display font-extrabold text-slate-950">{inspection.propertyName}</p>
            {!compact && <p className="mt-1 text-sm font-bold text-cyan-900">Open checklist{inspection.assigneeName ? ` · ${inspection.assigneeName}` : ""}</p>}
          </div>
          <span className="shrink-0 rounded-xl bg-cyan-100 p-2.5 text-cyan-900 group-hover:bg-cyan-200"><ArrowRight aria-hidden className="size-4" /><span className="sr-only">Open checklist</span></span>
        </Link>
      ))}
    </div>
  );
}

function ScheduleSync({ ctrl }: { ctrl: Controller }) {
  if (ctrl.isOnline && !ctrl.scheduleQueueItems.some((item) => item.status !== "SYNCED")) return null;
  return <OfflineQueuePanel description="Checklist starts and job status changes save on this device first when you’re offline." items={ctrl.scheduleQueueItems} title="Schedule sync" />;
}

export function Edition2WorkerDashboard() {
  const ctrl = useWorkerDashboardController();
  const job = ctrl.focusedJob;
  const otherActionable = ctrl.actionableJobs.filter((item) => !ctrl.todayJobs.some((today) => today._id === item._id));
  return (
    <div className="mx-auto min-w-0 max-w-7xl space-y-3 font-body sm:space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <section id="edition2-launchpad" className="relative isolate min-w-0 scroll-mt-24 overflow-hidden rounded-[26px] bg-slate-950 bg-[radial-gradient(ellipse_at_100%_0%,#155e75_0%,transparent_55%),radial-gradient(ellipse_at_0%_100%,#831843_0%,transparent_65%)] p-4 text-white shadow-lg sm:p-6">
          <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 -z-10 size-64 rotate-12 rounded-[3rem] border border-accent-200/25 ring-16 ring-accent-100/5" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className={`${overline} text-accent-100`}>Edition 02 / Crew runway</p>
              <h1 className="mt-2 break-words font-display text-2xl font-extrabold sm:text-3xl">{ctrl.user?.name?.trim() ? `Your shift, ${ctrl.user.name.trim().split(/\s+/)[0]}` : "Your shift runway"}</h1>
            </div>
            <DazzleButterfly interactive celebrateKey={ctrl.celebration?.seq} whisper={ctrl.celebration?.message} mood="guiding" size="md" />
          </div>
          {job ? (
            <div className="mt-5 space-y-3 rounded-[20px] border border-white/20 bg-white/10 p-3.5 sm:p-4">
              <p className={`${overline} text-brand-200`}>{job._id === ctrl.prioritizedJob?._id ? "01 / Priority stop" : "01 / Selected stop"}</p>
              <h2 className="break-words font-display text-xl font-extrabold sm:text-2xl">{job.propertyName}</h2>
              <p className="text-sm font-semibold text-slate-100">{formatWorkerDayLabel(job.scheduledStart)} · {formatWorkerTimeRange(job)} · {formatWorkerJobType(job)}</p>
              {job.isBackToBack && job.status !== "COMPLETED" && <TurnoverClock job={job} />}
              <LaunchChecklist ctrl={ctrl} job={job} onDark />
            </div>
          ) : <p role="status" className="mt-5 rounded-2xl border border-white/20 bg-white/10 p-4 text-sm">{ctrl.effectiveJobs === undefined ? "Loading your next stop…" : "No assigned stops in this schedule window."}</p>}
        </section>
        <PropertyBrief ctrl={ctrl} job={job} />
        <section className={panel} aria-labelledby="edition2-runway-title">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className={`${overline} text-brand-700`}>03 / Time blocks</p>
              <h2 id="edition2-runway-title" className="mt-1 font-display text-xl font-extrabold text-slate-950">Today’s runway</h2>
              <p className="mt-1 text-sm font-semibold text-slate-600">{ctrl.todayDone} of {ctrl.todayJobs.length} stops finished</p>
            </div>
            <div aria-hidden className="grid size-16 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(#0e7490 ${ctrl.progressPercent}%, #e2e8f0 0)` }}>
              <span className="grid size-[52px] place-items-center rounded-full bg-white font-display text-xs font-extrabold text-slate-950">{ctrl.progressPercent}%</span>
            </div>
          </div>
          {ctrl.todayJobs.length > 0 && (
            <ol aria-label="Today’s stops, in order" className="mt-4 grid grid-cols-1 items-start gap-2 sm:grid-cols-2">
              {ctrl.todayJobs.map((item, index) => <li className="min-w-0" key={item._id}><RunwayJob ctrl={ctrl} job={item} onSelect={() => ctrl.setSelectedJobId(item._id)} order={index + 1} selected={job?._id === item._id} total={ctrl.todayJobs.length} /></li>)}
            </ol>
          )}
          {ctrl.effectiveJobs !== undefined && !ctrl.todayJobs.length && <p className="mt-4 rounded-2xl bg-slate-50 p-3 text-sm text-slate-600">No stops scheduled for today.</p>}
          {otherActionable.length > 0 && <div className="mt-4"><h3 className="mb-2 text-sm font-extrabold text-slate-800">Other open checklists</h3><div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-2">{otherActionable.slice(0, 4).map((item) => <RunwayJob ctrl={ctrl} job={item} key={item._id} onSelect={() => ctrl.setSelectedJobId(item._id)} selected={job?._id === item._id} showDay />)}</div></div>}
          <StatusControls ctrl={ctrl} />
          <div className="mt-3 flex flex-wrap gap-2">
            {job && canLaunchJobChecklist(job, { isAdmin: ctrl.isAdmin }) && <a className={`${chipLink} bg-accent-50 text-cyan-900 hover:bg-accent-100`} href="#edition2-launchpad"><ClipboardCheck aria-hidden className="size-4" /> Go to launchpad</a>}
            <Link className={`${chipLink} bg-brand-50 text-brand-800 hover:bg-brand-100`} to="/my-schedule"><CalendarDays aria-hidden className="size-4" /> Full schedule <ArrowRight aria-hidden className="size-4" /></Link>
          </div>
        </section>
        <section className={`${panel} bg-linear-to-br from-white to-accent-50`} aria-labelledby="edition2-active-dock">
          <p className={`${overline} text-cyan-800`}>04 / Live dock</p>
          <h2 id="edition2-active-dock" className="mb-3 mt-1 font-display text-xl font-extrabold text-slate-950">Active checklists</h2>
          <ActiveJewels inspections={ctrl.activeInspections} compact />
          <Link className={`${chipLink} mt-2 text-cyan-900 hover:bg-accent-100`} to="/checklists/active">All active checklists <ArrowRight aria-hidden className="size-4" /></Link>
          {ctrl.isInspector && <AssignedPropertiesCard properties={ctrl.assignedProperties} />}
        </section>
      </div>
      <ScheduleSync ctrl={ctrl} />
    </div>
  );
}

export function Edition2WorkerSchedule() {
  const ctrl = useWorkerDashboardController();
  const [emptyDay, setEmptyDay] = useState<number | null>(null);
  const day = ctrl.weekDays[ctrl.selectedDayIndex];
  const selected = ctrl.jobsByDay[ctrl.selectedDayIndex] ?? [];
  const upcoming = ctrl.upcomingJobs.filter((item) => !selected.some((selectedJob) => selectedJob._id === item._id) && (item.scheduledStart >= (ctrl.weekDays[0]?.getTime() ?? Date.now()) || item.status !== "COMPLETED"));
  const briefJob = emptyDay === ctrl.selectedDayIndex ? null : ctrl.focusedJob;
  const selectDay = (dayIndex: number) => {
    ctrl.setSelectedDayIndex(dayIndex);
    const next = ctrl.jobsByDay[dayIndex]?.[0];
    setEmptyDay(next ? null : dayIndex);
    if (next) ctrl.setSelectedJobId(next._id);
  };
  const renderJob = (item: WorkerScheduleJob, options: { showDay?: boolean; order?: number; total?: number } = {}) => <RunwayJob ctrl={ctrl} job={item} key={item._id} onSelect={() => {
    setEmptyDay(null);
    ctrl.setSelectedJobId(item._id);
  }} order={options.order} selected={briefJob?._id === item._id} showDay={options.showDay} total={options.total} />;
  return (
    <div className="mx-auto max-w-7xl space-y-4 font-body">
      <section className="min-w-0 rounded-[26px] bg-slate-950 bg-[radial-gradient(ellipse_at_100%_0%,#155e75_0%,transparent_60%)] p-4 text-white sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><p className={`${overline} text-accent-100`}>Edition 02 / Seven-day horizon</p><h1 className="mt-1 font-display text-2xl font-extrabold sm:text-3xl">My schedule</h1></div>
          <DazzleButterfly interactive celebrateKey={ctrl.celebration?.seq} whisper={ctrl.celebration?.message} mood="guiding" size="sm" />
        </div>
        <div aria-label="Choose a schedule day" className="mt-4 grid grid-cols-4 gap-1.5 sm:grid-cols-7 sm:gap-2" role="group">
          {ctrl.weekDays.map((date, index) => {
            const count = ctrl.jobsByDay[index]?.length ?? 0;
            const chosen = ctrl.selectedDayIndex === index;
            return <button aria-label={`${date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}, ${count} stops`} aria-pressed={chosen} className={`focus-ring press-tactile min-h-[78px] min-w-0 rounded-xl border px-1 py-2 text-center ${chosen ? "border-accent-200 bg-accent-100 text-slate-950 shadow-sm" : "border-white/20 bg-white/10 text-white hover:bg-white/20"}`} key={date.toISOString()} onClick={() => selectDay(index)} type="button"><span className="block truncate text-[11px] font-extrabold uppercase tracking-wide">{index === 0 ? "Today" : date.toLocaleDateString(undefined, { weekday: "short" })}</span><span className="block font-display text-lg font-extrabold tabular-nums">{date.getDate()}</span><span className="block text-xs font-semibold">{count} {count === 1 ? "stop" : "stops"}</span></button>;
          })}
        </div>
      </section>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:items-start">
        <div className={`${panel} lg:col-start-1 lg:row-start-1`}>
          <p className={`${overline} text-brand-700`}>Day grid</p>
          <h2 className="mt-1 flex items-center gap-2 font-display text-lg font-extrabold text-slate-950"><Clock3 aria-hidden className="size-5 shrink-0 text-brand-700" />{day ? formatWorkerDayLabel(day.getTime()) : "Selected day"}</h2>
          {selected.length > 0 && <p className="mt-1 text-sm font-semibold text-slate-600">{selected.length} {selected.length === 1 ? "stop" : "stops"}, in start-time order</p>}
          {selected.length ? (
            <ol aria-label="Stops this day, in order" className="mt-3 grid grid-cols-1 items-start gap-2 xl:grid-cols-2">{selected.map((item, index) => <li className="min-w-0" key={item._id}>{renderJob(item, { order: index + 1, total: selected.length })}</li>)}</ol>
          ) : <p role="status" className="mt-3 py-2 text-sm text-slate-600">{ctrl.effectiveJobs === undefined ? "Loading schedule…" : "No jobs scheduled for this day."}</p>}
          {briefJob && <a className={`${chipLink} mt-2 text-brand-800 hover:bg-brand-50 lg:hidden`} href="#edition2-property-brief">Jump to property brief <ArrowDownRight aria-hidden className="size-4" /></a>}
        </div>
        <div className="min-w-0 lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1"><PropertyBrief ctrl={ctrl} job={briefJob} withLaunch />{briefJob && <StatusControls ctrl={ctrl} />}</div>
        <section className={`${panel} lg:col-start-1 lg:row-start-2`}>
          <p className={`${overline} text-cyan-800`}>Beyond this day</p>
          <h2 className="mt-1 font-display text-lg font-extrabold text-slate-950">Upcoming &amp; unfinished stops</h2>
          <div className="mt-3 grid grid-cols-1 items-start gap-2 xl:grid-cols-2">{upcoming.length ? upcoming.map((item) => renderJob(item, { showDay: true })) : <p className="text-sm text-slate-600">No other stops in this schedule window.</p>}</div>
          {briefJob && upcoming.length > 0 && <a className={`${chipLink} mt-2 text-brand-800 hover:bg-brand-50 lg:hidden`} href="#edition2-property-brief">Jump to property brief <ArrowDownRight aria-hidden className="size-4" /></a>}
        </section>
      </div>
      <ScheduleSync ctrl={ctrl} />
    </div>
  );
}

export function Edition2ActiveChecklists() {
  const ctrl = useWorkerDashboardController();
  return (
    <div className="mx-auto max-w-7xl space-y-4 font-body">
      <header className="flex items-start justify-between gap-3 rounded-[26px] border border-cyan-200 bg-linear-to-br from-accent-50 via-white to-brand-50 p-4 sm:p-6">
        <div className="min-w-0"><p className={`${overline} text-cyan-800`}>Edition 02 / Live dock</p><h1 className="mt-1 font-display text-2xl font-extrabold text-slate-950 sm:text-3xl">Active checklists</h1><p className="mt-1 text-sm font-semibold text-slate-600">Pick up right where you left off.</p><Link className={`${chipLink} mt-3 bg-white text-cyan-900 hover:bg-accent-100`} to="/my-schedule">My schedule <ArrowRight aria-hidden className="size-4" /></Link></div>
        <DazzleButterfly interactive mood="flutter" size="md" />
      </header>
      <ActiveJewels inspections={ctrl.activeInspections} />
      <ScheduleSync ctrl={ctrl} />
    </div>
  );
}
