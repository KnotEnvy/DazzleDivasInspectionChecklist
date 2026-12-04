import { Link } from "react-router-dom";
import { type KeyboardEvent, type ReactNode, useMemo, useRef, useState } from "react";
import { usePaginatedQuery, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarDays,
  ClipboardList,
  Clock3,
  DollarSign,
  FilePlus2,
  Images,
  LayoutTemplate,
  MapPin,
  ReceiptText,
  Users,
} from "lucide-react";
import { ButterflyEmptyState } from "@/components/ButterflyEmptyState";
import { EmptyState } from "@/components/EmptyState";
import { MotivationBanner } from "@/components/MotivationBanner";
import { OfflineQueuePanel } from "@/components/OfflineQueuePanel";
import { statusTone } from "@/lib/statusColors";
import {
  urgencyBorderClass,
  urgencyLabelText,
  urgencyLabelTone,
  getUrgencyLevel,
  formatDeadlineCountdown,
} from "@/lib/urgency";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { useOutboxItems } from "@/hooks/useOutboxItems";
import { WorkOrderDesk } from '@/components/WorkOrderDesk';

const DAY_MS = 24 * 60 * 60 * 1000;

type ActiveInspection = {
  _id: string;
  propertyName: string;
  type: string;
  status: string;
};

type CompletedInspectionSummary = {
  _id: string;
  _creationTime: number;
  completedAt?: number;
  propertyName: string;
  type: string;
  assigneeName?: string;
  assigneeNames?: string[];
  issueCount?: number;
  financialApproved?: boolean;
};

type AssignedProperty = {
  _id: string;
  property?: {
    name?: string;
    address?: string;
  } | null;
};

type AdminStats = {
  users: number;
  activeProperties: number;
  activeInspections: number;
  completedInspections: number;
};

type FinanceOverviewSummary = {
  forecastRevenue: number;
  upcomingForecastRevenue: number;
  pendingReviewRevenue: number;
  realizedRevenue: number;
  approvedPayroll: number;
  grossMargin: number;
  pendingReviewCount: number;
  totalCleaningJobs: number;
};

type InvoiceFinanceSummary = {
  outstandingAmount: number;
  overdueAmount: number;
  paidThisMonthAmount: number;
  openCount: number;
  overdueCount: number;
  draftCount: number;
};

type JobStatus = "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "BLOCKED";
type OperationsFilter = "ALL" | "NEEDS_DISPATCH" | "ACTIVE" | "COMPLETED";
type ChecklistDeskTab = "completed" | "active";

type AdminDispatchJob = {
  _id: string;
  propertyName: string;
  propertyAddress: string;
  scheduledStart: number;
  scheduledEnd: number;
  status: JobStatus;
  jobType: string;
  linkedInspectionId?: string;
  assigneeId?: string;
  assigneeIds?: string[];
  assigneeName?: string | null;
  assigneeNames?: string[];
  priority?: string;
  isBackToBack?: boolean;
  arrivalDeadline?: number;
  checklistType: string | null;
};

type StaffUser = {
  _id: string;
  name: string;
  role: "CLEANER" | "INSPECTOR";
  isActive: boolean;
};

type ScheduleJob = {
  _id: string;
  propertyName: string;
  propertyAddress: string;
  scheduledStart: number;
  scheduledEnd: number;
  linkedInspectionId?: string;
  isBackToBack?: boolean;
  arrivalDeadline?: number;
  checklistType: "CLEANING" | "INSPECTION" | null;
  canStartChecklist: boolean;
  checklistStartBlockReason?: string;
  status: "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "BLOCKED";
  jobType: "CLEANING" | "INSPECTION" | "DEEP_CLEAN" | "MAINTENANCE";
};

