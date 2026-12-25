import { describe, expect, it } from "vitest";
import {
  buildMonthlyBatchSummary,
  formatYearMonthKey,
  formatYearMonthLabel,
  getPreviousYearMonthKey,
  isInvoiceExcludedBillingMode,
  resolveEffectiveBillingMode,
  shouldPromptPerJobInvoice,
} from "./billing";

describe("billing mode helpers", () => {
  it("defaults unset property and job billing modes to PER_JOB", () => {
    expect(resolveEffectiveBillingMode(undefined, undefined)).toBe("PER_JOB");
    expect(resolveEffectiveBillingMode(null, null)).toBe("PER_JOB");
  });

  it("uses property default when no per-job override exists and prioritizes per-job override", () => {
    expect(resolveEffectiveBillingMode(undefined, "EXTERNAL_AUTO")).toBe("EXTERNAL_AUTO");
    expect(resolveEffectiveBillingMode(undefined, "MONTHLY")).toBe("MONTHLY");
    // One-off job on a Great Ocean auto-billed property can be overridden to PER_JOB
    expect(resolveEffectiveBillingMode("PER_JOB", "EXTERNAL_AUTO")).toBe("PER_JOB");
    // One-off comp job on a monthly property can be overridden to NO_INVOICE
    expect(resolveEffectiveBillingMode("NO_INVOICE", "MONTHLY")).toBe("NO_INVOICE");
  });

  it("only prompts per-job invoices for PER_JOB and excludes EXTERNAL_AUTO and NO_INVOICE", () => {
    expect(shouldPromptPerJobInvoice("PER_JOB")).toBe(true);
    expect(shouldPromptPerJobInvoice("MONTHLY")).toBe(false);
    expect(shouldPromptPerJobInvoice("EXTERNAL_AUTO")).toBe(false);
    expect(shouldPromptPerJobInvoice("NO_INVOICE")).toBe(false);

    expect(isInvoiceExcludedBillingMode("PER_JOB")).toBe(false);
    expect(isInvoiceExcludedBillingMode("MONTHLY")).toBe(false);
    expect(isInvoiceExcludedBillingMode("EXTERNAL_AUTO")).toBe(true);
    expect(isInvoiceExcludedBillingMode("NO_INVOICE")).toBe(true);
  });

  it("formats year-month keys respecting property local timezone near midnight", () => {
    // 2026-12-31 22:30 EST == 2027-01-01 03:30 UTC
    const lateNewYearsEveEst = Date.UTC(2027, 0, 1, 3, 30, 0);
    expect(formatYearMonthKey(lateNewYearsEveEst, "America/New_York")).toBe("2026-12");
    expect(formatYearMonthKey(lateNewYearsEveEst, "UTC")).toBe("2027-01");
    expect(formatYearMonthLabel("2026-12")).toBe("December 2026");
    expect(getPreviousYearMonthKey("2027-01")).toBe("2026-12");
    expect(getPreviousYearMonthKey("2026-12")).toBe("2026-11");
  });

  it("groups monthly batch candidates by billing client, month, and unmapped properties", () => {
    const summary = buildMonthlyBatchSummary({
      currentYearMonth: "2026-12",
      selectedYearMonth: "2026-12",
      candidates: [
        {
          jobId: "job-2",
          propertyId: "prop-hbr",
          propertyName: "HBR310",
          propertyAddress: "310 Harbor Blvd",
          clientLabel: "Harbor Owners",
          serviceDate: Date.UTC(2026, 11, 18, 16, 0),
          serviceMonth: "2026-12",
          revenueAmount: 185,
          description: "HBR310 — Standard Cleaning",
          clientId: "client-1",
          clientName: "Harbor Owners LLC",
          paymentTerms: "Monthly Net 15",
          defaultDueDays: 15,
        },
        {
          jobId: "job-1",
          propertyId: "prop-hbr",
          propertyName: "HBR310",
          propertyAddress: "310 Harbor Blvd",
          clientLabel: "Harbor Owners",
          serviceDate: Date.UTC(2026, 11, 5, 16, 0),
          serviceMonth: "2026-12",
          revenueAmount: 185,
          description: "HBR310 — Standard Cleaning",
          clientId: "client-1",
          clientName: "Harbor Owners LLC",
          paymentTerms: "Monthly Net 15",
          defaultDueDays: 15,
        },
        {
          jobId: "job-3",
          propertyId: "prop-ocw",
          propertyName: "OCW507",
          propertyAddress: "507 Ocean Walk",
          clientLabel: "Ocean Walk",
          serviceDate: Date.UTC(2026, 11, 10, 16, 0),
          serviceMonth: "2026-12",
          revenueAmount: 210,
          description: "OCW507 — Standard Cleaning",
        },
        {
          jobId: "job-nov",
          propertyId: "prop-hbr",
          propertyName: "HBR310",
          propertyAddress: "310 Harbor Blvd",
          clientLabel: "Harbor Owners",
          serviceDate: Date.UTC(2026, 10, 22, 16, 0),
          serviceMonth: "2026-11",
          revenueAmount: 185,
          description: "HBR310 — Standard Cleaning",
          clientId: "client-1",
          clientName: "Harbor Owners LLC",
          paymentTerms: "Monthly Net 15",
          defaultDueDays: 15,
        },
      ],
    });

    expect(summary.availableMonths.map((m) => [m.yearMonth, m.jobCount])).toEqual([
      ["2026-12", 3],
      ["2026-11", 1],
    ]);

    expect(summary.readyClientBatches).toHaveLength(1);
    expect(summary.readyClientBatches[0]).toMatchObject({
      clientId: "client-1",
      clientName: "Harbor Owners LLC",
      jobCount: 2,
      totalRevenue: 370,
      propertyNames: ["HBR310"],
    });
    // Jobs within a batch are sorted chronologically ascending for clean monthly statements
    expect(summary.readyClientBatches[0]?.jobs.map((j) => j.jobId)).toEqual(["job-1", "job-2"]);

    expect(summary.unmappedGroups).toHaveLength(1);
    expect(summary.unmappedGroups[0]).toMatchObject({
      suggestedClientName: "Ocean Walk",
      jobCount: 1,
      totalRevenue: 210,
      propertyIds: ["prop-ocw"],
      propertyNames: ["OCW507"],
    });

    expect(summary.totals).toEqual({
      readyJobCount: 2,
      readyClientCount: 1,
      readyTotalRevenue: 370,
      unmappedJobCount: 1,
      unmappedTotalRevenue: 210,
      totalMonthlyJobsInMonth: 3,
      totalMonthlyRevenueInMonth: 580,
    });
  });
});
