import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useNavigate } from "react-router-dom";
import type { Id } from "convex/_generated/dataModel";
import { api } from "convex/_generated/api";
import toast from "react-hot-toast";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { useOutboxItems } from "@/hooks/useOutboxItems";
import { queueCreateInspection, queueUpdateMyJobStatus } from "@/lib/offlineOutbox";
import { buildJobStatusOverlay } from "@/lib/offlineInspectionState";
import type {
  ActiveInspectionSummary,
  AssignedPropertyItem,
  CelebrationSignal,
  JobStatus,
  WorkerEditableStatus,
  WorkerJobDetail,
  WorkerScheduleJob,
} from "@/editions/shared/types";

export const WORKER_DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_GUEST_ARRIVAL_HOUR = 16;

export function startOfDayLocal(date: Date = new Date()) {
  const clone = new Date(date);
  clone.setHours(0, 0, 0, 0);
  return clone;
}

export function endOfDayLocal(date: Date = new Date()) {
  const clone = new Date(date);
  clone.setHours(23, 59, 59, 999);
  return clone;
}

export function sameLocalDate(timestamp: number, date: Date) {
  const value = new Date(timestamp);
  return (
    value.getFullYear() === date.getFullYear() &&
    value.getMonth() === date.getMonth() &&
    value.getDate() === date.getDate()
  );
}

