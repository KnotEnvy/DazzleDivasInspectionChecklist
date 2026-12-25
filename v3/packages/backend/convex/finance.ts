import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { requireAdmin, requireAuth } from "./lib/permissions";
import {
  calculateCleanerPayroll,
  calculateApprovedPayrollShare,
  calculateChecklistHours,
  calculateGrossMargin,
  deriveRoomComboUnitsFromProperty,
  roundCurrency,
  summarizeApprovedWorkerPay,
} from "./lib/finance";
import { DEFAULT_BILLING_MODE, resolveEffectiveBillingMode } from "./lib/billing";
import { billingModeValidator } from "./lib/validators";
import type { BillingMode } from "@dazzle/shared";

const DAY_MS = 24 * 60 * 60 * 1000;
const FINANCE_BACKEND_UNAVAILABLE_MESSAGE =
  "Finance data is unavailable on this Convex deployment. Deploy the latest Convex production schema/functions and refresh.";
const FINANCE_STORAGE_ERROR_MARKERS = [
  "financepropertyconfigs",
  "workerpayprofiles",
  "jobfinancials",
  "financeevents",
] as const;

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

function isFinanceStorageError(error: unknown) {
  const message = getErrorMessage(error).toLowerCase();
  return FINANCE_STORAGE_ERROR_MARKERS.some((marker) => message.includes(marker));
}

async function withFinanceReadFallback<T>(operation: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (isFinanceStorageError(error)) {
      return fallback;
    }

    throw error;
  }
}

async function withFinanceWriteGuard<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (isFinanceStorageError(error)) {
      throw new Error(FINANCE_BACKEND_UNAVAILABLE_MESSAGE);
    }

    throw error;
  }
}

const optionalCurrencyValidator = v.optional(v.union(v.number(), v.null()));
const workerRoleValidator = v.union(v.literal("CLEANER"), v.literal("INSPECTOR"));
const jobFinancialStatusValidator = v.union(
  v.literal("DRAFT"),
  v.literal("PENDING_REVIEW"),
  v.literal("APPROVED")
);

type FinanceJobStatus = "FORECAST" | "PENDING_REVIEW" | "APPROVED";

type DerivedFinanceSnapshot = {
  financeStatus: FinanceJobStatus;
  revenueAmount?: number;
  roomComboUnits?: number;
  perRoomComboRate?: number;
  unitBonus?: number;
  payrollAmount?: number;
  grossMargin?: number;
  missingFields: string[];
  warnings: string[];
};

function isDefined<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

function normalizeOptionalNumber(value: number | null | undefined) {
  return value === null || value === undefined ? undefined : roundCurrency(value);
}

function isCleaningJob(job: Pick<Doc<"jobs">, "jobType">) {
  return job.jobType === "CLEANING";
}

function getPayrollScope(job: Pick<Doc<"jobs">, "jobType">) {
  if (job.jobType === "CLEANING") {
    return "CLEANING" as const;
  }

  if (job.jobType === "INSPECTION") {
    return "INSPECTION" as const;
  }

  return null;
}

function getPayrollRole(job: Pick<Doc<"jobs">, "jobType">) {
  const scope = getPayrollScope(job);
  return scope === "CLEANING" ? "CLEANER" as const : scope === "INSPECTION" ? "INSPECTOR" as const : null;
}

function isPayrollJob(job: Pick<Doc<"jobs">, "jobType">) {
  return getPayrollScope(job) !== null;
}

function getAssignedWorkerIds(job: Pick<Doc<"jobs">, "assigneeId" | "additionalAssigneeIds">) {
  return [...new Set([job.assigneeId, ...(job.additionalAssigneeIds ?? [])].filter(isDefined))];
}

function getSplitCount(job: Pick<Doc<"jobs">, "assigneeId" | "additionalAssigneeIds">) {
  return Math.max(1, getAssignedWorkerIds(job).length);
}

async function getPropertyConfigByPropertyId(ctx: QueryCtx | MutationCtx, propertyId: Id<"properties">) {
  return withFinanceReadFallback(async () => {
    const configs = await ctx.db
      .query("financePropertyConfigs")
      .withIndex("by_property", (q) => q.eq("propertyId", propertyId))
      .collect();

    return configs.sort((left, right) => right._creationTime - left._creationTime)[0] ?? null;
  }, null);
}

async function getJobFinancialByJobId(ctx: QueryCtx | MutationCtx, jobId: Id<"jobs">) {
  return withFinanceReadFallback(async () => {
    const records = await ctx.db
      .query("jobFinancials")
      .withIndex("by_job", (q) => q.eq("jobId", jobId))
      .collect();

    return records.sort((left, right) => right._creationTime - left._creationTime)[0] ?? null;
  }, null);
}

type ActiveInvoiceLink = {
  invoiceId: Id<"invoices">;
  invoiceNumber: string;
  status: Doc<"invoices">["status"];
};

async function loadActiveInvoiceLinksByJobId(
  ctx: QueryCtx | MutationCtx,
  jobIds: Array<Id<"jobs">>
): Promise<Map<Id<"jobs">, ActiveInvoiceLink>> {
  const uniqueJobIds = [...new Set(jobIds)];
  const linesByJob = await Promise.all(
    uniqueJobIds.map(async (jobId) => {
      const lines = await ctx.db
        .query("invoiceLineItems")
        .withIndex("by_job", (q) => q.eq("jobId", jobId))
        .collect();
      return [jobId, lines] as const;
    })
  );

  const invoiceIds = [
    ...new Set(linesByJob.flatMap(([, lines]) => lines.map((line) => line.invoiceId))),
  ];
  const invoices = await Promise.all(
    invoiceIds.map(async (invoiceId) => [invoiceId, await ctx.db.get(invoiceId)] as const)
  );
  const invoiceById = new Map(invoices);
  const linkByJobId = new Map<Id<"jobs">, ActiveInvoiceLink>();

  for (const [jobId, lines] of linesByJob) {
    for (const line of lines) {
      const invoice = invoiceById.get(line.invoiceId);
      if (invoice && invoice.status !== "VOID") {
        linkByJobId.set(jobId, {
          invoiceId: invoice._id,
          invoiceNumber: invoice.invoiceNumber,
          status: invoice.status,
        });
        break;
      }
    }
  }

  return linkByJobId;
}

