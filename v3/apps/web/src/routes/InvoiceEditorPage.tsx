import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  FileDown,
  History,
  Info,
  Link2,
  Lock,
  Plus,
  ReceiptText,
  Save,
  Sparkles,
  Trash2,
  Undo2,
  XCircle,
} from "lucide-react";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { InvoiceDocument, type InvoiceDocumentData } from "@/components/InvoiceDocument";
import { useEdition } from "@/editions/EditionContext";
import { getBillingModeMeta, type BillingMode } from "@/lib/billingModes";

type EditableLine = {
  key: string;
  jobId?: string;
  description: string;
  serviceDate: string;
  quantity: string;
  rate: string;
};

type InvoiceClient = {
  _id: string;
  name: string;
  billingContactName?: string;
  billingEmail?: string;
  billingAddress: string;
  paymentTerms: string;
  defaultDueDays: number;
  propertyIds: string[];
  isActive: boolean;
};

type EligibleJob = {
  jobId: string;
  propertyId: string;
  propertyName: string;
  propertyAddress: string;
  clientLabel?: string;
  billingMode?: BillingMode;
  serviceMonth?: string;
  serviceDate: number;
  revenueAmount: number;
  description: string;
};

type JobInvoiceStarter = {
  alreadyInvoicedOn?: string;
  clientId?: string;
  job: EligibleJob | null;
};

type InvoiceDetail = {
  _id: string;
  invoiceNumber: string;
  clientId: string;
  clientName: string;
  billingContactName?: string;
  billingEmail?: string;
  billingAddress: string;
  issueDate: number;
  dueDate: number;
  paymentTerms: string;
  status: "DRAFT" | "OPEN" | "PAID" | "VOID";
  displayStatus: "DRAFT" | "OPEN" | "OVERDUE" | "PAID" | "VOID";
  notes?: string;
  paymentInstructions: string;
  termsText: string;
  websiteUrl: string;
  termsUrl: string;
  taxRatePercent: number;
  subtotal: number;
  taxAmount: number;
  total: number;
  paidAt?: number;
  paidAmount?: number;
  paymentMethod?: string;
  paymentReference?: string;
  voidReason?: string;
  lines: Array<{
    _id: string;
    jobId?: string;
    description: string;
    serviceDate?: number;
    quantity: number;
    rate: number;
    amount: number;
  }>;
  events: Array<{
    _id: string;
    eventType: string;
    actorName: string;
    createdAt: number;
  }>;
};

let invoiceLineKeyCounter = 0;

function createInvoiceLineKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  invoiceLineKeyCounter += 1;
  return `invoice-line:${Date.now()}:${invoiceLineKeyCounter}:${Math.random()
    .toString(16)
    .slice(2)}`;
}

function makeLine(overrides: Partial<EditableLine> = {}): EditableLine {
  return {
    key: createInvoiceLineKey(),
    description: "",
    serviceDate: "",
    quantity: "1",
    rate: "",
    ...overrides,
  };
}

function toDateInput(timestamp: number) {
  const value = new Date(timestamp);
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function fromDateInput(value: string, endOfDay = false) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(
    year,
    month - 1,
    day,
    endOfDay ? 23 : 12,
    endOfDay ? 59 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 999 : 0
  ).getTime();
}

function addDays(dateInput: string, days: number) {
  const value = new Date(fromDateInput(dateInput));
  value.setDate(value.getDate() + days);
  return toDateInput(value.getTime());
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(value);
}

function statusPillTone(status: InvoiceDetail["displayStatus"]) {
  if (status === "PAID") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "OVERDUE") return "border-rose-200 bg-rose-50 text-rose-700";
  if (status === "OPEN") return "border-sky-200 bg-sky-50 text-sky-700";
  if (status === "VOID") return "border-slate-300 bg-slate-100 text-slate-600";
  return "border-amber-200 bg-amber-50 text-amber-800";
}

function statusPillLabel(status: InvoiceDetail["displayStatus"]) {
  if (status === "OPEN") return "OPEN · Issued, Awaiting Payment";
  return status;
}

