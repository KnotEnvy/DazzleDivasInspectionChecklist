import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  Building2,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleDollarSign,
  Clock3,
  FilePlus2,
  Info,
  Link2,
  Mail,
  Pencil,
  Plus,
  ReceiptText,
  Search,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { ButterflyEmptyState } from "@/components/ButterflyEmptyState";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { useEdition } from "@/editions/EditionContext";
import { getBillingModeMeta, type BillingMode } from "@/lib/billingModes";

type InvoiceFilter = "ALL" | "DRAFT" | "OPEN" | "OVERDUE" | "PAID" | "VOID";

type InvoiceClient = {
  _id: string;
  name: string;
  billingContactName?: string;
  billingEmail?: string;
  billingAddress: string;
  paymentTerms: string;
  defaultDueDays: number;
  propertyIds: string[];
  notes?: string;
  isActive: boolean;
};

type InvoiceListRow = {
  _id: string;
  invoiceNumber: string;
  clientName: string;
  issueDate: number;
  dueDate: number;
  total: number;
  lineCount: number;
  displayStatus: Exclude<InvoiceFilter, "ALL">;
};

type ClientPropertyOption = {
  _id: string;
  name: string;
  address: string;
  clientLabel?: string;
  billingMode?: BillingMode;
  assignedClientId?: string;
};

type MonthlyBatchSummary = {
  selectedYearMonth: string;
  selectedMonthLabel: string;
  availableMonths: Array<{
    yearMonth: string;
    label: string;
    jobCount: number;
    totalRevenue: number;
    clientCount: number;
    unmappedJobCount: number;
  }>;
  readyClientBatches: Array<{
    clientId: string;
    clientName: string;
    paymentTerms: string;
    defaultDueDays: number;
    yearMonth: string;
    monthLabel: string;
    jobCount: number;
    totalRevenue: number;
    propertyIds: string[];
    propertyNames: string[];
    jobs: Array<{
      jobId: string;
      propertyId: string;
      propertyName: string;
      serviceDate: number;
      revenueAmount: number;
      description: string;
    }>;
  }>;
  unmappedGroups: Array<{
    groupKey: string;
    suggestedClientName: string;
    clientLabel?: string;
    yearMonth: string;
    monthLabel: string;
    jobCount: number;
    totalRevenue: number;
    propertyIds: string[];
    propertyNames: string[];
    jobs: Array<{
      jobId: string;
      propertyId: string;
      propertyName: string;
      serviceDate: number;
      revenueAmount: number;
      description: string;
    }>;
  }>;
  totals: {
    readyJobCount: number;
    readyClientCount: number;
    readyTotalRevenue: number;
    unmappedJobCount: number;
    unmappedTotalRevenue: number;
    totalMonthlyJobsInMonth: number;
    totalMonthlyRevenueInMonth: number;
  };
};

type ClientDraft = {
  clientId?: string;
  name: string;
  billingContactName: string;
  billingEmail: string;
  billingAddress: string;
  paymentTerms: string;
  defaultDueDays: string;
  propertyIds: string[];
  notes: string;
  isActive: boolean;
};

const EMPTY_CLIENT: ClientDraft = {
  name: "",
  billingContactName: "",
  billingEmail: "",
  billingAddress: "",
  paymentTerms: "Due on Delivery",
  defaultDueDays: "0",
  propertyIds: [],
  notes: "",
  isActive: true,
};

function formatCurrency(value?: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(value ?? 0);
}

function formatDate(value: number) {
  return new Date(value).toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function statusLeftBorder(status: Exclude<InvoiceFilter, "ALL">) {
  if (status === "PAID") return "border-l-emerald-500";
  if (status === "OVERDUE") return "border-l-rose-500";
  if (status === "OPEN") return "border-l-sky-500";
  if (status === "VOID") return "border-l-slate-300";
  return "border-l-amber-400";
}

function statusTone(status: InvoiceFilter) {
  if (status === "PAID") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "OVERDUE") return "border-rose-200 bg-rose-50 text-rose-700";
  if (status === "OPEN") return "border-sky-200 bg-sky-50 text-sky-700";
  if (status === "VOID") return "border-slate-300 bg-slate-100 text-slate-600";
  return "border-amber-200 bg-amber-50 text-amber-800";
}

function statusDisplayLabel(status: Exclude<InvoiceFilter, "ALL">) {
  if (status === "OPEN") return "OPEN · Awaiting Payment";
  return status;
}