async function getLinkedJobForInspection(ctx: QueryCtx | MutationCtx, inspectionId: Id<"inspections">) {
  const jobs = await ctx.db
    .query("jobs")
    .withIndex("by_linked_inspection", (q) => q.eq("linkedInspectionId", inspectionId))
    .collect();

  return jobs.sort((left, right) => right._creationTime - left._creationTime)[0] ?? null;
}

async function getActiveWorkerPayProfile(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users"> | undefined,
  role: "CLEANER" | "INSPECTOR",
  atTime: number
) {
  if (!userId) {
    return null;
  }

  return withFinanceReadFallback(async () => {
    const profiles = await ctx.db
      .query("workerPayProfiles")
      .withIndex("by_user_role_active", (q) =>
        q.eq("userId", userId).eq("role", role).eq("isActive", true)
      )
      .collect();

    return (
      profiles
        .filter(
          (profile) =>
            profile.effectiveStart <= atTime &&
            (profile.effectiveEnd === undefined || profile.effectiveEnd >= atTime)
        )
        .sort((left, right) => right.effectiveStart - left.effectiveStart)[0] ?? null
    );
  }, null);
}

function buildDerivedFinanceSnapshot(params: {
  job: Doc<"jobs">;
  property: Doc<"properties"> | null;
  propertyConfig: Doc<"financePropertyConfigs"> | null;
  workerPayProfile: Doc<"workerPayProfiles"> | null;
  jobFinancial: Doc<"jobFinancials"> | null;
}): DerivedFinanceSnapshot {
  const { job, property, propertyConfig, workerPayProfile, jobFinancial } = params;
  const roomComboUnits =
    jobFinancial?.roomComboUnitsSnapshot ??
    propertyConfig?.roomComboUnits ??
    deriveRoomComboUnitsFromProperty({
      bedrooms: property?.bedrooms,
      bathrooms: property?.bathrooms,
    });
  const revenueAmount = isCleaningJob(job)
    ? jobFinancial?.revenueAmountSnapshot ?? propertyConfig?.cleaningRevenuePerJob
    : undefined;
  const perRoomComboRate =
    jobFinancial?.perRoomComboRateSnapshot ?? workerPayProfile?.perRoomComboRate;
  const unitBonus = jobFinancial?.unitBonusSnapshot ?? workerPayProfile?.unitBonus;
  const payrollAmount =
    jobFinancial?.payrollAmountSnapshot ??
    calculateCleanerPayroll({
      roomComboUnits,
      perRoomComboRate,
      unitBonus,
    });
  const grossMargin = calculateGrossMargin(revenueAmount, payrollAmount);

  const warnings: string[] = [];
  const missingFields: string[] = [];

  if (!propertyConfig) {
    warnings.push("Property finance settings have not been saved yet.");
  }

  if (job.assigneeId && !workerPayProfile) {
    warnings.push("Worker pay profile is missing for the assigned worker.");
  }

  if (isCleaningJob(job) && revenueAmount === undefined) {
    missingFields.push("Revenue amount");
  }
  if (roomComboUnits === undefined) {
    missingFields.push("Room combo units");
  }
  if (perRoomComboRate === undefined) {
    missingFields.push("Per-room combo rate");
  }
  if (unitBonus === undefined) {
    missingFields.push("Unit bonus");
  }
  if (payrollAmount === undefined) {
    missingFields.push("Payroll amount");
  }

  const financeStatus: FinanceJobStatus =
    jobFinancial?.status === "APPROVED"
      ? "APPROVED"
      : job.status === "COMPLETED"
        ? "PENDING_REVIEW"
        : "FORECAST";

  return {
    financeStatus,
    revenueAmount,
    roomComboUnits,
    perRoomComboRate,
    unitBonus,
    payrollAmount,
    grossMargin,
    missingFields,
    warnings,
  };
}

async function recordFinanceEvent(
  ctx: MutationCtx,
  params: {
    jobFinancialId: Id<"jobFinancials">;
    jobId: Id<"jobs">;
    actorId: Id<"users">;
    eventType: string;
    metadata?: Record<string, unknown>;
  }
) {
  await withFinanceWriteGuard(() =>
    ctx.db.insert("financeEvents", {
      jobFinancialId: params.jobFinancialId,
      jobId: params.jobId,
      actorId: params.actorId,
      eventType: params.eventType,
      metadata: params.metadata ? JSON.stringify(params.metadata) : undefined,
      createdAt: Date.now(),
    })
  );
}

async function upsertJobFinancialRecord(
  ctx: MutationCtx,
  params: {
    existing: Doc<"jobFinancials"> | null;
    job: Doc<"jobs">;
    values: {
      revenueAmountSnapshot?: number;
      roomComboUnitsSnapshot?: number;
      perRoomComboRateSnapshot?: number;
      unitBonusSnapshot?: number;
      payrollAmountSnapshot?: number;
      billingModeOverride?: BillingMode;
      adminNotes?: string;
      status: Doc<"jobFinancials">["status"];
      approvedAt?: number;
      approvedById?: Id<"users">;
      unlockedAt?: number;
      unlockedById?: Id<"users">;
      unlockReason?: string;
    };
  }
) {
  const { existing, job, values } = params;
  const payload = {
    propertyId: job.propertyId,
    inspectionId: job.linkedInspectionId,
    assigneeId: job.assigneeId,
    jobType: job.jobType,
    financialScope: getPayrollScope(job) ?? "CLEANING",
    revenueAmountSnapshot: values.revenueAmountSnapshot,
    roomComboUnitsSnapshot: values.roomComboUnitsSnapshot,
    perRoomComboRateSnapshot: values.perRoomComboRateSnapshot,
    unitBonusSnapshot: values.unitBonusSnapshot,
    payrollAmountSnapshot: values.payrollAmountSnapshot,
    billingModeOverride: values.billingModeOverride,
    adminNotes: values.adminNotes,
    status: values.status,
    approvedAt: values.approvedAt,
    approvedById: values.approvedById,
    unlockedAt: values.unlockedAt,
    unlockedById: values.unlockedById,
    unlockReason: values.unlockReason,
    updatedAt: Date.now(),
  };

  return withFinanceWriteGuard(async () => {
    if (existing) {
      await ctx.db.patch(existing._id, payload);
      return existing._id;
    }

    return await ctx.db.insert("jobFinancials", {
      jobId: job._id,
      ...payload,
    });
  });
}