export function InvoiceEditorPage() {
  const { edition } = useEdition();
  const isSpatialBento = edition === "edition-2";

  const { invoiceId: invoiceIdParam } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const invoiceId = invoiceIdParam as Id<"invoices"> | undefined;
  const requestedJobId = searchParams.get("jobId");

  const invoice = useQuery(
    api.invoices.getInvoice,
    invoiceId ? { invoiceId } : "skip"
  ) as InvoiceDetail | null | undefined;
  const clients = useQuery(api.invoices.listClients, {}) as InvoiceClient[] | undefined;
  const defaults = useQuery(api.invoices.getDefaults, {});
  const jobStarter = useQuery(
    api.invoices.getJobInvoiceStarter,
    requestedJobId ? { jobId: requestedJobId as Id<"jobs"> } : "skip"
  ) as JobInvoiceStarter | null | undefined;

  const createInvoice = useMutation(api.invoices.createInvoice);
  const updateInvoice = useMutation(api.invoices.updateInvoice);
  const issueInvoice = useMutation(api.invoices.issueInvoice);
  const markPaid = useMutation(api.invoices.markPaid);
  const markUnpaid = useMutation(api.invoices.markUnpaid);
  const voidInvoice = useMutation(api.invoices.voidInvoice);

  const today = toDateInput(Date.now());
  const [clientId, setClientId] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [issueDate, setIssueDate] = useState(today);
  const [dueDate, setDueDate] = useState(today);
  const [paymentTerms, setPaymentTerms] = useState("Due on Delivery");
  const [taxRatePercent, setTaxRatePercent] = useState("0");
  const [notes, setNotes] = useState("");
  const [paymentInstructions, setPaymentInstructions] = useState("");
  const [termsText, setTermsText] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [termsUrl, setTermsUrl] = useState("");
  const [lines, setLines] = useState<EditableLine[]>([makeLine()]);
  const [saving, setSaving] = useState(false);
  const [acting, setActing] = useState(false);
  const [paidDate, setPaidDate] = useState(today);
  const [paidAmount, setPaidAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const [voidReason, setVoidReason] = useState("");
  const [celebrateTick, setCelebrateTick] = useState(0);
  const [includeExcludedBillingJobs, setIncludeExcludedBillingJobs] = useState(false);

  const initializedInvoiceRef = useRef<string | null>(null);
  const defaultsSeededRef = useRef(false);
  const requestedJobSeededRef = useRef(false);

  const eligibleJobsQuery = useQuery(
    api.invoices.listEligibleJobs,
    clientId
      ? {
          clientId: clientId as Id<"invoiceClients">,
          includeInvoiceId: invoiceId,
          includeExcluded: includeExcludedBillingJobs,
        }
      : "skip"
  ) as EligibleJob[] | undefined;

  const selectedClient = clients?.find((client) => client._id === clientId);
  const eligibleJobs = useMemo(() => {
    if (!eligibleJobsQuery) return [];
    return eligibleJobsQuery.filter(
      (job) => !lines.some((line) => line.jobId === job.jobId)
    );
  }, [eligibleJobsQuery, lines]);

  useEffect(() => {
    if (!defaults || invoiceId || defaultsSeededRef.current) return;
    defaultsSeededRef.current = true;
    setPaymentInstructions(defaults.paymentInstructions);
    setTermsText(defaults.termsText);
    setWebsiteUrl(defaults.websiteUrl);
    setTermsUrl(defaults.termsUrl);
  }, [defaults, invoiceId]);

  useEffect(() => {
    if (!invoice || initializedInvoiceRef.current === invoice._id) return;
    initializedInvoiceRef.current = invoice._id;
    setClientId(invoice.clientId);
    setInvoiceNumber(invoice.invoiceNumber);
    setIssueDate(toDateInput(invoice.issueDate));
    setDueDate(toDateInput(invoice.dueDate));
    setPaymentTerms(invoice.paymentTerms);
    setTaxRatePercent(String(invoice.taxRatePercent));
    setNotes(invoice.notes ?? "");
    setPaymentInstructions(invoice.paymentInstructions);
    setTermsText(invoice.termsText);
    setWebsiteUrl(invoice.websiteUrl);
    setTermsUrl(invoice.termsUrl);
    setPaidAmount(String(invoice.paidAmount ?? invoice.total));
    setPaidDate(toDateInput(invoice.paidAt ?? Date.now()));
    setPaymentMethod(invoice.paymentMethod ?? "");
    setPaymentReference(invoice.paymentReference ?? "");
    setVoidReason(invoice.voidReason ?? "");
    setLines(
      invoice.lines.map((line) =>
        makeLine({
          key: line._id,
          jobId: line.jobId,
          description: line.description,
          serviceDate: line.serviceDate ? toDateInput(line.serviceDate) : "",
          quantity: String(line.quantity),
          rate: String(line.rate),
        })
      )
    );
  }, [invoice]);

  useEffect(() => {
    if (
      invoiceId ||
      !requestedJobId ||
      requestedJobSeededRef.current ||
      jobStarter === undefined ||
      !clients
    ) {
      return;
    }
    if (jobStarter?.alreadyInvoicedOn) {
      toast.error(`This job is already attached to invoice #${jobStarter.alreadyInvoicedOn}`);
      requestedJobSeededRef.current = true;
      return;
    }
    const job = jobStarter?.job;
    if (!job) {
      toast.error("Approve this job's finance record before creating its invoice");
      requestedJobSeededRef.current = true;
      return;
    }
    const matchedClient = clients.find((client) => client._id === jobStarter.clientId);
    if (!matchedClient) {
      toast.error(
        "Map this job's property to an invoice client before attaching it to an invoice"
      );
      requestedJobSeededRef.current = true;
      return;
    }

    requestedJobSeededRef.current = true;
    setClientId(matchedClient._id);
    setPaymentTerms(matchedClient.paymentTerms);
    setDueDate(addDays(issueDate, matchedClient.defaultDueDays));
    setLines([
      makeLine({
        jobId: job.jobId,
        description: job.description,
        serviceDate: toDateInput(job.serviceDate),
        quantity: "1",
        rate: String(job.revenueAmount),
      }),
    ]);
  }, [clients, invoiceId, issueDate, jobStarter, requestedJobId]);

  const calculatedLines = lines.map((line) => {
    const quantity = Number(line.quantity) || 0;
    const rate = Number(line.rate) || 0;
    return {
      ...line,
      quantityNumber: quantity,
      rateNumber: rate,
      amount: Math.round(quantity * rate * 100) / 100,
    };
  });
  const subtotal =
    Math.round(calculatedLines.reduce((sum, line) => sum + line.amount, 0) * 100) / 100;
  const taxAmount = Math.round(subtotal * ((Number(taxRatePercent) || 0) / 100) * 100) / 100;
  const total = Math.round((subtotal + taxAmount) * 100) / 100;
  const locked = invoice?.status === "PAID" || invoice?.status === "VOID";

  const previewInvoice: InvoiceDocumentData = {
    invoiceNumber: invoiceNumber || "AUTO",
    clientName: selectedClient?.name ?? "Select a billing client",
    billingContactName: selectedClient?.billingContactName,
    billingEmail: selectedClient?.billingEmail,
    billingAddress: selectedClient?.billingAddress ?? "Billing address",
    issueDate: fromDateInput(issueDate),
    dueDate: fromDateInput(dueDate, true),
    paymentTerms,
    status: invoice?.status ?? "DRAFT",
    displayStatus: invoice?.displayStatus,
    notes,
    paymentInstructions,
    termsText,
    websiteUrl: websiteUrl || "https://www.dazzledivascleaning.com",
    termsUrl: termsUrl || "https://www.dazzledivascleaning.com/terms-of-service",
    taxRatePercent: Number(taxRatePercent) || 0,
    subtotal,
    taxAmount,
    total,
    paidAmount: invoice?.paidAmount,
    lines: calculatedLines.map((line) => ({
      description: line.description || "Line item",
      serviceDate: line.serviceDate ? fromDateInput(line.serviceDate) : undefined,
      quantity: line.quantityNumber,
      rate: line.rateNumber,
      amount: line.amount,
    })),
  };

  function handleClientChange(nextClientId: string) {
    if (
      lines.some((line) => line.jobId) &&
      nextClientId !== clientId &&
      !window.confirm("Changing clients will remove the currently attached jobs. Continue?")
    ) {
      return;
    }
    const client = clients?.find((candidate) => candidate._id === nextClientId);
    setClientId(nextClientId);
    if (client) {
      setPaymentTerms(client.paymentTerms);
      setDueDate(addDays(issueDate, client.defaultDueDays));
    }
    setLines((current) => {
      const manualLines = current.filter((line) => !line.jobId);
      return manualLines.length > 0 ? manualLines : [makeLine()];
    });
  }

  function importJob(job: EligibleJob) {
    setLines((current) => [
      ...current.filter((line) => line.description.trim() || line.jobId),
      makeLine({
        jobId: job.jobId,
        description: job.description,
        serviceDate: toDateInput(job.serviceDate),
        quantity: "1",
        rate: String(job.revenueAmount),
      }),
    ]);
    toast.success(`Imported ${job.propertyName}`);
  }

  function importAllEligibleJobs() {
    if (eligibleJobs.length === 0) return;
    setLines((current) => [
      ...current.filter((line) => line.description.trim() || line.jobId),
      ...eligibleJobs.map((job) =>
        makeLine({
          jobId: job.jobId,
          description: job.description,
          serviceDate: toDateInput(job.serviceDate),
          quantity: "1",
          rate: String(job.revenueAmount),
        })
      ),
    ]);
    toast.success(
      `Imported ${eligibleJobs.length} completed job${eligibleJobs.length === 1 ? "" : "s"}`
    );
  }

  function updateLine(key: string, patch: Partial<EditableLine>) {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...patch } : line))
    );
  }

  function removeLine(key: string) {
    setLines((current) => {
      const remaining = current.filter((line) => line.key !== key);
      return remaining.length > 0 ? remaining : [makeLine()];
    });
  }

  function buildPayload() {
    if (!clientId) throw new Error("Select a billing client");
    if (!issueDate || !dueDate) throw new Error("Invoice and due dates are required");
    const normalizedLines = calculatedLines.map((line) => {
      if (!line.description.trim()) throw new Error("Every line item needs a description");
      if (line.quantityNumber <= 0) throw new Error("Line item quantities must be greater than zero");
      if (line.rateNumber < 0) throw new Error("Line item rates cannot be negative");
      return {
        jobId: line.jobId as Id<"jobs"> | undefined,
        description: line.description,
        serviceDate: line.serviceDate ? fromDateInput(line.serviceDate) : undefined,
        quantity: line.quantityNumber,
        rate: line.rateNumber,
      };
    });

    return {
      clientId: clientId as Id<"invoiceClients">,
      issueDate: fromDateInput(issueDate),
      dueDate: fromDateInput(dueDate, true),
      paymentTerms,
      notes: notes || undefined,
      paymentInstructions,
      termsText,
      websiteUrl,
      termsUrl,
      taxRatePercent: Number(taxRatePercent) || 0,
      lines: normalizedLines,
    };
  }

  async function handleSave() {
    setSaving(true);
    try {
      const payload = buildPayload();
      if (invoiceId) {
        await updateInvoice({
          invoiceId,
          invoiceNumber,
          ...payload,
        });
        toast.success("Invoice saved");
      } else {
        const createdId = await createInvoice({
          invoiceNumber: invoiceNumber || undefined,
          ...payload,
        });
        toast.success("Invoice draft created");
        navigate(`/invoices/${createdId}`, { replace: true });
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save invoice");
    } finally {
      setSaving(false);
    }
  }

  async function runAction(
    action: () => Promise<unknown>,
    successMessage: string,
    shouldCelebrate = false
  ) {
    setActing(true);
    try {
      await action();
      toast.success(successMessage);
      if (shouldCelebrate) {
        setCelebrateTick((count) => count + 1);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Invoice action failed");
    } finally {
      setActing(false);
    }
  }

  if (invoiceId && invoice === undefined) {
    return (
      <div className="space-y-4">
        <div className="skeleton h-12 w-64 rounded-2xl" />
        <div className="skeleton h-80 rounded-3xl" />
      </div>
    );
  }

  if (invoiceId && invoice === null) {
    return (
      <div className="rounded-3xl border border-border bg-white p-6 text-center">
        <p className="font-bold text-slate-800">Invoice not found.</p>
        <Link className="field-button secondary mt-4 inline-flex items-center px-4" to="/invoices">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back to Invoices
        </Link>
      </div>
    );
  }

  const currentDisplayStatus = invoice?.displayStatus ?? "DRAFT";
  const linkedJobCount = lines.filter((line) => Boolean(line.jobId)).length;

  // Live Summary Ledger + Lifecycle Dock (reused in Spatial Bento sticky right rail & Focus Deck stacked section)
  const summaryAndLifecyclePanel = (
    <div className="min-w-0 space-y-4">
      {/* Live Ledger Summary Card */}
      <section className="min-w-0 rounded-3xl border border-brand-200/80 bg-white p-4 shadow-2xs sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-brand-700">
              Live Ledger
            </p>
            <h2 className="mt-0.5 font-display text-lg font-extrabold text-slate-900">
              Invoice Summary
            </h2>
          </div>
          <span
            className={`max-w-full rounded-full border px-2.5 py-1 text-[11px] font-bold ${statusPillTone(
              currentDisplayStatus
            )}`}
          >
            {statusPillLabel(currentDisplayStatus)}
          </span>
        </div>

        <dl className="mt-4 space-y-2.5 rounded-2xl border border-border bg-slate-50/80 p-3.5 text-sm">
          <div className="flex items-center justify-between">
            <dt className="font-medium text-slate-600">
              Items ({lines.length}
              {linkedJobCount > 0 ? ` · ${linkedJobCount} job-linked` : ""})
            </dt>
            <dd className="font-bold tabular-nums text-slate-900">{formatCurrency(subtotal)}</dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="font-medium text-slate-600">
              Tax ({Number(taxRatePercent) || 0}%)
            </dt>
            <dd className="font-bold tabular-nums text-slate-900">{formatCurrency(taxAmount)}</dd>
          </div>
          <div className="flex items-center justify-between border-t border-slate-200 pt-2.5">
            <dt className="text-base font-black text-slate-900">Total Due</dt>
            <dd className="text-2xl font-black tabular-nums text-slate-900">
              {formatCurrency(total)}
            </dd>
          </div>
        </dl>

        {/* Primary Action Stack */}
        <div className="mt-4 flex flex-col gap-2">
          {!locked ? (
            <button
              className="field-button primary inline-flex w-full items-center justify-center gap-2 px-4 text-sm"
              disabled={saving}
              onClick={() => void handleSave()}
              type="button"
            >
              <Save className="h-4 w-4" />
              {saving ? "Saving..." : invoiceId ? "Save Draft Changes" : "Save Draft"}
            </button>
          ) : null}

          {invoiceId && invoice?.status === "DRAFT" ? (
            <button
              className="field-button go inline-flex w-full items-center justify-center gap-2 px-4 text-sm"
              disabled={acting}
              onClick={() =>
                void runAction(
                  () => issueInvoice({ invoiceId }),
                  "Invoice marked OPEN (issued and awaiting payment)",
                  true
                )
              }
              type="button"
            >
              <ReceiptText className="h-4 w-4" />
              {acting ? "Working..." : "Issue Invoice (Mark Open)"}
            </button>
          ) : null}

          {invoiceId ? (
            <Link
              className="field-button secondary inline-flex w-full items-center justify-center gap-2 px-4 text-sm"
              rel="noreferrer"
              target="_blank"
              to={`/invoices/${invoiceId}/print`}
            >
              <FileDown className="h-4 w-4" />
              Print / Save PDF
            </Link>
          ) : null}
        </div>

        {/* Preserved Domain Guardrail Notice */}
        <div className="mt-4 flex items-start gap-2 rounded-2xl border border-sky-200/80 bg-sky-50/70 p-3 text-xs font-semibold leading-relaxed text-sky-950">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" />
          <span>
            <strong>OPEN</strong> means issued and awaiting payment. Nothing is emailed, sent, or
            charged automatically from here — payments recorded below simply apply to this invoice
            record.
          </span>
        </div>
      </section>

      {/* Lifecycle Operations (Record Payment / Correction / Void / Audit) */}
      {invoiceId && invoice ? (
        <section className="rounded-3xl border border-border bg-white p-4 shadow-2xs sm:p-5">
          <h2 className="font-display text-base font-extrabold text-slate-900">
            Status &amp; Payment Lifecycle
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Current status:{" "}
            <span className="font-extrabold text-slate-900">
              {statusPillLabel(invoice.displayStatus)}
            </span>
          </p>

          {invoice.status === "OPEN" ? (
            <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4">
              <p className="flex items-center gap-1.5 font-extrabold text-emerald-950">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                Record Payment
              </p>
              <p className="mt-1 text-xs text-emerald-900">
                Applies the received payment to this invoice. No automatic receipt email is sent.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="min-w-0 text-xs font-bold text-slate-700">
                  Paid Date
                  <input
                    className="input mt-1 min-w-0 max-w-full bg-white text-sm"
                    onChange={(event) => setPaidDate(event.target.value)}
                    type="date"
                    value={paidDate}
                  />
                </label>
                <label className="min-w-0 text-xs font-bold text-slate-700">
                  Amount ($)
                  <input
                    className="input mt-1 min-w-0 max-w-full bg-white text-sm"
                    onChange={(event) => setPaidAmount(event.target.value)}
                    placeholder={String(invoice.total)}
                    step="0.01"
                    type="number"
                    value={paidAmount}
                  />
                </label>
                <label className="min-w-0 text-xs font-bold text-slate-700">
                  Method
                  <input
                    className="input mt-1 min-w-0 max-w-full bg-white text-sm"
                    onChange={(event) => setPaymentMethod(event.target.value)}
                    placeholder="Zelle, check, cash..."
                    value={paymentMethod}
                  />
                </label>
                <label className="min-w-0 text-xs font-bold text-slate-700">
                  Reference
                  <input
                    className="input mt-1 min-w-0 max-w-full bg-white text-sm"
                    onChange={(event) => setPaymentReference(event.target.value)}
                    placeholder="Confirmation or check #"
                    value={paymentReference}
                  />
                </label>
              </div>
              <button
                className="field-button go mt-3 inline-flex w-full items-center justify-center gap-2 px-4 text-sm"
                disabled={acting}
                onClick={() =>
                  void runAction(
                    () =>
                      markPaid({
                        invoiceId,
                        paidAt: fromDateInput(paidDate),
                        paidAmount: paidAmount ? Number(paidAmount) : undefined,
                        paymentMethod: paymentMethod || undefined,
                        paymentReference: paymentReference || undefined,
                      }),
                    "Payment recorded on invoice",
                    true
                  )
                }
                type="button"
              >
                <CheckCircle2 className="h-4 w-4" />
                {acting ? "Recording..." : "Record Payment (Mark Paid)"}
              </button>
            </div>
          ) : null}

          {invoice.status === "PAID" ? (
            <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
              <p className="flex items-center gap-1.5 font-extrabold text-emerald-950">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                Paid {invoice.paidAt ? new Date(invoice.paidAt).toLocaleDateString() : ""}
                {invoice.paidAmount !== undefined
                  ? ` · ${formatCurrency(invoice.paidAmount)}`
                  : ""}
              </p>
              {invoice.paymentMethod || invoice.paymentReference ? (
                <p className="mt-1 text-xs font-medium text-emerald-900">
                  {[invoice.paymentMethod, invoice.paymentReference].filter(Boolean).join(" · ")}
                </p>
              ) : null}
              <label className="mt-3 block text-xs font-bold text-slate-700">
                Payment Correction Reason
                <textarea
                  className="input mt-1 min-h-20 bg-white text-sm"
                  onChange={(event) => setCorrectionReason(event.target.value)}
                  placeholder="Explain why this payment is being reversed..."
                  value={correctionReason}
                />
              </label>
              <button
                className="field-button secondary mt-3 inline-flex w-full items-center justify-center gap-2 px-4 text-sm"
                disabled={acting || !correctionReason.trim()}
                onClick={() =>
                  void runAction(
                    () => markUnpaid({ invoiceId, reason: correctionReason }),
                    "Invoice returned to OPEN (awaiting payment)"
                  )
                }
                type="button"
              >
                <Undo2 className="h-4 w-4" />
                Correct Payment / Mark Unpaid
              </button>
            </div>
          ) : null}

          {invoice.status === "DRAFT" || invoice.status === "OPEN" ? (
            <details className="mt-4 rounded-2xl border border-rose-200 bg-rose-50/70 p-3.5">
              <summary className="cursor-pointer py-1 text-sm font-extrabold text-rose-900">
                Void Invoice
              </summary>
              <p className="mt-2 text-xs leading-relaxed text-rose-800">
                Voiding preserves the audit trail and releases linked jobs so they can be attached
                to a replacement invoice.
              </p>
              <textarea
                className="input mt-2.5 min-h-20 bg-white text-sm"
                onChange={(event) => setVoidReason(event.target.value)}
                placeholder="Reason for voiding..."
                value={voidReason}
              />
              <button
                className="field-button danger mt-3 inline-flex w-full items-center justify-center gap-2 px-4 text-sm"
                disabled={acting || !voidReason.trim()}
                onClick={() =>
                  void runAction(
                    () => voidInvoice({ invoiceId, reason: voidReason }),
                    "Invoice voided"
                  )
                }
                type="button"
              >
                <XCircle className="h-4 w-4" />
                Void Invoice
              </button>
            </details>
          ) : null}

          {invoice.events.length > 0 ? (
            <details className="mt-4 rounded-2xl border border-border bg-slate-50/70 p-3.5">
              <summary className="flex cursor-pointer items-center gap-2 py-1 text-xs font-extrabold uppercase tracking-wider text-slate-700">
                <History className="h-3.5 w-3.5 text-brand-700" />
                Invoice Audit Trail ({invoice.events.length})
              </summary>
              <div className="mt-3 space-y-2 border-t border-border pt-2.5 text-xs text-slate-600">
                {invoice.events.map((event) => (
                  <div className="flex flex-wrap justify-between gap-2" key={event._id}>
                    <span className="font-semibold text-slate-800">
                      {event.eventType.replaceAll("_", " ")} &middot; {event.actorName}
                    </span>
                    <span className="tabular-nums text-slate-500">
                      {new Date(event.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          ) : null}
        </section>
      ) : null}
    </div>
  );

  return (
    <div className="animate-fade-in space-y-5">
      {/* ── Studio Header ── */}
      <section
        className={`relative overflow-hidden rounded-3xl border p-4 shadow-sm sm:p-6 ${
          isSpatialBento
            ? "border-cyan-200/80 bg-[linear-gradient(135deg,#ffffff_0%,#fdf2f8_45%,#ecfeff_100%)]"
            : "border-brand-200/80 bg-gradient-to-br from-white via-brand-50/45 to-cyan-50/45"
        }`}
      >
        <div className="relative flex flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-start lg:justify-between">
          <div className="flex min-w-0 flex-wrap items-start gap-3 sm:gap-4">
            <DazzleButterfly
              className="shrink-0"
              celebrateKey={celebrateTick || (invoice?.status === "PAID" ? invoice._id : null)}
              interactive
              mood={invoice?.status === "PAID" ? "celebrate" : "idle"}
              size="md"
              whisper={invoice?.status === "PAID" ? "Payment recorded!" : undefined}
            />
            <div className="min-w-0 flex-[1_1_16rem]">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <Link
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-border bg-white/90 px-3.5 text-xs font-bold text-slate-700 transition hover:border-brand-300 hover:text-brand-700"
                  to="/invoices"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Invoices
                </Link>
                <span className="pill-badge">
                  <Sparkles className="h-3 w-3" />
                  Invoice Studio
                </span>
                <span
                  className={`max-w-full rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusPillTone(
                    currentDisplayStatus
                  )}`}
                >
                  {statusPillLabel(currentDisplayStatus)}
                </span>
              </div>
              <h1 className="mt-2 break-words font-display text-xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                {invoiceId ? `Invoice #${invoice?.invoiceNumber}` : "New Invoice Draft"}
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Import approved completed jobs in one tap or add custom manual line items.
              </p>
            </div>
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            {invoiceId ? (
              <Link
                className="field-button secondary inline-flex w-full items-center justify-center gap-2 px-4 text-sm sm:w-auto"
                rel="noreferrer"
                target="_blank"
                to={`/invoices/${invoiceId}/print`}
              >
                <FileDown className="h-4 w-4 shrink-0" />
                Print / Save PDF
              </Link>
            ) : null}
            {!locked ? (
              <button
                className="field-button primary inline-flex w-full items-center justify-center gap-2 px-5 text-sm sm:w-auto"
                disabled={saving}
                onClick={() => void handleSave()}
                type="button"
              >
                <Save className="h-4 w-4 shrink-0" />
                {saving ? "Saving..." : invoiceId ? "Save Changes" : "Save Draft"}
              </button>
            ) : null}
          </div>
        </div>
      </section>

      {locked ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-950">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <span className="min-w-0">
            This invoice is {invoice?.status.toLowerCase()} and locked against editing.{" "}
            {invoice?.status === "PAID"
              ? "Payment corrections remain available in the Status & Payment Lifecycle panel."
              : "Voided invoices are preserved for audit history."}
          </span>
        </div>
      ) : null}

      {/* ── Two-Zone Studio Grid (Spatial Bento side-by-side vs Focus Deck stepped flow) ── */}
      <div className={isSpatialBento ? "grid items-start gap-5 lg:grid-cols-12" : "space-y-5"}>
        {/* Builder Column */}
        <div className={`min-w-0 space-y-5 ${isSpatialBento ? "lg:col-span-8" : ""}`}>
          {/* Step 1: Client & Dates Card */}
          <section className="min-w-0 rounded-3xl border border-border bg-white p-4 shadow-2xs sm:p-5">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-black text-brand-800">
                1
              </span>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-extrabold text-slate-900">
                  Client &amp; Dates
                </h2>
                <p className="text-xs text-slate-500">
                  Choose the billing client, invoice number, dates, and payment terms.
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              <label className="min-w-0 text-sm font-semibold text-slate-700 xl:col-span-2">
                Billing Client
                <select
                  className="input mt-1 min-w-0 max-w-full"
                  disabled={locked}
                  onChange={(event) => handleClientChange(event.target.value)}
                  value={clientId}
                >
                  <option value="">Select client...</option>
                  {clients
                    ?.filter((client) => client.isActive)
                    .map((client) => (
                      <option key={client._id} value={client._id}>
                        {client.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="min-w-0 text-sm font-semibold text-slate-700">
                Invoice Number
                <input
                  className="input mt-1 min-w-0 max-w-full"
                  disabled={locked}
                  onChange={(event) => setInvoiceNumber(event.target.value)}
                  placeholder="Auto (starts at 1017)"
                  value={invoiceNumber}
                />
              </label>
              <label className="min-w-0 text-sm font-semibold text-slate-700">
                Tax Rate (%)
                <input
                  className="input mt-1 min-w-0 max-w-full"
                  disabled={locked}
                  min="0"
                  onChange={(event) => setTaxRatePercent(event.target.value)}
                  step="0.01"
                  type="number"
                  value={taxRatePercent}
                />
              </label>
              <label className="min-w-0 text-sm font-semibold text-slate-700">
                Invoice Date
                <input
                  className="input mt-1 min-w-0 max-w-full"
                  disabled={locked}
                  onChange={(event) => setIssueDate(event.target.value)}
                  type="date"
                  value={issueDate}
                />
              </label>
              <label className="min-w-0 text-sm font-semibold text-slate-700">
                Due Date
                <input
                  className="input mt-1 min-w-0 max-w-full"
                  disabled={locked}
                  onChange={(event) => setDueDate(event.target.value)}
                  type="date"
                  value={dueDate}
                />
              </label>
              <label className="min-w-0 text-sm font-semibold text-slate-700 xl:col-span-2">
                Payment Terms
                <input
                  className="input mt-1 min-w-0 max-w-full"
                  disabled={locked}
                  onChange={(event) => setPaymentTerms(event.target.value)}
                  value={paymentTerms}
                />
              </label>
            </div>

            {selectedClient ? (
              <div className="mt-4 rounded-2xl border border-brand-100 bg-brand-50/40 p-3.5 text-sm">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-brand-700">
                  Bill-To Snapshot
                </p>
                <p className="mt-1 break-words font-extrabold text-slate-900">{selectedClient.name}</p>
                {selectedClient.billingContactName ? (
                  <p className="break-words text-slate-700">{selectedClient.billingContactName}</p>
                ) : null}
                <p className="mt-0.5 whitespace-pre-line break-words text-slate-600">
                  {selectedClient.billingAddress}
                </p>
                {selectedClient.billingEmail ? (
                  <p className="mt-1 break-all text-xs font-bold text-brand-700">
                    {selectedClient.billingEmail}
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>

          {/* Step 2: 1-Tap Import Completed Jobs & Line Items */}
          <section className="min-w-0 rounded-3xl border border-border bg-white p-4 shadow-2xs sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
              <div className="flex min-w-0 items-center gap-2">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-black text-brand-800">
                  2
                </span>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-extrabold text-slate-900">
                    Line Items &amp; Completed Job Import
                  </h2>
                  <p className="text-xs text-slate-500">
                    Job-backed lines stay linked to approved work; manual lines remain freely
                    editable.
                  </p>
                </div>
              </div>
              {!locked ? (
                <button
                  className="field-button secondary inline-flex w-full items-center justify-center gap-1.5 px-3.5 text-xs sm:w-auto sm:shrink-0"
                  onClick={() => setLines((current) => [...current, makeLine()])}
                  type="button"
                >
                  <Plus className="h-4 w-4 shrink-0" />
                  Add Manual Item
                </button>
              ) : null}
            </div>

            {/* 1-Tap Import Completed Jobs Picker */}
            {!locked && clientId ? (
              <div className="mt-4 rounded-2xl border border-cyan-200/80 bg-cyan-50/55 p-3.5">
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <ClipboardCheck className="h-4 w-4 shrink-0 text-cyan-700" />
                    <p className="text-sm font-extrabold text-slate-900">
                      Import Completed Jobs
                    </p>
                    <span className="rounded-full bg-white px-2 py-0.5 text-xs font-extrabold tabular-nums text-cyan-800">
                      {eligibleJobs.length} available
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-full border border-cyan-200/80 bg-white px-3 text-[11px] font-bold text-slate-700">
                      <input
                        checked={includeExcludedBillingJobs}
                        onChange={(event) => setIncludeExcludedBillingJobs(event.target.checked)}
                        type="checkbox"
                      />
                      Include auto-billed / no-invoice
                    </label>
                    {eligibleJobs.length > 1 ? (
                      <button
                        className="field-button secondary inline-flex w-full items-center justify-center gap-1.5 px-3 text-xs sm:w-auto"
                        onClick={importAllEligibleJobs}
                        type="button"
                      >
                        <Link2 className="h-3.5 w-3.5 shrink-0" />
                        Import All ({eligibleJobs.length})
                      </button>
                    ) : null}
                  </div>
                </div>

                {eligibleJobsQuery === undefined ? (
                  <div className="mt-3 skeleton h-14 rounded-xl" />
                ) : eligibleJobs.length === 0 ? (
                  <p className="mt-2 text-xs font-medium text-slate-600">
                    No uninvoiced, approved cleaning jobs are waiting for this client right now.
                  </p>
                ) : (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {eligibleJobs.map((job) => (
                      <button
                        key={job.jobId}
                        className="group flex min-h-[48px] w-full min-w-0 items-center justify-between gap-3 rounded-xl border border-cyan-200 bg-white px-3.5 py-2.5 text-left transition hover:border-brand-400 hover:bg-brand-50/40 hover:shadow-2xs"
                        onClick={() => importJob(job)}
                        type="button"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-sm font-bold text-slate-900">
                              {job.propertyName}
                            </p>
                            {job.billingMode && job.billingMode !== "PER_JOB" ? (
                              <span
                                className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${getBillingModeMeta(job.billingMode).pillClass}`}
                              >
                                {getBillingModeMeta(job.billingMode).shortLabel}
                              </span>
                            ) : null}
                          </div>
                          <p className="inline-flex items-center gap-1 text-xs text-slate-500">
                            <CalendarDays className="h-3 w-3 shrink-0" />
                            {toDateInput(job.serviceDate)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="font-extrabold tabular-nums text-slate-900">
                            {formatCurrency(job.revenueAmount)}
                          </span>
                          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-700 transition group-hover:bg-brand-700 group-hover:text-white">
                            <Plus className="h-4 w-4" />
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            {/* Tactile Line Item Rows */}
            <div className="mt-4 space-y-3">
              {lines.map((line, index) => {
                const rowTotal =
                  Math.round((Number(line.quantity) || 0) * (Number(line.rate) || 0) * 100) / 100;
                return (
                  <div
                    className="min-w-0 rounded-2xl border border-border bg-slate-50/70 p-3.5 transition focus-within:border-brand-300 focus-within:bg-white"
                    key={line.key}
                  >
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-slate-200/80 px-2 py-0.5 text-[11px] font-extrabold tabular-nums text-slate-700">
                          #{index + 1}
                        </span>
                        {line.jobId ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-[11px] font-bold text-brand-700">
                            <Link2 className="h-3 w-3 shrink-0" />
                            Linked to approved job
                          </span>
                        ) : (
                          <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
                            Manual line item
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-sm font-black tabular-nums text-slate-900">
                          {formatCurrency(rowTotal)}
                        </span>
                        {!locked ? (
                          <button
                            aria-label="Remove invoice item"
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-rose-200 bg-white text-rose-700 transition hover:bg-rose-50"
                            onClick={() => removeLine(line.key)}
                            type="button"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 md:grid-cols-12">
                      <label className="col-span-2 min-w-0 text-xs font-bold text-slate-700 md:col-span-12 xl:col-span-5">
                        Description
                        <textarea
                          className="input mt-1 min-h-20 min-w-0 max-w-full resize-y bg-white text-sm"
                          disabled={locked}
                          onChange={(event) =>
                            updateLine(line.key, { description: event.target.value })
                          }
                          placeholder="Turnover cleaning, deep clean, linen service..."
                          rows={2}
                          value={line.description}
                        />
                      </label>
                      <label className="col-span-2 min-w-0 text-xs font-bold text-slate-700 md:col-span-5 xl:col-span-3">
                        Service Date
                        <input
                          className="input mt-1 min-w-0 max-w-full bg-white text-sm"
                          disabled={locked}
                          onChange={(event) =>
                            updateLine(line.key, { serviceDate: event.target.value })
                          }
                          type="date"
                          value={line.serviceDate}
                        />
                      </label>
                      <label className="col-span-1 min-w-0 text-xs font-bold text-slate-700 md:col-span-3 xl:col-span-2">
                        Qty
                        <input
                          className="input mt-1 min-w-0 max-w-full bg-white text-sm"
                          disabled={locked}
                          min="0.01"
                          onChange={(event) =>
                            updateLine(line.key, { quantity: event.target.value })
                          }
                          step="0.01"
                          type="number"
                          value={line.quantity}
                        />
                      </label>
                      <label className="col-span-1 min-w-0 text-xs font-bold text-slate-700 md:col-span-4 xl:col-span-2">
                        Rate ($)
                        <input
                          className="input mt-1 min-w-0 max-w-full bg-white text-sm"
                          disabled={locked}
                          min="0"
                          onChange={(event) => updateLine(line.key, { rate: event.target.value })}
                          step="0.01"
                          type="number"
                          value={line.rate}
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Step 3: Notes, Payment Instructions & Terms */}
          <section className="min-w-0 rounded-3xl border border-border bg-white p-4 shadow-2xs sm:p-5">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-black text-brand-800">
                3
              </span>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-extrabold text-slate-900">
                  Notes, Payment Instructions &amp; Terms
                </h2>
                <p className="text-xs text-slate-500">
                  Printed directly onto the client invoice and PDF layout.
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
              <label className="min-w-0 text-sm font-semibold text-slate-700">
                Client Notes
                <textarea
                  className="input mt-1 min-h-28 min-w-0 max-w-full"
                  disabled={locked}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Property/unit, service detail, or client-facing note"
                  value={notes}
                />
              </label>
              <label className="min-w-0 text-sm font-semibold text-slate-700">
                Payment Instructions
                <textarea
                  className="input mt-1 min-h-28 min-w-0 max-w-full"
                  disabled={locked}
                  onChange={(event) => setPaymentInstructions(event.target.value)}
                  value={paymentInstructions}
                />
              </label>
              <label className="min-w-0 text-sm font-semibold text-slate-700 lg:col-span-2">
                Invoice Terms
                <textarea
                  className="input mt-1 min-h-40 min-w-0 max-w-full"
                  disabled={locked}
                  onChange={(event) => setTermsText(event.target.value)}
                  value={termsText}
                />
              </label>
              <label className="min-w-0 text-sm font-semibold text-slate-700">
                Website URL
                <input
                  className="input mt-1 min-w-0 max-w-full"
                  disabled={locked}
                  onChange={(event) => setWebsiteUrl(event.target.value)}
                  value={websiteUrl}
                />
              </label>
              <label className="min-w-0 text-sm font-semibold text-slate-700">
                Terms URL
                <input
                  className="input mt-1 min-w-0 max-w-full"
                  disabled={locked}
                  onChange={(event) => setTermsUrl(event.target.value)}
                  value={termsUrl}
                />
              </label>
            </div>
          </section>
        </div>

        {/* Sticky Dock Column (Spatial Bento right column / Focus Deck stepped section 4) */}
        <aside className={`min-w-0 ${isSpatialBento ? "lg:sticky lg:top-4 lg:col-span-4" : ""}`}>
          {summaryAndLifecyclePanel}
        </aside>
      </div>

      {/* ── Live Document Preview ── */}
      <section className="min-w-0 rounded-3xl border border-border bg-slate-100/90 p-3 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-extrabold text-slate-900">
              Live Invoice Document Preview
            </h2>
            <p className="text-xs text-slate-600">
              The Print / Save PDF view uses this exact layout.
            </p>
            <p className="mt-0.5 text-[11px] font-semibold text-brand-700 md:hidden">
              Swipe horizontally to inspect full print width.
            </p>
          </div>
          <span className="shrink-0 rounded-full border border-border bg-white px-3.5 py-1.5 text-xs font-extrabold tabular-nums text-slate-800 shadow-2xs">
            {formatCurrency(total)}
          </span>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white/60 p-1 sm:p-2">
          <div className="min-w-[640px]">
            <InvoiceDocument invoice={previewInvoice} />
          </div>
        </div>
      </section>
    </div>
  );
}