export function InvoicesPage() {
  const { edition } = useEdition();
  const isSpatialBento = edition === "edition-2";
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTabParam = searchParams.get("tab");

  const [view, setView] = useState<"invoices" | "monthly" | "clients">(
    initialTabParam === "monthly"
      ? "monthly"
      : initialTabParam === "clients"
        ? "clients"
        : "invoices"
  );
  const [selectedYearMonth, setSelectedYearMonth] = useState<string | undefined>(undefined);
  const [creatingBatchClientId, setCreatingBatchClientId] = useState<string | null>(null);

  useEffect(() => {
    const tab = searchParams.get("tab");
    if (tab === "monthly") {
      setView("monthly");
    } else if (tab === "clients") {
      setView("clients");
    }
  }, [searchParams]);

  function selectView(nextView: "invoices" | "monthly" | "clients") {
    setView(nextView);
    const nextParams = new URLSearchParams(searchParams);
    if (nextView === "invoices") {
      nextParams.delete("tab");
    } else {
      nextParams.set("tab", nextView);
    }
    setSearchParams(nextParams, { replace: true });
  }

  const invoices = useQuery(api.invoices.listInvoices, {}) as InvoiceListRow[] | undefined;
  const clients = useQuery(api.invoices.listClients, { includeInactive: true }) as
    | InvoiceClient[]
    | undefined;
  const properties = useQuery(api.invoices.listClientPropertyOptions, {}) as
    | ClientPropertyOption[]
    | undefined;
  const summary = useQuery(api.invoices.getFinanceSummary, {});
  const monthlyBatch = useQuery(
    api.invoices.listMonthlyBatchSummary,
    selectedYearMonth ? { yearMonth: selectedYearMonth } : {}
  ) as MonthlyBatchSummary | undefined;
  const upsertClient = useMutation(api.invoices.upsertClient);
  const createMonthlyBatchDraft = useMutation(api.invoices.createMonthlyBatchDraft);

  const [clientsDrawerOpen, setClientsDrawerOpen] = useState(true);
  const [filter, setFilter] = useState<InvoiceFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [clientSearch, setClientSearch] = useState("");
  const [clientDraft, setClientDraft] = useState<ClientDraft | null>(null);
  const [savingClient, setSavingClient] = useState(false);

  const statusCounts = useMemo(() => {
    const counts: Record<InvoiceFilter, number> = {
      ALL: invoices?.length ?? 0,
      DRAFT: 0,
      OPEN: 0,
      OVERDUE: 0,
      PAID: 0,
      VOID: 0,
    };
    for (const invoice of invoices ?? []) {
      counts[invoice.displayStatus] += 1;
    }
    return counts;
  }, [invoices]);

  const filteredInvoices = useMemo(() => {
    if (!invoices) return [];
    const normalizedQuery = searchQuery.trim().toLowerCase();
    return invoices.filter((invoice) => {
      if (filter !== "ALL" && invoice.displayStatus !== filter) {
        return false;
      }
      if (normalizedQuery.length > 0) {
        return (
          invoice.invoiceNumber.toLowerCase().includes(normalizedQuery) ||
          invoice.clientName.toLowerCase().includes(normalizedQuery)
        );
      }
      return true;
    });
  }, [filter, invoices, searchQuery]);

  const filteredClients = useMemo(() => {
    if (!clients) return [];
    const term = clientSearch.trim().toLowerCase();
    if (!term) return clients;
    return clients.filter(
      (client) =>
        client.name.toLowerCase().includes(term) ||
        (client.billingContactName ?? "").toLowerCase().includes(term) ||
        (client.billingEmail ?? "").toLowerCase().includes(term) ||
        client.billingAddress.toLowerCase().includes(term)
    );
  }, [clientSearch, clients]);

  function editClient(client: InvoiceClient) {
    setClientDraft({
      clientId: client._id,
      name: client.name,
      billingContactName: client.billingContactName ?? "",
      billingEmail: client.billingEmail ?? "",
      billingAddress: client.billingAddress,
      paymentTerms: client.paymentTerms,
      defaultDueDays: String(client.defaultDueDays),
      propertyIds: client.propertyIds,
      notes: client.notes ?? "",
      isActive: client.isActive,
    });
  }

  async function handleSaveClient() {
    if (!clientDraft) return;
    const defaultDueDays = Number(clientDraft.defaultDueDays);
    if (!clientDraft.name.trim() || !clientDraft.billingAddress.trim()) {
      toast.error("Client name and billing address are required");
      return;
    }
    if (!Number.isInteger(defaultDueDays) || defaultDueDays < 0) {
      toast.error("Default due days must be zero or greater");
      return;
    }

    setSavingClient(true);
    try {
      await upsertClient({
        clientId: clientDraft.clientId as Id<"invoiceClients"> | undefined,
        name: clientDraft.name,
        billingContactName: clientDraft.billingContactName || undefined,
        billingEmail: clientDraft.billingEmail || undefined,
        billingAddress: clientDraft.billingAddress,
        paymentTerms: clientDraft.paymentTerms,
        defaultDueDays,
        propertyIds: clientDraft.propertyIds as Id<"properties">[],
        notes: clientDraft.notes || undefined,
        isActive: clientDraft.isActive,
      });
      toast.success(clientDraft.clientId ? "Billing client updated" : "Billing client created");
      setClientDraft(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save billing client");
    } finally {
      setSavingClient(false);
    }
  }

  async function handleBuildMonthlyBatchDraft(
    batch: MonthlyBatchSummary["readyClientBatches"][number]
  ) {
    setCreatingBatchClientId(batch.clientId);
    try {
      const result = await createMonthlyBatchDraft({
        clientId: batch.clientId as Id<"invoiceClients">,
        yearMonth: batch.yearMonth,
        jobIds: batch.jobs.map((job) => job.jobId as Id<"jobs">),
      });
      toast.success(
        `Draft Invoice #${result.invoiceNumber} created with ${result.jobCount} ${
          result.jobCount === 1 ? "job" : "jobs"
        }`
      );
      navigate(`/invoices/${result.invoiceId}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to build monthly invoice draft");
    } finally {
      setCreatingBatchClientId(null);
    }
  }

  function openLinkUnmappedMonthlyGroup(group: MonthlyBatchSummary["unmappedGroups"][number]) {
    setClientDraft({
      ...EMPTY_CLIENT,
      name: group.suggestedClientName,
      paymentTerms: "Monthly Statement — Due on Receipt",
      propertyIds: group.propertyIds,
    });
  }

  const whisperText =
    summary && summary.overdueCount > 0
      ? `${summary.overdueCount} overdue invoice${summary.overdueCount === 1 ? "" : "s"} to review`
      : summary && summary.openCount > 0
        ? `${summary.openCount} open awaiting payment`
        : "Receivables ledger crisp & tidy!";

  const clientDirectoryBlock = (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-extrabold text-slate-900">
            Billing Clients Directory
          </h2>
          <p className="text-sm text-slate-600">
            Save bill-to details and map each client to the properties they pay for.
          </p>
        </div>
        <button
          className="field-button secondary inline-flex w-full items-center justify-center gap-2 px-4 text-sm sm:w-auto"
          onClick={() => setClientDraft({ ...EMPTY_CLIENT })}
          type="button"
        >
          <Plus className="h-4 w-4 shrink-0" />
          Add Client
        </button>
      </div>

      <label className="relative block w-full sm:max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          aria-label="Search billing clients"
          className="input min-w-0 max-w-full pl-9 text-sm"
          onChange={(event) => setClientSearch(event.target.value)}
          placeholder="Search client, contact, or email..."
          type="search"
          value={clientSearch}
        />
      </label>

      {clients === undefined ? (
        <div className="space-y-2.5">
          <div className="skeleton h-24 rounded-2xl" />
          <div className="skeleton h-24 rounded-2xl" />
        </div>
      ) : filteredClients.length === 0 ? (
        <ButterflyEmptyState
          action={
            clients.length === 0 ? (
              <button
                className="field-button primary inline-flex items-center gap-2 px-4 text-sm"
                onClick={() => setClientDraft({ ...EMPTY_CLIENT })}
                type="button"
              >
                <Users className="h-4 w-4" />
                Add First Billing Client
              </button>
            ) : undefined
          }
          description={
            clients.length === 0
              ? "Add a billing client and link their properties before creating your first invoice."
              : "No billing clients match that search query."
          }
          eyebrow="Billing Directory"
          heading={clients.length === 0 ? "No billing clients yet" : "No matching clients"}
        />
      ) : (
        <div className={isSpatialBento && view === "invoices" ? "space-y-2.5" : "grid gap-3 lg:grid-cols-2"}>
          {filteredClients.map((client) => (
            <div
              className="min-w-0 rounded-2xl border border-border bg-white p-4 shadow-2xs transition hover:border-brand-200 hover:shadow-sm"
              key={client._id}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="break-words font-bold text-slate-900">{client.name}</p>
                    {!client.isActive ? (
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                        INACTIVE
                      </span>
                    ) : null}
                  </div>
                  {client.billingContactName ? (
                    <p className="mt-0.5 break-words text-xs font-semibold text-slate-700">
                      {client.billingContactName}
                    </p>
                  ) : null}
                  <p className="mt-1 whitespace-pre-line break-words text-xs leading-relaxed text-slate-600">
                    {client.billingAddress}
                  </p>
                  {client.billingEmail ? (
                    <p className="mt-1.5 flex max-w-full items-center gap-1.5 text-xs font-semibold text-brand-700">
                      <Mail className="h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 break-all">{client.billingEmail}</span>
                    </p>
                  ) : null}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-slate-600">
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5">
                      {client.paymentTerms}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-0.5 text-brand-700">
                      <Building2 className="h-3 w-3" />
                      {client.propertyIds.length} propert
                      {client.propertyIds.length === 1 ? "y" : "ies"}
                    </span>
                  </div>
                </div>
                <button
                  aria-label={`Edit ${client.name}`}
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-border bg-slate-50 text-slate-600 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
                  onClick={() => editClient(client)}
                  type="button"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="animate-fade-in space-y-5">
      {/* ── Luminous Receivables Header ── */}
      <section
        className={`relative overflow-hidden rounded-3xl border p-4 shadow-sm sm:p-6 ${
          isSpatialBento
            ? "border-cyan-200/80 bg-[linear-gradient(135deg,#ffffff_0%,#fdf2f8_45%,#ecfeff_100%)]"
            : "border-brand-200/80 bg-gradient-to-br from-white via-brand-50/45 to-cyan-50/45"
        }`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-brand-200/25 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-14 left-1/3 h-40 w-40 rounded-full bg-cyan-200/25 blur-2xl"
        />

        <div className="relative flex flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-start lg:justify-between">
          <div className="flex min-w-0 flex-wrap items-start gap-3 sm:gap-4">
            <DazzleButterfly
              className="shrink-0"
              interactive
              mood={summary && summary.overdueCount === 0 ? "flutter" : "idle"}
              size="md"
              whisper={whisperText}
            />
            <div className="min-w-0 flex-[1_1_16rem]">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-border bg-white/90 px-3.5 text-xs font-bold text-slate-700 transition hover:border-brand-300 hover:text-brand-700"
                  to="/finance"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Finance
                </Link>
                <span className="pill-badge">
                  <Sparkles className="h-3 w-3" />
                  Accounts Receivable
                </span>
              </div>
              <h1 className="mt-2 font-display text-xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                Invoices &amp; Client Billing
              </h1>
              <p className="mt-1 max-w-2xl text-sm text-slate-600">
                Draft job-backed or manual invoices, print or save PDFs to deliver externally, and
                record payments as they arrive.
              </p>
            </div>
          </div>

          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <button
              className="field-button secondary inline-flex items-center justify-center gap-1.5 px-3 text-xs sm:gap-2 sm:px-4 sm:text-sm"
              onClick={() => setClientDraft({ ...EMPTY_CLIENT })}
              type="button"
            >
              <Users className="h-4 w-4 shrink-0" />
              <span className="truncate">New Client</span>
            </button>
            <Link
              className="field-button primary inline-flex items-center justify-center gap-1.5 px-3 text-xs shadow-sm sm:gap-2 sm:px-5 sm:text-sm"
              to="/invoices/new"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span className="truncate">New Invoice Draft</span>
            </Link>
          </div>
        </div>

        {/* Preserved Domain Guardrail Notice */}
        <div className="relative mt-4 flex items-start gap-2.5 rounded-2xl border border-sky-200/80 bg-white/85 px-3.5 py-2.5 text-xs font-semibold text-slate-700">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
          <span className="min-w-0">
            <strong>Manual delivery guardrail:</strong> Marking an invoice <strong>OPEN</strong>{" "}
            means it is issued and awaiting payment — nothing is emailed, sent, or delivered
            automatically from here. Use <strong>Print / Save PDF</strong> inside an invoice to
            share it, and record payments here once received.
          </span>
        </div>
      </section>

      {/* ── 4 Receivables KPI Tiles ── */}
      <section className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
        <MetricCard
          detail={`${summary?.openCount ?? 0} open · issued, awaiting payment`}
          icon={<CircleDollarSign className="h-4 w-4 sm:h-5 sm:w-5" />}
          label="Issued / Open"
          tone="sky"
          value={formatCurrency(summary?.outstandingAmount)}
        />
        <MetricCard
          detail={`${summary?.overdueCount ?? 0} past due date`}
          icon={<Clock3 className="h-4 w-4 sm:h-5 sm:w-5" />}
          label="Overdue"
          tone="rose"
          value={formatCurrency(summary?.overdueAmount)}
        />
        <MetricCard
          detail="Saved drafts not issued yet"
          icon={<FilePlus2 className="h-4 w-4 sm:h-5 sm:w-5" />}
          label="Drafts"
          tone="amber"
          value={String(summary?.draftCount ?? 0)}
        />
        <MetricCard
          detail="Payments recorded on invoices this month"
          icon={<CheckCircle2 className="h-4 w-4 sm:h-5 sm:w-5" />}
          label="Recorded Paid This Month"
          tone="emerald"
          value={formatCurrency(summary?.paidThisMonthAmount)}
        />
      </section>

      {/* ── Segmented View Switcher ── */}
      <section className="flex flex-col gap-2 rounded-2xl border border-border bg-white p-2 shadow-2xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
        <div className="grid w-full grid-cols-3 gap-1.5 sm:flex sm:w-auto sm:flex-wrap" role="tablist">
          <button
            aria-label="Invoices Ledger"
            aria-selected={view === "invoices"}
            className={`inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-bold transition sm:gap-2 sm:px-4 sm:text-sm ${
              view === "invoices"
                ? "bg-brand-700 text-white shadow-2xs"
                : "bg-slate-50 text-slate-600 hover:bg-brand-50 hover:text-brand-700"
            }`}
            onClick={() => selectView("invoices")}
            role="tab"
            type="button"
          >
            <ReceiptText className="h-4 w-4 shrink-0" />
            <span className="truncate sm:hidden">Invoices</span>
            <span className="hidden sm:inline">Invoices Ledger</span>
            {invoices ? (
              <span
                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums sm:px-2 sm:text-xs ${
                  view === "invoices"
                    ? "bg-white/20 text-white"
                    : "bg-brand-50 text-brand-700"
                }`}
              >
                {invoices.length}
              </span>
            ) : null}
          </button>
          <button
            aria-label="Monthly Batch"
            aria-selected={view === "monthly"}
            className={`inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-bold transition sm:gap-2 sm:px-4 sm:text-sm ${
              view === "monthly"
                ? "bg-brand-700 text-white shadow-2xs"
                : "bg-slate-50 text-slate-600 hover:bg-brand-50 hover:text-brand-700"
            }`}
            onClick={() => selectView("monthly")}
            role="tab"
            type="button"
          >
            <CalendarRange className="h-4 w-4 shrink-0" />
            <span className="truncate sm:hidden">Monthly</span>
            <span className="hidden sm:inline">Monthly Batch</span>
            {(summary?.monthlyBatchReadyJobCount ?? 0) > 0 ? (
              <span
                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums sm:px-2 sm:text-xs ${
                  view === "monthly"
                    ? "bg-white/20 text-white"
                    : "bg-cyan-100 text-cyan-800"
                }`}
              >
                {summary?.monthlyBatchReadyJobCount}
              </span>
            ) : null}
          </button>
          <button
            aria-label="Billing Clients Directory"
            aria-selected={view === "clients"}
            className={`inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-bold transition sm:gap-2 sm:px-4 sm:text-sm ${
              view === "clients"
                ? "bg-brand-700 text-white shadow-2xs"
                : "bg-slate-50 text-slate-600 hover:bg-brand-50 hover:text-brand-700"
            }`}
            onClick={() => selectView("clients")}
            role="tab"
            type="button"
          >
            <Users className="h-4 w-4 shrink-0" />
            <span className="truncate sm:hidden">Clients</span>
            <span className="hidden sm:inline">Billing Clients Directory</span>
            {clients ? (
              <span
                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums sm:px-2 sm:text-xs ${
                  view === "clients"
                    ? "bg-white/20 text-white"
                    : "bg-slate-200/80 text-slate-700"
                }`}
              >
                {clients.length}
              </span>
            ) : null}
          </button>
        </div>

        {isSpatialBento && view === "invoices" ? (
          <button
            aria-expanded={clientsDrawerOpen}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-border bg-slate-50 px-3.5 text-xs font-bold text-slate-700 transition hover:border-brand-300 hover:text-brand-700 sm:w-auto"
            onClick={() => setClientsDrawerOpen((current) => !current)}
            type="button"
          >
            <Users className="h-4 w-4 shrink-0" />
            {clientsDrawerOpen ? "Hide Client Dock" : "Show Client Dock"}
            {clientsDrawerOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0" />
            )}
          </button>
        ) : null}
      </section>

      {/* ── Main Content ── */}
      {view === "invoices" ? (
        <div
          className={
            isSpatialBento && clientsDrawerOpen
              ? "grid gap-4 xl:grid-cols-12"
              : "space-y-4"
          }
        >
          <section
            className={`min-w-0 space-y-4 ${
              isSpatialBento && clientsDrawerOpen ? "xl:col-span-8" : ""
            }`}
          >
            {/* Status Filter Pills + Search */}
            <div className="flex flex-col gap-2.5 rounded-2xl border border-border bg-white p-3 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
              <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto whitespace-nowrap px-1 pb-1 scrollbar-none lg:flex-wrap lg:overflow-visible lg:pb-0">
                {(["ALL", "DRAFT", "OPEN", "OVERDUE", "PAID", "VOID"] as InvoiceFilter[]).map(
                  (status) => (
                    <button
                      className={`min-h-[44px] shrink-0 rounded-full border px-3.5 text-xs font-bold transition ${
                        filter === status
                          ? "border-brand-700 bg-brand-700 text-white shadow-2xs"
                          : "border-border bg-slate-50 text-slate-600 hover:border-brand-300 hover:text-brand-700"
                      }`}
                      key={status}
                      onClick={() => setFilter(status)}
                      type="button"
                    >
                      {status}{" "}
                      <span className="tabular-nums opacity-80">({statusCounts[status]})</span>
                    </button>
                  )
                )}
              </div>
              <label className="relative w-full min-w-0 lg:w-64 lg:shrink-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  aria-label="Search invoices"
                  className="input min-w-0 max-w-full pl-9 text-sm"
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search # or client..."
                  type="search"
                  value={searchQuery}
                />
              </label>
            </div>

            {invoices === undefined ? (
              <div className="space-y-2.5">
                <div className="skeleton h-24 rounded-2xl" />
                <div className="skeleton h-24 rounded-2xl" />
                <div className="skeleton h-24 rounded-2xl" />
              </div>
            ) : filteredInvoices.length === 0 ? (
              <ButterflyEmptyState
                action={
                  <Link
                    className="field-button primary inline-flex items-center gap-2 px-4 text-sm"
                    to="/invoices/new"
                  >
                    <Plus className="h-4 w-4" />
                    New Invoice Draft
                  </Link>
                }
                description="Create a manual invoice draft or import approved completed jobs for any billing client."
                eyebrow="Receivables"
                heading={
                  searchQuery.trim().length > 0
                    ? "No invoices match your search"
                    : filter === "ALL"
                      ? "No invoices yet"
                      : `No ${filter.toLowerCase()} invoices`
                }
              />
            ) : (
              <div className="space-y-2.5">
                {filteredInvoices.map((invoice) => (
                  <Link
                    className={`group block rounded-2xl border border-border border-l-4 bg-white p-4 shadow-2xs transition hover:border-brand-300 hover:shadow-sm ${statusLeftBorder(
                      invoice.displayStatus
                    )}`}
                    key={invoice._id}
                    to={`/invoices/${invoice._id}`}
                  >
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-extrabold text-slate-900">
                            Invoice #{invoice.invoiceNumber}
                          </p>
                          <span
                            className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusTone(
                              invoice.displayStatus
                            )}`}
                          >
                            {statusDisplayLabel(invoice.displayStatus)}
                          </span>
                        </div>
                        <p className="mt-1 break-words text-sm font-bold text-slate-700">
                          {invoice.clientName}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Issued {formatDate(invoice.issueDate)} &middot; Due{" "}
                          {formatDate(invoice.dueDate)} &middot; {invoice.lineCount} item
                          {invoice.lineCount === 1 ? "" : "s"}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-2 sm:justify-end sm:border-t-0 sm:pt-0">
                        <div className="text-left sm:text-right">
                          <p className="text-lg font-black tabular-nums text-slate-900 sm:text-xl">
                            {formatCurrency(invoice.total)}
                          </p>
                          <span className="text-[11px] font-bold text-brand-700 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
                            Open studio
                          </span>
                        </div>
                        <ChevronRight className="h-5 w-5 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-brand-700" />
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {isSpatialBento && clientsDrawerOpen ? (
            <aside className="min-w-0 rounded-3xl border border-border bg-white/95 p-4 shadow-2xs xl:col-span-4">
              {clientDirectoryBlock}
            </aside>
          ) : null}
        </div>
      ) : view === "monthly" ? (
        <section className="min-w-0 space-y-4 rounded-3xl border border-border bg-white p-4 shadow-2xs sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-extrabold text-slate-900 sm:text-xl">
                  Monthly Statement Batch
                </h2>
                <span className="rounded-full border border-cyan-200 bg-cyan-50 px-2.5 py-0.5 text-[11px] font-bold text-cyan-800">
                  1-Click Monthly Rollup
                </span>
              </div>
              <p className="mt-1 max-w-2xl text-sm text-slate-600">
                Properties marked <strong>Monthly statement</strong> (like HBR310 or OCW507) quietly
                accumulate approved cleans here all month — zero nagging on jobs or History. Build a
                consolidated draft invoice whenever you&apos;re ready.
              </p>
            </div>
            <Link
              className="field-button secondary inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 text-xs sm:w-auto"
              to="/finance?tab=configs"
            >
              <Building2 className="h-4 w-4 shrink-0" />
              Manage Property Billing Modes
            </Link>
          </div>

          {/* Month Selector Pills */}
          {monthlyBatch ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-cyan-200/70 bg-cyan-50/40 p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto whitespace-nowrap px-1 pb-1 scrollbar-none sm:flex-wrap sm:overflow-visible sm:pb-0">
                {monthlyBatch.availableMonths.map((month) => {
                  const active = month.yearMonth === monthlyBatch.selectedYearMonth;
                  return (
                    <button
                      key={month.yearMonth}
                      className={`min-h-[44px] shrink-0 rounded-full border px-3.5 text-xs font-bold transition ${
                        active
                          ? "border-brand-700 bg-brand-700 text-white shadow-2xs"
                          : "border-border bg-white text-slate-700 hover:border-brand-300 hover:text-brand-700"
                      }`}
                      onClick={() => setSelectedYearMonth(month.yearMonth)}
                      type="button"
                    >
                      {month.label}{" "}
                      <span className="tabular-nums opacity-85">({month.jobCount})</span>
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs font-bold text-slate-700">
                <span>
                  {monthlyBatch.totals.totalMonthlyJobsInMonth} approved clean
                  {monthlyBatch.totals.totalMonthlyJobsInMonth === 1 ? "" : "s"}
                </span>
                <span className="text-slate-300">&middot;</span>
                <span className="text-sm font-black tabular-nums text-slate-900">
                  {formatCurrency(monthlyBatch.totals.totalMonthlyRevenueInMonth)}
                </span>
              </div>
            </div>
          ) : null}

          {monthlyBatch === undefined ? (
            <div className="space-y-3">
              <div className="skeleton h-32 rounded-2xl" />
              <div className="skeleton h-32 rounded-2xl" />
            </div>
          ) : monthlyBatch.readyClientBatches.length === 0 &&
            monthlyBatch.unmappedGroups.length === 0 ? (
            <ButterflyEmptyState
              action={
                <Link
                  className="field-button secondary inline-flex items-center gap-2 px-4 text-sm"
                  to="/finance?tab=configs"
                >
                  <Building2 className="h-4 w-4" />
                  Configure Monthly Properties in Finance
                </Link>
              }
              description={`No uninvoiced, approved monthly cleans are waiting for ${monthlyBatch.selectedMonthLabel}. Mark properties as "Monthly statement" in Finance or Properties to batch them here.`}
              eyebrow="Monthly Batch"
              heading={`All clear for ${monthlyBatch.selectedMonthLabel}`}
            />
          ) : (
            <div className="space-y-4">
              {monthlyBatch.readyClientBatches.length > 0 ? (
                <div className="space-y-3">
                  {monthlyBatch.readyClientBatches.map((batch) => {
                    const isCreating = creatingBatchClientId === batch.clientId;
                    return (
                      <article
                        key={batch.clientId}
                        className="rounded-2xl border border-cyan-200/90 bg-slate-50/70 p-4 shadow-2xs transition hover:border-brand-300 hover:bg-white"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-display text-base font-extrabold text-slate-900 sm:text-lg">
                                {batch.clientName}
                              </h3>
                              <span className="rounded-full border border-cyan-200 bg-cyan-50 px-2.5 py-0.5 text-[11px] font-bold text-cyan-800">
                                {batch.monthLabel}
                              </span>
                              <span className="rounded-full bg-slate-200/75 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                                {batch.paymentTerms}
                              </span>
                            </div>
                            <p className="mt-1 text-xs font-semibold text-slate-600">
                              {batch.jobCount} approved clean{batch.jobCount === 1 ? "" : "s"}{" "}
                              across {batch.propertyNames.join(", ")}
                            </p>
                          </div>

                          <div className="flex flex-col items-stretch gap-2 sm:items-end">
                            <p className="text-xl font-black tabular-nums text-slate-900">
                              {formatCurrency(batch.totalRevenue)}
                            </p>
                            <button
                              className="field-button primary inline-flex min-h-[44px] items-center justify-center gap-2 px-4 text-xs sm:text-sm"
                              disabled={isCreating}
                              onClick={() => void handleBuildMonthlyBatchDraft(batch)}
                              type="button"
                            >
                              <FilePlus2 className="h-4 w-4 shrink-0" />
                              {isCreating
                                ? "Building Draft..."
                                : `Build Monthly Invoice Draft (${batch.jobCount})`}
                            </button>
                          </div>
                        </div>

                        <details className="mt-3 rounded-xl border border-border bg-white px-3 py-2">
                          <summary className="cursor-pointer py-1 text-xs font-bold text-brand-700">
                            Preview {batch.jobCount} included clean
                            {batch.jobCount === 1 ? "" : "s"}
                          </summary>
                          <div className="mt-2 space-y-1.5 border-t border-border pt-2">
                            {batch.jobs.map((job) => (
                              <div
                                key={job.jobId}
                                className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-xs"
                              >
                                <div className="min-w-0">
                                  <span className="font-bold text-slate-900">
                                    {job.propertyName}
                                  </span>
                                  <span className="ml-2 text-slate-500">
                                    {formatDate(job.serviceDate)}
                                  </span>
                                </div>
                                <span className="shrink-0 font-extrabold tabular-nums text-slate-900">
                                  {formatCurrency(job.revenueAmount)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </details>
                      </article>
                    );
                  })}
                </div>
              ) : null}

              {monthlyBatch.unmappedGroups.length > 0 ? (
                <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
                  <div>
                    <h3 className="font-display text-sm font-extrabold uppercase tracking-wider text-amber-900">
                      Link Properties to a Billing Client to Batch
                    </h3>
                    <p className="mt-0.5 text-xs text-amber-900/90">
                      These monthly properties have approved cleans ready for{" "}
                      {monthlyBatch.selectedMonthLabel}, but aren&apos;t linked to a Billing Client
                      yet. Link them once to enable 1-click monthly drafts.
                    </p>
                  </div>
                  <div className="space-y-2.5">
                    {monthlyBatch.unmappedGroups.map((group) => (
                      <div
                        key={group.groupKey}
                        className="flex flex-col gap-2.5 rounded-xl border border-amber-200/80 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900">{group.suggestedClientName}</p>
                          <p className="text-xs text-slate-600">
                            {group.jobCount} approved clean{group.jobCount === 1 ? "" : "s"} &middot;{" "}
                            {formatCurrency(group.totalRevenue)} &middot;{" "}
                            {group.propertyNames.join(", ")}
                          </p>
                        </div>
                        <button
                          className="field-button secondary inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 px-3.5 text-xs"
                          onClick={() => openLinkUnmappedMonthlyGroup(group)}
                          type="button"
                        >
                          <Link2 className="h-3.5 w-3.5 shrink-0" />
                          Create &amp; Link Billing Client
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </section>
      ) : (
        <section className="min-w-0 rounded-3xl border border-border bg-white p-4 shadow-2xs sm:p-5">
          {clientDirectoryBlock}
        </section>
      )}

      {/* ── Billing Client Editor Modal ── */}
      {clientDraft ? (
        <div
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-4"
          role="dialog"
        >
          <div className="max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl overflow-y-auto rounded-3xl border border-brand-100 bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-brand-700">
                  Billing Client
                </p>
                <h2 className="mt-0.5 font-display text-xl font-extrabold text-slate-900">
                  {clientDraft.clientId ? "Edit Billing Client" : "Add Billing Client"}
                </h2>
                <p className="text-sm text-slate-600">
                  These details become the bill-to snapshot on each saved invoice.
                </p>
              </div>
              <button
                aria-label="Close client editor"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-border bg-slate-50 text-slate-600 transition hover:bg-brand-50 hover:text-brand-700"
                onClick={() => setClientDraft(null)}
                type="button"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="min-w-0 text-sm font-semibold text-slate-700">
                Client / Company Name
                <input
                  className="input mt-1 min-w-0 max-w-full"
                  onChange={(event) =>
                    setClientDraft((current) =>
                      current ? { ...current, name: event.target.value } : current
                    )
                  }
                  value={clientDraft.name}
                />
              </label>
              <label className="min-w-0 text-sm font-semibold text-slate-700">
                Billing Contact
                <input
                  className="input mt-1 min-w-0 max-w-full"
                  onChange={(event) =>
                    setClientDraft((current) =>
                      current ? { ...current, billingContactName: event.target.value } : current
                    )
                  }
                  value={clientDraft.billingContactName}
                />
              </label>
              <label className="min-w-0 text-sm font-semibold text-slate-700">
                Billing Email
                <input
                  className="input mt-1 min-w-0 max-w-full"
                  onChange={(event) =>
                    setClientDraft((current) =>
                      current ? { ...current, billingEmail: event.target.value } : current
                    )
                  }
                  type="email"
                  value={clientDraft.billingEmail}
                />
              </label>
              <label className="min-w-0 text-sm font-semibold text-slate-700">
                Payment Terms
                <input
                  className="input mt-1 min-w-0 max-w-full"
                  onChange={(event) =>
                    setClientDraft((current) =>
                      current ? { ...current, paymentTerms: event.target.value } : current
                    )
                  }
                  value={clientDraft.paymentTerms}
                />
              </label>
              <label className="min-w-0 text-sm font-semibold text-slate-700 sm:col-span-2">
                Billing Address
                <textarea
                  className="input mt-1 min-h-24 min-w-0 max-w-full"
                  onChange={(event) =>
                    setClientDraft((current) =>
                      current ? { ...current, billingAddress: event.target.value } : current
                    )
                  }
                  placeholder={"Company or contact\nStreet address\nCity, State ZIP"}
                  value={clientDraft.billingAddress}
                />
              </label>
              <label className="min-w-0 text-sm font-semibold text-slate-700">
                Default Due Days
                <input
                  className="input mt-1 min-w-0 max-w-full"
                  min="0"
                  onChange={(event) =>
                    setClientDraft((current) =>
                      current ? { ...current, defaultDueDays: event.target.value } : current
                    )
                  }
                  type="number"
                  value={clientDraft.defaultDueDays}
                />
              </label>
              <label className="flex min-h-[44px] items-center gap-3 self-end rounded-xl border border-border bg-slate-50 px-3.5 py-2.5 text-sm font-bold text-slate-800">
                <input
                  checked={clientDraft.isActive}
                  onChange={(event) =>
                    setClientDraft((current) =>
                      current ? { ...current, isActive: event.target.checked } : current
                    )
                  }
                  type="checkbox"
                />
                Active billing client
              </label>
            </div>

            <div className="mt-5">
              <p className="flex items-center gap-2 text-sm font-bold text-slate-800">
                <Building2 className="h-4 w-4 text-brand-700" />
                Client Properties
              </p>
              <p className="text-xs text-slate-500">
                Approved completed jobs from these properties can be imported onto this client&apos;s
                invoices.
              </p>
              <div className="mt-2 grid max-h-56 gap-2 overflow-y-auto rounded-2xl border border-border bg-slate-50/70 p-3 sm:grid-cols-2">
                {properties?.map((property) => {
                  const belongsElsewhere =
                    property.assignedClientId !== undefined &&
                    property.assignedClientId !== clientDraft.clientId;
                  return (
                    <label
                      className={`flex items-start gap-2.5 rounded-xl border p-2.5 text-sm transition ${
                        belongsElsewhere
                          ? "border-transparent bg-slate-100 text-slate-400"
                          : "border-transparent bg-white hover:border-brand-200 hover:bg-brand-50/40"
                      }`}
                      key={property._id}
                    >
                      <input
                        checked={clientDraft.propertyIds.includes(property._id)}
                        disabled={belongsElsewhere}
                        onChange={(event) =>
                          setClientDraft((current) => {
                            if (!current) return current;
                            return {
                              ...current,
                              propertyIds: event.target.checked
                                ? [...current.propertyIds, property._id]
                                : current.propertyIds.filter((id) => id !== property._id),
                            };
                          })
                        }
                        type="checkbox"
                      />
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="break-words font-bold text-slate-900">
                            {property.name}
                          </span>
                          {property.billingMode && property.billingMode !== "PER_JOB" ? (
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${getBillingModeMeta(property.billingMode).pillClass}`}
                            >
                              {getBillingModeMeta(property.billingMode).shortLabel}
                            </span>
                          ) : null}
                        </span>
                        <span className="block break-words text-xs text-slate-500">
                          {property.clientLabel ?? property.address}
                        </span>
                        {belongsElsewhere ? (
                          <span className="block text-[11px] font-semibold text-amber-700">
                            Assigned to another billing client
                          </span>
                        ) : null}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <label className="mt-4 block text-sm font-semibold text-slate-700">
              Internal Notes
              <textarea
                className="input mt-1 min-h-20 min-w-0 max-w-full"
                onChange={(event) =>
                  setClientDraft((current) =>
                    current ? { ...current, notes: event.target.value } : current
                  )
                }
                value={clientDraft.notes}
              />
            </label>

            <div className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">
              <button
                className="field-button ghost w-full px-4 text-sm sm:w-auto"
                disabled={savingClient}
                onClick={() => setClientDraft(null)}
                type="button"
              >
                Cancel
              </button>
              <button
                className="field-button primary w-full px-5 text-sm sm:w-auto"
                disabled={savingClient}
                onClick={() => void handleSaveClient()}
                type="button"
              >
                {savingClient ? "Saving..." : "Save Client"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function MetricCard({
  icon,
  label,
  value,
  detail,
  tone = "brand",
}: {
  icon: ReactNode;
  label: string;
  value: string;
  detail: string;
  tone?: "brand" | "sky" | "rose" | "amber" | "emerald";
}) {
  const toneStyles = {
    brand: {
      card: "border-brand-200/80",
      badge: "bg-brand-50 text-brand-700",
    },
    sky: {
      card: "border-sky-200/80",
      badge: "bg-sky-50 text-sky-700",
    },
    rose: {
      card: "border-rose-200/80",
      badge: "bg-rose-50 text-rose-700",
    },
    amber: {
      card: "border-amber-200/80",
      badge: "bg-amber-50 text-amber-700",
    },
    emerald: {
      card: "border-emerald-200/80",
      badge: "bg-emerald-50 text-emerald-700",
    },
  }[tone];

  return (
    <div
      className={`min-w-0 rounded-2xl border bg-white p-3.5 shadow-2xs transition hover:shadow-sm sm:p-4 ${toneStyles.card}`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 text-[10px] font-extrabold uppercase leading-tight tracking-wider text-slate-500 sm:text-[11px]">
          {label}
        </p>
        <div className={`inline-flex shrink-0 rounded-xl p-1.5 sm:p-2 ${toneStyles.badge}`}>{icon}</div>
      </div>
      <p className="mt-2 break-words text-xl font-black tabular-nums text-slate-900 sm:mt-2.5 sm:text-2xl">{value}</p>
      <p className="mt-1 break-words text-[11px] leading-snug text-slate-500 sm:text-xs">{detail}</p>
    </div>
  );
}