async function loadFinanceRows(
  ctx: QueryCtx,
  jobs: Array<Doc<"jobs">>
) {
  const relevantJobs = jobs.filter(isCleaningJob);
  const propertyIds = [...new Set(relevantJobs.map((job) => job.propertyId))];
  const assigneeIds = [...new Set(relevantJobs.flatMap(getAssignedWorkerIds))];
  const [properties, users, propertyConfigs, jobFinancials, invoiceLinksByJobId] = await Promise.all([
    Promise.all(propertyIds.map(async (id) => [id, await ctx.db.get(id)] as const)),
    Promise.all(assigneeIds.map(async (id) => [id, await ctx.db.get(id)] as const)),
    Promise.all(propertyIds.map(async (id) => [id, await getPropertyConfigByPropertyId(ctx, id)] as const)),
    Promise.all(relevantJobs.map(async (job) => [job._id, await getJobFinancialByJobId(ctx, job._id)] as const)),
    loadActiveInvoiceLinksByJobId(ctx, relevantJobs.map((job) => job._id)),
  ]);

  const workerProfiles = await Promise.all(
    assigneeIds.map(async (userId) => [
      userId,
      await getActiveWorkerPayProfile(ctx, userId, "CLEANER", Date.now()),
    ] as const)
  );

  const propertyById = new Map(properties);
  const userById = new Map(users);
  const propertyConfigById = new Map(propertyConfigs);
  const jobFinancialByJobId = new Map(jobFinancials);
  const workerPayProfileByUserId = new Map(workerProfiles);

  return relevantJobs.map((job) => {
    const property = propertyById.get(job.propertyId) ?? null;
    const user = job.assigneeId ? (userById.get(job.assigneeId) ?? null) : null;
    const assignedWorkers = getAssignedWorkerIds(job)
      .map((assigneeId) => userById.get(assigneeId))
      .filter(isDefined);
    const propertyConfig = propertyConfigById.get(job.propertyId) ?? null;
    const jobFinancial = jobFinancialByJobId.get(job._id) ?? null;
    const workerPayProfile = job.assigneeId
      ? (workerPayProfileByUserId.get(job.assigneeId) ?? null)
      : null;
    const snapshot = buildDerivedFinanceSnapshot({
      job,
      property,
      propertyConfig,
      workerPayProfile,
      jobFinancial,
    });
    const propertyBillingMode = property?.billingMode ?? DEFAULT_BILLING_MODE;
    const billingModeOverride = jobFinancial?.billingModeOverride;
    const billingMode = resolveEffectiveBillingMode(billingModeOverride, propertyBillingMode);
    const linkedInvoice = invoiceLinksByJobId.get(job._id);

    return {
      jobId: job._id,
      inspectionId: job.linkedInspectionId,
      propertyId: job.propertyId,
      propertyName: property?.name ?? "Unknown property",
      clientLabel: property?.clientLabel ?? undefined,
      assigneeId: job.assigneeId,
      assigneeName: user?.name ?? "Unassigned",
      assigneeIds: getAssignedWorkerIds(job),
      assigneeNames: assignedWorkers.map((worker) => worker.name),
      assignmentCount: getSplitCount(job),
      scheduledStart: job.scheduledStart,
      completedAt: job.completedAt,
      jobStatus: job.status,
      financeStatus: snapshot.financeStatus,
      billingMode,
      propertyBillingMode,
      billingModeOverride,
      linkedInvoiceId: linkedInvoice?.invoiceId,
      linkedInvoiceNumber: linkedInvoice?.invoiceNumber,
      linkedInvoiceStatus: linkedInvoice?.status,
      revenueAmount: snapshot.revenueAmount,
      roomComboUnits: snapshot.roomComboUnits,
      perRoomComboRate: snapshot.perRoomComboRate,
      unitBonus: snapshot.unitBonus,
      payrollAmount: snapshot.payrollAmount,
      grossMargin: snapshot.grossMargin,
      missingFields: snapshot.missingFields,
      warnings: snapshot.warnings,
      approvedAt: jobFinancial?.approvedAt,
      hasSavedDraft: jobFinancial !== null,
    };
  });
}

export const listPropertyConfigs = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);

    const configs = await withFinanceReadFallback(
      () => ctx.db.query("financePropertyConfigs").collect(),
      [] as Array<Doc<"financePropertyConfigs">>
    );
    return configs.sort((left, right) => left._creationTime - right._creationTime);
  },
});

export const upsertPropertyConfig = mutation({
  args: {
    propertyId: v.id("properties"),
    cleaningRevenuePerJob: v.number(),
    roomComboUnits: v.number(),
    notes: v.optional(v.string()),
    billingMode: v.optional(billingModeValidator),
  },
  handler: async (ctx, args) => {
    const actor = await requireAdmin(ctx);
    const property = await ctx.db.get(args.propertyId);

    if (!property) {
      throw new Error("Property not found");
    }

    if (args.cleaningRevenuePerJob <= 0) {
      throw new Error("Cleaning revenue per job must be greater than 0");
    }

    if (args.roomComboUnits <= 0) {
      throw new Error("Room combo units must be greater than 0");
    }

    if (args.billingMode !== undefined) {
      await ctx.db.patch(args.propertyId, {
        billingMode: args.billingMode,
      });
    }

    const existing = await getPropertyConfigByPropertyId(ctx, args.propertyId);
    const notes = args.notes?.trim() || undefined;
    const payload = {
      cleaningRevenuePerJob: roundCurrency(args.cleaningRevenuePerJob),
      roomComboUnits: roundCurrency(args.roomComboUnits),
      notes,
      updatedAt: Date.now(),
      updatedById: actor._id,
    };

    return await withFinanceWriteGuard(async () => {
      if (existing) {
        await ctx.db.patch(existing._id, payload);
        return existing._id;
      }

      return await ctx.db.insert("financePropertyConfigs", {
        propertyId: args.propertyId,
        ...payload,
      });
    });
  },
});

