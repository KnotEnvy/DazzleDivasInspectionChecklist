import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { useNavigate } from "react-router-dom";
import type { Id } from "convex/_generated/dataModel";
import { api } from "convex/_generated/api";
import toast from "react-hot-toast";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useCachedQuery } from "@/hooks/useCachedQuery";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { useOutboxItems } from "@/hooks/useOutboxItems";
import { useOfflineSync } from "@/app/OfflineSyncProvider";
import { readCache } from "@/lib/offlineCache";
import { sortJobsByStart } from "@/lib/dayOrder";
import { queueUpdateMyJobStatus } from "@/lib/offlineOutbox";
import { buildJobStatusOverlay } from "@/lib/offlineInspectionState";
import { isLikelyNetworkFailure } from "@/lib/offlineReplay";
import { OFFLINE_CACHE_KEYS } from "@/lib/offlinePrewarmer";
import {
  listProvisionalChecklistsForUser,
  type ProvisionalChecklistRecord,
} from "@/lib/offlineProvisionalChecklist";
import { startChecklistOffline } from "@/lib/offlineTemplateResolver";
import { triggerHaptic } from "@/lib/nativeBridge";
import type {
  ActiveInspectionSummary,
  AssignedPropertyItem,
  CelebrationSignal,
  JobEntryInfo,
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

export function formatWorkerTimeRange(
  job: Pick<WorkerScheduleJob, "scheduledStart" | "scheduledEnd">
) {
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
  if (job.linkedInspectionId) {
    const noun = job.checklistType === "INSPECTION" || isInspector ? "Inspection" : "Checklist";
    return `Resume ${noun}`;
  }
  if (queued) return "Checklist Queued";
  const noun = job.checklistType === "INSPECTION" || isInspector ? "Inspection" : "Checklist";
  return `Start ${noun}`;
}

/** Job cards whose cached entry details are looked up for the quick entry chip. */
const MAX_ENTRY_LOOKUP_JOBS = 60;

function trimmed(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  return text.length > 0 ? text : undefined;
}

/** Picks the address / entry fields a job card needs out of a job detail (live or cached). */
export function pickJobEntryInfo(
  detail: Pick<WorkerJobDetail, "property"> | null | undefined
): JobEntryInfo | null {
  const property = detail?.property;
  if (!property) return null;
  const info: JobEntryInfo = {
    address: trimmed(property.address),
    entryMethod: trimmed(property.entryMethod),
    accessInstructions: trimmed(property.accessInstructions),
  };
  return info.address || info.entryMethod || info.accessInstructions ? info : null;
}

function sameJobEntryInfo(a: JobEntryInfo | null | undefined, b: JobEntryInfo | null | undefined) {
  if (!a || !b) return !a && !b;
  return (
    a.address === b.address &&
    a.entryMethod === b.entryMethod &&
    a.accessInstructions === b.accessInstructions
  );
}

/**
 * Entry info carried directly on schedule list items (jobs.listMyUpcoming).
 * Returns null when the list item predates the field (older cached payloads),
 * so callers fall back to the per-job detail cache.
 */
export function pickListEntryInfo(
  job: Pick<
    WorkerScheduleJob,
    "propertyAddress" | "propertyEntryMethod" | "propertyAccessInstructions"
  >
): JobEntryInfo | null {
  const entryMethod = trimmed(job.propertyEntryMethod);
  const accessInstructions = trimmed(job.propertyAccessInstructions);
  if (!entryMethod && !accessInstructions) return null;
  return { address: trimmed(job.propertyAddress), entryMethod, accessInstructions };
}

/**
 * Which jobs to look up entry details for: today onward first (what the crew is
 * about to drive to), then carried-over work, capped so an admin's full
 * dispatch window does not turn into hundreds of cache reads.
 */
export function selectEntryLookupJobIds(
  jobs: ReadonlyArray<Pick<WorkerScheduleJob, "_id" | "scheduledStart" | "status">>,
  todayStartMs: number,
  limit: number = MAX_ENTRY_LOOKUP_JOBS
): string[] {
  const open = jobs.filter((job) => job.status !== "COMPLETED" && job.status !== "CANCELLED");
  const upcoming = sortJobsByStart(open.filter((job) => job.scheduledStart >= todayStartMs));
  const earlier = sortJobsByStart(open.filter((job) => !(job.scheduledStart >= todayStartMs)));
  return [...upcoming, ...earlier].slice(0, Math.max(0, limit)).map((job) => String(job._id));
}

export function useWorkerDashboardController() {
  const navigate = useNavigate();
  const { user, isAdmin, isCleaner, isInspector } = useCurrentUser();
  const isOnline = useNetworkStatus();
  const { items: outboxItems } = useOutboxItems({ includeResolved: true });
  const { offlinePack } = useOfflineSync();

  const [scheduleAnchor] = useState(() => Date.now());
  const [selectedJobId, setSelectedJobId] = useState<Id<"jobs"> | null>(null);
  const [selectedDayIndex, setSelectedDayIndex] = useState(0);
  const [startingJobId, setStartingJobId] = useState<Id<"jobs"> | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState<WorkerEditableStatus | null>(null);
  const [celebration, setCelebration] = useState<CelebrationSignal | null>(null);
  const [provisionalChecklists, setProvisionalChecklists] = useState<
    ProvisionalChecklistRecord[]
  >([]);

  // Load any offline-started provisional checklists so they show immediately on Today / Active!
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      void listProvisionalChecklistsForUser(user?._id ?? null).then((records) => {
        if (!cancelled) setProvisionalChecklists(records);
      });
    };
    load();
    window.addEventListener("dazzle:provisional-changed", load);
    return () => {
      cancelled = true;
      window.removeEventListener("dazzle:provisional-changed", load);
    };
  }, [user?._id]);

  const windowStart = useMemo(() => startOfDayLocal(new Date(scheduleAnchor)), [scheduleAnchor]);
  const windowEnd = useMemo(
    () => new Date(windowStart.getTime() + 13 * WORKER_DAY_MS + (23 * 60 + 59) * 60 * 1000),
    [windowStart]
  );
  const overdueWindowStart = useMemo(
    () => windowStart.getTime() - 7 * WORKER_DAY_MS,
    [windowStart]
  );

  const { data: rawJobs } = useCachedQuery(
    api.jobs.listMyUpcoming,
    {
      from: overdueWindowStart,
      to: windowEnd.getTime(),
    },
    {
      cacheKey: OFFLINE_CACHE_KEYS.upcomingJobs,
      category: "schedule",
      userId: user?._id ?? null,
    }
  );

  const { data: queriedActiveInspections } = useCachedQuery(
    api.inspections.listActive,
    {},
    {
      cacheKey: OFFLINE_CACHE_KEYS.activeInspections,
      category: "inspection",
      userId: user?._id ?? null,
    }
  );

  const { data: assignedProperties } = useCachedQuery(
    api.propertyAssignments.listMine,
    isAdmin ? "skip" : {},
    {
      cacheKey: isAdmin ? null : OFFLINE_CACHE_KEYS.assignedProperties,
      category: "properties",
      userId: user?._id ?? null,
    }
  );

  const provisionalByJobId = useMemo(() => {
    const map = new Map<string, ProvisionalChecklistRecord>();
    for (const record of provisionalChecklists) {
      if (record.jobId) map.set(record.jobId, record);
    }
    return map;
  }, [provisionalChecklists]);

  // Merge offline-started provisional checklists right into Active Checklists!
  const activeInspections = useMemo<ActiveInspectionSummary[] | undefined>(() => {
    const base = (queriedActiveInspections ?? []) as ActiveInspectionSummary[];
    if (queriedActiveInspections === undefined && provisionalChecklists.length === 0) {
      return undefined;
    }
    const existingIds = new Set(base.map((item) => String(item._id)));
    const localSummaries: ActiveInspectionSummary[] = provisionalChecklists
      .filter((record) => !existingIds.has(record.localInspectionId))
      .map((record) => ({
        _id: record.localInspectionId as Id<"inspections">,
        _creationTime: record.createdAt,
        propertyName: record.propertyName,
        type: record.type,
        status: "IN_PROGRESS",
        assigneeName: record.assigneeName,
      }));
    return [...localSummaries, ...base];
  }, [provisionalChecklists, queriedActiveInspections]);

  const outboxOverlay = useMemo(() => buildJobStatusOverlay(outboxItems), [outboxItems]);

  const effectiveJobs = useMemo(() => {
    if (!rawJobs) return undefined;
    return (rawJobs as WorkerScheduleJob[])
      .filter((job) => job.status !== "CANCELLED")
      .map((job) => {
        const provisional = provisionalByJobId.get(String(job._id));
        return {
          ...job,
          linkedInspectionId:
            job.linkedInspectionId ??
            (provisional ? (provisional.localInspectionId as Id<"inspections">) : undefined),
          status:
            outboxOverlay.latestStatusByJobId.get(job._id) ??
            (provisional && job.status === "SCHEDULED" ? "IN_PROGRESS" : job.status),
        };
      });
  }, [outboxOverlay.latestStatusByJobId, provisionalByJobId, rawJobs]);

  const weekDays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, idx) => new Date(windowStart.getTime() + idx * WORKER_DAY_MS)),
    [windowStart]
  );

  const jobsByDay = useMemo(() => {
    const list = effectiveJobs ?? [];
    return weekDays.map((day) =>
      sortJobsByStart(list.filter((job) => sameLocalDate(job.scheduledStart, day)))
    );
  }, [effectiveJobs, weekDays]);

  const todayStartMs = windowStart.getTime();
  const todayEndMs = endOfDayLocal(windowStart).getTime();

  const todayJobs = useMemo(
    () =>
      sortJobsByStart(
        (effectiveJobs ?? []).filter(
          (job) => job.scheduledStart >= todayStartMs && job.scheduledStart <= todayEndMs
        )
      ),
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

  const upcomingJobs = useMemo(() => sortJobsByStart(effectiveJobs ?? []), [effectiveJobs]);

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

  const { data: selectedJobDetailRaw } = useCachedQuery(
    api.jobs.getById,
    focusedJob?._id ? { jobId: focusedJob._id } : "skip",
    {
      cacheKey: focusedJob?._id ? OFFLINE_CACHE_KEYS.jobDetail(focusedJob._id) : null,
      category: "jobDetail",
      userId: user?._id ?? null,
    }
  );

  const selectedJobDetail = useMemo(() => {
    if (!selectedJobDetailRaw) return selectedJobDetailRaw as WorkerJobDetail | null | undefined;
    const raw = selectedJobDetailRaw as WorkerJobDetail;
    const provisional = provisionalByJobId.get(String(raw._id));
    return {
      ...raw,
      linkedInspectionId:
        raw.linkedInspectionId ??
        (provisional ? (provisional.localInspectionId as Id<"inspections">) : undefined),
      status:
        outboxOverlay.latestStatusByJobId.get(raw._id) ??
        (provisional && raw.status === "SCHEDULED" ? "IN_PROGRESS" : raw.status),
    };
  }, [outboxOverlay.latestStatusByJobId, provisionalByJobId, selectedJobDetailRaw]);

  // Quick entry chips on job cards. The schedule list carries no access details,
  // so they come from the per-job detail cache the offline shift pack already
  // fills (no extra subscriptions, and it works with no signal). The focused
  // job's live detail always wins.
  const entryLookupKey = useMemo(
    () => selectEntryLookupJobIds(effectiveJobs ?? [], todayStartMs).join(","),
    [effectiveJobs, todayStartMs]
  );
  const [cachedEntryByJobId, setCachedEntryByJobId] = useState<ReadonlyMap<string, JobEntryInfo>>(
    () => new Map()
  );
  const cacheUserId = user?._id ?? null;
  const offlinePackSyncedAt = offlinePack.lastSyncedAt;

  useEffect(() => {
    if (!entryLookupKey) {
      setCachedEntryByJobId((prev) => (prev.size === 0 ? prev : new Map()));
      return;
    }
    let cancelled = false;
    const jobIds = entryLookupKey.split(",");
    void Promise.all(
      jobIds.map(async (jobId) => {
        const hit = await readCache<WorkerJobDetail>(OFFLINE_CACHE_KEYS.jobDetail(jobId), {
          userId: cacheUserId,
        });
        return [jobId, pickJobEntryInfo(hit?.data)] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      const next = new Map<string, JobEntryInfo>();
      for (const [jobId, info] of entries) {
        if (info) next.set(jobId, info);
      }
      setCachedEntryByJobId(next);
    });
    return () => {
      cancelled = true;
    };
  }, [cacheUserId, entryLookupKey, offlinePackSyncedAt]);

  const entryByJobId = useMemo<ReadonlyMap<string, JobEntryInfo>>(() => {
    if (!selectedJobDetail) return cachedEntryByJobId;
    const jobId = String(selectedJobDetail._id);
    const liveInfo = pickJobEntryInfo(selectedJobDetail);
    if (sameJobEntryInfo(cachedEntryByJobId.get(jobId), liveInfo)) return cachedEntryByJobId;
    const next = new Map(cachedEntryByJobId);
    if (liveInfo) next.set(jobId, liveInfo);
    else next.delete(jobId);
    return next;
  }, [cachedEntryByJobId, selectedJobDetail]);

  // Keep details seen for a focused job on its card after focus moves on.
  useEffect(() => {
    setCachedEntryByJobId((prev) => (prev === entryByJobId ? prev : entryByJobId));
  }, [entryByJobId]);

  // Live list data (listMyUpcoming now carries entry fields) covers every card;
  // the cache/focused-detail map fills gaps for older cached list payloads.
  const cardEntryByJobId = useMemo<ReadonlyMap<string, JobEntryInfo>>(() => {
    const jobs = effectiveJobs ?? [];
    let next: Map<string, JobEntryInfo> | null = null;
    for (const job of jobs) {
      const jobId = String(job._id);
      if (selectedJobDetail && String(selectedJobDetail._id) === jobId) continue;
      const info = pickListEntryInfo(job as WorkerScheduleJob);
      if (!info || sameJobEntryInfo(entryByJobId.get(jobId), info)) continue;
      next ??= new Map(entryByJobId);
      next.set(jobId, info);
    }
    return next ?? entryByJobId;
  }, [effectiveJobs, entryByJobId, selectedJobDetail]);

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
      > &
        Partial<
          Pick<
            WorkerScheduleJob,
            "propertyName" | "propertyBedrooms" | "propertyBathrooms" | "assigneeName"
          >
        >
    ) => {
      if (job.linkedInspectionId) {
        triggerHaptic("light");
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

      const runAsSelf =
        isAdmin && (!job.assigneeId || job.canStartChecklistForAssignee === false);
      const selfAssignee = runAsSelf && user?._id ? { assigneeId: user._id } : {};

      const launchOffline = async () => {
        const result = await startChecklistOffline({
          ownerId: user?._id ?? "anonymous",
          propertyId: String(job.propertyId),
          propertyName: job.propertyName ?? focusedJob?.propertyName ?? "Property Checklist",
          type: job.checklistType!,
          jobId: String(job._id),
          ...selfAssignee,
          assigneeName: runAsSelf
            ? user?.name ?? "Admin"
            : job.assigneeName ?? user?.name ?? "Crew",
          bedrooms: job.propertyBedrooms,
          bathrooms: job.propertyBathrooms,
        });
        triggerHaptic("success");
        if (result.localInspectionId) {
          toast.success("Started offline! Work & photos will sync automatically.");
          navigate(`/checklists/${result.localInspectionId}`);
        } else {
          setCelebration((prev) => ({
            seq: (prev?.seq ?? 0) + 1,
            kind: "task",
            message: "Queued on phone!",
          }));
          toast.success("Checklist start queued for sync");
        }
      };

      if (!isOnline) {
        await launchOffline();
        return;
      }

      setStartingJobId(job._id);
      triggerHaptic("medium");
      try {
        const inspectionId = await createInspection({
          propertyId: job.propertyId,
          type: job.checklistType,
          jobId: job._id,
          ...selfAssignee,
        });
        triggerHaptic("success");
        toast.success("Let's make it sparkle!");
        navigate(`/checklists/${inspectionId}`);
      } catch (error) {
        if (isLikelyNetworkFailure(error)) {
          await launchOffline();
          return;
        }
        triggerHaptic("error");
        toast.error(error instanceof Error ? error.message : "Failed to open checklist");
      } finally {
        setStartingJobId(null);
      }
    },
    [createInspection, focusedJob?.propertyName, isAdmin, isOnline, navigate, user?._id, user?.name]
  );

  const changeJobStatus = useCallback(
    async (jobId: Id<"jobs">, status: WorkerEditableStatus) => {
      setUpdatingStatus(status);
      triggerHaptic(status === "IN_PROGRESS" ? "medium" : "warning");
      try {
        if (!isOnline) {
          await queueUpdateMyJobStatus({ jobId, status });
          toast.success(
            status === "IN_PROGRESS" ? "Status saved on phone: in progress" : "Status saved on phone: blocked"
          );
          return;
        }
        try {
          await updateMyStatus({ jobId, status });
        } catch (error) {
          if (!isLikelyNetworkFailure(error)) throw error;
          await queueUpdateMyJobStatus({ jobId, status });
          toast.success("Saved on phone — will sync automatically");
          return;
        }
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
    entryByJobId: cardEntryByJobId,
    focusedJobIsMine,
    activeInspections,
    assignedProperties: assignedProperties as AssignedPropertyItem[] | undefined,
    startingJobId,
    updatingStatus,
    celebration,
    summary,
    openOrStartChecklist,
    changeJobStatus,
  };
}
