import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { Id } from "convex/_generated/dataModel";
import { api } from "convex/_generated/api";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
  AlertTriangle,
  Archive,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Inbox,
  List,
  Plus,
  Sparkles,
  UserCheck,
  XCircle,
} from "lucide-react";
import { statusTone } from "@/lib/statusColors";
import {
  urgencyBorderClass,
  urgencyLabelText,
  getUrgencyLevel,
  urgencyLabelTone,
} from "@/lib/urgency";
import { EmptyState } from "@/components/EmptyState";

type JobStatus = "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "BLOCKED";
type JobType = "CLEANING" | "INSPECTION" | "DEEP_CLEAN" | "MAINTENANCE";
type UserRole = "ADMIN" | "CLEANER" | "INSPECTOR";
type Priority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
type IntakeSource = "EMAIL" | "TEXT" | "PHONE" | "MANUAL";
type ViewMode = "week" | "month" | "list" | "day";
type SavingAction =
  | "create"
  | "assign"
  | "reschedule"
  | "status"
  | "saveAll"
  | "checklist"
  | "complete"
  | "delete"
  | null;

const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;
const DEFAULT_TURNOVER_START_HOUR = 10;
const BACK_TO_BACK_ARRIVAL_HOUR = 16;

type DispatchJob = {
  _id: Id<"jobs">;
  _creationTime: number;
  propertyId: Id<"properties">;
  propertyName: string;
  propertyAddress: string;
  scheduledStart: number;
  scheduledEnd: number;
  status: JobStatus;
  jobType: JobType;
  priority?: Priority;
  arrivalDeadline?: number;
  isBackToBack?: boolean;
  assigneeId?: Id<"users">;
  assigneeIds?: Id<"users">[];
  assigneeName?: string | null;
  assigneeNames?: string[];
  assignmentCount?: number;
  checklistType: "CLEANING" | "INSPECTION" | null;
};

type DispatchDetail = {
  _id: Id<"jobs">;
  propertyId: Id<"properties">;
  scheduledStart: number;
  scheduledEnd: number;
  status: JobStatus;
  jobType: JobType;
  priority?: Priority;
  intakeSource?: IntakeSource;
  clientLabel?: string;
  arrivalDeadline?: number;
  isBackToBack?: boolean;
  assigneeId?: Id<"users">;
  assigneeIds?: Id<"users">[];
  notes?: string;
  linkedInspectionId?: Id<"inspections">;
  checklistType: "CLEANING" | "INSPECTION" | null;
  canStartChecklist: boolean;
  checklistStartBlockReason?: string;
  servicePlan?: {
    defaultAssigneeRole: "CLEANER" | "INSPECTOR";
  } | null;
  property?: {
    name: string;
    address: string;
    timezone?: string;
    serviceNotes?: string;
    accessInstructions?: string;
    entryMethod?: string;
    isActive: boolean;
    isArchived?: boolean;
  } | null;
  assignee?: {
    _id: Id<"users">;
    name: string;
    role: UserRole;
    isActive: boolean;
  } | null;
  assignees?: Array<{
    _id: Id<"users">;
    name: string;
    role: UserRole;
    isActive: boolean;
  }>;
  assigneeNames?: string[];
  assignmentCount?: number;
  events: Array<{
    _id: Id<"jobEvents">;
    eventType: string;
    metadata?: string;
    createdAt: number;
  }>;
};

type AdminUser = {
  _id: Id<"users">;
  name: string;
  role: UserRole;
  isActive: boolean;
};

type AdminProperty = {
  _id: Id<"properties">;
  name: string;
};

const dispatchStatuses: JobStatus[] = ["SCHEDULED", "IN_PROGRESS", "BLOCKED", "CANCELLED"];
const allStatuses: Array<"ALL" | JobStatus> = [
  "ALL",
  "SCHEDULED",
  "IN_PROGRESS",
  "BLOCKED",
  "COMPLETED",
];
const jobTypes: Array<JobType | "ALL"> = [
  "ALL",
  "CLEANING",
  "INSPECTION",
  "DEEP_CLEAN",
  "MAINTENANCE",
];

function sortPropertiesByName<T extends { name: string }>(properties: T[]) {
  return properties.slice().sort((left, right) =>
    left.name.localeCompare(right.name, undefined, {
      numeric: true,
      sensitivity: "base",
    })
  );
}

function startOfDayLocal(value: Date) {
  const next = new Date(value);
  next.setHours(0, 0, 0, 0);
  return next;
}

function endOfDayLocal(value: Date) {
  const next = new Date(value);
  next.setHours(23, 59, 59, 999);
  return next;
}

function startOfWeekLocal(value: Date) {
  const next = startOfDayLocal(value);
  const day = next.getDay();
  const mondayOffset = (day + 6) % 7;
  next.setDate(next.getDate() - mondayOffset);
  return next;
}

function startOfMonthLocal(value: Date) {
  const next = startOfDayLocal(value);
  next.setDate(1);
  return next;
}

function addDays(value: Date, days: number) {
  const next = new Date(value);
  next.setDate(next.getDate() + days);
  return next;
}

function addMonths(value: Date, months: number) {
  const next = new Date(value);
  next.setMonth(next.getMonth() + months);
  return next;
}

function monthGridStart(value: Date) {
  return startOfWeekLocal(startOfMonthLocal(value));
}

function sameLocalDate(timestamp: number, date: Date) {
  const value = new Date(timestamp);
  return (
    value.getFullYear() === date.getFullYear() &&
    value.getMonth() === date.getMonth() &&
    value.getDate() === date.getDate()
  );
}

/** Parses a `?on=YYYY-MM-DD` deep-link day as a local calendar day; null when absent or malformed. */
function parseDeepLinkDay(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const date = new Date(`${value}T12:00:00`);
  return Number.isFinite(date.getTime()) ? startOfDayLocal(date) : null;
}

/** Rejects hand-edited or truncated ids before they reach the `v.id("jobs")` validator and crash the page. */
function parseDeepLinkJobId(value: string | null) {
  return value && /^[0-9a-z]{16,64}$/.test(value) ? (value as Id<"jobs">) : null;
}

const JOB_EVENT_LABELS: Record<string, string> = {
  JOB_STATUS_UPDATED: "Status changed",
};

function formatJobEventType(eventType: string) {
  return (
    JOB_EVENT_LABELS[eventType] ??
    eventType
      .toLowerCase()
      .split("_")
      .filter(Boolean)
      .map((word, index) => (index === 0 ? word[0].toUpperCase() + word.slice(1) : word))
      .join(" ")
  );
}

function formatStatusWord(value: unknown) {
  return typeof value === "string" && value.length > 0
    ? value.charAt(0) + value.slice(1).toLowerCase().replace(/_/g, " ")
    : null;
}