export const listWorkerPayProfiles = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);

    const profiles = await withFinanceReadFallback(
      () => ctx.db.query("workerPayProfiles").collect(),
      [] as Array<Doc<"workerPayProfiles">>
    );
    const activeProfiles = profiles.filter((profile) => profile.isActive);
    const latestByUserRole = new Map<string, (typeof activeProfiles)[number]>();

    for (const profile of activeProfiles) {
      const key = `${profile.userId}:${profile.role}`;
      const existing = latestByUserRole.get(key);
      if (!existing || existing.effectiveStart < profile.effectiveStart) {
        latestByUserRole.set(key, profile);
      }
    }

    return Array.from(latestByUserRole.values()).sort(
      (left, right) => left.effectiveStart - right.effectiveStart
    );
  },
});

export const upsertWorkerPayProfile = mutation({
  args: {
    userId: v.id("users"),
    role: workerRoleValidator,
    perRoomComboRate: v.number(),
    unitBonus: v.number(),
  },
  handler: async (ctx, args) => {
    const actor = await requireAdmin(ctx);
    const user = await ctx.db.get(args.userId);

    if (!user) {
      throw new Error("Worker not found");
    }

    if (args.perRoomComboRate <= 0) {
      throw new Error("Per-room combo rate must be greater than 0");
    }

    if (args.unitBonus < 0) {
      throw new Error("Unit bonus cannot be negative");
    }

    return await withFinanceWriteGuard(async () => {
      const profiles = await ctx.db
        .query("workerPayProfiles")
        .withIndex("by_user_role_active", (q) =>
          q.eq("userId", args.userId).eq("role", args.role).eq("isActive", true)
        )
        .collect();

      const latest = profiles.sort((left, right) => right.effectiveStart - left.effectiveStart)[0];
      const effectiveStart = latest?.effectiveStart ?? Date.now();
      const payload = {
        perRoomComboRate: roundCurrency(args.perRoomComboRate),
        unitBonus: roundCurrency(args.unitBonus),
        updatedAt: Date.now(),
        updatedById: actor._id,
        isActive: true,
      };

      for (const profile of profiles.slice(1)) {
        await ctx.db.patch(profile._id, {
          isActive: false,
          effectiveEnd: Date.now(),
          updatedAt: Date.now(),
          updatedById: actor._id,
        });
      }

      if (latest) {
        await ctx.db.patch(latest._id, payload);
        return latest._id;
      }

      return await ctx.db.insert("workerPayProfiles", {
        userId: args.userId,
        role: args.role,
        perRoomComboRate: payload.perRoomComboRate,
        unitBonus: payload.unitBonus,
        effectiveStart,
        isActive: true,
        updatedAt: payload.updatedAt,
        updatedById: actor._id,
      });
    });
  },
});

export const getInspectionReview = query({
  args: {
    inspectionId: v.id("inspections"),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const inspection = await ctx.db.get(args.inspectionId);
    if (!inspection) {
      return null;
    }

    const job = await getLinkedJobForInspection(ctx, args.inspectionId);
    if (!job || !isPayrollJob(job)) {
      return null;
    }

    const payrollRole = getPayrollRole(job);
    if (!payrollRole) {
      return null;
    }

    const [property, jobFinancial, propertyConfig, workerPayProfile, invoiceLinksByJobId] = await Promise.all([
      ctx.db.get(job.propertyId),
      getJobFinancialByJobId(ctx, job._id),
      getPropertyConfigByPropertyId(ctx, job.propertyId),
      getActiveWorkerPayProfile(ctx, job.assigneeId, payrollRole, Date.now()),
      loadActiveInvoiceLinksByJobId(ctx, [job._id]),
    ]);
    const assignedWorkers = await Promise.all(
      getAssignedWorkerIds(job).map(async (assigneeId) => ctx.db.get(assigneeId))
    );
    const snapshot = buildDerivedFinanceSnapshot({
      job,
      property,
      propertyConfig,
      workerPayProfile,
      jobFinancial,
    });
    const propertyBillingMode = property?.billingMode ?? DEFAULT_BILLING_MODE;
    const billingModeOverride = jobFinancial?.billingModeOverride;
    const billingMode = resolveEffectiveBillingMode(billingModeOverride, propertyBillingMode);
    const linkedInvoice = invoiceLinksByJobId.get(job._id);

    return {
      jobId: job._id,
      propertyId: job.propertyId,
      jobType: job.jobType,
      financialScope: getPayrollScope(job),
      inspectionId: inspection._id,
      propertyName: inspection.propertyName,
      assigneeName: inspection.assigneeName,
      assigneeNames: assignedWorkers.filter(isDefined).map((worker) => worker.name),
      assignmentCount: getSplitCount(job),
      scheduledStart: job.scheduledStart,
      completedAt: job.completedAt ?? inspection.completedAt,
      jobStatus: job.status,
      financeStatus: snapshot.financeStatus,
      billingMode,
      propertyBillingMode,
      billingModeOverride,
      linkedInvoiceId: linkedInvoice?.invoiceId,
      linkedInvoiceNumber: linkedInvoice?.invoiceNumber,
      linkedInvoiceStatus: linkedInvoice?.status,
      revenueAmount: snapshot.revenueAmount,
      roomComboUnits: snapshot.roomComboUnits,
      perRoomComboRate: snapshot.perRoomComboRate,
      unitBonus: snapshot.unitBonus,
      payrollAmount: snapshot.payrollAmount,
      grossMargin: snapshot.grossMargin,
      missingFields: snapshot.missingFields,
      warnings: snapshot.warnings,
      adminNotes: jobFinancial?.adminNotes ?? "",
      approvedAt: jobFinancial?.approvedAt,
      approvedById: jobFinancial?.approvedById,
      unlockReason: jobFinancial?.unlockReason,
      canApprove:
        inspection.status === "COMPLETED" &&
        job.status === "COMPLETED" &&
        snapshot.missingFields.length === 0,
    };
  },
});

