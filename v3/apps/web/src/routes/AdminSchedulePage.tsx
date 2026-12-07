import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import type { Id } from "convex/_generated/dataModel";
import { api } from "convex/_generated/api";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  ClipboardCheck,
  ClipboardList,
  Clock3,
  ExternalLink,
  Flame,
  History,
  Inbox,
  KeyRound,
  List,
  MapPin,
  PanelRight,
  PenLine,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  Timer,
  Trash2,
  UserCheck,
  UserRound,
  Users,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { statusTone } from "@/lib/statusColors";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import {
  urgencyBorderClass,
  urgencyLabelText,
  getUrgencyLevel,
  urgencyLabelTone,
} from "@/lib/urgency";
import { EmptyState } from "@/components/EmptyState";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { useEdition } from "@/editions/EditionContext";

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
  | "checklistSelf"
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
  /** Admin-only info (early start, unassigned, worker at capacity). Never blocks. */
  checklistStartNote?: string;
  /** False when starting for the assigned worker would fail; the admin can still run it. */
  canStartChecklistForAssignee?: boolean;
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
/** Stable DOM anchor for a day section so the mobile 7-day jump bar can scroll to it. */
function dayAnchorId(day: Date) {
  return `dispatch-day-${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`;
}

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
      return `${previous} to Cancelled · Source: ${String(parsed.mailboxId)} · Message ${String(parsed.deliveryId)}`;
    }
    const previousStatus = formatStatusWord(parsed.previousStatus);
    const nextStatus = formatStatusWord(parsed.nextStatus);
    if (previousStatus && nextStatus) {
      return `${previousStatus} to ${nextStatus}${typeof parsed.source === "string" ? ` · ${parsed.source.replace(/_/g, " ")}` : ""}`;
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
  const { user: currentUser } = useCurrentUser();
  // Spatial Bento ("edition-2") = multi-column runway + sticky cockpit inspector;
  // Focus Deck ("edition-1") = scannable day cards + step-by-step inspector.
  const { edition } = useEdition();
  const isFocusDeck = edition === "edition-1";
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
  const [b2bOnly, setB2bOnly] = useState(false);
  const [showCancelled, setShowCancelled] = useState(false);
  // Phones (< md): the 4 filter selects + cancelled archive live in a collapsible drawer
  // so the dispatch runway stays above the fold.
  const [showMobileFilters, setShowMobileFilters] = useState(false);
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
  const [inspectorStep, setInspectorStep] = useState(0);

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
        if (b2bOnly && !job.isBackToBack) {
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
      b2bOnly,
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

  // Header KPI chips count the whole date window (ignoring filters) so they stay stable while
  // they are used as one-tap filter toggles.
  const windowKpis = useMemo(() => {
    const activeJobs = (jobs ?? []).filter((job) => job.status !== "CANCELLED");
    return {
      total: activeJobs.length,
      unassigned: activeJobs.filter(
        (job) => job.status !== "COMPLETED" && getJobAssigneeNames(job).length === 0
      ).length,
      b2b: activeJobs.filter((job) => job.isBackToBack).length,
      inProgress: activeJobs.filter((job) => job.status === "IN_PROGRESS").length,
      completed: activeJobs.filter((job) => job.status === "COMPLETED").length,
    };
  }, [jobs]);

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
        setB2bOnly(false);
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

  // Each newly selected job opens the Focus Deck inspector on its first step.
  useEffect(() => {
    setInspectorStep(0);
  }, [selectedJobId]);

  /** Board/queue selection: below the xl split layout, bring the inspector into view. */
  const handleSelectJob = useCallback(
    (jobId: Id<"jobs">) => {
      setSelectedJobId(jobId);
      if (typeof window === "undefined" || !window.matchMedia?.("(max-width: 1279px)").matches) {
        return;
      }
      window.requestAnimationFrame(() => {
        const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        document
          .getElementById("dispatch-drawer")
          ?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      });
    },
    [setSelectedJobId]
  );

  function openCreatePanel() {
    if (showCreateForm) {
      setShowCreateForm(false);
      return;
    }
    setShowCreateForm(true);
    window.requestAnimationFrame(() => {
      const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      document
        .getElementById("schedule-job-panel")
        ?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    });
  }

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

  async function handleChecklist(options?: { asSelf?: boolean }) {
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
    if (selectedJob.status === "COMPLETED" || selectedJob.status === "CANCELLED") {
      toast.error("This job cannot start a checklist");
      return;
    }
    if (!selectedJob.canStartChecklist) {
      toast.error(selectedJob.checklistStartBlockReason ?? "This checklist is not ready to start");
      return;
    }

    const hasAssignee =
      (selectedJob.assigneeIds ?? (selectedJob.assigneeId ? [selectedJob.assigneeId] : [])).length > 0;
    // Unassigned jobs always run as the admin; assigned jobs run for the worker
    // unless the admin explicitly steps in.
    const asSelf = options?.asSelf === true || !hasAssignee;
    if (asSelf && hasAssignee && !currentUser?._id) {
      toast.error("Still loading your account. Try again in a moment.");
      return;
    }

    setSavingAction(asSelf ? "checklistSelf" : "checklist");
    try {
      const inspectionId = await createInspection({
        propertyId: selectedJob.propertyId,
        type: selectedJob.checklistType,
        jobId: selectedJob._id,
        ...(asSelf && currentUser?._id ? { assigneeId: currentUser._id } : {}),
      });
      toast.success(asSelf ? "Checklist started — you're running it" : "Checklist started from dispatch");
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
      : viewMode === "day"
        ? anchorDate.toLocaleDateString(undefined, {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
          })
        : formatWindowLabel(windowStart, windowEnd);
  const jobsLoading = jobs === undefined;
  const activeFilterCount = [
    assigneeFilter !== "ALL",
    propertyFilter !== "ALL",
    statusFilter !== "ALL",
    jobTypeFilter !== "ALL",
    victoriaQueueOnly,
    b2bOnly,
  ].filter(Boolean).length;
  // Badge for the mobile "Filters" drawer toggle: only the controls tucked inside it.
  const drawerFilterCount = [
    assigneeFilter !== "ALL",
    propertyFilter !== "ALL",
    statusFilter !== "ALL",
    jobTypeFilter !== "ALL",
    showCancelled,
  ].filter(Boolean).length;
  const boardTitle =
    viewMode === "month"
      ? "Month Board"
      : viewMode === "week"
        ? isFocusDeck
          ? "Week, Day by Day"
          : "7-Day Runway"
        : viewMode === "list"
          ? "Chronological List"
          : "Day Board";

  function resetFilters() {
    setAssigneeFilter("ALL");
    setPropertyFilter("ALL");
    setStatusFilter("ALL");
    setJobTypeFilter("ALL");
    setVictoriaQueueOnly(false);
    setB2bOnly(false);
  }

  function toggleVictoriaQueue() {
    setVictoriaQueueOnly((current) => {
      const next = !current;
      if (next) {
        setAssigneeFilter("ALL");
      }
      return next;
    });
  }

  function toggleShowCancelled() {
    setShowCancelled((current) => {
      const next = !current;
      if (!next && statusFilter === "CANCELLED") {
        setStatusFilter("ALL");
      }
      return next;
    });
  }

  function toggleStatusKpi(status: JobStatus) {
    setStatusFilter((current) => (current === status ? "ALL" : status));
  }

  // ── Board rendering helpers ──

  function renderDayStackCard(day: Date, dayJobs: DispatchJob[], options: { muted?: boolean } = {}) {
    const isToday = sameLocalDate(Date.now(), day);
    const openCount = dayJobs.filter(isOpenUnassigned).length;
    const b2bCount = dayJobs.filter((job) => job.isBackToBack && job.status !== "CANCELLED").length;
    const crewNames = [...new Set(dayJobs.flatMap((job) => getJobAssigneeNames(job)))];

    if (dayJobs.length === 0 && !isToday) {
      return (
        <div
          key={day.toISOString()}
          className="flex min-h-[44px] min-w-0 scroll-mt-4 items-center justify-between rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 px-3 py-2 sm:px-4"
          id={dayAnchorId(day)}
        >
          <DayLabel day={day} muted />
          <p className="text-xs font-semibold text-slate-400">No jobs</p>
        </div>
      );
    }

    return (
      <div
        key={day.toISOString()}
        className={`min-w-0 scroll-mt-4 overflow-hidden rounded-2xl border ${
          isToday
            ? "border-brand-300 bg-brand-50/30 shadow-[0_8px_24px_-16px_rgba(190,24,93,0.45)]"
            : options.muted
              ? "border-slate-200 bg-slate-50/60"
              : "border-slate-200 bg-white"
        }`}
        id={dayAnchorId(day)}
      >
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-4 ${
            isToday ? "bg-brand-100/60" : "bg-slate-50"
          }`}
        >
          <DayLabel day={day} muted={options.muted} />
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="pill-badge neutral">
              {dayJobs.length} job{dayJobs.length === 1 ? "" : "s"}
            </span>
            {b2bCount > 0 && (
              <span className="pill-badge danger">
                <Flame aria-hidden className="h-3 w-3" />
                {b2bCount} B2B
              </span>
            )}
            {openCount > 0 && <span className="pill-badge warn">{openCount} need crew</span>}
          </div>
        </div>
        <div className="min-w-0 space-y-2 p-2 sm:p-2.5">
          {dayJobs.length === 0 ? (
            <p className="py-3 text-center text-xs font-medium text-slate-400">
              Nothing scheduled today
            </p>
          ) : (
            dayJobs.map((job) => (
              <JobTile
                key={job._id}
                job={job}
                onSelect={handleSelectJob}
                selected={selectedJobId === job._id}
                variant="row"
              />
            ))
          )}
        </div>
        {crewNames.length > 0 && (
          <div className="flex min-w-0 items-center gap-2 overflow-hidden border-t border-slate-100 px-3 py-2 sm:px-4">
            <Users aria-hidden className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <CrewAvatars max={8} names={crewNames} />
          </div>
        )}
      </div>
    );
  }

  function renderMonthGroupedList() {
    return (
      <div className="space-y-4">
        {monthWeeks.map((week, weekIndex) => {
          const weekDays = week
            .map((day, dayInWeek) => ({ day, dayJobs: jobsByDay[weekIndex * 7 + dayInWeek] ?? [] }))
            .filter(({ day, dayJobs }) => dayJobs.length > 0 || sameLocalDate(Date.now(), day));
          return (
            <div key={weekIndex} className="space-y-2">
              <p className="px-1 text-[10px] font-extrabold uppercase tracking-[0.18em] text-slate-400">
                Week of {week[0].toLocaleDateString(undefined, { month: "short", day: "numeric" })}
              </p>
              {weekDays.length === 0 ? (
                <div className="flex min-h-[44px] items-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-2">
                  <p className="text-xs font-semibold text-slate-400">No jobs this week</p>
                </div>
              ) : (
                weekDays.map(({ day, dayJobs }) =>
                  renderDayStackCard(day, dayJobs, {
                    muted: day.getMonth() !== anchorDate.getMonth(),
                  })
                )
              )}
            </div>
          );
        })}
      </div>
    );
  }

  function renderMonthGrid() {
    return (
      <div className="-mx-4 overflow-x-auto px-4 pb-2">
        <div className="min-w-[980px] space-y-1.5">
          <div className="grid grid-cols-7 gap-1.5">
            {visibleDays.slice(0, 7).map((day) => (
              <p
                key={day.toISOString()}
                className="px-2 text-[10px] font-extrabold uppercase tracking-[0.18em] text-slate-400"
              >
                {day.toLocaleDateString(undefined, { weekday: "short" })}
              </p>
            ))}
          </div>
          {monthWeeks.map((week, weekIndex) => (
            <div key={weekIndex} className="grid grid-cols-7 gap-1.5">
              {week.map((day, dayInWeek) => {
                const dayJobs = jobsByDay[weekIndex * 7 + dayInWeek] ?? [];
                const isCurrentMonth = day.getMonth() === anchorDate.getMonth();
                const isToday = sameLocalDate(Date.now(), day);
                const openCount = dayJobs.filter(isOpenUnassigned).length;
                return (
                  <div
                    key={day.toISOString()}
                    className={`flex min-h-[132px] flex-col rounded-xl border ${
                      isToday
                        ? "border-brand-300 bg-brand-50/40"
                        : isCurrentMonth
                          ? "border-slate-200 bg-white"
                          : "border-slate-100 bg-slate-50/70"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 px-2 pt-1.5">
                      <span
                        className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-extrabold tabular-nums ${
                          isToday
                            ? "bg-brand-600 text-white"
                            : isCurrentMonth
                              ? "text-slate-800"
                              : "text-slate-400"
                        }`}
                      >
                        {day.getDate()}
                      </span>
                      {openCount > 0 && (
                        <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-bold text-amber-800">
                          {openCount} open
                        </span>
                      )}
                    </div>
                    <div className="flex-1 space-y-1 p-1.5">
                      {dayJobs.slice(0, 3).map((job) => (
                        <JobTile
                          key={job._id}
                          job={job}
                          onSelect={handleSelectJob}
                          selected={selectedJobId === job._id}
                          variant="compact"
                        />
                      ))}
                      {dayJobs.length > 3 && (
                        <button
                          className="w-full rounded-lg py-1 text-center text-[11px] font-bold text-brand-700 hover:bg-brand-50"
                          onClick={() => {
                            setAnchorDate(startOfDayLocal(day));
                            setViewMode("day");
                          }}
                          type="button"
                        >
                          +{dayJobs.length - 3} more
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    );
  }

  function renderWeekRunway() {
    return (
      <div className="-mx-4 overflow-x-auto px-4 pb-2">
        <div className="grid min-w-[1050px] grid-cols-7 gap-2.5">
          {visibleDays.map((day, index) => {
            const isToday = sameLocalDate(Date.now(), day);
            const dayJobs = jobsByDay[index] ?? [];
            const openCount = dayJobs.filter(isOpenUnassigned).length;
            const b2bCount = dayJobs.filter((job) => job.isBackToBack && job.status !== "CANCELLED").length;
            const crewNames = [...new Set(dayJobs.flatMap((job) => getJobAssigneeNames(job)))];
            return (
              <div
                key={day.toISOString()}
                className={`flex min-h-[320px] flex-col rounded-2xl border ${
                  isToday
                    ? "border-brand-300 bg-brand-50/40 shadow-[0_10px_28px_-18px_rgba(190,24,93,0.55)]"
                    : "border-slate-200 bg-slate-50/60"
                }`}
              >
                <div
                  className={`rounded-t-2xl border-b px-3 py-2.5 ${
                    isToday ? "border-brand-200 bg-brand-100/60" : "border-slate-200 bg-white"
                  }`}
                >
                  <DayLabel day={day} stacked />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    <span className="pill-badge neutral">{dayJobs.length}</span>
                    {b2bCount > 0 && (
                      <span className="pill-badge danger">
                        <Flame aria-hidden className="h-3 w-3" />
                        {b2bCount}
                      </span>
                    )}
                    {openCount > 0 && <span className="pill-badge warn">{openCount} open</span>}
                  </div>
                </div>
                <div className="flex-1 space-y-1.5 p-2">
                  {dayJobs.length === 0 ? (
                    <p className="py-6 text-center text-xs font-medium text-slate-400">Clear runway</p>
                  ) : (
                    dayJobs.map((job) => (
                      <JobTile
                        key={job._id}
                        job={job}
                        onSelect={handleSelectJob}
                        selected={selectedJobId === job._id}
                        variant="lane"
                      />
                    ))
                  )}
                </div>
                {crewNames.length > 0 && (
                  <div className="border-t border-slate-200 px-2 py-2">
                    <CrewAvatars max={5} names={crewNames} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  /** Phones/tablets: compact 7-day jump bar above the stacked week sections. */
  function renderWeekDateJumpBar() {
    return (
      <nav
        aria-label="Jump to day"
        className="-mx-1 grid grid-cols-7 gap-1 px-1 lg:hidden"
      >
        {visibleDays.map((day, index) => {
          const isToday = sameLocalDate(Date.now(), day);
          const count = (jobsByDay[index] ?? []).length;
          return (
            <button
              key={day.toISOString()}
              aria-label={`Jump to ${day.toLocaleDateString(undefined, {
                weekday: "long",
                month: "short",
                day: "numeric",
              })}, ${count} job${count === 1 ? "" : "s"}`}
              className={`flex min-h-[48px] min-w-0 flex-col items-center justify-center rounded-xl border px-0.5 py-1 transition ${
                isToday
                  ? "border-brand-400 bg-brand-50 text-brand-800"
                  : count > 0
                    ? "border-slate-200 bg-white text-slate-800 hover:border-brand-300"
                    : "border-slate-100 bg-slate-50/70 text-slate-400"
              }`}
              onClick={() => {
                const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
                document
                  .getElementById(dayAnchorId(day))
                  ?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
              }}
              type="button"
            >
              <span className="text-[9px] font-extrabold uppercase tracking-wider">
                {day.toLocaleDateString(undefined, { weekday: "narrow" })}
              </span>
              <span className="text-sm font-extrabold leading-tight tabular-nums">{day.getDate()}</span>
              <span
                className={`mt-0.5 h-1.5 w-1.5 rounded-full ${
                  count > 0 ? (isToday ? "bg-brand-500" : "bg-slate-400") : "bg-transparent"
                }`}
              />
            </button>
          );
        })}
      </nav>
    );
  }

  function renderBoard() {
    if (jobsLoading) {
      return (
        <div className="space-y-3" role="status">
          <div className="skeleton h-24 rounded-2xl" />
          <div className="skeleton h-24 rounded-2xl" />
          <div className="skeleton h-24 rounded-2xl" />
        </div>
      );
    }
    if (filteredJobs.length === 0) {
      return (
        <EmptyState
          icon={<CalendarDays className="h-8 w-8" />}
          heading="No jobs match this view"
          description={
            activeFilterCount > 0
              ? "Clear a filter above or move to another date window."
              : "Nothing is scheduled in this window yet. Use Schedule Job to add one."
          }
        />
      );
    }
    if (viewMode === "month") {
      return isFocusDeck ? (
        renderMonthGroupedList()
      ) : (
        <>
          <div className="md:hidden">{renderMonthGroupedList()}</div>
          <div className="hidden md:block">{renderMonthGrid()}</div>
        </>
      );
    }
    if (viewMode === "week") {
      const stack = (
        <div className="min-w-0 space-y-2.5">
          {renderWeekDateJumpBar()}
          {visibleDays.map((day, index) => renderDayStackCard(day, jobsByDay[index] ?? []))}
        </div>
      );
      return isFocusDeck ? (
        stack
      ) : (
        <>
          <div className="lg:hidden">{stack}</div>
          <div className="hidden lg:block">{renderWeekRunway()}</div>
        </>
      );
    }
    if (viewMode === "list") {
      return (
        <div className="space-y-2.5">
          {visibleDays.map((day, index) => {
            const dayJobs = jobsByDay[index] ?? [];
            if (dayJobs.length === 0 && !sameLocalDate(Date.now(), day)) {
              return null;
            }
            return renderDayStackCard(day, dayJobs);
          })}
        </div>
      );
    }
    const dayJobs = jobsByDay[0] ?? [];
    return dayJobs.length === 0 ? (
      <EmptyState
        icon={<CalendarDays className="h-8 w-8" />}
        heading="Nothing on this day"
        description="Move to another day or switch to Week to see the full runway."
      />
    ) : (
      <div className={isFocusDeck ? "space-y-2" : "grid min-w-0 grid-cols-1 gap-2 lg:grid-cols-2"}>
        {dayJobs.map((job) => (
          <JobTile
            key={job._id}
            job={job}
            onSelect={handleSelectJob}
            selected={selectedJobId === job._id}
            variant="row"
          />
        ))}
      </div>
    );
  }

  function renderUnassignedQueue() {
    if (jobsLoading) {
      return <div className="skeleton h-28 rounded-2xl" />;
    }
    if (unassignedJobs.length === 0) {
      return (
        <div className="flex min-h-[52px] items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-sm font-semibold text-emerald-800">
          <CircleCheck aria-hidden className="h-4 w-4 shrink-0" />
          Every job in this window has a crew.
        </div>
      );
    }

    const visibleQueue = isFocusDeck && !showAllUnassigned ? unassignedJobs.slice(0, 3) : unassignedJobs;
    const queueCards = visibleQueue.map((job) => {
      const urgency = urgencyLabelText(job.scheduledStart);
      const level = getUrgencyLevel(job.scheduledStart);
      const quickValue = quickAssigneeByJobId[job._id] ?? "";
      return (
        <div
          key={job._id}
          className={`flex flex-col gap-2.5 rounded-2xl border bg-white p-3 transition ${urgencyBorderClass(
            job.scheduledStart
          )} ${job.isBackToBack ? "b2b-card-accent" : ""} ${
            selectedJobId === job._id
              ? "border-brand-400 ring-2 ring-brand-200"
              : "border-amber-200"
          } ${isFocusDeck ? "" : "w-[290px] shrink-0 snap-start"}`}
        >
          <button
            className="min-h-[44px] w-full text-left"
            onClick={() => handleSelectJob(job._id)}
            type="button"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="flex min-w-0 items-center gap-1.5 font-bold text-slate-900">
                {job.isBackToBack && <B2BBadge compact />}
                <span className="truncate">{job.propertyName}</span>
              </p>
              {urgency && level && (
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${urgencyLabelTone(level)}`}
                >
                  {urgency}
                </span>
              )}
            </div>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <Clock3 aria-hidden className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              {formatJobWindow(job)}
            </p>
            <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              {formatJobTypeLabel(job.jobType, job.isBackToBack)}
            </p>
          </button>
          <div className="flex gap-2">
            <select
              aria-label={`Assign crew for ${job.propertyName}`}
              className="input min-w-0 max-w-full flex-1 truncate"
              onChange={(event) =>
                setQuickAssigneeByJobId((current) => ({
                  ...current,
                  [job._id]: event.target.value as Id<"users"> | "",
                }))
              }
              value={quickValue}
            >
              <option value="">Pick crew</option>
              {eligibleAssigneesForDispatchJob(job).map((user) => (
                <option key={user._id} value={user._id}>
                  {user.name} ({formatRole(user.role)})
                </option>
              ))}
            </select>
            <button
              className="field-button secondary inline-flex shrink-0 items-center gap-1.5 px-4"
              disabled={quickAssigningJobId === job._id || !quickValue}
              onClick={() => void handleQuickAssign(job)}
              type="button"
            >
              <UserCheck aria-hidden className="h-4 w-4" />
              {quickAssigningJobId === job._id ? "Assigning..." : "Assign"}
            </button>
          </div>
        </div>
      );
    });

    return isFocusDeck ? (
      <div className="space-y-2">
        {queueCards}
        {unassignedJobs.length > 3 && (
          <button
            className="field-button ghost w-full px-4 text-sm"
            onClick={() => setShowAllUnassigned((prev) => !prev)}
            type="button"
          >
            {showAllUnassigned ? "Show fewer" : `Show all ${unassignedJobs.length} jobs needing crew`}
          </button>
        )}
      </div>
    ) : (
      <div className="-mx-4 flex snap-x gap-2.5 overflow-x-auto px-4 pb-1.5">{queueCards}</div>
    );
  }

  function renderCreatePanel() {
    if (!showCreateForm) {
      return null;
    }
    return (
      <section
        aria-labelledby="schedule-job-heading"
        className="animate-slide-up scroll-mt-4 rounded-3xl border border-brand-200 bg-white p-4 shadow-[0_18px_40px_-28px_rgba(190,24,93,0.5)] sm:p-5"
        id="schedule-job-panel"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white">
              <Plus aria-hidden className="h-5 w-5" />
            </span>
            <div>
              <h2 id="schedule-job-heading" className="font-display text-lg font-bold text-slate-900">
                Schedule a Job
              </h2>
              <p className="text-sm text-slate-600">
                Add a turnover for any day and assign the crew now or later.
              </p>
            </div>
          </div>
          <button
            aria-label="Close schedule job form"
            className="icon-button h-11 w-11 shrink-0"
            onClick={() => setShowCreateForm(false)}
            type="button"
          >
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>

        <div className={`mt-4 grid min-w-0 grid-cols-1 gap-4 ${isFocusDeck ? "" : "lg:grid-cols-2"}`}>
          <FormGroup icon={MapPin} title="Where & what">
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-sm font-semibold text-slate-700">
                Property
                <select
                  className="input mt-1 w-full min-w-0 max-w-full truncate"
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
              <label className="text-sm font-semibold text-slate-700">
                Job type
                <select
                  className="input mt-1 w-full min-w-0 max-w-full truncate"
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
                  {jobTypes
                    .filter((type): type is JobType => type !== "ALL")
                    .map((type) => (
                      <option key={type} value={type}>
                        {formatJobTypeLabel(type)}
                      </option>
                    ))}
                </select>
              </label>
            </div>
          </FormGroup>

          <FormGroup icon={CalendarClock} title="When">
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-sm font-semibold text-slate-700">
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
              <label className="text-sm font-semibold text-slate-700">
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
            </div>
          </FormGroup>

          <FormGroup
            hint="Pick several cleaners to split combo and unit-bonus payroll evenly."
            icon={Users}
            title="Crew"
          >
            {eligibleCreateAssignees.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-sm text-slate-500">
                No eligible {requiredRoleForJobType(createForm.jobType) === "INSPECTOR" ? "inspectors" : "cleaners"} are active.
              </p>
            ) : (
              <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                {eligibleCreateAssignees.map((user) => {
                  const checked = createForm.assigneeIds.includes(user._id);
                  return (
                    <CrewPill
                      key={user._id}
                      checked={checked}
                      name={user.name}
                      onChange={(nextChecked) =>
                        updateCreateForm((current) => ({
                          ...current,
                          assigneeIds: nextChecked
                            ? [...current.assigneeIds, user._id]
                            : current.assigneeIds.filter((assigneeId) => assigneeId !== user._id),
                        }))
                      }
                      role={user.role}
                    />
                  );
                })}
              </div>
            )}
          </FormGroup>

          <FormGroup icon={Flame} title="B2B & priority">
            <div className="space-y-3">
              {createForm.jobType === "CLEANING" && (
                <B2BToggle
                  checked={createForm.isBackToBack}
                  description="Guest arrives the same day. Locks the arrival deadline to 4:00 PM."
                  onChange={(checked) =>
                    updateCreateForm((current) => ({
                      ...current,
                      isBackToBack: checked,
                      arrivalDeadline: checked
                        ? buildBackToBackArrivalLocalValue(current.scheduledStart)
                        : "",
                    }))
                  }
                />
              )}
              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="text-sm font-semibold text-slate-700">
                  Priority
                  <select
                    className="input mt-1 w-full min-w-0 max-w-full truncate"
                    value={createForm.priority}
                    onChange={(event) =>
                      updateCreateForm((current) => ({
                        ...current,
                        priority: event.target.value as Priority,
                      }))
                    }
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="URGENT">Urgent</option>
                  </select>
                </label>
                <label className="text-sm font-semibold text-slate-700">
                  Intake source
                  <select
                    className="input mt-1 w-full min-w-0 max-w-full truncate"
                    value={createForm.intakeSource}
                    onChange={(event) =>
                      updateCreateForm((current) => ({
                        ...current,
                        intakeSource: event.target.value as IntakeSource,
                      }))
                    }
                  >
                    <option value="MANUAL">Manual</option>
                    <option value="EMAIL">Email</option>
                    <option value="TEXT">Text</option>
                    <option value="PHONE">Phone</option>
                  </select>
                </label>
                <label className="text-sm font-semibold text-slate-700">
                  Guest arrival
                  <input
                    className="input mt-1"
                    disabled={createForm.isBackToBack}
                    type="datetime-local"
                    value={createForm.arrivalDeadline}
                    onChange={(event) =>
                      updateCreateForm((current) => ({ ...current, arrivalDeadline: event.target.value }))
                    }
                  />
                </label>
              </div>
              {createForm.isBackToBack && (
                <p className="text-xs font-semibold text-rose-700">
                  B2B turnovers lock guest arrival to 4:00 PM.
                </p>
              )}
            </div>
          </FormGroup>
        </div>

        <label className="mt-4 block text-sm font-semibold text-slate-700">
          Job notes
          <textarea
            className="input mt-1 min-h-20"
            placeholder="Cleaning instructions, guest issues, or dispatch notes"
            value={createForm.notes}
            onChange={(event) => updateCreateForm((current) => ({ ...current, notes: event.target.value }))}
          />
        </label>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
          {createConfirmArmed ? (
            <>
              <p className="mr-auto text-sm font-semibold text-slate-700">
                Add this job to the schedule?
              </p>
              <button
                className="field-button ghost min-h-[48px] px-5"
                disabled={savingAction === "create"}
                onClick={() => setCreateConfirmArmed(false)}
                type="button"
              >
                Keep Editing
              </button>
              <button
                className="field-button primary inline-flex min-h-[48px] items-center gap-2 px-6"
                disabled={savingAction === "create"}
                onClick={() => void handleCreateJob()}
                type="button"
              >
                <Check aria-hidden className="h-4 w-4" />
                {savingAction === "create" ? "Creating..." : "Confirm & Schedule"}
              </button>
            </>
          ) : (
            <button
              className="field-button primary inline-flex min-h-[48px] items-center gap-2 px-6"
              disabled={savingAction === "create"}
              onClick={() => setCreateConfirmArmed(true)}
              type="button"
            >
              <Plus aria-hidden className="h-4 w-4" />
              Schedule Job
            </button>
          )}
        </div>
      </section>
    );
  }

  // ── Inspector (#dispatch-drawer) sections ──

  function renderInspectorSection(step: InspectorStepKey, job: DispatchDetail) {
    switch (step) {
      case "timing":
        return (
          <div className="space-y-3">
            <p className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-700">
              <Clock3 aria-hidden className="h-4 w-4 shrink-0 text-slate-400" />
              {formatJobWindow(job)}
            </p>
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-sm font-semibold text-slate-700">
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
              <label className="block text-sm font-semibold text-slate-700">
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
            <p className="text-xs text-slate-500">Changing the start moves the end to keep a 4-hour window.</p>
            {job.arrivalDeadline && !job.isBackToBack && (
              <p className="flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
                <Timer aria-hidden className="h-4 w-4 shrink-0" />
                Guest arrival: {formatOptionalDateTime(job.arrivalDeadline)}
              </p>
            )}
          </div>
        );
      case "crew":
        return (
          <div className="space-y-3">
            <label className="block text-sm font-semibold text-slate-700">
              Lead (primary assignee)
              <select
                className="input mt-1 w-full min-w-0 max-w-full truncate"
                disabled={controlsLocked}
                value={assigneeId}
                onChange={(event) => {
                  const nextPrimary = event.target.value as Id<"users"> | "";
                  setAssigneeId(nextPrimary);
                  setAdditionalAssigneeIds((current) =>
                    nextPrimary ? current.filter((assignedId) => assignedId !== nextPrimary) : []
                  );
                }}
              >
                <option value="">Unassigned</option>
                {eligibleAssignees.map((user) => (
                  <option key={user._id} value={user._id}>
                    {user.name} ({formatRole(user.role)})
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="min-w-0 space-y-2" disabled={controlsLocked || !assigneeId}>
              <legend className="mb-1 text-sm font-semibold text-slate-700">Additional crew</legend>
              <p className="text-xs text-slate-500">
                Teammates join the job; the lead stays in charge of the checklist.
              </p>
              <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                {eligibleAssignees
                  .filter((user) => user._id !== assigneeId)
                  .map((user) => {
                    const checked = additionalAssigneeIds.includes(user._id);
                    return (
                      <CrewPill
                        key={user._id}
                        checked={checked}
                        disabled={!checked && additionalAssigneeIds.length >= 7}
                        name={user.name}
                        onChange={(nextChecked) =>
                          setAdditionalAssigneeIds((current) =>
                            nextChecked
                              ? [...current, user._id]
                              : current.filter((assignedId) => assignedId !== user._id)
                          )
                        }
                      />
                    );
                  })}
              </div>
              {!assigneeId ? (
                <p className="text-xs font-medium text-amber-700">
                  Choose a lead before adding teammates.
                </p>
              ) : null}
            </fieldset>
          </div>
        );
      case "b2b": {
        const intakeSummary = summarizeTurnoverIntake(job);
        return (
          <div className="space-y-3">
            <B2BToggle
              checked={isBackToBackInput}
              description={
                canEditBackToBack
                  ? isBackToBackInput
                    ? "Guest arrival stays locked to 4:00 PM on the scheduled day."
                    : "Turn on when a same-day guest arrival makes this a B2B turnover."
                  : "Only cleaning jobs can be marked as or removed from B2B."
              }
              disabled={controlsLocked || !canEditBackToBack}
              onChange={setIsBackToBackInput}
            />
            {job.isBackToBack && (
              <p className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-900">
                <Flame aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>
                  <span className="font-bold">Guest arrives {formatArrivalTime(job.arrivalDeadline)}</span>
                  {job.arrivalDeadline
                    ? ` on ${new Date(job.arrivalDeadline).toLocaleDateString([], {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                      })}`
                    : ""}
                  . The turnover must be finished before then.
                </span>
              </p>
            )}
            <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
              <InfoTile label="Priority" value={<PriorityPill priority={job.priority ?? "MEDIUM"} />} />
              <InfoTile
                label="Intake"
                value={
                  <span className="text-sm font-semibold text-slate-800">
                    {intakeSummary ?? "Manual dispatch"}
                  </span>
                }
              />
            </div>
          </div>
        );
      }
      case "status": {
        const hasChecklistAssignee =
          (job.assigneeIds ?? (job.assigneeId ? [job.assigneeId] : [])).length > 0;
        const checklistBusy = savingAction === "checklist" || savingAction === "checklistSelf";
        const canLaunchChecklist =
          !!job.linkedInspectionId ||
          (job.checklistType !== null &&
            job.status !== "COMPLETED" &&
            job.status !== "CANCELLED" &&
            job.canStartChecklist);
        const assigneeCanStart = job.canStartChecklistForAssignee !== false;
        const assignedToMe = !!currentUser?._id && job.assigneeId === currentUser._id;
        // Primary action runs as the admin when the job is unassigned or the
        // assigned worker can't take it (at their limit / unavailable).
        const primaryRunsAsSelf =
          !job.linkedInspectionId && (!hasChecklistAssignee || !assigneeCanStart);
        const showStartAsSelf =
          !job.linkedInspectionId && canLaunchChecklist && !primaryRunsAsSelf && !assignedToMe;
        return (
          <div className="space-y-3">
            <button
              className="field-button primary inline-flex min-h-[48px] w-full items-center justify-center gap-2 px-4"
              disabled={checklistBusy || !canLaunchChecklist}
              onClick={() => void handleChecklist({ asSelf: primaryRunsAsSelf })}
              type="button"
            >
              {job.linkedInspectionId ? (
                <ExternalLink aria-hidden className="h-4 w-4" />
              ) : (
                <Play aria-hidden className="h-4 w-4" />
              )}
              {savingAction === "checklist" || (primaryRunsAsSelf && savingAction === "checklistSelf")
                ? "Opening..."
                : job.linkedInspectionId
                  ? "Open Linked Checklist"
                  : primaryRunsAsSelf
                    ? "Start Checklist as Myself"
                    : "Start Checklist"}
            </button>
            {showStartAsSelf ? (
              <button
                className="field-button secondary inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4"
                disabled={checklistBusy}
                onClick={() => void handleChecklist({ asSelf: true })}
                type="button"
              >
                <UserCheck aria-hidden className="h-4 w-4" />
                {savingAction === "checklistSelf" ? "Opening..." : "Start as Myself (Admin)"}
              </button>
            ) : null}
            {!job.linkedInspectionId && job.checklistStartBlockReason ? (
              <p className="flex items-start gap-2 text-sm text-amber-800">
                <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 break-words">{job.checklistStartBlockReason}</span>
              </p>
            ) : null}
            {!job.linkedInspectionId && canLaunchChecklist && job.checklistStartNote ? (
              <p className="flex items-start gap-2 text-sm text-slate-600" role="note">
                <Clock3 aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <span className="min-w-0 break-words">{job.checklistStartNote}</span>
              </p>
            ) : null}

            <label className="block text-sm font-semibold text-slate-700">
              Status
              <select
                className="input mt-1 w-full min-w-0 max-w-full truncate"
                disabled={controlsLocked || job.status === "COMPLETED"}
                value={statusInput}
                onChange={(event) => {
                  setStatusInput(event.target.value as JobStatus);
                  setConfirmAction(null);
                }}
              >
                {job.status === "COMPLETED" && <option value="COMPLETED">Completed</option>}
                {dispatchStatuses.map((status) => (
                  <option key={status} value={status}>
                    {formatStatusWord(status)}
                  </option>
                ))}
              </select>
            </label>

            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3">
              <p className="flex items-center gap-1.5 text-sm font-bold text-emerald-900">
                <CircleCheck aria-hidden className="h-4 w-4" />
                Auto-complete
              </p>
              <p className="mt-0.5 text-xs text-emerald-800">
                {autoCompleteBlockReason ??
                  "For owner-completed work that should leave dispatch without a checklist or photo review."}
              </p>
              {confirmAction === "completeJob" ? (
                <div className="animate-slide-up mt-2.5 flex gap-2">
                  <button
                    className="field-button ghost min-h-[48px] flex-1 px-4"
                    onClick={() => setConfirmAction(null)}
                    type="button"
                  >
                    Keep Open
                  </button>
                  <button
                    className="field-button go min-h-[48px] flex-1 px-4"
                    disabled={!canAutoCompleteSelectedJob || savingAction === "complete"}
                    onClick={() => {
                      setConfirmAction(null);
                      void handleCompleteJob();
                    }}
                    type="button"
                  >
                    {savingAction === "complete" ? "Completing..." : "Confirm Complete"}
                  </button>
                </div>
              ) : (
                <button
                  className="field-button secondary mt-2.5 min-h-[48px] w-full px-4"
                  disabled={!canAutoCompleteSelectedJob || savingAction === "complete"}
                  onClick={() => setConfirmAction("completeJob")}
                  type="button"
                >
                  Auto-Complete Job
                </button>
              )}
            </div>

            <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3">
              <p className="flex items-center gap-1.5 text-sm font-bold text-rose-900">
                <Trash2 aria-hidden className="h-4 w-4" />
                Delete
              </p>
              <p className="mt-0.5 text-xs text-rose-800">
                {deleteBlockReason ??
                  "Removes this dispatch entry. Linked, in-progress, and completed jobs stay protected."}
              </p>
              {confirmAction === "deleteJob" ? (
                <div className="animate-slide-up mt-2.5 flex gap-2">
                  <button
                    className="field-button ghost min-h-[48px] flex-1 px-4"
                    onClick={() => setConfirmAction(null)}
                    type="button"
                  >
                    Keep Job
                  </button>
                  <button
                    className="field-button danger min-h-[48px] flex-1 px-4"
                    disabled={!canDeleteSelectedJob || savingAction === "delete"}
                    onClick={() => {
                      setConfirmAction(null);
                      void handleDeleteJob();
                    }}
                    type="button"
                  >
                    {savingAction === "delete" ? "Deleting..." : "Confirm Delete"}
                  </button>
                </div>
              ) : (
                <button
                  className="field-button ghost mt-2.5 min-h-[48px] w-full border-rose-200 px-4 text-rose-700"
                  disabled={!canDeleteSelectedJob || savingAction === "delete"}
                  onClick={() => setConfirmAction("deleteJob")}
                  type="button"
                >
                  {savingAction === "delete" ? "Deleting..." : "Delete Job"}
                </button>
              )}
            </div>
          </div>
        );
      }
      case "notes": {
        const hasJobNotes = Boolean(job.notes || job.clientLabel);
        const hasPropertyNotes = Boolean(
          job.property?.accessInstructions || job.property?.entryMethod || job.property?.serviceNotes
        );
        return (
          <div className="space-y-3">
            {hasJobNotes || hasPropertyNotes ? (
              <dl className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 text-sm">
                {job.notes && <NoteRow icon={StickyNote} label="Job notes" value={job.notes} />}
                {job.clientLabel && (
                  <NoteRow
                    icon={UserRound}
                    label="Client"
                    value={`${job.clientLabel}${job.intakeSource ? ` (${formatStatusWord(job.intakeSource)})` : ""}`}
                  />
                )}
                {job.property?.accessInstructions && (
                  <NoteRow icon={KeyRound} label="Access" value={job.property.accessInstructions} />
                )}
                {job.property?.entryMethod && (
                  <NoteRow icon={KeyRound} label="Entry" value={job.property.entryMethod} />
                )}
                {job.property?.serviceNotes && (
                  <NoteRow icon={ClipboardList} label="Service notes" value={job.property.serviceNotes} />
                )}
              </dl>
            ) : (
              <p className="rounded-2xl border border-dashed border-slate-200 px-3 py-3 text-sm text-slate-500">
                No notes or access details on file.
              </p>
            )}
            <Link
              className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-brand-700 hover:underline"
              to={`/admin/inbox?job=${job._id}`}
            >
              <Inbox aria-hidden className="h-4 w-4" />
              View incoming requests for this job
              <ArrowRight aria-hidden className="h-4 w-4" />
            </Link>
            <div>
              <p className="mb-2 text-xs font-extrabold uppercase tracking-[0.16em] text-slate-500">
                Recent events
              </p>
              {job.events.length === 0 ? (
                <p className="text-xs text-slate-400">No events recorded yet.</p>
              ) : (
                <ol className="relative space-y-2 border-l-2 border-slate-100 pl-4">
                  {job.events.slice(0, 8).map((event) => {
                    const summaryText = summarizeMetadata(event.metadata);
                    return (
                      <li key={event._id} className="relative">
                        <span
                          aria-hidden
                          className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-brand-400"
                        />
                        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                          <p className="text-sm font-semibold text-slate-800">
                            {formatJobEventType(event.eventType)}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {new Date(event.createdAt).toLocaleString()}
                          </p>
                        </div>
                        {summaryText && <p className="mt-0.5 text-xs text-slate-500">{summaryText}</p>}
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </div>
        );
      }
    }
  }

  function renderInspectorFooter(job: DispatchDetail) {
    return (
      <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] z-30 -mx-4 min-w-0 space-y-2 rounded-b-3xl border-t border-slate-100 bg-white/95 px-4 pt-3 pb-3 shadow-[0_-12px_24px_-22px_rgba(15,23,42,0.55)] backdrop-blur md:bottom-3 xl:bottom-0 xl:-mb-4 xl:pb-4">
        {confirmAction === "cancelStatus" ? (
          <div className="animate-slide-up space-y-2">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-rose-800">
              <AlertTriangle aria-hidden className="h-4 w-4" />
              Cancel this job and remove it from the schedule?
            </p>
            <div className="flex gap-2">
              <button
                className="field-button ghost min-h-[48px] flex-1 px-4"
                onClick={() => {
                  setConfirmAction(null);
                  setStatusInput(job.status);
                }}
                type="button"
              >
                Nevermind
              </button>
              <button
                className="field-button danger min-h-[48px] flex-1 px-4"
                disabled={savingAction === "status"}
                onClick={() => {
                  setConfirmAction(null);
                  void handleStatusSave("CANCELLED");
                }}
                type="button"
              >
                {savingAction === "status" ? "Cancelling..." : "Confirm Cancel"}
              </button>
            </div>
          </div>
        ) : (
          <>
            {hasDispatchChanges && (
              <p className="flex items-center gap-1.5 text-xs font-semibold text-brand-700">
                <PenLine aria-hidden className="h-3.5 w-3.5" />
                Unsaved dispatch changes
              </p>
            )}
            <div className="flex min-w-0 gap-2">
              {job.status !== "CANCELLED" && job.status !== "COMPLETED" && !controlsLocked && (
                <button
                  className="field-button ghost inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1.5 px-3 text-rose-700 sm:px-4"
                  disabled={savingAction === "status"}
                  onClick={() => {
                    setStatusInput("CANCELLED");
                    setConfirmAction("cancelStatus");
                  }}
                  type="button"
                >
                  <XCircle aria-hidden className="h-4 w-4" />
                  Cancel Job
                </button>
              )}
              <button
                className="field-button primary inline-flex min-h-[48px] min-w-0 flex-1 items-center justify-center gap-2 px-4"
                disabled={controlsLocked || savingAction === "saveAll" || !hasDispatchChanges}
                onClick={() => {
                  if (statusInput === "CANCELLED" && statusInput !== job.status) {
                    setConfirmAction("cancelStatus");
                    return;
                  }
                  void handleSaveAllDispatchChanges();
                }}
                type="button"
              >
                <Check aria-hidden className="h-4 w-4" />
                {savingAction === "saveAll" ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  function renderInspectorBody(job: DispatchDetail) {
    const victoriaHeld = isVictoriaHeldJob(job);
    const stepIndex = Math.min(inspectorStep, INSPECTOR_STEPS.length - 1);
    const activeStep = INSPECTOR_STEPS[stepIndex]!;

    return (
      <div className="min-w-0 space-y-3">
        {job.status === "CANCELLED" && (
          <div className="rounded-2xl border border-rose-300 bg-rose-50 p-3 text-rose-900">
            <div className="flex items-start gap-2">
              <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div>
                <p className="text-sm font-bold">Removed from active schedule (cancelled)</p>
                <p className="mt-0.5 text-xs text-rose-800">
                  Cancelled jobs are hidden from the board, queue, and stats. Audit history stays below.
                </p>
              </div>
            </div>
            <button
              className="mt-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 text-xs font-bold text-rose-800 hover:bg-rose-100"
              onClick={() => setSelectedJobId(null)}
              type="button"
            >
              <RotateCcw aria-hidden className="h-3.5 w-3.5" />
              Back to active schedule
            </button>
          </div>
        )}

        {victoriaHeld && (
          <div className="rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 to-brand-50 px-3 py-2.5 text-amber-950">
            <p className="flex items-center gap-2 text-xs font-bold">
              <Sparkles aria-hidden className="h-3.5 w-3.5 text-amber-600" />
              Held by Victoria, ready to assign
            </p>
            <p className="mt-0.5 text-xs text-amber-900/90">
              Auto-scheduled to Victoria from intake. Reassign under Crew Assignment once a cleaner confirms.
            </p>
          </div>
        )}

        {/* Job identity card */}
        <div className="min-w-0 rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white p-3 sm:p-3.5">
          <div className="flex min-w-0 items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="flex min-w-0 flex-wrap items-center gap-1.5 break-words font-display text-base font-bold text-slate-900">
                {job.property?.name ?? "Unknown property"}
                {job.isBackToBack && <B2BBadge />}
                {victoriaHeld && <VictoriaBadge label="Held by Victoria" />}
              </p>
              <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-600">
                <MapPin aria-hidden className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="truncate">{job.property?.address ?? "No address on file"}</span>
              </p>
            </div>
            <StatusPill status={job.status} />
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">
              {formatJobTypeLabel(job.jobType, job.isBackToBack)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock3 aria-hidden className="h-3.5 w-3.5 text-slate-400" />
              {formatTimeRange(job)}
            </span>
            <CrewAvatars max={4} names={getJobAssigneeNames({ assigneeNames: job.assigneeNames ?? job.assignees?.map((user) => user.name) })} showNames />
          </div>
        </div>

        {(job.property?.isArchived || job.property?.isActive === false) && (
          <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
            Dispatch edits are blocked because this property is archived or inactive.
          </p>
        )}

        {isFocusDeck ? (
          <div className="space-y-3">
            <div
              aria-label="Job inspector steps"
              className="grid min-w-0 grid-cols-5 gap-1 sm:-mx-1 sm:flex sm:snap-x sm:gap-1.5 sm:overflow-x-auto sm:px-1 sm:pb-1 scrollbar-none"
              role="tablist"
            >
              {INSPECTOR_STEPS.map((step, index) => {
                const Icon = step.icon;
                const active = index === stepIndex;
                return (
                  <button
                    key={step.key}
                    aria-controls={`inspector-panel-${step.key}`}
                    aria-label={`Step ${index + 1}: ${step.title}`}
                    aria-selected={active}
                    className={`inline-flex min-h-[48px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-bold transition sm:min-h-[44px] sm:shrink-0 sm:snap-start sm:flex-row sm:gap-1.5 sm:px-3 sm:text-xs ${
                      active
                        ? "bg-brand-700 text-white shadow-sm"
                        : "border border-slate-200 bg-white text-slate-600 hover:border-brand-300 hover:text-brand-800"
                    }`}
                    id={`inspector-tab-${step.key}`}
                    onClick={() => setInspectorStep(index)}
                    role="tab"
                    type="button"
                  >
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-black ${
                        active ? "bg-white/20" : "bg-slate-100"
                      }`}
                    >
                      {index + 1}
                    </span>
                    <Icon aria-hidden className="hidden h-3.5 w-3.5 sm:inline" />
                    <span className="max-w-full truncate sm:hidden">{step.title.split(" ")[0]}</span>
                    <span className="hidden sm:inline">{step.title}</span>
                  </button>
                );
              })}
            </div>
            <section
              aria-labelledby={`inspector-tab-${activeStep.key}`}
              className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 sm:p-3.5"
              id={`inspector-panel-${activeStep.key}`}
              role="tabpanel"
            >
              <InspectorHeading icon={activeStep.icon} title={activeStep.title} />
              {renderInspectorSection(activeStep.key, job)}
            </section>
            <div className="flex gap-2">
              <button
                className="field-button ghost inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 px-3"
                disabled={stepIndex === 0}
                onClick={() => setInspectorStep(Math.max(0, stepIndex - 1))}
                type="button"
              >
                <ChevronLeft aria-hidden className="h-4 w-4" />
                Back
              </button>
              <button
                className="field-button secondary inline-flex min-h-[48px] min-w-0 flex-1 items-center justify-center gap-1.5 px-3"
                disabled={stepIndex === INSPECTOR_STEPS.length - 1}
                onClick={() => setInspectorStep(Math.min(INSPECTOR_STEPS.length - 1, stepIndex + 1))}
                type="button"
              >
                <span className="truncate">{INSPECTOR_STEPS[stepIndex + 1]?.title ?? "Done"}</span>
                <ChevronRight aria-hidden className="h-4 w-4 shrink-0" />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {INSPECTOR_STEPS.map((step) => (
              <section
                key={step.key}
                aria-label={step.title}
                className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 sm:p-3.5"
              >
                <InspectorHeading icon={step.icon} title={step.title} />
                {renderInspectorSection(step.key, job)}
              </section>
            ))}
          </div>
        )}

        {renderInspectorFooter(job)}
      </div>
    );
  }

  const kpis: Array<{
    key: string;
    label: string;
    value: number;
    icon: LucideIcon;
    tone: KpiTone;
    active: boolean;
    onClick: () => void;
  }> = [
    {
      key: "total",
      label: "Total Scheduled",
      value: windowKpis.total,
      icon: CalendarDays,
      tone: "brand",
      active: activeFilterCount === 0,
      onClick: resetFilters,
    },
    {
      key: "unassigned",
      label: "Unassigned",
      value: windowKpis.unassigned,
      icon: UserRound,
      tone: "amber",
      active: assigneeFilter === "UNASSIGNED",
      onClick: () => {
        const next = assigneeFilter === "UNASSIGNED" ? "ALL" : "UNASSIGNED";
        setAssigneeFilter(next);
        if (next !== "ALL") {
          setVictoriaQueueOnly(false);
        }
      },
    },
    {
      key: "b2b",
      label: "B2B Turnovers",
      value: windowKpis.b2b,
      icon: Flame,
      tone: "rose",
      active: b2bOnly,
      onClick: () => setB2bOnly((current) => !current),
    },
    {
      key: "inProgress",
      label: "In Progress",
      value: windowKpis.inProgress,
      icon: Play,
      tone: "emerald",
      active: statusFilter === "IN_PROGRESS",
      onClick: () => toggleStatusKpi("IN_PROGRESS"),
    },
    {
      key: "completed",
      label: "Completed",
      value: windowKpis.completed,
      icon: CircleCheck,
      tone: "slate",
      active: statusFilter === "COMPLETED",
      onClick: () => toggleStatusKpi("COMPLETED"),
    },
  ];

  const commandHeader = (
    <section className="relative min-w-0 overflow-hidden rounded-3xl border border-brand-200/70 bg-[linear-gradient(135deg,rgba(253,242,248,0.95)_0%,rgba(255,255,255,0.98)_48%,rgba(236,254,255,0.9)_100%)] p-3.5 shadow-[0_18px_44px_-30px_rgba(190,24,93,0.55)] sm:p-5">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3 sm:gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <DazzleButterfly
            celebrateKey={summary.total}
            interactive
            label="Dazzle Butterfly"
            mood={windowKpis.unassigned > 0 ? "guiding" : "idle"}
            size="md"
          />
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-brand-700">
              Dispatch · {isFocusDeck ? "Guided List" : "Dispatch Cockpit"}
            </p>
            <h1 className="font-display text-xl font-extrabold tracking-tight text-slate-900 sm:text-[1.7rem]">
              {windowLabel}
            </h1>
            <p className="mt-0.5 text-sm font-medium text-slate-600">
              {jobsLoading
                ? "Loading the schedule..."
                : windowKpis.unassigned > 0
                  ? `${windowKpis.unassigned} job${windowKpis.unassigned === 1 ? "" : "s"} still need a crew.`
                  : "Every job in this window has a crew."}
            </p>
          </div>
        </div>
        <div className="grid w-full min-w-0 grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
          <Link
            className="field-button secondary inline-flex min-h-[44px] min-w-0 items-center justify-center gap-2 px-3 sm:flex-none sm:px-4"
            to="/admin/inbox"
          >
            <Inbox aria-hidden className="h-4 w-4 shrink-0" />
            <span className="truncate">
              <span className="sm:hidden">Inbox</span>
              <span className="hidden sm:inline">Work Order Inbox</span>
            </span>
          </Link>
          <button
            aria-controls="schedule-job-panel"
            aria-expanded={showCreateForm}
            className="field-button primary inline-flex min-h-[44px] min-w-0 items-center justify-center gap-2 px-3 sm:flex-none sm:px-4"
            onClick={openCreatePanel}
            type="button"
          >
            <Plus aria-hidden className="h-4 w-4" />
            Schedule Job
          </button>
        </div>
      </div>

      {/* KPI chips */}
      <div className="-mx-1 mt-3 flex min-w-0 snap-x gap-2 overflow-x-auto px-1 pb-1 scrollbar-none sm:mx-0 sm:mt-4 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-5">
        {kpis.map((kpi) => (
          <KpiChip
            key={kpi.key}
            active={kpi.active}
            icon={kpi.icon}
            label={kpi.label}
            loading={jobsLoading}
            onClick={kpi.onClick}
            tone={kpi.tone}
            value={kpi.value}
          />
        ))}
      </div>

      {/* Window nav + view mode */}
      <div className="mt-3 flex min-w-0 flex-col gap-2 border-t border-brand-100/80 pt-3 sm:mt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center rounded-2xl border border-slate-200 bg-white p-1 shadow-2xs sm:inline-flex sm:w-auto">
          <button
            aria-label="Previous window"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 transition hover:bg-brand-50 hover:text-brand-700"
            onClick={() => shiftWindow(-1)}
            type="button"
          >
            <ChevronLeft aria-hidden className="h-5 w-5" />
          </button>
          <button
            className="min-h-[44px] rounded-xl px-4 text-sm font-bold text-slate-700 transition hover:bg-brand-50 hover:text-brand-700"
            onClick={() => setAnchorDate(startOfDayLocal(new Date()))}
            type="button"
          >
            Today
          </button>
          <button
            aria-label="Next window"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 transition hover:bg-brand-50 hover:text-brand-700"
            onClick={() => shiftWindow(1)}
            type="button"
          >
            <ChevronRight aria-hidden className="h-5 w-5" />
          </button>
        </div>
        <div
          aria-label="Calendar view"
          className="grid w-full min-w-0 grid-cols-4 gap-0.5 rounded-2xl border border-slate-200 bg-slate-100/80 p-1 sm:inline-flex sm:w-auto sm:gap-0"
          role="radiogroup"
        >
          {VIEW_MODES.map((mode) => {
            const Icon = mode.icon;
            const active = viewMode === mode.id;
            return (
              <button
                key={mode.id}
                aria-checked={active}
                className={`inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1 rounded-xl px-2 text-xs font-bold whitespace-nowrap transition sm:gap-1.5 sm:px-4 sm:text-sm ${
                  active
                    ? "bg-white text-brand-800 shadow-sm ring-1 ring-brand-200"
                    : "text-slate-600 hover:text-brand-700"
                }`}
                onClick={() => setViewMode(mode.id)}
                role="radio"
                type="button"
              >
                <Icon aria-hidden className="hidden h-4 w-4 shrink-0 min-[380px]:inline" />
                {mode.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Filters: collapsible drawer on phones, always inline from md up */}
      <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2 md:hidden">
        <button
          aria-controls="dispatch-filter-drawer"
          aria-expanded={showMobileFilters}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition ${
            showMobileFilters || drawerFilterCount > 0
              ? "border-brand-300 bg-brand-50 text-brand-800"
              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          }`}
          onClick={() => setShowMobileFilters((current) => !current)}
          type="button"
        >
          <SlidersHorizontal aria-hidden className="h-3.5 w-3.5" />
          Filters
          {drawerFilterCount > 0 && (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-600 px-1.5 text-[10px] font-extrabold tabular-nums text-white">
              {drawerFilterCount}
            </span>
          )}
          {showMobileFilters ? (
            <ChevronUp aria-hidden className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown aria-hidden className="h-3.5 w-3.5" />
          )}
        </button>
        <button
          aria-pressed={victoriaQueueOnly}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition ${
            victoriaQueueOnly
              ? "border-amber-400 bg-gradient-to-r from-amber-100 to-brand-100 text-amber-950 ring-2 ring-amber-300/60"
              : "border-amber-200 bg-amber-50/80 text-amber-900 hover:bg-amber-100"
          }`}
          onClick={toggleVictoriaQueue}
          type="button"
        >
          <Sparkles aria-hidden className="h-3.5 w-3.5 text-amber-600" />
          Victoria ({victoriaQueueCount})
        </button>
        <button
          aria-pressed={b2bOnly}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition ${
            b2bOnly
              ? "border-rose-400 bg-rose-50 text-rose-800 ring-2 ring-rose-200"
              : "border-rose-200 bg-white text-rose-700 hover:bg-rose-50"
          }`}
          onClick={() => setB2bOnly((current) => !current)}
          type="button"
        >
          <Flame aria-hidden className="h-3.5 w-3.5" />
          B2B
        </button>
      </div>
      <div
        className={`mt-3 min-w-0 rounded-2xl border border-slate-200 bg-white/80 p-2.5 md:block md:rounded-none md:border-0 md:bg-transparent md:p-0 ${
          showMobileFilters ? "block" : "hidden"
        }`}
        id="dispatch-filter-drawer"
      >
      <div className="grid min-w-0 grid-cols-1 gap-2 min-[400px]:grid-cols-2 xl:grid-cols-4">
        <label className="min-w-0 text-xs font-bold uppercase tracking-wide text-slate-500">
          <span className="sr-only sm:not-sr-only">Staff</span>
          <select
            aria-label="Filter by staff"
            className="input mt-1 w-full min-w-0 max-w-full truncate text-sm normal-case tracking-normal text-slate-800"
            value={assigneeFilter}
            onChange={(event) => {
              const next = event.target.value as "ALL" | "UNASSIGNED" | Id<"users">;
              setAssigneeFilter(next);
              if (next !== "ALL") {
                setVictoriaQueueOnly(false);
              }
            }}
          >
            <option value="ALL">All staff</option>
            <option value="UNASSIGNED">Unassigned only</option>
            {assigneeUsers.map((user) => (
              <option key={user._id} value={user._id}>
                {user.name}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 text-xs font-bold uppercase tracking-wide text-slate-500">
          <span className="sr-only sm:not-sr-only">Property</span>
          <select
            aria-label="Filter by property"
            className="input mt-1 w-full min-w-0 max-w-full truncate text-sm normal-case tracking-normal text-slate-800"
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
        <label className="min-w-0 text-xs font-bold uppercase tracking-wide text-slate-500">
          <span className="sr-only sm:not-sr-only">Status</span>
          <select
            aria-label="Filter by status"
            className="input mt-1 w-full min-w-0 max-w-full truncate text-sm normal-case tracking-normal text-slate-800"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as "ALL" | JobStatus)}
          >
            {(showCancelled ? [...allStatuses, "CANCELLED" as const] : allStatuses).map((status) => (
              <option key={status} value={status}>
                {status === "ALL" ? "All statuses" : formatStatusWord(status)}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 text-xs font-bold uppercase tracking-wide text-slate-500">
          <span className="sr-only sm:not-sr-only">Job type</span>
          <select
            aria-label="Filter by job type"
            className="input mt-1 w-full min-w-0 max-w-full truncate text-sm normal-case tracking-normal text-slate-800"
            value={jobTypeFilter}
            onChange={(event) => setJobTypeFilter(event.target.value as JobType | "ALL")}
          >
            {jobTypes.map((type) => (
              <option key={type} value={type}>
                {type === "ALL" ? "All job types" : formatJobTypeLabel(type)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button
        aria-pressed={showCancelled}
        className={`mt-2 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition md:hidden ${
          showCancelled
            ? "border-rose-300 bg-rose-50 text-rose-800"
            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
        }`}
        onClick={toggleShowCancelled}
        type="button"
      >
        <Archive aria-hidden className="h-3.5 w-3.5" />
        Show cancelled archive
      </button>
      </div>
      <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-2">
        <button
          aria-pressed={victoriaQueueOnly}
          className={`hidden min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition md:inline-flex ${
            victoriaQueueOnly
              ? "border-amber-400 bg-gradient-to-r from-amber-100 to-brand-100 text-amber-950 ring-2 ring-amber-300/60"
              : "border-amber-200 bg-amber-50/80 text-amber-900 hover:bg-amber-100"
          }`}
          onClick={toggleVictoriaQueue}
          type="button"
        >
          <Sparkles aria-hidden className="h-3.5 w-3.5 text-amber-600" />
          Victoria Queue ({victoriaQueueCount})
        </button>
        <button
          aria-pressed={showCancelled}
          className={`hidden min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition md:inline-flex ${
            showCancelled
              ? "border-rose-300 bg-rose-50 text-rose-800"
              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          }`}
          onClick={toggleShowCancelled}
          type="button"
        >
          <Archive aria-hidden className="h-3.5 w-3.5" />
          Show cancelled archive
        </button>
        {summary.blocked > 0 && (
          <button
            aria-pressed={statusFilter === "BLOCKED"}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition ${
              statusFilter === "BLOCKED"
                ? "border-amber-400 bg-amber-100 text-amber-950 ring-2 ring-amber-300/60"
                : "border-amber-200 bg-white text-amber-800 hover:bg-amber-50"
            }`}
            onClick={() => toggleStatusKpi("BLOCKED")}
            type="button"
          >
            <AlertTriangle aria-hidden className="h-3.5 w-3.5" />
            {summary.blocked} blocked
          </button>
        )}
        {activeFilterCount > 0 && (
          <button
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-xs font-bold text-brand-700 hover:bg-brand-50"
            onClick={resetFilters}
            type="button"
          >
            <RotateCcw aria-hidden className="h-3.5 w-3.5" />
            Reset {activeFilterCount} filter{activeFilterCount === 1 ? "" : "s"}
          </button>
        )}
      </div>
    </section>
  );

  const unassignedSection = (
    <section
      aria-labelledby="needs-crew-heading"
      className="min-w-0 rounded-3xl border border-amber-200/80 bg-gradient-to-br from-amber-50/60 via-white to-white p-3.5 sm:p-4"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <UserRound aria-hidden className="h-4 w-4" />
          </span>
          <div>
            <h2 id="needs-crew-heading" className="font-display text-base font-bold text-slate-900">
              Needs Crew
            </h2>
            <p className="text-xs text-slate-600">Unassigned jobs in this window, soonest first.</p>
          </div>
        </div>
        <span className="pill-badge warn">{unassignedJobs.length} open</span>
      </div>
      {renderUnassignedQueue()}
    </section>
  );

  const boardSection = (
    <section className="min-w-0 rounded-3xl border border-slate-200 bg-white p-3 shadow-2xs sm:p-4">
      <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold text-slate-900">{boardTitle}</h2>
          <p className="hidden text-sm text-slate-600 sm:block">
            {showCancelled
              ? "Showing the cancelled archive alongside active jobs."
              : "Manual and recurring plan jobs appear together here."}
          </p>
        </div>
        <span className="pill-badge">{filteredJobs.length} visible</span>
      </div>
      {renderBoard()}
    </section>
  );

  const inspector = (
    <aside
      aria-labelledby="dispatch-drawer-heading"
      className={`min-w-0 scroll-mt-4 rounded-3xl border border-brand-200/70 bg-white p-4 shadow-[0_18px_44px_-30px_rgba(15,23,42,0.45)] xl:sticky xl:top-4 xl:self-start ${
        isFocusDeck ? "" : "xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto"
      }`}
      id="dispatch-drawer"
    >
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <h2
          className="flex items-center gap-2 font-display text-lg font-bold text-slate-900 outline-none"
          id="dispatch-drawer-heading"
          tabIndex={-1}
        >
          <PanelRight aria-hidden className="h-5 w-5 text-brand-600" />
          Job Inspector
        </h2>
        {selectedJob ? (
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-slate-600">
            #{selectedJob._id.slice(-5)}
          </span>
        ) : null}
      </div>
      {!selectedJobId ? (
        <EmptyState
          icon={<CalendarDays className="h-8 w-8" />}
          heading="Select a job"
          description="Tap any job on the board to manage its timing, crew, and checklist."
        />
      ) : selectedJob === undefined ? (
        <div className="space-y-3" role="status">
          <div className="skeleton h-24 rounded-2xl" />
          <div className="skeleton h-6 w-2/3 rounded" />
          <div className="skeleton h-12 rounded-2xl" />
          <div className="skeleton h-12 rounded-2xl" />
        </div>
      ) : !selectedJob ? (
        <EmptyState
          icon={<CalendarDays className="h-8 w-8" />}
          heading="Job not found"
          description="This job may have been deleted. Pick another job from the board."
        />
      ) : (
        renderInspectorBody(selectedJob)
      )}
    </aside>
  );

  return (
    <div className="animate-fade-in space-y-4">
      {commandHeader}
      {renderCreatePanel()}
      {isFocusDeck ? (
        <section className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,27.5rem)]">
          <div className="min-w-0 space-y-4">
            {unassignedSection}
            {boardSection}
          </div>
          {inspector}
        </section>
      ) : (
        <section className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-4">
            {unassignedSection}
            {boardSection}
          </div>
          {inspector}
        </section>
      )}
    </div>
  );
}

// ── Presentational building blocks ──

type InspectorStepKey = "timing" | "crew" | "b2b" | "status" | "notes";

const INSPECTOR_STEPS: ReadonlyArray<{ key: InspectorStepKey; title: string; icon: LucideIcon }> = [
  { key: "timing", title: "Schedule & Timing", icon: CalendarClock },
  { key: "crew", title: "Crew Assignment", icon: Users },
  { key: "b2b", title: "B2B & Priority", icon: Flame },
  { key: "status", title: "Checklist & Status", icon: ClipboardCheck },
  { key: "notes", title: "Notes & History", icon: History },
];

const VIEW_MODES: ReadonlyArray<{ id: ViewMode; label: string; icon: LucideIcon }> = [
  { id: "day", label: "Day", icon: CalendarClock },
  { id: "week", label: "Week", icon: CalendarRange },
  { id: "month", label: "Month", icon: CalendarDays },
  { id: "list", label: "List", icon: List },
];

type KpiTone = "brand" | "amber" | "rose" | "emerald" | "slate";

const KPI_TONES: Record<KpiTone, { idle: string; active: string; icon: string }> = {
  brand: {
    idle: "border-brand-200 bg-white/90",
    active: "border-brand-400 bg-brand-50 ring-2 ring-brand-200",
    icon: "bg-brand-100 text-brand-700",
  },
  amber: {
    idle: "border-amber-200 bg-white/90",
    active: "border-amber-400 bg-amber-50 ring-2 ring-amber-200",
    icon: "bg-amber-100 text-amber-700",
  },
  rose: {
    idle: "border-rose-200 bg-white/90",
    active: "border-rose-400 bg-rose-50 ring-2 ring-rose-200",
    icon: "bg-gradient-to-br from-rose-500 to-orange-400 text-white",
  },
  emerald: {
    idle: "border-emerald-200 bg-white/90",
    active: "border-emerald-400 bg-emerald-50 ring-2 ring-emerald-200",
    icon: "bg-emerald-100 text-emerald-700",
  },
  slate: {
    idle: "border-slate-200 bg-white/90",
    active: "border-slate-400 bg-slate-50 ring-2 ring-slate-200",
    icon: "bg-slate-100 text-slate-600",
  },
};

function KpiChip({
  label,
  value,
  icon: Icon,
  tone,
  active,
  loading,
  onClick,
}: {
  label: string;
  value: number;
  icon: LucideIcon;
  tone: KpiTone;
  active: boolean;
  loading: boolean;
  onClick: () => void;
}) {
  const palette = KPI_TONES[tone];
  return (
    <button
      aria-pressed={active}
      className={`press-tactile flex min-h-[52px] w-[8.75rem] min-w-0 shrink-0 snap-start items-center gap-2 rounded-2xl border px-2.5 py-1.5 text-left shadow-2xs transition hover:shadow-sm sm:min-h-[56px] sm:w-auto sm:gap-2.5 sm:px-3 sm:py-2 ${
        active ? palette.active : palette.idle
      }`}
      onClick={onClick}
      type="button"
    >
      <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl sm:h-9 sm:w-9 ${palette.icon}`}>
        <Icon aria-hidden className="h-4 w-4" />
      </span>
      <span className="min-w-0">
        <span className="block font-display text-xl font-extrabold leading-none tabular-nums text-slate-900">
          {loading ? "-" : value}
        </span>
        <span className="mt-0.5 block truncate text-[11px] font-bold uppercase tracking-wide text-slate-500">
          {label}
        </span>
      </span>
    </button>
  );
}

function DayLabel({ day, muted = false, stacked = false }: { day: Date; muted?: boolean; stacked?: boolean }) {
  const isToday = sameLocalDate(Date.now(), day);
  const weekday = isToday ? "Today" : day.toLocaleDateString(undefined, { weekday: "short" });
  const date = day.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return (
    <div className={stacked ? "" : "flex items-baseline gap-2"}>
      <p
        className={`text-[11px] font-extrabold uppercase tracking-[0.16em] ${
          isToday ? "text-brand-700" : muted ? "text-slate-400" : "text-slate-500"
        }`}
      >
        {weekday}
      </p>
      <p className={`text-sm font-bold ${muted ? "text-slate-400" : "text-slate-900"}`}>{date}</p>
    </div>
  );
}

function FormGroup({
  icon: Icon,
  title,
  hint,
  children,
}: {
  icon: LucideIcon;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/50 p-3.5">
      <p className="mb-2.5 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.14em] text-slate-600">
        <Icon aria-hidden className="h-3.5 w-3.5 text-brand-600" />
        {title}
      </p>
      {children}
      {hint ? <p className="mt-2 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

function InspectorHeading({ icon: Icon, title }: { icon: LucideIcon; title: string }) {
  return (
    <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-slate-800">
      <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
        <Icon aria-hidden className="h-3.5 w-3.5" />
      </span>
      {title}
    </h3>
  );
}

function InfoTile({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
      <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-500">{label}</p>
      <div className="mt-1">{value}</div>
    </div>
  );
}

function NoteRow({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <Icon aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
      <div className="min-w-0">
        <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</dt>
        <dd className="whitespace-pre-wrap break-words text-slate-800">{value}</dd>
      </div>
    </div>
  );
}

function CrewPill({
  name,
  role,
  checked,
  disabled = false,
  onChange,
}: {
  name: string;
  role?: UserRole;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className={`flex min-h-[48px] cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm font-semibold transition ${
        checked
          ? "border-brand-400 bg-brand-50 text-brand-900 ring-1 ring-brand-200"
          : "border-slate-200 bg-white text-slate-700 hover:border-brand-200"
      } ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
    >
      <input
        checked={checked}
        className="h-4 w-4 shrink-0 rounded border-slate-300 accent-brand-600"
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
      <Avatar name={name} size="sm" />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {role ? <span className="text-[11px] font-bold text-slate-400">{formatRole(role)}</span> : null}
    </label>
  );
}

function B2BToggle({
  checked,
  description,
  disabled = false,
  onChange,
}: {
  checked: boolean;
  description: string;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className={`flex min-h-[56px] cursor-pointer items-center gap-3 rounded-2xl border px-3.5 py-2.5 transition ${
        checked
          ? "border-rose-300 bg-gradient-to-r from-rose-50 to-orange-50 ring-1 ring-rose-200"
          : "border-slate-200 bg-white hover:border-rose-200"
      } ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
    >
      <input
        checked={checked}
        className="peer sr-only"
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        role="switch"
        type="checkbox"
      />
      <span
        aria-hidden
        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition peer-focus-visible:ring-2 peer-focus-visible:ring-rose-400 peer-focus-visible:ring-offset-2 ${
          checked ? "bg-rose-500" : "bg-slate-300"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
            checked ? "left-[22px]" : "left-0.5"
          }`}
        />
      </span>
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <Flame aria-hidden className={`h-4 w-4 ${checked ? "text-rose-600" : "text-slate-400"}`} />
          Back-to-back turnover
        </span>
        <span className="block text-xs text-slate-600">{description}</span>
      </span>
    </label>
  );
}

const STATUS_DOTS: Record<JobStatus, string> = {
  SCHEDULED: "bg-sky-500",
  IN_PROGRESS: "bg-emerald-500",
  BLOCKED: "bg-amber-500",
  CANCELLED: "bg-rose-500",
  COMPLETED: "bg-slate-400",
};

function StatusPill({ status, compact = false }: { status: JobStatus; compact?: boolean }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border font-bold ${statusTone(status)} ${
        compact ? "px-2 py-0 text-[10px] leading-5" : "px-2.5 py-0.5 text-xs"
      }`}
    >
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${STATUS_DOTS[status]}`} />
      {formatStatusWord(status)}
    </span>
  );
}

const PRIORITY_TONES: Record<Priority, string> = {
  LOW: "border-slate-200 bg-slate-50 text-slate-600",
  MEDIUM: "border-sky-200 bg-sky-50 text-sky-700",
  HIGH: "border-amber-200 bg-amber-50 text-amber-800",
  URGENT: "border-rose-300 bg-rose-50 text-rose-700",
};

function PriorityPill({ priority }: { priority: Priority }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${PRIORITY_TONES[priority]}`}>
      {formatStatusWord(priority)}
    </span>
  );
}

/** Rose-flame B2B flag; sits before the (truncating) property name so it is never cut off. */
function B2BBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-full bg-gradient-to-r from-rose-500 to-orange-400 font-extrabold uppercase tracking-wider text-white shadow-[0_2px_6px_-2px_rgba(225,29,72,0.6)] ${
        compact ? "px-1.5 text-[9px] leading-4" : "px-2 py-0.5 text-[10px] leading-4"
      }`}
      title="B2B turnover: guest arrives 4:00 PM"
    >
      <Flame aria-hidden className={compact ? "h-2.5 w-2.5" : "h-3 w-3"} />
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
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-full border border-amber-300 bg-gradient-to-r from-amber-50 to-brand-50 font-bold text-amber-900 ${
        compact ? "px-1.5 py-0 text-[9px] leading-4" : "px-2 py-0.5 text-[10px] leading-4"
      }`}
      title="Auto-scheduled to Victoria, assign a cleaner"
    >
      <Sparkles aria-hidden className={compact ? "h-2.5 w-2.5" : "h-3 w-3"} />
      {label}
    </span>
  );
}

const AVATAR_TONES = [
  "bg-brand-100 text-brand-800 ring-brand-200",
  "bg-cyan-100 text-cyan-800 ring-cyan-200",
  "bg-amber-100 text-amber-900 ring-amber-200",
  "bg-emerald-100 text-emerald-800 ring-emerald-200",
  "bg-violet-100 text-violet-800 ring-violet-200",
  "bg-sky-100 text-sky-800 ring-sky-200",
];

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "?";
  }
  const first = parts[0]![0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]![0] ?? "") : "";
  return `${first}${last}`.toUpperCase();
}

function avatarToneFor(name: string) {
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length]!;
}

function Avatar({ name, size = "sm" }: { name: string; size?: "xs" | "sm" }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-extrabold ring-2 ring-white ${avatarToneFor(
        name
      )} ${size === "xs" ? "h-5 w-5 text-[9px]" : "h-7 w-7 text-[10px]"}`}
      title={name}
    >
      {initialsOf(name)}
    </span>
  );
}

function CrewAvatars({
  names,
  max = 3,
  size = "sm",
  showNames = false,
}: {
  names: string[];
  max?: number;
  size?: "xs" | "sm";
  showNames?: boolean;
}) {
  if (names.length === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-700">
        <UserRound aria-hidden className="h-3.5 w-3.5" />
        Needs crew
      </span>
    );
  }
  const visible = names.slice(0, max);
  const overflow = names.length - visible.length;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span aria-label={`Crew: ${names.join(", ")}`} className="flex -space-x-1.5" role="img">
        {visible.map((name) => (
          <Avatar key={name} name={name} size={size} />
        ))}
        {overflow > 0 && (
          <span
            className={`inline-flex items-center justify-center rounded-full bg-slate-200 font-extrabold text-slate-700 ring-2 ring-white ${
              size === "xs" ? "h-5 w-5 text-[9px]" : "h-7 w-7 text-[10px]"
            }`}
          >
            +{overflow}
          </span>
        )}
      </span>
      {showNames ? (
        <span className="truncate text-xs font-semibold text-slate-700">{names.map(firstName).join(" + ")}</span>
      ) : null}
    </span>
  );
}

function JobTile({
  job,
  selected,
  onSelect,
  variant,
}: {
  job: DispatchJob;
  selected: boolean;
  onSelect: (jobId: Id<"jobs">) => void;
  variant: "compact" | "lane" | "row";
}) {
  const names = getJobAssigneeNames(job);
  const needsCrew = isOpenUnassigned(job);
  const isVictoriaHeld = isVictoriaHeldJob(job);
  const isCancelled = job.status === "CANCELLED";

  const surfaceClass = isCancelled
    ? "border-dashed border-rose-200 bg-rose-50/50 opacity-75"
    : needsCrew
      ? "border-dashed border-amber-300 bg-amber-50/80"
      : isVictoriaHeld
        ? "border-amber-300/90 bg-gradient-to-r from-amber-50/75 via-white to-brand-50/40"
        : "border-slate-200 bg-white";
  const ringClass = selected
    ? "ring-2 ring-brand-500 ring-offset-1 shadow-md"
    : "hover:border-brand-300 hover:shadow-sm";
  const base = `press-tactile w-full border border-l-[4px] text-left transition ${statusLeftBorder(job.status)} ${surfaceClass} ${ringClass}`;
  const nameClass = `truncate font-bold text-slate-900 ${isCancelled ? "line-through text-slate-500" : ""}`;

  if (variant === "compact") {
    return (
      <button
        aria-pressed={selected}
        className={`${base} min-h-[44px] rounded-lg px-2 py-1.5`}
        onClick={() => onSelect(job._id)}
        title={`${job.propertyName} · ${formatTimeRange(job)}`}
        type="button"
      >
        <p className={`flex items-center gap-1 text-[11px] leading-snug ${nameClass}`}>
          {job.isBackToBack && <B2BBadge compact />}
          <span className="truncate">{job.propertyName}</span>
        </p>
        <div className="mt-0.5 flex items-center justify-between gap-1">
          <span className="text-[10px] font-semibold tabular-nums text-slate-500">
            {formatTime(job.scheduledStart)}
          </span>
          {isCancelled ? (
            <span className="text-[10px] font-bold text-rose-600">Cancelled</span>
          ) : needsCrew ? (
            <span className="text-[10px] font-bold text-amber-700">Open</span>
          ) : isVictoriaHeld ? (
            <VictoriaBadge compact label="Victoria" />
          ) : (
            <CrewAvatars max={2} names={names} size="xs" />
          )}
        </div>
      </button>
    );
  }

  if (variant === "lane") {
    return (
      <button
        aria-pressed={selected}
        className={`${base} min-h-[64px] rounded-xl px-2.5 py-2`}
        onClick={() => onSelect(job._id)}
        type="button"
      >
        <div className="flex items-center justify-between gap-1">
          <span className="text-xs font-extrabold tabular-nums text-slate-700">
            {formatTime(job.scheduledStart)}
          </span>
          <span
            aria-label={formatStatusWord(job.status) ?? job.status}
            className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOTS[job.status]}`}
            role="img"
          />
        </div>
        <p className={`mt-0.5 flex items-center gap-1 text-sm leading-snug ${nameClass}`}>
          {job.isBackToBack && <B2BBadge compact />}
          <span className="truncate">{job.propertyName}</span>
        </p>
        <div className="mt-1 flex items-center justify-between gap-1">
          {isCancelled ? (
            <span className="text-[11px] font-bold text-rose-600">Cancelled</span>
          ) : (
            <CrewAvatars max={3} names={names} size="xs" />
          )}
          {isVictoriaHeld && <VictoriaBadge compact label="Victoria" />}
        </div>
      </button>
    );
  }

  const jobTypeLabel = `${formatJobTypeLabel(job.jobType, job.isBackToBack)}${
    job.priority && job.priority !== "MEDIUM" ? ` · ${formatStatusWord(job.priority)}` : ""
  }`;

  return (
    <button
      aria-pressed={selected}
      className={`${base} block min-h-[64px] min-w-0 rounded-2xl px-3 py-2.5 lg:flex lg:items-center lg:gap-3 lg:px-3.5 lg:py-3`}
      onClick={() => onSelect(job._id)}
      type="button"
    >
      {/* < lg: time + status / full-width property / type + B2B + crew */}
      <div className="min-w-0 lg:hidden">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <p className="min-w-0 truncate text-sm font-extrabold tabular-nums text-slate-900">
            {formatTime(job.scheduledStart)}
            <span className="ml-1 text-[11px] font-semibold text-slate-400">
              – {formatTime(job.scheduledEnd)}
            </span>
          </p>
          <span className="shrink-0">
            <StatusPill compact status={job.status} />
          </span>
        </div>
        <p
          className={`mt-1 break-words text-[15px] font-bold leading-snug text-slate-900 ${
            isCancelled ? "line-through text-slate-500" : ""
          }`}
        >
          {job.propertyName}
        </p>
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {job.isBackToBack && <B2BBadge compact />}
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
            {jobTypeLabel}
          </span>
          {isVictoriaHeld && <VictoriaBadge compact />}
          {needsCrew ? (
            <span className="text-[11px] font-bold text-amber-700">Needs crew</span>
          ) : (
            <CrewAvatars max={3} names={names} size="xs" />
          )}
        </div>
      </div>

      <div className="hidden w-16 shrink-0 lg:block">
        <p className="text-sm font-extrabold tabular-nums text-slate-900">{formatTime(job.scheduledStart)}</p>
        <p className="text-[11px] font-semibold tabular-nums text-slate-400">{formatTime(job.scheduledEnd)}</p>
      </div>
      <div className="hidden min-w-0 flex-1 lg:block">
        <p className={`flex min-w-0 items-center gap-1.5 text-sm ${nameClass}`}>
          {job.isBackToBack && <B2BBadge compact />}
          <span className="truncate">{job.propertyName}</span>
          {isVictoriaHeld && <VictoriaBadge compact />}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
            {jobTypeLabel}
          </span>
          <CrewAvatars max={3} names={names} showNames size="xs" />
        </div>
      </div>
      <span className="hidden shrink-0 lg:inline-flex">
        <StatusPill compact status={job.status} />
      </span>
    </button>
  );
}

function isOpenUnassigned(job: DispatchJob) {
  return (
    job.status !== "CANCELLED" && job.status !== "COMPLETED" && getJobAssigneeNames(job).length === 0
  );
}

function formatTime(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatTimeRange(job: { scheduledStart: number; scheduledEnd: number }) {
  return `${formatTime(job.scheduledStart)} to ${formatTime(job.scheduledEnd)}`;
}

function formatRole(role: UserRole) {
  return role === "INSPECTOR" ? "Inspector" : role === "CLEANER" ? "Cleaner" : "Admin";
}

function formatJobTypeLabel(jobType: JobType, isBackToBack?: boolean) {
  if (isBackToBack) {
    return "B2B Turnover";
  }
  switch (jobType) {
    case "CLEANING":
      return "Cleaning";
    case "INSPECTION":
      return "Inspection";
    case "DEEP_CLEAN":
      return "Deep Clean";
    case "MAINTENANCE":
      return "Maintenance";
  }
}

function formatArrivalTime(timestamp?: number) {
  return timestamp
    ? new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : "4:00 PM";
}

function statusLeftBorder(status: JobStatus) {
  switch (status) {
    case "SCHEDULED":
      return "border-l-sky-400";
    case "IN_PROGRESS":
      return "border-l-emerald-400";
    case "BLOCKED":
      return "border-l-amber-400";
    case "CANCELLED":
      return "border-l-rose-400";
    case "COMPLETED":
      return "border-l-slate-300";
  }
}
