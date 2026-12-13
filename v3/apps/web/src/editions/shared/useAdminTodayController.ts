import { useCallback, useMemo, useState } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useCachedQuery } from "@/hooks/useCachedQuery";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { OFFLINE_CACHE_KEYS } from "@/lib/offlinePrewarmer";
import { startChecklistOffline } from "@/lib/offlineTemplateResolver";
import { isLikelyNetworkFailure } from "@/lib/offlineReplay";
import { triggerHaptic } from "@/lib/nativeBridge";
import { getTimeGreeting } from "@/lib/motivation";
import type {
  ActiveInspectionSummary,
  AdminDispatchJob,
  AdminStatsSummary,
  CelebrationSignal,
  CompletedInspectionSummary,
  FinanceOverviewSummary,
  InvoiceFinanceSummary,
  PulseFilter,
  StaffUser,
  StaffWithDayCounts,
} from "@/editions/shared/types";

const DEFAULT_HOLDER = "Victoria";

export function startOfTodayMs() {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function startOfLocalDay(date: Date) {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

export function endOfLocalDay(date: Date) {
  const next = new Date(date);
  next.setHours(23, 59, 59, 999);
  return next;
}

export function addLocalDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function formatLocalIsoDate(timestamp: number) {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function sameLocalDay(left: number, right: number) {
  const leftDate = new Date(left);
  const rightDate = new Date(right);
  return (
    leftDate.getFullYear() === rightDate.getFullYear() &&
    leftDate.getMonth() === rightDate.getMonth() &&
    leftDate.getDate() === rightDate.getDate()
  );
}

export function formatAdminCurrency(value?: number) {
  if (value === undefined) return "...";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(value);
}

export function formatAdminTime(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function formatCompletedWhen(timestamp: number, todayStart: number) {
  const date = new Date(timestamp);
  if (sameLocalDay(timestamp, todayStart)) {
    return `Today · ${date.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    })}`;
  }
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function adminFirstName(name: string) {
  return name.trim().split(/\s+/)[0] || name;
}

export function staffInitials(name: string) {
  return name
    .split(" ")
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function getJobAssigneeIds(job: Pick<AdminDispatchJob, "assigneeId" | "assigneeIds">) {
  return job.assigneeIds && job.assigneeIds.length > 0
    ? job.assigneeIds
    : job.assigneeId
      ? [job.assigneeId]
      : [];
}

export function isUnassignedActiveJob(
  job: Pick<AdminDispatchJob, "status" | "assigneeId" | "assigneeIds">
) {
  return (
    job.status !== "CANCELLED" &&
    job.status !== "COMPLETED" &&
    getJobAssigneeIds(job).length === 0
  );
}

export function isOpenDispatchWork(job: Pick<AdminDispatchJob, "status">) {
  return job.status === "SCHEDULED" || job.status === "BLOCKED";
}

export function isJobNeedingDispatch(
  job: Pick<AdminDispatchJob, "status" | "assigneeId" | "assigneeIds">
) {
  return isUnassignedActiveJob(job) || job.status === "BLOCKED";
}

export function eligibleRoleForJob(
  job: Pick<AdminDispatchJob, "checklistType" | "jobType">
): StaffUser["role"] | null {
  if (job.checklistType === "INSPECTION" || job.jobType === "INSPECTION") return "INSPECTOR";
  if (job.checklistType === "CLEANING") return "CLEANER";
  return null;
}

export function formatJobAssigneeLabel(
  job: Pick<AdminDispatchJob, "assigneeName" | "assigneeNames">
) {
  if (job.assigneeNames && job.assigneeNames.length > 0) {
    return job.assigneeNames.map(adminFirstName).join(" + ");
  }
  return job.assigneeName ? adminFirstName(job.assigneeName) : "";
}

export function buildAdminJobDestination(
  job: Pick<AdminDispatchJob, "_id" | "status" | "linkedInspectionId" | "scheduledStart">
) {
  if (job.status === "IN_PROGRESS" && job.linkedInspectionId) {
    return `/checklists/${job.linkedInspectionId}`;
  }
  if (job.status === "COMPLETED") {
    return job.linkedInspectionId ? `/checklists/${job.linkedInspectionId}` : "/history";
  }
  const day = formatLocalIsoDate(job.scheduledStart);
  return `/schedule?jobId=${encodeURIComponent(job._id)}&on=${day}#dispatch-drawer`;
}

export function getAdminJobActionLabel(
  job: Pick<AdminDispatchJob, "status" | "linkedInspectionId" | "assigneeId" | "assigneeIds">
) {
  if (job.status === "IN_PROGRESS" && job.linkedInspectionId) return "Live checklist";
  if (job.status === "COMPLETED") {
    return job.linkedInspectionId ? "Review & photos" : "View history";
  }
  if (isUnassignedActiveJob(job)) return "Assign / reschedule";
  if (job.status === "BLOCKED") return "Resolve in dispatch";
  return "Dispatch / reschedule";
}

/**
 * Job-attached checklist action for admin Today cards. "start" when an open,
 * checklist-eligible job has no checklist yet; "resume" when an open job has a
 * checklist the main card link doesn't already open (it does while IN_PROGRESS).
 */
export function getJobChecklistCardAction(
  job: Pick<AdminDispatchJob, "status" | "checklistType" | "linkedInspectionId">
): "start" | "resume" | null {
  if (job.status === "COMPLETED" || job.status === "CANCELLED") return null;
  if (job.linkedInspectionId) return job.status === "IN_PROGRESS" ? null : "resume";
  return job.checklistType !== null ? "start" : null;
}

type WorkOrderTodayRow = {
  id: string;
  state: "pending" | "approved" | "stale" | "review" | "ignored";
  action?: "schedule" | "reschedule" | "cancel";
  summary?: string;
  unit?: string;
  workDate?: string;
};
type GmailStatusSummary = {
  configured: boolean;
  mailboxLabel: string;
  defaultAssigneeName: string | null;
};

export function useAdminTodayController(activeInspectionsProp?: ActiveInspectionSummary[]) {
  const [todayStart] = useState(startOfTodayMs);
  const [greeting] = useState(getTimeGreeting);
  const [operationsDay, setOperationsDay] = useState(todayStart);
  const [pulseFilter, setPulseFilter] = useState<PulseFilter>("ALL");
  const [showFinanceTotals, setShowFinanceTotals] = useState(false);
  const [savingAssignJobId, setSavingAssignJobId] = useState<string | null>(null);
  const [celebration, setCelebration] = useState<CelebrationSignal | null>(null);
  const [startingChecklistJobId, setStartingChecklistJobId] = useState<string | null>(null);
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const isOnline = useNetworkStatus();

  const dispatchWindow = useMemo(() => {
    const startDate = new Date(todayStart);
    return {
      from: todayStart,
      to: endOfLocalDay(addLocalDays(startDate, 6)).getTime(),
    };
  }, [todayStart]);

  const financeWindow = useMemo(() => {
    const startDate = new Date(todayStart);
    const monthStart = new Date(startDate.getFullYear(), startDate.getMonth(), 1).getTime();
    const twoWeeksAgo = startOfLocalDay(addLocalDays(startDate, -14)).getTime();
    return {
      from: Math.min(monthStart, twoWeeksAgo),
      to: dispatchWindow.to,
    };
  }, [dispatchWindow.to, todayStart]);

  const { data: queriedActive } = useCachedQuery(
    api.inspections.listActive,
    activeInspectionsProp === undefined ? {} : "skip",
    {
      cacheKey: activeInspectionsProp === undefined ? OFFLINE_CACHE_KEYS.activeInspections : null,
      category: "inspection",
      userId: user?._id ?? null,
    }
  );
  const activeInspections = (activeInspectionsProp ?? queriedActive) as
    | ActiveInspectionSummary[]
    | undefined;

  const { data: adminStats } = useCachedQuery(api.admin.stats, {}, {
    cacheKey: OFFLINE_CACHE_KEYS.adminStats,
    category: "admin",
    userId: user?._id ?? null,
  }) as { data: AdminStatsSummary | undefined };
  const { data: adminDispatch } = useCachedQuery(api.jobs.listAdminDispatch, dispatchWindow, {
    cacheKey: OFFLINE_CACHE_KEYS.adminDispatchWeek,
    category: "admin",
    userId: user?._id ?? null,
  }) as { data: AdminDispatchJob[] | undefined };
  const { data: allStaff } = useCachedQuery(api.users.listActiveStaff, {}, {
    cacheKey: OFFLINE_CACHE_KEYS.activeStaff,
    category: "admin",
    userId: user?._id ?? null,
  }) as { data: StaffUser[] | undefined };
  const { data: workOrderRows } = useCachedQuery(
    api.workOrderUpdates.list,
    { view: "today" },
    {
      cacheKey: OFFLINE_CACHE_KEYS.workOrderToday,
      category: "admin",
      userId: user?._id ?? null,
    }
  ) as { data: WorkOrderTodayRow[] | undefined };
  const { data: gmailStatus } = useCachedQuery(
    api.workOrderUpdates.gmailStatus,
    {},
    {
      cacheKey: OFFLINE_CACHE_KEYS.gmailStatus,
      category: "admin",
      userId: user?._id ?? null,
    }
  ) as { data: GmailStatusSummary | undefined };
  const financeOverview = useQuery(
    api.finance.getOverview,
    showFinanceTotals ? financeWindow : "skip"
  ) as FinanceOverviewSummary | undefined;
  const invoiceSummary = useQuery(
    api.invoices.getFinanceSummary,
    showFinanceTotals ? {} : "skip"
  ) as InvoiceFinanceSummary | undefined;
  const { results: recentCompleted, status: completedStatus } = usePaginatedQuery(
    api.inspections.listCompletedPaginated,
    {},
    { initialNumItems: 6 }
  ) as {
    results: CompletedInspectionSummary[];
    status: "LoadingFirstPage" | "CanLoadMore" | "LoadingMore" | "Exhausted";
  };

  const reassignMut = useMutation(api.jobs.reassign);
  const createInspection = useMutation(api.inspections.create);

  // Exclude cancelled jobs from all Today / 7-day operations views!
  const weekJobs = useMemo(
    () =>
      (adminDispatch ?? [])
        .filter((job) => job.status !== "CANCELLED")
        .sort((a, b) => a.scheduledStart - b.scheduledStart),
    [adminDispatch]
  );

  const todayJobs = useMemo(
    () => weekJobs.filter((job) => sameLocalDay(job.scheduledStart, todayStart)),
    [todayJobsDep(weekJobs, todayStart), todayStart, weekJobs]
  );

  const dayJobs = useMemo(
    () => weekJobs.filter((job) => sameLocalDay(job.scheduledStart, operationsDay)),
    [operationsDay, weekJobs]
  );

  const operationsIsToday = sameLocalDay(operationsDay, todayStart);
  const activeStaff = useMemo(
    () => (allStaff ?? []).filter((member) => member.isActive),
    [allStaff]
  );

  const holderName = gmailStatus?.defaultAssigneeName?.trim() || DEFAULT_HOLDER;
  const holderFirst = adminFirstName(holderName);
  const holderStaff = useMemo(
    () =>
      activeStaff.find((m) => m.name.toLowerCase() === holderName.toLowerCase()) ??
      activeStaff.find((m) => adminFirstName(m.name).toLowerCase() === holderFirst.toLowerCase()),
    [activeStaff, holderFirst, holderName]
  );

  const isHeldByHolder = useCallback(
    (job: AdminDispatchJob) => {
      const ids = getJobAssigneeIds(job);
      if (holderStaff) return ids.includes(holderStaff._id);
      const names = job.assigneeNames?.length
        ? job.assigneeNames
        : job.assigneeName
          ? [job.assigneeName]
          : [];
      return names.some((n) => adminFirstName(n).toLowerCase() === holderFirst.toLowerCase());
    },
    [holderFirst, holderStaff]
  );

  const holderQueue = useMemo(
    () => weekJobs.filter((job) => isOpenDispatchWork(job) && isHeldByHolder(job)),
    [isHeldByHolder, weekJobs]
  );

  const unassignedToday = useMemo(
    () => todayJobs.filter(isUnassignedActiveJob),
    [todayJobs]
  );
  const blockedToday = useMemo(
    () => todayJobs.filter((job) => job.status === "BLOCKED"),
    [todayJobs]
  );
  const inProgressToday = useMemo(
    () => todayJobs.filter((job) => job.status === "IN_PROGRESS"),
    [todayJobs]
  );
  const completedToday = useMemo(
    () => todayJobs.filter((job) => job.status === "COMPLETED"),
    [todayJobs]
  );
  const b2bUrgentToday = useMemo(
    () =>
      todayJobs.filter(
        (job) => job.isBackToBack && job.status !== "COMPLETED" && !isUnassignedActiveJob(job)
      ),
    [todayJobs]
  );
  const needsAttention = useMemo(
    () => [
      ...unassignedToday,
      ...blockedToday.filter((job) => getJobAssigneeIds(job).length > 0),
    ],
    [blockedToday, unassignedToday]
  );
  const urgentTodayCount = useMemo(
    () => new Set([...needsAttention, ...b2bUrgentToday].map((job) => job._id)).size,
    [b2bUrgentToday, needsAttention]
  );

  const decisionsCount = useMemo(
    () => workOrderRows?.filter((row) => row.state === "pending").length,
    [workOrderRows]
  );

  const scopeJobs = pulseFilter === "HOLDER" ? holderQueue : dayJobs;
  const filteredJobs = useMemo(
    () =>
      scopeJobs.filter((job) => {
        if (pulseFilter === "NEEDS_DISPATCH") return isJobNeedingDispatch(job);
        if (pulseFilter === "ACTIVE") return job.status === "IN_PROGRESS";
        if (pulseFilter === "COMPLETED") return job.status === "COMPLETED";
        return true;
      }),
    [pulseFilter, scopeJobs]
  );

  const tabCounts: Record<PulseFilter, number> = useMemo(
    () => ({
      ALL: dayJobs.length,
      HOLDER: holderQueue.length,
      NEEDS_DISPATCH: dayJobs.filter(isJobNeedingDispatch).length,
      ACTIVE: dayJobs.filter((j) => j.status === "IN_PROGRESS").length,
      COMPLETED: dayJobs.filter((j) => j.status === "COMPLETED").length,
    }),
    [dayJobs, holderQueue.length]
  );

  const staffWithCounts: StaffWithDayCounts[] = useMemo(
    () =>
      activeStaff
        .map((member) => {
          const memberJobs = dayJobs.filter((job) => getJobAssigneeIds(job).includes(member._id));
          return {
            ...member,
            dayJobCount: memberJobs.length,
            inProgressCount: memberJobs.filter((j) => j.status === "IN_PROGRESS").length,
          };
        })
        .sort((a, b) => b.dayJobCount - a.dayJobCount),
    [activeStaff, dayJobs]
  );

  const weekDays = useMemo(() => {
    const todayDate = new Date(todayStart);
    return Array.from({ length: 7 }, (_, index) => {
      const date = startOfLocalDay(addLocalDays(todayDate, index));
      const jobsForDay = weekJobs.filter((job) => sameLocalDay(job.scheduledStart, date.getTime()));
      return {
        date,
        jobs: jobsForDay,
        unassigned: jobsForDay.filter(isUnassignedActiveJob).length,
        held: jobsForDay.filter((job) => isOpenDispatchWork(job) && isHeldByHolder(job)).length,
        b2b: jobsForDay.filter((job) => job.isBackToBack).length,
      };
    });
  }, [isHeldByHolder, todayStart, weekJobs]);

  const maxJobsInDay = Math.max(1, ...weekDays.map((d) => d.jobs.length));
  const selectedDayIso = formatLocalIsoDate(operationsDay);
  const selectedDayLabel = operationsIsToday
    ? "Today"
    : new Date(operationsDay).toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
      });

  const awaitingFinance = useMemo(
    () => recentCompleted.filter((item) => !item.financialApproved).length,
    [recentCompleted]
  );

  const reassignJob = useCallback(
    async (job: AdminDispatchJob, nextAssigneeId: string) => {
      const currentIds = getJobAssigneeIds(job);
      const current = currentIds[0] ?? "";
      if (nextAssigneeId === current) return;

      setSavingAssignJobId(job._id);
      try {
        await reassignMut({ jobId: job._id as any, assigneeId: (nextAssigneeId || null) as any });
        const assignedMember = activeStaff.find((m) => m._id === nextAssigneeId);
        if (assignedMember) {
          setCelebration((prev) => ({
            seq: (prev?.seq ?? 0) + 1,
            kind: "dispatch",
            message: `Assigned to ${adminFirstName(assignedMember.name)}!`,
          }));
        }
        toast.success(
          assignedMember
            ? `${job.propertyName} assigned to ${adminFirstName(assignedMember.name)}`
            : `${job.propertyName} is now unassigned`
        );
      } catch (error) {
        const msg =
          error instanceof Error
            ? error.message
                .replace(/^\[CONVEX[^\]]*\]\s*/i, "")
                .replace(/^.*Uncaught Error:\s*/i, "")
                .split("\n")[0]
            : "";
        toast.error(
          msg && msg.length < 160
            ? msg
            : "Could not reassign. Open the dispatch drawer to try again."
        );
      } finally {
        setSavingAssignJobId(null);
      }
    },
    [activeStaff, reassignMut]
  );

  // Checklists are attached to jobs: start (or resume) one straight from a job card.
  const startJobChecklist = useCallback(
    async (job: AdminDispatchJob) => {
      if (job.linkedInspectionId) {
        navigate(`/checklists/${job.linkedInspectionId}`);
        return;
      }
      const checklistType = job.checklistType;
      if (
        (checklistType !== "CLEANING" && checklistType !== "INSPECTION") ||
        job.status === "COMPLETED" ||
        job.status === "CANCELLED"
      ) {
        toast.error("This job can't start a checklist.");
        return;
      }
      // Unassigned jobs, or jobs whose assignee can't take it right now, run as the admin.
      const needsSelf =
        getJobAssigneeIds(job).length === 0 || job.canStartChecklistForAssignee === false;

      const launchOffline = async () => {
        const result = await startChecklistOffline({
          ownerId: user?._id ?? "admin",
          propertyId: String(job.propertyId),
          propertyName: job.propertyName,
          type: checklistType,
          jobId: String(job._id),
          ...(needsSelf && user?._id ? { assigneeId: user._id } : {}),
          assigneeName: needsSelf
            ? user?.name ?? "Admin"
            : job.assigneeName ?? user?.name ?? "Admin",
        });
        triggerHaptic("success");
        if (result.localInspectionId) {
          toast.success("Started offline! Work & photos will sync automatically.");
          navigate(`/checklists/${result.localInspectionId}`);
        } else {
          toast.success("Checklist start queued for sync");
        }
      };

      if (!isOnline) {
        await launchOffline();
        return;
      }

      setStartingChecklistJobId(job._id);
      triggerHaptic("medium");
      try {
        const inspectionId = await createInspection({
          propertyId: job.propertyId as Id<"properties">,
          type: checklistType,
          jobId: job._id as Id<"jobs">,
          ...(needsSelf && user?._id ? { assigneeId: user._id } : {}),
        });
        triggerHaptic("success");
        toast.success("Checklist started — let's make it sparkle!");
        navigate(`/checklists/${inspectionId}`);
      } catch (error) {
        if (isLikelyNetworkFailure(error)) {
          await launchOffline();
          return;
        }
        toast.error(error instanceof Error ? error.message : "Could not start the checklist.");
      } finally {
        setStartingChecklistJobId(null);
      }
    },
    [createInspection, isOnline, navigate, user?._id, user?.name]
  );

  return {
    todayStart,
    todayDate: new Date(todayStart),
    greeting,
    operationsDay,
    setOperationsDay,
    operationsIsToday,
    selectedDayIso,
    selectedDayLabel,
    pulseFilter,
    setPulseFilter,
    showFinanceTotals,
    setShowFinanceTotals,
    adminStats,
    adminDispatchLoading: adminDispatch === undefined,
    weekJobs,
    todayJobs,
    dayJobs,
    scopeJobs,
    filteredJobs,
    tabCounts,
    weekDays,
    maxJobsInDay,
    allStaff,
    activeStaff,
    staffWithCounts,
    holderName,
    holderFirst,
    holderStaff,
    isHeldByHolder,
    holderQueue,
    unassignedToday,
    blockedToday,
    inProgressToday,
    completedToday,
    b2bUrgentToday,
    needsAttention,
    urgentTodayCount,
    workOrderRows,
    decisionsCount,
    gmailStatus,
    activeInspections,
    recentCompleted,
    completedStatus,
    awaitingFinance,
    financeOverview,
    invoiceSummary,
    savingAssignJobId,
    celebration,
    reassignJob,
    startingChecklistJobId,
    startJobChecklist,
  };
}

function todayJobsDep(jobs: AdminDispatchJob[], todayStart: number) {
  return `${jobs.length}-${todayStart}`;
}