export const saveJobFinancialDraft = mutation({
  args: {
    jobId: v.id("jobs"),
    revenueAmount: optionalCurrencyValidator,
    roomComboUnits: optionalCurrencyValidator,
    perRoomComboRate: optionalCurrencyValidator,
    unitBonus: optionalCurrencyValidator,
    billingModeOverride: v.optional(v.union(billingModeValidator, v.null())),
    adminNotes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireAdmin(ctx);
    const job = await ctx.db.get(args.jobId);

    if (!job || !isPayrollJob(job)) {
      throw new Error("Payroll-eligible job not found");
    }

    const payrollRole = getPayrollRole(job);
    if (!payrollRole) {
      throw new Error("Payroll role not found");
    }

    const existing = await getJobFinancialByJobId(ctx, job._id);
    if (existing?.status === "APPROVED") {
      throw new Error("Unlock this finance record before editing it");
    }

    const [property, propertyConfig, workerPayProfile] = await Promise.all([
      ctx.db.get(job.propertyId),
      getPropertyConfigByPropertyId(ctx, job.propertyId),
      getActiveWorkerPayProfile(ctx, job.assigneeId, payrollRole, Date.now()),
    ]);
    const snapshot = buildDerivedFinanceSnapshot({
      job,
      property,
      propertyConfig,
      workerPayProfile,
      jobFinancial: existing,
    });

    const roomComboUnits = normalizeOptionalNumber(args.roomComboUnits) ?? snapshot.roomComboUnits;
    const perRoomComboRate =
      normalizeOptionalNumber(args.perRoomComboRate) ?? snapshot.perRoomComboRate;
    const unitBonus = normalizeOptionalNumber(args.unitBonus) ?? snapshot.unitBonus;
    const revenueAmount = normalizeOptionalNumber(args.revenueAmount) ?? snapshot.revenueAmount;
    const payrollAmount = calculateCleanerPayroll({
      roomComboUnits,
      perRoomComboRate,
      unitBonus,
    });
    const billingModeOverride =
      args.billingModeOverride === undefined
        ? existing?.billingModeOverride
        : args.billingModeOverride ?? undefined;

    const jobFinancialId = await upsertJobFinancialRecord(ctx, {
      existing,
      job,
      values: {
        revenueAmountSnapshot: revenueAmount,
        roomComboUnitsSnapshot: roomComboUnits,
        perRoomComboRateSnapshot: perRoomComboRate,
        unitBonusSnapshot: unitBonus,
        payrollAmountSnapshot: payrollAmount,
        billingModeOverride,
        adminNotes: args.adminNotes?.trim() || undefined,
        status: job.status === "COMPLETED" ? "PENDING_REVIEW" : "DRAFT",
      },
    });

    await recordFinanceEvent(ctx, {
      jobFinancialId,
      jobId: job._id,
      actorId: actor._id,
      eventType: "JOB_FINANCE_DRAFT_SAVED",
      metadata: {
        jobStatus: job.status,
      },
    });

    return jobFinancialId;
  },
});

export const approveJobFinancial = mutation({
  args: {
    jobId: v.id("jobs"),
    revenueAmount: optionalCurrencyValidator,
    roomComboUnits: optionalCurrencyValidator,
    perRoomComboRate: optionalCurrencyValidator,
    unitBonus: optionalCurrencyValidator,
    billingModeOverride: v.optional(v.union(billingModeValidator, v.null())),
    adminNotes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireAdmin(ctx);
    const job = await ctx.db.get(args.jobId);

    if (!job || !isPayrollJob(job)) {
      throw new Error("Payroll-eligible job not found");
    }

    const payrollRole = getPayrollRole(job);
    if (!payrollRole) {
      throw new Error("Payroll role not found");
    }

    if (job.status !== "COMPLETED") {
      throw new Error("Only completed jobs can be approved for finance");
    }

    const existing = await getJobFinancialByJobId(ctx, job._id);
    const [property, propertyConfig, workerPayProfile] = await Promise.all([
      ctx.db.get(job.propertyId),
      getPropertyConfigByPropertyId(ctx, job.propertyId),
      getActiveWorkerPayProfile(ctx, job.assigneeId, payrollRole, Date.now()),
    ]);
    const snapshot = buildDerivedFinanceSnapshot({
      job,
      property,
      propertyConfig,
      workerPayProfile,
      jobFinancial: existing,
    });

    const roomComboUnits = normalizeOptionalNumber(args.roomComboUnits) ?? snapshot.roomComboUnits;
    const perRoomComboRate =
      normalizeOptionalNumber(args.perRoomComboRate) ?? snapshot.perRoomComboRate;
    const unitBonus = normalizeOptionalNumber(args.unitBonus) ?? snapshot.unitBonus;
    const revenueAmount = normalizeOptionalNumber(args.revenueAmount) ?? snapshot.revenueAmount;
    const payrollAmount = calculateCleanerPayroll({
      roomComboUnits,
      perRoomComboRate,
      unitBonus,
    });

    if (
      (isCleaningJob(job) && revenueAmount === undefined) ||
      roomComboUnits === undefined ||
      perRoomComboRate === undefined ||
      unitBonus === undefined ||
      payrollAmount === undefined
    ) {
      throw new Error(
        isCleaningJob(job)
          ? "Revenue, units, rate, bonus, and payroll must all be set before approval"
          : "Units, rate, bonus, and payroll must all be set before approval"
      );
    }

    const billingModeOverride =
      args.billingModeOverride === undefined
        ? existing?.billingModeOverride
        : args.billingModeOverride ?? undefined;

    const approvedAt = Date.now();
    const jobFinancialId = await upsertJobFinancialRecord(ctx, {
      existing,
      job,
      values: {
        revenueAmountSnapshot: revenueAmount,
        roomComboUnitsSnapshot: roomComboUnits,
        perRoomComboRateSnapshot: perRoomComboRate,
        unitBonusSnapshot: unitBonus,
        payrollAmountSnapshot: payrollAmount,
        billingModeOverride,
        adminNotes: args.adminNotes?.trim() || existing?.adminNotes,
        status: "APPROVED",
        approvedAt,
        approvedById: actor._id,
        unlockedAt: undefined,
        unlockedById: undefined,
        unlockReason: undefined,
      },
    });

    await recordFinanceEvent(ctx, {
      jobFinancialId,
      jobId: job._id,
      actorId: actor._id,
      eventType: "JOB_FINANCE_APPROVED",
      metadata: {
        approvedAt,
      },
    });

    return jobFinancialId;
  },
});

