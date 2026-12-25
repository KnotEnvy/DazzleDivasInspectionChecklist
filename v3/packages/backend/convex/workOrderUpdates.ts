import { v } from 'convex/values';
import {
  action,
  internalAction,
  internalMutation,
  mutation,
  query,
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { internal } from './_generated/api';
import { requireAdmin } from './lib/permissions';
import { assertActiveAdmin, activeAdminId } from './lib/dazzleAccess';
import { rememberPlanSlot } from './lib/jobLifecycle';
import { describeJobStatusChange } from './lib/jobStatusChange';
import { getResendConfiguration } from './lib/resendService';
import {
  fixtureDeliveries,
  matchDelivery,
  matchWorkOrderEmail,
  normalizeDeliveryId,
  normalizeProviderJobId,
  type WorkOrderEmailJob,
  type WorkOrderEmailProperty,
} from '../../shared/src/workOrderIntake.mjs';

const DEFAULT_TIMEZONE = 'America/New_York';
const MAX_EMAIL_MESSAGE_LENGTH = 32_000;
const HOUR_MS = 60 * 60 * 1000;
const mailboxIdValidator = v.union(
  v.literal('great-ocean-gmail'), v.literal('private-email'), v.literal('namecheap-mail'),
);

const PRIVATE_EMAIL_PROVIDER_DOMAINS = ['breezeway.io', 'trackhs.com'];
const EMAIL_LOCAL_PART = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const EMAIL_DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function extractPrivateEmailSender(from: string): string {
  const value = from.trim();
  if (/[\r\n\0]/.test(value)) return '';
  const named = /^(?:"(?:[^"\\]|\\.)*"[ \t]*|[^"<>,;:@]*)<([^<>]+)>$/.exec(value);
  const email = (named?.[1] ?? value).trim().toLowerCase();
  if (email.length > 254) return '';
  const [local, domain, extra] = email.split('@');
  return extra === undefined && EMAIL_LOCAL_PART.test(local) && domain && EMAIL_DOMAIN.test(domain) ? email : '';
}

async function isTrustedPrivateEmailSender(ctx: MutationCtx, senderEmail: string): Promise<boolean> {
  if (!senderEmail) return false;
  const domain = senderEmail.split('@')[1];
  const matchesDomain = (suffix: string) => domain === suffix || domain.endsWith(`.${suffix}`);
  if (PRIVATE_EMAIL_PROVIDER_DOMAINS.some(matchesDomain)) return true;
  const entries = process.env.PRIVATE_EMAIL_ALLOWED_SENDERS?.split(',') ?? [];
  if (entries.some(entry => {
    const allowed = entry.trim().toLowerCase().replace(/^@/, '');
    return allowed.includes('@') ? allowed === senderEmail : EMAIL_DOMAIN.test(allowed) && matchesDomain(allowed);
  })) return true;

  const admins = await ctx.db.query('users').withIndex('by_role', index => index.eq('role', 'ADMIN')).collect();
  if (admins.some(admin => admin.isActive && admin.email.trim().toLowerCase() === senderEmail)) return true;
  const clients = await ctx.db.query('invoiceClients').withIndex('by_active', index => index.eq('isActive', true)).collect();
  return clients.some(client => client.billingEmail?.trim().toLowerCase() === senderEmail);
}

export function preparePrivateEmailWorkOrder(subject: string, body: string): string | null {
  const message = [subject.trim(), body.trim()].filter(Boolean).join('\n');
  if (!message || message.length > MAX_EMAIL_MESSAGE_LENGTH) return null;
  const preview = matchWorkOrderEmail({ mailboxId: 'private-email', body: message });
  if (preview.disposition === 'ignored') return null;
  if (preview.action || /\b(?:breezeway|work\s*-?\s*orders?|clean(?:ing)?|housekeeping|turnover|go-wo-)\b/i.test(message)) {
    return message;
  }
  return null;
}

function safeTimeZone(timezone?: string): string {
  if (!timezone) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(0);
    return timezone;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function formatWorkDate(timestamp: number, timezone?: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTimeZone(timezone),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(timestamp);
}

function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(new Date(utcMs));
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  const asUtc = Date.UTC(map.year, map.month - 1, map.day, hour, map.minute, map.second);
  return asUtc - utcMs;
}

function zonedLocalToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone?: string,
): number {
  const tz = safeTimeZone(timezone);
  const naiveUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const offset1 = getTimeZoneOffsetMs(naiveUtc, tz);
  const guess1 = naiveUtc - offset1;
  const offset2 = getTimeZoneOffsetMs(guess1, tz);
  return naiveUtc - offset2;
}