function startOfToday() {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function endOfToday() {
  const date = new Date();
  date.setHours(23, 59, 59, 999);
  return date.getTime();
}

function startOfLocalDay(date: Date) {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function endOfLocalDay(date: Date) {
  const next = new Date(date);
  next.setHours(23, 59, 59, 999);
  return next;
}

function addLocalDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function formatLocalIsoDate(timestamp: number) {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function sameLocalDay(left: number, right: number) {
  const leftDate = new Date(left);
  const rightDate = new Date(right);
  return (
    leftDate.getFullYear() === rightDate.getFullYear() &&
    leftDate.getMonth() === rightDate.getMonth() &&
    leftDate.getDate() === rightDate.getDate()
  );
}

function formatCurrency(value?: number) {
  if (value === undefined) {
    return "...";
  }

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(value);
}

function formatCompletedWhen(timestamp: number, todayStart: number) {
  const date = new Date(timestamp);
  if (sameLocalDay(timestamp, todayStart)) {
    return `Today · ${date.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    })}`;
  }

  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function formatJobWindow(job: Pick<ScheduleJob, "scheduledStart" | "scheduledEnd">) {
  const start = new Date(job.scheduledStart);
  const end = new Date(job.scheduledEnd);
  return `${start.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })} - ${start.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  })} to ${end.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

function workerChecklistRank(job: ScheduleJob) {
  if (job.linkedInspectionId && job.status === "IN_PROGRESS") {
    return 0;
  }

  if (job.status === "IN_PROGRESS") {
    return 1;
  }

  if (job.linkedInspectionId) {
    return 2;
  }

  if (job.canStartChecklist) {
    return 3;
  }

  return 4;
}

function buildAdminJobDestination(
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

function getJobAssigneeIds(job: Pick<AdminDispatchJob, "assigneeId" | "assigneeIds">) {
  return job.assigneeIds && job.assigneeIds.length > 0
    ? job.assigneeIds
    : job.assigneeId
      ? [job.assigneeId]
      : [];
}

function isUnassignedActiveJob(
  job: Pick<AdminDispatchJob, "status" | "assigneeId" | "assigneeIds">
) {
  return (
    job.status !== "CANCELLED" &&
    job.status !== "COMPLETED" &&
    getJobAssigneeIds(job).length === 0
  );
}

function isJobNeedingDispatch(
  job: Pick<AdminDispatchJob, "status" | "assigneeId" | "assigneeIds">
) {
  return isUnassignedActiveJob(job) || job.status === "BLOCKED";
}

function getAdminJobActionLabel(
  job: Pick<AdminDispatchJob, "status" | "linkedInspectionId" | "assigneeId" | "assigneeIds">
) {
  if (job.status === "IN_PROGRESS" && job.linkedInspectionId) {
    return "Live checklist";
  }

  if (job.status === "COMPLETED") {
    return job.linkedInspectionId ? "Review & photos" : "View history";
  }

  if (isUnassignedActiveJob(job)) {
    return "Assign / reschedule";
  }

  if (job.status === "BLOCKED") {
    return "Resolve in dispatch";
  }

  return "Dispatch / reschedule";
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || name;
}

function formatJobAssigneeLabel(job: Pick<AdminDispatchJob, "assigneeName" | "assigneeNames">) {
  if (job.assigneeNames && job.assigneeNames.length > 0) {
    return job.assigneeNames.map(firstName).join(" + ");
  }

  return job.assigneeName ? firstName(job.assigneeName) : "";
}

function AdminTodayDashboard({ active }: { active: ActiveInspection[] | undefined }) {
  const [todayStart] = useState(startOfToday);
  const [operationsDay, setOperationsDay] = useState(todayStart);
  const [operationsFilter, setOperationsFilter] = useState<OperationsFilter>("ALL");
  const [checklistTab, setChecklistTab] = useState<ChecklistDeskTab>("completed");
  const [showFinanceTotals, setShowFinanceTotals] = useState(false);
  const completedTabRef = useRef<HTMLButtonElement>(null);
  const activeTabRef = useRef<HTMLButtonElement>(null);

  function handleChecklistTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    let nextTab: ChecklistDeskTab | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      nextTab = checklistTab === "completed" ? "active" : "completed";
    } else if (event.key === "Home") {
      nextTab = "completed";
    } else if (event.key === "End") {
      nextTab = "active";
    }
    if (!nextTab) {
      return;
    }
    event.preventDefault();
    setChecklistTab(nextTab);
    (nextTab === "completed" ? completedTabRef : activeTabRef).current?.focus();
  }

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

  const adminStats = useQuery(api.admin.stats) as AdminStats | undefined;
  const adminDispatch = useQuery(api.jobs.listAdminDispatch, dispatchWindow) as
    | AdminDispatchJob[]
    | undefined;
  const allStaff = useQuery(api.users.listActiveStaff) as StaffUser[] | undefined;
  const financeOverview = useQuery(api.finance.getOverview, showFinanceTotals ? financeWindow : "skip") as
    | FinanceOverviewSummary
    | undefined;
  const invoiceSummary = useQuery(api.invoices.getFinanceSummary, showFinanceTotals ? {} : "skip") as
    | InvoiceFinanceSummary
    | undefined;
  const { results: recentCompleted, status: completedStatus } = usePaginatedQuery(
    api.inspections.listCompletedPaginated,
    {},
    { initialNumItems: 5 }
  ) as {
    results: CompletedInspectionSummary[];
    status: "LoadingFirstPage" | "CanLoadMore" | "LoadingMore" | "Exhausted";
  };

  const todayDate = new Date(todayStart);
  const adminTodayJobs = (adminDispatch ?? [])
    .filter((job) => sameLocalDay(job.scheduledStart, todayStart))
    .sort((left, right) => left.scheduledStart - right.scheduledStart);
  const operationsDate = new Date(operationsDay);
  const operationsJobs = (adminDispatch ?? [])
    .filter((job) => sameLocalDay(job.scheduledStart, operationsDay))
    .sort((left, right) => left.scheduledStart - right.scheduledStart);
  const operationsIsToday = sameLocalDay(operationsDay, todayStart);

  const unassignedToday = adminTodayJobs.filter(isUnassignedActiveJob);
  const blockedToday = adminTodayJobs.filter((job) => job.status === "BLOCKED");
  const inProgressToday = adminTodayJobs.filter((job) => job.status === "IN_PROGRESS");
  const needsAttention = [
    ...unassignedToday,
    ...blockedToday.filter((job) => getJobAssigneeIds(job).length > 0),
  ];

  const operationsNeedsDispatchCount = operationsJobs.filter(isJobNeedingDispatch).length;
  const operationsActiveCount = operationsJobs.filter((job) => job.status === "IN_PROGRESS").length;
  const operationsCompletedCount = operationsJobs.filter((job) => job.status === "COMPLETED").length;

  const filteredOperationsJobs = operationsJobs.filter((job) => {
    if (operationsFilter === "NEEDS_DISPATCH") {
      return isJobNeedingDispatch(job);
    }
    if (operationsFilter === "ACTIVE") {
      return job.status === "IN_PROGRESS";
    }
    if (operationsFilter === "COMPLETED") {
      return job.status === "COMPLETED";
    }
    return true;
  });

  const activeStaff = (allStaff ?? []).filter((member) => member.isActive);
  const staffWithCounts = activeStaff
    .map((member) => {
      const memberJobs = operationsJobs.filter((job) =>
        getJobAssigneeIds(job).includes(member._id)
      );
      return {
        ...member,
        dayJobCount: memberJobs.length,
        inProgressCount: memberJobs.filter((job) => job.status === "IN_PROGRESS").length,
      };
    })
    .sort((left, right) => right.dayJobCount - left.dayJobCount);

  const weekDays = Array.from({ length: 7 }, (_, index) => {
    const date = startOfLocalDay(addLocalDays(todayDate, index));
    const dayJobs = (adminDispatch ?? []).filter((job) =>
      sameLocalDay(job.scheduledStart, date.getTime())
    );
    return { date, jobs: dayJobs };
  });
  const maxJobsInDay = Math.max(1, ...weekDays.map((day) => day.jobs.length));

  const activeInspectionCount = (active ?? []).filter((item) => item.type === "INSPECTION").length;
  const selectedDayIso = formatLocalIsoDate(operationsDay);
  const selectedDayLabel = operationsIsToday
    ? "Today"
    : operationsDate.toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
      });

  function jumpToTodayFilter(filter: OperationsFilter) {
    setOperationsDay(todayStart);
    setOperationsFilter(filter);
  }

  return (
    <div className="animate-fade-in space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">
            Operations
          </p>
          <h1 className="mt-1 text-2xl font-bold">Today</h1>
        </div>
        <p className="text-sm font-medium text-slate-500">
          {todayDate.toLocaleDateString(undefined, {
            weekday: "long",
            month: "long",
            day: "numeric",
          })}
        </p>
      </div>

      <WorkOrderDesk view="today" />

      {/* Operational KPI jump pills */}
      <section aria-label="Today summary" className="flex flex-wrap gap-2 text-xs font-semibold">
        <button
          aria-pressed={operationsIsToday && operationsFilter === "ALL"}
          className={`rounded-full px-3 py-1.5 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
            operationsIsToday && operationsFilter === "ALL"
              ? "bg-brand-700 text-white"
              : "bg-brand-50 text-brand-700 hover:bg-brand-100"
          }`}
          onClick={() => jumpToTodayFilter("ALL")}
          type="button"
        >
          {adminTodayJobs.length} jobs today
        </button>
        {inProgressToday.length > 0 && (
          <button
            aria-pressed={operationsIsToday && operationsFilter === "ACTIVE"}
            className={`rounded-full px-3 py-1.5 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
              operationsIsToday && operationsFilter === "ACTIVE"
                ? "bg-emerald-700 text-white"
                : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
            }`}
            onClick={() => jumpToTodayFilter("ACTIVE")}
            type="button"
          >
            {inProgressToday.length} in progress
          </button>
        )}
        {unassignedToday.length > 0 && (
          <button
            aria-pressed={operationsIsToday && operationsFilter === "NEEDS_DISPATCH"}
            className={`rounded-full px-3 py-1.5 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
              operationsIsToday && operationsFilter === "NEEDS_DISPATCH"
                ? "bg-amber-600 text-white"
                : "bg-amber-50 text-amber-700 hover:bg-amber-100"
            }`}
            onClick={() => jumpToTodayFilter("NEEDS_DISPATCH")}
            type="button"
          >
            {unassignedToday.length} unassigned
          </button>
        )}
        {blockedToday.length > 0 && (
          <button
            aria-pressed={operationsIsToday && operationsFilter === "NEEDS_DISPATCH"}
            className={`rounded-full px-3 py-1.5 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${
              operationsIsToday && operationsFilter === "NEEDS_DISPATCH"
                ? "bg-rose-700 text-white"
                : "bg-rose-50 text-rose-700 hover:bg-rose-100"
            }`}
            onClick={() => jumpToTodayFilter("NEEDS_DISPATCH")}
            type="button"
          >
            {blockedToday.length} blocked
          </button>
        )}
        <Link
          to="/checklists/active"
          className="rounded-full bg-brand-50 px-3 py-1.5 text-brand-700 transition-colors motion-reduce:transition-none hover:bg-brand-100"
        >
          {activeInspectionCount} active inspections
        </Link>
        <Link
          to="/admin/properties"
          className="rounded-full bg-slate-100 px-3 py-1.5 text-slate-700 transition-colors motion-reduce:transition-none hover:bg-slate-200"
        >
          {adminStats?.activeProperties ?? "..."} properties
        </Link>
        <Link
          to="/admin"
          className="rounded-full bg-slate-100 px-3 py-1.5 text-slate-700 transition-colors motion-reduce:transition-none hover:bg-slate-200"
        >
          {activeStaff.length} staff
        </Link>
      </section>

      {/* Needs Attention (unassigned + blocked) */}
      {needsAttention.length > 0 && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50/60 p-4">
          <div className="mb-3 flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            <h2 className="text-lg font-bold text-amber-900">Needs Attention</h2>
            <span className="rounded-full bg-amber-200 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
              {needsAttention.length}
            </span>
          </div>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {needsAttention.slice(0, 6).map((job) => (
              <div
                key={job._id}
                className={`rounded-xl border border-amber-200 bg-white p-3 ${
                  job.isBackToBack ? "b2b-card-accent" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900">
                      {job.propertyName}
                      {job.isBackToBack && <span className="b2b-badge ml-2">B2B</span>}
                    </p>
                    <p className="text-xs text-slate-600">
                      {new Date(job.scheduledStart).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}{" "}
                      {job.isBackToBack ? "B2B Turnover" : job.jobType}
                    </p>
                  </div>
                  <span
                    className={`flex-shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                      getJobAssigneeIds(job).length === 0
                        ? "border-amber-300 bg-amber-50 text-amber-700"
                        : statusTone(job.status)
                    }`}
                  >
                    {getJobAssigneeIds(job).length === 0 ? "UNASSIGNED" : job.status}
                  </span>
                </div>
                <Link
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-800"
                  to={buildAdminJobDestination(job)}
                >
                  {getJobAssigneeIds(job).length === 0
                    ? "Assign or reschedule"
                    : "Resolve in dispatch"}{" "}
                  <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Dispatch & Schedule Workspace (Operations + Integrated 7-Day Selector + Staff Roster) */}
      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,1fr)]">
        {/* Operations + Week Strip */}
        <div className="overflow-hidden rounded-2xl border border-border bg-white p-3 sm:p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-lg font-bold">
                {operationsIsToday ? "Today's Operations" : `Operations · ${selectedDayLabel}`}
              </h2>
              <p className="text-xs text-slate-500">
                {operationsJobs.length} scheduled
                {operationsNeedsDispatchCount > 0
                  ? ` · ${operationsNeedsDispatchCount} need dispatch`
                  : ""}
                {operationsCompletedCount > 0 ? ` · ${operationsCompletedCount} completed` : ""}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              {!operationsIsToday && (
                <button
                  className="text-xs font-semibold text-slate-600 transition-colors motion-reduce:transition-none hover:text-brand-700"
                  onClick={() => {
                    setOperationsDay(todayStart);
                    setOperationsFilter("ALL");
                  }}
                  type="button"
                >
                  Back to Today
                </button>
              )}
              <Link
                className="whitespace-nowrap text-xs font-semibold text-brand-700 hover:text-brand-800"
                to={`/schedule?on=${selectedDayIso}`}
              >
                Dispatch &amp; Reschedule &rarr;
              </Link>
            </div>
          </div>

          {/* Integrated 7-day selector */}
          <div className="mt-3 rounded-xl border border-border bg-slate-50/70 p-2">
            {adminDispatch === undefined ? (
              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: 7 }).map((_, index) => (
                  <div key={index} className="skeleton h-16 rounded-lg" />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-7 gap-1" role="group" aria-label="7-day schedule selector">
                {weekDays.map(({ date, jobs: dayJobs }) => {
                  const dayMs = date.getTime();
                  const isToday = sameLocalDay(dayMs, todayStart);
                  const isSelected = sameLocalDay(dayMs, operationsDay);
                  const barHeight = Math.max(4, Math.round((dayJobs.length / maxJobsInDay) * 28));
                  const hasUnassigned = dayJobs.some(isUnassignedActiveJob);
                  return (
                    <button
                      key={formatLocalIsoDate(dayMs)}
                      aria-label={`Show operations for ${date.toLocaleDateString()} (${dayJobs.length} jobs)`}
                      aria-pressed={isSelected}
                      className={`flex flex-col items-center rounded-lg px-1 py-1.5 text-center transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                        isSelected
                          ? "bg-white ring-2 ring-brand-400 shadow-sm"
                          : "hover:bg-white/80"
                      }`}
                      onClick={() => {
                        setOperationsDay(dayMs);
                        setOperationsFilter("ALL");
                      }}
                      type="button"
                    >
                      <span
                        className={`text-[10px] font-bold uppercase tracking-[0.08em] ${
                          isToday ? "text-brand-700" : "text-slate-500"
                        }`}
                      >
                        {date.toLocaleDateString(undefined, { weekday: "short" })}
                      </span>
                      <span className="mt-1 flex h-7 items-end justify-center">
                        <span
                          className={`w-6 rounded-t transition-all motion-reduce:transition-none ${
                            hasUnassigned
                              ? "bg-amber-400"
                              : isSelected
                                ? "bg-brand-600"
                                : isToday
                                  ? "bg-brand-400"
                                  : "bg-brand-200"
                          }`}
                          style={{ height: `${barHeight}px` }}
                        />
                      </span>
                      <span
                        className={`mt-1 text-xs font-bold ${
                          isSelected || isToday ? "text-brand-700" : "text-slate-700"
                        }`}
                      >
                        {dayJobs.length}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {date.toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                        })}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Lightweight reduced-motion-safe filter chips */}
          {operationsJobs.length > 0 && (
            <div
              aria-label="Filter day operations"
              className="mt-3 flex flex-wrap gap-1.5"
              role="group"
            >
              {(
                [
                  { id: "ALL", label: "All", count: operationsJobs.length },
                  {
                    id: "NEEDS_DISPATCH",
                    label: "Needs Dispatch",
                    count: operationsNeedsDispatchCount,
                  },
                  { id: "ACTIVE", label: "In Progress", count: operationsActiveCount },
                  { id: "COMPLETED", label: "Completed", count: operationsCompletedCount },
                ] as const
              ).map((chip) => {
                const activeChip = operationsFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    aria-pressed={activeChip}
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                      activeChip
                        ? "bg-brand-700 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-brand-50 hover:text-brand-700"
                    }`}
                    onClick={() => setOperationsFilter(chip.id)}
                    type="button"
                  >
                    {chip.label} ({chip.count})
                  </button>
                );
              })}
            </div>
          )}

          {/* Selected Day Jobs */}
          <div className="mt-3">
            {adminDispatch === undefined ? (
              <div className="space-y-2">
                <div className="skeleton h-16 rounded-xl" />
                <div className="skeleton h-16 rounded-xl" />
                <div className="skeleton h-16 rounded-xl" />
              </div>
            ) : operationsJobs.length === 0 ? (
              <EmptyState
                icon={<CalendarDays className="h-8 w-8" />}
                heading={
                  operationsIsToday ? "No jobs scheduled today" : "No jobs scheduled this day"
                }
                description="Schedule or reschedule jobs on the dispatch board, or choose another day above."
              />
            ) : filteredOperationsJobs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-slate-600">
                <p>No jobs match this filter on {selectedDayLabel}.</p>
                <button
                  className="mt-2 text-xs font-semibold text-brand-700 hover:underline"
                  onClick={() => setOperationsFilter("ALL")}
                  type="button"
                >
                  Show all {operationsJobs.length} jobs
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                {filteredOperationsJobs.map((job) => {
                  const unassigned = isUnassignedActiveJob(job);
                  return (
                    <Link
                      key={job._id}
                      className={`flex items-center gap-2 rounded-xl border border-border p-2 transition-colors motion-reduce:transition-none hover:border-brand-300 sm:gap-3 sm:p-3 ${
                        urgencyBorderClass(job.scheduledStart)
                      } ${job.isBackToBack ? "bg-rose-50/30" : ""}`}
                      to={buildAdminJobDestination(job)}
                    >
                      <div className="w-14 shrink-0 text-center">
                        <p className="text-xs font-bold text-slate-900 sm:text-sm">
                          {new Date(job.scheduledStart).toLocaleTimeString([], {
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </p>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">
                          {job.propertyName}
                          {job.isBackToBack && <span className="b2b-badge ml-2">B2B</span>}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {job.isBackToBack ? "B2B Turnover" : job.jobType}
                          {formatJobAssigneeLabel(job)
                            ? ` | ${formatJobAssigneeLabel(job)}`
                            : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {unassigned ? (
                          <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                            UNASSIGNED
                          </span>
                        ) : (
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusTone(
                              job.status
                            )}`}
                          >
                            {job.status}
                          </span>
                        )}
                        <span className="text-[11px] font-semibold text-brand-700">
                          {getAdminJobActionLabel(job)}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Staff Roster (synced to selected operations day) */}
        <div className="overflow-hidden rounded-2xl border border-border bg-white p-3 sm:p-4">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-lg font-bold">Staff Roster</h2>
              <p className="text-xs text-slate-500">
                Assignments for {selectedDayLabel}
              </p>
            </div>
            <Link
              className="shrink-0 whitespace-nowrap text-xs font-semibold text-brand-700 hover:text-brand-800"
              to="/admin"
            >
              Manage Staff &rarr;
            </Link>
          </div>
          {allStaff === undefined ? (
            <div className="space-y-2">
              <div className="skeleton h-14 rounded-xl" />
              <div className="skeleton h-14 rounded-xl" />
              <div className="skeleton h-14 rounded-xl" />
            </div>
          ) : activeStaff.length === 0 ? (
            <EmptyState
              icon={<Users className="h-8 w-8" />}
              heading="No active staff"
              description="Add cleaners and inspectors in staff management."
            />
          ) : (
            <div className="space-y-1.5">
              {staffWithCounts.map((member) => (
                <div
                  key={member._id}
                  className="flex items-center gap-2 rounded-xl border border-border p-2 sm:gap-3 sm:p-3"
                >
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white sm:h-9 sm:w-9 sm:text-xs ${
                      member.role === "CLEANER" ? "bg-brand-500" : "bg-accent-500"
                    }`}
                  >
                    {member.name
                      .split(" ")
                      .map((word) => word[0])
                      .join("")
                      .slice(0, 2)
                      .toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{member.name}</p>
                    <p className="text-xs text-slate-500">{member.role}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    {member.dayJobCount === 0 ? (
                      <span className="text-xs text-slate-400">idle</span>
                    ) : (
                      <>
                        <p className="text-sm font-bold text-slate-900">
                          {member.dayJobCount} job{member.dayJobCount === 1 ? "" : "s"}
                        </p>
                        {member.inProgressCount > 0 && (
                          <p className="text-[11px] text-emerald-600">
                            {member.inProgressCount} active
                          </p>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Checklists & Photo Export + Finance & Invoicing */}
      <section className="grid gap-4 xl:grid-cols-2">
        {/* Completed Checklist Review / Photo Export & Active Checklists */}
        <div className="rounded-2xl border border-border bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">Checklists &amp; Photo Export</h2>
              <p className="text-xs text-slate-500">
                Review finished rooms, export photos, or follow running checklists.
              </p>
            </div>
            <Link
              className="whitespace-nowrap text-xs font-semibold text-brand-700 hover:text-brand-800"
              to={checklistTab === "completed" ? "/history" : "/checklists/active"}
            >
              {checklistTab === "completed" ? "All Completed & Photos" : "All Active"} &rarr;
            </Link>
          </div>

          <div
            aria-label="Checklist desk view"
            className="mt-3 inline-flex rounded-xl bg-slate-100 p-1"
            role="tablist"
          >
            <button
              ref={completedTabRef}
              aria-controls="admin-today-checklists-panel"
              aria-selected={checklistTab === "completed"}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                checklistTab === "completed"
                  ? "bg-white text-brand-700 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
              id="admin-today-tab-completed"
              onClick={() => setChecklistTab("completed")}
              onKeyDown={handleChecklistTabKeyDown}
              role="tab"
              tabIndex={checklistTab === "completed" ? 0 : -1}
              type="button"
            >
              <Images className="h-3.5 w-3.5" />
              Completed &amp; Photos
              <span className="rounded-full bg-brand-50 px-1.5 py-0.5 text-[11px] text-brand-700">
                {adminStats?.completedInspections ?? recentCompleted.length}
              </span>
            </button>
            <button
              ref={activeTabRef}
              aria-controls="admin-today-checklists-panel"
              aria-selected={checklistTab === "active"}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                checklistTab === "active"
                  ? "bg-white text-brand-700 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
              id="admin-today-tab-active"
              onClick={() => setChecklistTab("active")}
              onKeyDown={handleChecklistTabKeyDown}
              role="tab"
              tabIndex={checklistTab === "active" ? 0 : -1}
              type="button"
            >
              <ClipboardList className="h-3.5 w-3.5" />
              Running Now
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                  (active?.length ?? 0) > 0
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-200 text-slate-600"
                }`}
              >
                {active?.length ?? "..."}
              </span>
            </button>
          </div>

          <div
            aria-labelledby={
              checklistTab === "completed"
                ? "admin-today-tab-completed"
                : "admin-today-tab-active"
            }
            className="mt-3"
            id="admin-today-checklists-panel"
            role="tabpanel"
          >
            {checklistTab === "completed" ? (
              completedStatus === "LoadingFirstPage" ? (
                <div className="space-y-2">
                  <div className="skeleton h-16 rounded-xl" />
                  <div className="skeleton h-16 rounded-xl" />
                  <div className="skeleton h-16 rounded-xl" />
                </div>
              ) : recentCompleted.length === 0 ? (
                <EmptyState
                  icon={<Images className="h-8 w-8" />}
                  heading="No completed checklists yet"
                  description="Finished checklists appear here so you can inspect notes and export photos."
                />
              ) : (
                <div className="space-y-2">
                  {recentCompleted.map((item) => {
                    const completedAt = item.completedAt ?? item._creationTime;
                    const cleanerLabel =
                      item.assigneeNames && item.assigneeNames.length > 0
                        ? item.assigneeNames.map(firstName).join(" + ")
                        : item.assigneeName
                          ? firstName(item.assigneeName)
                          : "Unassigned";
                    return (
                      <Link
                        key={item._id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-border p-3 transition-colors motion-reduce:transition-none hover:border-brand-300"
                        to={`/checklists/${item._id}`}
                      >
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
                            {item.financialApproved ? (
                              <span
                                aria-label="Financials approved"
                                className="inline-block h-2 w-2 shrink-0 rounded-full bg-emerald-500"
                                title="Financials approved"
                              />
                            ) : null}
                            <span className="truncate">{item.propertyName}</span>
                          </p>
                          <p className="mt-0.5 truncate text-xs text-slate-500">
                            {item.type} · {formatCompletedWhen(completedAt, todayStart)} ·{" "}
                            {cleanerLabel}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          {(item.issueCount ?? 0) > 0 ? (
                            <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                              {item.issueCount} issue{item.issueCount === 1 ? "" : "s"}
                            </span>
                          ) : (
                            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                              No issues
                            </span>
                          )}
                          <span className="text-[11px] font-semibold text-brand-700">
                            Review &amp; photos
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )
            ) : active === undefined ? (
              <div className="space-y-2">
                <div className="skeleton h-16 rounded-xl" />
                <div className="skeleton h-16 rounded-xl" />
              </div>
            ) : active.length === 0 ? (
              <EmptyState
                icon={<ClipboardList className="h-8 w-8" />}
                heading="No checklists running"
                description="Active checklists appear here when staff starts working on them."
              />
            ) : (
              <div className="space-y-2">
                {active.map((inspection) => (
                  <Link
                    key={inspection._id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border p-3 transition-colors motion-reduce:transition-none hover:border-brand-300"
                    to={`/checklists/${inspection._id}`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{inspection.propertyName}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {inspection.type} · {inspection.status}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-brand-700">
                      Open &rarr;
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Finance & Invoicing */}
        <div className="flex flex-col gap-4 rounded-2xl border border-border bg-white p-4">
          <div>
            <h2 className="text-lg font-bold">Finance &amp; Invoicing</h2>
            <p className="text-xs text-slate-500">
              Separate job financial review and invoice records in their native workspaces.
            </p>
            <button type="button" aria-expanded={showFinanceTotals} className="field-button secondary mt-2 px-3" onClick={() => setShowFinanceTotals((current) => !current)}>
              {showFinanceTotals ? "Hide financial totals" : "Show financial totals"}
            </button>
          </div>

          <div className="grid flex-1 gap-3 sm:grid-cols-2">
            {/* Financial Review & Payroll */}
            <div className="flex flex-col justify-between rounded-xl border border-border bg-slate-50/70 p-3.5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-brand-700">
                    <DollarSign className="h-4 w-4" />
                    Finance &amp; Payroll
                  </span>
                  {financeOverview && financeOverview.pendingReviewCount > 0 ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                      {financeOverview.pendingReviewCount} to review
                    </span>
                  ) : null}
                </div>
                {!showFinanceTotals ? null : financeOverview === undefined ? (
                  <div className="mt-3 space-y-2">
                    <div className="skeleton h-6 w-28 rounded" />
                    <div className="skeleton h-4 w-36 rounded" />
                  </div>
                ) : (
                  <dl className="mt-3 space-y-1.5 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-slate-500">Pending review</dt>
                      <dd className="font-bold text-slate-900">
                        {formatCurrency(financeOverview.pendingReviewRevenue)}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-slate-500">Realized revenue</dt>
                      <dd className="font-semibold text-slate-800">
                        {formatCurrency(financeOverview.realizedRevenue)}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-slate-500">Approved payroll</dt>
                      <dd className="font-semibold text-slate-800">
                        {formatCurrency(financeOverview.approvedPayroll)}
                      </dd>
                    </div>
                  </dl>
                )}
                <p className="mt-2.5 text-[11px] text-slate-500">
                  Approve completed job financials and review payroll summaries. Approved payroll is approved for payroll, not a payout record.
                </p>
              </div>
              <Link
                className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-800"
                to="/finance"
              >
                Open Finance &amp; Payroll <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {/* Invoices & Billing */}
            <div className="flex flex-col justify-between rounded-xl border border-border bg-slate-50/70 p-3.5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-brand-700">
                    <ReceiptText className="h-4 w-4" />
                    Invoices
                  </span>
                  {invoiceSummary && invoiceSummary.overdueCount > 0 ? (
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                      {invoiceSummary.overdueCount} overdue
                    </span>
                  ) : null}
                </div>
                {!showFinanceTotals ? null : invoiceSummary === undefined ? (
                  <div className="mt-3 space-y-2">
                    <div className="skeleton h-6 w-28 rounded" />
                    <div className="skeleton h-4 w-36 rounded" />
                  </div>
                ) : (
                  <dl className="mt-3 space-y-1.5 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-slate-500">
                        Open ({invoiceSummary.openCount})
                      </dt>
                      <dd className="font-bold text-slate-900">
                        {formatCurrency(invoiceSummary.outstandingAmount)}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-slate-500">Drafts</dt>
                      <dd className="font-semibold text-slate-800">
                        {invoiceSummary.draftCount}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-slate-500">Recorded paid (mo)</dt>
                      <dd className="font-semibold text-emerald-700">
                        {formatCurrency(invoiceSummary.paidThisMonthAmount)}
                      </dd>
                    </div>
                  </dl>
                )}
                <p className="mt-2.5 text-[11px] text-slate-500">
                  Open means issued and awaiting payment. Payments apply to the linked invoice, which may cover several jobs. Nothing is emailed from here.
                </p>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Link
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-800"
                  to="/invoices"
                >
                  Manage Invoices <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <Link
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-brand-700"
                  to="/invoices/new"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  New Draft
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Consolidated Properties & Setup Shortcuts (non-duplicative) */}
      <section aria-label="Properties and setup">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-[0.16em] text-slate-500">
            Properties &amp; Setup
          </h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <QuickAction
            icon={<Building2 className="h-5 w-5" />}
            label="Properties & Service Plans"
            description={`${adminStats?.activeProperties ?? "..."} active properties · Access notes, plans & overrides`}
            to="/admin/properties"
          />
          <QuickAction
            icon={<LayoutTemplate className="h-5 w-5" />}
            label="Checklist Templates"
            description="Edit room checklists, tasks, and photo requirements"
            to="/admin/templates"
          />
          <QuickAction
            icon={<ClipboardList className="h-5 w-5" />}
            label="New Manual Checklist"
            description="Start an ad-hoc cleaning or inspection checklist"
            to="/checklists/new"
          />
        </div>
      </section>
    </div>
  );
}

export function DashboardPage() {
  const { user, isAdmin, isCleaner, isInspector } = useCurrentUser();
  const isOnline = useNetworkStatus();
  const { items } = useOutboxItems({ includeResolved: true });

  const active = useQuery(api.inspections.listActive) as ActiveInspection[] | undefined;
  const mine = useQuery(
    api.propertyAssignments.listMine,
    isAdmin ? "skip" : undefined
  ) as AssignedProperty[] | undefined;
  const jobs = useQuery(
    api.jobs.listMyUpcoming,
    isAdmin
      ? "skip"
      : {
          from: startOfToday() - 7 * DAY_MS,
          to: startOfToday() + 14 * DAY_MS,
        }
  ) as ScheduleJob[] | undefined;

  if (isAdmin) {
    return <AdminTodayDashboard active={active} />;
  }

  const todayJobs = (jobs ?? []).filter(
    (job) => job.scheduledStart >= startOfToday() && job.scheduledStart <= endOfToday()
  );
  const nextChecklistJobs = (jobs ?? [])
    .filter((job) => job.checklistType !== null && job.status !== "COMPLETED" && job.status !== "CANCELLED")
    .sort((left, right) => {
      const rankDelta = workerChecklistRank(left) - workerChecklistRank(right);
      return rankDelta !== 0 ? rankDelta : left.scheduledStart - right.scheduledStart;
    })
    .slice(0, 3);
  const nextJob = nextChecklistJobs[0] ?? null;

  const copy = isCleaner
    ? {
        heroDescription:
          "Start from your next clean, then use the schedule snapshot to see the rest of your day.",
        nextEyebrow: "Up Next",
        nextEmptyHeading: "No cleans lined up yet",
        nextEmptyDescription:
          "When your next clean is ready to start, it will show up here.",
        primaryAction: "Resume Checklist",
        secondaryAction: "Open In Schedule",
        scheduleEyebrow: "Clean Snapshot",
        scheduleSummary: `${todayJobs.length} clean${todayJobs.length === 1 ? "" : "s"} scheduled today.`,
        scheduleEmptyHeading: "No cleans today",
        scheduleEmptyDescription: "Take a breather. Your next assigned clean will show up in the schedule.",
        activeHeading: "Active Checklists",
        activeEmptyHeading: "No active checklists",
        activeEmptyDescription: "Start from My Schedule when your next clean is ready.",
        activeCta: "Open Checklist",
        nextButterflyHeading: "No cleans waiting",
      }
    : {
        heroDescription:
          "Start from your next inspection job, then use the schedule snapshot to see the rest of your jobs.",
        nextEyebrow: "Up Next",
        nextEmptyHeading: "No inspection jobs lined up yet",
        nextEmptyDescription:
          "Your next inspection job will show up here when it is ready to work.",
        primaryAction: "Resume Inspection",
        secondaryAction: "Open Job In Schedule",
        scheduleEyebrow: "Inspection Snapshot",
        scheduleSummary: `${todayJobs.length} job${todayJobs.length === 1 ? "" : "s"} scheduled today.`,
        scheduleEmptyHeading: "No inspections today",
        scheduleEmptyDescription: "You are clear for now. Check the schedule for upcoming jobs later this week.",
        activeHeading: "Active Inspections",
        activeEmptyHeading: "No active inspections",
        activeEmptyDescription: "Start from My Schedule when your next inspection job is ready.",
        activeCta: "Open Inspection",
        nextButterflyHeading: "No inspection jobs waiting",
      };

  return (
    <div className="animate-fade-in space-y-5">
      <MotivationBanner userName={user?.name} />

      <section className="grid gap-3 lg:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.95fr)]">
        <div className="rounded-2xl border border-border bg-white p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">
                {copy.nextEyebrow}
              </p>
              <h2 className="mt-1 text-xl font-bold">
                {nextJob ? nextJob.propertyName : copy.nextEmptyHeading}
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                {nextJob
                  ? `${nextJob.isBackToBack ? "B2B Turnover" : nextJob.jobType} scheduled ${formatJobWindow(nextJob)}`
                  : copy.nextEmptyDescription}
              </p>
            </div>
            <ClipboardList className="h-6 w-6 text-brand-700" />
          </div>

          {nextChecklistJobs.length === 0 ? (
            <div className="mt-4">
              <ButterflyEmptyState
                description={copy.nextEmptyDescription}
                heading={copy.nextButterflyHeading}
                eyebrow={copy.nextEyebrow}
                action={
                  <Link className="field-button primary px-5" to="/my-schedule">
                    View Schedule
                  </Link>
                }
              />
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {nextChecklistJobs.map((job, index) => {
                const level = getUrgencyLevel(job.scheduledStart);
                const label = urgencyLabelText(job.scheduledStart);
                const isFirst = index === 0;
                return (
                  <div
                    key={job._id}
                    className={`rounded-2xl border p-4 ${
                      job.isBackToBack
                        ? "b2b-card-accent border-rose-300"
                        : isFirst
                          ? `${urgencyBorderClass(job.scheduledStart) || "border-l-4 border-l-brand-500"} border-brand-300 bg-brand-50`
                          : "border-border bg-slate-50"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className={isFirst ? "text-lg font-bold" : "font-semibold"}>
                          {job.propertyName}
                          {job.isBackToBack && <span className="b2b-badge ml-2 align-middle">B2B</span>}
                        </p>
                        <p className="mt-1 text-sm text-slate-600">{formatJobWindow(job)}</p>
                        {isFirst && job.scheduledStart > Date.now() && (
                          <p className="mt-0.5 text-xs font-semibold text-brand-600">
                            Starts {formatDeadlineCountdown(job.scheduledStart)}
                          </p>
                        )}
                        {job.isBackToBack && job.arrivalDeadline && (
                          <p className="mt-0.5 text-sm font-semibold text-rose-700">
                            Guest arrival {formatDeadlineCountdown(job.arrivalDeadline)}
                          </p>
                        )}
                        <p className="mt-1 text-sm text-slate-500">{job.propertyAddress}</p>
                        {!job.linkedInspectionId && !job.canStartChecklist && job.checklistStartBlockReason ? (
                          <p className="mt-2 text-sm text-amber-700">{job.checklistStartBlockReason}</p>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {isFirst && level && label && (
                          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${urgencyLabelTone(level)}`}>
                            {label}
                          </span>
                        )}
                        <span className="rounded-full border border-border bg-white px-3 py-1 text-xs font-semibold text-slate-700">
                          {job.linkedInspectionId ? "Resume Ready" : job.canStartChecklist ? "Start Ready" : "Not Ready"}
                        </span>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {job.linkedInspectionId ? (
                        <Link
                          className={`field-button ${isFirst ? "go min-h-[52px] px-6 text-base" : "primary px-4"}`}
                          to={`/checklists/${job.linkedInspectionId}`}
                        >
                          {copy.primaryAction}
                        </Link>
                      ) : (
                        <Link
                          className={`field-button ${isFirst ? "go min-h-[52px] px-6 text-base" : "primary px-4"}`}
                          to="/my-schedule"
                        >
                          {copy.secondaryAction}
                        </Link>
                      )}
                      <Link className="field-button secondary px-4" to="/my-schedule">
                        View Schedule
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-border bg-white p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">
                {copy.scheduleEyebrow}
              </p>
              <h2 className="mt-1 text-xl font-bold">Today</h2>
              <p className="mt-2 text-sm text-slate-600">{copy.scheduleSummary}</p>
            </div>
            <CalendarDays className="h-6 w-6 text-brand-700" />
          </div>

          {jobs === undefined ? (
            <div className="mt-4 space-y-3">
              <div className="skeleton h-16 rounded-xl" />
              <div className="skeleton h-16 rounded-xl" />
              <div className="skeleton h-16 rounded-xl" />
            </div>
          ) : todayJobs.length === 0 ? (
            <div className="mt-4">
              <ButterflyEmptyState
                animated
                description={copy.scheduleEmptyDescription}
                heading={copy.scheduleEmptyHeading}
                eyebrow={copy.scheduleEyebrow}
                action={
                  <Link className="field-button secondary px-5" to="/my-schedule">
                    View Full Schedule
                  </Link>
                }
              />
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {todayJobs.slice(0, 3).map((job) => (
                <div
                  key={job._id}
                  className={`rounded-2xl border border-border p-3 ${
                    job.isBackToBack ? "b2b-card-accent" : "bg-slate-50"
                  }`}
                >
                  <div className="flex items-center gap-2 text-sm text-slate-600">
                    <Clock3 className="h-4 w-4" />
                    <span>{formatJobWindow(job)}</span>
                  </div>
                  <p className="mt-2 font-semibold">
                    {job.propertyName}
                    {job.isBackToBack && <span className="b2b-badge ml-2">B2B</span>}
                  </p>
                  <div className="mt-1 flex items-center gap-2 text-sm text-slate-500">
                    <MapPin className="h-4 w-4" />
                    <span>{job.propertyAddress}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          <Link className="field-button secondary mt-4 w-full px-4" to="/my-schedule">
            View Full Schedule
          </Link>
        </div>
      </section>

      {!isOnline ? (
        <OfflineQueuePanel
          description="Field actions queue locally and replay when the device reconnects."
          items={items}
          title="Offline Outbox"
        />
      ) : null}

      <section className="rounded-2xl border border-border bg-white p-4">
        <h2 className="mb-2 text-lg font-bold">{copy.activeHeading}</h2>
        {active === undefined ? (
          <div className="space-y-3">
            <div className="skeleton h-16 rounded-xl" />
            <div className="skeleton h-16 rounded-xl" />
          </div>
        ) : active.length === 0 ? (
          <ButterflyEmptyState
            description={copy.activeEmptyDescription}
            heading={copy.activeEmptyHeading}
            eyebrow={copy.activeHeading}
            action={
              <Link className="field-button primary px-5" to="/my-schedule">
                Go To My Schedule
              </Link>
            }
          />
        ) : (
          <div className="space-y-2">
            {active.map((inspection) => (
              <Link
                key={inspection._id}
                className="block rounded-xl border border-border p-3 transition hover:border-brand-400"
                to={`/checklists/${inspection._id}`}
              >
                <p className="font-semibold">{inspection.propertyName}</p>
                <p className="text-sm text-slate-500">
                  {inspection.type} | {inspection.status}
                </p>
                <span className="mt-2 inline-flex rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
                  {copy.activeCta}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {isInspector ? (
        <section className="rounded-2xl border border-border bg-white p-4">
          <h2 className="mb-2 text-lg font-bold">Assigned Properties</h2>
          {mine === undefined ? (
            <div className="space-y-3">
              <div className="skeleton h-16 rounded-xl" />
              <div className="skeleton h-16 rounded-xl" />
            </div>
          ) : mine.length === 0 ? (
            <EmptyState
              icon={<Building2 className="h-8 w-8" />}
              heading="No properties assigned yet"
              description="An admin needs to assign you to one or more properties before they appear here."
            />
          ) : (
            <div className="space-y-2">
              {mine.slice(0, 4).map((assignment) => (
                <div key={assignment._id} className="rounded-xl border border-border p-3">
                  <p className="font-semibold">{assignment.property?.name ?? "Unknown property"}</p>
                  <p className="text-sm text-slate-500">{assignment.property?.address ?? ""}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}

function QuickAction({
  icon,
  label,
  description,
  to,
}: {
  icon: ReactNode;
  label: string;
  description: string;
  to: string;
}) {
  return (
    <Link
      className="group flex items-start gap-3 rounded-2xl border border-border bg-white p-4 transition-colors motion-reduce:transition-none hover:border-brand-300 hover:shadow-sm"
      to={to}
    >
      <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 transition-colors motion-reduce:transition-none group-hover:bg-brand-100">
        {icon}
      </div>
      <div>
        <p className="font-semibold">{label}</p>
        <p className="text-xs text-slate-500">{description}</p>
      </div>
    </Link>
  );
}




