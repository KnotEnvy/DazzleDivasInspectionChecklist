import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Building2,
  Calculator,
  CalendarRange,
  CheckCircle2,
  Clock3,
  DollarSign,
  Info,
  LockOpen,
  ReceiptText,
  Save,
  Sparkles,
  TrendingUp,
  Users,
} from "lucide-react";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import {
  BILLING_MODE_OPTIONS,
  formatServiceMonthLabel,
  getBillingModeMeta,
  type BillingMode,
} from "@/lib/billingModes";

export type InspectionFinanceReview = {
  jobId: string;
  propertyId?: string;
  jobType: "CLEANING" | "INSPECTION";
  financialScope: "CLEANING" | "INSPECTION";
  inspectionId: string;
  propertyName: string;
  assigneeName: string;
  assigneeNames?: string[];
  assignmentCount?: number;
  scheduledStart: number;
  completedAt?: number;
  jobStatus: string;
  financeStatus: "FORECAST" | "PENDING_REVIEW" | "APPROVED";
  billingMode?: BillingMode;
  propertyBillingMode?: BillingMode;
  billingModeOverride?: BillingMode;
  linkedInvoiceId?: string;
  linkedInvoiceNumber?: string;
  linkedInvoiceStatus?: string;
  revenueAmount?: number;
  roomComboUnits?: number;
  perRoomComboRate?: number;
  unitBonus?: number;
  payrollAmount?: number;
  grossMargin?: number;
  missingFields: string[];
  warnings: string[];
  adminNotes: string;
  approvedAt?: number;
  approvedById?: string;
  unlockReason?: string;
  canApprove: boolean;
};

type FinanceDraft = {
  revenueAmount: string;
  roomComboUnits: string;
  perRoomComboRate: string;
  unitBonus: string;
  adminNotes: string;
};

function toInputValue(value?: number) {
  return value === undefined ? "" : String(value);
}

