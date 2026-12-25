import { type ReactNode, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import toast from "react-hot-toast";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calculator,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock3,
  DollarSign,
  Eye,
  EyeOff,
  FileCheck2,
  History,
  Info,
  Printer,
  ReceiptText,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { ButterflyEmptyState } from "@/components/ButterflyEmptyState";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { useEdition } from "@/editions/EditionContext";
import {
  BILLING_MODE_OPTIONS,
  getBillingModeMeta,
  type BillingMode,
} from "@/lib/billingModes";

type FinanceOverview = {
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

type FinanceJob = {
  jobId: Id<"jobs">;
  inspectionId?: Id<"inspections">;
  propertyId: Id<"properties">;
  propertyName: string;
  clientLabel?: string;
  assigneeId?: Id<"users">;
  assigneeName: string;
  assigneeNames?: string[];
  assignmentCount?: number;
  scheduledStart: number;
  completedAt?: number;
  jobStatus: "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "BLOCKED";
  financeStatus: "FORECAST" | "PENDING_REVIEW" | "APPROVED";
  billingMode?: BillingMode;
  propertyBillingMode?: BillingMode;
  billingModeOverride?: BillingMode;
  linkedInvoiceId?: Id<"invoices">;
  linkedInvoiceNumber?: string;
  revenueAmount?: number;
  roomComboUnits?: number;
  perRoomComboRate?: number;
  unitBonus?: number;
  payrollAmount?: number;
  grossMargin?: number;
  missingFields: string[];
  warnings: string[];
  approvedAt?: number;
  hasSavedDraft: boolean;
};

type RevenueSummary = {
  propertyId: Id<"properties">;
  propertyName: string;
  forecastRevenue: number;
  pendingReviewRevenue: number;
  realizedRevenue: number;
  approvedPayroll: number;
  grossMargin: number;
  jobCount: number;
};

type PayrollWorker = {
  assigneeId: Id<"users">;
  assigneeName: string;
  totalPayroll: number;
  totalRevenue: number;
  grossMargin: number;
  totalComboRooms: number;
  totalUnits: number;
  totalPaidHours: number;
  paidHourlyRate: number;
  totalActualHoursWorked: number;
  actualHourlyWage: number;
  actualHoursJobCount: number;
  missingActualHoursJobCount: number;
  jobs: Array<{
    jobId: Id<"jobs">;
    inspectionId?: Id<"inspections">;
    jobType: "CLEANING" | "INSPECTION";
    propertyName: string;
    completedAt?: number;
    roomComboUnits?: number;
    unitCount?: number;
    perRoomComboRate?: number;
    unitBonus?: number;
    payrollAmount?: number;
    revenueAmount?: number;
    assignmentCount?: number;
    actualHoursWorked?: number;
  }>;
};

type ClientSummary = {
  clientLabel: string;
  forecastRevenue: number;
  pendingReviewRevenue: number;
  realizedRevenue: number;
  approvedPayroll: number;
  grossMargin: number;
  jobs: FinanceJob[];
};

type AdminProperty = {
  _id: Id<"properties">;
  name: string;
  address: string;
  clientLabel?: string;
  billingMode?: BillingMode;
  bedrooms?: number;
  bathrooms?: number;
};

type BillingClientOption = {
  _id: Id<"invoiceClients">;
  name: string;
  propertyIds: Array<Id<"properties">>;
};

type PropertyFinanceConfig = {
  _id: Id<"financePropertyConfigs">;
  propertyId: Id<"properties">;
  cleaningRevenuePerJob: number;
  roomComboUnits: number;
  notes?: string;
  updatedAt?: number;
};

type RateConfigDraft = {
  cleaningRevenuePerJob: string;
  roomComboUnits: string;
  notes: string;
};

type FinanceWorkspaceTab = "jobs" | "payroll" | "revenue" | "configs";
type JobQueueFilter = "PENDING_REVIEW" | "FORECAST" | "APPROVED" | "ALL";
type RevenueSubView = "properties" | "clients";
type ConfigFilter = "ALL" | "NEEDS_CONFIG" | "CONFIGURED" | "MONTHLY" | "EXTERNAL_AUTO";

function startOfDay(date: Date) {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function addMonths(date: Date, months: number) {
  const next = new Date(date);
  next.setMonth(next.getMonth() + months);
  return next;
}

function addYears(date: Date, years: number) {
  const next = new Date(date);
  next.setFullYear(next.getFullYear() + years);
  return next;
}

function startOfMonth(date: Date) {
  const next = startOfDay(date);
  next.setDate(1);
  return next;
}

function startOfYear(date: Date) {
  return new Date(date.getFullYear(), 0, 1);
}

function getThursday(date: Date) {
  const next = startOfDay(date);
  const day = next.getDay();
  const distance = day >= 4 ? 4 - day : -(day + 3);
  next.setDate(next.getDate() + distance);
  return next;
}

function formatPerformedDate(timestamp?: number) {
  if (!timestamp) {
    return "Performed date unavailable";
  }

  return `Performed ${new Date(timestamp).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  })}`;
}

function toDateInputValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateInputValue(value: string, fallback: Date) {
  if (!value) {
    return fallback.getTime();
  }

  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? fallback.getTime() : parsed.getTime();
}

function formatCurrency(value?: number, hidden = false) {
  if (hidden) {
    return "••••";
  }
  if (value === undefined) {
    return "--";
  }

  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(value);
}

function formatNumber(value: number) {
  return new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 2,
  }).format(value);
}

function formatHours(value: number) {
  return `${formatNumber(value)} hr`;
}

function statusTone(status: FinanceJob["financeStatus"]) {
  switch (status) {
    case "APPROVED":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "PENDING_REVIEW":
      return "border-amber-200 bg-amber-50 text-amber-800";
    default:
      return "border-brand-200 bg-brand-50 text-brand-700";
  }
}

function statusLabel(status: FinanceJob["financeStatus"]) {
  switch (status) {
    case "APPROVED":
      return "Approved";
    case "PENDING_REVIEW":
      return "Pending Review";
    default:
      return "Forecast";
  }
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || name;
}

function formatWorkerLabel(job: Pick<FinanceJob, "assigneeName" | "assigneeNames">) {
  return job.assigneeNames && job.assigneeNames.length > 0
    ? job.assigneeNames.map(firstName).join(" + ")
    : firstName(job.assigneeName);
}

export function FinancePage() {
  const { edition } = useEdition();
  const isSpatialBento = edition === "edition-2";

  const [searchParams] = useSearchParams();
  const initialTabParam = searchParams.get("tab");
  const today = useMemo(() => startOfDay(new Date()), []);
  const [activeTab, setActiveTab] = useState<FinanceWorkspaceTab>(
    initialTabParam === "configs" ||
      initialTabParam === "payroll" ||
      initialTabParam === "revenue" ||
      initialTabParam === "jobs"
      ? initialTabParam
      : "jobs"
  );
  const [jobFilter, setJobFilter] = useState<JobQueueFilter>("PENDING_REVIEW");
  const [revenueSubView, setRevenueSubView] = useState<RevenueSubView>("properties");
  const [hideAmounts, setHideAmounts] = useState(false);

  const [rangeFrom, setRangeFrom] = useState(toDateInputValue(addDays(today, -14)));
  const [rangeTo, setRangeTo] = useState(toDateInputValue(addDays(today, 30)));
  const [payrollPeriod, setPayrollPeriod] = useState<"WEEK" | "MONTH" | "YEAR">("WEEK");
  const [payrollAnchor, setPayrollAnchor] = useState(getThursday(today).getTime());
  const [collapsedPayees, setCollapsedPayees] = useState<Record<string, boolean>>({});

  // Property rate config & billing mode state
  const [configSearch, setConfigSearch] = useState("");
  const [configFilter, setConfigFilter] = useState<ConfigFilter>("ALL");
  const [configDrafts, setConfigDrafts] = useState<Record<string, RateConfigDraft>>({});
  const [savingPropertyId, setSavingPropertyId] = useState<string | null>(null);
  const [savingBillingPropertyId, setSavingBillingPropertyId] = useState<string | null>(null);
  const [bulkTargetKey, setBulkTargetKey] = useState("");
  const [bulkBillingMode, setBulkBillingMode] = useState<BillingMode>("EXTERNAL_AUTO");
  const [applyingBulkBilling, setApplyingBulkBilling] = useState(false);

  const fromTimestamp = parseDateInputValue(rangeFrom, addDays(today, -14));
  const toTimestamp = parseDateInputValue(rangeTo, addDays(today, 30)) + 24 * 60 * 60 * 1000 - 1;
  const payrollPeriodStart =
    payrollPeriod === "WEEK"
      ? getThursday(new Date(payrollAnchor)).getTime()
      : payrollPeriod === "MONTH"
        ? startOfMonth(new Date(payrollAnchor)).getTime()
        : startOfYear(new Date(payrollAnchor)).getTime();
  const payrollPeriodEnd =
    payrollPeriod === "WEEK"
      ? addDays(new Date(payrollPeriodStart), 7).getTime()
      : payrollPeriod === "MONTH"
        ? addMonths(new Date(payrollPeriodStart), 1).getTime()
        : addYears(new Date(payrollPeriodStart), 1).getTime();

  const overview = useQuery(api.finance.getOverview, {
    from: fromTimestamp,
    to: toTimestamp,
  }) as FinanceOverview | undefined;
  const invoiceSummary = useQuery(api.invoices.getFinanceSummary, {}) as
    | InvoiceFinanceSummary
    | undefined;
  const jobs = useQuery(api.finance.listJobs, {
    from: fromTimestamp,
    to: toTimestamp,
  }) as FinanceJob[] | undefined;
  const revenue = useQuery(api.finance.listRevenue, {
    from: fromTimestamp,
    to: toTimestamp,
  }) as RevenueSummary[] | undefined;
  const payroll = useQuery(api.finance.listPayroll, {
    weekStart: payrollPeriodStart,
    periodEnd: payrollPeriodEnd,
  }) as PayrollWorker[] | undefined;
  const properties = useQuery(api.properties.listAdmin, { includeArchived: false }) as
    | AdminProperty[]
    | undefined;
  const propertyConfigs = useQuery(api.finance.listPropertyConfigs, {}) as
    | PropertyFinanceConfig[]
    | undefined;
  const billingClients = useQuery(api.invoices.listClients, {}) as
    | BillingClientOption[]
    | undefined;
  const upsertPropertyConfig = useMutation(api.finance.upsertPropertyConfig);
  const updateProperty = useMutation(api.properties.update);
  const bulkSetBillingMode = useMutation(api.properties.bulkSetBillingMode);

  function movePayrollPeriod(direction: -1 | 1) {
    const anchor = new Date(payrollPeriodStart);
    const next =
      payrollPeriod === "WEEK"
        ? addDays(anchor, direction * 7)
        : payrollPeriod === "MONTH"
          ? addMonths(anchor, direction)
          : addYears(anchor, direction);
    setPayrollAnchor(next.getTime());
  }

  const pendingReviewJobs = useMemo(
    () => (jobs ?? []).filter((job) => job.financeStatus === "PENDING_REVIEW"),
    [jobs]
  );
  const approvedJobs = useMemo(
    () => (jobs ?? []).filter((job) => job.financeStatus === "APPROVED"),
    [jobs]
  );
  const forecastJobs = useMemo(
    () => (jobs ?? []).filter((job) => job.financeStatus === "FORECAST"),
    [jobs]
  );

  const visibleJobs = useMemo(() => {
    if (!jobs) return [];
    if (jobFilter === "PENDING_REVIEW") return pendingReviewJobs;
    if (jobFilter === "FORECAST") return forecastJobs;
    if (jobFilter === "APPROVED") return approvedJobs;
    return jobs;
  }, [approvedJobs, forecastJobs, jobFilter, jobs, pendingReviewJobs]);

  const clientSummaries = useMemo(() => {
    const summaries = new Map<string, ClientSummary>();

    for (const job of jobs ?? []) {
      const clientLabel = job.clientLabel?.trim() || "No client label";
      const existing = summaries.get(clientLabel) ?? {
        clientLabel,
        forecastRevenue: 0,
        pendingReviewRevenue: 0,
        realizedRevenue: 0,
        approvedPayroll: 0,
        grossMargin: 0,
        jobs: [],
      };

      if (job.financeStatus === "APPROVED") {
        existing.realizedRevenue += job.revenueAmount ?? 0;
        existing.approvedPayroll += job.payrollAmount ?? 0;
        existing.grossMargin += job.grossMargin ?? 0;
      } else if (job.jobStatus === "COMPLETED") {
        existing.pendingReviewRevenue += job.revenueAmount ?? 0;
      } else {
        existing.forecastRevenue += job.revenueAmount ?? 0;
      }

      existing.jobs.push(job);
      summaries.set(clientLabel, existing);
    }

    return Array.from(summaries.values())
      .map((summary) => ({
        ...summary,
        forecastRevenue: Math.round(summary.forecastRevenue * 100) / 100,
        pendingReviewRevenue: Math.round(summary.pendingReviewRevenue * 100) / 100,
        realizedRevenue: Math.round(summary.realizedRevenue * 100) / 100,
        approvedPayroll: Math.round(summary.approvedPayroll * 100) / 100,
        grossMargin: Math.round(summary.grossMargin * 100) / 100,
        jobs: summary.jobs.sort((left, right) => right.scheduledStart - left.scheduledStart),
      }))
      .sort((left, right) => right.realizedRevenue - left.realizedRevenue);
  }, [jobs]);

  const configByPropertyId = useMemo(() => {
    const map = new Map<string, PropertyFinanceConfig>();
    for (const config of propertyConfigs ?? []) {
      map.set(String(config.propertyId), config);
    }
    return map;
  }, [propertyConfigs]);

  const unconfiguredPropertyCount = useMemo(() => {
    if (!properties) return 0;
    return properties.filter((property) => !configByPropertyId.has(String(property._id))).length;
  }, [configByPropertyId, properties]);

  const billingModeCounts = useMemo(() => {
    let monthly = 0;
    let externalAuto = 0;
    for (const property of properties ?? []) {
      if (property.billingMode === "MONTHLY") monthly += 1;
      if (property.billingMode === "EXTERNAL_AUTO") externalAuto += 1;
    }
    return { monthly, externalAuto };
  }, [properties]);

  const bulkTargetOptions = useMemo(() => {
    const options: Array<{
      key: string;
      kind: "clientLabel" | "invoiceClient";
      label: string;
      count: number;
      clientLabel?: string;
      invoiceClientId?: Id<"invoiceClients">;
    }> = [];

    const byLabel = new Map<string, { display: string; count: number }>();
    for (const property of properties ?? []) {
      const trimmed = property.clientLabel?.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      const existing = byLabel.get(key) ?? { display: trimmed, count: 0 };
      existing.count += 1;
      byLabel.set(key, existing);
    }

    for (const [normalized, info] of Array.from(byLabel.entries()).sort(([, a], [, b]) =>
      a.display.localeCompare(b.display)
    )) {
      options.push({
        key: `label:${normalized}`,
        kind: "clientLabel",
        label: `Client label: ${info.display} (${info.count} ${info.count === 1 ? "property" : "properties"})`,
        count: info.count,
        clientLabel: info.display,
      });
    }

    for (const client of billingClients ?? []) {
      if (client.propertyIds.length === 0) continue;
      options.push({
        key: `invoiceClient:${client._id}`,
        kind: "invoiceClient",
        label: `Billing client: ${client.name} (${client.propertyIds.length} ${client.propertyIds.length === 1 ? "property" : "properties"})`,
        count: client.propertyIds.length,
        invoiceClientId: client._id,
      });
    }

    return options;
  }, [billingClients, properties]);

  const selectedBulkTarget = useMemo(
    () => bulkTargetOptions.find((option) => option.key === bulkTargetKey) ?? null,
    [bulkTargetKey, bulkTargetOptions]
  );

  const filteredConfigProperties = useMemo(() => {
    if (!properties) return [];
    const term = configSearch.trim().toLowerCase();
    return properties.filter((property) => {
      const hasConfig = configByPropertyId.has(String(property._id));
      if (configFilter === "NEEDS_CONFIG" && hasConfig) return false;
      if (configFilter === "CONFIGURED" && !hasConfig) return false;
      if (configFilter === "MONTHLY" && property.billingMode !== "MONTHLY") return false;
      if (configFilter === "EXTERNAL_AUTO" && property.billingMode !== "EXTERNAL_AUTO") return false;
      if (term.length > 0) {
        return (
          property.name.toLowerCase().includes(term) ||
          property.address.toLowerCase().includes(term) ||
          (property.clientLabel ?? "").toLowerCase().includes(term)
        );
      }
      return true;
    });
  }, [configByPropertyId, configFilter, configSearch, properties]);

  function getDraftForProperty(property: AdminProperty): RateConfigDraft {
    const key = String(property._id);
    if (configDrafts[key]) {
      return configDrafts[key]!;
    }
    const existing = configByPropertyId.get(key);
    if (existing) {
      return {
        cleaningRevenuePerJob: String(existing.cleaningRevenuePerJob),
        roomComboUnits: String(existing.roomComboUnits),
        notes: existing.notes ?? "",
      };
    }
    const suggestedCombos =
      property.bedrooms !== undefined && property.bathrooms !== undefined
        ? Math.max(1, property.bedrooms + property.bathrooms)
        : "";
    return {
      cleaningRevenuePerJob: "",
      roomComboUnits: suggestedCombos === "" ? "" : String(suggestedCombos),
      notes: "",
    };
  }

  function updatePropertyDraft(property: AdminProperty, patch: Partial<RateConfigDraft>) {
    const key = String(property._id);
    const current = getDraftForProperty(property);
    setConfigDrafts((prev) => ({
      ...prev,
      [key]: { ...current, ...patch },
    }));
  }

  async function handleSavePropertyConfig(property: AdminProperty) {
    const key = String(property._id);
    const draft = getDraftForProperty(property);
    const revenueValue = Number(draft.cleaningRevenuePerJob);
    const comboValue = Number(draft.roomComboUnits);

    if (!Number.isFinite(revenueValue) || revenueValue <= 0) {
      toast.error("Cleaning revenue per job must be greater than 0");
      return;
    }
    if (!Number.isFinite(comboValue) || comboValue <= 0) {
      toast.error("Room combo units must be greater than 0");
      return;
    }

    setSavingPropertyId(key);
    try {
      await upsertPropertyConfig({
        propertyId: property._id,
        cleaningRevenuePerJob: revenueValue,
        roomComboUnits: comboValue,
        notes: draft.notes.trim() || undefined,
      });
      toast.success(`Saved rate config for ${property.name}`);
      setConfigDrafts((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save property rate config");
    } finally {
      setSavingPropertyId(null);
    }
  }

  async function handleQuickPropertyBillingMode(property: AdminProperty, billingMode: BillingMode) {
    const key = String(property._id);
    setSavingBillingPropertyId(key);
    try {
      await updateProperty({
        propertyId: property._id,
        billingMode,
      });
      toast.success(`${property.name} → ${getBillingModeMeta(billingMode).label}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update billing mode");
    } finally {
      setSavingBillingPropertyId(null);
    }
  }

  async function handleBulkApplyBillingMode() {
    if (!selectedBulkTarget) {
      toast.error("Choose a client group or billing client first");
      return;
    }

    setApplyingBulkBilling(true);
    try {
      const result = await bulkSetBillingMode({
        billingMode: bulkBillingMode,
        ...(selectedBulkTarget.clientLabel
          ? { clientLabel: selectedBulkTarget.clientLabel }
          : {}),
        ...(selectedBulkTarget.invoiceClientId
          ? { invoiceClientId: selectedBulkTarget.invoiceClientId }
          : {}),
      });
      toast.success(
        `Updated ${result.updatedCount} ${result.updatedCount === 1 ? "property" : "properties"} to ${getBillingModeMeta(bulkBillingMode).label}`
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to bulk apply billing mode");
    } finally {
      setApplyingBulkBilling(false);
    }
  }

  const butterflyWhisper = useMemo(() => {
    if (!overview) return "Loading finance telemetry...";
    if (overview.pendingReviewCount > 0) {
      return `${overview.pendingReviewCount} job${overview.pendingReviewCount === 1 ? "" : "s"} ready for approval`;
    }
    return "All completed jobs reviewed!";
  }, [overview]);

  const activePreset = useMemo(() => {
    const defaultFrom = toDateInputValue(addDays(today, -14));
    const defaultTo = toDateInputValue(addDays(today, 30));
    if (rangeFrom === defaultFrom && rangeTo === defaultTo) return "window";
    const monthFrom = toDateInputValue(startOfMonth(today));
    const monthTo = toDateInputValue(addDays(addMonths(startOfMonth(today), 1), -1));
    if (rangeFrom === monthFrom && rangeTo === monthTo) return "month";
    const last30From = toDateInputValue(addDays(today, -30));
    const last30To = toDateInputValue(today);
    if (rangeFrom === last30From && rangeTo === last30To) return "last30";
    return "custom";
  }, [rangeFrom, rangeTo, today]);

  const payrollPeriodLabel =
    payrollPeriod === "WEEK"
      ? `${new Date(payrollPeriodStart).toLocaleDateString(undefined, { month: "short", day: "numeric" })} - ${new Date(payrollPeriodEnd - 1).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
      : payrollPeriod === "MONTH"
        ? new Date(payrollPeriodStart).toLocaleDateString(undefined, {
            month: "long",
            year: "numeric",
          })
        : String(new Date(payrollPeriodStart).getFullYear());

  return (
    <div className="animate-fade-in space-y-5">
      {/* ── Executive Finance Header ── */}
      <section
        className={`relative overflow-hidden rounded-3xl border p-4 shadow-sm sm:p-6 ${
          isSpatialBento
            ? "border-cyan-200/80 bg-[linear-gradient(135deg,#ffffff_0%,#fdf2f8_45%,#ecfeff_100%)]"
            : "border-brand-200/80 bg-gradient-to-br from-white via-brand-50/45 to-cyan-50/45"
        }`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-14 -top-14 h-48 w-48 rounded-full bg-brand-200/25 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-16 left-1/3 h-40 w-40 rounded-full bg-cyan-200/25 blur-2xl"
        />

        <div className="relative flex flex-col gap-4 sm:gap-5 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex min-w-0 flex-wrap items-start gap-3 sm:gap-4">
            <DazzleButterfly
              className="shrink-0"
              interactive
              mood={overview && overview.pendingReviewCount === 0 ? "flutter" : "idle"}
              size="md"
              whisper={butterflyWhisper}
            />
            <div className="min-w-0 flex-[1_1_16rem]">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className="pill-badge">
                  <Sparkles className="h-3 w-3" />
                  Admin Finance Cockpit
                </span>
                <span className="pill-badge accent">
                  {isSpatialBento ? "Spatial Bento" : "Focus Deck"}
                </span>
              </div>
              <h1 className="mt-2 font-display text-xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                Payroll, Revenue &amp; Job Economics
              </h1>
              <p className="mt-1 max-w-2xl text-sm text-slate-600">
                Review completed jobs, approve cleaner and inspector payroll snapshots, print worker
                statements, and manage property revenue rates.
              </p>

              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <Link
                  className="field-button primary inline-flex w-full items-center justify-center gap-2 px-4 text-sm sm:w-auto"
                  to="/invoices"
                >
                  <ReceiptText className="h-4 w-4 shrink-0" />
                  Invoices &amp; Receivables
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </Link>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                  <Link
                    className="field-button secondary inline-flex items-center justify-center gap-1.5 px-3 text-xs sm:gap-2 sm:px-4 sm:text-sm"
                    to="/history"
                  >
                    <History className="h-4 w-4 shrink-0" />
                    <span className="truncate">History Review</span>
                  </Link>
                  <button
                    aria-pressed={hideAmounts}
                    className="field-button secondary inline-flex items-center justify-center gap-1.5 px-3 text-xs sm:gap-2 sm:px-3.5 sm:text-sm"
                    onClick={() => setHideAmounts((current) => !current)}
                    type="button"
                  >
                    {hideAmounts ? <Eye className="h-4 w-4 shrink-0" /> : <EyeOff className="h-4 w-4 shrink-0" />}
                    <span className="truncate">{hideAmounts ? "Show Amounts" : "Privacy Mode"}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Date-window navigator */}
          <div className="w-full min-w-0 rounded-2xl border border-white/90 bg-white/85 p-3 shadow-2xs sm:p-3.5 xl:w-auto xl:min-w-[330px]">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                <CalendarRange className="h-3.5 w-3.5 text-brand-600" />
                Date Window
              </span>
              <div className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap">
                <button
                  className={`min-h-[44px] min-w-0 rounded-full border px-2 text-[11px] font-bold whitespace-nowrap transition sm:px-3 sm:text-xs ${
                    activePreset === "window"
                      ? "border-brand-600 bg-brand-600 text-white"
                      : "border-border bg-white text-slate-600 hover:border-brand-300 hover:text-brand-700"
                  }`}
                  onClick={() => {
                    setRangeFrom(toDateInputValue(addDays(today, -14)));
                    setRangeTo(toDateInputValue(addDays(today, 30)));
                  }}
                  type="button"
                >
                  -14d / +30d
                </button>
                <button
                  className={`min-h-[44px] min-w-0 rounded-full border px-2 text-[11px] font-bold whitespace-nowrap transition sm:px-3 sm:text-xs ${
                    activePreset === "month"
                      ? "border-brand-600 bg-brand-600 text-white"
                      : "border-border bg-white text-slate-600 hover:border-brand-300 hover:text-brand-700"
                  }`}
                  onClick={() => {
                    setRangeFrom(toDateInputValue(startOfMonth(today)));
                    setRangeTo(toDateInputValue(addDays(addMonths(startOfMonth(today), 1), -1)));
                  }}
                  type="button"
                >
                  This Month
                </button>
                <button
                  className={`min-h-[44px] min-w-0 rounded-full border px-2 text-[11px] font-bold whitespace-nowrap transition sm:px-3 sm:text-xs ${
                    activePreset === "last30"
                      ? "border-brand-600 bg-brand-600 text-white"
                      : "border-border bg-white text-slate-600 hover:border-brand-300 hover:text-brand-700"
                  }`}
                  onClick={() => {
                    setRangeFrom(toDateInputValue(addDays(today, -30)));
                    setRangeTo(toDateInputValue(today));
                  }}
                  type="button"
                >
                  Last 30d
                </button>
              </div>
            </div>
            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="min-w-0 text-xs font-semibold text-slate-600">
                From
                <input
                  className="input mt-1 min-w-0 max-w-full bg-white text-sm"
                  onChange={(event) => setRangeFrom(event.target.value)}
                  type="date"
                  value={rangeFrom}
                />
              </label>
              <label className="min-w-0 text-xs font-semibold text-slate-600">
                To
                <input
                  className="input mt-1 min-w-0 max-w-full bg-white text-sm"
                  onChange={(event) => setRangeTo(event.target.value)}
                  type="date"
                  value={rangeTo}
                />
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* ── Crisp 5-Tile KPI Bento ── */}
      <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 xl:grid-cols-5">
        <MetricCard
          detail={`${overview?.pendingReviewCount ?? 0} completed awaiting review`}
          icon={<Clock3 className="h-4 w-4 sm:h-5 sm:w-5" />}
          label="Pending Review"
          tone="amber"
          value={formatCurrency(overview?.pendingReviewRevenue, hideAmounts)}
        />
        <MetricCard
          detail={`Gross margin ${formatCurrency(overview?.grossMargin, hideAmounts)}`}
          icon={<Wallet className="h-4 w-4 sm:h-5 sm:w-5" />}
          label="Realized Revenue"
          tone="emerald"
          value={formatCurrency(overview?.realizedRevenue, hideAmounts)}
        />
        <MetricCard
          detail="Approved for payroll — not a payout record"
          icon={<Calculator className="h-4 w-4 sm:h-5 sm:w-5" />}
          label="Approved Payroll"
          tone="cyan"
          value={formatCurrency(overview?.approvedPayroll, hideAmounts)}
        />
        <MetricCard
          detail={`Upcoming ${formatCurrency(overview?.upcomingForecastRevenue, hideAmounts)}`}
          icon={<TrendingUp className="h-4 w-4 sm:h-5 sm:w-5" />}
          label="Forecast"
          tone="brand"
          value={formatCurrency(overview?.forecastRevenue, hideAmounts)}
        />
        <MetricCard
          className="col-span-2 sm:col-span-1"
          detail={`${invoiceSummary?.openCount ?? 0} open · ${invoiceSummary?.overdueCount ?? 0} overdue`}
          icon={<ReceiptText className="h-4 w-4 sm:h-5 sm:w-5" />}
          label="Open Receivables"
          tone="slate"
          value={formatCurrency(invoiceSummary?.outstandingAmount, hideAmounts)}
        />
      </section>

      {/* ── Segmented Workspace Tabs ── */}
      <section className="rounded-2xl border border-border bg-white/95 p-2 shadow-2xs">
        <div
          aria-label="Finance workspace sections"
          className="grid grid-cols-2 gap-1.5 lg:grid-cols-4"
          role="tablist"
        >
          {(
            [
              {
                id: "jobs" as const,
                mobileLabel: "Approvals",
                tabletLabel: "Jobs to Approve",
                label: "Jobs to Approve",
                badge: pendingReviewJobs.length,
                badgeTone: pendingReviewJobs.length > 0 ? "amber" : "neutral",
                icon: <FileCheck2 className="h-4 w-4" />,
              },
              {
                id: "payroll" as const,
                mobileLabel: "Payroll",
                tabletLabel: "Worker Payroll",
                label: "Worker Payroll & Statements",
                badge: payroll?.length,
                badgeTone: "neutral",
                icon: <Users className="h-4 w-4" />,
              },
              {
                id: "revenue" as const,
                mobileLabel: "Revenue",
                tabletLabel: "Property Revenue",
                label: "Revenue by Property & Client",
                badge: revenue?.length,
                badgeTone: "neutral",
                icon: <DollarSign className="h-4 w-4" />,
              },
              {
                id: "configs" as const,
                mobileLabel: "Rate Configs",
                tabletLabel: "Rate Configs",
                label: "Property Rate Configs",
                badge: unconfiguredPropertyCount > 0 ? unconfiguredPropertyCount : undefined,
                badgeTone: unconfiguredPropertyCount > 0 ? "rose" : "neutral",
                icon: <SlidersHorizontal className="h-4 w-4" />,
              },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                aria-label={tab.label}
                aria-selected={active}
                className={`flex min-h-[46px] min-w-0 items-center justify-between gap-1.5 rounded-xl px-2.5 py-2 text-left text-xs font-bold leading-tight transition sm:gap-2 sm:px-3.5 sm:py-2.5 sm:text-sm ${
                  active
                    ? "bg-brand-700 text-white shadow-sm"
                    : "bg-slate-50/70 text-slate-700 hover:bg-brand-50 hover:text-brand-800"
                }`}
                onClick={() => setActiveTab(tab.id)}
                role="tab"
                type="button"
              >
                <span className="inline-flex min-w-0 items-center gap-1.5 sm:gap-2">
                  <span className="shrink-0">{tab.icon}</span>
                  <span className="sm:hidden">{tab.mobileLabel}</span>
                  <span className="hidden sm:inline xl:hidden">{tab.tabletLabel}</span>
                  <span className="hidden xl:inline">{tab.label}</span>
                </span>
                {tab.badge !== undefined ? (
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums sm:px-2 sm:text-xs ${
                      active
                        ? "bg-white/20 text-white"
                        : tab.badgeTone === "amber"
                          ? "bg-amber-100 text-amber-800"
                          : tab.badgeTone === "rose"
                            ? "bg-rose-100 text-rose-700"
                            : "bg-slate-200/80 text-slate-700"
                    }`}
                  >
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </section>

      {/* ═══════════════════════ TAB 1: JOBS TO APPROVE ═══════════════════════ */}
      {activeTab === "jobs" ? (
        <section
          className={isSpatialBento ? "grid gap-4 xl:grid-cols-12" : "space-y-4"}
        >
          {/* Main Jobs Approval Stream */}
          <div
            className={`min-w-0 rounded-3xl border border-border bg-white p-4 shadow-2xs sm:p-5 ${
              isSpatialBento ? "xl:col-span-8" : ""
            }`}
          >
            <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-start lg:justify-between">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-extrabold text-slate-900">
                  Job Payroll &amp; Revenue Review Queue
                </h2>
                <p className="text-sm text-slate-600">
                  Verify revenue, combo units, and cleaner pay before approval. Billing mode
                  controls invoicing separately so monthly or auto-billed jobs never nag you.
                </p>
              </div>
              <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto whitespace-nowrap px-1 pb-1 scrollbar-none sm:flex-wrap sm:overflow-visible sm:pb-0">
                {(
                  [
                    ["PENDING_REVIEW", "Pending Review", pendingReviewJobs.length],
                    ["FORECAST", "Forecast", forecastJobs.length],
                    ["APPROVED", "Approved", approvedJobs.length],
                    ["ALL", "All Jobs", jobs?.length ?? 0],
                  ] as const
                ).map(([filterKey, label, count]) => (
                  <button
                    key={filterKey}
                    className={`min-h-[44px] shrink-0 rounded-full border px-3.5 text-xs font-bold transition ${
                      jobFilter === filterKey
                        ? "border-brand-700 bg-brand-700 text-white shadow-2xs"
                        : "border-border bg-slate-50 text-slate-700 hover:border-brand-300 hover:text-brand-700"
                    }`}
                    onClick={() => setJobFilter(filterKey)}
                    type="button"
                  >
                    {label}{" "}
                    <span className="tabular-nums opacity-80">({count})</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4">
              {jobs === undefined ? (
                <div className="space-y-3">
                  <div className="skeleton h-24 rounded-2xl" />
                  <div className="skeleton h-24 rounded-2xl" />
                  <div className="skeleton h-24 rounded-2xl" />
                </div>
              ) : visibleJobs.length === 0 ? (
                <ButterflyEmptyState
                  animated={jobFilter === "PENDING_REVIEW"}
                  description={
                    jobFilter === "PENDING_REVIEW"
                      ? "Every completed cleaning job in this date window has already been reviewed and approved."
                      : "Adjust your date window or switch status filters to see other jobs."
                  }
                  eyebrow="Finance Queue"
                  heading={
                    jobFilter === "PENDING_REVIEW"
                      ? "All caught up on approvals!"
                      : "No jobs in this filter"
                  }
                />
              ) : (
                <div className="space-y-2.5">
                  {visibleJobs.map((job) => (
                    <div
                      key={job.jobId}
                      className="rounded-2xl border border-border bg-slate-50/70 p-4 transition hover:border-brand-200 hover:bg-white"
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="break-words font-bold text-slate-900">{job.propertyName}</p>
                            <span
                              className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusTone(
                                job.financeStatus
                              )}`}
                            >
                              {statusLabel(job.financeStatus)}
                            </span>
                            {job.hasSavedDraft && job.financeStatus !== "APPROVED" ? (
                              <span className="shrink-0 rounded-full border border-cyan-200 bg-cyan-50 px-2 py-0.5 text-[11px] font-bold text-cyan-800">
                                Draft Saved
                              </span>
                            ) : null}
                            {job.linkedInvoiceId && job.linkedInvoiceNumber ? (
                              <Link
                                className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                                to={`/invoices/${job.linkedInvoiceId}`}
                              >
                                Invoiced #{job.linkedInvoiceNumber}
                              </Link>
                            ) : job.billingMode && job.billingMode !== "PER_JOB" ? (
                              <span
                                className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${getBillingModeMeta(job.billingMode).pillClass}`}
                              >
                                {getBillingModeMeta(job.billingMode).shortLabel}
                              </span>
                            ) : null}
                          </div>
                          <p className="break-words text-sm text-slate-600">
                            {formatWorkerLabel(job)} &middot;{" "}
                            {new Date(job.scheduledStart).toLocaleString(undefined, {
                              month: "short",
                              day: "numeric",
                              hour: "numeric",
                              minute: "2-digit",
                            })}{" "}
                            &middot; {job.jobStatus}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            {(job.assignmentCount ?? 1) > 1 ? (
                              <span className="rounded-full bg-brand-50 px-2.5 py-0.5 font-bold text-brand-700">
                                Payroll split {job.assignmentCount} ways
                              </span>
                            ) : null}
                            {job.clientLabel ? (
                              <span className="break-words rounded-full bg-slate-200/70 px-2.5 py-0.5 font-semibold text-slate-700">
                                Client: {job.clientLabel}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex w-full min-w-0 flex-col items-stretch gap-2 sm:w-auto sm:items-end">
                          <div className="grid w-full grid-cols-3 gap-1.5 text-center text-xs sm:w-auto sm:gap-2 sm:text-right">
                            <div className="min-w-0 rounded-xl border border-border bg-white px-2 py-1.5 sm:px-2.5">
                              <span className="block text-[11px] font-semibold text-slate-500">Revenue</span>
                              <span className="block break-words font-extrabold tabular-nums text-slate-900">
                                {formatCurrency(job.revenueAmount, hideAmounts)}
                              </span>
                            </div>
                            <div className="min-w-0 rounded-xl border border-border bg-white px-2 py-1.5 sm:px-2.5">
                              <span className="block text-[11px] font-semibold text-slate-500">Payroll</span>
                              <span className="block break-words font-extrabold tabular-nums text-slate-900">
                                {formatCurrency(job.payrollAmount, hideAmounts)}
                              </span>
                            </div>
                            <div className="min-w-0 rounded-xl border border-emerald-200 bg-emerald-50/70 px-2 py-1.5 sm:px-2.5">
                              <span className="block text-[11px] font-semibold text-emerald-700">Gross</span>
                              <span className="block break-words font-extrabold tabular-nums text-emerald-900">
                                {formatCurrency(job.grossMargin, hideAmounts)}
                              </span>
                            </div>
                          </div>

                          {job.inspectionId ? (
                            <Link
                              className="field-button primary inline-flex w-full items-center justify-center gap-1.5 px-3.5 text-xs sm:w-auto"
                              to={`/checklists/${job.inspectionId}`}
                            >
                              {job.financeStatus === "PENDING_REVIEW"
                                ? "Review & Approve"
                                : "Open Job Review"}
                              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                            </Link>
                          ) : null}
                        </div>
                      </div>

                      {job.missingFields.length > 0 ? (
                        <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>Missing: {job.missingFields.join(", ")}</span>
                        </div>
                      ) : null}
                      {job.warnings.length > 0 ? (
                        <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>{job.warnings.join(" ")}</span>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Executive Health & Action Queue Dock */}
          <aside
            className={
              isSpatialBento
                ? "min-w-0 space-y-4 xl:col-span-4"
                : "grid min-w-0 gap-4 md:grid-cols-2"
            }
          >
            <div className="min-w-0 rounded-3xl border border-border bg-white p-4 shadow-2xs sm:p-5">
              <h3 className="font-display text-base font-extrabold text-slate-900">
                Window Economics
              </h3>
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <OverviewStat
                  label="Upcoming Forecast"
                  value={formatCurrency(overview?.upcomingForecastRevenue, hideAmounts)}
                />
                <OverviewStat
                  label="Realized Gross"
                  value={formatCurrency(overview?.grossMargin, hideAmounts)}
                />
                <OverviewStat
                  label="Cleaning Jobs"
                  value={String(overview?.totalCleaningJobs ?? 0)}
                />
                <OverviewStat
                  label="Paid Invoices (Mo)"
                  value={formatCurrency(invoiceSummary?.paidThisMonthAmount, hideAmounts)}
                />
              </div>
            </div>

            <div className="min-w-0 rounded-3xl border border-border bg-white p-4 shadow-2xs sm:p-5">
              <h3 className="font-display text-base font-extrabold text-slate-900">
                Receivables &amp; Config Pulse
              </h3>
              <div className="mt-3 space-y-2 text-sm">
                <QueueRow label="Pending review jobs" value={String(pendingReviewJobs.length)} />
                <QueueRow label="Invoice drafts" value={String(invoiceSummary?.draftCount ?? 0)} />
                <QueueRow
                  label="Open invoices (awaiting payment)"
                  value={String(invoiceSummary?.openCount ?? 0)}
                />
                <QueueRow
                  label="Overdue invoices"
                  value={String(invoiceSummary?.overdueCount ?? 0)}
                />
                <QueueRow
                  label="Properties needing rate config"
                  value={String(unconfiguredPropertyCount)}
                />
              </div>
              {unconfiguredPropertyCount > 0 ? (
                <button
                  className="field-button secondary mt-3 inline-flex w-full items-center justify-center gap-2 px-4 text-sm"
                  onClick={() => {
                    setConfigFilter("NEEDS_CONFIG");
                    setActiveTab("configs");
                  }}
                  type="button"
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  Configure Missing Property Rates
                </button>
              ) : null}
            </div>
          </aside>
        </section>
      ) : null}

      {/* ═══════════════════════ TAB 2: WORKER PAYROLL & STATEMENTS ═══════════════════════ */}
      {activeTab === "payroll" ? (
        <section className="rounded-3xl border border-border bg-white p-4 shadow-2xs sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-extrabold text-slate-900">
                  {payrollPeriod === "WEEK"
                    ? "Weekly Payroll Statements"
                    : payrollPeriod === "MONTH"
                      ? "Monthly Payroll Statements"
                      : "Year-to-Date Payroll Statements"}
                </h2>
                <span className="pill-badge accent">Approved for Payroll</span>
              </div>
              <p className="mt-1 max-w-2xl text-sm text-slate-600">
                Approved cleaner and inspector work using the same paid-hours and recorded-time
                calculations workers see. Weekly periods run Thursday through Wednesday.
              </p>
            </div>

            <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
              <div className="grid w-full grid-cols-3 rounded-2xl border border-border bg-slate-100 p-1 sm:flex sm:w-auto">
                {(["WEEK", "MONTH", "YEAR"] as const).map((period) => (
                  <button
                    key={period}
                    className={`min-h-[44px] min-w-0 rounded-xl px-2.5 text-xs font-bold transition sm:px-3.5 ${
                      payrollPeriod === period
                        ? "bg-white text-brand-700 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                    onClick={() => {
                      setPayrollPeriod(period);
                      setPayrollAnchor(
                        period === "WEEK"
                          ? getThursday(new Date()).getTime()
                          : period === "MONTH"
                            ? startOfMonth(new Date()).getTime()
                            : startOfYear(new Date()).getTime()
                      );
                    }}
                    type="button"
                  >
                    {period === "WEEK" ? "By Week" : period === "MONTH" ? "By Month" : "YTD"}
                  </button>
                ))}
              </div>
              <div className="flex w-full items-center justify-between gap-1.5 sm:w-auto">
                <button
                  aria-label={`Previous payroll ${payrollPeriod.toLowerCase()}`}
                  className="field-button secondary inline-flex shrink-0 items-center justify-center px-3"
                  onClick={() => movePayrollPeriod(-1)}
                  type="button"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="min-w-0 flex-1 text-center text-sm font-bold text-slate-800 sm:min-w-40 sm:flex-none">
                  {payrollPeriodLabel}
                </span>
                <button
                  aria-label={`Next payroll ${payrollPeriod.toLowerCase()}`}
                  className="field-button secondary inline-flex shrink-0 items-center justify-center px-3"
                  disabled={payrollPeriodEnd > Date.now()}
                  onClick={() => movePayrollPeriod(1)}
                  type="button"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-cyan-200/80 bg-cyan-50/70 px-3.5 py-2.5 text-xs font-semibold text-cyan-950">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-700" />
            <span>
              <strong>Payroll guardrail:</strong> Approved payroll reflects jobs approved for
              payroll — it is not a payout or bank disbursement record. Multi-cleaner jobs
              automatically split combo rooms, units, and pay shares evenly.
            </span>
          </div>

          <div className="mt-4">
            {payroll === undefined ? (
              <div className="space-y-3">
                <div className="skeleton h-28 rounded-2xl" />
                <div className="skeleton h-28 rounded-2xl" />
              </div>
            ) : payroll.length === 0 ? (
              <ButterflyEmptyState
                description="No approved payroll jobs landed in this period. Switch to another week, month, or year, or approve completed jobs first."
                eyebrow="Payroll Period"
                heading="No approved payroll in this window"
              />
            ) : (
              <div className="space-y-4">
                {payroll.map((worker) => {
                  const isCollapsed = Boolean(collapsedPayees[worker.assigneeId]);
                  const payStubUrl = `/finance/pay-stub/${worker.assigneeId}/${payrollPeriodStart}/${payrollPeriod.toLowerCase()}`;

                  return (
                    <div
                      key={worker.assigneeId}
                      className="rounded-2xl border border-border bg-slate-50/75 p-4 transition hover:border-brand-200"
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-600 to-cyan-600 text-sm font-extrabold text-white shadow-xs">
                            {firstName(worker.assigneeName).slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p className="break-words text-base font-extrabold text-slate-900">
                              {firstName(worker.assigneeName)}
                            </p>
                            <p className="break-words text-sm tabular-nums text-slate-600">
                              Approved for payroll{" "}
                              <span className="font-bold text-slate-900">
                                {formatCurrency(worker.totalPayroll, hideAmounts)}
                              </span>{" "}
                              &middot; Revenue {formatCurrency(worker.totalRevenue, hideAmounts)}{" "}
                              &middot; Gross {formatCurrency(worker.grossMargin, hideAmounts)}
                            </p>
                          </div>
                        </div>

                        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:justify-end">
                          <Link
                            aria-label={`Print ${payrollPeriod.toLowerCase()} pay stub for ${worker.assigneeName}`}
                            className="field-button secondary inline-flex items-center justify-center gap-1.5 px-3 text-xs sm:gap-2 sm:px-3.5"
                            rel="noreferrer"
                            target="_blank"
                            to={payStubUrl}
                          >
                            <Printer className="h-4 w-4 shrink-0" />
                            <span className="truncate">Pay Stub / PDF</span>
                          </Link>
                          <button
                            aria-expanded={!isCollapsed}
                            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-3 text-xs font-bold text-brand-800 transition hover:bg-brand-100 sm:gap-2 sm:px-3.5"
                            onClick={() =>
                              setCollapsedPayees((current) => ({
                                ...current,
                                [worker.assigneeId]: !current[worker.assigneeId],
                              }))
                            }
                            type="button"
                          >
                            <span className="truncate">
                              {worker.jobs.length} job{worker.jobs.length === 1 ? "" : "s"}
                            </span>
                            {isCollapsed ? (
                              <ChevronDown className="h-4 w-4 shrink-0" />
                            ) : (
                              <ChevronUp className="h-4 w-4 shrink-0" />
                            )}
                          </button>
                        </div>
                      </div>

                      <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
                        <PayrollMetric
                          label="Approved Pay"
                          value={formatCurrency(worker.totalPayroll, hideAmounts)}
                        />
                        <PayrollMetric
                          label="Approved Jobs"
                          value={formatNumber(worker.jobs.length)}
                        />
                        <PayrollMetric
                          label="Combo Rooms"
                          value={formatNumber(worker.totalComboRooms)}
                        />
                        <PayrollMetric label="Units" value={formatNumber(worker.totalUnits)} />
                        <PayrollMetric
                          label="Hours Paid"
                          value={formatHours(worker.totalPaidHours)}
                        />
                        <PayrollMetric
                          label="Paid-Hour Rate"
                          value={formatCurrency(worker.paidHourlyRate, hideAmounts)}
                        />
                        <PayrollMetric
                          label="Actual Hours"
                          value={
                            worker.actualHoursJobCount > 0
                              ? formatHours(worker.totalActualHoursWorked)
                              : "--"
                          }
                        />
                        <PayrollMetric
                          accent
                          label="True Hourly Wage"
                          value={
                            worker.actualHoursJobCount > 0
                              ? formatCurrency(worker.actualHourlyWage, hideAmounts)
                              : "--"
                          }
                        />
                      </dl>

                      {worker.missingActualHoursJobCount > 0 ? (
                        <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                          Actual time is available for {worker.actualHoursJobCount} of{" "}
                          {worker.jobs.length} approved jobs; True Hourly Wage uses only the pay
                          from those timed jobs.
                        </p>
                      ) : null}

                      {!isCollapsed ? (
                        <div className="mt-3 space-y-2">
                          {worker.jobs.map((job) => (
                            <div
                              key={job.jobId}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm"
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="break-words font-bold text-slate-900">{job.propertyName}</p>
                                  <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-brand-700">
                                    {job.jobType === "INSPECTION" ? "Inspection" : "Cleaning"}
                                  </span>
                                  {(job.assignmentCount ?? 1) > 1 ? (
                                    <span className="rounded-full bg-cyan-50 px-2 py-0.5 text-[10px] font-extrabold text-cyan-800">
                                      Split {job.assignmentCount} ways
                                    </span>
                                  ) : null}
                                </div>
                                <p className="text-xs text-slate-500">
                                  {formatPerformedDate(job.completedAt)}
                                </p>
                                <p className="text-xs text-slate-600">
                                  {job.roomComboUnits ?? "--"} combos + {job.unitCount ?? "--"} unit
                                  {" | "}
                                  {formatCurrency(job.perRoomComboRate, hideAmounts)} per combo +{" "}
                                  {formatCurrency(job.unitBonus, hideAmounts)} unit pay
                                </p>
                              </div>
                              <div className="text-right">
                                <p className="font-extrabold tabular-nums text-slate-900">
                                  {formatCurrency(job.payrollAmount, hideAmounts)}
                                </p>
                                {job.inspectionId ? (
                                  <Link
                                    className="mt-1 inline-flex min-h-[44px] items-center text-xs font-bold text-brand-700 hover:underline"
                                    to={`/checklists/${job.inspectionId}`}
                                  >
                                    Open review
                                  </Link>
                                ) : null}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      ) : null}

      {/* ═══════════════════════ TAB 3: REVENUE BY PROPERTY & CLIENT ═══════════════════════ */}
      {activeTab === "revenue" ? (
        <section className="space-y-4">
          {!isSpatialBento ? (
            <div className="flex flex-col gap-2.5 rounded-2xl border border-border bg-white p-3 shadow-2xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="grid w-full grid-cols-2 gap-1.5 sm:flex sm:w-auto">
                <button
                  className={`inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition sm:px-4 sm:text-sm ${
                    revenueSubView === "properties"
                      ? "bg-brand-700 text-white shadow-2xs"
                      : "bg-slate-50 text-slate-600 hover:bg-brand-50 hover:text-brand-700"
                  }`}
                  onClick={() => setRevenueSubView("properties")}
                  type="button"
                >
                  <Building2 className="h-4 w-4 shrink-0" />
                  <span className="truncate">By Property ({revenue?.length ?? 0})</span>
                </button>
                <button
                  className={`inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition sm:px-4 sm:text-sm ${
                    revenueSubView === "clients"
                      ? "bg-brand-700 text-white shadow-2xs"
                      : "bg-slate-50 text-slate-600 hover:bg-brand-50 hover:text-brand-700"
                  }`}
                  onClick={() => setRevenueSubView("clients")}
                  type="button"
                >
                  <Users className="h-4 w-4 shrink-0" />
                  <span className="truncate">By Client ({clientSummaries.length})</span>
                </button>
              </div>
              <p className="text-xs font-medium text-slate-500">
                Client rollups use the client label saved on each property.
              </p>
            </div>
          ) : null}

          <div className={isSpatialBento ? "grid gap-4 xl:grid-cols-2" : ""}>
            {isSpatialBento || revenueSubView === "properties" ? (
              <div className="min-w-0 rounded-3xl border border-border bg-white p-4 shadow-2xs sm:p-5">
                <div className="mb-4">
                  <h2 className="font-display text-lg font-extrabold text-slate-900">
                    Revenue by Property
                  </h2>
                  <p className="text-sm text-slate-600">
                    Forecasted, pending-review, realized cleaning revenue, and gross margin.
                  </p>
                </div>
                {revenue === undefined ? (
                  <div className="space-y-3">
                    <div className="skeleton h-20 rounded-2xl" />
                    <div className="skeleton h-20 rounded-2xl" />
                  </div>
                ) : revenue.length === 0 ? (
                  <ButterflyEmptyState
                    description="No property cleaning jobs fall inside this date window."
                    eyebrow="Property Revenue"
                    heading="No property revenue yet"
                  />
                ) : (
                  <div className="space-y-2.5">
                    {revenue.map((row) => (
                      <div
                        key={row.propertyId}
                        className="rounded-2xl border border-border bg-slate-50/75 p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="break-words font-bold text-slate-900">{row.propertyName}</p>
                            <p className="text-xs font-medium text-slate-500">
                              {row.jobCount} cleaning job{row.jobCount === 1 ? "" : "s"} in range
                            </p>
                          </div>
                          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-extrabold tabular-nums text-emerald-800">
                            Gross {formatCurrency(row.grossMargin, hideAmounts)}
                          </span>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <RevenueCell
                            label="Forecast"
                            value={formatCurrency(row.forecastRevenue, hideAmounts)}
                          />
                          <RevenueCell
                            label="Pending"
                            value={formatCurrency(row.pendingReviewRevenue, hideAmounts)}
                          />
                          <RevenueCell
                            label="Realized"
                            value={formatCurrency(row.realizedRevenue, hideAmounts)}
                          />
                          <RevenueCell
                            label="Payroll"
                            value={formatCurrency(row.approvedPayroll, hideAmounts)}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            {isSpatialBento || revenueSubView === "clients" ? (
              <div className="min-w-0 rounded-3xl border border-border bg-white p-4 shadow-2xs sm:p-5">
                <div className="mb-4">
                  <h2 className="font-display text-lg font-extrabold text-slate-900">
                    Revenue &amp; Jobs by Client
                  </h2>
                  <p className="text-sm text-slate-600">
                    Rollups grouped by each property&apos;s client label across the selected window.
                  </p>
                </div>
                {jobs === undefined ? (
                  <div className="space-y-3">
                    <div className="skeleton h-20 rounded-2xl" />
                    <div className="skeleton h-20 rounded-2xl" />
                  </div>
                ) : clientSummaries.length === 0 ? (
                  <ButterflyEmptyState
                    description="No client revenue or jobs landed in this date window."
                    eyebrow="Client Revenue"
                    heading="No client activity in window"
                  />
                ) : (
                  <div className="space-y-3">
                    {clientSummaries.map((client) => (
                      <div
                        key={client.clientLabel}
                        className="rounded-2xl border border-border bg-slate-50/75 p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="break-words font-bold text-slate-900">{client.clientLabel}</p>
                            <p className="text-xs font-medium text-slate-500">
                              {client.jobs.length} cleaning job{client.jobs.length === 1 ? "" : "s"}{" "}
                              in range
                            </p>
                          </div>
                          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-extrabold tabular-nums text-emerald-800">
                            Gross {formatCurrency(client.grossMargin, hideAmounts)}
                          </span>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <RevenueCell
                            label="Forecast"
                            value={formatCurrency(client.forecastRevenue, hideAmounts)}
                          />
                          <RevenueCell
                            label="Pending"
                            value={formatCurrency(client.pendingReviewRevenue, hideAmounts)}
                          />
                          <RevenueCell
                            label="Realized"
                            value={formatCurrency(client.realizedRevenue, hideAmounts)}
                          />
                          <RevenueCell
                            label="Payroll"
                            value={formatCurrency(client.approvedPayroll, hideAmounts)}
                          />
                        </div>
                        <details className="mt-3 rounded-xl border border-border bg-white px-3 py-2">
                          <summary className="cursor-pointer py-1 text-xs font-bold text-brand-700">
                            Show {client.jobs.length} client job
                            {client.jobs.length === 1 ? "" : "s"}
                          </summary>
                          <div className="mt-2 space-y-1.5 border-t border-border pt-2">
                            {client.jobs.map((job) => (
                              <div
                                key={job.jobId}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="break-words font-bold text-slate-900">{job.propertyName}</p>
                                  <p className="text-slate-500">
                                    {formatWorkerLabel(job)} &middot;{" "}
                                    {new Date(job.scheduledStart).toLocaleDateString()} &middot;{" "}
                                    {job.jobStatus}
                                  </p>
                                </div>
                                <div className="text-right">
                                  <p className="font-extrabold tabular-nums text-slate-900">
                                    {formatCurrency(job.revenueAmount, hideAmounts)}
                                  </p>
                                  <p className="text-[11px] font-semibold text-slate-500">
                                    {statusLabel(job.financeStatus)}
                                  </p>
                                </div>
                              </div>
                            ))}
                          </div>
                        </details>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* ═══════════════════════ TAB 4: PROPERTY RATE CONFIGS ═══════════════════════ */}
      {activeTab === "configs" ? (
        <section className="rounded-3xl border border-border bg-white p-4 shadow-2xs sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-start lg:justify-between lg:gap-4">
            <div className="min-w-0">
              <h2 className="font-display text-lg font-extrabold text-slate-900">
                Property Rate &amp; Billing Configs
              </h2>
              <p className="text-sm text-slate-600">
                Set default cleaning revenue, room combo units, and how each property is billed
                (per job, monthly batch, externally auto-billed, or no invoice).
              </p>
            </div>
            <div className="flex w-full flex-col gap-2.5 lg:w-auto lg:flex-row lg:flex-wrap lg:items-center">
              <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto whitespace-nowrap px-1 pb-1 scrollbar-none sm:flex-wrap sm:overflow-visible sm:pb-0">
                {(
                  [
                    ["ALL", "All", properties?.length ?? 0],
                    ["NEEDS_CONFIG", "Needs Config", unconfiguredPropertyCount],
                    [
                      "CONFIGURED",
                      "Configured",
                      Math.max(0, (properties?.length ?? 0) - unconfiguredPropertyCount),
                    ],
                    ["MONTHLY", "Monthly", billingModeCounts.monthly],
                    ["EXTERNAL_AUTO", "Auto-billed", billingModeCounts.externalAuto],
                  ] as const
                ).map(([key, label, count]) => (
                  <button
                    key={key}
                    className={`min-h-[44px] shrink-0 rounded-full border px-3 text-xs font-bold transition ${
                      configFilter === key
                        ? "border-brand-700 bg-brand-700 text-white"
                        : "border-border bg-slate-50 text-slate-600 hover:border-brand-300 hover:text-brand-700"
                    }`}
                    onClick={() => setConfigFilter(key)}
                    type="button"
                  >
                    {label} ({count})
                  </button>
                ))}
              </div>
              <label className="relative w-full min-w-0 lg:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  aria-label="Search properties for rate configuration"
                  className="input min-w-0 max-w-full pl-9 text-sm"
                  onChange={(event) => setConfigSearch(event.target.value)}
                  placeholder="Search property or client..."
                  type="search"
                  value={configSearch}
                />
              </label>
            </div>
          </div>

          {/* 1-Click Bulk Billing Setup Bar */}
          <div className="mt-4 rounded-2xl border border-cyan-200/80 bg-[linear-gradient(135deg,#ecfeff_0%,#ffffff_55%,#fdf2f8_100%)] p-3.5 sm:p-4">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-extrabold uppercase tracking-wider text-cyan-800">
                  1-Click Bulk Billing Rule by Client
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  Apply a default billing method across an entire client group (for example, set all{" "}
                  <strong>Great Ocean</strong> units to <strong>Auto-billed externally</strong>).
                  Revenue &amp; payroll stay tracked.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:flex xl:shrink-0 xl:items-end">
                <label className="min-w-0 text-xs font-bold text-slate-700 xl:w-64">
                  Client / Account Group
                  <select
                    aria-label="Bulk billing client group"
                    className="input mt-1 min-h-[44px] bg-white text-sm"
                    onChange={(event) => setBulkTargetKey(event.target.value)}
                    value={bulkTargetKey}
                  >
                    <option value="">
                      {bulkTargetOptions.length === 0
                        ? "Add client labels to properties first"
                        : "Select client group..."}
                    </option>
                    {bulkTargetOptions.map((option) => (
                      <option key={option.key} value={option.key}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="min-w-0 text-xs font-bold text-slate-700 xl:w-56">
                  Billing Method
                  <select
                    aria-label="Bulk billing method"
                    className="input mt-1 min-h-[44px] bg-white text-sm"
                    onChange={(event) => setBulkBillingMode(event.target.value as BillingMode)}
                    value={bulkBillingMode}
                  >
                    {BILLING_MODE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="field-button primary inline-flex min-h-[44px] items-center justify-center gap-1.5 px-4 text-xs sm:col-span-2 xl:col-span-1 xl:shrink-0"
                  disabled={!selectedBulkTarget || applyingBulkBilling}
                  onClick={() => void handleBulkApplyBillingMode()}
                  type="button"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  {applyingBulkBilling
                    ? "Applying..."
                    : selectedBulkTarget
                      ? `Apply to ${selectedBulkTarget.count} ${selectedBulkTarget.count === 1 ? "Property" : "Properties"}`
                      : "Apply Billing Rule"}
                </button>
              </div>
            </div>
          </div>

          <div className="mt-4">
            {properties === undefined || propertyConfigs === undefined ? (
              <div className="space-y-3">
                <div className="skeleton h-24 rounded-2xl" />
                <div className="skeleton h-24 rounded-2xl" />
              </div>
            ) : filteredConfigProperties.length === 0 ? (
              <ButterflyEmptyState
                description="Try clearing your search term or switching between All, Needs Config, and Configured."
                eyebrow="Rate Configs"
                heading="No matching properties"
              />
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {filteredConfigProperties.map((property) => {
                  const key = String(property._id);
                  const existing = configByPropertyId.get(key);
                  const draft = getDraftForProperty(property);
                  const isDirty = Boolean(configDrafts[key]);
                  const isSaving = savingPropertyId === key;

                  return (
                    <div
                      key={property._id}
                      className={`min-w-0 rounded-2xl border p-4 transition ${
                        existing
                          ? "border-border bg-slate-50/70"
                          : "border-amber-200 bg-amber-50/40"
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="break-words font-bold text-slate-900">{property.name}</p>
                            {existing ? (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                                <CheckCircle2 className="h-3 w-3" />
                                Configured
                              </span>
                            ) : (
                              <span className="shrink-0 rounded-full border border-amber-200 bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                                Needs Rate Config
                              </span>
                            )}
                            {property.billingMode && property.billingMode !== "PER_JOB" ? (
                              <span
                                className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold ${getBillingModeMeta(property.billingMode).pillClass}`}
                              >
                                {getBillingModeMeta(property.billingMode).shortLabel}
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-0.5 break-words text-xs text-slate-500">
                            {property.clientLabel ? `${property.clientLabel} · ` : ""}
                            {property.address}
                            {property.bedrooms !== undefined || property.bathrooms !== undefined
                              ? ` · ${property.bedrooms ?? "?"} bd / ${property.bathrooms ?? "?"} ba`
                              : ""}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <label className="min-w-0 text-xs font-bold text-slate-700">
                          Cleaning Revenue / Job ($)
                          <input
                            className="input mt-1 min-w-0 max-w-full bg-white text-sm"
                            min="0.01"
                            onChange={(event) =>
                              updatePropertyDraft(property, {
                                cleaningRevenuePerJob: event.target.value,
                              })
                            }
                            placeholder="e.g. 165.00"
                            step="0.01"
                            type="number"
                            value={draft.cleaningRevenuePerJob}
                          />
                        </label>
                        <label className="min-w-0 text-xs font-bold text-slate-700">
                          Room Combo Units
                          <input
                            className="input mt-1 min-w-0 max-w-full bg-white text-sm"
                            min="0.5"
                            onChange={(event) =>
                              updatePropertyDraft(property, {
                                roomComboUnits: event.target.value,
                              })
                            }
                            placeholder="e.g. 4"
                            step="0.5"
                            type="number"
                            value={draft.roomComboUnits}
                          />
                        </label>
                        <label className="min-w-0 text-xs font-bold text-slate-700">
                          Billing Method
                          <select
                            aria-label={`Billing method for ${property.name}`}
                            className="input mt-1 min-w-0 max-w-full bg-white text-sm"
                            disabled={savingBillingPropertyId === key}
                            onChange={(event) =>
                              void handleQuickPropertyBillingMode(
                                property,
                                event.target.value as BillingMode
                              )
                            }
                            value={property.billingMode ?? "PER_JOB"}
                          >
                            {BILLING_MODE_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-end">
                        <label className="min-w-0 flex-1 text-xs font-bold text-slate-700">
                          Rate Notes (optional)
                          <input
                            className="input mt-1 min-w-0 max-w-full bg-white text-sm"
                            onChange={(event) =>
                              updatePropertyDraft(property, { notes: event.target.value })
                            }
                            placeholder="Linen fee, B2B note, or seasonal tier..."
                            type="text"
                            value={draft.notes}
                          />
                        </label>
                        <button
                          className={`field-button inline-flex w-full items-center justify-center gap-1.5 px-4 text-xs sm:w-auto sm:shrink-0 ${
                            isDirty || !existing ? "primary" : "secondary"
                          }`}
                          disabled={isSaving}
                          onClick={() => void handleSavePropertyConfig(property)}
                          type="button"
                        >
                          <Save className="h-4 w-4 shrink-0" />
                          {isSaving ? "Saving..." : existing ? "Save Rate" : "Set Rate"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function MetricCard({
  className,
  detail,
  icon,
  label,
  tone = "brand",
  value,
}: {
  className?: string;
  detail?: string;
  icon: ReactNode;
  label: string;
  tone?: "brand" | "amber" | "emerald" | "cyan" | "slate";
  value: string;
}) {
  const toneStyles = {
    brand: {
      card: "border-brand-200/80 bg-white",
      badge: "bg-brand-50 text-brand-700",
    },
    amber: {
      card: "border-amber-200/80 bg-white",
      badge: "bg-amber-50 text-amber-700",
    },
    emerald: {
      card: "border-emerald-200/80 bg-white",
      badge: "bg-emerald-50 text-emerald-700",
    },
    cyan: {
      card: "border-cyan-200/80 bg-white",
      badge: "bg-cyan-50 text-cyan-700",
    },
    slate: {
      card: "border-slate-200/90 bg-white",
      badge: "bg-slate-100 text-slate-700",
    },
  }[tone];

  return (
    <div
      className={`min-w-0 rounded-2xl border p-3.5 shadow-2xs transition hover:shadow-sm sm:p-4 ${toneStyles.card} ${className ?? ""}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 text-[10px] font-extrabold uppercase leading-tight tracking-wider text-slate-500 sm:text-[11px]">
          {label}
        </span>
        <div className={`inline-flex shrink-0 rounded-xl p-1.5 sm:p-2 ${toneStyles.badge}`}>{icon}</div>
      </div>
      <p className="mt-2 break-words text-xl font-extrabold tabular-nums text-slate-900 sm:mt-2.5 sm:text-2xl">{value}</p>
      {detail ? <p className="mt-1 break-words text-[11px] leading-snug text-slate-500 sm:text-xs">{detail}</p> : null}
    </div>
  );
}

function OverviewStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-border bg-slate-50/80 p-3">
      <p className="text-[11px] font-bold uppercase leading-tight tracking-wider text-slate-500">{label}</p>
      <p className="mt-1 break-words text-base font-extrabold tabular-nums text-slate-900 sm:text-lg">{value}</p>
    </div>
  );
}

function QueueRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-slate-50/80 px-3 py-2.5">
      <span className="min-w-0 break-words font-medium text-slate-700">{label}</span>
      <span className="shrink-0 font-extrabold tabular-nums text-slate-900">{value}</span>
    </div>
  );
}

function RevenueCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-white px-2.5 py-2 text-sm sm:px-3">
      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-0.5 break-words font-extrabold tabular-nums text-slate-900">{value}</p>
    </div>
  );
}

function PayrollMetric({
  accent = false,
  label,
  value,
}: {
  accent?: boolean;
  label: string;
  value: string;
}) {
  return (
    <div
      className={`min-w-0 rounded-xl border px-2.5 py-2 text-center sm:px-3 ${
        accent ? "border-emerald-200 bg-emerald-50/70" : "border-border bg-white"
      }`}
    >
      <dt className="text-[10px] font-bold uppercase leading-tight tracking-wide text-slate-500">{label}</dt>
      <dd
        className={`mt-1 break-words text-sm font-extrabold tabular-nums ${
          accent ? "text-emerald-700" : "text-slate-900"
        }`}
      >
        {value}
      </dd>
    </div>
  );
}
