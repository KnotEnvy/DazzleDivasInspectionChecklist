import { BILLING_MODES, type BillingMode } from "@dazzle/shared";

export { BILLING_MODES };
export type { BillingMode };

export type BillingModeMeta = {
  value: BillingMode;
  label: string;
  shortLabel: string;
  description: string;
  pillClass: string;
};

export const BILLING_MODE_META: Record<BillingMode, BillingModeMeta> = {
  PER_JOB: {
    value: "PER_JOB",
    label: "Invoice per job",
    shortLabel: "Per-job",
    description: "Standard per-clean invoice in Dazzle after payroll approval.",
    pillClass: "border-brand-200 bg-brand-50 text-brand-700",
  },
  MONTHLY: {
    value: "MONTHLY",
    label: "Monthly statement",
    shortLabel: "Monthly",
    description: "No per-job invoice prompts; rolls up into Monthly Batch in Invoices.",
    pillClass: "border-cyan-200 bg-cyan-50 text-cyan-800",
  },
  EXTERNAL_AUTO: {
    value: "EXTERNAL_AUTO",
    label: "Auto-billed externally",
    shortLabel: "Auto-billed",
    description: "Revenue & payroll tracked; billed outside Dazzle (e.g. Great Ocean).",
    pillClass: "border-slate-300 bg-slate-100 text-slate-700",
  },
  NO_INVOICE: {
    value: "NO_INVOICE",
    label: "No invoice",
    shortLabel: "No invoice",
    description: "Internal, owner-stay, or comp clean — no client invoice needed.",
    pillClass: "border-slate-200 bg-slate-50 text-slate-600",
  },
};

export const BILLING_MODE_OPTIONS: BillingModeMeta[] = BILLING_MODES.map(
  (mode) => BILLING_MODE_META[mode]
);

export function getBillingModeMeta(mode?: BillingMode | null): BillingModeMeta {
  return BILLING_MODE_META[mode ?? "PER_JOB"];
}

export function formatServiceMonthLabel(timestamp?: number): string {
  if (!timestamp) {
    return "this month";
  }
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
}