export const setJobBillingModeOverride = mutation({
  args: {
    jobId: v.id("jobs"),
    billingModeOverride: v.union(billingModeValidator, v.null()),
  },
  handler: async (ctx, args) => {
    const actor = await requireAdmin(ctx);
    const job = await ctx.db.get(args.jobId);

    if (!job || !isCleaningJob(job)) {
      throw new Error("Cleaning job not found");
    }

    const existing = await getJobFinancialByJobId(ctx, job._id);
    const nextOverride = args.billingModeOverride ?? undefined;
    const now = Date.now();

    const jobFinancialId = await withFinanceWriteGuard(async () => {
      if (existing) {
        await ctx.db.patch(existing._id, {
          billingModeOverride: nextOverride,
          updatedAt: now,
        });
        return existing._id;
      }

      return await ctx.db.insert("jobFinancials", {
        jobId: job._id,
        propertyId: job.propertyId,
        inspectionId: job.linkedInspectionId,
        assigneeId: job.assigneeId,
        jobType: job.jobType,
        financialScope: "CLEANING",
        billingModeOverride: nextOverride,
        status: job.status === "COMPLETED" ? "PENDING_REVIEW" : "DRAFT",
        updatedAt: now,
      });
    });

    await recordFinanceEvent(ctx, {
      jobFinancialId,
      jobId: job._id,
      actorId: actor._id,
      eventType: "JOB_BILLING_MODE_UPDATED",
      metadata: {
        billingModeOverride: args.billingModeOverride,
      },
    });

    return jobFinancialId;
  },
});

export const unlockJobFinancial = mutation({
  args: {
    jobId: v.id("jobs"),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireAdmin(ctx);
    const existing = await getJobFinancialByJobId(ctx, args.jobId);

    if (!existing || existing.status !== "APPROVED") {
      throw new Error("Finance approval not found for this job");
    }

    const reason = args.reason.trim();
    if (reason.length === 0) {
      throw new Error("Unlock reason is required");
    }

    await ctx.db.patch(existing._id, {
      status: "PENDING_REVIEW",
      unlockedAt: Date.now(),
      unlockedById: actor._id,
      unlockReason: reason,
      updatedAt: Date.now(),
    });

    await recordFinanceEvent(ctx, {
      jobFinancialId: existing._id,
      jobId: existing.jobId,
      actorId: actor._id,
      eventType: "JOB_FINANCE_UNLOCKED",
      metadata: {
        reason,
      },
    });

    return existing._id;
  },
});

export const getOverview = query({
  args: {
    from: v.number(),
    to: v.number(),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    return readFinanceOverview(ctx, args);
  },
});

export async function readFinanceOverview(ctx: QueryCtx, args: { from: number; to: number }) {
    const jobs = (await ctx.db
      .query("jobs")
      .withIndex("by_scheduled_start", (q) => q.gte("scheduledStart", args.from).lte("scheduledStart", args.to))
      .collect()).filter((job) => isCleaningJob(job) && job.status !== "CANCELLED");

    const rows = await loadFinanceRows(ctx, jobs);
    let forecastRevenue = 0;
    let upcomingForecastRevenue = 0;
    let pendingReviewRevenue = 0;
    let realizedRevenue = 0;
    let approvedPayroll = 0;
    let grossMargin = 0;
    let pendingReviewCount = 0;

    for (const row of rows) {
      if (row.financeStatus === "APPROVED") {
        realizedRevenue += row.revenueAmount ?? 0;
        approvedPayroll += row.payrollAmount ?? 0;
        grossMargin += row.grossMargin ?? 0;
        continue;
      }

      forecastRevenue += row.revenueAmount ?? 0;

      if (row.jobStatus === "COMPLETED") {
        pendingReviewRevenue += row.revenueAmount ?? 0;
        pendingReviewCount += 1;
      } else {
        upcomingForecastRevenue += row.revenueAmount ?? 0;
      }
    }

    return {
      forecastRevenue: roundCurrency(forecastRevenue),
      upcomingForecastRevenue: roundCurrency(upcomingForecastRevenue),
      pendingReviewRevenue: roundCurrency(pendingReviewRevenue),
      realizedRevenue: roundCurrency(realizedRevenue),
      approvedPayroll: roundCurrency(approvedPayroll),
      grossMargin: roundCurrency(grossMargin),
      pendingReviewCount,
      totalCleaningJobs: rows.length,
    };
}

export const listJobs = query({
  args: {
    from: v.number(),
    to: v.number(),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const jobs = await ctx.db
      .query("jobs")
      .withIndex("by_scheduled_start", (q) => q.gte("scheduledStart", args.from).lte("scheduledStart", args.to))
      .collect();

    const rows = await loadFinanceRows(ctx, jobs);
    return rows.sort((left, right) => right.scheduledStart - left.scheduledStart);
  },
});

