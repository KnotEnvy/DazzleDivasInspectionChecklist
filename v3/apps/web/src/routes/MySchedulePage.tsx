import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useNavigate } from "react-router-dom";
import type { Id } from "convex/_generated/dataModel";
import { api } from "convex/_generated/api";
import toast from "react-hot-toast";
import {
  ArrowRight,
  BedDouble,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  KeyRound,
  MapPin,
  Navigation,
  Users,
} from "lucide-react";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { useOutboxItems } from "@/hooks/useOutboxItems";
import { OfflineQueuePanel } from "@/components/OfflineQueuePanel";
import { EmptyState } from "@/components/EmptyState";
import {
  queueCreateInspection,
  queueUpdateMyJobStatus,
} from "@/lib/offlineOutbox";
import { buildJobStatusOverlay } from "@/lib/offlineInspectionState";
import { statusTone } from "@/lib/statusColors";
import {
  urgencyBorderClass,
  urgencyLabelText,
  urgencyLabelTone,
  getUrgencyLevel,
  formatDeadlineCountdown,
} from "@/lib/urgency";
import { getRandomQuip } from "@/lib/loadingQuips";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Same-day guest check-in used for B2B turnovers when dispatch did not record one. */
const DEFAULT_GUEST_ARRIVAL_HOUR = 16;

type JobStatus = "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "BLOCKED";
type JobType = "CLEANING" | "INSPECTION" | "DEEP_CLEAN" | "MAINTENANCE";
type IntakeSource = "EMAIL" | "TEXT" | "PHONE" | "MANUAL";
type WorkerEditableStatus = "IN_PROGRESS" | "BLOCKED";

type ScheduleJob = {
  _id: Id<"jobs">;
  _creationTime: number;
  propertyId: Id<"properties">;
  scheduledStart: number;
  scheduledEnd: number;
  assigneeId?: Id<"users">;
  linkedInspectionId?: Id<"inspections">;
  propertyName: string;
  propertyAddress: string;
  propertyBedrooms?: number;
  propertyBathrooms?: number;
  status: JobStatus;
  jobType: JobType;
  priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  assigneeName?: string | null;
  assigneeNames?: string[];
  isBackToBack?: boolean;
  arrivalDeadline?: number;
  checklistType: "CLEANING" | "INSPECTION" | null;
  canStartChecklist: boolean;
  checklistStartBlockReason?: string;
};

type JobDetail = {
  _id: Id<"jobs">;
  propertyId: Id<"properties">;
  assigneeId?: Id<"users">;
  assigneeIds?: Id<"users">[];
  assigneeNames?: string[];
  scheduledStart: number;
  scheduledEnd: number;
  status: JobStatus;
  jobType: JobType;
  priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  intakeSource?: IntakeSource;
  clientLabel?: string;
  arrivalDeadline?: number;
  isBackToBack?: boolean;
  notes?: string;
  linkedInspectionId?: Id<"inspections">;
  checklistType: "CLEANING" | "INSPECTION" | null;
  property?: {
    name: string;
    address: string;
    bedrooms?: number;
    bathrooms?: number;
    timezone?: string;
    serviceNotes?: string;
    accessInstructions?: string;
    entryMethod?: string;
  } | null;
  assignee?: {
    _id: Id<"users">;
    name: string;
    role: "ADMIN" | "CLEANER" | "INSPECTOR";
    isActive: boolean;
  } | null;
};

function startOfDayLocal(date: Date) {
  const clone = new Date(date);
  clone.setHours(0, 0, 0, 0);
  return clone;
}

function sameLocalDate(timestamp: number, date: Date) {
  const value = new Date(timestamp);
  return (
    value.getFullYear() === date.getFullYear() &&
    value.getMonth() === date.getMonth() &&
    value.getDate() === date.getDate()
  );
}

