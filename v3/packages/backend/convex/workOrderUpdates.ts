import { v } from 'convex/values';
import { internalMutation, mutation, query, type MutationCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { requireAdmin } from './lib/permissions';
import { describeJobStatusChange } from './lib/jobStatusChange';
import { fixtureDeliveries, matchDelivery } from '../../shared/src/workOrderIntake.mjs';

async function snapshot(ctx: MutationCtx, job: Doc<'jobs'>, timezone: string) {
  const event = await ctx.db.query('jobEvents').withIndex('by_job', index => index.eq('jobId', job._id)).order('desc').first();
  return JSON.stringify([job.propertyId, job.providerWorkOrder, job.jobType, job.servicePlanId, job.status,
    job.scheduledStart, job.scheduledEnd, job.assigneeId, job.additionalAssigneeIds, job.linkedInspectionId,
    job.isBackToBack, job.arrivalDeadline, job.priority, timezone, event?._id]);
}

async function proposeFromDelivery(ctx: MutationCtx, delivery: typeof fixtureDeliveries[number], candidates: Doc<'jobs'>[], actorId: Id<'users'>) {
  const previous = await ctx.db.query('workOrderUpdates').withIndex('by_delivery', index =>
    index.eq('mailboxId', delivery.mailboxId).eq('deliveryId', delivery.deliveryId)).unique();
  if (previous) return previous._id;
  const records = await Promise.all(candidates.map(async job => {
    const property = await ctx.db.get(job.propertyId);
    const source = job.providerWorkOrder;
    if (!source || !property?.isActive || property.isArchived || job.linkedInspectionId) return null;
    const timezone = property.timezone ?? 'America/New_York';
    const workDate = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(job.scheduledStart);
    return { job, timezone, facts: { ...source, id: job._id, propertyId: source.propertyKey, version: source.revision,
      providerJobVersion: source.revision, workDate, status: job.status, kind: job.jobType === 'INSPECTION' ? 'inspection' : 'workOrder' } };
  }));
  const match = matchDelivery(delivery, records.flatMap(row => row ? [row.facts] : []));
  const target = records.find(row => row && row.job._id === match.proposal?.jobId);
  return await ctx.db.insert('workOrderUpdates', {
    mailboxId: match.mailboxId, deliveryId: match.deliveryId, summary: match.summary,
    ...(target && match.proposal ? { state: 'pending' as const, jobId: target.job._id, unit: target.facts.unit,
      workDate: match.proposal.workDate, proposedBy: actorId, expectedState: await snapshot(ctx, target.job, target.timezone) }
      : { state: match.disposition === 'ignored' ? 'ignored' as const : 'review' as const }),
  });
}

export const recordRequest = mutation({
  args: { mailboxId: v.union(v.literal('great-ocean-gmail'), v.literal('namecheap-mail')), deliveryId: v.string(), providerJobId: v.string(), message: v.string() },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const providerJobId = args.providerJobId.trim().toLowerCase();
    const deliveryId = args.deliveryId.trim();
    if (!/^[a-z0-9][\w.:-]{0,99}$/i.test(deliveryId) || (providerJobId && !/^[a-z0-9][\w.-]{0,63}$/.test(providerJobId)) || !args.message.trim() || args.message.length > 4000) throw new Error('Enter a valid message reference and a short work-order notice.');
    const candidates = providerJobId ? await ctx.db.query('jobs').withIndex('by_provider_order', index => index.eq('providerWorkOrder.providerJobId', providerJobId)).take(21) : [];
    const delivery = { mailboxId: args.mailboxId, deliveryId, body: args.message, metadata: providerJobId ? { providerJobId } : {} };
    return proposeFromDelivery(ctx, delivery, candidates.length > 20 ? [] : candidates, admin._id);
  },
});

