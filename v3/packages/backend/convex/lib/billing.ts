import type { BillingMode } from "@dazzle/shared";
import { roundInvoiceCurrency } from "./invoices";

export const DEFAULT_BILLING_MODE: BillingMode = "PER_JOB";
export const DEFAULT_BILLING_TIMEZONE = "America/New_York";

export function resolveEffectiveBillingMode(
  jobOverride?: BillingMode | null,
  propertyDefault?: BillingMode | null
): BillingMode {
  return jobOverride ?? propertyDefault ?? DEFAULT_BILLING_MODE;
}

export function isInvoiceExcludedBillingMode(mode: BillingMode): boolean {
  return mode === "EXTERNAL_AUTO" || mode === "NO_INVOICE";
}

export function shouldPromptPerJobInvoice(mode: BillingMode): boolean {
  return mode === "PER_JOB";
}

export function formatYearMonthKey(timestamp: number, timeZone?: string): string {
  const safeZone = timeZone?.trim() || DEFAULT_BILLING_TIMEZONE;
  const date = new Date(timestamp);

  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: safeZone,
      year: "numeric",
      month: "2-digit",
    }).formatToParts(date);
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    if (year && month) {
      return `${year}-${month}`;
    }
  } catch {
    // Fall back to UTC below if a stored timezone string is invalid.
  }

  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function getPreviousYearMonthKey(yearMonth: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) {
    return yearMonth;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month === 1) {
    return `${year - 1}-12`;
  }
  return `${year}-${String(month - 1).padStart(2, "0")}`;
}

export function formatYearMonthLabel(yearMonth: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) {
    return yearMonth;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return yearMonth;
  }
  const anchor = new Date(Date.UTC(year, month - 1, 15));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(anchor);
}

export type MonthlyBatchCandidateJob<
  TJobId extends string = string,
  TPropertyId extends string = string,
  TClientId extends string = string,
> = {
  jobId: TJobId;
  propertyId: TPropertyId;
  propertyName: string;
  propertyAddress: string;
  clientLabel?: string;
  serviceDate: number;
  serviceMonth: string;
  revenueAmount: number;
  description: string;
  clientId?: TClientId;
  clientName?: string;
  paymentTerms?: string;
  defaultDueDays?: number;
};

export type MonthlyBatchMonthOption = {
  yearMonth: string;
  label: string;
  jobCount: number;
  totalRevenue: number;
  clientCount: number;
  unmappedJobCount: number;
};

export type MonthlyReadyClientBatch<
  TJobId extends string = string,
  TPropertyId extends string = string,
  TClientId extends string = string,
> = {
  clientId: TClientId;
  clientName: string;
  paymentTerms: string;
  defaultDueDays: number;
  yearMonth: string;
  monthLabel: string;
  jobCount: number;
  totalRevenue: number;
  propertyIds: TPropertyId[];
  propertyNames: string[];
  jobs: Array<{
    jobId: TJobId;
    propertyId: TPropertyId;
    propertyName: string;
    serviceDate: number;
    revenueAmount: number;
    description: string;
  }>;
};

export type MonthlyUnmappedGroup<
  TJobId extends string = string,
  TPropertyId extends string = string,
> = {
  groupKey: string;
  suggestedClientName: string;
  clientLabel?: string;
  yearMonth: string;
  monthLabel: string;
  jobCount: number;
  totalRevenue: number;
  propertyIds: TPropertyId[];
  propertyNames: string[];
  jobs: Array<{
    jobId: TJobId;
    propertyId: TPropertyId;
    propertyName: string;
    serviceDate: number;
    revenueAmount: number;
    description: string;
  }>;
};

export function buildMonthlyBatchSummary<
  TJobId extends string,
  TPropertyId extends string,
  TClientId extends string,