function parseIsoDateParts(workDate: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(workDate.trim());
  if (!match) {
    throw new Error(`Invalid work date: ${workDate}`);
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

export function buildPropertyLocalWindow(
  workDate: string,
  timezone: string = DEFAULT_TIMEZONE,
  startHour = 10,
  durationHours = 3,
): { scheduledStart: number; scheduledEnd: number } {
  const { year, month, day } = parseIsoDateParts(workDate);
  const scheduledStart = zonedLocalToUtcMs(year, month, day, startHour, 0, timezone);
  const scheduledEnd = scheduledStart + durationHours * HOUR_MS;
  return { scheduledStart, scheduledEnd };
}

function shiftWindowToWorkDate(
  workDate: string,
  timezone: string,
  previousStart: number,
  previousEnd: number,
): { scheduledStart: number; scheduledEnd: number } {
  const tz = safeTimeZone(timezone);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(new Date(previousStart));
  let hour = 10;
  let minute = 0;
  for (const part of parts) {
    if (part.type === 'hour') hour = Number(part.value) === 24 ? 0 : Number(part.value);
    if (part.type === 'minute') minute = Number(part.value);
  }
  const durationMs = Math.max(30 * 60 * 1000, previousEnd - previousStart);
  const { year, month, day } = parseIsoDateParts(workDate);
  const scheduledStart = zonedLocalToUtcMs(year, month, day, hour, minute, tz);
  return { scheduledStart, scheduledEnd: scheduledStart + durationMs };
}

export async function findVictoriaCleaner(ctx: QueryCtx | MutationCtx): Promise<Doc<'users'> | null> {
  const cleaners = await ctx.db
    .query('users')
    .withIndex('by_role', index => index.eq('role', 'CLEANER'))
    .collect();
  const activeCleaners = cleaners.filter(user => user.isActive);
  const byName = activeCleaners.find(user =>
    user.name.trim().toLowerCase().startsWith('victoria'),
  );
  if (byName) return byName;
  return (
    activeCleaners.find(
      user => user.email.trim().toLowerCase() === 'victoria@dazzledivas.test',
    ) ?? null
  );
}

async function ensureCleanerPropertyAssignment(
  ctx: MutationCtx,
  propertyId: Id<'properties'>,
  userId: Id<'users'>,
): Promise<void> {
  const existing = await ctx.db
    .query('propertyAssignments')
    .withIndex('by_property_user_role_active', index =>
      index
        .eq('propertyId', propertyId)
        .eq('userId', userId)
        .eq('assignmentRole', 'CLEANER')
        .eq('isActive', true),
    )
    .unique();
  if (!existing) {
    await ctx.db.insert('propertyAssignments', {
      propertyId,
      userId,
      assignmentRole: 'CLEANER',
      startDate: Date.now(),
      isActive: true,
    });
  }
}

async function resolveVictoriaAssignee(
  ctx: MutationCtx,
  propertyId: Id<'properties'>,
): Promise<Doc<'users'> | null> {
  const victoria = await findVictoriaCleaner(ctx);
  if (!victoria) return null;
  await ensureCleanerPropertyAssignment(ctx, propertyId, victoria._id);
  return victoria;
}

async function snapshot(ctx: MutationCtx, job: Doc<'jobs'>, timezone: string) {
  const event = await ctx.db
    .query('jobEvents')
    .withIndex('by_job', index => index.eq('jobId', job._id))
    .order('desc')
    .first();
  return JSON.stringify([
    job.propertyId,
    job.providerWorkOrder,
    job.jobType,
    job.servicePlanId,
    job.status,
    job.scheduledStart,
    job.scheduledEnd,
    job.assigneeId,
    job.additionalAssigneeIds,
    job.linkedInspectionId,
    job.isBackToBack,
    job.arrivalDeadline,
    job.priority,
    timezone,
    event?._id,
  ]);
}

async function proposeFromDelivery(
  ctx: MutationCtx,
  delivery: (typeof fixtureDeliveries)[number],
  candidates: Doc<'jobs'>[],
  actorId: Id<'users'>,
) {
  const previous = await ctx.db
    .query('workOrderUpdates')
    .withIndex('by_delivery', index =>
      index.eq('mailboxId', delivery.mailboxId).eq('deliveryId', delivery.deliveryId),
    )
    .unique();
  if (previous) return previous._id;
  const records = await Promise.all(
    candidates.map(async job => {
      const property = await ctx.db.get(job.propertyId);
      const source = job.providerWorkOrder;
      if (!source || !property?.isActive || property.isArchived || job.linkedInspectionId) {
        return null;
      }
      const timezone = property.timezone ?? DEFAULT_TIMEZONE;
      const workDate = formatWorkDate(job.scheduledStart, timezone);
      return {
        job,
        timezone,
        facts: {
          ...source,
          id: job._id,
          propertyId: source.propertyKey,
          version: source.revision,
          providerJobVersion: source.revision,
          workDate,
          status: job.status,
          kind: job.jobType === 'INSPECTION' ? 'inspection' : 'workOrder',
        },
      };
    }),
  );
  const match = matchDelivery(
    delivery,
    records.flatMap(row => (row ? [row.facts] : [])),
  );
  const target = records.find(row => row && row.job._id === match.proposal?.jobId);
  return await ctx.db.insert('workOrderUpdates', {
    mailboxId: match.mailboxId,
    deliveryId: match.deliveryId,
    summary: match.summary,
    ...(target && match.proposal
      ? {
          state: 'pending' as const,
          action: 'cancel' as const,
          provider: target.facts.provider,
          propertyId: target.job.propertyId,
          jobId: target.job._id,
          unit: target.facts.unit,
          workDate: match.proposal.workDate,
          proposedBy: actorId,
          expectedState: await snapshot(ctx, target.job, target.timezone),
        }
      : { state: match.disposition === 'ignored' ? ('ignored' as const) : ('review' as const) }),
  });
}

async function ingestWorkOrderEmail(
  ctx: MutationCtx,
  params: {
    actorId: Id<'users'>;
    mailboxId: 'great-ocean-gmail' | 'private-email' | 'namecheap-mail';
    deliveryId?: string;
    providerJobId?: string;
    message: string;
    automated?: boolean;
    senderEmail?: string;
  },
): Promise<{ id: Id<'workOrderUpdates'>; imported: boolean }> {
  const message = params.message;
  if (!message.trim() || message.length > MAX_EMAIL_MESSAGE_LENGTH) {
    throw new Error('Enter a valid work-order email message (up to 32,000 characters).');
  }

  const normalizedDeliveryId = normalizeDeliveryId(
    params.deliveryId,
    params.mailboxId,
    message,
  );
  const normalizedProviderJobId = normalizeProviderJobId(params.providerJobId ?? '');

  const previous = await ctx.db
    .query('workOrderUpdates')
    .withIndex('by_delivery', index =>
      index.eq('mailboxId', params.mailboxId).eq('deliveryId', normalizedDeliveryId),
    )
    .unique();
  if (previous) {
    return { id: previous._id, imported: false };
  }
  const insertUpdate = async (fields: Omit<Doc<'workOrderUpdates'>, '_id' | '_creationTime'>) => ({
    id: await ctx.db.insert('workOrderUpdates', fields), imported: true,
  });

  if (params.automated && params.mailboxId !== 'great-ocean-gmail'
    && !await isTrustedPrivateEmailSender(ctx, extractPrivateEmailSender(params.senderEmail ?? ''))) {
    return await insertUpdate({
      mailboxId: params.mailboxId,
      deliveryId: normalizedDeliveryId,
      summary: 'Business Private Email work-order notice (unverified sender — review required).',
      state: 'review',
    });
  }

  const rawProperties = await ctx.db
    .query('properties')
    .withIndex('by_active', index => index.eq('isActive', true))
    .collect();
  const activeProperties = rawProperties.filter(property => !property.isArchived);
  const propertyById = new Map<Id<'properties'>, Doc<'properties'>>(
    activeProperties.map(property => [property._id, property]),
  );

  const [scheduledJobs, inProgressJobs, cancelledJobs, providerJobs] = await Promise.all([
    ctx.db
      .query('jobs')
      .withIndex('by_status_start', index => index.eq('status', 'SCHEDULED'))
      .take(500),
    ctx.db
      .query('jobs')
      .withIndex('by_status_start', index => index.eq('status', 'IN_PROGRESS'))
      .take(100),
    ctx.db
      .query('jobs')
      .withIndex('by_status_start', index => index.eq('status', 'CANCELLED'))
      .order('desc')
      .take(200),
    normalizedProviderJobId
      ? ctx.db
          .query('jobs')
          .withIndex('by_provider_order', index =>
            index.eq('providerWorkOrder.providerJobId', normalizedProviderJobId),
          )
          .take(20)
      : Promise.resolve([] as Doc<'jobs'>[]),
  ]);

  const jobMap = new Map<Id<'jobs'>, Doc<'jobs'>>();
  for (const job of [...providerJobs, ...scheduledJobs, ...inProgressJobs, ...cancelledJobs]) {
    jobMap.set(job._id, job);
  }

  const jobRecords: Array<{
    job: Doc<'jobs'>;
    property: Doc<'properties'>;
    timezone: string;
    fact: WorkOrderEmailJob;
  }> = [];

  for (const job of jobMap.values()) {
    const property = propertyById.get(job.propertyId) ?? (await ctx.db.get(job.propertyId));
    if (!property || !property.isActive || property.isArchived) {
      continue;
    }
    const timezone = property.timezone ?? DEFAULT_TIMEZONE;
    const workDate = formatWorkDate(job.scheduledStart, timezone);
    const source = job.providerWorkOrder;
    jobRecords.push({
      job,
      property,
      timezone,
      fact: {
        id: job._id,
        propertyId: job.propertyId,
        propertyKey: source?.propertyKey,
        propertyName: property.name,
        clientId: source?.clientId,
        clientLabel: job.clientLabel ?? property.clientLabel,
        provider: source?.provider,
        providerJobId: source?.providerJobId,
        unit: source?.unit,
        workDate,
        status: job.status,
        version: source?.revision ?? 1,
        providerJobVersion: source?.revision ?? 1,
        kind: job.jobType === 'INSPECTION' ? 'inspection' : 'workOrder',
        intakeSource: job.intakeSource,
        linkedInspectionId: job.linkedInspectionId ?? null,
      },
    });
  }

  const propertyFacts: WorkOrderEmailProperty[] = activeProperties.map(property => ({
    id: property._id,
    name: property.name,
    clientLabel: property.clientLabel,
    isActive: property.isActive,
    isArchived: property.isArchived,
  }));

  const delivery = {
    mailboxId: params.mailboxId,
    deliveryId: normalizedDeliveryId,
    body: message,
    metadata: normalizedProviderJobId ? { providerJobId: normalizedProviderJobId } : {},
  };

  const match = matchWorkOrderEmail(delivery, {
    properties: propertyFacts,
    jobs: jobRecords.map(record => record.fact),
  });

  if (match.disposition === 'matched' && match.proposal) {
    if (match.proposal.action === 'schedule') {
      const property = propertyById.get(match.proposal.propertyId as Id<'properties'>);
      if (property && property.isActive && !property.isArchived) {
        const timezone = property.timezone ?? DEFAULT_TIMEZONE;
        const { scheduledStart, scheduledEnd } = buildPropertyLocalWindow(
          match.proposal.workDate,
          timezone,
          10,
          3,
        );
        const victoria = await resolveVictoriaAssignee(ctx, property._id);
        const provider = match.provider ?? 'breezeway';
        const isBusinessMailbox = params.mailboxId !== 'great-ocean-gmail';
        const now = Date.now();

        const newJobId = await ctx.db.insert('jobs', {
          propertyId: property._id,
          jobType: 'CLEANING',
          scheduledStart,
          scheduledEnd,
          ...(victoria ? { assigneeId: victoria._id } : {}),
          status: 'SCHEDULED',
          priority: 'HIGH',
          intakeSource: 'EMAIL',
          clientLabel: property.clientLabel ?? (isBusinessMailbox ? 'Direct Business' : 'Great Ocean'),
          createdById: params.actorId,
          providerWorkOrder: {
            provider,
            clientId: !isBusinessMailbox || /great\s*ocean/i.test(property.clientLabel ?? property.name)
              ? 'great-ocean' : 'dazzle-direct',
            propertyKey: match.proposal.propertyKey,
            unit: match.proposal.unit,
            providerJobId: match.proposal.providerJobId,
            revision: 1,
          },
        });

        await ctx.db.insert('jobEvents', {
          jobId: newJobId,
          actorId: params.actorId,
          eventType: 'JOB_CREATED',
          metadata: JSON.stringify({
            source: 'work_order_email',
            mailboxId: match.mailboxId,
            deliveryId: match.deliveryId,
            provider,
            autoAssignedToVictoria: Boolean(victoria),
          }),
          createdAt: now,
        });

        const createdJob = await ctx.db.get(newJobId);
        if (!createdJob) {
          throw new Error('Failed to load newly scheduled work-order job.');
        }

        return await insertUpdate({
          mailboxId: match.mailboxId,
          deliveryId: match.deliveryId,
          summary: match.summary,
          state: 'pending',
          action: 'schedule',
          provider,
          propertyId: property._id,
          jobId: newJobId,
          unit: match.proposal.unit,
          workDate: match.proposal.workDate,
          proposedBy: params.actorId,
          expectedState: await snapshot(ctx, createdJob, timezone),
        });
      }
    } else if (match.proposal.action === 'reschedule') {
      const proposal = match.proposal;
      const target = jobRecords.find(row => row.job._id === proposal.jobId);
      if (target) {
        return await insertUpdate({
          mailboxId: match.mailboxId,
          deliveryId: match.deliveryId,
          summary: match.summary,
          state: 'pending',
          action: 'reschedule',
          provider: match.provider,
          propertyId: target.job.propertyId,
          jobId: target.job._id,
          ...(proposal.unit ? { unit: proposal.unit } : {}),
          previousWorkDate: proposal.previousWorkDate,
          workDate: proposal.workDate,
          proposedBy: params.actorId,
          expectedState: await snapshot(ctx, target.job, target.timezone),
        });
      }
    } else if (match.proposal.action === 'cancel') {
      const proposal = match.proposal;
      const target = jobRecords.find(row => row.job._id === proposal.jobId);
      if (target) {
        return await insertUpdate({
          mailboxId: match.mailboxId,
          deliveryId: match.deliveryId,
          summary: match.summary,
          state: 'pending',
          action: 'cancel',
          provider: match.provider,
          propertyId: target.job.propertyId,
          jobId: target.job._id,
          ...(proposal.unit ? { unit: proposal.unit } : {}),
          workDate: proposal.workDate,
          proposedBy: params.actorId,
          expectedState: await snapshot(ctx, target.job, target.timezone),
        });
      }
    }
  }

  return await insertUpdate({
    mailboxId: match.mailboxId,
    deliveryId: match.deliveryId,
    summary: match.summary,
    state: match.disposition === 'ignored' ? 'ignored' : 'review',
    ...(match.action ? { action: match.action } : {}),
    ...(match.provider ? { provider: match.provider } : {}),
  });
}

export const recordRequest = mutation({
  args: {
    mailboxId: mailboxIdValidator,
    deliveryId: v.optional(v.string()),
    providerJobId: v.optional(v.string()),
    message: v.string(),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const update = await ingestWorkOrderEmail(ctx, {
      actorId: admin._id,
      mailboxId: args.mailboxId,
      deliveryId: args.deliveryId,
      providerJobId: args.providerJobId,
      message: args.message,
    });
    return update.id;
  },
});

export const recordRequestInternal = internalMutation({
  args: {
    actorId: v.id('users'),
    mailboxId: mailboxIdValidator,
    deliveryId: v.optional(v.string()),
    providerJobId: v.optional(v.string()),
    message: v.string(),
    senderEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertActiveAdmin(ctx, args.actorId);
    return await ingestWorkOrderEmail(ctx, { ...args, automated: true });
  },
});

export const list = query({
  args: {
    view: v.union(
      v.literal('today'),
      v.literal('inbox'),
      v.literal('pending'),
      v.literal('history'),
    ),
    jobId: v.optional(v.id('jobs')),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    return listWorkOrderUpdates(ctx, args);
  },
});

export async function listWorkOrderUpdates(ctx: QueryCtx, { view, jobId }: {
  view: 'today' | 'inbox' | 'pending' | 'history'; jobId?: Id<'jobs'>;
}) {
    const updates = ctx.db.query('workOrderUpdates');
    const rows = jobId
      ? await updates
          .withIndex('by_job', index => index.eq('jobId', jobId))
          .order('desc')
          .take(50)
      : view === 'today'
        ? (
            await Promise.all(
              (['pending', 'review'] as const).map(state =>
                ctx.db
                  .query('workOrderUpdates')
                  .withIndex('by_state', index => index.eq('state', state))
                  .order('desc')
                  .take(10),
              ),
            )
          ).flat()
        : view === 'pending'
          ? await updates
              .withIndex('by_state', index => index.eq('state', 'pending'))
              .order('desc')
              .take(50)
          : view === 'history'
            ? await updates
                .withIndex('by_reviewed', index => index.gt('reviewedAt', 0))
                .order('desc')
                .take(50)
            : await updates.order('desc').take(50);

    return Promise.all(
      rows.map(async row => {
        const job = row.jobId ? await ctx.db.get(row.jobId) : null;
        const propertyId = row.propertyId ?? job?.propertyId;
        const [property, assignee, reviewer] = await Promise.all([
          propertyId ? ctx.db.get(propertyId) : null,
          job?.assigneeId ? ctx.db.get(job.assigneeId) : null,
          row.reviewedBy ? ctx.db.get(row.reviewedBy) : null,
        ]);
        return {
          id: row._id,
          state: row.state,
          // Legacy proposals predate `action` and were always cancellations; stale rows were once
          // pending proposals. Review / ignored rows without an action must not read as cancellations.
          action: row.action ?? (row.state === 'review' || row.state === 'ignored' ? undefined : ('cancel' as const)),
          provider: row.provider,
          propertyId,
          previousWorkDate: row.previousWorkDate,
          summary: row.summary,
          unit: row.unit,
          jobId: job?._id,
          workDate: row.workDate,
          mailboxId: row.mailboxId,
          deliveryId: row.deliveryId,
          receivedAt: row._creationTime,
          reviewedAt: row.reviewedAt,
          reviewer: reviewer?.name,
          schedule: job
            ? {
                property: property?.name,
                start: job.scheduledStart,
                status: job.status,
                timezone: property?.timezone ?? DEFAULT_TIMEZONE,
                assignee: assignee?.name,
                assigneeId: job.assigneeId,
              }
            : null,
        };
      }),
    );
}

export const approve = mutation({
  args: {
    updateId: v.id('workOrderUpdates'),
    assigneeId: v.optional(v.id('users')),
  },
  handler: async (ctx, { updateId, assigneeId }) => {
    const actor = await requireAdmin(ctx);
    return approveWorkOrderUpdate(ctx, actor._id, updateId, assigneeId);
  },
});

export async function approveWorkOrderUpdate(
  ctx: MutationCtx, actorId: Id<'users'>, updateId: Id<'workOrderUpdates'>,
  assigneeId?: Id<'users'>, validateOnly = false, scheduleOnlyOverride = false,
) {
    const update = await ctx.db.get(updateId);
    if (!update || update.state !== 'pending' || !update.jobId) {
      throw new Error('This update is no longer awaiting approval.');
    }

    const job = await ctx.db.get(update.jobId);
    const property = job && (await ctx.db.get(job.propertyId));
    const decision = { reviewedAt: Date.now(), reviewedBy: actorId };
    const timezone = property?.timezone ?? DEFAULT_TIMEZONE;
    const actionType = update.action ?? 'cancel';
    if (scheduleOnlyOverride && assigneeId && actionType !== 'schedule') {
      throw new Error('An assignee override is only allowed on schedule updates.');
    }

    if (
      !job ||
      !property?.isActive ||
      property.isArchived ||
      job.linkedInspectionId ||
      job.status !== 'SCHEDULED'
    ) {
      if (!validateOnly) await ctx.db.patch(updateId, { state: 'stale', ...decision });
      return 'stale' as const;
    }

    if (actionType !== 'schedule' || scheduleOnlyOverride) {
      const currentSnapshot = await snapshot(ctx, job, timezone);
      if (update.expectedState !== currentSnapshot) {
        if (!validateOnly) await ctx.db.patch(updateId, { state: 'stale', ...decision });
        return 'stale' as const;
      }
    }

    if (assigneeId && (scheduleOnlyOverride || assigneeId !== job.assigneeId)) {
      const assignee = await ctx.db.get(assigneeId);
      if (!assignee || !assignee.isActive || assignee.role !== 'CLEANER') {
        throw new Error('Selected assignee must be an active cleaner.');
      }
    }

    if (validateOnly) {
      if (actionType === 'reschedule' && !update.workDate) return 'stale' as const;
      return 'approved' as const;
    }

    if (actionType === 'schedule') {
      if (assigneeId && assigneeId !== job.assigneeId) {
        await ensureCleanerPropertyAssignment(ctx, job.propertyId, assigneeId);
        await ctx.db.patch(job._id, { assigneeId });
        await ctx.db.insert('jobEvents', {
          jobId: job._id,
          actorId,
          createdAt: decision.reviewedAt,
          eventType: 'JOB_ASSIGNED',
          metadata: JSON.stringify({
            previousAssigneeId: job.assigneeId ?? null,
            nextAssigneeId: assigneeId,
            updateId,
            mailboxId: update.mailboxId,
            deliveryId: update.deliveryId,
          }),
        });
      }
      await ctx.db.patch(updateId, { state: 'approved', ...decision });
      return 'approved' as const;
    }

    if (actionType === 'reschedule') {
      if (!update.workDate) {
        await ctx.db.patch(updateId, { state: 'stale', ...decision });
        return 'stale' as const;
      }

      if (assigneeId && assigneeId !== job.assigneeId) {
        await ensureCleanerPropertyAssignment(ctx, job.propertyId, assigneeId);
      }

      const { scheduledStart: nextScheduledStart, scheduledEnd: nextScheduledEnd } =
        shiftWindowToWorkDate(update.workDate, timezone, job.scheduledStart, job.scheduledEnd);

      const nextProviderWorkOrder = job.providerWorkOrder
        ? {
            ...job.providerWorkOrder,
            revision: (job.providerWorkOrder.revision ?? 1) + 1,
          }
        : undefined;

      await ctx.db.patch(job._id, {
        scheduledStart: nextScheduledStart,
        scheduledEnd: nextScheduledEnd,
        ...rememberPlanSlot(job, nextScheduledStart),
        ...(assigneeId ? { assigneeId } : {}),
        ...(nextProviderWorkOrder ? { providerWorkOrder: nextProviderWorkOrder } : {}),
      });

      await ctx.db.insert('jobEvents', {
        jobId: job._id,
        actorId,
        createdAt: decision.reviewedAt,
        eventType: 'JOB_RESCHEDULED',
        metadata: JSON.stringify({
          previousScheduledStart: job.scheduledStart,
          nextScheduledStart,
          previousScheduledEnd: job.scheduledEnd,
          nextScheduledEnd,
          updateId,
          mailboxId: update.mailboxId,
          deliveryId: update.deliveryId,
        }),
      });

      await ctx.db.patch(updateId, { state: 'approved', ...decision });

      const updatedJob = await ctx.db.get(job._id);
      if (updatedJob) {
        const freshExpectedState = await snapshot(ctx, updatedJob, timezone);
        const siblingUpdates = await ctx.db
          .query('workOrderUpdates')
          .withIndex('by_job', index => index.eq('jobId', job._id))
          .collect();
        for (const sibling of siblingUpdates) {
          if (
            sibling._id !== updateId &&
            sibling.state === 'pending' &&
            sibling.action === 'schedule'
          ) {
            await ctx.db.patch(sibling._id, {
              workDate: update.workDate,
              expectedState: freshExpectedState,
            });
          }
        }
      }

      return 'approved' as const;
    }

    // Default / legacy action: 'cancel'
    const change = describeJobStatusChange(job.status, 'CANCELLED');
    await ctx.db.patch(job._id, change.patch);
    await ctx.db.insert('jobEvents', {
      jobId: job._id,
      actorId,
      createdAt: decision.reviewedAt,
      eventType: change.event.eventType,
      metadata: JSON.stringify({
        ...change.event.metadata,
        updateId,
        mailboxId: update.mailboxId,
        deliveryId: update.deliveryId,
      }),
    });
    await ctx.db.patch(updateId, { state: 'approved', ...decision });

    const siblingUpdates = await ctx.db
      .query('workOrderUpdates')
      .withIndex('by_job', index => index.eq('jobId', job._id))
      .collect();
    for (const sibling of siblingUpdates) {
      if (sibling._id !== updateId && sibling.state === 'pending') {
        await ctx.db.patch(sibling._id, { state: 'stale', ...decision });
      }
    }

    return 'approved' as const;
}

/* ───────────── Review resolution: dismiss, match to a job, or schedule ───────────── */

const MAX_RESOLVABLE_JOBS = 100;
const RESOLVABLE_LOOKBACK_MS = 60 * 24 * HOUR_MS;
const B2B_ARRIVAL_DEADLINE_HOUR = 16;

function isValidWorkDate(workDate: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(workDate);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function requireWorkDate(workDate: string | undefined): string {
  const value = workDate?.trim() ?? '';
  if (!isValidWorkDate(value)) throw new Error('Choose a valid date (YYYY-MM-DD).');
  return value;
}

async function loadReviewableUpdate(ctx: MutationCtx, updateId: Id<'workOrderUpdates'>) {
  const update = await ctx.db.get(updateId);
  if (!update) throw new Error('This work-order email no longer exists.');
  if (update.state !== 'review' && update.state !== 'stale') {
    const label = update.state === 'pending' ? 'awaiting a decision — approve it from its card instead'
      : update.state === 'approved' ? 'already applied' : 'already handled';
    throw new Error(`This email is ${label}. Only items that need review can be resolved here.`);
  }
  return update;
}

async function requireOpenProperty(ctx: QueryCtx | MutationCtx, propertyId: Id<'properties'>) {
  const property = await ctx.db.get(propertyId);
  if (!property || !property.isActive || property.isArchived) {
    throw new Error('Choose an active property — this one is inactive or archived.');
  }
  return property;
}

async function requireOpenJob(ctx: MutationCtx, jobId: Id<'jobs'>) {
  const job = await ctx.db.get(jobId);
  if (!job) throw new Error('That job no longer exists. Refresh and pick another.');
  if (job.status !== 'SCHEDULED') {
    throw new Error(`Only scheduled jobs can be changed here — this one is ${job.status.toLowerCase().replace('_', ' ')}.`);
  }
  if (job.linkedInspectionId) {
    throw new Error('This job already has a checklist started, so it can’t be changed from an email.');
  }
  const property = await requireOpenProperty(ctx, job.propertyId);
  return { job, property, timezone: property.timezone ?? DEFAULT_TIMEZONE };
}

export const dismiss = mutation({
  args: { updateId: v.id('workOrderUpdates') },
  handler: async (ctx, { updateId }) => {
    const actor = await requireAdmin(ctx);
    await loadReviewableUpdate(ctx, updateId);
    await ctx.db.patch(updateId, { state: 'ignored', reviewedBy: actor._id, reviewedAt: Date.now() });
    return { status: 'ignored' as const };
  },
});

export const listResolvableJobs = query({
  args: { propertyId: v.id('properties') },
  handler: async (ctx, { propertyId }) => {
    await requireAdmin(ctx);
    const property = await ctx.db.get(propertyId);
    if (!property || !property.isActive || property.isArchived) return [];
    const timezone = property.timezone ?? DEFAULT_TIMEZONE;
    const jobs = (await ctx.db
      .query('jobs')
      .withIndex('by_property_start', index =>
        index.eq('propertyId', propertyId).gte('scheduledStart', Date.now() - RESOLVABLE_LOOKBACK_MS),
      )
      .collect())
      .filter(job => job.status === 'SCHEDULED' && !job.linkedInspectionId)
      .sort((left, right) => left.scheduledStart - right.scheduledStart)
      .slice(0, MAX_RESOLVABLE_JOBS);
    const names = new Map<Id<'users'>, string | undefined>();
    const nameOf = async (userId: Id<'users'>) => {
      if (!names.has(userId)) names.set(userId, (await ctx.db.get(userId))?.name);
      return names.get(userId);
    };
    return Promise.all(jobs.map(async job => ({
      _id: job._id,
      scheduledStart: job.scheduledStart,
      scheduledEnd: job.scheduledEnd,
      workDate: formatWorkDate(job.scheduledStart, timezone),
      timezone,
      jobType: job.jobType,
      assigneeName: job.assigneeId ? await nameOf(job.assigneeId) : undefined,
      additionalAssigneeNames: (await Promise.all((job.additionalAssigneeIds ?? []).map(nameOf)))
        .filter((name): name is string => Boolean(name)),
      isBackToBack: job.isBackToBack === true,
      providerJobId: job.providerWorkOrder?.providerJobId,
    })));
  },
});

export const resolveReview = mutation({
  args: {
    updateId: v.id('workOrderUpdates'),
    mode: v.union(v.literal('schedule'), v.literal('reschedule'), v.literal('cancel')),
    propertyId: v.optional(v.id('properties')),
    jobId: v.optional(v.id('jobs')),
    workDate: v.optional(v.string()),
    assigneeId: v.optional(v.id('users')),
    isBackToBack: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const actor = await requireAdmin(ctx);
    const update = await loadReviewableUpdate(ctx, args.updateId);
    const now = Date.now();
    const decision = { state: 'approved' as const, reviewedBy: actor._id, reviewedAt: now };
    const source = { updateId: args.updateId, mailboxId: update.mailboxId, deliveryId: update.deliveryId };

    if (args.mode === 'schedule') {
      if (!args.propertyId) throw new Error('Choose a property to schedule the clean.');
      const workDate = requireWorkDate(args.workDate);
      const property = await requireOpenProperty(ctx, args.propertyId);
      const timezone = property.timezone ?? DEFAULT_TIMEZONE;
      let assignee: Doc<'users'> | null;
      if (args.assigneeId) {
        assignee = await ctx.db.get(args.assigneeId);
        if (!assignee || !assignee.isActive || assignee.role !== 'CLEANER') {
          throw new Error('Selected assignee must be an active cleaner.');
        }
        await ensureCleanerPropertyAssignment(ctx, property._id, assignee._id);
      } else {
        assignee = await resolveVictoriaAssignee(ctx, property._id);
      }
      const { scheduledStart, scheduledEnd } = buildPropertyLocalWindow(workDate, timezone, 10, 3);
      const isBackToBack = args.isBackToBack === true;
      const jobId = await ctx.db.insert('jobs', {
        propertyId: property._id,
        jobType: 'CLEANING',
        scheduledStart,
        scheduledEnd,
        ...(assignee ? { assigneeId: assignee._id } : {}),
        status: 'SCHEDULED',
        priority: 'HIGH',
        intakeSource: 'EMAIL',
        ...(property.clientLabel ? { clientLabel: property.clientLabel } : {}),
        ...(isBackToBack
          ? {
              isBackToBack: true,
              arrivalDeadline: buildPropertyLocalWindow(workDate, timezone, B2B_ARRIVAL_DEADLINE_HOUR).scheduledStart,
            }
          : {}),
        createdById: actor._id,
      });
      await ctx.db.insert('jobEvents', {
        jobId,
        actorId: actor._id,
        eventType: 'JOB_CREATED',
        metadata: JSON.stringify({ source: 'work_order_review_resolution', ...source, isBackToBack }),
        createdAt: now,
      });
      await ctx.db.patch(args.updateId, { ...decision, action: 'schedule', propertyId: property._id, jobId, workDate });
      return { status: 'approved' as const, action: 'schedule' as const, jobId };
    }

    if (!args.jobId) throw new Error('Choose the scheduled job this email refers to.');
    const { job, timezone } = await requireOpenJob(ctx, args.jobId);
    const previousWorkDate = formatWorkDate(job.scheduledStart, timezone);

    if (args.mode === 'reschedule') {
      const workDate = requireWorkDate(args.workDate);
      const { scheduledStart, scheduledEnd } =
        shiftWindowToWorkDate(workDate, timezone, job.scheduledStart, job.scheduledEnd);
      const arrivalDeadline = job.isBackToBack && job.jobType === 'CLEANING'
        ? buildPropertyLocalWindow(workDate, timezone, B2B_ARRIVAL_DEADLINE_HOUR).scheduledStart
        : undefined;
      // Crew (assigneeId + additionalAssigneeIds) is deliberately left untouched.
      await ctx.db.patch(job._id, {
        scheduledStart,
        scheduledEnd,
        ...rememberPlanSlot(job, scheduledStart),
        ...(arrivalDeadline !== undefined ? { arrivalDeadline } : {}),
        ...(job.providerWorkOrder
          ? { providerWorkOrder: { ...job.providerWorkOrder, revision: (job.providerWorkOrder.revision ?? 1) + 1 } }
          : {}),
      });
      await ctx.db.insert('jobEvents', {
        jobId: job._id,
        actorId: actor._id,
        createdAt: now,
        eventType: 'JOB_RESCHEDULED',
        metadata: JSON.stringify({
          previousScheduledStart: job.scheduledStart,
          nextScheduledStart: scheduledStart,
          previousScheduledEnd: job.scheduledEnd,
          nextScheduledEnd: scheduledEnd,
          ...(arrivalDeadline !== undefined ? { previousArrivalDeadline: job.arrivalDeadline ?? null, nextArrivalDeadline: arrivalDeadline } : {}),
          source: 'work_order_review_resolution',
          ...source,
        }),
      });
      const updatedJob = await ctx.db.get(job._id);
      if (updatedJob) {
        const freshExpectedState = await snapshot(ctx, updatedJob, timezone);
        const siblings = await ctx.db
          .query('workOrderUpdates')
          .withIndex('by_job', index => index.eq('jobId', job._id))
          .collect();
        for (const sibling of siblings) {
          if (sibling._id !== args.updateId && sibling.state === 'pending' && sibling.action === 'schedule') {
            await ctx.db.patch(sibling._id, { workDate, expectedState: freshExpectedState });
          }
        }
      }
      await ctx.db.patch(args.updateId, {
        ...decision, action: 'reschedule', propertyId: job.propertyId, jobId: job._id, previousWorkDate, workDate,
      });
      return { status: 'approved' as const, action: 'reschedule' as const, jobId: job._id, previousWorkDate };
    }

    const change = describeJobStatusChange(job.status, 'CANCELLED');
    await ctx.db.patch(job._id, change.patch);
    await ctx.db.insert('jobEvents', {
      jobId: job._id,
      actorId: actor._id,
      createdAt: now,
      eventType: change.event.eventType,
      metadata: JSON.stringify({ ...change.event.metadata, source: 'work_order_review_resolution', ...source }),
    });
    const siblings = await ctx.db
      .query('workOrderUpdates')
      .withIndex('by_job', index => index.eq('jobId', job._id))
      .collect();
    for (const sibling of siblings) {
      if (sibling._id !== args.updateId && sibling.state === 'pending') {
        await ctx.db.patch(sibling._id, { state: 'stale', reviewedBy: actor._id, reviewedAt: now });
      }
    }
    await ctx.db.patch(args.updateId, {
      ...decision, action: 'cancel', propertyId: job.propertyId, jobId: job._id, workDate: previousWorkDate,
    });
    return { status: 'approved' as const, action: 'cancel' as const, jobId: job._id };
  },
});

export const gmailStatus = query({
  args: {},
  handler: async ctx => {
    await requireAdmin(ctx);
    const victoria = await findVictoriaCleaner(ctx);
    return {
      configured: Boolean(
        process.env.GMAIL_CLIENT_ID &&
          process.env.GMAIL_CLIENT_SECRET &&
          process.env.GMAIL_REFRESH_TOKEN,
      ),
      mailboxLabel: 'Great Ocean Gmail · Breezeway & Track',
      defaultAssigneeName: victoria?.name ?? 'Victoria',
    };
  },
});

function maskEmail(email?: string): string | null {
  const parts = email?.split('@');
  return parts?.length === 2 && parts[0] && parts[1] ? `${Array.from(parts[0])[0]}***@${parts[1]}` : null;
}

export const mailboxesStatus = query({
  args: {},
  handler: async ctx => {
    await requireAdmin(ctx);
    const victoria = await findVictoriaCleaner(ctx);
    return {
      defaultAssigneeName: victoria?.name ?? 'Victoria',
      gmail: {
        configured: Boolean(process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN),
        mailboxId: 'great-ocean-gmail' as const,
        label: 'Great Ocean Gmail',
        detail: 'OAuth 2.0 · Breezeway & Track',
      },
      privateEmail: {
        configured: Boolean(process.env.PRIVATE_EMAIL_USER?.trim() && process.env.PRIVATE_EMAIL_PASSWORD),
        mailboxId: 'private-email' as const,
        label: 'Business Private Email',
        imapHost: process.env.PRIVATE_EMAIL_IMAP_HOST?.trim() || 'mail.privateemail.com',
        imapPort: Number(process.env.PRIVATE_EMAIL_IMAP_PORT?.trim() || '993'),
        encryption: 'SSL' as const,
        smtpHost: process.env.PRIVATE_EMAIL_SMTP_HOST?.trim() || 'mail.privateemail.com',
        smtpPort: Number(process.env.PRIVATE_EMAIL_SMTP_PORT?.trim() || '465'),
        accountHint: maskEmail(process.env.PRIVATE_EMAIL_USER?.trim()),
      },
      resend: {
        ...getResendConfiguration(),
        webhookConfigured: Boolean(process.env.RESEND_WEBHOOK_SECRET?.trim()),
      },
    };
  },
});

function decodeBase64Url(data?: string): string {
  if (!data) return '';
  const base64 = data.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

type GmailPayloadPart = {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPayloadPart[];
};

function extractGmailBody(payload?: GmailPayloadPart): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  if (Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      if (part.mimeType === 'text/plain' && part.body?.data) {
        return decodeBase64Url(part.body.data);
      }
    }
    for (const part of payload.parts) {
      const nested = extractGmailBody(part);
      if (nested) return nested;
    }
  }
  if (payload.body?.data) {
    return decodeBase64Url(payload.body.data)
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return '';
}

export const syncGmail = action({
  args: {},
  handler: async (ctx) => syncGmailForActor(ctx, await activeAdminId(ctx)),
});

export const syncGmailInternal = internalAction({
  args: { actorId: v.id('users') },
  handler: async (ctx, { actorId }) => {
    await ctx.runQuery(internal.dazzleTools.checkActor, { actorId });
    return syncGmailForActor(ctx, actorId);
  },
});

async function syncGmailForActor(ctx: ActionCtx, actorId: Id<'users'>): Promise<{
    ok: boolean;
    configured: boolean;
    imported: number;
    message: string;
  }> {
    const clientId = process.env.GMAIL_CLIENT_ID?.trim();
    const clientSecret = process.env.GMAIL_CLIENT_SECRET?.trim();
    const refreshToken = process.env.GMAIL_REFRESH_TOKEN?.trim();

    if (!clientId || !clientSecret || !refreshToken) {
      return {
        ok: false,
        configured: false,
        imported: 0,
        message:
          'Gmail API OAuth env vars (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN) are not set on this deployment yet. Use Paste Email or Quick Test Emails below.',
      };
    }

    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }).toString(),
    });

    if (!tokenResponse.ok) {
      return {
        ok: false,
        configured: true,
        imported: 0,
        message: `Gmail OAuth token refresh failed (${tokenResponse.status}).`,
      };
    }

    const tokenPayload = (await tokenResponse.json()) as { access_token?: string };
    const accessToken = tokenPayload.access_token;
    if (!accessToken) {
      return {
        ok: false,
        configured: true,
        imported: 0,
        message: 'Gmail OAuth token response did not include an access token.',
      };
    }

    const searchQuery =
      'is:unread (breezeway OR track OR "work order" OR "departure clean" OR "turnover")';
    const listUrl = `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(searchQuery)}&maxResults=20`;
    const listResponse = await fetch(listUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!listResponse.ok) {
      return {
        ok: false,
        configured: true,
        imported: 0,
        message: `Gmail message search failed (${listResponse.status}).`,
      };
    }

    const listData = (await listResponse.json()) as {
      messages?: Array<{ id: string }>;
    };
    const messages = listData.messages ?? [];
    let imported = 0;

    for (const item of messages) {
      const msgResponse = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(item.id)}?format=full`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (!msgResponse.ok) continue;

      const msgData = (await msgResponse.json()) as {
        id: string;
        snippet?: string;
        payload?: GmailPayloadPart & {
          headers?: Array<{ name?: string; value?: string }>;
        };
      };

      const headers = msgData.payload?.headers ?? [];
      const findHeader = (name: string) =>
        headers.find(h => h.name?.toLowerCase() === name.toLowerCase())?.value ?? '';

      const messageIdHeader = findHeader('Message-ID') || msgData.id;
      const subject = findHeader('Subject');
      const bodyText = extractGmailBody(msgData.payload) || msgData.snippet || '';
      const combinedMessage = [subject, bodyText].filter(Boolean).join('\n').slice(0, MAX_EMAIL_MESSAGE_LENGTH);

      if (!combinedMessage.trim()) continue;

      const recorded = await ctx.runMutation(internal.workOrderUpdates.recordRequestInternal, {
        actorId,
        mailboxId: 'great-ocean-gmail',
        deliveryId: messageIdHeader,
        message: combinedMessage,
      });
      if (recorded.imported) imported += 1;
    }

    return {
      ok: true,
      configured: true,
      imported,
      message:
        imported > 0
          ? `Synced ${imported} unread Great Ocean Gmail message${imported === 1 ? '' : 's'}.`
          : 'No unread Breezeway or Track messages found in Great Ocean Gmail.',
    };
}

export const seedLocalExample = internalMutation({
  args: { adminId: v.id('users') },
  handler: async (ctx, { adminId }) => {
    const site = process.env.CONVEX_SITE_URL ?? '';
    if (
      !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(site) ||
      process.env.DAZZLE_HQ_FIXTURES !== '1'
    ) {
      throw new Error('Fixtures require an explicitly enabled loopback backend.');
    }
    const admin = await ctx.db.get(adminId);
    if (!admin?.isActive || admin.role !== 'ADMIN' || !admin.email.endsWith('.invalid')) {
      throw new Error('Select an active synthetic admin.');
    }
    const sample = fixtureDeliveries[0];
    const existing = await ctx.db
      .query('workOrderUpdates')
      .withIndex('by_delivery', index =>
        index.eq('mailboxId', sample.mailboxId).eq('deliveryId', sample.deliveryId),
      )
      .unique();
    if (existing) return existing._id;
    const propertyId = await ctx.db.insert('properties', {
      name: 'Unit 507 · Sample',
      address: 'Synthetic property',
      clientLabel: 'Great Ocean · Sample',
      propertyType: 'RESIDENTIAL',
      timezone: DEFAULT_TIMEZONE,
      isActive: true,
    });
    const candidates: Doc<'jobs'>[] = [];
    for (const day of [6, 8]) {
      const scheduledStart = Date.UTC(2026, 11, day, 14);
      const id = await ctx.db.insert('jobs', {
        propertyId,
        jobType: 'CLEANING',
        status: 'SCHEDULED',
        scheduledStart,
        scheduledEnd: scheduledStart + 7200000,
        createdById: adminId,
        providerWorkOrder: {
          provider: 'track',
          clientId: 'great-ocean',
          propertyKey: 'go-507',
          unit: '507',
          providerJobId: `go-wo-${day}`,
          revision: 1,
        },
      });
      const job = await ctx.db.get(id);
      if (!job) throw new Error('Sample job could not be created.');
      candidates.push(job);
    }
    for (const delivery of fixtureDeliveries.slice(1)) {
      await proposeFromDelivery(ctx, delivery, candidates, adminId);
    }
    return await proposeFromDelivery(ctx, sample, candidates, adminId);
  },
});