export const listRevenue = query({
  args: {
    from: v.number(),
    to: v.number(),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const jobs = await ctx.db
      .query("jobs")
      .withIndex("by_scheduled_start", (q) => q.gte("scheduledStart", args.from).lte("scheduledStart", args.to))
      .collect();

    const rows = await loadFinanceRows(ctx, jobs);
    const propertySummaries = new Map<string, {
      propertyId: Id<"properties">;
      propertyName: string;
      forecastRevenue: number;
      pendingReviewRevenue: number;
      realizedRevenue: number;
      approvedPayroll: number;
      grossMargin: number;
      jobCount: number;
    }>();

    for (const row of rows) {
      const existing = propertySummaries.get(String(row.propertyId)) ?? {
        propertyId: row.propertyId,
        propertyName: row.propertyName,
        forecastRevenue: 0,
        pendingReviewRevenue: 0,
        realizedRevenue: 0,
        approvedPayroll: 0,
        grossMargin: 0,
        jobCount: 0,
      };

      existing.jobCount += 1;
      if (row.financeStatus === "APPROVED") {
        existing.realizedRevenue += row.revenueAmount ?? 0;
        existing.approvedPayroll += row.payrollAmount ?? 0;
        existing.grossMargin += row.grossMargin ?? 0;
      } else if (row.jobStatus === "COMPLETED") {
        existing.pendingReviewRevenue += row.revenueAmount ?? 0;
      } else {
        existing.forecastRevenue += row.revenueAmount ?? 0;
      }

      propertySummaries.set(String(row.propertyId), existing);
    }

    return Array.from(propertySummaries.values())
      .map((summary) => ({
        ...summary,
        forecastRevenue: roundCurrency(summary.forecastRevenue),
        pendingReviewRevenue: roundCurrency(summary.pendingReviewRevenue),
        realizedRevenue: roundCurrency(summary.realizedRevenue),
        approvedPayroll: roundCurrency(summary.approvedPayroll),
        grossMargin: roundCurrency(summary.grossMargin),
      }))
      .sort((left, right) => right.realizedRevenue - left.realizedRevenue);
  },
});

export const listPayroll = query({
  args: {
    weekStart: v.number(),
    periodEnd: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const periodEnd = args.periodEnd ?? args.weekStart + 7 * DAY_MS;
    if (periodEnd <= args.weekStart || periodEnd - args.weekStart > 370 * DAY_MS) {
      throw new Error("Payroll period must be between 1 and 370 days");
    }
    const completedJobs = await ctx.db
      .query("jobs")
      .withIndex("by_status_completed_at", (q) =>
        q
          .eq("status", "COMPLETED")
          .gte("completedAt", args.weekStart)
          .lt("completedAt", periodEnd)
      )
      .collect();
    const payrollJobs = completedJobs.filter((job) => isPayrollJob(job));
    const financials = await Promise.all(
      payrollJobs.map((job) => getJobFinancialByJobId(ctx, job._id))
    );
    const relevantPairs = payrollJobs
      .map((job, index) => ({ financial: financials[index], job }))
      .filter(
        (pair): pair is { financial: Doc<"jobFinancials">; job: Doc<"jobs"> } =>
          pair.financial?.status === "APPROVED" &&
          (pair.financial.financialScope === "CLEANING" ||
            pair.financial.financialScope === "INSPECTION")
      );

    const assigneeIds = [...new Set(relevantPairs.flatMap((pair) => getAssignedWorkerIds(pair.job)))];
    const propertyIds = [...new Set(relevantPairs.map((pair) => pair.job.propertyId))];
    const inspectionIds = [
      ...new Set(
        relevantPairs
          .map(({ financial, job }) => job.linkedInspectionId ?? financial.inspectionId)
          .filter(isDefined)
      ),
    ];
    const [users, properties, inspections] = await Promise.all([
      Promise.all(assigneeIds.map(async (id) => [id, await ctx.db.get(id)] as const)),
      Promise.all(propertyIds.map(async (id) => [id, await ctx.db.get(id)] as const)),
      Promise.all(
        inspectionIds.map(async (id) => [id, await ctx.db.get(id)] as const)
      ),
    ]);
    const userById = new Map(users);
    const propertyById = new Map(properties);
    const inspectionById = new Map(inspections);

    const payrollByAssignee = new Map<string, {
      assigneeId: Id<"users">;
      assigneeName: string;
      totalPayroll: number;
      totalRevenue: number;
      grossMargin: number;
      jobs: Array<{
        jobId: Id<"jobs">;
        inspectionId?: Id<"inspections">;
        jobType: "CLEANING" | "INSPECTION";
        propertyName: string;
        completedAt?: number;
        roomComboUnits?: number;
        unitCount: number;
        perRoomComboRate?: number;
        unitBonus?: number;
        payrollAmount?: number;
        revenueAmount?: number;
        assignmentCount: number;
        actualHoursWorked?: number;
      }>;
    }>();

    for (const pair of relevantPairs) {
      const assignedWorkerIds = getAssignedWorkerIds(pair.job);
      if (assignedWorkerIds.length === 0) {
        continue;
      }

      const splitCount = getSplitCount(pair.job);
      const splitRoomComboUnits =
        pair.financial.roomComboUnitsSnapshot === undefined
          ? undefined
          : roundCurrency(pair.financial.roomComboUnitsSnapshot / splitCount);
      const splitUnitBonus =
        pair.financial.unitBonusSnapshot === undefined
          ? undefined
          : roundCurrency(pair.financial.unitBonusSnapshot / splitCount);
      const splitPayrollAmount = calculateApprovedPayrollShare({
        payrollAmount: pair.financial.payrollAmountSnapshot,
        splitCount,
      });
      const splitRevenueAmount =
        pair.financial.revenueAmountSnapshot === undefined
          ? undefined
          : roundCurrency(pair.financial.revenueAmountSnapshot / splitCount);
      const inspectionId = pair.job.linkedInspectionId ?? pair.financial.inspectionId;
      const inspection = inspectionId ? inspectionById.get(inspectionId) : undefined;
      const actualHoursWorked = calculateChecklistHours(
        inspection?.startedAt ?? inspection?._creationTime,
        inspection?.completedAt
      );

      for (const assignedWorkerId of assignedWorkerIds) {
        const key = String(assignedWorkerId);
        const entry = payrollByAssignee.get(key) ?? {
          assigneeId: assignedWorkerId,
          assigneeName: userById.get(assignedWorkerId)?.name ?? "Unknown worker",
          totalPayroll: 0,
          totalRevenue: 0,
          grossMargin: 0,
          jobs: [],
        };

        entry.totalPayroll += splitPayrollAmount ?? 0;
        entry.totalRevenue += splitRevenueAmount ?? 0;
        entry.grossMargin += calculateGrossMargin(splitRevenueAmount, splitPayrollAmount) ?? 0;
        entry.jobs.push({
          jobId: pair.job._id,
          inspectionId: pair.job.linkedInspectionId,
          jobType: pair.job.jobType === "INSPECTION" ? "INSPECTION" : "CLEANING",
          propertyName: propertyById.get(pair.job.propertyId)?.name ?? "Unknown property",
          completedAt: pair.job.completedAt,
          roomComboUnits: splitRoomComboUnits,
          unitCount: roundCurrency(1 / splitCount),
          perRoomComboRate: pair.financial.perRoomComboRateSnapshot,
          unitBonus: splitUnitBonus,
          payrollAmount: splitPayrollAmount,
          revenueAmount: splitRevenueAmount,
          assignmentCount: splitCount,
          actualHoursWorked,
        });

        payrollByAssignee.set(key, entry);
      }
    }

    return Array.from(payrollByAssignee.values())
      .map((entry) => {
        const paySummary = summarizeApprovedWorkerPay(
          entry.jobs.map((job) => ({
            payrollAmount: job.payrollAmount,
            comboRooms: job.roomComboUnits,
            unitCount: job.unitCount,
            actualHoursWorked: job.actualHoursWorked,
          }))
        );

        return {
          ...entry,
          totalPayroll: paySummary.totalPay,
          totalRevenue: roundCurrency(entry.totalRevenue),
          grossMargin: roundCurrency(entry.grossMargin),
          totalComboRooms: paySummary.totalComboRooms,
          totalUnits: paySummary.totalUnits,
          totalPaidHours: paySummary.totalPaidHours,
          paidHourlyRate: paySummary.paidHourlyRate,
          totalActualHoursWorked: paySummary.totalActualHoursWorked,
          actualHourlyWage: paySummary.actualHourlyWage,
          actualHoursJobCount: paySummary.actualHoursJobCount,
          missingActualHoursJobCount: paySummary.missingActualHoursJobCount,
          jobs: entry.jobs.sort(
            (left, right) => (right.completedAt ?? 0) - (left.completedAt ?? 0)
          ),
        };
      })
      .sort((left, right) => right.totalPayroll - left.totalPayroll);
  },
});