function parseOptionalNumber(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function roundCurrency(value: number) {
  return Math.round(value * 100) / 100;
}

function formatCurrency(value?: number) {
  if (value === undefined) {
    return "--";
  }

  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(value);
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || name;
}

export function InspectionFinancePanel(props: {
  review: InspectionFinanceReview | null;
  saving: boolean;
  approving: boolean;
  unlocking: boolean;
  updatingBillingMode?: boolean;
  onSave: (draft: FinanceDraft) => Promise<void>;
  onApprove: (draft: FinanceDraft) => Promise<void>;
  onUnlock: (reason: string) => Promise<void>;
  onChangeBillingMode?: (override: BillingMode | null) => Promise<void>;
}) {
  const {
    review,
    saving,
    approving,
    unlocking,
    updatingBillingMode = false,
    onSave,
    onApprove,
    onUnlock,
    onChangeBillingMode,
  } = props;
  const navigate = useNavigate();
  const [draft, setDraft] = useState<FinanceDraft>({
    revenueAmount: "",
    roomComboUnits: "",
    perRoomComboRate: "",
    unitBonus: "",
    adminNotes: "",
  });
  const [unlockReason, setUnlockReason] = useState("");
  const [celebrateKey, setCelebrateKey] = useState<number>(0);
  const prevStatusRef = useRef<InspectionFinanceReview["financeStatus"] | null>(null);

  useEffect(() => {
    if (!review) {
      return;
    }

    setDraft({
      revenueAmount: toInputValue(review.revenueAmount),
      roomComboUnits: toInputValue(review.roomComboUnits),
      perRoomComboRate: toInputValue(review.perRoomComboRate),
      unitBonus: toInputValue(review.unitBonus),
      adminNotes: review.adminNotes ?? "",
    });
    setUnlockReason(review.unlockReason ?? "");

    if (
      prevStatusRef.current !== null &&
      prevStatusRef.current !== "APPROVED" &&
      review.financeStatus === "APPROVED"
    ) {
      setCelebrateKey((count) => count + 1);
    }
    prevStatusRef.current = review.financeStatus;
  }, [review]);

  const liveMetrics = useMemo(() => {
    if (!review) {
      return {
        revenue: undefined as number | undefined,
        payroll: undefined as number | undefined,
        perWorkerShare: undefined as number | undefined,
        gross: undefined as number | undefined,
      };
    }

    const revenueInput = parseOptionalNumber(draft.revenueAmount);
    const combosInput = parseOptionalNumber(draft.roomComboUnits);
    const rateInput = parseOptionalNumber(draft.perRoomComboRate);
    const bonusInput = parseOptionalNumber(draft.unitBonus);

    const revenue =
      review.financialScope === "CLEANING"
        ? revenueInput ?? review.revenueAmount
        : undefined;
    const payroll =
      combosInput !== undefined && rateInput !== undefined && bonusInput !== undefined
        ? roundCurrency(combosInput * rateInput + bonusInput)
        : review.payrollAmount;
    const splitCount = Math.max(1, review.assignmentCount ?? 1);
    const perWorkerShare =
      payroll !== undefined && splitCount > 1
        ? roundCurrency(payroll / splitCount)
        : undefined;
    const gross =
      revenue !== undefined && payroll !== undefined
        ? roundCurrency(revenue - payroll)
        : review.grossMargin;

    return { revenue, payroll, perWorkerShare, gross };
  }, [draft, review]);

  if (!review) {
    return (
      <section className="rounded-3xl border border-border bg-white p-5 shadow-2xs">
        <div className="flex items-center gap-3">
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
            <Calculator className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-extrabold text-slate-900">
              Financial Approval
            </h2>
            <p className="text-sm text-slate-600">
              This checklist is not linked to a payroll-eligible job.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const locked = review.financeStatus === "APPROVED";
  const tracksRevenue = review.financialScope === "CLEANING";
  const effectiveBillingMode: BillingMode =
    review.billingMode ?? review.billingModeOverride ?? review.propertyBillingMode ?? "PER_JOB";
  const propertyDefaultBillingMode: BillingMode = review.propertyBillingMode ?? "PER_JOB";
  const effectiveBillingMeta = getBillingModeMeta(effectiveBillingMode);
  const propertyDefaultMeta = getBillingModeMeta(propertyDefaultBillingMode);
  const serviceMonthLabel = formatServiceMonthLabel(review.completedAt ?? review.scheduledStart);
  const splitCount = review.assignmentCount ?? 1;
  const workerLabel =
    review.assigneeNames && review.assigneeNames.length > 0
      ? review.assigneeNames.map(firstName).join(" + ")
      : firstName(review.assigneeName);

  const hasValidDraftForApprove =
    review.jobStatus === "COMPLETED" &&
    (!tracksRevenue || parseOptionalNumber(draft.revenueAmount) !== undefined) &&
    parseOptionalNumber(draft.roomComboUnits) !== undefined &&
    parseOptionalNumber(draft.perRoomComboRate) !== undefined &&
    parseOptionalNumber(draft.unitBonus) !== undefined;
  const canApproveNow = review.canApprove || hasValidDraftForApprove;

  return (
    <section
      className={`min-w-0 overflow-hidden rounded-3xl border bg-white shadow-sm ${
        locked ? "border-emerald-200/90" : "border-brand-200/80"
      }`}
    >
      {/* Top Bento Banner */}
      <div
        className={`border-b p-4 sm:p-5 ${
          locked
            ? "border-emerald-100 bg-[linear-gradient(135deg,#ecfdf5_0%,#ffffff_55%,#ecfeff_100%)]"
            : "border-brand-100 bg-[linear-gradient(135deg,#fdf2f8_0%,#ffffff_55%,#fffbeb_100%)]"
        }`}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-4">
          <div className="flex min-w-0 flex-1 flex-wrap items-start gap-3 sm:gap-3.5">
            {locked ? (
              <DazzleButterfly
                className="shrink-0"
                celebrateKey={celebrateKey || review.approvedAt || 1}
                interactive
                mood="celebrate"
                size="md"
                whisper="Approved for payroll!"
              />
            ) : (
              <div className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-100 text-brand-700 shadow-2xs sm:h-12 sm:w-12">
                <Calculator className="h-5 w-5 sm:h-6 sm:w-6" />
              </div>
            )}

            <div className="min-w-0 flex-[1_1_16rem]">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className={locked ? "pill-badge success" : "pill-badge warn"}>
                  {locked ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                  {locked
                    ? "Approved for Payroll"
                    : review.financeStatus === "PENDING_REVIEW"
                      ? "Pending Review"
                      : "Forecast"}
                </span>
                <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-brand-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-brand-800">
                  <Users className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {workerLabel}
                    {splitCount > 1 ? ` · Split ${splitCount} ways` : ""}
                  </span>
                </span>
                {tracksRevenue ? (
                  <span
                    className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${effectiveBillingMeta.pillClass}`}
                  >
                    {effectiveBillingMeta.shortLabel}
                    {review.billingModeOverride ? " (Override)" : ""}
                  </span>
                ) : null}
              </div>
              <h2 className="mt-1.5 font-display text-lg font-extrabold text-slate-900 sm:text-xl">
                {tracksRevenue ? "Job Financials & Payroll Approval" : "Inspector Pay Approval"}
              </h2>
              <p className="mt-0.5 text-sm text-slate-600">
                {tracksRevenue
                  ? "Verify revenue, combo rooms, and cleaner pay rates before approving this job into realized totals."
                  : "Verify inspector combo rooms and pay rates before approving into worker Pay history."}
              </p>
            </div>
          </div>

          {locked && tracksRevenue ? (
            review.linkedInvoiceId && review.linkedInvoiceNumber ? (
              <Link
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 text-sm font-bold text-emerald-800 shadow-2xs transition hover:border-emerald-300 hover:bg-emerald-50 sm:w-auto sm:shrink-0"
                to={`/invoices/${review.linkedInvoiceId}`}
              >
                <ReceiptText className="h-4 w-4 shrink-0 text-emerald-700" />
                Invoiced #{review.linkedInvoiceNumber}
              </Link>
            ) : effectiveBillingMode === "PER_JOB" ? (
              <button
                className="field-button primary inline-flex w-full items-center justify-center gap-2 px-4 text-sm sm:w-auto sm:shrink-0"
                onClick={() => navigate(`/invoices/new?jobId=${review.jobId}`)}
                type="button"
              >
                <ReceiptText className="h-4 w-4 shrink-0" />
                Create Invoice From Job
              </button>
            ) : effectiveBillingMode === "MONTHLY" ? (
              <Link
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-cyan-200 bg-cyan-50/90 px-4 text-xs font-bold text-cyan-900 transition hover:border-cyan-300 hover:bg-cyan-100 sm:w-auto sm:shrink-0"
                to="/invoices?tab=monthly"
              >
                <CalendarRange className="h-4 w-4 shrink-0 text-cyan-700" />
                Monthly Batch · {serviceMonthLabel}
              </Link>
            ) : (
              <span className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white/90 px-3.5 text-xs font-bold text-slate-700 sm:w-auto sm:shrink-0">
                <Building2 className="h-4 w-4 shrink-0 text-slate-500" />
                {effectiveBillingMode === "EXTERNAL_AUTO"
                  ? "Auto-billed externally · No invoice needed"
                  : "No invoice needed"}
              </span>
            )
          ) : null}
        </div>

        {/* Live Summary Bento Tiles */}
        <div
          className={`mt-4 grid gap-2.5 ${
            tracksRevenue ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-2"
          }`}
        >
          {tracksRevenue ? (
            <SummaryTile
              icon={<DollarSign className="h-4 w-4" />}
              label="Cleaning Revenue"
              tone="brand"
              value={formatCurrency(liveMetrics.revenue)}
            />
          ) : null}
          <SummaryTile
            detail={
              liveMetrics.perWorkerShare !== undefined
                ? `${formatCurrency(liveMetrics.perWorkerShare)} each (${splitCount}-way split)`
                : "Approved for payroll — not a payout record"
            }
            icon={<Calculator className="h-4 w-4" />}
            label="Total Payroll"
            tone="cyan"
            value={formatCurrency(liveMetrics.payroll)}
          />
          {tracksRevenue ? (
            <SummaryTile
              icon={<TrendingUp className="h-4 w-4" />}
              label="Gross Margin"
              tone="emerald"
              value={formatCurrency(liveMetrics.gross)}
            />
          ) : null}
          <SummaryTile
            icon={<Clock3 className="h-4 w-4" />}
            label="Completed"
            tone="neutral"
            value={
              review.completedAt
                ? new Date(review.completedAt).toLocaleString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })
                : "--"
            }
          />
        </div>
      </div>

      {/* Main Editable Bento Body */}
      <div className="space-y-4 p-4 sm:p-5">
        {review.warnings.length > 0 ? (
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div className="min-w-0">
              <p className="font-bold">Review Needed</p>
              <p className="mt-0.5 break-words text-xs leading-relaxed text-amber-900">
                {review.warnings.join(" ")}
              </p>
            </div>
          </div>
        ) : null}

        {review.missingFields.length > 0 && !locked ? (
          <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-sm font-semibold text-rose-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span className="min-w-0 break-words">Missing fields before approval: {review.missingFields.join(", ")}</span>
          </div>
        ) : null}

        <div
          className={`grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3 ${
            tracksRevenue ? "xl:grid-cols-4" : "xl:grid-cols-3"
          }`}
        >
          {tracksRevenue ? (
            <label className="min-w-0 rounded-2xl border border-border bg-slate-50/70 p-3 text-xs font-bold uppercase tracking-wider text-slate-600">
              Revenue Amount ($)
              <input
                className="input mt-1.5 min-w-0 max-w-full bg-white text-base font-bold text-slate-900"
                disabled={locked}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, revenueAmount: event.target.value }))
                }
                step="0.01"
                type="number"
                value={draft.revenueAmount}
              />
            </label>
          ) : null}

          <label className="min-w-0 rounded-2xl border border-border bg-slate-50/70 p-3 text-xs font-bold uppercase tracking-wider text-slate-600">
            Room Combo Units
            <input
              className="input mt-1.5 min-w-0 max-w-full bg-white text-base font-bold text-slate-900"
              disabled={locked}
              onChange={(event) =>
                setDraft((current) => ({ ...current, roomComboUnits: event.target.value }))
              }
              step="0.5"
              type="number"
              value={draft.roomComboUnits}
            />
          </label>

          <label className="min-w-0 rounded-2xl border border-border bg-slate-50/70 p-3 text-xs font-bold uppercase tracking-wider text-slate-600">
            Per-Room Rate ($)
            <input
              className="input mt-1.5 min-w-0 max-w-full bg-white text-base font-bold text-slate-900"
              disabled={locked}
              onChange={(event) =>
                setDraft((current) => ({ ...current, perRoomComboRate: event.target.value }))
              }
              step="0.01"
              type="number"
              value={draft.perRoomComboRate}
            />
          </label>

          <label className="min-w-0 rounded-2xl border border-border bg-slate-50/70 p-3 text-xs font-bold uppercase tracking-wider text-slate-600">
            Unit Bonus ($)
            <input
              className="input mt-1.5 min-w-0 max-w-full bg-white text-base font-bold text-slate-900"
              disabled={locked}
              onChange={(event) =>
                setDraft((current) => ({ ...current, unitBonus: event.target.value }))
              }
              step="0.01"
              type="number"
              value={draft.unitBonus}
            />
          </label>
        </div>

        <label className="block text-sm font-semibold text-slate-700">
          Admin Notes
          <textarea
            className="input mt-1 min-h-24 min-w-0 max-w-full"
            disabled={locked}
            onChange={(event) =>
              setDraft((current) => ({ ...current, adminNotes: event.target.value }))
            }
            placeholder="Adjustment notes, split rationale, or bonus context..."
            value={draft.adminNotes}
          />
        </label>

        {/* Per-Job Billing Method Control (works before or after payroll approval!) */}
        {tracksRevenue && onChangeBillingMode ? (
          <div className="rounded-2xl border border-border bg-slate-50/75 p-3.5">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                  Client Billing Method
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  Revenue &amp; payroll stay tracked. Choose whether this clean needs a Dazzle
                  invoice or follows the property default ({propertyDefaultMeta.label}).
                </p>
              </div>
              <select
                aria-label="Billing method for this job"
                className="input min-h-[44px] w-full bg-white text-sm font-semibold sm:w-64 sm:shrink-0"
                disabled={updatingBillingMode || Boolean(review.linkedInvoiceId)}
                onChange={(event) => {
                  const value = event.target.value;
                  void onChangeBillingMode(value === "DEFAULT" ? null : (value as BillingMode));
                }}
                value={review.billingModeOverride ?? "DEFAULT"}
              >
                <option value="DEFAULT">
                  Property default ({propertyDefaultMeta.label})
                </option>
                {BILLING_MODE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    This job only: {option.label}
                  </option>
                ))}
              </select>
            </div>
            {review.linkedInvoiceId && review.linkedInvoiceNumber ? (
              <p className="mt-2 text-xs font-semibold text-emerald-700">
                Attached to Invoice #{review.linkedInvoiceNumber}. Void or edit that invoice to
                change billing treatment.
              </p>
            ) : null}
          </div>
        ) : null}

        {/* Payroll Guardrail */}
        <div className="flex items-start gap-2 rounded-2xl border border-cyan-200/70 bg-cyan-50/60 px-3.5 py-2.5 text-xs font-semibold text-cyan-950">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-700" />
          <span className="min-w-0">
            Approving locks this snapshot as <strong>approved for payroll</strong> (not a payout
            record). Multi-cleaner jobs split combo rooms, units, and payroll evenly across{" "}
            {splitCount > 1 ? `all ${splitCount} assigned workers` : "assigned workers"}.
          </span>
        </div>

        {/* Action Controls */}
        {!locked ? (
          <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2.5">
            <button
              className="field-button go inline-flex w-full items-center justify-center gap-2 px-5 text-sm sm:w-auto"
              disabled={approving || !canApproveNow}
              onClick={() => void onApprove(draft)}
              type="button"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {approving ? "Approving..." : "Approve Financials"}
            </button>
            <button
              className="field-button secondary inline-flex w-full items-center justify-center gap-2 px-4 text-sm sm:w-auto"
              disabled={saving}
              onClick={() => void onSave(draft)}
              type="button"
            >
              <Save className="h-4 w-4 shrink-0" />
              {saving ? "Saving..." : "Save Draft"}
            </button>
          </div>
        ) : (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <p className="flex items-start gap-2 text-sm font-extrabold text-emerald-950">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                <span className="min-w-0 break-words">
                  Approved for payroll{" "}
                  {review.approvedAt ? `on ${new Date(review.approvedAt).toLocaleString()}` : ""}
                </span>
              </p>
              {tracksRevenue && review.linkedInvoiceId && review.linkedInvoiceNumber ? (
                <Link
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-3.5 text-xs font-bold text-emerald-800 transition hover:border-emerald-300 hover:bg-emerald-50"
                  to={`/invoices/${review.linkedInvoiceId}`}
                >
                  <ReceiptText className="h-3.5 w-3.5 shrink-0" />
                  View Invoice #{review.linkedInvoiceNumber}
                </Link>
              ) : tracksRevenue && effectiveBillingMode === "MONTHLY" ? (
                <Link
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-cyan-200 bg-white px-3.5 text-xs font-bold text-cyan-800 transition hover:border-cyan-300 hover:bg-cyan-50"
                  to="/invoices?tab=monthly"
                >
                  <CalendarRange className="h-3.5 w-3.5 shrink-0" />
                  Ready in Monthly Batch ({serviceMonthLabel})
                </Link>
              ) : tracksRevenue && effectiveBillingMode === "EXTERNAL_AUTO" ? (
                <span className="text-xs font-semibold text-slate-600">
                  Auto-billed externally — switch override above for a one-off invoice
                </span>
              ) : null}
            </div>

            <details className="mt-3 rounded-xl border border-border bg-white p-3">
              <summary className="cursor-pointer py-1 text-xs font-bold text-slate-700">
                Need to revise numbers? Unlock financial record
              </summary>
              <div className="mt-3 space-y-2.5 border-t border-border pt-3">
                <label className="block text-xs font-bold text-slate-700">
                  Unlock Reason (required for audit log)
                  <textarea
                    className="input mt-1 min-h-20 min-w-0 max-w-full bg-white text-sm"
                    onChange={(event) => setUnlockReason(event.target.value)}
                    placeholder="Explain why this approved record needs editing..."
                    value={unlockReason}
                  />
                </label>
                <button
                  className="field-button secondary inline-flex w-full items-center justify-center gap-2 px-4 text-sm sm:w-auto"
                  disabled={unlocking || unlockReason.trim().length === 0}
                  onClick={() => void onUnlock(unlockReason.trim())}
                  type="button"
                >
                  <LockOpen className="h-4 w-4 shrink-0" />
                  {unlocking ? "Unlocking..." : "Unlock For Edit"}
                </button>
              </div>
            </details>
          </div>
        )}
      </div>
    </section>
  );
}

function SummaryTile({
  detail,
  icon,
  label,
  tone = "neutral",
  value,
}: {
  detail?: string;
  icon: React.ReactNode;
  label: string;
  tone?: "brand" | "cyan" | "emerald" | "neutral";
  value: string;
}) {
  const styles = {
    brand: {
      card: "border-brand-200/80 bg-white",
      badge: "text-brand-700",
    },
    cyan: {
      card: "border-cyan-200/80 bg-white",
      badge: "text-cyan-700",
    },
    emerald: {
      card: "border-emerald-200/80 bg-white",
      badge: "text-emerald-700",
    },
    neutral: {
      card: "border-border bg-white",
      badge: "text-slate-500",
    },
  }[tone];

  return (
    <div className={`min-w-0 rounded-2xl border p-3 shadow-2xs ${styles.card}`}>
      <p
        className={`flex items-center gap-1.5 text-[10px] font-extrabold uppercase leading-tight tracking-wider sm:text-[11px] ${styles.badge}`}
      >
        <span className="shrink-0">{icon}</span>
        <span className="min-w-0 truncate">{label}</span>
      </p>
      <p className="mt-1 break-words text-base font-black tabular-nums text-slate-900 sm:text-lg">{value}</p>
      {detail ? <p className="mt-0.5 break-words text-[11px] leading-snug text-slate-500">{detail}</p> : null}
    </div>
  );
}