function formatTime(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatTimeRange(job: Pick<ScheduleJob, "scheduledStart" | "scheduledEnd">) {
  return `${formatTime(job.scheduledStart)} – ${formatTime(job.scheduledEnd)}`;
}

function formatDayLabel(timestamp: number) {
  const now = new Date();
  if (sameLocalDate(timestamp, now)) {
    return "Today";
  }
  if (sameLocalDate(timestamp, new Date(now.getTime() + DAY_MS))) {
    return "Tomorrow";
  }
  return new Date(timestamp).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function formatScheduleWindow(start: Date, end: Date) {
  return `${start.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })} - ${end.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })}`;
}

function formatOptionalDateTime(timestamp?: number) {
  return timestamp ? new Date(timestamp).toLocaleString() : null;
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || name;
}

function getJobAssigneeNames(job: {
  assigneeName?: string | null;
  assigneeNames?: string[];
}) {
  return job.assigneeNames && job.assigneeNames.length > 0
    ? job.assigneeNames
    : job.assigneeName
      ? [job.assigneeName]
      : [];
}

function formatJobAssigneeLabel(job: {
  assigneeName?: string | null;
  assigneeNames?: string[];
}) {
  const names = getJobAssigneeNames(job);
  if (names.length === 0) {
    return "Unassigned";
  }
  return names.map(firstName).join(" + ");
}

function formatPropertyRoomCounts(params: { bedrooms?: number; bathrooms?: number }) {
  if (typeof params.bedrooms !== "number" && typeof params.bathrooms !== "number") {
    return null;
  }

  const bedrooms = typeof params.bedrooms === "number" ? params.bedrooms : "?";
  const bathrooms = typeof params.bathrooms === "number" ? params.bathrooms : "?";
  return String(bedrooms) + "/" + String(bathrooms);
}

function formatJobType(job: Pick<ScheduleJob, "jobType" | "isBackToBack">) {
  if (job.isBackToBack) {
    return "B2B Turnover";
  }
  switch (job.jobType) {
    case "CLEANING":
      return "Cleaning";
    case "DEEP_CLEAN":
      return "Deep Clean";
    case "INSPECTION":
      return "Inspection";
    case "MAINTENANCE":
      return "Maintenance";
  }
}

function formatStatus(status: JobStatus) {
  switch (status) {
    case "IN_PROGRESS":
      return "In progress";
    case "SCHEDULED":
      return "Scheduled";
    case "COMPLETED":
      return "Completed";
    case "BLOCKED":
      return "Blocked";
    case "CANCELLED":
      return "Cancelled";
  }
}

function guestArrivalFor(job: Pick<ScheduleJob, "scheduledStart" | "arrivalDeadline">) {
  if (job.arrivalDeadline) {
    return job.arrivalDeadline;
  }
  const arrival = new Date(job.scheduledStart);
  arrival.setHours(DEFAULT_GUEST_ARRIVAL_HOUR, 0, 0, 0);
  return arrival.getTime();
}

function checklistActionLabel(job: Pick<ScheduleJob, "linkedInspectionId">) {
  return job.linkedInspectionId ? "Resume Checklist" : "Start Checklist";
}

function workerFocusRank(job: ScheduleJob, now: number) {
  if (job.linkedInspectionId && job.status === "IN_PROGRESS") {
    return 0;
  }

  if (job.status === "IN_PROGRESS") {
    return 1;
  }

  if (job.linkedInspectionId && job.status === "BLOCKED") {
    return 2;
  }

  if (job.status === "BLOCKED") {
    return 3;
  }

  if (job.linkedInspectionId) {
    return 4;
  }

  if (job.scheduledStart <= now) {
    return 5;
  }

  return 6;
}

function jobDotTone(job: Pick<ScheduleJob, "status" | "isBackToBack">) {
  if (job.isBackToBack) return "bg-rose-500";
  if (job.status === "IN_PROGRESS") return "bg-emerald-500";
  if (job.status === "COMPLETED") return "bg-slate-300";
  if (job.status === "BLOCKED") return "bg-amber-500";
  return "bg-brand-500";
}

export function MySchedulePage() {
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const isOnline = useNetworkStatus();
  const { items: outboxItems } = useOutboxItems({ includeResolved: true });
  const [selectedJobId, setSelectedJobId] = useState<Id<"jobs"> | null>(null);
  const [selectedDayIndex, setSelectedDayIndex] = useState(0);
  const [showAllJobs, setShowAllJobs] = useState(false);
  const [accessExpanded, setAccessExpanded] = useState(false);
  const [startingChecklist, setStartingChecklist] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState<WorkerEditableStatus | null>(null);
  const [scheduleAnchor] = useState(() => Date.now());

  const windowStart = useMemo(() => startOfDayLocal(new Date(scheduleAnchor)), [scheduleAnchor]);
  const windowEnd = useMemo(() => {
    return new Date(windowStart.getTime() + 13 * DAY_MS + (23 * 60 + 59) * 60 * 1000);
  }, [windowStart]);
  const overdueWindowStart = useMemo(() => windowStart.getTime() - 7 * DAY_MS, [windowStart]);

  const rawJobs = useQuery(api.jobs.listMyUpcoming, {
    from: overdueWindowStart,
    to: windowEnd.getTime(),
  }) as ScheduleJob[] | undefined;

  // Cancelled jobs never belong on a worker's field schedule.
  const jobs = useMemo(
    () => rawJobs?.filter((job) => job.status !== "CANCELLED"),
    [rawJobs]
  );

  const selectedJob = useQuery(
    api.jobs.getById,
    selectedJobId ? { jobId: selectedJobId } : "skip"
  ) as JobDetail | null | undefined;

  const createInspection = useMutation(api.inspections.create);
  const updateMyStatus = useMutation(api.jobs.updateMyStatus);
  const outboxOverlay = useMemo(() => buildJobStatusOverlay(outboxItems), [outboxItems]);
  const loadingQuip = useMemo(() => getRandomQuip(), []);
  const scheduleQueueItems = useMemo(
    () =>
      outboxItems.filter(
        (item) =>
          item.type === "UPDATE_MY_JOB_STATUS" ||
          (item.type === "CREATE_INSPECTION" && !!item.payload.jobId)
      ),
    [outboxItems]
  );

  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }).map((_, index) => {
      return new Date(windowStart.getTime() + index * DAY_MS);
    });
  }, [windowStart]);

  const effectiveJobs = useMemo(
    () =>
      (jobs ?? []).map((job) => ({
        ...job,
        status: outboxOverlay.latestStatusByJobId.get(job._id) ?? job.status,
      })),
    [jobs, outboxOverlay.latestStatusByJobId]
  );

  const jobsByDay = useMemo(() => {
    return weekDays.map((day) =>
      effectiveJobs
        .filter((job) => sameLocalDate(job.scheduledStart, day))
        .sort((left, right) => left.scheduledStart - right.scheduledStart)
    );
  }, [effectiveJobs, weekDays]);

  const prioritizedJob = useMemo(() => {
    const now = Date.now();
    return (
      effectiveJobs.slice().sort((left, right) => {
        const rankDelta = workerFocusRank(left, now) - workerFocusRank(right, now);
        if (rankDelta !== 0) {
          return rankDelta;
        }

        return left.scheduledStart - right.scheduledStart;
      })[0] ?? null
    );
  }, [effectiveJobs]);

  const upcomingJobs = useMemo(() => {
    return effectiveJobs.slice().sort((left, right) => left.scheduledStart - right.scheduledStart);
  }, [effectiveJobs]);

  const summary = useMemo(() => {
    return {
      total: effectiveJobs.length,
      inProgress: effectiveJobs.filter((job) => job.status === "IN_PROGRESS").length,
      blocked: effectiveJobs.filter((job) => job.status === "BLOCKED").length,
      readyToResume: effectiveJobs.filter((job) => job.linkedInspectionId).length,
    };
  }, [effectiveJobs]);

  useEffect(() => {
    if (!jobs || jobs.length === 0) {
      setSelectedJobId(null);
      return;
    }

    if (!selectedJobId || !jobs.some((job) => job._id === selectedJobId)) {
      setSelectedJobId(prioritizedJob?._id ?? jobs[0]._id);
    }
  }, [jobs, prioritizedJob, selectedJobId]);

  // Keep the day strip on the same day as the focused job when it falls inside the week.
  const focusedJobStart = upcomingJobs.find((job) => job._id === selectedJobId)?.scheduledStart;
  useEffect(() => {
    if (focusedJobStart === undefined) {
      return;
    }
    const dayIndex = weekDays.findIndex((day) => sameLocalDate(focusedJobStart, day));
    if (dayIndex >= 0) {
      setSelectedDayIndex(dayIndex);
    }
  }, [focusedJobStart, weekDays]);

  useEffect(() => {
    setAccessExpanded(false);
  }, [selectedJobId]);

  async function handleOpenChecklist(
    job: Pick<
      ScheduleJob,
      | "_id"
      | "propertyId"
      | "assigneeId"
      | "linkedInspectionId"
      | "checklistType"
      | "canStartChecklist"
      | "checklistStartBlockReason"
    >
  ) {
    if (job.linkedInspectionId) {
      navigate(`/checklists/${job.linkedInspectionId}`);
      return;
    }

    if (!job.checklistType) {
      toast.error("This job type does not support checklist execution");
      return;
    }

    if (!job.assigneeId) {
      toast.error("This job must be assigned before a checklist can be started");
      return;
    }

    if (!job.canStartChecklist) {
      toast.error(job.checklistStartBlockReason ?? "This checklist is not ready to start");
      return;
    }

    if (!isOnline) {
      await queueCreateInspection({
        propertyId: job.propertyId,
        type: job.checklistType,
        jobId: job._id,
      });
      toast.success("Checklist start queued for sync");
      return;
    }

    setStartingChecklist(true);
    try {
      const inspectionId = await createInspection({
        propertyId: job.propertyId,
        type: job.checklistType,
        jobId: job._id,
      });

      toast.success("Checklist opened from your schedule");
      navigate(`/checklists/${inspectionId}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to open checklist");
    } finally {
      setStartingChecklist(false);
    }
  }

  async function handleStatusChange(status: WorkerEditableStatus) {
    if (!selectedJob) {
      return;
    }

    setUpdatingStatus(status);
    try {
      if (!isOnline) {
        await queueUpdateMyJobStatus({
          jobId: selectedJob._id,
          status,
        });
        toast.success(status === "IN_PROGRESS" ? "Status queued: in progress" : "Status queued: blocked");
        return;
      }

      await updateMyStatus({
        jobId: selectedJob._id,
        status,
      });
      toast.success(status === "IN_PROGRESS" ? "Job marked in progress" : "Job marked blocked");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update job status");
    } finally {
      setUpdatingStatus(null);
    }
  }

  const selectedListJob = upcomingJobs.find((job) => job._id === selectedJobId) ?? prioritizedJob;
  const selectedJobEffectiveStatus =
    (selectedJob ? outboxOverlay.latestStatusByJobId.get(selectedJob._id) : undefined) ??
    selectedJob?.status;
  const selectedJobEffective = selectedJob
    ? {
        ...selectedJob,
        status: selectedJobEffectiveStatus ?? selectedJob.status,
      }
    : selectedJob;
  const selectedJobIsMine =
    !!selectedJob &&
    !!user?._id &&
    (selectedJob.assigneeIds ?? (selectedJob.assigneeId ? [selectedJob.assigneeId] : [])).includes(user._id);
  const selectedPropertyRoomCounts = formatPropertyRoomCounts({
    bedrooms: selectedJobEffective?.property?.bedrooms ?? selectedListJob?.propertyBedrooms,
    bathrooms: selectedJobEffective?.property?.bathrooms ?? selectedListJob?.propertyBathrooms,
  });
  const statusControlsLocked =
    !selectedJob ||
    !selectedJobIsMine ||
    selectedJobEffectiveStatus === "COMPLETED" ||
    selectedJobEffectiveStatus === "CANCELLED";

  const heroLabel = !selectedListJob
    ? "Worker Focus"
    : selectedListJob.status === "IN_PROGRESS" ||
        (selectedListJob.linkedInspectionId && selectedListJob.status !== "COMPLETED")
      ? "Current Job"
      : selectedListJob._id === prioritizedJob?._id
        ? "Up Next"
        : "Selected Job";
  const selectedAddress = selectedJobEffective?.property?.address ?? selectedListJob?.propertyAddress;
  const entryMethod = selectedJobEffective?.property?.entryMethod?.trim();
  const accessInstructions = selectedJobEffective?.property?.accessInstructions?.trim();
  const hasAccessInfo = Boolean(entryMethod || accessInstructions);
  const checklistDisabled =
    !selectedListJob ||
    startingChecklist ||
    !selectedListJob.assigneeId ||
    selectedListJob.checklistType === null ||
    (!selectedListJob.linkedInspectionId && !selectedListJob.canStartChecklist) ||
    selectedListJob.status === "COMPLETED" ||
    selectedListJob.status === "CANCELLED";
  const selectedDayJobs = jobsByDay[selectedDayIndex] ?? [];
  const selectedDay = weekDays[selectedDayIndex];

  return (
    <div className="animate-fade-in space-y-4">
      {/* ── Header ── */}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-brand-700">
            {user?.name ? `Hi, ${firstName(user.name)}` : "Field schedule"}
          </p>
          <h1 className="text-2xl font-extrabold tracking-tight">My Schedule</h1>
        </div>
        <div className="flex gap-1.5 text-xs font-semibold">
          <span className="rounded-full bg-brand-50 px-3 py-1 text-brand-700">{summary.total} jobs</span>
          {summary.inProgress > 0 && (
            <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-700">{summary.inProgress} active</span>
          )}
          {summary.blocked > 0 && (
            <span className="rounded-full bg-rose-50 px-3 py-1 text-rose-700">{summary.blocked} blocked</span>
          )}
        </div>
      </div>

      {/* ── 7-day strip — thumb-friendly day pills ── */}
      <section className="rounded-3xl border border-border bg-white p-3 shadow-sm">
        <div className="mb-2.5 flex items-center justify-between gap-2 px-0.5">
          <h2 className="text-sm font-bold text-slate-700">Next 7 Days</h2>
          <div aria-hidden="true" className="flex items-center gap-2.5 text-[10px] font-semibold text-slate-500">
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-500" /> Job
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Active
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-500" /> B2B
            </span>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {weekDays.map((day, index) => {
            const isToday = sameLocalDate(Date.now(), day);
            const isSelected = selectedDayIndex === index;
            const dayJobs = jobsByDay[index];
            const b2bCount = dayJobs.filter((job) => job.isBackToBack).length;
            const weekday = isToday ? "Today" : day.toLocaleDateString(undefined, { weekday: "short" });
            return (
              <button
                key={day.toISOString()}
                aria-label={`${day.toLocaleDateString(undefined, {
                  weekday: "long",
                  month: "short",
                  day: "numeric",
                })}: ${dayJobs.length} job${dayJobs.length === 1 ? "" : "s"}${
                  b2bCount > 0 ? `, ${b2bCount} back-to-back` : ""
                }`}
                aria-pressed={isSelected}
                className={`relative flex min-h-[68px] flex-col items-center justify-center rounded-2xl px-0.5 py-2 transition duration-150 motion-safe:active:scale-95 ${
                  isSelected
                    ? "bg-brand-600 text-white shadow-md shadow-brand-600/25"
                    : isToday
                      ? "bg-brand-50 text-brand-800 ring-1 ring-brand-300"
                      : dayJobs.length > 0
                        ? "bg-slate-50 text-slate-800 hover:bg-brand-50"
                        : "bg-slate-50/60 text-slate-400 hover:bg-slate-100"
                }`}
                onClick={() => setSelectedDayIndex(index)}
                type="button"
              >
                <span
                  className={`text-[10px] font-bold uppercase tracking-wide ${
                    isSelected ? "text-white/85" : isToday ? "text-brand-700" : "text-slate-500"
                  }`}
                >
                  {weekday}
                </span>
                <span className="text-lg font-extrabold leading-tight">{day.getDate()}</span>
                <span className="mt-1 flex h-1.5 items-center gap-0.5">
                  {dayJobs.slice(0, 3).map((job) => (
                    <span
                      key={job._id}
                      className={`h-1.5 w-1.5 rounded-full ${isSelected ? (job.isBackToBack ? "bg-rose-200" : "bg-white") : jobDotTone(job)}`}
                    />
                  ))}
                  {dayJobs.length > 3 ? (
                    <span className={`text-[9px] font-bold leading-none ${isSelected ? "text-white" : "text-slate-500"}`}>
                      +
                    </span>
                  ) : null}
                </span>
                {b2bCount > 0 ? (
                  <span className="absolute -right-0.5 -top-1 rounded-full bg-rose-600 px-1 text-[8px] font-extrabold leading-[14px] tracking-wide text-white ring-2 ring-white">
                    B2B
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Selected day's jobs */}
        <div className="mt-3 space-y-1.5">
          {jobs === undefined ? (
            <div className="skeleton h-12 rounded-xl" />
          ) : selectedDayJobs.length === 0 ? (
            <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-center text-xs text-slate-500">
              Nothing on{" "}
              {selectedDay ? selectedDay.toLocaleDateString(undefined, { weekday: "long" }) : "this day"} —
              enjoy the breather ✨
            </p>
          ) : (
            selectedDayJobs.map((job) => {
              const isFocused = selectedJobId === job._id;
              return (
                <button
                  key={job._id}
                  aria-label={`Select ${job.propertyName} job`}
                  aria-pressed={isFocused}
                  className={`flex min-h-[52px] w-full items-center gap-3 rounded-2xl border px-3 py-2 text-left transition duration-150 motion-safe:active:scale-[0.99] ${
                    isFocused
                      ? "border-brand-400 bg-brand-50 ring-1 ring-brand-200"
                      : "border-border bg-white hover:border-brand-300"
                  }`}
                  onClick={() => setSelectedJobId(job._id)}
                  type="button"
                >
                  <span className={`h-9 w-1 flex-shrink-0 rounded-full ${jobDotTone(job)}`} />
                  <span className="w-[68px] flex-shrink-0 text-sm font-extrabold tabular-nums text-slate-900">
                    {formatTime(job.scheduledStart)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-800">{job.propertyName}</span>
                    <span className="block truncate text-[11px] text-slate-500">{formatJobType(job)}</span>
                  </span>
                  {job.isBackToBack ? <span className="b2b-badge flex-shrink-0">B2B</span> : null}
                  {!job.isBackToBack && urgencyLabelText(job.scheduledStart) === "Overdue" ? (
                    <span className="flex-shrink-0 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                      Overdue
                    </span>
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* ── Hero: Current Job / Up Next ── */}
      <section
        className={`overflow-hidden rounded-3xl border bg-white shadow-sm ${
          selectedListJob?.isBackToBack
            ? "border-rose-200 shadow-rose-100"
            : selectedListJob?.status === "IN_PROGRESS"
              ? "border-emerald-200"
              : "border-border"
        }`}
      >
        {selectedListJob?.isBackToBack ? (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 bg-linear-to-r from-rose-600 via-rose-500 to-brand-500 px-4 py-2.5 text-white">
            <Flame aria-hidden="true" className="h-4 w-4 flex-shrink-0 motion-safe:animate-pulse" />
            <p className="text-sm font-extrabold tracking-tight">
              B2B turnover · Guests arrive {formatTime(guestArrivalFor(selectedListJob))}
            </p>
            <span className="ml-auto rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold tabular-nums backdrop-blur-sm">
              {formatDeadlineCountdown(guestArrivalFor(selectedListJob))}
            </span>
          </div>
        ) : null}

        <div
          className={`p-4 sm:p-5 ${
            !selectedListJob?.isBackToBack && selectedListJob
              ? urgencyBorderClass(selectedListJob.scheduledStart)
              : ""
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p
              className={`inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.2em] ${
                heroLabel === "Current Job" ? "text-emerald-700" : "text-brand-700"
              }`}
            >
              {heroLabel === "Current Job" ? (
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 motion-safe:animate-ping" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
              ) : null}
              {heroLabel}
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {selectedListJob &&
                (() => {
                  const level = getUrgencyLevel(selectedListJob.scheduledStart);
                  const label = urgencyLabelText(selectedListJob.scheduledStart);
                  return level && label ? (
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${urgencyLabelTone(level)}`}>
                      {label}
                    </span>
                  ) : null;
                })()}
              {selectedListJob && (
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusTone(
                    selectedListJob.status
                  )}`}
                >
                  {formatStatus(selectedListJob.status)}
                </span>
              )}
            </div>
          </div>

          <h2 className="mt-1.5 text-xl font-extrabold leading-tight tracking-tight text-slate-900 sm:text-2xl">
            {selectedListJob ? selectedListJob.propertyName : "No job selected"}
          </h2>

          {!selectedListJob ? (
            <p className="mt-3 text-sm text-slate-500">
              {jobs === undefined
                ? loadingQuip
                : `Your ${formatScheduleWindow(windowStart, windowEnd)} window is clear.`}
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              {/* Time block */}
              <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
                <p className="inline-flex items-center gap-1.5 text-2xl font-extrabold tabular-nums tracking-tight text-slate-900">
                  <Clock aria-hidden="true" className="h-5 w-5 text-brand-600" />
                  {formatTimeRange(selectedListJob)}
                </p>
                <p className="pb-1 text-sm font-semibold text-slate-500">
                  {formatDayLabel(selectedListJob.scheduledStart)} · {formatJobType(selectedListJob)}
                </p>
              </div>

              {/* Address + quick facts */}
              <div className="rounded-2xl bg-slate-50 p-3">
                <div className="flex items-start gap-2">
                  <MapPin aria-hidden="true" className="mt-0.5 h-4 w-4 flex-shrink-0 text-slate-400" />
                  <p className="min-w-0 flex-1 text-sm font-semibold text-slate-800">{selectedAddress}</p>
                  {selectedAddress ? (
                    <a
                      className="inline-flex flex-shrink-0 items-center gap-1 rounded-full border border-border bg-white px-2.5 py-1 text-[11px] font-bold text-brand-700 transition hover:border-brand-300"
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selectedAddress)}`}
                      rel="noreferrer"
                      target="_blank"
                    >
                      <Navigation aria-hidden="true" className="h-3 w-3" />
                      Directions
                    </a>
                  ) : null}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-semibold text-slate-600">
                  {selectedPropertyRoomCounts ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 ring-1 ring-border">
                      <BedDouble aria-hidden="true" className="h-3 w-3" />
                      {selectedPropertyRoomCounts} bed/bath
                    </span>
                  ) : null}
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 ring-1 ring-border">
                    <Users aria-hidden="true" className="h-3 w-3" />
                    {formatJobAssigneeLabel(selectedJobEffective ?? selectedListJob)}
                  </span>
                  {(selectedJobEffective?.priority ?? selectedListJob.priority ?? "MEDIUM") !== "MEDIUM" ? (
                    <span
                      className={`rounded-full px-2 py-0.5 ${
                        (selectedJobEffective?.priority ?? selectedListJob.priority) === "URGENT" ||
                        (selectedJobEffective?.priority ?? selectedListJob.priority) === "HIGH"
                          ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                          : "bg-white ring-1 ring-border"
                      }`}
                    >
                      {selectedJobEffective?.priority ?? selectedListJob.priority} priority
                    </span>
                  ) : null}
                </div>
              </div>

              {/* Entry & Access callout */}
              {selectedJob === undefined ? (
                <div className="skeleton h-12 rounded-2xl" />
              ) : hasAccessInfo ? (
                <div className="overflow-hidden rounded-2xl border border-sky-200 bg-sky-50">
                  <button
                    aria-expanded={accessExpanded}
                    className="flex min-h-[48px] w-full items-center gap-2.5 px-3 py-2 text-left"
                    onClick={() => setAccessExpanded((current) => !current)}
                    type="button"
                  >
                    <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-white text-sky-700 ring-1 ring-sky-200">
                      <KeyRound aria-hidden="true" className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[10px] font-extrabold uppercase tracking-[0.16em] text-sky-700">
                        Entry & Access
                      </span>
                      <span className={`block text-sm font-semibold text-sky-950 ${accessExpanded ? "" : "truncate"}`}>
                        {entryMethod ?? "Tap for access instructions"}
                      </span>
                    </span>
                    {accessInstructions ? (
                      accessExpanded ? (
                        <ChevronUp aria-hidden="true" className="h-4 w-4 flex-shrink-0 text-sky-700" />
                      ) : (
                        <ChevronDown aria-hidden="true" className="h-4 w-4 flex-shrink-0 text-sky-700" />
                      )
                    ) : null}
                  </button>
                  {accessExpanded && accessInstructions ? (
                    <p className="animate-slide-up whitespace-pre-line border-t border-sky-200 bg-white/70 px-3 py-2.5 text-sm leading-relaxed text-slate-800">
                      {accessInstructions}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {selectedJobEffective?.property?.serviceNotes && (
                <p className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
                  <span className="font-bold">Service notes: </span>
                  {selectedJobEffective.property.serviceNotes}
                </p>
              )}
              {selectedJobEffective?.notes && (
                <p className="rounded-2xl bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-700">
                  <span className="font-bold">Job notes: </span>
                  {selectedJobEffective.notes}
                </p>
              )}

              {/* Primary CTA */}
              <button
                className="group flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-linear-to-r from-emerald-500 to-emerald-600 px-5 text-base font-extrabold text-white shadow-lg shadow-emerald-600/25 transition duration-150 hover:from-emerald-600 hover:to-emerald-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-200 motion-safe:active:scale-[0.98] disabled:cursor-not-allowed disabled:from-slate-300 disabled:to-slate-300 disabled:shadow-none"
                disabled={checklistDisabled}
                onClick={() => void handleOpenChecklist(selectedListJob)}
                type="button"
              >
                {startingChecklist
                  ? "Opening Checklist..."
                  : outboxOverlay.queuedChecklistByJobId.has(selectedListJob._id)
                    ? "Checklist Queued"
                    : checklistActionLabel(selectedListJob)}
                {!startingChecklist ? (
                  <ArrowRight
                    aria-hidden="true"
                    className="h-5 w-5 transition-transform duration-150 motion-safe:group-hover:translate-x-0.5"
                  />
                ) : null}
              </button>
              {!selectedListJob.linkedInspectionId && selectedListJob.checklistStartBlockReason ? (
                <p className="text-center text-sm text-amber-700">{selectedListJob.checklistStartBlockReason}</p>
              ) : null}
              <div className="grid grid-cols-2 gap-2">
                <button
                  className="field-button secondary w-full px-3"
                  disabled={
                    statusControlsLocked ||
                    updatingStatus !== null ||
                    selectedJobEffectiveStatus === "IN_PROGRESS"
                  }
                  onClick={() => void handleStatusChange("IN_PROGRESS")}
                  type="button"
                >
                  {updatingStatus === "IN_PROGRESS" ? "Saving..." : "In Progress"}
                </button>
                <button
                  className="field-button secondary w-full px-3"
                  disabled={
                    statusControlsLocked ||
                    updatingStatus !== null ||
                    selectedJobEffectiveStatus === "BLOCKED"
                  }
                  onClick={() => void handleStatusChange("BLOCKED")}
                  type="button"
                >
                  {updatingStatus === "BLOCKED" ? "Saving..." : "Blocked"}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* ── Upcoming jobs — next job shown, rest collapsed ── */}
      <section className="overflow-hidden rounded-3xl border border-border bg-white shadow-sm">
        {jobs === undefined ? (
          <div className="space-y-2 p-4">
            <div className="skeleton h-14 rounded-xl" />
            <div className="skeleton h-14 rounded-xl" />
          </div>
        ) : upcomingJobs.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<CalendarDays className="h-8 w-8" />}
              heading="No jobs in this window"
              description="Check back when dispatch assigns new work."
            />
          </div>
        ) : (
          <>
            {upcomingJobs.filter((job) => job._id !== selectedJobId).length > 0 && (
              <div className="p-3">
                <p className="mb-1.5 px-0.5 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-500">Up Next</p>
                {(() => {
                  const nextJob = upcomingJobs.find((job) => job._id !== selectedJobId) ?? upcomingJobs[0];
                  return <JobRow job={nextJob} isFocused={false} onSelect={() => setSelectedJobId(nextJob._id)} />;
                })()}
              </div>
            )}

            {upcomingJobs.length > 1 && (
              <>
                <button
                  className="flex min-h-[44px] w-full items-center justify-center gap-1.5 border-t border-border px-4 py-2.5 text-xs font-bold text-brand-700 transition hover:bg-brand-50"
                  aria-expanded={showAllJobs}
                  onClick={() => setShowAllJobs(!showAllJobs)}
                  type="button"
                >
                  {showAllJobs ? (
                    <>Hide full list <ChevronUp className="h-4 w-4" /></>
                  ) : (
                    <>Show all {upcomingJobs.length} jobs <ChevronDown className="h-4 w-4" /></>
                  )}
                </button>

                {showAllJobs && (
                  <div className="animate-slide-up space-y-1.5 border-t border-border p-3">
                    {upcomingJobs.map((job) => (
                      <JobRow
                        key={job._id}
                        isFocused={selectedJobId === job._id}
                        job={job}
                        onSelect={() => setSelectedJobId(job._id)}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </section>

      {/* ── Job detail — desktop only, extra context for larger screens ── */}
      <aside className="hidden rounded-3xl border border-border bg-white p-4 shadow-sm xl:block">
        <h2 className="mb-3 text-sm font-bold text-slate-600">Job Details</h2>
        {!selectedJobId ? (
          <EmptyState
            icon={<CalendarDays className="h-8 w-8" />}
            heading="Select a job to see details"
            description="Pick a job from the list or weekly grid."
          />
        ) : selectedJob === undefined ? (
          <div className="space-y-3">
            <div className="skeleton h-6 w-2/3 rounded" />
            <div className="skeleton h-4 w-full rounded" />
            <div className="skeleton h-20 rounded-xl" />
          </div>
        ) : !selectedJobEffective ? (
          <p className="text-sm text-slate-500">Job not found.</p>
        ) : (
          <div className="grid gap-x-6 gap-y-3 text-sm md:grid-cols-2">
            <DetailBlock label="Property" value={selectedJobEffective.property?.name ?? "Unknown property"} />
            <DetailBlock label="Address" value={selectedJobEffective.property?.address ?? "No address on file"} />
            <DetailBlock
              label="Type"
              value={`${formatJobType(selectedJobEffective)} | Priority: ${selectedJobEffective.priority ?? "MEDIUM"}`}
            />
            {selectedJobEffective.assignee ? (
              <DetailBlock label="Assignee" value={selectedJobEffective.assignee.name} />
            ) : null}
            {selectedJobEffective.property?.serviceNotes && (
              <DetailBlock label="Service Notes" value={selectedJobEffective.property.serviceNotes} />
            )}
            {selectedJobEffective.property?.accessInstructions && (
              <DetailBlock label="Access Instructions" value={selectedJobEffective.property.accessInstructions} />
            )}
            {selectedJobEffective.property?.entryMethod && (
              <DetailBlock label="Entry Method" value={selectedJobEffective.property.entryMethod} />
            )}
            {selectedJobEffective.intakeSource && (
              <DetailBlock label="Turnover Source" value={selectedJobEffective.intakeSource} />
            )}
            {selectedJobEffective.clientLabel && (
              <DetailBlock label="Client / Account" value={selectedJobEffective.clientLabel} />
            )}
            {selectedJobEffective.arrivalDeadline && (
              <DetailBlock
                label="Arrival Deadline"
                value={formatOptionalDateTime(selectedJobEffective.arrivalDeadline) ?? ""}
              />
            )}
            {selectedJobEffective.isBackToBack && (
              <DetailBlock label="Dispatch Tag" value="Back-to-back turnover" />
            )}
            {selectedJobEffective.notes && <DetailBlock label="Job Notes" value={selectedJobEffective.notes} />}
          </div>
        )}
      </aside>

      {/* ── Offline outbox — only visible when offline ── */}
      {!isOnline && (
        <OfflineQueuePanel
          description="Status updates and checklist starts save on this phone first and send automatically when signal returns."
          items={scheduleQueueItems}
          maxItems={4}
          title="Offline Queue"
        />
      )}
    </div>
  );
}

function JobRow({
  job,
  isFocused,
  onSelect,
}: {
  job: ScheduleJob;
  isFocused: boolean;
  onSelect: () => void;
}) {
  const level = getUrgencyLevel(job.scheduledStart);
  const label = urgencyLabelText(job.scheduledStart);
  return (
    <button
      aria-label={`Focus on ${job.propertyName}`}
      className={`flex min-h-[56px] w-full items-center gap-3 rounded-2xl border p-3 text-left transition duration-150 motion-safe:active:scale-[0.99] ${
        job.isBackToBack ? "b2b-card-accent" : urgencyBorderClass(job.scheduledStart)
      } ${
        isFocused ? "border-brand-400 bg-brand-50" : "border-border bg-slate-50 hover:border-brand-300"
      }`}
      onClick={onSelect}
      type="button"
    >
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-bold">
          <span className="truncate">{job.propertyName}</span>
          {job.isBackToBack && <span className="b2b-badge flex-shrink-0">B2B</span>}
        </p>
        <p className="text-xs text-slate-600">
          {formatDayLabel(job.scheduledStart)} · {formatTime(job.scheduledStart)} · {formatJobType(job)}
        </p>
      </div>
      <div className="flex flex-shrink-0 items-center gap-1.5">
        {level && label ? (
          <span className={`hidden rounded-full px-2 py-0.5 text-[11px] font-semibold sm:inline ${urgencyLabelTone(level)}`}>
            {label}
          </span>
        ) : null}
        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusTone(job.status)}`}>
          {formatStatus(job.status)}
        </span>
      </div>
    </button>
  );
}

function DetailBlock({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="whitespace-pre-line text-sm text-slate-700">{value}</p>
    </div>
  );
}