export const getMyPayHistory = query({
  args: {
    from: v.number(),
    to: v.number(),
  },
  handler: async (ctx, args) => {
    const worker = await requireAuth(ctx);
    if (worker.role !== "CLEANER" && worker.role !== "INSPECTOR") {
      throw new Error("Worker access required");
    }

    if (args.to <= args.from || args.to - args.from > 380 * DAY_MS) {
      throw new Error("Pay history period must be between 1 and 380 days");
    }

    const completedJobs = await ctx.db
      .query("jobs")
      .withIndex("by_status_completed_at", (q) =>
        q
          .eq("status", "COMPLETED")
          .gte("completedAt", args.from)
          .lt("completedAt", args.to)
      )
      .collect();
    const workerJobs = completedJobs.filter(
      (job) =>
        isPayrollJob(job) &&
        getPayrollRole(job) === worker.role &&
        getAssignedWorkerIds(job).some((workerId) => workerId === worker._id)
    );
    const financials = await Promise.all(
      workerJobs.map((job) => getJobFinancialByJobId(ctx, job._id))
    );
    const relevantPairs = workerJobs
      .map((job, index) => ({ job, financial: financials[index] }))
      .filter(
        (pair): pair is { financial: Doc<"jobFinancials">; job: Doc<"jobs"> } =>
          pair.financial?.status === "APPROVED" &&
          pair.financial.financialScope === getPayrollScope(pair.job)
      );

    const inspectionIds = [
      ...new Set(
        relevantPairs
          .map(({ financial, job }) => job.linkedInspectionId ?? financial.inspectionId)
          .filter(isDefined)
      ),
    ];
    const inspections = await Promise.all(
      inspectionIds.map(async (inspectionId) => [inspectionId, await ctx.db.get(inspectionId)] as const)
    );
    const inspectionById = new Map(inspections);

    const entries = relevantPairs.map(({ financial, job }) => {
      const assignmentCount = getSplitCount(job);
      const propertyComboRooms = financial.roomComboUnitsSnapshot ?? 0;
      const comboRooms = roundCurrency(propertyComboRooms / assignmentCount);
      const unitCount = roundCurrency(1 / assignmentCount);
      const payrollAmount =
        calculateApprovedPayrollShare({
          payrollAmount: financial.payrollAmountSnapshot,
          splitCount: assignmentCount,
        }) ?? 0;
      const paidHours = roundCurrency(comboRooms + unitCount);
      const inspectionId = job.linkedInspectionId ?? financial.inspectionId;
      const inspection = inspectionId ? inspectionById.get(inspectionId) : undefined;
      const actualHoursWorked = calculateChecklistHours(
        inspection?.startedAt ?? inspection?._creationTime,
        inspection?.completedAt
      );

      return {
        jobId: job._id,
        completedAt: job.completedAt ?? 0,
        comboRooms,
        unitCount,
        payrollAmount: roundCurrency(payrollAmount),
        paidHours,
        actualHoursWorked,
      };
    });

    return {
      workerId: worker._id,
      workerName: worker.name,
      workerRole: worker.role,
      from: args.from,
      to: args.to,
      entries: entries.sort((left, right) => right.completedAt - left.completedAt),
    };
  },
});
