import { Link } from "react-router-dom";
import { type KeyboardEvent, type ReactNode, useMemo, useRef, useState } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import toast from "react-hot-toast";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock3,
  DollarSign,
  Eye,
  EyeOff,
  FilePlus2,
  Images,
  Inbox,
  LayoutTemplate,
  MapPin,
  Plus,
  ReceiptText,
  Sparkles,
  Timer,
  UserRound,
  Users,
} from "lucide-react";
import { ButterflyEmptyState } from "@/components/ButterflyEmptyState";
import { EmptyState } from "@/components/EmptyState";
import { MotivationBanner } from "@/components/MotivationBanner";
import { OfflineQueuePanel } from "@/components/OfflineQueuePanel";
import { statusTone } from "@/lib/statusColors";
import { getTimeGreeting } from "@/lib/motivation";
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

type PulseFilter = "ALL" | "HOLDER" | "NEEDS_DISPATCH" | "ACTIVE" | "COMPLETED";

type WorkOrderTodayRow = { id: string; state: "pending" | "approved" | "stale" | "review" | "ignored" };
type GmailStatusSummary = { configured: boolean; mailboxLabel: string; defaultAssigneeName: string | null };

const DEFAULT_HOLDER = "Victoria";

function isActiveDispatchJob(job: Pick<AdminDispatchJob, "status">) {
  return job.status !== "CANCELLED";
}

function isOpenWork(job: Pick<AdminDispatchJob, "status">) {
  return job.status === "SCHEDULED" || job.status === "BLOCKED";
}

function eligibleRoleForJob(job: Pick<AdminDispatchJob, "checklistType" | "jobType">): StaffUser["role"] | null {
  if (job.checklistType === "INSPECTION" || job.jobType === "INSPECTION") return "INSPECTOR";
  if (job.checklistType === "CLEANING") return "CLEANER";
  return null;
}

function formatTime(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function initials(name: string) {
  return name
    .split(" ")
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function B2BCountdown({ job }: { job: Pick<AdminDispatchJob, "isBackToBack" | "arrivalDeadline" | "status"> }) {
  if (!job.isBackToBack || !job.arrivalDeadline || job.status === "COMPLETED") return null;
  const late = job.arrivalDeadline < Date.now();
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${
        late ? "border-rose-300 bg-rose-600 text-white" : "border-rose-200 bg-rose-50 text-rose-700"
      }`}
    >
      <Timer className="h-3 w-3" aria-hidden />
      Guests {formatTime(job.arrivalDeadline)} · {formatDeadlineCountdown(job.arrivalDeadline)}
    </span>
  );
}

function InlineAssign({
  job,
  staff,
}: {
  job: AdminDispatchJob;
  staff: StaffUser[] | undefined;
}) {
  const reassign = useMutation(api.jobs.reassign);
  const [saving, setSaving] = useState(false);
  const ids = getJobAssigneeIds(job);
  const role = eligibleRoleForJob(job);

  if (!isOpenWork(job)) {
    return (
      <span className="truncate text-xs font-medium text-slate-600">
        {formatJobAssigneeLabel(job) || "Unassigned"}
      </span>
    );
  }

  if (ids.length > 1) {
    return (
      <Link
        className="truncate text-xs font-semibold text-brand-700 hover:underline"
        to={buildAdminJobDestination(job)}
      >
        {formatJobAssigneeLabel(job)} · edit crew
      </Link>
    );
  }

  const options = (staff ?? []).filter((member) => member.isActive && (!role || member.role === role));
  const current = ids[0] ?? "";
  const currentMissing = current && !options.some((member) => member._id === current);

  async function change(nextId: string) {
    if (nextId === current) return;
    setSaving(true);
    try {
      await reassign({ jobId: job._id, assigneeId: nextId || null });
      const name = options.find((member) => member._id === nextId)?.name;
      toast.success(name ? `${job.propertyName} assigned to ${firstName(name)}` : `${job.propertyName} is now unassigned`);
    } catch (error) {
      const message = error instanceof Error ? error.message.replace(/^\[CONVEX[^\]]*\]\s*/i, "").replace(/^.*Uncaught Error:\s*/i, "").split("\n")[0] : "";
      toast.error(message && message.length < 160 ? message : "Could not reassign. Open the dispatch drawer to try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <label className="flex min-w-0 items-center gap-1.5">
      <span className="sr-only">Assign {job.propertyName}</span>
      <UserRound className={`h-3.5 w-3.5 shrink-0 ${current ? "text-slate-400" : "text-amber-500"}`} aria-hidden />
      <select
        className={`min-h-9 w-full min-w-0 max-w-[11rem] truncate rounded-lg border bg-white px-2 py-1 text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
          current ? "border-border text-slate-700" : "border-amber-300 bg-amber-50 text-amber-800"
        }`}
        disabled={saving || staff === undefined}
        onChange={(event) => void change(event.target.value)}
        value={current}
      >
        <option value="">{saving ? "Saving…" : "Unassigned"}</option>
        {currentMissing && <option value={current}>{job.assigneeName ?? "Current assignee"}</option>}
        {options.map((member) => (
          <option key={member._id} value={member._id}>
            {member.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function HeroChip({
  label,
  value,
  tone,
  icon,
  onClick,
  to,
  pressed,
}: {
  label: string;
  value: number | string;
  tone: string;
  icon: ReactNode;
  onClick?: () => void;
  to?: string;
  pressed?: boolean;
}) {
  const className = `group flex min-h-[64px] items-center gap-3 rounded-2xl border border-white/25 bg-white/15 px-3 py-2.5 text-left text-white backdrop-blur-sm transition-all motion-reduce:transition-none hover:-translate-y-0.5 hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
    pressed ? "bg-white/30 ring-2 ring-white/80" : ""
  }`;
  const body = (
    <>
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tone}`}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-2xl font-extrabold leading-none tabular-nums">{value}</span>
        <span className="mt-1 block truncate text-[11px] font-semibold uppercase tracking-[0.08em] text-white/85">
          {label}
        </span>
      </span>
    </>
  );
  return to ? (
    <Link className={className} to={to}>
      {body}
    </Link>
  ) : (
    <button aria-pressed={pressed} className={className} onClick={onClick} type="button">
      {body}
    </button>
  );
}

