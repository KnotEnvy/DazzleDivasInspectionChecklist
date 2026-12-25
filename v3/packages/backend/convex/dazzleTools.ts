import { getDazzleTool, parseDazzleCall, type DazzleCall } from "@dazzle/shared";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id, TableNames } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { assertActiveAdmin } from "./lib/dazzleAccess";
import { getMaxActiveChecklistsForRole } from "./lib/jobLifecycle";
import { getResendConfiguration } from "./lib/resendService";
import { checklistTypeForJobType } from "./lib/validators";
import { readFinanceOverview } from "./finance";
import { resolveEffectiveBillingMode } from "./lib/billing";
import { approveWorkOrderUpdate, buildPropertyLocalWindow, findVictoriaCleaner, formatWorkDate, listWorkOrderUpdates } from "./workOrderUpdates";

const DAY_MS = 86_400_000;
const DEFAULT_TIMEZONE = "America/New_York";
export const toolSource = v.union(v.literal("mcp"), v.literal("ops_copilot"));
type Source = "mcp" | "ops_copilot";
type ToolResult = { ok: true; result: unknown } | { ok: false; error: string };

function fail(message: string): never {
  throw new ConvexError(message);
}

function normalizeId<Table extends TableNames>(ctx: QueryCtx, table: Table, input: string): Id<Table> {
  return ctx.db.normalizeId(table, input) ?? fail(`Invalid ${table} ID.`);
}

function parseCall(tool: string, args: unknown): DazzleCall {
  if (!getDazzleTool(tool)) fail("Unknown Dazzle tool.");
  return parseDazzleCall(tool, args) ?? fail("Invalid arguments for this tool.");
}

function canonicalArgs(call: DazzleCall) {
  const args = call.args as Record<string, unknown>;
  return JSON.stringify(Object.fromEntries(Object.keys(args).sort().map((key) => [key, args[key]])));
}

function checkWindow(from: number, to: number, strict = false) {
  if (strict ? from >= to : from > to) fail("End must be after the start.");
}

function assignees(job: Doc<"jobs">) {
  return [...new Set([...(job.assigneeId ? [job.assigneeId] : []), ...(job.additionalAssigneeIds ?? [])])];
}

function activeProperty(property: Doc<"properties"> | null): property is Doc<"properties"> {
  return Boolean(property?.isActive && !property.isArchived);
}

function openJob(job: Doc<"jobs">) {
  return job.status !== "COMPLETED" && job.status !== "CANCELLED";
}

async function jobsInWindow(ctx: QueryCtx, fromMs: number, toMs: number, propertyId?: Id<"properties">) {
  checkWindow(fromMs, toMs);
  return propertyId
    ? ctx.db.query("jobs").withIndex("by_property_start", (index) => index.eq("propertyId", propertyId).gte("scheduledStart", fromMs).lte("scheduledStart", toMs)).collect()
    : ctx.db.query("jobs").withIndex("by_scheduled_start", (index) => index.gte("scheduledStart", fromMs).lte("scheduledStart", toMs)).collect();
}

async function victoriaHeldJobs(ctx: QueryCtx) {
  const [victoria, pending] = await Promise.all([
    findVictoriaCleaner(ctx),
    ctx.db.query("workOrderUpdates").withIndex("by_state", (index) => index.eq("state", "pending")).collect(),
  ]);
  const ids = [...new Set(pending.flatMap((row) => row.action === "schedule" && row.jobId ? [row.jobId] : []))];
  const jobs = await Promise.all(ids.map((jobId) => ctx.db.get(jobId)));
  return new Set(jobs.flatMap((job) => job?.status === "SCHEDULED" && !job.linkedInspectionId
    && (!job.assigneeId || job.assigneeId === victoria?._id) ? [job._id] : []));
}

async function jobSummaries(ctx: QueryCtx, jobs: Doc<"jobs">[]) {
  const workerNames = new Map(await Promise.all([...new Set(jobs.flatMap(assignees))].map(async (id) => [id, (await ctx.db.get(id))?.name ?? null] as const)));
  const properties = new Map(await Promise.all([...new Set(jobs.map((job) => job.propertyId))].map(async (id) => [id, await ctx.db.get(id)] as const)));
  return jobs.map(({ notes: _notes, ...job }) => ({
    ...job, propertyName: properties.get(job.propertyId)?.name ?? null,
    timezone: properties.get(job.propertyId)?.timezone ?? DEFAULT_TIMEZONE,
    assigneeIds: assignees(job), assigneeNames: assignees(job).map((id) => workerNames.get(id) ?? null),
  }));
}