>(params: {
  candidates: Array<MonthlyBatchCandidateJob<TJobId, TPropertyId, TClientId>>;
  selectedYearMonth: string;
  currentYearMonth: string;
}) {
  const { candidates, selectedYearMonth, currentYearMonth } = params;
  const previousYearMonth = getPreviousYearMonthKey(currentYearMonth);

  const monthBuckets = new Map<
    string,
    {
      jobCount: number;
      totalRevenue: number;
      clientIds: Set<string>;
      unmappedJobCount: number;
    }
  >();

  for (const baseMonth of [currentYearMonth, previousYearMonth, selectedYearMonth]) {
    if (!monthBuckets.has(baseMonth)) {
      monthBuckets.set(baseMonth, {
        jobCount: 0,
        totalRevenue: 0,
        clientIds: new Set<string>(),
        unmappedJobCount: 0,
      });
    }
  }

  for (const job of candidates) {
    const bucket = monthBuckets.get(job.serviceMonth) ?? {
      jobCount: 0,
      totalRevenue: 0,
      clientIds: new Set<string>(),
      unmappedJobCount: 0,
    };
    bucket.jobCount += 1;
    bucket.totalRevenue = roundInvoiceCurrency(bucket.totalRevenue + job.revenueAmount);
    if (job.clientId) {
      bucket.clientIds.add(String(job.clientId));
    } else {
      bucket.unmappedJobCount += 1;
    }
    monthBuckets.set(job.serviceMonth, bucket);
  }

  const availableMonths: MonthlyBatchMonthOption[] = Array.from(monthBuckets.entries())
    .sort(([left], [right]) => right.localeCompare(left))
    .map(([yearMonth, bucket]) => ({
      yearMonth,
      label: formatYearMonthLabel(yearMonth),
      jobCount: bucket.jobCount,
      totalRevenue: roundInvoiceCurrency(bucket.totalRevenue),
      clientCount: bucket.clientIds.size,
      unmappedJobCount: bucket.unmappedJobCount,
    }));

  const monthJobs = candidates
    .filter((job) => job.serviceMonth === selectedYearMonth)
    .sort((left, right) => left.serviceDate - right.serviceDate);

  const clientMap = new Map<
    string,
    MonthlyReadyClientBatch<TJobId, TPropertyId, TClientId> & {
      propertyIdSet: Set<TPropertyId>;
      propertyNameSet: Set<string>;
    }
  >();

  const unmappedMap = new Map<
    string,
    MonthlyUnmappedGroup<TJobId, TPropertyId> & {
      propertyIdSet: Set<TPropertyId>;
      propertyNameSet: Set<string>;
    }
  >();

  const monthLabel = formatYearMonthLabel(selectedYearMonth);

  for (const job of monthJobs) {
    const lineItem = {
      jobId: job.jobId,
      propertyId: job.propertyId,
      propertyName: job.propertyName,
      serviceDate: job.serviceDate,
      revenueAmount: roundInvoiceCurrency(job.revenueAmount),
      description: job.description,
    };

    if (job.clientId) {
      const key = String(job.clientId);
      const existing = clientMap.get(key) ?? {
        clientId: job.clientId,
        clientName: job.clientName ?? "Billing Client",
        paymentTerms: job.paymentTerms ?? "Due on Delivery",
        defaultDueDays: job.defaultDueDays ?? 0,
        yearMonth: selectedYearMonth,
        monthLabel,
        jobCount: 0,
        totalRevenue: 0,
        propertyIds: [],
        propertyNames: [],
        jobs: [],
        propertyIdSet: new Set<TPropertyId>(),
        propertyNameSet: new Set<string>(),
      };

      existing.jobCount += 1;
      existing.totalRevenue = roundInvoiceCurrency(existing.totalRevenue + job.revenueAmount);
      existing.propertyIdSet.add(job.propertyId);
      existing.propertyNameSet.add(job.propertyName);
      existing.jobs.push(lineItem);
      clientMap.set(key, existing);
    } else {
      const label = job.clientLabel?.trim() || "";
      const groupKey = label
        ? `label:${label.toLowerCase()}`
        : `property:${String(job.propertyId)}`;
      const suggestedClientName = label || job.propertyName;
      const existing = unmappedMap.get(groupKey) ?? {
        groupKey,
        suggestedClientName,
        clientLabel: label || undefined,
        yearMonth: selectedYearMonth,
        monthLabel,
        jobCount: 0,
        totalRevenue: 0,
        propertyIds: [],
        propertyNames: [],
        jobs: [],
        propertyIdSet: new Set<TPropertyId>(),
        propertyNameSet: new Set<string>(),
      };

      existing.jobCount += 1;
      existing.totalRevenue = roundInvoiceCurrency(existing.totalRevenue + job.revenueAmount);
      existing.propertyIdSet.add(job.propertyId);
      existing.propertyNameSet.add(job.propertyName);
      existing.jobs.push(lineItem);
      unmappedMap.set(groupKey, existing);
    }
  }

  const readyClientBatches: Array<MonthlyReadyClientBatch<TJobId, TPropertyId, TClientId>> =
    Array.from(clientMap.values())
      .map(({ propertyIdSet, propertyNameSet, ...batch }) => ({
        ...batch,
        propertyIds: Array.from(propertyIdSet),
        propertyNames: Array.from(propertyNameSet).sort((a, b) =>
          a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
        ),
      }))
      .sort((left, right) => left.clientName.localeCompare(right.clientName));

  const unmappedGroups: Array<MonthlyUnmappedGroup<TJobId, TPropertyId>> = Array.from(
    unmappedMap.values()
  )
    .map(({ propertyIdSet, propertyNameSet, ...group }) => ({
      ...group,
      propertyIds: Array.from(propertyIdSet),
      propertyNames: Array.from(propertyNameSet).sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
      ),
    }))
    .sort((left, right) => left.suggestedClientName.localeCompare(right.suggestedClientName));

  const readyJobCount = readyClientBatches.reduce((sum, batch) => sum + batch.jobCount, 0);
  const readyTotalRevenue = roundInvoiceCurrency(
    readyClientBatches.reduce((sum, batch) => sum + batch.totalRevenue, 0)
  );
  const unmappedJobCount = unmappedGroups.reduce((sum, group) => sum + group.jobCount, 0);
  const unmappedTotalRevenue = roundInvoiceCurrency(
    unmappedGroups.reduce((sum, group) => sum + group.totalRevenue, 0)
  );

  return {
    selectedYearMonth,
    selectedMonthLabel: monthLabel,
    availableMonths,
    readyClientBatches,
    unmappedGroups,
    totals: {
      readyJobCount,
      readyClientCount: readyClientBatches.length,
      readyTotalRevenue,
      unmappedJobCount,
      unmappedTotalRevenue,
      totalMonthlyJobsInMonth: readyJobCount + unmappedJobCount,
      totalMonthlyRevenueInMonth: roundInvoiceCurrency(readyTotalRevenue + unmappedTotalRevenue),
    },
  };
}