function toDatetimeLocalValue(timestamp: number) {
  const date = new Date(timestamp);
  const pad = (value: number) => value.toString().padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function fromDatetimeLocalValue(value: string) {
  return new Date(value).getTime();
}

function formatWindowLabel(start: Date, end: Date) {
  return `${start.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })} - ${end.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  })}`;
}

function formatJobWindow(job: { scheduledStart: number; scheduledEnd: number }) {
  return `${new Date(job.scheduledStart).toLocaleString()} - ${new Date(job.scheduledEnd).toLocaleTimeString(
    [],
    { hour: "2-digit", minute: "2-digit" }
  )}`;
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

function isVictoriaHeldJob(job: {
  status?: JobStatus;
  assigneeName?: string | null;
  assigneeNames?: string[];
}) {
  if (job.status === "CANCELLED" || job.status === "COMPLETED") {
    return false;
  }
  if (job.assigneeName?.toLowerCase().startsWith("victoria")) {
    return true;
  }
  return (job.assigneeNames ?? []).some((name) =>
    name.toLowerCase().startsWith("victoria")
  );
}

function shiftDatetimeLocalValue(value: string, offsetMs: number) {
  const timestamp = fromDatetimeLocalValue(value);
  return Number.isFinite(timestamp) ? toDatetimeLocalValue(timestamp + offsetMs) : "";
}

function buildBackToBackArrivalLocalValue(startValue: string) {
  const timestamp = fromDatetimeLocalValue(startValue);
  if (!Number.isFinite(timestamp)) {
    return "";
  }

  const arrivalDeadline = new Date(timestamp);
  arrivalDeadline.setHours(BACK_TO_BACK_ARRIVAL_HOUR, 0, 0, 0);
  return toDatetimeLocalValue(arrivalDeadline.getTime());
}


function summarizeTurnoverIntake(job: {
  intakeSource?: IntakeSource;
  clientLabel?: string;
  arrivalDeadline?: number;
}) {
  const parts: string[] = [];
  if (job.clientLabel) {
    parts.push(job.clientLabel);
  }
  if (job.intakeSource) {
    parts.push(job.intakeSource);
  }
  if (job.arrivalDeadline) {
    parts.push(`Arrival ${new Date(job.arrivalDeadline).toLocaleString()}`);
  }
  return parts.length > 0 ? parts.join(" | ") : null;
}


function summarizeMetadata(metadata?: string) {
  if (!metadata) {
    return null;
  }
  try {
    const parsed = JSON.parse(metadata) as Record<string, unknown>;
    if (parsed.updateId && parsed.nextStatus === 'CANCELLED') {
      const previous = formatStatusWord(parsed.previousStatus) ?? "Scheduled";
      return `${previous} → Cancelled · Source: ${String(parsed.mailboxId)} · Message ${String(parsed.deliveryId)}`;
    }
    const previousStatus = formatStatusWord(parsed.previousStatus);
    const nextStatus = formatStatusWord(parsed.nextStatus);
    if (previousStatus && nextStatus) {
      return `${previousStatus} → ${nextStatus}${typeof parsed.source === "string" ? ` · ${parsed.source.replace(/_/g, " ")}` : ""}`;
    }
    const parts = Object.entries(parsed)
      .filter(([, value]) => ["string", "number", "boolean"].includes(typeof value))
      .slice(0, 3)
      .map(([key, value]) => `${key}: ${String(value)}`);
    return parts.length > 0 ? parts.join(" | ") : null;
  } catch {
    return null;
  }
}

function requiredRoleForJob(job: Pick<DispatchDetail, "jobType" | "servicePlan">) {
  if (job.jobType === "INSPECTION") {
    return "INSPECTOR";
  }
  if (job.jobType === "MAINTENANCE") {
    return job.servicePlan?.defaultAssigneeRole ?? "CLEANER";
  }
  return "CLEANER";
}

function requiredRoleForJobType(jobType: JobType) {
  return jobType === "INSPECTION" ? "INSPECTOR" : "CLEANER";
}


function getDeleteBlockReason(job: DispatchDetail | null | undefined) {
  if (!job) {
    return "Select a job to delete";
  }

  if (job.linkedInspectionId) {
    return "Jobs with linked checklists stay protected. Cancel them instead.";
  }

  if (job.status === "IN_PROGRESS") {
    return "In-progress jobs cannot be deleted.";
  }

  if (job.status === "COMPLETED") {
    return "Completed jobs are kept for history.";
  }

  return null;
}

function buildDefaultCreateForm() {
  const start = new Date();
  start.setHours(DEFAULT_TURNOVER_START_HOUR, 0, 0, 0);
  const end = new Date(start.getTime() + FOUR_HOURS_MS);
  return {
    propertyId: "" as Id<"properties"> | "",
    jobType: "CLEANING" as JobType,
    assigneeIds: [] as Id<"users">[],
    scheduledStart: toDatetimeLocalValue(start.getTime()),
    scheduledEnd: toDatetimeLocalValue(end.getTime()),
    priority: "MEDIUM" as Priority,
    intakeSource: "MANUAL" as IntakeSource,
    isBackToBack: false,
    arrivalDeadline: "",
    notes: "",
  };
}

export function AdminSchedulePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [viewMode, setViewMode] = useState<ViewMode>("week");
  const location = useLocation();
  const requestedDayParam = searchParams.get("on");
  const requestedJobId = parseDeepLinkJobId(searchParams.get("jobId"));
  const [anchorDate, setAnchorDate] = useState(
    () => parseDeepLinkDay(requestedDayParam) ?? startOfDayLocal(new Date())
  );
  // Deep links (`/schedule?jobId=…&on=…#dispatch-drawer`) select that exact job immediately, before
  // the dispatch list loads, and keep it selected until it is visible in the board. A previously
  // selected job, the "first job" fallback, or the URL sync below must never override it.
  const [selectedJobId, setSelectedJobIdState] = useState<Id<"jobs"> | null>(requestedJobId);
  const deepLinkJobIdRef = useRef<Id<"jobs"> | null>(requestedJobId);
  const lastRequestedJobIdRef = useRef<Id<"jobs"> | null>(requestedJobId);
  const lastRequestedDayRef = useRef<string | null>(requestedDayParam);
  const setSelectedJobId = useCallback((jobId: Id<"jobs"> | null) => {
    // A manual pick always wins over an unresolved deep link.
    deepLinkJobIdRef.current = null;
    setSelectedJobIdState(jobId);
  }, []);
  const focusJob = useCallback((jobId: Id<"jobs">) => {
    deepLinkJobIdRef.current = jobId;
    setSelectedJobIdState(jobId);
  }, []);
  const [assigneeFilter, setAssigneeFilter] = useState<"ALL" | "UNASSIGNED" | Id<"users">>("ALL");
  const [propertyFilter, setPropertyFilter] = useState<"ALL" | Id<"properties">>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | JobStatus>("ALL");
  const [jobTypeFilter, setJobTypeFilter] = useState<JobType | "ALL">("ALL");
  const [victoriaQueueOnly, setVictoriaQueueOnly] = useState(false);
  const [showCancelled, setShowCancelled] = useState(false);
  const [assigneeId, setAssigneeId] = useState<Id<"users"> | "">("");
  const [additionalAssigneeIds, setAdditionalAssigneeIds] = useState<Id<"users">[]>([]);
  const [scheduledStartInput, setScheduledStartInput] = useState("");
  const [scheduledEndInput, setScheduledEndInput] = useState("");
  const [statusInput, setStatusInput] = useState<JobStatus>("SCHEDULED");
  const [isBackToBackInput, setIsBackToBackInput] = useState(false);
  const [savingAction, setSavingAction] = useState<SavingAction>(null);
  const [quickAssigningJobId, setQuickAssigningJobId] = useState<Id<"jobs"> | null>(null);
  const [quickAssigneeByJobId, setQuickAssigneeByJobId] = useState<
    Record<string, Id<"users"> | "">
  >({});
  const [createForm, setCreateForm] = useState(buildDefaultCreateForm);
  const [createConfirmArmed, setCreateConfirmArmed] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showAllUnassigned, setShowAllUnassigned] = useState(false);
  const [confirmAction, setConfirmAction] = useState<string | null>(null);

  const windowStart = useMemo(() => {
    if (viewMode === "month") {
      return monthGridStart(anchorDate);
    }
    return viewMode === "week" || viewMode === "list"
      ? startOfWeekLocal(anchorDate)
      : startOfDayLocal(anchorDate);
  }, [anchorDate, viewMode]);
  const windowEnd = useMemo(() => {
    if (viewMode === "month") {
      return endOfDayLocal(addDays(windowStart, 41));
    }
    return endOfDayLocal(
      viewMode === "week" || viewMode === "list" ? addDays(windowStart, 6) : windowStart
    );
  }, [viewMode, windowStart]);
  const visibleDays = useMemo(() => {
    const totalDays =
      viewMode === "month" ? 42 : viewMode === "week" || viewMode === "list" ? 7 : 1;
    return Array.from({ length: totalDays }, (_, index) => addDays(windowStart, index));
  }, [viewMode, windowStart]);

  const dispatchQueryArgs = {
    from: windowStart.getTime(),
    to: windowEnd.getTime(),
    ...(showCancelled ? { includeCancelled: true } : {}),
  };
  const jobs = useQuery(
    api.jobs.listAdminDispatch,
    dispatchQueryArgs
  ) as DispatchJob[] | undefined;
  const selectedJob = useQuery(
    api.jobs.getById,
    selectedJobId ? { jobId: selectedJobId } : "skip"
  ) as DispatchDetail | null | undefined;
  const users = useQuery(api.users.listActiveStaff) as AdminUser[] | undefined;
  const properties = useQuery(api.properties.listAdminNames, { includeArchived: false }) as
    | AdminProperty[]
    | undefined;
  const sortedProperties = useMemo(
    () => sortPropertiesByName(properties ?? []),
    [properties]
  );

  const createManualJob = useMutation(api.jobs.createManual);
  const reassignJob = useMutation(api.jobs.reassign);
  const rescheduleJob = useMutation(api.jobs.reschedule);
  const updateStatus = useMutation(api.jobs.updateStatus);
  const completeJobByAdmin = useMutation(api.jobs.completeByAdmin);
  const deleteJob = useMutation(api.jobs.remove);
  const createInspection = useMutation(api.inspections.create);

  const assigneeUsers = useMemo(
    () =>
      (users ?? [])
        .filter((user) => user.isActive && (user.role === "CLEANER" || user.role === "INSPECTOR"))
        .sort((left, right) => left.name.localeCompare(right.name)),
    [users]
  );

  const victoriaQueueCount = useMemo(
    () =>
      (jobs ?? []).filter((job) => job.status !== "CANCELLED" && isVictoriaHeldJob(job)).length,
    [jobs]
  );

  const filteredJobs = useMemo(
    () =>
      (jobs ?? []).filter((job) => {
        if (!showCancelled && job.status === "CANCELLED") {
          return false;
        }
        if (victoriaQueueOnly && !isVictoriaHeldJob(job)) {
          return false;
        }
        const jobAssigneeIds = job.assigneeIds ?? (job.assigneeId ? [job.assigneeId] : []);
        if (assigneeFilter === "UNASSIGNED" && jobAssigneeIds.length > 0) {
          return false;
        }
        if (
          assigneeFilter !== "ALL" &&
          assigneeFilter !== "UNASSIGNED" &&
          !jobAssigneeIds.includes(assigneeFilter)
        ) {
          return false;
        }
        if (propertyFilter !== "ALL" && job.propertyId !== propertyFilter) {
          return false;
        }
        if (statusFilter !== "ALL" && job.status !== statusFilter) {
          return false;
        }
        if (jobTypeFilter !== "ALL" && job.jobType !== jobTypeFilter) {
          return false;
        }
        return true;
      }),
    [
      assigneeFilter,
      jobTypeFilter,
      jobs,
      propertyFilter,
      showCancelled,
      statusFilter,
      victoriaQueueOnly,
    ]
  );

  const jobsByDay = useMemo(
    () =>
      visibleDays.map((day) =>
        filteredJobs
          .filter((job) => sameLocalDate(job.scheduledStart, day))
          .sort((left, right) => left.scheduledStart - right.scheduledStart)
      ),
    [filteredJobs, visibleDays]
  );

  const listJobs = useMemo(
    () => filteredJobs.slice().sort((left, right) => left.scheduledStart - right.scheduledStart),
    [filteredJobs]
  );
  const unassignedJobs = useMemo(
    () => listJobs.filter((job) => job.status !== 'CANCELLED' && job.status !== 'COMPLETED' && getJobAssigneeNames(job).length === 0),
    [listJobs]
  );
  const monthWeeks = useMemo(() => {
    if (viewMode !== "month") {
      return [];
    }

    return Array.from({ length: 6 }, (_, weekIndex) =>
      visibleDays.slice(weekIndex * 7, weekIndex * 7 + 7)
    );
  }, [viewMode, visibleDays]);

  const summary = useMemo(() => {
    const activeJobs = filteredJobs.filter((job) => job.status !== "CANCELLED");
    return {
      total: activeJobs.length,
      unassigned: activeJobs.filter(
        (job) => job.status !== "COMPLETED" && getJobAssigneeNames(job).length === 0
      ).length,
      victoriaHeld: activeJobs.filter((job) => isVictoriaHeldJob(job)).length,
      inProgress: activeJobs.filter((job) => job.status === "IN_PROGRESS").length,
      blocked: activeJobs.filter((job) => job.status === "BLOCKED").length,
    };
  }, [filteredJobs]);

  const eligibleAssignees = useMemo(() => {
    if (!selectedJob) {
      return [];
    }
    const requiredRole = requiredRoleForJob(selectedJob);
    const candidates = assigneeUsers.filter((user) => user.role === requiredRole);
    for (const assignedUser of selectedJob.assignees ?? []) {
      if (
        assignedUser.role === requiredRole &&
        !candidates.some((user) => user._id === assignedUser._id)
      ) {
        candidates.push(assignedUser);
      }
    }
    return candidates.sort((left, right) => left.name.localeCompare(right.name));
  }, [assigneeUsers, selectedJob]);

  const eligibleCreateAssignees = useMemo(
    () => assigneeUsers.filter((user) => user.role === requiredRoleForJobType(createForm.jobType)),
    [assigneeUsers, createForm.jobType]
  );

  const controlsLocked =
    !selectedJob ||
    selectedJob.status === "COMPLETED" ||
    selectedJob.property?.isActive === false ||
    selectedJob.property?.isArchived === true;

  useEffect(() => {
    if (sortedProperties.length > 0 && createForm.propertyId.length === 0) {
      setCreateForm((current) => ({ ...current, propertyId: sortedProperties[0]._id }));
    }
  }, [createForm.propertyId.length, sortedProperties]);

  useEffect(() => {
    const eligibleIds = new Set(eligibleCreateAssignees.map((user) => user._id));
    if (createForm.assigneeIds.some((assigneeId) => !eligibleIds.has(assigneeId))) {
      setCreateForm((current) => ({
        ...current,
        assigneeIds: current.assigneeIds.filter((assigneeId) => eligibleIds.has(assigneeId)),
      }));
    }
  }, [createForm.assigneeIds, eligibleCreateAssignees]);

  // Same-page navigation (notification bell, Today card, inbox link) changes the URL without
  // remounting: follow the new `on` day and the new `jobId`, replacing any earlier selection.
  // Declared before the URL sync effect so the deep link is registered before that effect runs.
  useEffect(() => {
    if (requestedDayParam === lastRequestedDayRef.current) {
      return;
    }
    lastRequestedDayRef.current = requestedDayParam;
    const day = parseDeepLinkDay(requestedDayParam);
    if (day) {
      setAnchorDate((current) => (current.getTime() === day.getTime() ? current : day));
    }
  }, [requestedDayParam]);

  useEffect(() => {
    if (requestedJobId === lastRequestedJobIdRef.current) {
      return;
    }
    lastRequestedJobIdRef.current = requestedJobId;
    if (requestedJobId && requestedJobId !== selectedJobId) {
      focusJob(requestedJobId);
    }
  }, [focusJob, requestedJobId, selectedJobId]);

  useEffect(() => {
    if (jobs === undefined) {
      return;
    }

    const pendingJobId = deepLinkJobIdRef.current;
    if (pendingJobId) {
      if (selectedJobId !== pendingJobId) {
        setSelectedJobIdState(pendingJobId);
      }
      return;
    }

    // Keep a deep-linked CANCELLED job open in the drawer for audit inspection even when
    // cancelled jobs are excluded from the active schedule board.
    if (
      selectedJobId &&
      selectedJob &&
      selectedJob._id === selectedJobId &&
      selectedJob.status === "CANCELLED"
    ) {
      return;
    }

    if (selectedJobId && filteredJobs.some((job) => job._id === selectedJobId)) {
      return;
    }

    setSelectedJobIdState(filteredJobs[0]?._id ?? null);
  }, [filteredJobs, jobs, selectedJob, selectedJobId]);

  // Resolve a pending deep link once its detail loads: move the board to the job's real day (it
  // wins over a stale `on`, e.g. a property-timezone date), clear filters hiding it, then bring
  // the drawer and its Recent Events into view (including CANCELLED deep-links via getById).
  useEffect(() => {
    const pendingJobId = deepLinkJobIdRef.current;
    if (!pendingJobId || selectedJobId !== pendingJobId || !selectedJob || selectedJob._id !== pendingJobId) {
      return;
    }

    if (selectedJob.scheduledStart < windowStart.getTime() || selectedJob.scheduledStart > windowEnd.getTime()) {
      setAnchorDate(startOfDayLocal(new Date(selectedJob.scheduledStart)));
      return;
    }

    if (jobs === undefined) {
      return;
    }

    if (selectedJob.status === "CANCELLED" && !showCancelled) {
      deepLinkJobIdRef.current = null;
      if (location.hash === "#dispatch-drawer") {
        const drawer = document.getElementById("dispatch-drawer");
        const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        drawer?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
        document.getElementById("dispatch-drawer-heading")?.focus({ preventScroll: true });
      }
      return;
    }

    if (!filteredJobs.some((job) => job._id === pendingJobId)) {
      if (jobs.some((job) => job._id === pendingJobId)) {
        setAssigneeFilter("ALL");
        setPropertyFilter("ALL");
        setStatusFilter("ALL");
        setJobTypeFilter("ALL");
        setVictoriaQueueOnly(false);
      }
      return;
    }

    deepLinkJobIdRef.current = null;
    if (location.hash === "#dispatch-drawer") {
      const drawer = document.getElementById("dispatch-drawer");
      const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      drawer?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      document.getElementById("dispatch-drawer-heading")?.focus({ preventScroll: true });
    }
  }, [filteredJobs, jobs, location.hash, selectedJob, selectedJobId, showCancelled, windowEnd, windowStart]);

  useEffect(() => {
    if (jobs === undefined || deepLinkJobIdRef.current) {
      return;
    }

    const currentJobId = searchParams.get("jobId");

    if (selectedJobId) {
      if (currentJobId === selectedJobId) {
        return;
      }

      const nextParams = new URLSearchParams(searchParams);
      nextParams.set("jobId", selectedJobId);
      setSearchParams(nextParams, { replace: true });
      return;
    }

    if (!currentJobId) {
      return;
    }

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("jobId");
    setSearchParams(nextParams, { replace: true });
  }, [jobs, searchParams, selectedJobId, setSearchParams]);

  useEffect(() => {
    if (!selectedJob) {
      return;
    }
    setAssigneeId(selectedJob.assignee?._id ?? "");
    setAdditionalAssigneeIds(
      (selectedJob.assigneeIds ?? []).filter(
        (assignedId) => assignedId !== selectedJob.assignee?._id
      )
    );
    setScheduledStartInput(toDatetimeLocalValue(selectedJob.scheduledStart));
    setScheduledEndInput(toDatetimeLocalValue(selectedJob.scheduledEnd));
    setStatusInput(selectedJob.status);
    setIsBackToBackInput(selectedJob.isBackToBack === true);
    setConfirmAction(null);
  }, [selectedJob]);

  useEffect(() => {
    if (unassignedJobs.length === 0) {
      return;
    }

    setQuickAssigneeByJobId((current) => {
      const next = { ...current };
      for (const job of unassignedJobs) {
        if (!(job._id in next)) {
          next[job._id] = "";
        }
      }
      return next;
    });
  }, [unassignedJobs]);

  useEffect(() => {
    if (!showCreateForm) {
      setCreateConfirmArmed(false);
    }
  }, [showCreateForm]);

  function updateCreateForm(nextValue: (current: ReturnType<typeof buildDefaultCreateForm>) => ReturnType<typeof buildDefaultCreateForm>) {
    setCreateConfirmArmed(false);
    setCreateForm((current) => nextValue(current));
  }

  function syncCreateFormStart(current: ReturnType<typeof buildDefaultCreateForm>, scheduledStart: string) {
    const nextScheduledEnd = shiftDatetimeLocalValue(scheduledStart, FOUR_HOURS_MS);
    return {
      ...current,
      scheduledStart,
      scheduledEnd: nextScheduledEnd || current.scheduledEnd,
      arrivalDeadline: current.isBackToBack
        ? buildBackToBackArrivalLocalValue(scheduledStart)
        : current.arrivalDeadline,
    };
  }

  function shiftWindow(direction: -1 | 1) {
    setAnchorDate((current) => {
      if (viewMode === "month") {
        return addMonths(current, direction);
      }
      return addDays(current, direction * (viewMode === "week" || viewMode === "list" ? 7 : 1));
    });
  }

  async function handleCreateJob() {
    if (!createForm.propertyId) {
      toast.error("Choose a property");
      return;
    }
    const scheduledStart = fromDatetimeLocalValue(createForm.scheduledStart);
    const scheduledEnd = fromDatetimeLocalValue(createForm.scheduledEnd);
    if (!Number.isFinite(scheduledStart) || !Number.isFinite(scheduledEnd)) {
      toast.error("Enter a valid start and end time");
      return;
    }
    const arrivalDeadline =
      createForm.arrivalDeadline.length > 0
        ? fromDatetimeLocalValue(createForm.arrivalDeadline)
        : undefined;
    if (createForm.arrivalDeadline.length > 0 && !Number.isFinite(arrivalDeadline)) {
      toast.error("Enter a valid arrival deadline");
      return;
    }
    setSavingAction("create");
    try {
      const jobId = await createManualJob({
        propertyId: createForm.propertyId,
        jobType: createForm.jobType,
        scheduledStart,
        scheduledEnd,
        assigneeIds: createForm.assigneeIds.length > 0 ? createForm.assigneeIds : undefined,
        priority: createForm.priority,
        intakeSource: createForm.intakeSource,
        isBackToBack: createForm.isBackToBack || undefined,
        arrivalDeadline,
        notes: createForm.notes.trim() || undefined,
      });
      toast.success("Dispatch job created");
      focusJob(jobId);
      setAnchorDate(startOfDayLocal(new Date(scheduledStart)));
      const nextDefaults = buildDefaultCreateForm();
      setCreateConfirmArmed(false);
      setCreateForm((current) => ({
        ...nextDefaults,
        propertyId: current.propertyId,
        jobType: current.jobType,
        assigneeIds: current.assigneeIds.filter((assigneeId) =>
          eligibleCreateAssignees.some((user) => user._id === assigneeId)
        ),
      }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create job");
    } finally {
      setSavingAction(null);
    }
  }

  async function handleStatusSave(nextStatus: JobStatus = statusInput) {
    if (!selectedJob) {
      return;
    }
    setSavingAction("status");
    try {
      await updateStatus({
        jobId: selectedJob._id,
        status: nextStatus,
      });
      if (nextStatus === "CANCELLED") {
        if (!showCancelled) {
          setSelectedJobId(null);
        }
        toast.success("Job cancelled and removed from the schedule");
      } else {
        toast.success("Job status updated");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update status");
    } finally {
      setSavingAction(null);
    }
  }

  async function handleDeleteJob() {
    if (!selectedJob) {
      return;
    }

    setSavingAction("delete");
    try {
      await deleteJob({
        jobId: selectedJob._id,
      });
      toast.success("Job deleted from dispatch");
      setConfirmAction(null);
      setSelectedJobId(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete job");
    } finally {
      setSavingAction(null);
    }
  }

  async function handleSaveAllDispatchChanges() {
    if (!selectedJob) {
      return;
    }

    const nextAssigneeId = assigneeId.length > 0 ? assigneeId : null;
    const nextAssigneeIds = nextAssigneeId
      ? [nextAssigneeId, ...additionalAssigneeIds.filter((id) => id !== nextAssigneeId)]
      : [];
    const currentAssigneeIds =
      selectedJob.assigneeIds ?? (selectedJob.assigneeId ? [selectedJob.assigneeId] : []);
    const hasAssignmentChange =
      currentAssigneeIds.length !== nextAssigneeIds.length ||
      currentAssigneeIds.some((id, index) => id !== nextAssigneeIds[index]);
    const hasTimingChange =
      scheduledStartInput !== toDatetimeLocalValue(selectedJob.scheduledStart) ||
      scheduledEndInput !== toDatetimeLocalValue(selectedJob.scheduledEnd);
    const hasBackToBackChange = (selectedJob.isBackToBack === true) !== isBackToBackInput;
    const hasStatusChange =
      selectedJob.status !== "COMPLETED" && statusInput !== selectedJob.status;

    if (!hasAssignmentChange && !hasTimingChange && !hasBackToBackChange && !hasStatusChange) {
      toast("No dispatch changes to save");
      return;
    }

    const scheduledStart = fromDatetimeLocalValue(scheduledStartInput);
    const scheduledEnd = fromDatetimeLocalValue(scheduledEndInput);
    if (
      hasTimingChange &&
      (!Number.isFinite(scheduledStart) || !Number.isFinite(scheduledEnd))
    ) {
      toast.error("Enter valid start and end times");
      return;
    }

    setSavingAction("saveAll");
    try {
      if (hasAssignmentChange) {
        await reassignJob({
          jobId: selectedJob._id,
          assigneeId: nextAssigneeId,
          assigneeIds: nextAssigneeIds,
        });
      }

      if (hasTimingChange || hasBackToBackChange) {
        await rescheduleJob({
          jobId: selectedJob._id,
          scheduledStart,
          scheduledEnd,
          isBackToBack: isBackToBackInput,
        });
      }

      if (hasStatusChange) {
        await updateStatus({
          jobId: selectedJob._id,
          status: statusInput,
        });
      }

      if (hasStatusChange && statusInput === "CANCELLED") {
        if (!showCancelled) {
          setSelectedJobId(null);
        }
        toast.success("Job cancelled and removed from the schedule");
      } else {
        toast.success("Dispatch changes saved");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save dispatch changes");
    } finally {
      setSavingAction(null);
    }
  }

  async function handleCompleteJob() {
    if (!selectedJob) {
      return;
    }

    setSavingAction("complete");
    try {
      await completeJobByAdmin({
        jobId: selectedJob._id,
      });
      toast.success("Job marked completed");
      setConfirmAction(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to complete job");
    } finally {
      setSavingAction(null);
    }
  }

  async function handleChecklist() {
    if (!selectedJob) {
      return;
    }
    if (selectedJob.linkedInspectionId) {
      navigate(`/checklists/${selectedJob.linkedInspectionId}`);
      return;
    }
    if (!selectedJob.checklistType) {
      toast.error("This job type does not support checklist execution");
      return;
    }
    if ((selectedJob.assigneeIds ?? (selectedJob.assigneeId ? [selectedJob.assigneeId] : [])).length === 0) {
      toast.error("Assign the job before starting a checklist");
      return;
    }

    if (!selectedJob.canStartChecklist) {
      toast.error(selectedJob.checklistStartBlockReason ?? "This checklist is not ready to start");
      return;
    }

    setSavingAction("checklist");
    try {
      const inspectionId = await createInspection({
        propertyId: selectedJob.propertyId,
        type: selectedJob.checklistType,
        jobId: selectedJob._id,
      });
      toast.success("Checklist started from dispatch");
      navigate(`/checklists/${inspectionId}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to start checklist");
    } finally {
      setSavingAction(null);
    }
  }

  async function handleQuickAssign(job: DispatchJob) {
    const nextAssigneeId = quickAssigneeByJobId[job._id];
    if (!nextAssigneeId) {
      toast.error("Choose a staff member first");
      return;
    }

    setQuickAssigningJobId(job._id);
    try {
      await reassignJob({
        jobId: job._id,
        assigneeId: nextAssigneeId,
      });
      toast.success("Job assigned from queue");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to assign job");
    } finally {
      setQuickAssigningJobId(null);
    }
  }

  function eligibleAssigneesForDispatchJob(job: Pick<DispatchJob, "jobType">) {
    const requiredRole = requiredRoleForJobType(job.jobType);
    return assigneeUsers.filter((user) => user.role === requiredRole);
  }

  const selectedAssigneeValue = selectedJob?.assignee?._id ?? "";
  const selectedAdditionalAssigneeIds = (selectedJob?.assigneeIds ?? []).filter(
    (assignedId) => assignedId !== selectedJob?.assignee?._id
  );
  const hasAssignmentChanges =
    assigneeId !== selectedAssigneeValue ||
    additionalAssigneeIds.length !== selectedAdditionalAssigneeIds.length ||
    additionalAssigneeIds.some(
      (assignedId, index) => assignedId !== selectedAdditionalAssigneeIds[index]
    );
  const canEditBackToBack = selectedJob?.jobType === "CLEANING";
  const hasDispatchChanges =
    !!selectedJob &&
    (hasAssignmentChanges ||
      scheduledStartInput !== toDatetimeLocalValue(selectedJob.scheduledStart) ||
      scheduledEndInput !== toDatetimeLocalValue(selectedJob.scheduledEnd) ||
      (selectedJob.isBackToBack === true) !== isBackToBackInput ||
      (selectedJob.status !== "COMPLETED" && statusInput !== selectedJob.status));
  const autoCompleteBlockReason = !selectedJob
    ? "Select a job to complete"
    : selectedJob.linkedInspectionId
      ? "Linked checklist jobs must be completed from the checklist flow."
      : selectedJob.status === "CANCELLED"
        ? "Cancelled jobs cannot be auto-completed."
        : selectedJob.status === "COMPLETED"
          ? "This job is already completed."
          : selectedJob.property?.isActive === false || selectedJob.property?.isArchived === true
            ? "Jobs on archived or inactive properties cannot be auto-completed."
            : null;
  const canAutoCompleteSelectedJob = !!selectedJob && autoCompleteBlockReason === null;
  const deleteBlockReason = getDeleteBlockReason(selectedJob);
  const canDeleteSelectedJob = !!selectedJob && deleteBlockReason === null;
  const windowLabel =
    viewMode === "month"
      ? anchorDate.toLocaleDateString(undefined, { month: "long", year: "numeric" })
      : formatWindowLabel(windowStart, windowEnd);

  return (
    <div className="animate-fade-in space-y-5">
      {/* ── Header + nav + view toggle ── */}
      <section className="rounded-3xl border border-brand-200/70 bg-gradient-to-r from-white via-brand-50/40 to-cyan-50/40 p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-brand-700">
              Dispatch Operations
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
                Dispatch Schedule
              </h1>
              <span className="rounded-full border border-brand-200 bg-white/90 px-3 py-0.5 text-xs font-semibold text-slate-700 shadow-2xs">
                {windowLabel}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl border border-border bg-white p-1 shadow-2xs">
              <button
                aria-label="Previous window"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition hover:bg-brand-50 hover:text-brand-700"
                onClick={() => shiftWindow(-1)}
                type="button"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                className="rounded-lg px-3 py-1 text-xs font-bold text-slate-700 transition hover:bg-brand-50 hover:text-brand-700"
                onClick={() => setAnchorDate(startOfDayLocal(new Date()))}
                type="button"
              >
                Today
              </button>
              <button
                aria-label="Next window"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition hover:bg-brand-50 hover:text-brand-700"
                onClick={() => shiftWindow(1)}
                type="button"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <div className="inline-flex rounded-full border border-border bg-white/90 p-1 shadow-inner">
              {(["week", "month", "list", "day"] as ViewMode[]).map((mode) => (
                <button
                  key={mode}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3.5 text-xs font-bold capitalize transition ${
                    viewMode === mode
                      ? "bg-brand-700 text-white shadow-sm"
                      : "text-slate-600 hover:text-brand-700"
                  }`}
                  onClick={() => setViewMode(mode)}
                  type="button"
                >
                  {mode === "list" ? <List className="h-3.5 w-3.5" /> : null}
                  {mode}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ── Summary pills ── */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-brand-100/80 pt-3 text-xs font-semibold">
          <span className="rounded-full border border-brand-200 bg-white px-3 py-1 text-brand-800 shadow-2xs">
            {summary.total} active job{summary.total === 1 ? "" : "s"}
          </span>
          {(victoriaQueueCount > 0 || victoriaQueueOnly) && (
            <button
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-bold transition ${
                victoriaQueueOnly
                  ? "border-amber-400 bg-gradient-to-r from-amber-100 to-brand-100 text-amber-950 ring-2 ring-amber-300/60"
                  : "border-amber-300 bg-gradient-to-r from-amber-50 to-brand-50 text-amber-900 hover:border-amber-400"
              }`}
              onClick={() => {
                setVictoriaQueueOnly((current) => {
                  const next = !current;
                  if (next) {
                    setAssigneeFilter("ALL");
                  }
                  return next;
                });
              }}
              type="button"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-600" />
              Victoria Queue ({victoriaQueueCount})
            </button>
          )}
          {summary.unassigned > 0 && (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-amber-800">
              {summary.unassigned} unassigned
            </span>
          )}
          {summary.inProgress > 0 && (
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-emerald-700">
              {summary.inProgress} active
            </span>
          )}
          {summary.blocked > 0 && (
            <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-rose-700">
              {summary.blocked} blocked
            </span>
          )}
        </div>
      </section>

      {/* â”€â”€ Quick Add + Unassigned Queue â”€â”€ */}
      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <section className="rounded-2xl border border-border bg-white">
          <button
            className="flex w-full items-center justify-between gap-3 p-4 text-left"
            onClick={() => setShowCreateForm(!showCreateForm)}
            type="button"
          >
            <div className="flex items-center gap-2">
              <Plus className="h-5 w-5 text-brand-600" />
              <div>
                <h2 className="text-lg font-bold">Quick Add Turnover Job</h2>
                <p className="text-sm text-slate-600">Create a clean for a specific day and assign it now or later.</p>
              </div>
            </div>
            {showCreateForm ? (
              <ChevronUp className="h-5 w-5 shrink-0 text-slate-400" />
            ) : (

              <ChevronDown className="h-5 w-5 shrink-0 text-slate-400" />
            )}
          </button>
          {showCreateForm && (
          <div className="border-t border-border p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-sm font-medium text-slate-700">
              Property
              <select
                className="input mt-1"
                value={createForm.propertyId}
                onChange={(event) =>
                  updateCreateForm((current) => ({
                    ...current,
                    propertyId: event.target.value as Id<"properties"> | "",
                  }))
                }
              >
                <option value="">Select property</option>
                {sortedProperties.map((property) => (
                  <option key={property._id} value={property._id}>
                    {property.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Job Type
              <select
                className="input mt-1"
                value={createForm.jobType}
                onChange={(event) =>
                  updateCreateForm((current) => {
                    const nextJobType = event.target.value as JobType;
                    const canStayBackToBack = nextJobType === "CLEANING" && current.isBackToBack;
                    return {
                      ...current,
                      jobType: nextJobType,
                      assigneeIds: [],
                      isBackToBack: canStayBackToBack,
                      arrivalDeadline: canStayBackToBack
                        ? buildBackToBackArrivalLocalValue(current.scheduledStart)
                        : "",
                    };
                  })
                }
              >
                <option value="CLEANING">CLEANING</option>
                <option value="INSPECTION">INSPECTION</option>
                <option value="DEEP_CLEAN">DEEP_CLEAN</option>
                <option value="MAINTENANCE">MAINTENANCE</option>
              </select>
            </label>
            <div className="text-sm font-medium text-slate-700">
              <p>Workers</p>
              <div className="mt-1 max-h-40 overflow-auto rounded-xl border border-border bg-white p-2">
                {eligibleCreateAssignees.length === 0 ? (
                  <p className="px-2 py-1 text-sm text-slate-500">No eligible workers</p>
                ) : (
                  eligibleCreateAssignees.map((user) => {
                    const checked = createForm.assigneeIds.includes(user._id);
                    return (
                      <label
                        key={user._id}
                        className="flex min-h-9 items-center gap-2 rounded-lg px-2 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <input
                          checked={checked}
                          className="h-4 w-4 rounded border-slate-300 text-brand-700"
                          onChange={(event) =>
                            updateCreateForm((current) => ({
                              ...current,
                              assigneeIds: event.target.checked
                                ? [...current.assigneeIds, user._id]
                                : current.assigneeIds.filter((assigneeId) => assigneeId !== user._id),
                            }))
                          }
                          type="checkbox"
                        />
                        <span className="min-w-0 flex-1 truncate">{user.name}</span>
                        <span className="text-xs text-slate-500">{user.role}</span>
                      </label>
                    );
                  })
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Select multiple cleaners for evenly split combo and unit-bonus payroll.
              </p>
            </div>
            <label className="text-sm font-medium text-slate-700">
              Start
              <input
                className="input mt-1"
                type="datetime-local"
                value={createForm.scheduledStart}
                onChange={(event) =>
                  updateCreateForm((current) => syncCreateFormStart(current, event.target.value))
                }
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              End
              <input
                className="input mt-1"
                type="datetime-local"
                value={createForm.scheduledEnd}
                onChange={(event) =>
                  updateCreateForm((current) => ({ ...current, scheduledEnd: event.target.value }))
                }
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Priority
              <select
                className="input mt-1"
                value={createForm.priority}
                onChange={(event) =>
                  updateCreateForm((current) => ({
                    ...current,
                    priority: event.target.value as Priority,
                  }))
                }
              >
                <option value="LOW">LOW</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HIGH">HIGH</option>
                <option value="URGENT">URGENT</option>
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Intake Source
              <select
                className="input mt-1"
                value={createForm.intakeSource}
                onChange={(event) =>
                  updateCreateForm((current) => ({
                    ...current,
                    intakeSource: event.target.value as IntakeSource,
                  }))
                }
              >
                <option value="MANUAL">MANUAL</option>
                <option value="EMAIL">EMAIL</option>
                <option value="TEXT">TEXT</option>
                <option value="PHONE">PHONE</option>
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Guest Arrival Deadline
              <input
                className="input mt-1"
                type="datetime-local"
                value={createForm.arrivalDeadline}
                disabled={createForm.isBackToBack}
                onChange={(event) =>
                  updateCreateForm((current) => ({ ...current, arrivalDeadline: event.target.value }))
                }
              />
              {createForm.isBackToBack && (
                <span className="mt-1 block text-xs text-rose-700">B2B turnovers lock this to 4:00 PM.</span>
              )}
            </label>
            {createForm.jobType === "CLEANING" && (
              <label className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-900 sm:col-span-2 lg:col-span-3">
                <input
                  className="h-4 w-4 rounded border-rose-300 text-rose-600"
                  type="checkbox"
                  checked={createForm.isBackToBack}
                  onChange={(event) =>
                    updateCreateForm((current) => ({
                      ...current,
                      isBackToBack: event.target.checked,
                      arrivalDeadline: event.target.checked
                        ? buildBackToBackArrivalLocalValue(current.scheduledStart)
                        : "",
                    }))
                  }
                />
                <span>Mark as B2B turnover with automatic 4:00 PM guest arrival deadline.</span>
              </label>
            )}
          </div>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Job Notes
            <textarea
              className="input mt-1 min-h-20"
              placeholder="Cleaning instructions, guest issues, or dispatch notes"
              value={createForm.notes}
              onChange={(event) =>
                updateCreateForm((current) => ({ ...current, notes: event.target.value }))
              }
            />
          </label>
          <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
            {createConfirmArmed ? (
              <>
                <button
                  className="field-button primary px-6"
                  disabled={savingAction === "create"}
                  onClick={() => void handleCreateJob()}
                  type="button"
                >
                  {savingAction === "create" ? "Creating..." : "Confirm Add Turnover"}
                </button>
                <button
                  className="field-button ghost px-6"
                  disabled={savingAction === "create"}
                  onClick={() => setCreateConfirmArmed(false)}
                  type="button"
                >
                  Keep Editing
                </button>
              </>
            ) : (
              <button
                className="field-button primary px-6"
                disabled={savingAction === "create"}
                onClick={() => setCreateConfirmArmed(true)}
                type="button"
              >
                Add Turnover
              </button>
            )}
          </div>
          </div>
          )}
        </section>

        <section className="rounded-2xl border border-border bg-white p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">Unassigned Queue</h2>
              <p className="text-sm text-slate-600">Jobs waiting for a cleaner in this window.</p>
            </div>
            <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
              {unassignedJobs.length} open
            </span>
          </div>
          {jobs === undefined ? (
            <div className="space-y-2">
              <div className="skeleton h-20 rounded-xl" />
              <div className="skeleton h-20 rounded-xl" />
            </div>
          ) : unassignedJobs.length === 0 ? (
            <EmptyState
              icon={<Inbox className="h-8 w-8" />}
              heading="Queue is clear"
              description="All jobs in this window have been assigned."
            />
          ) : (
            <div className="space-y-2">
              {(showAllUnassigned ? unassignedJobs : unassignedJobs.slice(0, 5)).map((job) => {
                const urgency = urgencyLabelText(job.scheduledStart);
                const level = getUrgencyLevel(job.scheduledStart);
                return (
                <div
                  key={job._id}
                  className={`rounded-2xl border p-3 transition ${urgencyBorderClass(job.scheduledStart)} ${
                    job.isBackToBack ? "b2b-card-accent" : ""
                  } ${
                    selectedJobId === job._id
                      ? "border-brand-500 bg-brand-50"
                      : "border-border bg-slate-50"
                  }`}
                >
                  <button
                    className="w-full text-left"
                    onClick={() => setSelectedJobId(job._id)}
                    type="button"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <p className="font-semibold">{job.propertyName}</p>
                        {job.isBackToBack && <span className="b2b-badge shrink-0">B2B</span>}
                      </div>
                      {urgency && level && (
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${urgencyLabelTone(level)}`}>
                          {urgency}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-600">{formatJobWindow(job)}</p>
                    <p className="text-xs text-slate-500">
                      {job.isBackToBack ? "B2B Turnover | " : ""}
                      {job.jobType}
                    </p>
                  </button>
                  <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <select
                      className="input"
                      value={quickAssigneeByJobId[job._id] ?? ""}
                      onChange={(event) =>
                        setQuickAssigneeByJobId((current) => ({
                          ...current,
                          [job._id]: event.target.value as Id<"users"> | "",
                        }))
                      }
                    >
                      <option value="">Pick assignee</option>
                      {eligibleAssigneesForDispatchJob(job).map((user) => (
                        <option key={user._id} value={user._id}>
                          {user.name} ({user.role})
                        </option>
                      ))}
                    </select>
                    <button
                      className="field-button secondary px-4"
                      disabled={
                        quickAssigningJobId === job._id || !(quickAssigneeByJobId[job._id] ?? "")
                      }
                      onClick={() => void handleQuickAssign(job)}
                      type="button"
                    >
                      {quickAssigningJobId === job._id ? "Assigning..." : "Assign"}
                    </button>
                  </div>
                </div>
                );
              })}
              {unassignedJobs.length > 5 && (
                <button
                  className="w-full rounded-xl py-2 text-center text-sm font-semibold text-brand-600 hover:text-brand-800 transition"
                  onClick={() => setShowAllUnassigned((prev) => !prev)}
                  type="button"
                >
                  {showAllUnassigned
                    ? "Show less"
                    : `Show all ${unassignedJobs.length} unassigned`}
                </button>
              )}
            </div>
          )}
        </section>
      </section>

      {/* ── Filters ── */}
      <section className="rounded-2xl border border-border bg-white p-4 shadow-2xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-bold text-slate-700">Filters</h2>
            <button
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition ${
                victoriaQueueOnly
                  ? "border-amber-400 bg-gradient-to-r from-amber-100 to-brand-100 text-amber-950 ring-2 ring-amber-300/60"
                  : "border-amber-200 bg-amber-50/70 text-amber-900 hover:bg-amber-100"
              }`}
              onClick={() => {
                setVictoriaQueueOnly((current) => {
                  const next = !current;
                  if (next) {
                    setAssigneeFilter("ALL");
                  }
                  return next;
                });
              }}
              type="button"
            >
              <UserCheck className="h-3.5 w-3.5 text-amber-700" />
              Victoria Queue ({victoriaQueueCount})
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(assigneeFilter !== "ALL" ||
              propertyFilter !== "ALL" ||
              statusFilter !== "ALL" ||
              jobTypeFilter !== "ALL" ||
              victoriaQueueOnly) && (
              <button
                className="text-xs font-semibold text-brand-700 hover:underline"
                onClick={() => {
                  setAssigneeFilter("ALL");
                  setPropertyFilter("ALL");
                  setStatusFilter("ALL");
                  setJobTypeFilter("ALL");
                  setVictoriaQueueOnly(false);
                }}
                type="button"
              >
                Reset filters
              </button>
            )}
            <button
              aria-pressed={showCancelled}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                showCancelled
                  ? "border-rose-300 bg-rose-50 text-rose-800"
                  : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
              }`}
              onClick={() => {
                setShowCancelled((current) => {
                  const next = !current;
                  if (!next && statusFilter === "CANCELLED") {
                    setStatusFilter("ALL");
                  }
                  return next;
                });
              }}
              type="button"
            >
              <Archive className="h-3.5 w-3.5" />
              Show cancelled archive
            </button>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <label className="text-sm font-medium text-slate-700">
            Assignee
            <select
              className="input mt-1"
              value={assigneeFilter}
              onChange={(event) => {
                const next = event.target.value as "ALL" | "UNASSIGNED" | Id<"users">;
                setAssigneeFilter(next);
                if (next !== "ALL") {
                  setVictoriaQueueOnly(false);
                }
              }}
            >
              <option value="ALL">All assignees</option>
              <option value="UNASSIGNED">Unassigned only</option>
              {assigneeUsers.map((user) => (
                <option key={user._id} value={user._id}>
                  {user.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            Property
            <select
              className="input mt-1"
              value={propertyFilter}
              onChange={(event) => setPropertyFilter(event.target.value as "ALL" | Id<"properties">)}
            >
              <option value="ALL">All properties</option>
              {sortedProperties.map((property) => (
                <option key={property._id} value={property._id}>
                  {property.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            Status
            <select
              className="input mt-1"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as "ALL" | JobStatus)}
            >
              {(showCancelled ? [...allStatuses, "CANCELLED" as const] : allStatuses).map((status) => (
                <option key={status} value={status}>
                  {status === "ALL" ? "All statuses" : status}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            Job Type
            <select
              className="input mt-1"
              value={jobTypeFilter}
              onChange={(event) => setJobTypeFilter(event.target.value as JobType | "ALL")}
            >
              {jobTypes.map((type) => (
                <option key={type} value={type}>
                  {type === "ALL" ? "All job types" : type}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(340px,1fr)]">
        <div className="space-y-4">
          <section className="rounded-2xl border border-border bg-white p-4 shadow-2xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold">
                  {viewMode === "month"
                    ? "Month Board"
                    : viewMode === "week"
                      ? "Week Board"
                      : viewMode === "list"
                        ? "Chronological List"
                        : "Day Board"}
                </h2>
                <p className="text-sm text-slate-600">
                  {showCancelled
                    ? "Showing cancelled archive alongside active schedule jobs."
                    : "Active manual and recurring jobs appear together here."}
                </p>
              </div>
              <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
                {filteredJobs.length} visible
              </span>
            </div>
            {jobs === undefined ? (
              <div className="space-y-3">
                <div className="skeleton h-24 rounded-xl" />
                <div className="skeleton h-24 rounded-xl" />
                <div className="skeleton h-24 rounded-xl" />
              </div>
            ) : filteredJobs.length === 0 ? (
              <EmptyState
                icon={<CalendarDays className="h-8 w-8" />}
                heading="No jobs match filters"
                description="Adjust the filters above or change the date window."
              />
            ) : viewMode === "month" ? (
              <>
                {/* Mobile: compact vertical list grouped by week */}
                <div className="space-y-3 md:hidden">
                  {monthWeeks.map((week, weekIndex) => {
                    const weekHasJobs = week.some((_d, i) => (jobsByDay[weekIndex * 7 + i] ?? []).length > 0);
                    return (
                      <div key={weekIndex} className="space-y-1">
                        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400 px-1">
                          {week[0].toLocaleDateString(undefined, { month: "short", day: "numeric" })} &ndash; {week[6].toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                        </p>
                        {!weekHasJobs ? (
                          <div className="rounded-xl border border-border bg-slate-50/60 px-3 py-2">
                            <p className="text-xs text-slate-400">No jobs this week</p>
                          </div>
                        ) : (
                          week.map((day, dayInWeek) => {
                            const dayIndex = weekIndex * 7 + dayInWeek;
                            const dayJobs = jobsByDay[dayIndex] ?? [];
                            const isCurrentMonth = day.getMonth() === anchorDate.getMonth();
                            const isToday = sameLocalDate(Date.now(), day);

                            if (dayJobs.length === 0) return null;

                            const unassignedCount = dayJobs.filter((j) => getJobAssigneeNames(j).length === 0).length;
                            return (
                              <div
                                key={day.toISOString()}
                                className={`rounded-xl border ${
                                  isToday
                                    ? "border-brand-400 bg-brand-50/30"
                                    : isCurrentMonth
                                      ? "border-border bg-slate-50/60"
                                      : "border-slate-200 bg-slate-100/40"
                                }`}
                              >
                                <div className={`flex items-center justify-between rounded-t-xl px-3 py-1.5 ${
                                  isToday ? "bg-brand-100/50" : "bg-slate-100/60"
                                }`}>
                                  <div className="flex items-baseline gap-2">
                                    <p className={`text-[11px] font-bold uppercase tracking-[0.16em] ${isToday ? "text-brand-700" : "text-slate-500"}`}>
                                      {isToday ? "Today" : day.toLocaleDateString(undefined, { weekday: "short" })}
                                    </p>
                                    <p className={`text-xs font-semibold ${isCurrentMonth ? "text-slate-800" : "text-slate-400"}`}>
                                      {day.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <p className="text-xs font-semibold text-slate-600">{dayJobs.length}</p>
                                    {unassignedCount > 0 && (
                                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700">{unassignedCount} open</span>
                                    )}
                                  </div>
                                </div>
                                <div className="space-y-1 p-2">
                                  {dayJobs.map((job) => (
                                    <CalendarJobCard
                                      key={job._id}
                                      job={job}
                                      selected={selectedJobId === job._id}
                                      onSelect={setSelectedJobId}
                                      variant="row"
                                    />
                                  ))}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Tablet+: horizontal scroll grid */}
                <div className="hidden md:block -mx-4 space-y-2 overflow-x-auto px-4 pb-2">
                  {monthWeeks.map((week, weekIndex) => (
                    <div
                      key={weekIndex}
                      className="flex gap-2"
                      style={{ minWidth: `${7 * 160}px` }}
                    >
                      {week.map((day, dayInWeek) => {
                        const dayIndex = weekIndex * 7 + dayInWeek;
                        const dayJobs = jobsByDay[dayIndex] ?? [];
                        const isCurrentMonth = day.getMonth() === anchorDate.getMonth();
                        const isToday = sameLocalDate(Date.now(), day);
                        const unassignedCount = dayJobs.filter((j) => getJobAssigneeNames(j).length === 0).length;

                        return (
                          <div
                            key={day.toISOString()}
                            className={`flex flex-1 flex-col rounded-xl border ${
                              isToday
                                ? "border-brand-400 bg-brand-50/30"
                                : isCurrentMonth
                                  ? "border-border bg-slate-50/60"
                                  : "border-slate-200 bg-slate-100/40"
                            }`}
                          >
                            <div className={`flex items-center justify-between gap-1 rounded-t-xl px-2 py-1.5 ${
                              isToday ? "bg-brand-100/50" : isCurrentMonth ? "bg-slate-100/80" : "bg-slate-100/40"
                            }`}>
                              <div>
                                <p className={`text-[10px] font-bold uppercase tracking-[0.16em] ${
                                  isToday ? "text-brand-700" : isCurrentMonth ? "text-slate-500" : "text-slate-400"
                                }`}>
                                  {isToday ? "Today" : day.toLocaleDateString(undefined, { weekday: "short" })}
                                </p>
                                <p className={`text-xs font-semibold ${isCurrentMonth ? "text-slate-800" : "text-slate-400"}`}>
                                  {day.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                                </p>
                              </div>
                              {dayJobs.length > 0 && (
                                <div className="text-right leading-none">
                                  <p className="text-[10px] font-semibold text-slate-500">{dayJobs.length}</p>
                                  {unassignedCount > 0 && (
                                    <p className="text-[10px] font-bold text-amber-600">{unassignedCount} open</p>
                                  )}
                                </div>
                              )}
                            </div>
                            <div className="flex-1 space-y-1 p-1.5">
                              {dayJobs.length === 0 ? (
                                <p className="py-1 text-center text-[11px] text-slate-400">&mdash;</p>
                              ) : (
                                <>
                                  {dayJobs.slice(0, 4).map((job) => (
                                    <CalendarJobCard
                                      key={job._id}
                                      job={job}
                                      selected={selectedJobId === job._id}
                                      onSelect={setSelectedJobId}
                                      variant="compact"
                                    />
                                  ))}
                                  {dayJobs.length > 4 && (
                                    <p className="text-center text-[10px] font-semibold text-slate-500">
                                      +{dayJobs.length - 4} more
                                    </p>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </>
            ) : viewMode === "week" ? (
              <>
                {/* Mobile: vertical stack */}
                <div className="space-y-2 md:hidden">
                  {visibleDays.map((day, index) => {
                    const isToday = sameLocalDate(Date.now(), day);
                    const dayJobs = jobsByDay[index];
                    const unassignedCount = dayJobs.filter((j) => getJobAssigneeNames(j).length === 0).length;
                    const workerNames = [
                      ...new Set(dayJobs.flatMap((j) => getJobAssigneeNames(j))),
                    ] as string[];

                    if (dayJobs.length === 0 && !isToday) return (
                      <div
                        key={day.toISOString()}
                        className="flex items-center justify-between rounded-xl border border-border bg-slate-50/60 px-3 py-2"
                      >
                        <div className="flex items-baseline gap-2">
                          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-slate-400">
                            {day.toLocaleDateString(undefined, { weekday: "short" })}
                          </p>
                          <p className="text-sm font-semibold text-slate-400">
                            {day.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                          </p>
                        </div>
                        <p className="text-xs text-slate-400">Off</p>
                      </div>
                    );

                    return (
                      <div
                        key={day.toISOString()}
                        className={`rounded-xl border ${
                          isToday ? "border-brand-400 bg-brand-50/30" : "border-border bg-slate-50/60"
                        }`}
                      >
                        <div className={`flex items-center justify-between rounded-t-xl px-3 py-2 ${isToday ? "bg-brand-100/50" : "bg-slate-100/80"}`}>
                          <div className="flex items-baseline gap-2">
                            <p className={`text-[11px] font-bold uppercase tracking-[0.18em] ${isToday ? "text-brand-700" : "text-slate-500"}`}>
                              {isToday ? "Today" : day.toLocaleDateString(undefined, { weekday: "short" })}
                            </p>
                            <p className="text-sm font-semibold text-slate-800">
                              {day.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            {dayJobs.length > 0 && (
                              <p className="text-xs font-semibold text-slate-600">
                                {dayJobs.length} job{dayJobs.length !== 1 ? "s" : ""}
                              </p>
                            )}
                            {unassignedCount > 0 && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                                {unassignedCount} open
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="space-y-1.5 p-2">
                          {dayJobs.length === 0 ? (
                            <p className="py-2 text-center text-xs text-slate-400">No jobs</p>
                          ) : (
                            dayJobs.map((job) => (
                              <CalendarJobCard
                                key={job._id}
                                job={job}
                                selected={selectedJobId === job._id}
                                onSelect={setSelectedJobId}
                                variant="row"
                              />
                            ))
                          )}
                        </div>
                        {workerNames.length > 0 && (
                          <div className="border-t border-border px-2 py-1.5">
                            <div className="flex flex-wrap gap-1">
                              {workerNames.map((name) => (
                                <span key={name} className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                                  {name.split(" ")[0]}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Tablet+: horizontal scroll columns */}
                <div className="hidden md:block -mx-4 overflow-x-auto px-4 pb-2">
                  <div className="flex gap-3" style={{ minWidth: `${visibleDays.length * 170}px` }}>
                    {visibleDays.map((day, index) => {
                      const isToday = sameLocalDate(Date.now(), day);
                      const dayJobs = jobsByDay[index];
                      const unassignedCount = dayJobs.filter((j) => getJobAssigneeNames(j).length === 0).length;
                      const workerNames = [
                        ...new Set(dayJobs.flatMap((j) => getJobAssigneeNames(j))),
                      ] as string[];

                      return (
                        <div
                          key={day.toISOString()}
                          className={`flex flex-1 flex-col rounded-xl border ${
                            isToday
                              ? "border-brand-400 bg-brand-50/30"
                              : "border-border bg-slate-50/60"
                          }`}
                        >
                          <div className={`rounded-t-xl px-3 py-2 ${isToday ? "bg-brand-100/50" : "bg-slate-100/80"}`}>
                            <div className="flex items-center justify-between">
                              <div>
                                <p className={`text-[11px] font-bold uppercase tracking-[0.18em] ${isToday ? "text-brand-700" : "text-slate-500"}`}>
                                  {isToday ? "Today" : day.toLocaleDateString(undefined, { weekday: "short" })}
                                </p>
                                <p className="text-sm font-semibold text-slate-800">
                                  {day.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                                </p>
                              </div>
                              <div className="text-right">
                                {dayJobs.length > 0 && (
                                  <p className="text-xs font-semibold text-slate-600">
                                    {dayJobs.length} job{dayJobs.length !== 1 ? "s" : ""}
                                  </p>
                                )}
                                {unassignedCount > 0 && (
                                  <p className="text-[11px] font-bold text-amber-600">
                                    {unassignedCount} open
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                          <div className="flex-1 space-y-1.5 p-2">
                            {dayJobs.length === 0 ? (
                              <p className="py-4 text-center text-xs text-slate-400">No jobs</p>
                            ) : (
                              dayJobs.map((job) => (
                                <CalendarJobCard
                                  key={job._id}
                                  job={job}
                                  selected={selectedJobId === job._id}
                                  onSelect={setSelectedJobId}
                                  variant="card"
                                />
                              ))
                            )}
                          </div>
                          {workerNames.length > 0 && (
                            <div className="border-t border-border px-2 py-1.5">
                              <div className="flex flex-wrap gap-1">
                                {workerNames.map((name) => (
                                  <span key={name} className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                                    {name.split(" ")[0]}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : viewMode === "list" ? (
              <div className="space-y-4">
                {visibleDays.map((day, index) => {
                  const dayJobs = jobsByDay[index] ?? [];
                  const isToday = sameLocalDate(Date.now(), day);
                  if (dayJobs.length === 0 && !isToday) {
                    return null;
                  }
                  const unassignedCount = dayJobs.filter(
                    (job) => job.status !== "CANCELLED" && job.status !== "COMPLETED" && getJobAssigneeNames(job).length === 0
                  ).length;

                  return (
                    <div key={day.toISOString()} className="space-y-2">
                      <div className={`flex items-center justify-between rounded-xl px-3 py-2 ${isToday ? "bg-brand-50 text-brand-800" : "bg-slate-100/80 text-slate-700"}`}>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold uppercase tracking-[0.14em]">
                            {isToday ? "Today" : day.toLocaleDateString(undefined, { weekday: "short" })}
                          </span>
                          <span className="text-sm font-semibold">
                            {day.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          <span>{dayJobs.length} job{dayJobs.length === 1 ? "" : "s"}</span>
                          {unassignedCount > 0 && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                              {unassignedCount} open
                            </span>
                          )}
                        </div>
                      </div>
                      {dayJobs.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-border px-3 py-3 text-center text-xs text-slate-400">
                          No jobs scheduled today
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {dayJobs.map((job) => (
                            <JobRow
                              key={job._id}
                              job={job}
                              isActive={selectedJobId === job._id}
                              onSelect={setSelectedJobId}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-3">
                {jobsByDay[0].map((job) => (
                  <JobRow
                    key={job._id}
                    job={job}
                    isActive={selectedJobId === job._id}
                    onSelect={setSelectedJobId}
                  />
                ))}
              </div>
            )}
          </section>

        </div>

        <aside id="dispatch-drawer" className="scroll-mt-4 xl:sticky xl:top-4 xl:self-start rounded-2xl border border-brand-200/70 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <h2 id="dispatch-drawer-heading" tabIndex={-1} className="text-lg font-bold outline-none">
              Dispatch Drawer
            </h2>
            {selectedJob ? (
              <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand-700">
                #{selectedJob._id.slice(-5)}
              </span>
            ) : null}
          </div>
          {!selectedJobId ? (
            <EmptyState
              icon={<CalendarDays className="h-8 w-8" />}
              heading="Select a job"
              description="Pick a job from the board or list to manage staffing and timing."
            />
          ) : selectedJob === undefined ? (
            <div className="space-y-3">
              <div className="skeleton h-24 rounded-xl" />
              <div className="skeleton h-6 w-2/3 rounded" />
              <div className="skeleton h-10 rounded-xl" />
              <div className="skeleton h-10 rounded-xl" />
            </div>
          ) : !selectedJob ? (
            <EmptyState
              icon={<CalendarDays className="h-8 w-8" />}
              heading="Job not found"
              description="This job may have been deleted. Pick another job from the board or list."
            />
          ) : (
            <div className="space-y-3">
              {selectedJob.status === "CANCELLED" && (
                <div className="rounded-2xl border border-rose-300 bg-rose-50 p-3 text-rose-900">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                      <div>
                        <p className="text-sm font-bold">Removed from active schedule (Cancelled)</p>
                        <p className="mt-0.5 text-xs text-rose-800">
                          Cancelled jobs are hidden from the active schedule board, queue, and stats. Audit history remains available below.
                        </p>
                      </div>
                    </div>
                  </div>
                  <button
                    className="mt-2 inline-flex items-center rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                    onClick={() => setSelectedJobId(null)}
                    type="button"
                  >
                    Back to active schedule
                  </button>
                </div>
              )}

              {isVictoriaHeldJob(selectedJob) && (
                <div className="rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 to-brand-50 px-3 py-2.5 text-amber-950">
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                    Held by Victoria — ready to assign
                  </div>
                  <p className="mt-0.5 text-xs text-amber-900/90">
                    Auto-scheduled to Victoria from intake. Reassign below when a cleaner is confirmed.
                  </p>
                </div>
              )}

              {/* Job header card */}
              <div className="rounded-2xl border border-border bg-gradient-to-br from-slate-50 to-white p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      {selectedJob.property?.name ?? "Unknown property"}
                      {selectedJob.isBackToBack && <span className="b2b-badge shrink-0">B2B</span>}
                      {isVictoriaHeldJob(selectedJob) && <VictoriaBadge label="Held by Victoria" />}
                    </p>
                    <p className="text-xs text-slate-600">
                      {selectedJob.property?.address ?? "No address on file"}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold ${statusTone(selectedJob.status)}`}>
                    {selectedJob.status}
                  </span>
                </div>
                <p className="mt-2 text-sm text-slate-700">
                  {selectedJob.isBackToBack ? "B2B Turnover" : selectedJob.jobType} | {formatJobWindow(selectedJob)}
                </p>
                <p className="text-xs text-slate-500">
                  Priority: {selectedJob.priority ?? "MEDIUM"}
                  {` | ${formatJobAssigneeLabel(selectedJob)}`}
                </p>

                {selectedJob.isBackToBack && (
                  <p className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                    <span className="font-bold">Guest arrives {formatArrivalTime(selectedJob.arrivalDeadline)}</span>
                    {selectedJob.arrivalDeadline ? ` on ${new Date(selectedJob.arrivalDeadline).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}` : ""}
                    {" "}— the turnover must be finished before then.
                  </p>
                )}

                {/* Compact info rows — only show non-empty fields */}
                {(selectedJob.notes || (selectedJob.arrivalDeadline && !selectedJob.isBackToBack) || selectedJob.clientLabel) && (
                  <div className="mt-2 space-y-1 border-t border-border pt-2 text-xs text-slate-600">
                    {selectedJob.arrivalDeadline && !selectedJob.isBackToBack && (
                      <p><span className="font-semibold text-slate-700">Guest arrival:</span> {formatOptionalDateTime(selectedJob.arrivalDeadline)}</p>
                    )}
                    {selectedJob.clientLabel && (
                      <p><span className="font-semibold text-slate-700">Client:</span> {selectedJob.clientLabel}{selectedJob.intakeSource ? ` (${selectedJob.intakeSource})` : ""}</p>
                    )}
                    {selectedJob.notes && (
                      <p><span className="font-semibold text-slate-700">Notes:</span> {selectedJob.notes}</p>
                    )}
                  </div>
                )}

                {/* Property details — compact */}
                {(selectedJob.property?.serviceNotes || selectedJob.property?.accessInstructions || selectedJob.property?.entryMethod) && (
                  <div className="mt-2 space-y-1 border-t border-border pt-2 text-xs text-slate-600">
                    {selectedJob.property.accessInstructions && (
                      <p><span className="font-semibold text-slate-700">Access:</span> {selectedJob.property.accessInstructions}</p>
                    )}
                    {selectedJob.property.entryMethod && (
                      <p><span className="font-semibold text-slate-700">Entry:</span> {selectedJob.property.entryMethod}</p>
                    )}
                    {selectedJob.property.serviceNotes && (
                      <p><span className="font-semibold text-slate-700">Service notes:</span> {selectedJob.property.serviceNotes}</p>
                    )}
                  </div>
                )}
              </div>

              {(selectedJob.property?.isArchived || selectedJob.property?.isActive === false) && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                  Dispatch edits are blocked — property is archived or inactive.
                </div>
              )}

              {/* Primary action */}
              <button
                className="field-button primary w-full px-4"
                disabled={
                  savingAction === "checklist" ||
                  selectedJob.checklistType === null ||
                  (selectedJob.assigneeIds ?? (selectedJob.assigneeId ? [selectedJob.assigneeId] : [])).length === 0 ||
                  (!selectedJob.linkedInspectionId && !selectedJob.canStartChecklist) ||
                  selectedJob.status === "COMPLETED" ||
                  selectedJob.status === "CANCELLED"
                }
                onClick={() => void handleChecklist()}
                type="button"
              >
                {savingAction === "checklist"
                  ? "Opening..."
                  : selectedJob.linkedInspectionId
                    ? "Open Linked Checklist"
                    : "Start Checklist"}
              </button>

              {!selectedJob.linkedInspectionId && selectedJob.checklistStartBlockReason ? (
                <p className="text-sm text-amber-700">{selectedJob.checklistStartBlockReason}</p>
              ) : null}

              {/* Consolidated dispatch controls */}
              <section className="rounded-2xl border border-border p-3 space-y-3">
                <h3 className="text-sm font-bold text-slate-600">Dispatch Controls</h3>

                <label className="block text-sm font-medium text-slate-700">
                  Primary Assignee
                  <select
                    className="input mt-1"
                    disabled={controlsLocked}
                    value={assigneeId}
                    onChange={(event) => {
                      const nextPrimary = event.target.value as Id<"users"> | "";
                      setAssigneeId(nextPrimary);
                      setAdditionalAssigneeIds((current) =>
                        nextPrimary
                          ? current.filter((assignedId) => assignedId !== nextPrimary)
                          : []
                      );
                    }}
                  >
                    <option value="">Unassigned</option>
                    {eligibleAssignees.map((user) => (
                      <option key={user._id} value={user._id}>
                        {user.name} ({user.role})
                      </option>
                    ))}
                  </select>
                </label>

                <fieldset
                  className="rounded-xl border border-border bg-slate-50 p-3"
                  disabled={controlsLocked || !assigneeId}
                >
                  <legend className="px-1 text-sm font-medium text-slate-700">
                    Additional Team Members
                  </legend>
                  <p className="mb-2 text-xs text-slate-500">
                    Add or remove teammates while keeping the primary assignee in charge of the checklist.
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {eligibleAssignees
                      .filter((user) => user._id !== assigneeId)
                      .map((user) => {
                        const checked = additionalAssigneeIds.includes(user._id);
                        return (
                          <label
                            key={user._id}
                            className="flex items-center gap-2 rounded-lg border border-border bg-white px-3 py-2 text-sm"
                          >
                            <input
                              checked={checked}
                              disabled={!checked && additionalAssigneeIds.length >= 7}
                              onChange={(event) =>
                                setAdditionalAssigneeIds((current) =>
                                  event.target.checked
                                    ? [...current, user._id]
                                    : current.filter((assignedId) => assignedId !== user._id)
                                )
                              }
                              type="checkbox"
                            />
                            <span className="truncate">{user.name}</span>
                          </label>
                        );
                      })}
                  </div>
                  {!assigneeId ? (
                    <p className="mt-2 text-xs text-slate-500">
                      Choose a primary assignee before adding teammates.
                    </p>
                  ) : null}
                </fieldset>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm font-medium text-slate-700">
                    Start
                    <input
                      className="input mt-1"
                      disabled={controlsLocked}
                      type="datetime-local"
                      value={scheduledStartInput}
                      onChange={(event) => {
                        const nextStart = event.target.value;
                        setScheduledStartInput(nextStart);
                        const nextEnd = shiftDatetimeLocalValue(nextStart, FOUR_HOURS_MS);
                        if (nextEnd) {
                          setScheduledEndInput(nextEnd);
                        }
                      }}
                    />
                  </label>
                  <label className="block text-sm font-medium text-slate-700">
                    End
                    <input
                      className="input mt-1"
                      disabled={controlsLocked}
                      type="datetime-local"
                      value={scheduledEndInput}
                      onChange={(event) => setScheduledEndInput(event.target.value)}
                    />
                  </label>
                </div>

                <label className="block text-sm font-medium text-slate-700">
                  Status
                  <select
                    className="input mt-1"
                    disabled={controlsLocked || selectedJob.status === "COMPLETED"}
                    value={statusInput}
                    onChange={(event) => {
                      setStatusInput(event.target.value as JobStatus);
                      setConfirmAction(null);
                    }}
                  >
                    {selectedJob.status === "COMPLETED" && <option value="COMPLETED">COMPLETED</option>}
                    {dispatchStatuses.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-sm font-medium text-slate-700">
                  <span className="flex items-center gap-2">
                    <input
                      className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                      checked={isBackToBackInput}
                      disabled={controlsLocked || !canEditBackToBack}
                      onChange={(event) => setIsBackToBackInput(event.target.checked)}
                      type="checkbox"
                    />
                    <span>Back-to-back turnover</span>
                  </span>
                  <span className="mt-1 block text-xs text-slate-500">
                    {canEditBackToBack
                      ? isBackToBackInput
                        ? "B2B keeps the guest arrival deadline locked to 4:00 PM on the scheduled day."
                        : "Turn this on when a same-day guest arrival makes the clean a B2B turnover."
                      : "Only cleaning jobs can be upgraded to or removed from B2B."}
                  </span>
                </label>

                {confirmAction === "cancelStatus" ? (
                  <div className="animate-slide-up flex gap-2">
                    <button
                      className="field-button danger flex-1 px-4"
                      disabled={savingAction === "status"}
                      onClick={() => {
                        setConfirmAction(null);
                        void handleStatusSave("CANCELLED");
                      }}
                      type="button"
                    >
                      {savingAction === "status" ? "Cancelling..." : "Confirm Cancel"}
                    </button>
                    <button
                      className="field-button ghost flex-1 px-4"
                      onClick={() => {
                        setConfirmAction(null);
                        setStatusInput(selectedJob.status);
                      }}
                      type="button"
                    >
                      Nevermind
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <button
                      className="field-button primary w-full px-4"
                      disabled={controlsLocked || savingAction === "saveAll" || !hasDispatchChanges}
                      onClick={() => {
                        if (statusInput === "CANCELLED" && statusInput !== selectedJob.status) {
                          setConfirmAction("cancelStatus");
                          return;
                        }
                        void handleSaveAllDispatchChanges();
                      }}
                      type="button"
                    >
                      {savingAction === "saveAll" ? "Saving..." : "Save Changes"}
                    </button>
                    {selectedJob.status !== "CANCELLED" &&
                      selectedJob.status !== "COMPLETED" &&
                      !controlsLocked && (
                        <button
                          className="field-button danger inline-flex w-full items-center justify-center gap-1.5 px-4"
                          disabled={savingAction === "status"}
                          onClick={() => {
                            setStatusInput("CANCELLED");
                            setConfirmAction("cancelStatus");
                          }}
                          type="button"
                        >
                          <XCircle className="h-4 w-4" />
                          Cancel Job
                        </button>
                      )}
                  </div>
                )}
              </section>

              {/* Delete — compact */}
              <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                <p className="text-xs text-emerald-800">
                  {autoCompleteBlockReason ?? "Use this for owner-completed work that needs to leave dispatch without a checklist or photo review."}
                </p>
                {confirmAction === "completeJob" ? (
                  <div className="animate-slide-up mt-2 flex gap-2">
                    <button
                      className="field-button primary flex-1 px-4"
                      disabled={!canAutoCompleteSelectedJob || savingAction === "complete"}
                      onClick={() => {
                        setConfirmAction(null);
                        void handleCompleteJob();
                      }}
                      type="button"
                    >
                      {savingAction === "complete" ? "Completing..." : "Confirm Complete"}
                    </button>
                    <button
                      className="field-button ghost flex-1 px-4"
                      onClick={() => setConfirmAction(null)}
                      type="button"
                    >
                      Keep Open
                    </button>
                  </div>
                ) : (
                  <button
                    className="field-button primary mt-2 w-full px-4"
                    disabled={!canAutoCompleteSelectedJob || savingAction === "complete"}
                    onClick={() => setConfirmAction("completeJob")}
                    type="button"
                  >
                    Auto-Complete Job
                  </button>
                )}
              </section>

              <section className="rounded-xl border border-rose-200 bg-rose-50 p-3">
                <p className="text-xs text-rose-700">
                  {deleteBlockReason ?? "Remove this dispatch entry. Linked, in-progress, and completed jobs stay protected."}
                </p>
                {confirmAction === "deleteJob" ? (
                  <div className="animate-slide-up mt-2 flex gap-2">
                    <button
                      className="field-button danger flex-1 px-4"
                      disabled={!canDeleteSelectedJob || savingAction === "delete"}
                      onClick={() => {
                        setConfirmAction(null);
                        void handleDeleteJob();
                      }}
                      type="button"
                    >
                      {savingAction === "delete" ? "Deleting..." : "Confirm Delete"}
                    </button>
                    <button
                      className="field-button ghost flex-1 px-4"
                      onClick={() => setConfirmAction(null)}
                      type="button"
                    >
                      Keep Job
                    </button>
                  </div>
                ) : (
                  <button
                    className="field-button danger mt-2 w-full px-4"
                    disabled={!canDeleteSelectedJob || savingAction === "delete"}
                    onClick={() => setConfirmAction("deleteJob")}
                    type="button"
                  >
                    {savingAction === "delete" ? "Deleting..." : "Delete Job"}
                  </button>
                )}
              </section>

              <section>
                <h3 className="mb-2 text-sm font-bold text-slate-600">Recent Events</h3>
                <Link className="mb-2 inline-block text-sm font-semibold text-brand-700 hover:underline" to={`/admin/inbox?job=${selectedJob._id}`}>View incoming requests for this job →</Link>
                {selectedJob.events.length === 0 ? (
                  <p className="text-xs text-slate-400">No events recorded yet.</p>
                ) : (
                  <div className="space-y-2">
                    {selectedJob.events.slice(0, 8).map((event) => {
                      const summaryText = summarizeMetadata(event.metadata);
                      return (
                        <div key={event._id} className="rounded-2xl border border-border bg-slate-50 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-semibold">{formatJobEventType(event.eventType)}</p>
                            <p className="text-xs text-slate-500">{new Date(event.createdAt).toLocaleString()}</p>
                          </div>
                          {summaryText && <p className="mt-1 text-xs text-slate-500">{summaryText}</p>}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}
        </aside>
      </section>
    </div>
  );
}

/** Compact B2B flag for dense board cards; sits before the (truncating) property name so it is never cut off. */
function B2BMarker() {
  return (
    <span
      className="mr-1 inline-flex shrink-0 items-center rounded-full border border-rose-300 bg-rose-100 px-1.5 align-middle text-[10px] font-bold leading-4 tracking-wider text-rose-700"
      title="B2B turnover: guest arrives 4:00 PM"
    >
      B2B<span className="sr-only"> turnover, guest arrives 4:00 PM</span>
    </span>
  );
}

function VictoriaBadge({
  compact = false,
  label = "Victoria · Assign",
}: {
  compact?: boolean;
  label?: string;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border border-amber-300 bg-gradient-to-r from-amber-50 to-brand-50 font-bold text-amber-900 ${
        compact ? "px-1.5 py-0 text-[9px] leading-4" : "px-2 py-0.5 text-[10px] leading-4"
      }`}
      title="Auto-scheduled to Victoria — assign cleaner"
    >
      {label}
    </span>
  );
}

function CalendarJobCard({
  job,
  selected,
  onSelect,
  variant,
}: {
  job: DispatchJob;
  selected: boolean;
  onSelect: (jobId: Id<"jobs">) => void;
  variant: "compact" | "card" | "row";
}) {
  const isUnassigned = getJobAssigneeNames(job).length === 0;
  const isVictoriaHeld = isVictoriaHeldJob(job);
  const isCancelled = job.status === "CANCELLED";

  const surfaceClass = isCancelled
    ? "border border-dashed border-rose-200 bg-rose-50/50 opacity-70"
    : isUnassigned
      ? "border border-dashed border-amber-300 bg-amber-50"
      : isVictoriaHeld
        ? "border border-amber-300/90 bg-gradient-to-r from-amber-50/75 via-white to-brand-50/40"
        : "border border-slate-200 bg-white";

  const ringClass = selected
    ? "ring-2 ring-brand-500 ring-offset-1 shadow-xs"
    : "hover:ring-1 hover:ring-brand-300";

  if (variant === "row") {
    return (
      <button
        className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left transition ${surfaceClass} ${ringClass}`}
        onClick={() => onSelect(job._id)}
        type="button"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <p className={`truncate text-sm font-semibold text-slate-900 ${isCancelled ? "line-through text-slate-500" : ""}`}>
            {job.isBackToBack && <B2BMarker />}
            {job.propertyName}
          </p>
          {isVictoriaHeld && <VictoriaBadge compact />}
        </div>
        <p className={`shrink-0 text-xs ${isUnassigned ? "font-semibold text-amber-700" : "text-slate-500"}`}>
          {isCancelled ? "Cancelled" : formatJobAssigneeLabel(job)}
        </p>
      </button>
    );
  }

  if (variant === "compact") {
    return (
      <button
        className={`w-full rounded px-1.5 py-1 text-left text-[11px] transition ${surfaceClass} ${ringClass}`}
        onClick={() => onSelect(job._id)}
        type="button"
      >
        <p className={`truncate font-semibold leading-snug text-slate-900 ${isCancelled ? "line-through text-slate-500" : ""}`}>
          {job.isBackToBack && <B2BMarker />}
          {job.propertyName}
        </p>
        <div className="mt-0.5 flex items-center justify-between gap-1">
          <p className={`truncate text-[10px] ${isUnassigned ? "font-semibold text-amber-700" : "text-slate-500"}`}>
            {isCancelled ? "Cancelled" : formatJobAssigneeLabel(job)}
          </p>
          {isVictoriaHeld && <VictoriaBadge compact label="Victoria" />}
        </div>
      </button>
    );
  }

  return (
    <button
      className={`w-full rounded-lg px-2.5 py-2 text-left transition ${surfaceClass} ${ringClass}`}
      onClick={() => onSelect(job._id)}
      type="button"
    >
      <p className={`truncate text-sm font-semibold leading-snug text-slate-900 ${isCancelled ? "line-through text-slate-500" : ""}`}>
        {job.isBackToBack && <B2BMarker />}
        {job.propertyName}
      </p>
      <div className="mt-0.5 flex flex-wrap items-center gap-1">
        <p className={`truncate text-xs ${isUnassigned ? "font-semibold text-amber-700" : "text-slate-500"}`}>
          {isCancelled ? "Cancelled" : formatJobAssigneeLabel(job)}
        </p>
        {isVictoriaHeld && <VictoriaBadge compact />}
      </div>
    </button>
  );
}

function formatArrivalTime(timestamp?: number) {
  return timestamp
    ? new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : "4:00 PM";
}

function statusLeftBorder(status: JobStatus) {
  switch (status) {
    case "SCHEDULED": return "border-l-sky-400";
    case "IN_PROGRESS": return "border-l-emerald-400";
    case "BLOCKED": return "border-l-amber-400";
    case "CANCELLED": return "border-l-rose-400";
    case "COMPLETED": return "border-l-slate-300";
  }
}

function JobRow({
  job,
  isActive,
  onSelect,
}: {
  job: DispatchJob;
  isActive: boolean;
  onSelect: (jobId: Id<"jobs">) => void;
}) {
  const isVictoriaHeld = isVictoriaHeldJob(job);
  const isCancelled = job.status === "CANCELLED";

  return (
    <button
      className={`w-full rounded-xl border border-border border-l-[3px] px-4 py-3 text-left transition ${statusLeftBorder(job.status)} ${
        isVictoriaHeld
          ? "bg-gradient-to-r from-amber-50/50 via-white to-brand-50/30"
          : "bg-white"
      } ${isCancelled ? "opacity-70" : ""} ${
        isActive
          ? "ring-2 ring-brand-500 ring-offset-1 shadow-xs"
          : "hover:ring-1 hover:ring-brand-200 hover:ring-offset-1"
      }`}
      onClick={() => onSelect(job._id)}
      type="button"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-bold text-slate-900">
              {new Date(job.scheduledStart).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
            </p>
            <span className={`truncate text-sm font-semibold text-slate-700 ${isCancelled ? "line-through" : ""}`}>
              {job.propertyName}
            </span>
            {job.isBackToBack && <span className="b2b-badge shrink-0">B2B</span>}
            {isVictoriaHeld && <VictoriaBadge />}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {formatJobAssigneeLabel(job)} &middot; {job.isBackToBack ? "B2B Turnover" : job.jobType}
            {job.priority && job.priority !== "MEDIUM" ? ` · ${job.priority}` : ""}
          </p>
        </div>
        <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusTone(job.status)}`}>
          {job.status}
        </span>
      </div>
    </button>
  );
}