async function readPropertyCrew(ctx: QueryCtx, propertyId: Id<"properties">) {
  const assignments = await ctx.db.query("propertyAssignments").withIndex("by_property", (index) => index.eq("propertyId", propertyId)).collect();
  return (await Promise.all(assignments.filter((row) => row.isActive).map(async (row) => {
    const person = await ctx.db.get(row.userId);
    return person?.isActive ? { ...row, name: person.name } : null;
  }))).filter((row) => row !== null);
}

function propertyMatch(property: Doc<"properties">, search: string) {
  return [property.name, property.address, property.clientLabel].some((value) => value?.toLowerCase().includes(search));
}

function propertySummary(property: Doc<"properties">, assignedCrewCount: number, includeAccessDetails?: boolean) {
  const { _id, name, address, bedrooms, bathrooms, clientLabel, propertyType, isActive, isArchived } = property;
  return { _id, name, address, bedrooms, bathrooms, clientLabel, propertyType, isActive, isArchived,
    timezone: property.timezone ?? DEFAULT_TIMEZONE, assignedCrewCount,
    ...(includeAccessDetails ? { accessInstructions: property.accessInstructions, entryMethod: property.entryMethod } : {}),
  };
}

async function checklistRooms(ctx: QueryCtx, inspectionId: Id<"inspections">) {
  const rooms = await ctx.db.query("roomInspections").withIndex("by_inspection", (index) => index.eq("inspectionId", inspectionId)).collect();
  return Promise.all(rooms.map(async (room) => {
    const tasks = await ctx.db.query("taskResults").withIndex("by_room_inspection", (index) => index.eq("roomInspectionId", room._id)).collect();
    return { room, tasks };
  }));
}