export function formatWorkerTime(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function formatWorkerTimeRange(job: Pick<WorkerScheduleJob, "scheduledStart" | "scheduledEnd">) {
  return `${formatWorkerTime(job.scheduledStart)} – ${formatWorkerTime(job.scheduledEnd)}`;
}

export function formatWorkerDayLabel(timestamp: number) {
  const now = new Date();
  if (sameLocalDate(timestamp, now)) {
    return "Today";
  }
  if (sameLocalDate(timestamp, new Date(now.getTime() + WORKER_DAY_MS))) {
    return "Tomorrow";
  }
  return new Date(timestamp).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function formatWorkerJobType(job: Pick<WorkerScheduleJob, "jobType" | "isBackToBack">) {
  if (job.isBackToBack) return "B2B Turnover";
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

export function formatWorkerStatus(status: JobStatus) {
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

export function guestArrivalFor(job: Pick<WorkerScheduleJob, "scheduledStart" | "arrivalDeadline">) {
  if (job.arrivalDeadline) return job.arrivalDeadline;
  const arrival = new Date(job.scheduledStart);
  arrival.setHours(DEFAULT_GUEST_ARRIVAL_HOUR, 0, 0, 0);
  return arrival.getTime();
}

export function formatRoomCounts(params: { bedrooms?: number; bathrooms?: number }) {
  if (typeof params.bedrooms !== "number" && typeof params.bathrooms !== "number") {
    return null;
  }
  const bed = typeof params.bedrooms === "number" ? params.bedrooms : "?";
  const bath = typeof params.bathrooms === "number" ? params.bathrooms : "?";
  return `${bed} bd · ${bath} ba`;
}

export function formatCrewLabel(job: { assigneeName?: string | null; assigneeNames?: string[] }) {
  const names =
    job.assigneeNames && job.assigneeNames.length > 0
      ? job.assigneeNames
      : job.assigneeName
        ? [job.assigneeName]
        : [];
  if (names.length === 0) return "Unassigned";
  return names.map((n) => n.trim().split(/\s+/)[0] || n).join(" + ");
}

export function workerFocusRank(job: WorkerScheduleJob, now: number) {
  if (job.linkedInspectionId && job.status === "IN_PROGRESS") return 0;
  if (job.status === "IN_PROGRESS") return 1;
  if (job.linkedInspectionId && job.status === "BLOCKED") return 2;
  if (job.status === "BLOCKED") return 3;
  if (job.linkedInspectionId) return 4;
  if (job.scheduledStart <= now) return 5;
  return 6;
}

export function canLaunchJobChecklist(
  job: Pick<
    WorkerScheduleJob,
    "assigneeId" | "checklistType" | "linkedInspectionId" | "canStartChecklist" | "status"
  > | null,
  options: { isAdmin?: boolean } = {}
) {
  if (!job) return false;
  if (job.status === "COMPLETED" || job.status === "CANCELLED") return false;
  if (job.linkedInspectionId) return true;
  // Admins run jobs like cleaners, but may start unassigned jobs (as themselves).
  if (options.isAdmin === true) {
    return Boolean(job.checklistType !== null && job.canStartChecklist);
  }
  return Boolean(job.assigneeId && job.checklistType !== null && job.canStartChecklist);
}

export function getChecklistCtaLabel(
  job: Pick<WorkerScheduleJob, "linkedInspectionId" | "checklistType"> | null,
  isInspector = false,
  queued = false
) {
  if (!job) return "Open Checklist";
  if (queued) return "Checklist Queued";
  const noun = job.checklistType === "INSPECTION" || isInspector ? "Inspection" : "Checklist";
  return job.linkedInspectionId ? `Resume ${noun}` : `Start ${noun}`;
}

export function buildDirectionsHref(address?: string | null) {
  if (!address) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

export function useWorkerDashboardController() {
  const navigate = useNavigate();
  const { user, isAdmin, isCleaner, isInspector } = useCurrentUser();
  const isOnline = useNetworkStatus();
  const { items: outboxItems } = useOutboxItems({ includeResolved: true });

  const [scheduleAnchor] = useState(() => Date.now());
  const [selectedJobId, setSelectedJobId] = useState<Id<"jobs"> | null>(null);
  const [selectedDayIndex, setSelectedDayIndex] = useState(0);
  const [startingJobId, setStartingJobId] = useState<Id<"jobs"> | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState<WorkerEditableStatus | null>(null);
  const [celebration, setCelebration] = useState<CelebrationSignal | null>(null);

  const windowStart = useMemo(() => startOfDayLocal(new Date(scheduleAnchor)), [scheduleAnchor]);
  const windowEnd = useMemo(
    () => new Date(windowStart.getTime() + 13 * WORKER_DAY_MS + (23 * 60 + 59) * 60 * 1000),
    [windowStart]
  );
  const overdueWindowStart = useMemo(
    () => windowStart.getTime() - 7 * WORKER_DAY_MS,
    [windowStart]
  );

  const rawJobs = useQuery(api.jobs.listMyUpcoming, {
    from: overdueWindowStart,
    to: windowEnd.getTime(),
  }) as WorkerScheduleJob[] | undefined;

  const activeInspections = useQuery(api.inspections.listActive) as
    | ActiveInspectionSummary[]
    | undefined;

  const assignedProperties = useQuery(
    api.propertyAssignments.listMine,
    isAdmin ? "skip" : undefined
  ) as AssignedPropertyItem[] | undefined;

  const outboxOverlay = useMemo(() => buildJobStatusOverlay(outboxItems), [outboxItems]);

  const effectiveJobs = useMemo(() => {
    if (!rawJobs) return undefined;
    return rawJobs
      .filter((job) => job.status !== "CANCELLED")
      .map((job) => ({
        ...job,
        status: outboxOverlay.latestStatusByJobId.get(job._id) ?? job.status,
      }));
  }, [rawJobs, outboxOverlay.latestStatusByJobId]);

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, idx) => new Date(windowStart.getTime() + idx * WORKER_DAY_MS)),
    [windowStart]
  );

  const jobsByDay = useMemo(() => {
    const list = effectiveJobs ?? [];
    return weekDays.map((day) =>
      list
        .filter((job) => sameLocalDate(job.scheduledStart, day))
        .sort((a, b) => a.scheduledStart - b.scheduledStart)
    );
  }, [effectiveJobs, weekDays]);

  const todayStartMs = windowStart.getTime();
  const todayEndMs = endOfDayLocal(windowStart).getTime();

  const todayJobs = useMemo(
    () =>
      (effectiveJobs ?? [])
        .filter((job) => job.scheduledStart >= todayStartMs && job.scheduledStart <= todayEndMs)
        .sort((a, b) => a.scheduledStart - b.scheduledStart),
    [effectiveJobs, todayEndMs, todayStartMs]
  );

  const todayDone = useMemo(
    () => todayJobs.filter((job) => job.status === "COMPLETED").length,
    [todayJobs]
  );

  const progressPercent = todayJobs.length
    ? Math.round((todayDone / todayJobs.length) * 100)
    : 0;

  const actionableJobs = useMemo(() => {
    const now = Date.now();
    return (effectiveJobs ?? [])
      .filter((job) => job.checklistType !== null && job.status !== "COMPLETED")
      .slice()
      .sort((a, b) => {
        const rankDelta = workerFocusRank(a, now) - workerFocusRank(b, now);
        return rankDelta !== 0 ? rankDelta : a.scheduledStart - b.scheduledStart;
      });
  }, [effectiveJobs]);

  const prioritizedJob = useMemo(() => {
    if (actionableJobs.length > 0) return actionableJobs[0]!;
    const now = Date.now();
    return (
      (effectiveJobs ?? []).slice().sort((a, b) => {
        const rankDelta = workerFocusRank(a, now) - workerFocusRank(b, now);
        return rankDelta !== 0 ? rankDelta : a.scheduledStart - b.scheduledStart;
      })[0] ?? null
    );
  }, [actionableJobs, effectiveJobs]);

  const upcomingJobs = useMemo(
    () => (effectiveJobs ?? []).slice().sort((a, b) => a.scheduledStart - b.scheduledStart),
    [effectiveJobs]
  );

  useEffect(() => {
    if (!effectiveJobs || effectiveJobs.length === 0) {
      setSelectedJobId(null);
      return;
    }
    if (!selectedJobId || !effectiveJobs.some((job) => job._id === selectedJobId)) {
      setSelectedJobId(prioritizedJob?._id ?? effectiveJobs[0]!._id);
    }
  }, [effectiveJobs, prioritizedJob, selectedJobId]);

  const focusedJob = useMemo(
    () => upcomingJobs.find((job) => job._id === selectedJobId) ?? prioritizedJob,
    [prioritizedJob, selectedJobId, upcomingJobs]
  );

  useEffect(() => {
    if (!focusedJob) return;
    const dayIndex = weekDays.findIndex((day) => sameLocalDate(focusedJob.scheduledStart, day));
    if (dayIndex >= 0) {
      setSelectedDayIndex(dayIndex);
    }
  }, [focusedJob, weekDays]);

  const selectedJobDetailRaw = useQuery(
    api.jobs.getById,
    focusedJob?._id ? { jobId: focusedJob._id } : "skip"
  ) as WorkerJobDetail | null | undefined;

  const selectedJobDetail = useMemo(() => {
    if (!selectedJobDetailRaw) return selectedJobDetailRaw;
    return {
      ...selectedJobDetailRaw,
      status:
        outboxOverlay.latestStatusByJobId.get(selectedJobDetailRaw._id) ??
        selectedJobDetailRaw.status,
    };
  }, [outboxOverlay.latestStatusByJobId, selectedJobDetailRaw]);

  const createInspection = useMutation(api.inspections.create);
  const updateMyStatus = useMutation(api.jobs.updateMyStatus);

  const openOrStartChecklist = useCallback(
    async (
      job: Pick<
        WorkerScheduleJob,
        | "_id"
        | "propertyId"
        | "assigneeId"
        | "linkedInspectionId"
        | "checklistType"
        | "canStartChecklist"
        | "checklistStartBlockReason"
        | "canStartChecklistForAssignee"
      >
    ) => {
      if (job.linkedInspectionId) {
        navigate(`/checklists/${job.linkedInspectionId}`);
        return;
      }

      if (!job.checklistType) {
        toast.error("This job type does not support checklist execution");
        return;
      }

      if (!isAdmin && !job.assigneeId) {
        toast.error("This job must be assigned before a checklist can be started");
        return;
      }

      if (!job.canStartChecklist) {
        toast.error(job.checklistStartBlockReason ?? "This checklist is not ready to start");
        return;
      }

      // Admins run unassigned jobs (or jobs whose assignee can't take it right
      // now) as themselves; otherwise the backend starts it for the assignee.
      const runAsSelf =
        isAdmin && (!job.assigneeId || job.canStartChecklistForAssignee === false);
      const selfAssignee = runAsSelf && user?._id ? { assigneeId: user._id } : {};

      if (!isOnline) {
        await queueCreateInspection({
          propertyId: job.propertyId,
          type: job.checklistType,
          jobId: job._id,
          ...selfAssignee,
        });
        setCelebration((prev) => ({
          seq: (prev?.seq ?? 0) + 1,
          kind: "task",
          message: "Queued on phone!",
        }));
        toast.success("Checklist start queued for sync");
        return;
      }

      setStartingJobId(job._id);
      try {
        const inspectionId = await createInspection({
          propertyId: job.propertyId,
          type: job.checklistType,
          jobId: job._id,
          ...selfAssignee,
        });
        toast.success("Let's make it sparkle!");
        navigate(`/checklists/${inspectionId}`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to open checklist");
      } finally {
        setStartingJobId(null);
      }
    },
    [createInspection, isAdmin, isOnline, navigate, user?._id]
  );

  const changeJobStatus = useCallback(
    async (jobId: Id<"jobs">, status: WorkerEditableStatus) => {
      setUpdatingStatus(status);
      try {
        if (!isOnline) {
          await queueUpdateMyJobStatus({ jobId, status });
          toast.success(
            status === "IN_PROGRESS" ? "Status queued: in progress" : "Status queued: blocked"
          );
          return;
        }
        await updateMyStatus({ jobId, status });
        if (status === "IN_PROGRESS") {
          setCelebration((prev) => ({
            seq: (prev?.seq ?? 0) + 1,
            kind: "task",
            message: "Job underway!",
          }));
        }
        toast.success(status === "IN_PROGRESS" ? "Job marked in progress" : "Job marked blocked");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to update job status");
      } finally {
        setUpdatingStatus(null);
      }
    },
    [isOnline, updateMyStatus]
  );

  const scheduleQueueItems = useMemo(
    () =>
      outboxItems.filter(
        (item) =>
          item.type === "UPDATE_MY_JOB_STATUS" ||
          (item.type === "CREATE_INSPECTION" && !!item.payload.jobId)
      ),
    [outboxItems]
  );

  // Admins can run (and update status on) any open job, exactly like its cleaner.
  const focusedJobIsMine = Boolean(
    selectedJobDetail &&
      user?._id &&
      (isAdmin ||
        (
          selectedJobDetail.assigneeIds ??
          (selectedJobDetail.assigneeId ? [selectedJobDetail.assigneeId] : [])
        ).includes(user._id))
  );

  const summary = useMemo(() => {
    const list = effectiveJobs ?? [];
    return {
      total: list.length,
      inProgress: list.filter((j) => j.status === "IN_PROGRESS").length,
      blocked: list.filter((j) => j.status === "BLOCKED").length,
      readyToResume: list.filter((j) => Boolean(j.linkedInspectionId)).length,
    };
  }, [effectiveJobs]);

  return {
    user,
    isAdmin,
    isCleaner,
    isInspector,
    isOnline,
    outboxItems,
    scheduleQueueItems,
    queuedChecklistByJobId: outboxOverlay.queuedChecklistByJobId,
    effectiveJobs,
    todayJobs,
    todayDone,
    progressPercent,
    actionableJobs,
    prioritizedJob,
    upcomingJobs,
    weekDays,
    jobsByDay,
    selectedDayIndex,
    setSelectedDayIndex,
    selectedJobId,
    setSelectedJobId,
    focusedJob,
    selectedJobDetail,
    focusedJobIsMine,
    activeInspections,
    assignedProperties,
    startingJobId,
    updatingStatus,
    celebration,
    summary,
    openOrStartChecklist,
    changeJobStatus,
  };
}