function AdminTodayDashboard({
  active,
  userName,
}: {
  active: ActiveInspection[] | undefined;
  userName?: string;
}) {
  const [todayStart] = useState(startOfToday);
  const [greeting] = useState(getTimeGreeting);
  const [operationsDay, setOperationsDay] = useState(todayStart);
  const [pulseFilter, setPulseFilter] = useState<PulseFilter>("ALL");
  const [checklistTab, setChecklistTab] = useState<ChecklistDeskTab>("completed");
  const [showFinanceTotals, setShowFinanceTotals] = useState(false);
  const completedTabRef = useRef<HTMLButtonElement>(null);
  const activeTabRef = useRef<HTMLButtonElement>(null);
  const pulseRef = useRef<HTMLElement>(null);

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
  // Same args as <WorkOrderDesk view="today" />, so Convex shares the subscription.
  const workOrderRows = useQuery(api.workOrderUpdates.list, { view: "today" }) as
    | WorkOrderTodayRow[]
    | undefined;
  const gmailStatus = useQuery(api.workOrderUpdates.gmailStatus, {}) as GmailStatusSummary | undefined;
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
  // Cancelled jobs never count toward Today: schedule counts, attention, strip, and lists all exclude them.
  const weekJobs = (adminDispatch ?? [])
    .filter(isActiveDispatchJob)
    .sort((left, right) => left.scheduledStart - right.scheduledStart);
  const todayJobs = weekJobs.filter((job) => sameLocalDay(job.scheduledStart, todayStart));
  const dayJobs = weekJobs.filter((job) => sameLocalDay(job.scheduledStart, operationsDay));
  const operationsIsToday = sameLocalDay(operationsDay, todayStart);

  const activeStaff = (allStaff ?? []).filter((member) => member.isActive);
  const holderName = gmailStatus?.defaultAssigneeName?.trim() || DEFAULT_HOLDER;
  const holderFirst = firstName(holderName);
  const holderStaff =
    activeStaff.find((member) => member.name.toLowerCase() === holderName.toLowerCase()) ??
    activeStaff.find((member) => firstName(member.name).toLowerCase() === holderFirst.toLowerCase());
  function isHeldByHolder(job: AdminDispatchJob) {
    const ids = getJobAssigneeIds(job);
    if (holderStaff) return ids.includes(holderStaff._id);
    const names = job.assigneeNames?.length ? job.assigneeNames : job.assigneeName ? [job.assigneeName] : [];
    return names.some((name) => firstName(name).toLowerCase() === holderFirst.toLowerCase());
  }

  const holderQueue = weekJobs.filter((job) => isOpenWork(job) && isHeldByHolder(job));
  const unassignedToday = todayJobs.filter(isUnassignedActiveJob);
  const blockedToday = todayJobs.filter((job) => job.status === "BLOCKED");
  const inProgressToday = todayJobs.filter((job) => job.status === "IN_PROGRESS");
  const b2bUrgentToday = todayJobs.filter(
    (job) => job.isBackToBack && job.status !== "COMPLETED" && !isUnassignedActiveJob(job)
  );
  const needsAttention = [
    ...unassignedToday,
    ...blockedToday.filter((job) => getJobAssigneeIds(job).length > 0),
  ];
  const urgentTodayCount = new Set([...needsAttention, ...b2bUrgentToday].map((job) => job._id)).size;
  const decisionsCount = workOrderRows?.filter((row) => row.state === "pending").length;

  const scopeJobs = pulseFilter === "HOLDER" ? holderQueue : dayJobs;
  const filteredJobs = scopeJobs.filter((job) => {
    if (pulseFilter === "NEEDS_DISPATCH") return isJobNeedingDispatch(job);
    if (pulseFilter === "ACTIVE") return job.status === "IN_PROGRESS";
    if (pulseFilter === "COMPLETED") return job.status === "COMPLETED";
    return true;
  });
  const tabCounts: Record<PulseFilter, number> = {
    ALL: dayJobs.length,
    HOLDER: holderQueue.length,
    NEEDS_DISPATCH: dayJobs.filter(isJobNeedingDispatch).length,
    ACTIVE: dayJobs.filter((job) => job.status === "IN_PROGRESS").length,
    COMPLETED: dayJobs.filter((job) => job.status === "COMPLETED").length,
  };

  const staffWithCounts = activeStaff
    .map((member) => {
      const memberJobs = dayJobs.filter((job) => getJobAssigneeIds(job).includes(member._id));
      return {
        ...member,
        dayJobCount: memberJobs.length,
        inProgressCount: memberJobs.filter((job) => job.status === "IN_PROGRESS").length,
      };
    })
    .sort((left, right) => right.dayJobCount - left.dayJobCount);

  const weekDays = Array.from({ length: 7 }, (_, index) => {
    const date = startOfLocalDay(addLocalDays(todayDate, index));
    const jobsForDay = weekJobs.filter((job) => sameLocalDay(job.scheduledStart, date.getTime()));
    return {
      date,
      jobs: jobsForDay,
      unassigned: jobsForDay.filter(isUnassignedActiveJob).length,
      held: jobsForDay.filter((job) => isOpenWork(job) && isHeldByHolder(job)).length,
      b2b: jobsForDay.filter((job) => job.isBackToBack).length,
    };
  });
  const maxJobsInDay = Math.max(1, ...weekDays.map((day) => day.jobs.length));

  const activeInspectionCount = (active ?? []).filter((item) => item.type === "INSPECTION").length;
  const selectedDayIso = formatLocalIsoDate(operationsDay);
  const selectedDayLabel = operationsIsToday
    ? "Today"
    : new Date(operationsDay).toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
      });
  const awaitingFinance = recentCompleted.filter((item) => !item.financialApproved).length;

  function focusPulse(filter: PulseFilter, day: number = todayStart) {
    setOperationsDay(day);
    setPulseFilter(filter);
    pulseRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const pulseTabs: { id: PulseFilter; label: string }[] = [
    { id: "ALL", label: "All Active" },
    { id: "HOLDER", label: `${holderFirst} Queue` },
    { id: "NEEDS_DISPATCH", label: "Needs Dispatch" },
    { id: "ACTIVE", label: "In Progress" },
    { id: "COMPLETED", label: "Completed" },
  ];

  const quickActions: { label: string; to: string; icon: ReactNode; primary?: boolean }[] = [
    { label: "Dispatch / Schedule", to: "/schedule", icon: <Plus className="h-4 w-4" aria-hidden />, primary: true },
    { label: "Inbox", to: "/admin/inbox", icon: <Inbox className="h-4 w-4" aria-hidden /> },
    { label: "Approve Checklists", to: "/history", icon: <ClipboardCheck className="h-4 w-4" aria-hidden /> },
    { label: "Invoices", to: "/invoices", icon: <ReceiptText className="h-4 w-4" aria-hidden /> },
    { label: "Finance", to: "/finance", icon: <DollarSign className="h-4 w-4" aria-hidden /> },
    { label: "Properties", to: "/admin/properties", icon: <Building2 className="h-4 w-4" aria-hidden /> },
  ];

  return (
    <div className="animate-fade-in space-y-6">
      {/* ── Command Hero ── */}
      <section
        aria-label="Command center"
        className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-700 via-brand-600 to-cyan-600 p-5 text-white shadow-lg sm:p-6"
      >
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-cyan-300/30 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-24 left-10 h-56 w-56 rounded-full bg-pink-300/30 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-white/80">Dazzle Divas · Command Center</p>
            <h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">
              {greeting}
              {userName ? `, ${firstName(userName)}` : ""}
            </h1>
            <p className="mt-1 text-sm text-white/85">
              {todayDate.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })} ·{" "}
              {adminDispatch === undefined
                ? "loading today's schedule…"
                : `${todayJobs.length} job${todayJobs.length === 1 ? "" : "s"} on today's schedule`}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white/90 ring-1 ring-white/25">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-300 motion-reduce:animate-none" aria-hidden />
            Live
          </span>
        </div>

        <div className="relative mt-5 grid grid-cols-2 gap-2 lg:grid-cols-4">
          <HeroChip
            icon={<Sparkles className="h-4 w-4" aria-hidden />}
            label="Actionable Decisions"
            tone="bg-white text-brand-700"
            to="/admin/inbox"
            value={decisionsCount ?? "…"}
          />
          <HeroChip
            icon={<UserRound className="h-4 w-4" aria-hidden />}
            label={`Held by ${holderFirst}`}
            onClick={() => focusPulse("HOLDER")}
            pressed={pulseFilter === "HOLDER"}
            tone="bg-cyan-100 text-cyan-800"
            value={adminDispatch === undefined ? "…" : holderQueue.length}
          />
          <HeroChip
            icon={<AlertTriangle className="h-4 w-4" aria-hidden />}
            label="Unassigned / B2B Urgent"
            onClick={() => focusPulse("NEEDS_DISPATCH")}
            pressed={operationsIsToday && pulseFilter === "NEEDS_DISPATCH"}
            tone="bg-amber-100 text-amber-800"
            value={adminDispatch === undefined ? "…" : urgentTodayCount}
          />
          <HeroChip
            icon={<Activity className="h-4 w-4" aria-hidden />}
            label="In Progress Now"
            onClick={() => focusPulse("ACTIVE")}
            pressed={operationsIsToday && pulseFilter === "ACTIVE"}
            tone="bg-emerald-100 text-emerald-800"
            value={adminDispatch === undefined ? "…" : inProgressToday.length}
          />
        </div>

        <nav aria-label="Quick actions" className="relative mt-4 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
          {quickActions.map((action) => (
            <Link
              key={action.to}
              className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-bold shadow-sm transition-all motion-reduce:transition-none hover:-translate-y-0.5 active:translate-y-0 ${
                action.primary
                  ? "bg-white text-brand-700 hover:bg-brand-50"
                  : "bg-white/15 text-white ring-1 ring-white/30 hover:bg-white/25"
              }`}
              to={action.to}
            >
              {action.icon}
              {action.label}
            </Link>
          ))}
        </nav>
      </section>

      {/* ── 1st priority: Actionable steps ── */}
      <WorkOrderDesk view="today" />

      {/* ── 2nd priority: 7-day schedule & dispatch pulse ── */}
      <section
        ref={pulseRef}
        aria-label="Schedule and dispatch pulse"
        className="scroll-mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(280px,0.9fr)]"
      >
        <div className="overflow-hidden rounded-2xl border border-border bg-white p-3 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-700">2nd priority · Dispatch pulse</p>
              <h2 className="mt-0.5 text-xl font-bold">
                {pulseFilter === "HOLDER"
                  ? `${holderFirst}'s queue · next 7 days`
                  : operationsIsToday
                    ? "Today's schedule"
                    : `Schedule · ${selectedDayLabel}`}
              </h2>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              {(!operationsIsToday || pulseFilter !== "ALL") && (
                <button
                  className="min-h-10 text-xs font-semibold text-slate-600 transition-colors motion-reduce:transition-none hover:text-brand-700"
                  onClick={() => {
                    setOperationsDay(todayStart);
                    setPulseFilter("ALL");
                  }}
                  type="button"
                >
                  Reset to Today
                </button>
              )}
              <Link
                className="inline-flex min-h-10 items-center gap-1 whitespace-nowrap text-xs font-bold text-brand-700 hover:text-brand-800"
                to={`/schedule?on=${selectedDayIso}`}
              >
                Open dispatch board <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </div>
          </div>

          {/* 7-day strip */}
          <div className="mt-4">
            {adminDispatch === undefined ? (
              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: 7 }).map((_, index) => (
                  <div key={index} className="skeleton h-24 rounded-xl" />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5" role="group" aria-label="7-day schedule selector">
                {weekDays.map(({ date, jobs: jobsForDay, unassigned, held, b2b }) => {
                  const dayMs = date.getTime();
                  const isToday = sameLocalDay(dayMs, todayStart);
                  const isSelected = pulseFilter !== "HOLDER" && sameLocalDay(dayMs, operationsDay);
                  const barHeight = Math.max(6, Math.round((jobsForDay.length / maxJobsInDay) * 40));
                  return (
                    <button
                      key={formatLocalIsoDate(dayMs)}
                      aria-label={`Show ${date.toLocaleDateString()} (${jobsForDay.length} active jobs${unassigned ? `, ${unassigned} unassigned` : ""})`}
                      aria-pressed={isSelected}
                      className={`flex flex-col items-center rounded-xl px-0.5 py-2 text-center transition-all motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                        isSelected
                          ? "bg-gradient-to-b from-brand-50 to-white shadow-sm ring-2 ring-brand-400"
                          : "bg-slate-50 hover:bg-brand-50/60"
                      }`}
                      onClick={() => {
                        setOperationsDay(dayMs);
                        setPulseFilter("ALL");
                      }}
                      type="button"
                    >
                      <span
                        className={`text-[10px] font-bold uppercase tracking-[0.08em] ${
                          isToday ? "text-brand-700" : "text-slate-500"
                        }`}
                      >
                        {isToday ? "Today" : date.toLocaleDateString(undefined, { weekday: "short" })}
                      </span>
                      <span className="mt-1.5 flex h-10 items-end justify-center">
                        <span
                          className={`w-5 rounded-t-md transition-all motion-reduce:transition-none sm:w-7 ${
                            unassigned > 0
                              ? "bg-gradient-to-t from-amber-500 to-amber-300"
                              : isSelected
                                ? "bg-gradient-to-t from-brand-600 to-brand-400"
                                : "bg-gradient-to-t from-brand-300 to-cyan-200"
                          }`}
                          style={{ height: `${barHeight}px` }}
                        />
                      </span>
                      <span className={`mt-1 text-sm font-extrabold tabular-nums ${isSelected || isToday ? "text-brand-700" : "text-slate-800"}`}>
                        {jobsForDay.length}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                      </span>
                      <span className="mt-1 flex h-2 items-center gap-0.5" aria-hidden>
                        {unassigned > 0 && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
                        {held > 0 && <span className="h-1.5 w-1.5 rounded-full bg-cyan-500" />}
                        {b2b > 0 && <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" />Unassigned</span>
              <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-cyan-500" />Held by {holderFirst}</span>
              <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-rose-500" />B2B turnover</span>
            </p>
          </div>

          {/* Filter tabs */}
          <div aria-label="Filter schedule" className="mt-4 flex gap-1.5 overflow-x-auto pb-1" role="group">
            {pulseTabs.map((tab) => {
              const selected = pulseFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  aria-pressed={selected}
                  className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                    selected
                      ? tab.id === "HOLDER"
                        ? "bg-cyan-600 text-white"
                        : "bg-brand-700 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-brand-50 hover:text-brand-700"
                  }`}
                  onClick={() => setPulseFilter(tab.id)}
                  type="button"
                >
                  {tab.label}
                  <span className={`rounded-full px-1.5 text-[10px] tabular-nums ${selected ? "bg-white/25" : "bg-white text-slate-500"}`}>
                    {tabCounts[tab.id]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Needs attention callout (today only) */}
          {operationsIsToday && pulseFilter === "ALL" && needsAttention.length > 0 && (
            <button
              className="mt-3 flex w-full items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-left text-sm font-semibold text-amber-900 transition-colors motion-reduce:transition-none hover:bg-amber-100"
              onClick={() => setPulseFilter("NEEDS_DISPATCH")}
              type="button"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden />
              Needs attention: {unassignedToday.length} unassigned
              {blockedToday.length > 0 ? ` · ${blockedToday.length} blocked` : ""} — assign below
              <ArrowRight className="ml-auto h-4 w-4 shrink-0" aria-hidden />
            </button>
          )}

          {/* Job cards */}
          <div className="mt-3">
            {adminDispatch === undefined ? (
              <div className="space-y-2">
                <div className="skeleton h-20 rounded-xl" />
                <div className="skeleton h-20 rounded-xl" />
                <div className="skeleton h-20 rounded-xl" />
              </div>
            ) : scopeJobs.length === 0 ? (
              <EmptyState
                icon={<CalendarDays className="h-8 w-8" />}
                heading={
                  pulseFilter === "HOLDER"
                    ? `Nothing held by ${holderFirst}`
                    : operationsIsToday
                      ? "No jobs scheduled today"
                      : "No jobs scheduled this day"
                }
                description={
                  pulseFilter === "HOLDER"
                    ? "Every incoming clean in the next 7 days has a cleaner."
                    : "Schedule jobs on the dispatch board, or choose another day above."
                }
              />
            ) : filteredJobs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-slate-600">
                <p>No jobs match this filter on {selectedDayLabel}.</p>
                <button
                  className="mt-2 min-h-10 text-xs font-semibold text-brand-700 hover:underline"
                  onClick={() => setPulseFilter("ALL")}
                  type="button"
                >
                  Show all {dayJobs.length} jobs
                </button>
              </div>
            ) : (
              <ul className="space-y-2">
                {filteredJobs.map((job) => {
                  const unassigned = isUnassignedActiveJob(job);
                  const held = isOpenWork(job) && isHeldByHolder(job);
                  const showDate = pulseFilter === "HOLDER" || !sameLocalDay(job.scheduledStart, todayStart);
                  return (
                    <li
                      key={job._id}
                      className={`animate-fade-in rounded-xl border p-3 transition-colors motion-reduce:transition-none hover:border-brand-300 ${
                        job.isBackToBack ? "b2b-card-accent border-rose-200" : unassigned ? "border-amber-300 bg-amber-50/40" : "border-border"
                      } ${!job.isBackToBack ? urgencyBorderClass(job.scheduledStart) : ""}`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="w-14 shrink-0 text-center">
                          <p className="text-sm font-extrabold text-slate-900">{formatTime(job.scheduledStart)}</p>
                          {showDate && (
                            <p className="text-[10px] font-semibold uppercase text-slate-500">
                              {new Date(job.scheduledStart).toLocaleDateString(undefined, { weekday: "short", day: "numeric" })}
                            </p>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              className="truncate text-sm font-bold text-slate-900 hover:text-brand-700"
                              to={buildAdminJobDestination(job)}
                            >
                              {job.propertyName}
                            </Link>
                            {job.isBackToBack && <span className="b2b-badge">B2B</span>}
                            {held && (
                              <span className="rounded-full border border-cyan-200 bg-cyan-50 px-2 py-0.5 text-[10px] font-bold text-cyan-800">
                                Held by {holderFirst}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-xs text-slate-500">
                            {job.isBackToBack ? "B2B Turnover" : job.jobType.replace("_", " ").toLowerCase()} · {job.propertyAddress}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <InlineAssign job={job} staff={allStaff} />
                            <B2BCountdown job={job} />
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          {unassigned ? (
                            <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              UNASSIGNED
                            </span>
                          ) : (
                            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusTone(job.status)}`}>
                              {job.status.replace("_", " ")}
                            </span>
                          )}
                          <Link
                            className="inline-flex min-h-8 items-center gap-0.5 text-[11px] font-bold text-brand-700 hover:text-brand-800"
                            to={buildAdminJobDestination(job)}
                          >
                            {getAdminJobActionLabel(job)}
                            <ArrowRight className="h-3 w-3" aria-hidden />
                          </Link>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Team pulse */}
        <aside aria-label="Team pulse" className="overflow-hidden rounded-2xl border border-border bg-white p-3 shadow-sm sm:p-5">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-lg font-bold">Team Pulse</h2>
              <p className="text-xs text-slate-500">Assignments for {selectedDayLabel}</p>
            </div>
            <Link className="inline-flex min-h-10 shrink-0 items-center whitespace-nowrap text-xs font-bold text-brand-700 hover:text-brand-800" to="/admin">
              Manage staff &rarr;
            </Link>
          </div>
          <div className="mb-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-brand-50 p-2">
              <p className="text-lg font-extrabold tabular-nums text-brand-700">{activeStaff.length}</p>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-brand-700/80">Staff</p>
            </div>
            <Link className="rounded-xl bg-cyan-50 p-2 hover:bg-cyan-100" to="/checklists/active">
              <p className="text-lg font-extrabold tabular-nums text-cyan-700">{activeInspectionCount}</p>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-cyan-700/80">Inspections</p>
            </Link>
            <Link className="rounded-xl bg-slate-100 p-2 hover:bg-slate-200" to="/admin/properties">
              <p className="text-lg font-extrabold tabular-nums text-slate-700">{adminStats?.activeProperties ?? "…"}</p>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Properties</p>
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
            <ul className="space-y-1.5">
              {staffWithCounts.map((member) => {
                const isHolder = holderStaff?._id === member._id;
                const load = Math.min(100, member.dayJobCount * 25);
                return (
                  <li key={member._id} className={`rounded-xl border p-2.5 ${isHolder ? "border-cyan-200 bg-cyan-50/40" : "border-border"}`}>
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${
                          member.role === "CLEANER" ? "bg-gradient-to-br from-brand-500 to-brand-600" : "bg-gradient-to-br from-accent-400 to-accent-500"
                        }`}
                      >
                        {initials(member.name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">
                          {member.name}
                          {isHolder && <span className="ml-1.5 text-[10px] font-bold uppercase text-cyan-700">Intake holder</span>}
                        </p>
                        <p className="text-[11px] text-slate-500">{member.role === "CLEANER" ? "Cleaner" : "Inspector"}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        {member.dayJobCount === 0 ? (
                          <span className="text-xs text-slate-400">open</span>
                        ) : (
                          <>
                            <p className="text-sm font-bold tabular-nums text-slate-900">
                              {member.dayJobCount} job{member.dayJobCount === 1 ? "" : "s"}
                            </p>
                            {member.inProgressCount > 0 && (
                              <p className="text-[11px] font-semibold text-emerald-600">{member.inProgressCount} active</p>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                    {member.dayJobCount > 0 && (
                      <div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                        <div className="h-full rounded-full bg-gradient-to-r from-brand-400 to-cyan-400" style={{ width: `${load}%` }} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </aside>
      </section>

      {/* ── 3rd priority: back-office bento ── */}
      <section aria-label="Back office" className="space-y-3">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-700">3rd priority · Back office</p>
        <div className="grid gap-4 xl:grid-cols-2">
          {/* Checklists */}
          <div className="rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold">Checklists &amp; Photo Review</h2>
                <p className="text-xs text-slate-500">
                  {awaitingFinance > 0
                    ? `${awaitingFinance} recent checklist${awaitingFinance === 1 ? "" : "s"} awaiting finance approval.`
                    : "Review finished rooms, export photos, or follow running checklists."}
                </p>
              </div>
              <Link
                className="inline-flex min-h-10 items-center whitespace-nowrap text-xs font-bold text-brand-700 hover:text-brand-800"
                to={checklistTab === "completed" ? "/history" : "/checklists/active"}
              >
                {checklistTab === "completed" ? "All completed" : "All active"} &rarr;
              </Link>
            </div>

            <div aria-label="Checklist desk view" className="mt-3 inline-flex rounded-xl bg-slate-100 p-1" role="tablist">
              <button
                ref={completedTabRef}
                aria-controls="admin-today-checklists-panel"
                aria-selected={checklistTab === "completed"}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                  checklistTab === "completed" ? "bg-white text-brand-700 shadow-sm" : "text-slate-600 hover:text-slate-900"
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
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                  checklistTab === "active" ? "bg-white text-brand-700 shadow-sm" : "text-slate-600 hover:text-slate-900"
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
                    (active?.length ?? 0) > 0 ? "bg-emerald-50 text-emerald-700" : "bg-slate-200 text-slate-600"
                  }`}
                >
                  {active?.length ?? "..."}
                </span>
              </button>
            </div>

            <div
              aria-labelledby={checklistTab === "completed" ? "admin-today-tab-completed" : "admin-today-tab-active"}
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
                          className="flex items-center justify-between gap-3 rounded-xl border border-border p-3 transition-colors motion-reduce:transition-none hover:border-brand-300 hover:bg-brand-50/30"
                          to={`/checklists/${item._id}`}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">{item.propertyName}</p>
                            <p className="mt-0.5 truncate text-xs text-slate-500">
                              {item.type} · {formatCompletedWhen(completedAt, todayStart)} · {cleanerLabel}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <div className="flex flex-wrap justify-end gap-1">
                              {(item.issueCount ?? 0) > 0 ? (
                                <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                                  {item.issueCount} issue{item.issueCount === 1 ? "" : "s"}
                                </span>
                              ) : (
                                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                  No issues
                                </span>
                              )}
                              {item.financialApproved ? (
                                <span className="rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                  Finance approved
                                </span>
                              ) : (
                                <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                  Awaiting approval
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] font-semibold text-brand-700">Review &amp; photos</span>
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
                      <span className="shrink-0 text-xs font-semibold text-brand-700">Open &rarr;</span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Finance & invoices */}
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-3 rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold">Finance &amp; Receivables</h2>
                  <p className="text-xs text-slate-500">Totals stay hidden until you ask for them.</p>
                </div>
                <button
                  aria-expanded={showFinanceTotals}
                  className="field-button secondary inline-flex items-center gap-1.5 px-3 text-sm"
                  onClick={() => setShowFinanceTotals((current) => !current)}
                  type="button"
                >
                  {showFinanceTotals ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
                  {showFinanceTotals ? "Hide totals" : "Show totals"}
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {/* Finance & payroll */}
                <div className="flex flex-col justify-between rounded-xl border border-brand-100 bg-gradient-to-br from-brand-50/70 to-white p-3.5">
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
                          <dd className="text-base font-extrabold text-slate-900">{formatCurrency(financeOverview.pendingReviewRevenue)}</dd>
                        </div>
                        <div className="flex items-baseline justify-between gap-2">
                          <dt className="text-slate-500">Realized revenue</dt>
                          <dd className="font-semibold text-slate-800">{formatCurrency(financeOverview.realizedRevenue)}</dd>
                        </div>
                        <div className="flex items-baseline justify-between gap-2">
                          <dt className="text-slate-500">Approved payroll</dt>
                          <dd className="font-semibold text-slate-800">{formatCurrency(financeOverview.approvedPayroll)}</dd>
                        </div>
                      </dl>
                    )}
                    <p className="mt-2.5 text-[11px] text-slate-500">
                      Approve completed job financials and review payroll summaries. Approved payroll is approved for payroll, not a payout record.
                    </p>
                  </div>
                  <Link className="mt-3 inline-flex min-h-10 items-center gap-1 text-xs font-bold text-brand-700 hover:text-brand-800" to="/finance">
                    Open Finance &amp; Payroll <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                {/* Invoices */}
                <div className="flex flex-col justify-between rounded-xl border border-cyan-100 bg-gradient-to-br from-cyan-50/70 to-white p-3.5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-cyan-800">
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
                          <dt className="text-slate-500">Open ({invoiceSummary.openCount})</dt>
                          <dd className="text-base font-extrabold text-slate-900">{formatCurrency(invoiceSummary.outstandingAmount)}</dd>
                        </div>
                        {invoiceSummary.overdueCount > 0 && (
                          <div className="flex items-baseline justify-between gap-2">
                            <dt className="text-slate-500">Overdue ({invoiceSummary.overdueCount})</dt>
                            <dd className="font-semibold text-rose-700">{formatCurrency(invoiceSummary.overdueAmount)}</dd>
                          </div>
                        )}
                        <div className="flex items-baseline justify-between gap-2">
                          <dt className="text-slate-500">Drafts</dt>
                          <dd className="font-semibold text-slate-800">{invoiceSummary.draftCount}</dd>
                        </div>
                        <div className="flex items-baseline justify-between gap-2">
                          <dt className="text-slate-500">Recorded paid (mo)</dt>
                          <dd className="font-semibold text-emerald-700">{formatCurrency(invoiceSummary.paidThisMonthAmount)}</dd>
                        </div>
                      </dl>
                    )}
                    <p className="mt-2.5 text-[11px] text-slate-500">
                      Open means issued and awaiting payment. Payments apply to the linked invoice, which may cover several jobs. Nothing is emailed from here.
                    </p>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <Link className="inline-flex min-h-10 items-center gap-1 text-xs font-bold text-brand-700 hover:text-brand-800" to="/invoices">
                      Manage Invoices <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    <Link className="inline-flex min-h-10 items-center gap-1 text-xs font-semibold text-slate-600 hover:text-brand-700" to="/invoices/new">
                      <FilePlus2 className="h-3.5 w-3.5" />
                      New Draft
                    </Link>
                  </div>
                </div>
              </div>
            </div>

            {/* Properties & setup */}
            <div className="grid gap-3 sm:grid-cols-3">
              <QuickAction
                icon={<Building2 className="h-5 w-5" />}
                label="Properties"
                description={`${adminStats?.activeProperties ?? "…"} active · plans, access notes & overrides`}
                to="/admin/properties"
              />
              <QuickAction
                icon={<LayoutTemplate className="h-5 w-5" />}
                label="Templates"
                description="Room checklists, tasks & photo rules"
                to="/admin/templates"
              />
              <QuickAction
                icon={<ClipboardList className="h-5 w-5" />}
                label="Manual Checklist"
                description="Start an ad-hoc clean or inspection"
                to="/checklists/new"
              />
            </div>
          </div>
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
    return <AdminTodayDashboard active={active} userName={user?.name} />;
  }

  const todayJobs = (jobs ?? []).filter(
    (job) =>
      job.status !== "CANCELLED" &&
      job.scheduledStart >= startOfToday() &&
      job.scheduledStart <= endOfToday()
  );
  const todayDone = todayJobs.filter((job) => job.status === "COMPLETED").length;
  const nextChecklistJobs = (jobs ?? [])
    .filter((job) => job.checklistType !== null && job.status !== "COMPLETED" && job.status !== "CANCELLED")
    .sort((left, right) => {
      const rankDelta = workerChecklistRank(left) - workerChecklistRank(right);
      return rankDelta !== 0 ? rankDelta : left.scheduledStart - right.scheduledStart;
    })
    .slice(0, 3);
  const nextJob = nextChecklistJobs[0] ?? null;
  const laterJobs = nextChecklistJobs.slice(1);
  const progressPercent = todayJobs.length ? Math.round((todayDone / todayJobs.length) * 100) : 0;

  const copy = isCleaner
    ? {
        nextEyebrow: "Up Next",
        nextEmptyDescription: "When your next clean is ready to start, it will show up here.",
        primaryAction: "Resume Checklist",
        secondaryAction: "Open In Schedule",
        scheduleEyebrow: "Clean Snapshot",
        unitWord: "clean",
        scheduleEmptyHeading: "No cleans today",
        scheduleEmptyDescription: "Take a breather. Your next assigned clean will show up in the schedule.",
        activeHeading: "Active Checklists",
        activeEmptyHeading: "No active checklists",
        activeEmptyDescription: "Start from My Schedule when your next clean is ready.",
        activeCta: "Open Checklist",
        nextButterflyHeading: "No cleans waiting",
      }
    : {
        nextEyebrow: "Up Next",
        nextEmptyDescription: "Your next inspection job will show up here when it is ready to work.",
        primaryAction: "Resume Inspection",
        secondaryAction: "Open Job In Schedule",
        scheduleEyebrow: "Inspection Snapshot",
        unitWord: "job",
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

      {/* Today at a glance */}
      <section aria-label="Today at a glance" className="grid grid-cols-3 gap-2">
        <Link className="rounded-2xl border border-brand-100 bg-gradient-to-br from-brand-50 to-white p-3 text-center transition-transform motion-reduce:transition-none hover:-translate-y-0.5" to="/my-schedule">
          <p className="text-2xl font-extrabold tabular-nums text-brand-700">{jobs === undefined ? "…" : todayJobs.length}</p>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-700/80">Today</p>
        </Link>
        <div className="rounded-2xl border border-emerald-100 bg-gradient-to-br from-emerald-50 to-white p-3 text-center">
          <p className="text-2xl font-extrabold tabular-nums text-emerald-700">{jobs === undefined ? "…" : todayDone}</p>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700/80">Done</p>
        </div>
        <div className="rounded-2xl border border-cyan-100 bg-gradient-to-br from-cyan-50 to-white p-3 text-center">
          <p className="text-2xl font-extrabold tabular-nums text-cyan-700">{active === undefined ? "…" : active.length}</p>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-cyan-700/80">Running</p>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.95fr)]">
        {/* Up next */}
        <div className="space-y-3">
          {jobs === undefined ? (
            <div className="skeleton h-56 rounded-3xl" />
          ) : !nextJob ? (
            <div className="rounded-3xl border border-border bg-white p-4">
              <ButterflyEmptyState
                description={copy.nextEmptyDescription}
                heading={copy.nextButterflyHeading}
                eyebrow={copy.nextEyebrow}
                action={
                  <Link className="field-button primary inline-flex items-center px-5" to="/my-schedule">
                    View Schedule
                  </Link>
                }
              />
            </div>
          ) : (
            (() => {
              const level = getUrgencyLevel(nextJob.scheduledStart);
              const label = urgencyLabelText(nextJob.scheduledStart);
              return (
                <article
                  className={`relative overflow-hidden rounded-3xl p-5 text-white shadow-lg sm:p-6 ${
                    nextJob.isBackToBack
                      ? "bg-gradient-to-br from-rose-600 via-brand-600 to-brand-700"
                      : "bg-gradient-to-br from-brand-600 via-brand-500 to-cyan-500"
                  }`}
                >
                  <div aria-hidden className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full bg-white/15 blur-2xl" />
                  <div className="relative flex flex-wrap items-start justify-between gap-2">
                    <p className="text-xs font-bold uppercase tracking-[0.22em] text-white/85">{copy.nextEyebrow}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {nextJob.isBackToBack && (
                        <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-extrabold tracking-wider text-rose-700">B2B</span>
                      )}
                      {level && label && (
                        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${urgencyLabelTone(level)}`}>{label}</span>
                      )}
                      <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold ring-1 ring-white/30">
                        {nextJob.linkedInspectionId ? "Resume ready" : nextJob.canStartChecklist ? "Start ready" : "Not ready yet"}
                      </span>
                    </div>
                  </div>
                  <h2 className="relative mt-2 text-2xl font-extrabold leading-tight sm:text-3xl">{nextJob.propertyName}</h2>
                  <p className="relative mt-1 flex items-center gap-1.5 text-sm text-white/90">
                    <MapPin className="h-4 w-4 shrink-0" aria-hidden />
                    {nextJob.propertyAddress}
                  </p>
                  <div className="relative mt-4 grid gap-2 sm:grid-cols-2">
                    <div className="rounded-2xl bg-white/15 p-3 ring-1 ring-white/20">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-white/80">When</p>
                      <p className="mt-0.5 font-bold">{formatJobWindow(nextJob)}</p>
                      {nextJob.scheduledStart > Date.now() && (
                        <p className="text-xs text-white/85">Starts {formatDeadlineCountdown(nextJob.scheduledStart)}</p>
                      )}
                    </div>
                    <div className="rounded-2xl bg-white/15 p-3 ring-1 ring-white/20">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-white/80">
                        {nextJob.isBackToBack && nextJob.arrivalDeadline ? "Guests arrive" : "Type"}
                      </p>
                      <p className="mt-0.5 font-bold">
                        {nextJob.isBackToBack && nextJob.arrivalDeadline
                          ? formatTime(nextJob.arrivalDeadline)
                          : nextJob.isBackToBack
                            ? "B2B Turnover"
                            : nextJob.jobType.replace("_", " ").toLowerCase()}
                      </p>
                      {nextJob.isBackToBack && nextJob.arrivalDeadline && (
                        <p className="text-xs text-white/85">{formatDeadlineCountdown(nextJob.arrivalDeadline)}</p>
                      )}
                    </div>
                  </div>
                  {!nextJob.linkedInspectionId && !nextJob.canStartChecklist && nextJob.checklistStartBlockReason ? (
                    <p className="relative mt-3 rounded-xl bg-white/90 px-3 py-2 text-sm font-medium text-amber-800">
                      {nextJob.checklistStartBlockReason}
                    </p>
                  ) : null}
                  <div className="relative mt-4 flex flex-wrap gap-2">
                    <Link
                      className="inline-flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-2xl bg-white px-6 text-base font-extrabold text-brand-700 shadow-md transition-transform motion-reduce:transition-none hover:-translate-y-0.5 sm:flex-none"
                      to={nextJob.linkedInspectionId ? `/checklists/${nextJob.linkedInspectionId}` : "/my-schedule"}
                    >
                      {nextJob.linkedInspectionId ? copy.primaryAction : copy.secondaryAction}
                      <ArrowRight className="h-5 w-5" aria-hidden />
                    </Link>
                    <Link
                      className="inline-flex min-h-[52px] items-center justify-center rounded-2xl px-5 text-sm font-bold text-white ring-1 ring-white/50 hover:bg-white/15"
                      to="/my-schedule"
                    >
                      View Schedule
                    </Link>
                  </div>
                </article>
              );
            })()
          )}

          {laterJobs.length > 0 && (
            <div className="rounded-2xl border border-border bg-white p-3 sm:p-4">
              <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-slate-500">After that</p>
              <ul className="space-y-2">
                {laterJobs.map((job) => (
                  <li key={job._id}>
                    <Link
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition-colors motion-reduce:transition-none hover:border-brand-300 ${
                        job.isBackToBack ? "b2b-card-accent border-rose-200" : "border-border bg-slate-50/60"
                      }`}
                      to={job.linkedInspectionId ? `/checklists/${job.linkedInspectionId}` : "/my-schedule"}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold">
                          {job.propertyName}
                          {job.isBackToBack && <span className="b2b-badge ml-2">B2B</span>}
                        </p>
                        <p className="truncate text-xs text-slate-500">{formatJobWindow(job)}</p>
                      </div>
                      <span className="shrink-0 text-xs font-bold text-brand-700">
                        {job.linkedInspectionId ? copy.primaryAction : "Details"} &rarr;
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Today's snapshot */}
        <div className="rounded-2xl border border-border bg-white p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-700">{copy.scheduleEyebrow}</p>
              <h2 className="mt-1 text-xl font-bold">Today</h2>
              <p className="mt-1 text-sm text-slate-600">
                {todayJobs.length === 0
                  ? `No ${copy.unitWord}s scheduled.`
                  : `${todayDone} of ${todayJobs.length} ${copy.unitWord}${todayJobs.length === 1 ? "" : "s"} done`}
              </p>
            </div>
            <CalendarDays className="h-6 w-6 text-brand-700" />
          </div>
          {todayJobs.length > 0 && (
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent} aria-label="Today's progress">
              <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-cyan-400 transition-all motion-reduce:transition-none" style={{ width: `${progressPercent}%` }} />
            </div>
          )}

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
              />
            </div>
          ) : (
            <ol className="relative mt-4 space-y-3 border-l-2 border-brand-100 pl-4">
              {todayJobs.slice(0, 4).map((job) => {
                const done = job.status === "COMPLETED";
                return (
                  <li key={job._id} className="relative">
                    <span
                      aria-hidden
                      className={`absolute -left-[23px] top-3 flex h-3.5 w-3.5 items-center justify-center rounded-full ring-4 ring-white ${
                        done ? "bg-emerald-500" : job.status === "IN_PROGRESS" ? "bg-cyan-500" : job.isBackToBack ? "bg-rose-500" : "bg-brand-300"
                      }`}
                    />
                    <div className={`rounded-xl border p-3 ${job.isBackToBack ? "b2b-card-accent border-rose-200" : "border-border bg-slate-50/70"} ${done ? "opacity-70" : ""}`}>
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock3 className="h-3.5 w-3.5" aria-hidden />
                          {formatTime(job.scheduledStart)} – {formatTime(job.scheduledEnd)}
                        </span>
                        {done ? (
                          <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                            Done
                          </span>
                        ) : job.status === "IN_PROGRESS" ? (
                          <span className="font-bold text-cyan-700">In progress</span>
                        ) : null}
                      </div>
                      <p className="mt-1 font-semibold">
                        {job.propertyName}
                        {job.isBackToBack && <span className="b2b-badge ml-2">B2B</span>}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-slate-500">
                        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        {job.propertyAddress}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          <Link className="field-button secondary mt-4 inline-flex w-full items-center justify-center px-4" to="/my-schedule">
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
              <Link className="field-button primary inline-flex items-center px-5" to="/my-schedule">
                Go To My Schedule
              </Link>
            }
          />
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {active.map((inspection) => (
              <Link
                key={inspection._id}
                className="group flex items-center justify-between gap-3 rounded-xl border border-border p-3 transition-colors motion-reduce:transition-none hover:border-brand-400 hover:bg-brand-50/30"
                to={`/checklists/${inspection._id}`}
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold">{inspection.propertyName}</p>
                  <p className="text-sm text-slate-500">
                    {inspection.type} · {inspection.status}
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700 group-hover:bg-brand-100">
                  {copy.activeCta}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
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
            <div className="grid gap-2 sm:grid-cols-2">
              {mine.slice(0, 4).map((assignment) => (
                <div key={assignment._id} className="flex items-start gap-3 rounded-xl border border-border p-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-50 text-cyan-700">
                    <Building2 className="h-4 w-4" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{assignment.property?.name ?? "Unknown property"}</p>
                    <p className="truncate text-sm text-slate-500">{assignment.property?.address ?? ""}</p>
                  </div>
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
      className="group flex items-start gap-3 rounded-2xl border border-border bg-white p-4 shadow-sm transition-all motion-reduce:transition-none hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md"
      to={to}
    >
      <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-50 to-cyan-50 text-brand-700 transition-colors motion-reduce:transition-none group-hover:from-brand-100">
        {icon}
      </div>
      <div className="min-w-0">
        <p className="font-semibold">{label}</p>
        <p className="text-xs text-slate-500">{description}</p>
      </div>
    </Link>
  );
}