async function readTool(ctx: QueryCtx, call: DazzleCall, source: Source) {
  const now = Date.now();
  switch (call.name) {
    case "dazzle_ops_overview": {
      const date = formatWorkDate(now, DEFAULT_TIMEZONE);
      const nextDate = new Date(Date.parse(`${date}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
      const from = buildPropertyLocalWindow(date, DEFAULT_TIMEZONE, 0).scheduledStart;
      const to = buildPropertyLocalWindow(nextDate, DEFAULT_TIMEZONE, 0).scheduledStart;
      const [properties, cleaners, inspectors, jobs, held, pending, review, active] = await Promise.all([
        ctx.db.query("properties").withIndex("by_active", (index) => index.eq("isActive", true)).collect(),
        ctx.db.query("users").withIndex("by_role", (index) => index.eq("role", "CLEANER")).collect(),
        ctx.db.query("users").withIndex("by_role", (index) => index.eq("role", "INSPECTOR")).collect(),
        jobsInWindow(ctx, from, to - 1), victoriaHeldJobs(ctx),
        ctx.db.query("workOrderUpdates").withIndex("by_state", (index) => index.eq("state", "pending")).collect(),
        ctx.db.query("workOrderUpdates").withIndex("by_state", (index) => index.eq("state", "review")).collect(),
        ctx.db.query("inspections").withIndex("by_status", (index) => index.eq("status", "IN_PROGRESS")).collect(),
      ]);
      const todaysJobs = jobs.filter((job) => job.status !== "CANCELLED");
      return { date, timezone: DEFAULT_TIMEZONE, activeProperties: properties.filter(activeProperty).length,
        activeStaff: [...cleaners, ...inspectors].filter((user) => user.isActive).length, todaysJobs: todaysJobs.length,
        backToBackTurnovers: todaysJobs.filter((job) => job.jobType === "CLEANING" && job.isBackToBack).length,
        victoriaHoldingQueue: held.size, pendingInboxDecisions: pending.length + review.length, activeChecklists: active.length,
        configured: {
          gmail: Boolean(process.env.GMAIL_CLIENT_ID?.trim() && process.env.GMAIL_CLIENT_SECRET?.trim() && process.env.GMAIL_REFRESH_TOKEN?.trim()),
          privateEmail: Boolean(process.env.PRIVATE_EMAIL_USER?.trim() && process.env.PRIVATE_EMAIL_PASSWORD),
          resend: getResendConfiguration().configured, resendWebhook: Boolean(process.env.RESEND_WEBHOOK_SECRET?.trim()),
          anthropic: Boolean(process.env.ANTHROPIC_API_KEY?.trim()), openai: Boolean(process.env.OPENAI_API_KEY?.trim()),
        },
      };
    }
    case "dazzle_list_schedule": {
      const { args } = call;
      const propertyId = args.propertyId ? normalizeId(ctx, "properties", args.propertyId) : undefined;
      const jobs = await jobsInWindow(ctx, args.fromMs ?? now - DAY_MS, args.toMs ?? now + 7 * DAY_MS, propertyId);
      const held = args.onlyVictoriaHeld ? await victoriaHeldJobs(ctx) : undefined;
      return jobSummaries(ctx, jobs.filter((job) =>
        (args.includeCancelled || job.status !== "CANCELLED") && (!args.status || args.status === job.status)
        && (!args.onlyUnassigned || assignees(job).length === 0) && (!args.onlyBackToBack || job.isBackToBack)
        && (!held || held.has(job._id))));
    }
    case "dazzle_find_available_staff": {
      const { startMs, endMs, role = "CLEANER" } = call.args;
      checkWindow(startMs, endMs, true);
      const [staff, scheduled, inProgress, checklists] = await Promise.all([
        ctx.db.query("users").withIndex("by_role", (index) => index.eq("role", role)).collect(),
        ctx.db.query("jobs").withIndex("by_status_start", (index) => index.eq("status", "SCHEDULED").lt("scheduledStart", endMs)).filter((row) => row.gt(row.field("scheduledEnd"), startMs)).collect(),
        ctx.db.query("jobs").withIndex("by_status_start", (index) => index.eq("status", "IN_PROGRESS").lt("scheduledStart", endMs)).filter((row) => row.gt(row.field("scheduledEnd"), startMs)).collect(),
        ctx.db.query("inspections").withIndex("by_status", (index) => index.eq("status", "IN_PROGRESS")).collect(),
      ]);
      const maxActiveChecklists = getMaxActiveChecklistsForRole(role);
      const conflictByWorker = new Map<Id<"users">, Id<"jobs">[]>();
      const checklistCount = new Map<Id<"users">, number>();
      for (const job of [...scheduled, ...inProgress]) {
        for (const workerId of assignees(job)) conflictByWorker.set(workerId, [...(conflictByWorker.get(workerId) ?? []), job._id]);
      }
      for (const checklist of checklists) checklistCount.set(checklist.assigneeId, (checklistCount.get(checklist.assigneeId) ?? 0) + 1);
      return staff.filter((user) => user.isActive).map((user) => {
        const conflictJobIds = conflictByWorker.get(user._id) ?? [];
        const activeChecklists = checklistCount.get(user._id) ?? 0;
        return { userId: user._id, name: user.name, role, conflictJobIds, activeChecklists, maxActiveChecklists,
          available: conflictJobIds.length === 0 && activeChecklists < maxActiveChecklists };
      }).sort((left, right) => Number(right.available) - Number(left.available) || left.name.localeCompare(right.name));
    }
    case "dazzle_list_properties": {
      const { includeArchived, search, includeAccessDetails } = call.args;
      if (source === "ops_copilot" && includeAccessDetails) fail("Private access details are not sent to AI providers.");
      const properties = includeArchived ? await ctx.db.query("properties").collect()
        : (await ctx.db.query("properties").withIndex("by_active", (index) => index.eq("isActive", true)).collect()).filter(activeProperty);
      return Promise.all(properties.filter((property) => !search || propertyMatch(property, search.trim().toLowerCase()))
        .sort((left, right) => left.name.localeCompare(right.name)).map(async (property) =>
          propertySummary(property, new Set((await readPropertyCrew(ctx, property._id)).map((row) => row.userId)).size, includeAccessDetails)));
    }
    case "dazzle_get_property": {
      const { propertyId, name, includeAccessDetails } = call.args;
      if (source === "ops_copilot" && includeAccessDetails) fail("Private access details are not sent to AI providers.");
      if (Boolean(propertyId) === Boolean(name?.trim())) fail("Provide either propertyId or name.");
      let property: Doc<"properties"> | null = null;
      if (propertyId) {
        property = await ctx.db.get(normalizeId(ctx, "properties", propertyId));
      } else if (name) {
        const needle = name.trim().toLowerCase();
        const properties = (await ctx.db.query("properties").withIndex("by_active", (index) => index.eq("isActive", true)).collect()).filter(activeProperty);
        const exact = properties.filter((row) => row.name.toLowerCase() === needle);
        const candidates = exact.length ? exact : properties.filter((row) => row.name.toLowerCase().includes(needle));
        if (candidates.length > 1) fail("Property name is ambiguous. Use the property ID from list properties.");
        property = candidates[0] ?? null;
      }
      if (!property) fail("Property not found.");
      const id = property._id;
      const [crew, plans, jobs] = await Promise.all([
        readPropertyCrew(ctx, id),
        ctx.db.query("servicePlans").withIndex("by_property_active", (index) => index.eq("propertyId", id).eq("isActive", true)).collect(),
        ctx.db.query("jobs").withIndex("by_property_start", (index) => index.eq("propertyId", id).gte("scheduledStart", now))
          .filter((row) => row.and(row.neq(row.field("status"), "CANCELLED"), row.neq(row.field("status"), "COMPLETED"))).take(50),
      ]);
      return { ...propertySummary(property, new Set(crew.map((row) => row.userId)).size, includeAccessDetails),
        description: property.description, checklistOverrides: property.checklistOverrides,
        ...(includeAccessDetails ? { notes: property.notes, serviceNotes: property.serviceNotes } : {}),
        crew, servicePlans: plans.map(({ notes, ...plan }) => includeAccessDetails ? { ...plan, notes } : plan),
        upcomingJobs: await jobSummaries(ctx, jobs),
      };
    }
    case "dazzle_list_work_orders": return listWorkOrderUpdates(ctx, { view: call.args.view ?? "inbox" });
    case "dazzle_list_checklists": {
      const { propertyId, hasIssuesOnly, limit = 30 } = call.args;
      const property = propertyId ? normalizeId(ctx, "properties", propertyId) : undefined;
      const rows = await (property ? ctx.db.query("inspections").withIndex("by_property", (index) => index.eq("propertyId", property))
        : ctx.db.query("inspections")).collect();
      const sorted = rows.sort((left, right) => (right.completedAt ?? right.startedAt ?? right._creationTime) - (left.completedAt ?? left.startedAt ?? left._creationTime));
      const matched: Doc<"inspections">[] = [];
      for (const row of sorted) {
        if (hasIssuesOnly && !(row.issueCount ?? 0)) {
          const rooms = await checklistRooms(ctx, row._id);
          if (!rooms.some(({ tasks }) => tasks.some((task) => task.hasIssue))) continue;
        }
        matched.push(row);
      }
      const format = async ({ notes: _notes, ...row }: Doc<"inspections">) => ({ ...row,
        propertyName: (await ctx.db.get(row.propertyId))?.name, assigneeName: (await ctx.db.get(row.assigneeId))?.name,
      });
      const active = matched.filter((row) => row.status === "IN_PROGRESS");
      const recentCompleted = matched.filter((row) => row.status === "COMPLETED").slice(0, limit);
      return { active: await Promise.all(active.map(format)), recentCompleted: await Promise.all(recentCompleted.map(format)) };
    }
    case "dazzle_get_checklist_review": {
      const inspectionId = normalizeId(ctx, "inspections", call.args.inspectionId);
      const inspection = await ctx.db.get(inspectionId);
      if (!inspection) fail("Checklist not found.");
      const [rooms, photos] = await Promise.all([checklistRooms(ctx, inspectionId),
        ctx.db.query("photos").withIndex("by_inspection", (index) => index.eq("inspectionId", inspectionId)).collect()]);
      return { inspection, photoCount: photos.length, rooms: rooms.map(({ room, tasks }) => ({
        roomId: room._id, name: room.roomName, status: room.status, notes: room.notes,
        totalTasks: tasks.length, completedTasks: tasks.filter((task) => task.completed).length,
        photoCount: photos.filter((photo) => photo.roomInspectionId === room._id).length,
        flaggedTasks: tasks.filter((task) => task.hasIssue).map(({ taskDescription, completed, issueNotes }) => ({ taskDescription, completed, hasIssue: true, issueNotes })),
      })) };
    }
    case "dazzle_finance_summary": {
      const { fromMs, toMs } = call.args;
      checkWindow(fromMs, toMs);
      const [overview, invoices] = await Promise.all([
        readFinanceOverview(ctx, { from: fromMs, to: toMs }), ctx.db.query("invoices").collect(),
      ]);
      const inWindow = invoices.filter((invoice) => invoice.issueDate >= fromMs && invoice.issueDate <= toMs);
      const open = inWindow.filter((invoice) => invoice.status === "OPEN");
      const overdue = open.filter((invoice) => invoice.dueDate < now);
      const paid = invoices.filter((invoice) => invoice.status === "PAID" && invoice.paidAt !== undefined && invoice.paidAt >= fromMs && invoice.paidAt <= toMs);
      return { ...overview, fromMs, toMs, receivables: {
        openCount: open.length, overdueCount: overdue.length,
        draftCount: inWindow.filter((invoice) => invoice.status === "DRAFT").length,
        outstandingAmount: currencyTotal(open.map((invoice) => invoice.total)), overdueAmount: currencyTotal(overdue.map((invoice) => invoice.total)),
        paidInRangeAmount: currencyTotal(paid.map((invoice) => invoice.paidAmount ?? invoice.total)),
      }, approvedPayrollNote: "Approved amount owed — not a payout record", openInvoicesNote: "Issued and awaiting payment — never auto-emailed" };
    }
    case "dazzle_list_invoices": {
      const { status } = call.args;
      const [invoices, approved, activeClients, clientProperties, lines, properties] = await Promise.all([
        ctx.db.query("invoices").collect(),
        ctx.db.query("jobFinancials").withIndex("by_status", (index) => index.eq("status", "APPROVED")).collect(),
        ctx.db.query("invoiceClients").withIndex("by_active", (index) => index.eq("isActive", true)).collect(),
        ctx.db.query("invoiceClientProperties").collect(),
        ctx.db.query("invoiceLineItems").collect(),
        ctx.db.query("properties").collect(),
      ]);
      const nonVoidInvoices = new Set(invoices.filter((invoice) => invoice.status !== "VOID").map((invoice) => invoice._id));
      const invoiced = new Set(lines.filter((line) => nonVoidInvoices.has(line.invoiceId)).map((line) => line.jobId));
      const clients = new Set(activeClients.map((client) => client._id));
      const eligibleProperties = new Set(clientProperties.filter((row) => clients.has(row.clientId)).map((row) => row.propertyId));
      const propertyById = new Map(properties.map((property) => [property._id, property]));
      const latestApprovedByJob = new Map<Id<"jobs">, Doc<"jobFinancials">>();
      for (const row of approved) {
        if (row.jobType !== "CLEANING" || invoiced.has(row.jobId)) {
          continue;
        }
        const prev = latestApprovedByJob.get(row.jobId);
        if (!prev || row._creationTime > prev._creationTime) {
          latestApprovedByJob.set(row.jobId, row);
        }
      }
      const candidateEntries = Array.from(latestApprovedByJob.values());
      const jobs = await Promise.all(candidateEntries.map((row) => ctx.db.get(row.jobId)));
      let eligibleUninvoicedApprovedCleaningJobs = 0;
      let monthlyBatchQueuedCleaningJobs = 0;
      let externallyBilledApprovedCleaningJobs = 0;
      for (let index = 0; index < candidateEntries.length; index += 1) {
        const financial = candidateEntries[index]!;
        const job = jobs[index];
        if (!job || job.status !== "COMPLETED" || job.jobType !== "CLEANING") {
          continue;
        }
        const property = propertyById.get(job.propertyId);
        const billingMode = resolveEffectiveBillingMode(
          financial.billingModeOverride,
          property?.billingMode
        );
        if (billingMode === "EXTERNAL_AUTO") {
          externallyBilledApprovedCleaningJobs += 1;
          continue;
        }
        if (billingMode === "NO_INVOICE") {
          continue;
        }
        if (billingMode === "MONTHLY") {
          monthlyBatchQueuedCleaningJobs += 1;
          continue;
        }
        if (eligibleProperties.has(job.propertyId)) {
          eligibleUninvoicedApprovedCleaningJobs += 1;
        }
      }
      return {
        eligibleUninvoicedApprovedCleaningJobs,
        monthlyBatchQueuedCleaningJobs,
        externallyBilledApprovedCleaningJobs,
        invoices: invoices.filter((invoice) => !status || status === invoice.status).sort((left, right) => right.issueDate - left.issueDate)
          .map(({ _id, invoiceNumber, clientId, clientName, status, issueDate, dueDate, total, paidAt, paidAmount }) => ({
            _id, invoiceNumber, clientId, clientName, status, issueDate, dueDate, total, paidAt, paidAmount, overdue: status === "OPEN" && dueDate < now,
          })),
      };
    }
    default: return fail("This tool cannot be run as a read operation.");
  }
}

function currencyTotal(amounts: number[]) {
  return Math.round(amounts.reduce((sum, amount) => sum + amount, 0) * 100) / 100;
}

async function loadOpenJob(ctx: QueryCtx, rawId: string) {
  const job = await ctx.db.get(normalizeId(ctx, "jobs", rawId));
  if (!job || !openJob(job)) fail("Only open jobs can be edited.");
  const property = await ctx.db.get(job.propertyId);
  if (!activeProperty(property)) fail("Job property is archived or inactive.");
  return { job, property };
}

async function validateCrew(ctx: QueryCtx, ids: string[], role: "CLEANER" | "INSPECTOR") {
  const workers = await Promise.all([...new Set(ids)].map((id) => ctx.db.get(normalizeId(ctx, "users", id))));
  return workers.map((worker) => {
    if (!worker?.isActive || worker.role !== role) fail(`Each assignee must be an active ${role}.`);
    return worker;
  });
}

function scheduleFields(property: Doc<"properties">, jobType: Doc<"jobs">["jobType"], scheduledStart: number, scheduledEnd: number, isBackToBack: boolean) {
  checkWindow(scheduledStart, scheduledEnd, true);
  if (isBackToBack && jobType !== "CLEANING") fail("Back-to-back is only allowed for CLEANING jobs.");
  const timezone = property.timezone ?? DEFAULT_TIMEZONE;
  const arrivalDeadline = isBackToBack
    ? buildPropertyLocalWindow(formatWorkDate(scheduledStart, timezone), timezone, 16).scheduledStart : undefined;
  return { scheduledStart, scheduledEnd, isBackToBack, arrivalDeadline };
}

function formatWindow(property: Doc<"properties">, start: number, end: number) {
  const timezone = property.timezone ?? DEFAULT_TIMEZONE;
  const formatter = new Intl.DateTimeFormat("en-US", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" });
  return `${formatter.format(start)} – ${formatter.format(end)} (${timezone})`;
}

function crewFields(workers: Doc<"users">[]) {
  return { assigneeId: workers[0]?._id, additionalAssigneeIds: workers.length > 1 ? workers.slice(1).map((worker) => worker._id) : undefined };
}

async function jobEvent(ctx: MutationCtx, actorId: Id<"users">, jobId: Id<"jobs">, eventType: string, metadata: object) {
  await ctx.db.insert("jobEvents", { actorId, jobId, eventType, metadata: JSON.stringify(metadata), createdAt: Date.now() });
}

async function writeTool(ctx: MutationCtx, actorId: Id<"users">, call: DazzleCall, validateOnly: boolean): Promise<{ summary: string; jobId?: Id<"jobs">; state?: "approved" | "stale" }> {
  switch (call.name) {
    case "dazzle_schedule_job": {
      const { args } = call;
      const property = await ctx.db.get(normalizeId(ctx, "properties", args.propertyId));
      if (!activeProperty(property)) fail("Property was not found or is archived or inactive.");
      const fields = scheduleFields(property, args.jobType, args.scheduledStart, args.scheduledEnd, args.isBackToBack === true);
      const workers = await validateCrew(ctx, args.assigneeIds ?? [], args.jobType === "INSPECTION" ? "INSPECTOR" : "CLEANER");
      const priority = args.priority ?? "MEDIUM";
      const summary = `Schedule ${args.jobType} at ${property.name}: ${formatWindow(property, args.scheduledStart, args.scheduledEnd)}; ${priority} priority; ${workers.map((worker) => worker.name).join(", ") || "unassigned"}${fields.isBackToBack ? "; back-to-back (4:00 PM deadline)" : ""}.${args.notes?.trim() ? ` Notes: ${args.notes.trim()}` : ""}`;
      if (validateOnly) return { summary };
      const notes = args.notes?.trim();
      const crew = crewFields(workers);
      const jobId = await ctx.db.insert("jobs", { propertyId: property._id, jobType: args.jobType, ...fields, ...crew,
        status: "SCHEDULED", intakeSource: "MANUAL", priority, clientLabel: property.clientLabel, createdById: actorId, ...(notes ? { notes } : {}),
      });
      await jobEvent(ctx, actorId, jobId, "JOB_CREATED", { ...fields, jobType: args.jobType, assigneeIds: workers.map((worker) => worker._id), priority, intakeSource: "MANUAL" });
      return { summary, jobId };
    }
    case "dazzle_reassign_job": {
      const { job, property } = await loadOpenJob(ctx, call.args.jobId);
      const plan = job.servicePlanId ? await ctx.db.get(job.servicePlanId) : null;
      const checklist = checklistTypeForJobType(job.jobType);
      const role = checklist ? (checklist === "INSPECTION" ? "INSPECTOR" : "CLEANER") : plan?.defaultAssigneeRole ?? "CLEANER";
      const workers = await validateCrew(ctx, call.args.assigneeIds, role);
      const summary = `Set the crew for ${job.jobType} at ${property.name} (${formatWindow(property, job.scheduledStart, job.scheduledEnd)}) to ${workers.map((worker) => worker.name).join(", ") || "unassigned"}.`;
      if (validateOnly) return { summary };
      await ctx.db.patch(job._id, crewFields(workers));
      await jobEvent(ctx, actorId, job._id, "JOB_ASSIGNED", { previousAssigneeIds: assignees(job), nextAssigneeIds: workers.map((worker) => worker._id) });
      return { summary, jobId: job._id };
    }
    case "dazzle_reschedule_job": {
      const { job, property } = await loadOpenJob(ctx, call.args.jobId);
      const { scheduledStart, scheduledEnd, isBackToBack = job.isBackToBack ?? false } = call.args;
      const fields = scheduleFields(property, job.jobType, scheduledStart, scheduledEnd, isBackToBack);
      const summary = `Move ${job.jobType} at ${property.name} from ${formatWindow(property, job.scheduledStart, job.scheduledEnd)} to ${formatWindow(property, scheduledStart, scheduledEnd)}; keep the entire crew${isBackToBack ? "; back-to-back (4:00 PM deadline)" : "; not back-to-back"}.`;
      if (validateOnly) return { summary };
      await ctx.db.patch(job._id, fields);
      await jobEvent(ctx, actorId, job._id, "JOB_RESCHEDULED", { previousScheduledStart: job.scheduledStart, previousScheduledEnd: job.scheduledEnd, ...fields });
      return { summary, jobId: job._id };
    }
    case "dazzle_decide_work_order": {
      const updateId = normalizeId(ctx, "workOrderUpdates", call.args.updateId);
      const update = await ctx.db.get(updateId);
      if (update?.state !== "pending" || !update.jobId) fail("This update is no longer awaiting approval.");
      const job = await ctx.db.get(update.jobId);
      const property = job ? await ctx.db.get(job.propertyId) : null;
      const assigneeId = call.args.assigneeId ? normalizeId(ctx, "users", call.args.assigneeId) : undefined;
      const worker = assigneeId ? (await validateCrew(ctx, [assigneeId], "CLEANER"))[0] : undefined;
      if (assigneeId && update.action !== "schedule") fail("An assignee override is only allowed on schedule updates.");
      const state = await approveWorkOrderUpdate(ctx, actorId, updateId, assigneeId, validateOnly, true);
      if (state === "stale" && validateOnly) fail("The job changed or is no longer safe to update. Review the inbox item again.");
      const summary = state === "stale" ? "The work-order update was marked stale; the job was not changed."
        : `Approve the ${update.action ?? "cancel"} work-order update for ${property?.name ?? "the job"}${update.workDate ? ` on ${update.workDate}` : ""}${worker ? ` with ${worker.name} as primary cleaner` : ""}.`;
      return { summary, state };
    }
    default: return fail("This tool cannot be run as a write operation.");
  }
}

const callArgs = { actorId: v.id("users"), tool: v.string(), args: v.any(), source: toolSource };

export function sanitizedToolError(error: unknown) {
  return error instanceof ConvexError && typeof error.data === "string" ? error.data : "The Dazzle tool could not be completed.";
}

function summarizeArguments(tool: string, args: unknown) {
  const definition = getDazzleTool(tool);
  if (!definition || !args || typeof args !== "object") return "[]";
  return JSON.stringify(Object.keys(definition.inputSchema.properties).filter((key) => Object.hasOwn(args, key)));
}

export async function auditTool(ctx: MutationCtx, params: { actorId: Id<"users">; tool: string; source: Source; args: unknown; outcome: "ok" | "proposed" | "error"; startedAt: number; errorMessage?: string }) {
  await ctx.db.insert("mcpAuditLogs", {
    toolName: getDazzleTool(params.tool)?.name ?? "unknown", source: params.source, actorId: params.actorId,
    argsSummary: summarizeArguments(params.tool, params.args), outcome: params.outcome,
    errorMessage: params.errorMessage, durationMs: Math.max(0, Date.now() - params.startedAt), createdAt: Date.now(),
  });
}

export const checkActor = internalQuery({
  args: { actorId: v.id("users") },
  handler: async (ctx, { actorId }) => { await assertActiveAdmin(ctx, actorId); return true; },
});

export const readToolInternal = internalQuery({
  args: callArgs,
  handler: async (ctx, { actorId, tool, args, source }): Promise<unknown> => {
    await assertActiveAdmin(ctx, actorId);
    return readTool(ctx, parseCall(tool, args), source);
  },
});

export const writeToolInternal = internalMutation({
  args: { ...callArgs, pendingActionId: v.optional(v.id("opsAgentPendingActions")) },
  handler: async (ctx, { actorId, tool, args, source, pendingActionId }) => {
    await assertActiveAdmin(ctx, actorId);
    const call = parseCall(tool, args);
    if (source !== "mcp") {
      if (!pendingActionId) fail("A copilot write requires admin confirmation.");
      const pending = await ctx.db.get(pendingActionId);
      if (!pending || pending.status !== "PENDING" || pending.adminUserId !== actorId || pending.toolName !== tool || pending.argsJson !== canonicalArgs(call)) {
        fail("This pending action cannot be executed.");
      }
      const checked = await writeTool(ctx, actorId, call, true);
      if (checked.state === "stale" || checked.summary !== pending.summary) fail("The proposed action changed. Request a fresh proposal.");
    }
    return writeTool(ctx, actorId, call, false);
  },
});

export const proposeToolInternal = internalMutation({
  args: { ...callArgs, threadId: v.id("opsAgentThreads"), messageId: v.id("opsAgentMessages"), pendingSince: v.number(), deadline: v.number() },
  handler: async (ctx, { actorId, tool, args, source, threadId, messageId, pendingSince, deadline }) => {
    await assertActiveAdmin(ctx, actorId);
    if (source !== "ops_copilot") fail("Only the copilot can propose an action.");
    if (Date.now() >= deadline) fail("The copilot session timed out.");
    const [thread, message] = await Promise.all([ctx.db.get(threadId), ctx.db.get(messageId)]);
    if (!thread || thread.adminUserId !== actorId || message?.threadId !== threadId || message.role !== "user") fail("Copilot session is unavailable.");
    const call = parseCall(tool, args);
    const definition = getDazzleTool(call.name);
    if (!definition?.isMutating) fail("Only write tools can be proposed.");
    const { summary } = await writeTool(ctx, actorId, call, true);
    const argsJson = canonicalArgs(call);
    const existing = (await ctx.db.query("opsAgentPendingActions").withIndex("by_thread", (index) => index.eq("threadId", threadId).gte("createdAt", pendingSince)).collect())
      .find((row) => row.status === "PENDING" && row.messageId === messageId && row.toolName === tool && row.argsJson === argsJson);
    const pendingActionId = existing?._id ?? await ctx.db.insert("opsAgentPendingActions", {
      threadId, messageId, adminUserId: actorId, toolName: tool, title: definition.title, summary,
      argsJson, status: "PENDING", createdAt: Date.now(),
    });
    return { status: "PROPOSED_FOR_ADMIN_CONFIRMATION" as const, pendingActionId, summary };
  },
});

export const auditToolInternal = internalMutation({
  args: { ...callArgs, outcome: v.union(v.literal("ok"), v.literal("proposed"), v.literal("error")), startedAt: v.number(), errorMessage: v.optional(v.string()) },
  handler: auditTool,
});

export const executeToolInternal = internalAction({
  args: { ...callArgs, proposal: v.optional(v.object({ threadId: v.id("opsAgentThreads"), messageId: v.id("opsAgentMessages"), pendingSince: v.number(), deadline: v.number() })) },
  handler: async (ctx, { proposal, ...input }): Promise<ToolResult> => {
    await ctx.runQuery(internal.dazzleTools.checkActor, { actorId: input.actorId });
    const startedAt = Date.now();
    let outcome: "ok" | "proposed" | "error" = "ok";
    let errorMessage: string | undefined;
    let result: unknown;
    try {
      const call = parseCall(input.tool, input.args);
      if (getDazzleTool(call.name)?.isMutating) {
        if (input.source === "ops_copilot") {
          if (!proposal) fail("A copilot write requires a proposal.");
          result = await ctx.runMutation(internal.dazzleTools.proposeToolInternal, { ...input, ...proposal });
          outcome = "proposed";
        } else {
          const written = await ctx.runMutation(internal.dazzleTools.writeToolInternal, input);
          result = written;
          if (written.state === "stale") { outcome = "error"; errorMessage = written.summary; }
        }
      } else if (call.name === "dazzle_sync_mailboxes") {
        const channel = call.args.channel ?? "both";
        const actor = { actorId: input.actorId };
        const synced = channel === "gmail" ? await ctx.runAction(internal.workOrderUpdates.syncGmailInternal, actor)
          : channel === "private-email" ? await ctx.runAction(internal.privateEmailSync.syncPrivateEmailInternal, actor)
            : await ctx.runAction(internal.privateEmailSync.syncAllMailboxesInternal, actor);
        result = { ok: synced.ok, imported: synced.imported, message: synced.message };
        if (!synced.ok) { outcome = "error"; errorMessage = "One or more mailboxes could not be synced."; }
      } else {
        result = await ctx.runQuery(internal.dazzleTools.readToolInternal, input);
      }
    } catch (error) {
      outcome = "error";
      errorMessage = sanitizedToolError(error);
      return { ok: false, error: errorMessage };
    } finally {
      await ctx.runMutation(internal.dazzleTools.auditToolInternal, { ...input, startedAt, outcome, errorMessage });
    }
    return { ok: true, result };
  },
});