export const list = query({
  args: { view: v.union(v.literal('today'), v.literal('inbox'), v.literal('pending'), v.literal('history')), jobId: v.optional(v.id('jobs')) },
  handler: async (ctx, { view, jobId }) => {
    await requireAdmin(ctx);
    const updates = ctx.db.query('workOrderUpdates');
    const rows = jobId ? await updates.withIndex('by_job', index => index.eq('jobId', jobId)).order('desc').take(50) : view === 'today'
      ? (await Promise.all((['pending', 'review'] as const).map(state => ctx.db.query('workOrderUpdates').withIndex('by_state', index => index.eq('state', state)).order('desc').take(10)))).flat()
      : view === 'pending' ? await updates.withIndex('by_state', index => index.eq('state', 'pending')).order('desc').take(50) : view === 'history'
        ? await updates.withIndex('by_reviewed', index => index.gt('reviewedAt', 0)).order('desc').take(50)
        : await updates.order('desc').take(50);
    return Promise.all(rows.map(async row => {
      const job = row.jobId ? await ctx.db.get(row.jobId) : null;
      const [property, assignee, reviewer] = await Promise.all([
        job ? ctx.db.get(job.propertyId) : null,
        job?.assigneeId ? ctx.db.get(job.assigneeId) : null,
        row.reviewedBy ? ctx.db.get(row.reviewedBy) : null,
      ]);
      return { id: row._id, state: row.state, summary: row.summary, unit: row.unit,
        jobId: job?._id, workDate: row.workDate, mailboxId: row.mailboxId, deliveryId: row.deliveryId,
        receivedAt: row._creationTime, reviewedAt: row.reviewedAt, reviewer: reviewer?.name,
        schedule: job ? { property: property?.name, start: job.scheduledStart, status: job.status,
          timezone: property?.timezone ?? 'America/New_York', assignee: assignee?.name } : null,
      };
    }));
  },
});

export const approve = mutation({
  args: { updateId: v.id('workOrderUpdates') },
  handler: async (ctx, { updateId }) => {
    const actor = await requireAdmin(ctx);
    const update = await ctx.db.get(updateId);
    if (!update || update.state !== 'pending' || !update.jobId) throw new Error('This update is no longer awaiting approval.');
    const job = await ctx.db.get(update.jobId);
    const property = job && await ctx.db.get(job.propertyId);
    const decision = { reviewedAt: Date.now(), reviewedBy: actor._id };
    if (!job || !property?.isActive || property.isArchived || job.linkedInspectionId || job.status !== 'SCHEDULED' ||
        update.expectedState !== await snapshot(ctx, job, property.timezone ?? 'America/New_York')) {
      await ctx.db.patch(updateId, { state: 'stale', ...decision });
      return 'stale' as const;
    }
    const change = describeJobStatusChange(job.status, 'CANCELLED');
    await ctx.db.patch(job._id, change.patch);
    await ctx.db.insert('jobEvents', { jobId: job._id, actorId: actor._id, createdAt: decision.reviewedAt,
      eventType: change.event.eventType, metadata: JSON.stringify({ ...change.event.metadata, updateId, mailboxId: update.mailboxId, deliveryId: update.deliveryId }) });
    await ctx.db.patch(updateId, { state: 'approved', ...decision });
    return 'approved' as const;
  },
});

export const seedLocalExample = internalMutation({
  args: { adminId: v.id('users') },
  handler: async (ctx, { adminId }) => {
    const site = process.env.CONVEX_SITE_URL ?? '';
    if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(site) || process.env.DAZZLE_HQ_FIXTURES !== '1') throw new Error('Fixtures require an explicitly enabled loopback backend.');
    const admin = await ctx.db.get(adminId);
    if (!admin?.isActive || admin.role !== 'ADMIN' || !admin.email.endsWith('.invalid')) throw new Error('Select an active synthetic admin.');
    const sample = fixtureDeliveries[0];
    const existing = await ctx.db.query('workOrderUpdates').withIndex('by_delivery', index => index.eq('mailboxId', sample.mailboxId).eq('deliveryId', sample.deliveryId)).unique();
    if (existing) return existing._id;
    const propertyId = await ctx.db.insert('properties', { name: 'Unit 507 · Sample', address: 'Synthetic property', clientLabel: 'Great Ocean · Sample', propertyType: 'RESIDENTIAL', timezone: 'America/New_York', isActive: true });
    const candidates: Doc<'jobs'>[] = [];
    for (const day of [6, 8]) {
      const scheduledStart = Date.UTC(2026, 11, day, 14);
      const id = await ctx.db.insert('jobs', { propertyId, jobType: 'CLEANING', status: 'SCHEDULED', scheduledStart, scheduledEnd: scheduledStart + 7200000, createdById: adminId,
        providerWorkOrder: { provider: 'track', clientId: 'great-ocean', propertyKey: 'go-507', unit: '507', providerJobId: `go-wo-${day}`, revision: 1 } });
      const job = await ctx.db.get(id);
      if (!job) throw new Error('Sample job could not be created.');
      candidates.push(job);
    }
    for (const delivery of fixtureDeliveries.slice(1)) await proposeFromDelivery(ctx, delivery, candidates, adminId);
    return await proposeFromDelivery(ctx, sample, candidates, adminId);
  },
});
