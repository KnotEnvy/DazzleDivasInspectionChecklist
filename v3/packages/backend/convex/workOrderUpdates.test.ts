/**
 * Synthetic integration test for the real v3 `workOrderUpdates` & `jobs` Convex handlers
 * (recordRequest / approve / list / gmailStatus / syncGmail / seedLocalExample /
 *  listAdminDispatch / listByProperty / getById), not the staging adapter.
 *
 * Scope and limitations (read before trusting a green run):
 * - No Convex backend runs here. Handlers are invoked through the registered
 *   function's `_handler` with an in-memory fake `ctx.db` + `ctx.auth` defined below.
 * - The fake db supports only what these handlers use (get/insert/patch,
 *   query().withIndex().order().first/unique/take/collect). It does NOT enforce
 *   schema validators, index definitions, argument validators, OCC conflicts, or
 *   Convex's exact index sort order. Mutations roll back on throw to mimic
 *   transactional behaviour.
 * - Auth goes through the real `requireAdmin` -> `getAuthUserId` path with a fake
 *   identity whose subject is `<userId>|<sessionId>`.
 * - All data is synthetic (`*.invalid` / `*.test` emails, fixture deliveries from
 *   `@dazzle/shared` workOrderIntake). No secrets, network, or deploy.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { syncPrivateEmail } from './privateEmailSync';
import {
  approve,
  buildPropertyLocalWindow,
  gmailStatus,
  mailboxesStatus,
  list,
  recordRequest,
  recordRequestInternal,
  seedLocalExample,
  syncGmail,
} from './workOrderUpdates';
import { getById, listAdminDispatch, listByProperty } from './jobs';
import { fixtureDeliveries, normalizeDeliveryId } from '../../shared/src/workOrderIntake.mjs';

type Row = Record<string, unknown> & { _id: string; _creationTime: number };
type Cond = { path: string; op: 'eq' | 'gt' | 'gte' | 'lt' | 'lte'; value: unknown };

const clone = <T,>(value: T): T => structuredClone(value);
const readPath = (row: Row, path: string) =>
  path.split('.').reduce<unknown>((value, key) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined), row);
const compare = (a: unknown, b: unknown) => {
  if (a === b) return 0;
  if (a === undefined) return -1;
  if (b === undefined) return 1;
  return (a as number | string) < (b as number | string) ? -1 : 1;
};

class FakeQuery {
  private conds: Cond[] = [];
  private direction: 'asc' | 'desc' = 'asc';
  private readonly rows: Row[];
  constructor(rows: Row[]) { this.rows = rows; }
  withIndex(_name: string, build?: (q: unknown) => unknown) {
    const builder = {} as Record<Cond['op'], (path: string, value: unknown) => unknown>;
    for (const op of ['eq', 'gt', 'gte', 'lt', 'lte'] as const) {
      builder[op] = (path, value) => { this.conds.push({ path, op, value }); return builder; };
    }
    build?.(builder);
    return this;
  }
  order(direction: 'asc' | 'desc') { this.direction = direction; return this; }
  private results() {
    const matches = this.rows.filter(row => this.conds.every(({ path, op, value }) => {
      const actual = readPath(row, path);
      if (op === 'eq') return compare(actual, value) === 0;
      if (actual === undefined) return false;
      const c = compare(actual, value);
      return op === 'gt' ? c > 0 : op === 'gte' ? c >= 0 : op === 'lt' ? c < 0 : c <= 0;
    }));
    const keys = [...new Set(this.conds.map(cond => cond.path)), '_creationTime'];
    matches.sort((a, b) => {
      for (const key of keys) { const c = compare(readPath(a, key), readPath(b, key)); if (c) return c; }
      return 0;
    });
    if (this.direction === 'desc') matches.reverse();
    return matches.map(clone);
  }
  async collect() { return this.results(); }
  async take(n: number) { return this.results().slice(0, n); }
  async first() { return this.results()[0] ?? null; }
  async unique() {
    const rows = this.results();
    if (rows.length > 1) throw new Error('unique() matched more than one document');
    return rows[0] ?? null;
  }
}

class FakeDb {
  tables = new Map<string, Map<string, Row>>();
  private seq = 0;
  private table(name: string) {
    if (!this.tables.has(name)) this.tables.set(name, new Map());
    return this.tables.get(name)!;
  }
  rows(table: string) { return [...this.table(table).values()].map(clone); }
  async insert(table: string, doc: Record<string, unknown>) {
    if ('_id' in doc || '_creationTime' in doc) throw new Error('system fields are read-only');
    const _id = `${table}:${++this.seq}`;
    const row = clone(Object.fromEntries(Object.entries(doc).filter(([, value]) => value !== undefined))) as Row;
    row._id = _id;
    row._creationTime = Date.UTC(2026, 11, 4, 14) + this.seq;
    this.table(table).set(_id, row);
    return _id;
  }
  async get(id: string) {
    const row = this.table(id.slice(0, id.lastIndexOf(':'))).get(id);
    return row ? clone(row) : null;
  }
  async patch(id: string, fields: Record<string, unknown>) {
    const row = this.table(id.slice(0, id.lastIndexOf(':'))).get(id);
    if (!row) throw new Error(`patch on missing document ${id}`);
    for (const [key, value] of Object.entries(clone(fields))) {
      if (key === '_id' || key === '_creationTime') throw new Error('system fields are read-only');
      if (value === undefined) delete row[key]; else row[key] = value;
    }
  }
  query(table: string) { return new FakeQuery([...this.table(table).values()]); }
  snapshot() { return clone(this.tables); }
  restore(state: Map<string, Map<string, Row>>) { this.tables = state; }
  dump() { return JSON.stringify([...this.tables].map(([name, rows]) => [name, [...rows.values()]])); }
}

let db: FakeDb;

async function call<T = any>(fn: unknown, userId: string | null, args: Record<string, unknown>): Promise<T> {
  const handler = (fn as { _handler?: (ctx: unknown, args: unknown) => Promise<T> })._handler;
  if (typeof handler !== 'function') throw new Error('registered Convex function exposes no _handler');
  const ctx = {
    db,
    auth: {
      getUserIdentity: async () => userId
        ? { subject: `${userId}|synthetic-session`, issuer: 'https://synthetic.invalid', tokenIdentifier: `synthetic|${userId}` }
        : null,
    },
    runQuery: async (_ref: unknown, queryArgs: { userId?: string }) => {
      if (queryArgs?.userId) return await db.get(queryArgs.userId);
      return null;
    },
  };
  const before = db.snapshot();
  try {
    return await handler(ctx, args);
  } catch (error) {
    db.restore(before);
    throw error;
  }
}

const source = fixtureDeliveries[0];
const DEC6 = Date.UTC(2026, 11, 6, 14);
const DEC8 = Date.UTC(2026, 11, 8, 14);

let adminId: string;
let workerId: string;
let victoriaId: string;
let propertyId: string;
let atlanticPropId: string;
let dec6: string;
let dec8: string;

async function seed() {
  db = new FakeDb();
  adminId = await db.insert('users', { name: 'Synthetic Admin', email: 'admin@synthetic.invalid', role: 'ADMIN', isActive: true });
  workerId = await db.insert('users', { name: 'Synthetic Cleaner', email: 'cleaner@synthetic.invalid', role: 'CLEANER', isActive: true });
  victoriaId = await db.insert('users', { name: 'Victoria Morales', email: 'victoria@dazzledivas.test', role: 'CLEANER', isActive: true });
  propertyId = await db.insert('properties', { name: 'Unit 507 · Synthetic', address: 'Synthetic property', clientLabel: 'Great Ocean · Synthetic', propertyType: 'RESIDENTIAL', timezone: 'America/New_York', isActive: true });
  atlanticPropId = await db.insert('properties', { name: 'Atlantic Villa 101', address: '101 Atlantic Ave, New Smyrna Beach, FL', clientLabel: 'Great Ocean', propertyType: 'RESIDENTIAL', timezone: 'America/New_York', isActive: true });
  const job = (day: number, scheduledStart: number) => db.insert('jobs', {
    propertyId, jobType: 'CLEANING', status: 'SCHEDULED', scheduledStart, scheduledEnd: scheduledStart + 7_200_000, createdById: adminId,
    providerWorkOrder: { provider: 'track', clientId: 'great-ocean', propertyKey: 'go-507', unit: '507', providerJobId: `go-wo-${day}`, revision: 1 },
  });
  dec6 = await job(6, DEC6);
  dec8 = await job(8, DEC8);
}

const propose = (userId: string | null = adminId, overrides: Record<string, unknown> = {}) =>
  call<string>(recordRequest, userId, { mailboxId: source.mailboxId, deliveryId: source.deliveryId, providerJobId: 'go-wo-6', message: source.body, ...overrides });
const statusEvents = () => db.rows('jobEvents').filter(event => event.eventType === 'JOB_STATUS_UPDATED');

describe('workOrderUpdates native handlers (synthetic, in-memory ctx)', () => {
  beforeEach(seed);

  it('turns the Great Ocean source notice into one pending proposal for the Dec 6 job only', async () => {
    const jobsBefore = db.rows('jobs');
    const updateId = await propose(adminId, { providerJobId: ' GO-WO-6 ', deliveryId: ` ${source.deliveryId} ` });

    const rows = db.rows('workOrderUpdates');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      _id: updateId, state: 'pending', action: 'cancel', provider: 'track',
      mailboxId: 'great-ocean-gmail', deliveryId: source.deliveryId,
      jobId: dec6, propertyId, unit: '507', workDate: '2026-12-06', proposedBy: adminId,
    });
    expect(typeof rows[0].expectedState).toBe('string');
    expect(rows[0].summary).toContain('unit 507 on 2026-12-06');
    // A cancel proposal alone never touches the schedule or writes events.
    expect(db.rows('jobs')).toEqual(jobsBefore);
    expect(db.rows('jobEvents')).toEqual([]);
    // The raw synthetic secret in the notice body is never persisted.
    expect(db.dump()).not.toContain('SYNTHETIC-RAW-DOOR-CODE-4821');
  });

  it('approval cancels Dec 6, leaves Dec 8 unchanged, removes Dec 6 from admin dispatch & property list, and writes one audit event', async () => {
    const windowFrom = Date.UTC(2026, 11, 5, 0);
    const windowTo = Date.UTC(2026, 11, 10, 0);
    const beforeDispatch = await call<any[]>(listAdminDispatch, adminId, { from: windowFrom, to: windowTo });
    expect(beforeDispatch.map(j => j._id)).toEqual([dec6, dec8]);

    const updateId = await propose();
    const [dec6Before, dec8Before] = [await db.get(dec6), await db.get(dec8)];

    await expect(call(approve, adminId, { updateId })).resolves.toBe('approved');

    expect(await db.get(dec6)).toEqual({ ...dec6Before, status: 'CANCELLED' });
    expect(await db.get(dec8)).toEqual(dec8Before);
    const update = await db.get(updateId);
    expect(update).toMatchObject({ state: 'approved', reviewedBy: adminId });
    expect(typeof update?.reviewedAt).toBe('number');

    // Cancelled job is removed from default dispatch and property schedule views while Dec 8 stays visible.
    const afterDispatch = await call<any[]>(listAdminDispatch, adminId, { from: windowFrom, to: windowTo });
    expect(afterDispatch.map(j => j._id)).toEqual([dec8]);
    const afterDispatchAll = await call<any[]>(listAdminDispatch, adminId, { from: windowFrom, to: windowTo, includeCancelled: true });
    expect(afterDispatchAll.map(j => j._id)).toEqual([dec6, dec8]);

    const afterByProperty = await call<any[]>(listByProperty, adminId, { propertyId, from: windowFrom, to: windowTo });
    expect(afterByProperty.map(j => j._id)).toEqual([dec8]);
    const afterByPropertyAll = await call<any[]>(listByProperty, adminId, { propertyId, from: windowFrom, to: windowTo, includeCancelled: true });
    expect(afterByPropertyAll.map(j => j._id)).toEqual([dec6, dec8]);

    // Deep-link / history lookup via getById still returns the cancelled job.
    const cancelledDetail = await call<any>(getById, adminId, { jobId: dec6 });
    expect(cancelledDetail).toMatchObject({ _id: dec6, status: 'CANCELLED' });

    const events = db.rows('jobEvents');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ jobId: dec6, actorId: adminId, eventType: 'JOB_STATUS_UPDATED', createdAt: update?.reviewedAt });
    expect(JSON.parse(events[0].metadata as string)).toEqual({
      previousStatus: 'SCHEDULED', nextStatus: 'CANCELLED', updateId, mailboxId: source.mailboxId, deliveryId: source.deliveryId,
    });

    const history = await call<any[]>(list, adminId, { view: 'history' });
    expect(history).toEqual([expect.objectContaining({
      id: updateId, state: 'approved', action: 'cancel', provider: 'track',
      jobId: dec6, propertyId, workDate: '2026-12-06', reviewer: 'Synthetic Admin',
      schedule: expect.objectContaining({ status: 'CANCELLED', start: DEC6, timezone: 'America/New_York' }),
    })]);
    expect(await call<any[]>(list, adminId, { view: 'pending' })).toEqual([]);
  });

  it('treats repeated delivery as idempotent before and after approval', async () => {
    const first = await propose();
    expect(await propose(adminId, { message: 'Work Order go-wo-6 for Unit 507 on 2026-12-08 cancelled.' })).toBe(first);
    expect(db.rows('workOrderUpdates')).toHaveLength(1);

    expect(await call(approve, adminId, { updateId: first })).toBe('approved');
    await expect(call(approve, adminId, { updateId: first })).rejects.toThrow('no longer awaiting approval');
    expect(await propose()).toBe(first);
    expect(db.rows('workOrderUpdates')).toHaveLength(1);
    expect(statusEvents()).toHaveLength(1);

    // A fresh delivery of the same cancellation after it applied is ignored, not re-proposed.
    const redelivered = await propose(adminId, { deliveryId: `${source.deliveryId}-resend` });
    expect(await db.get(redelivered)).toMatchObject({ state: 'ignored' });
    expect((await db.get(redelivered))?.jobId).toBeUndefined();
    expect(statusEvents()).toHaveLength(1);
    expect((await db.get(dec8))?.status).toBe('SCHEDULED');
  });

  it('auto-schedules Great Ocean Breezeway emails to Victoria with Gmail Message-ID normalization and allows admin reassignment', async () => {
    const rawMessageId = '<CAH+abc@mail.gmail.com>';
    const updateId = await call<string>(recordRequest, adminId, {
      mailboxId: 'great-ocean-gmail',
      deliveryId: rawMessageId,
      providerJobId: ' #BW 101-12 ',
      message:
        'Breezeway Task Assigned: Departure Clean for Atlantic Villa 101 on Dec 12, 2026 after guest departure. Task #BW 101-12. Guest: Jane Secret. Door code: 994411.',
    });

    const update = await db.get(updateId);
    expect(update).toMatchObject({
      state: 'pending',
      action: 'schedule',
      provider: 'breezeway',
      mailboxId: 'great-ocean-gmail',
      deliveryId: normalizeDeliveryId(rawMessageId),
      propertyId: atlanticPropId,
      unit: '101',
      workDate: '2026-12-12',
      proposedBy: adminId,
    });
    expect(update?.deliveryId).toBe('CAH-abc-mail.gmail.com');
    expect(typeof update?.jobId).toBe('string');

    // Never persist raw guest name or door code.
    expect(db.dump()).not.toContain('Jane Secret');
    expect(db.dump()).not.toContain('994411');

    // Job is immediately SCHEDULED and assigned to Victoria at 10:00 AM–1:00 PM America/New_York.
    const createdJob = await db.get(update!.jobId as string);
    const expectedWindow = buildPropertyLocalWindow('2026-12-12', 'America/New_York', 10, 3);
    expect(createdJob).toMatchObject({
      propertyId: atlanticPropId,
      jobType: 'CLEANING',
      status: 'SCHEDULED',
      assigneeId: victoriaId,
      intakeSource: 'EMAIL',
      priority: 'HIGH',
      clientLabel: 'Great Ocean',
      scheduledStart: expectedWindow.scheduledStart,
      scheduledEnd: expectedWindow.scheduledEnd,
      providerWorkOrder: {
        provider: 'breezeway',
        clientId: 'great-ocean',
        propertyKey: 'go-101',
        unit: '101',
        providerJobId: 'bw-101-12',
        revision: 1,
      },
    });

    // Victoria automatically gets an active CLEANER propertyAssignment.
    const victoriaAssignments = db
      .rows('propertyAssignments')
      .filter(a => a.propertyId === atlanticPropId && a.userId === victoriaId && a.assignmentRole === 'CLEANER' && a.isActive);
    expect(victoriaAssignments).toHaveLength(1);

    // JOB_CREATED audit event logged with autoAssignedToVictoria: true.
    const createdEvents = db.rows('jobEvents').filter(e => e.jobId === createdJob?._id && e.eventType === 'JOB_CREATED');
    expect(createdEvents).toHaveLength(1);
    expect(JSON.parse(createdEvents[0].metadata as string)).toMatchObject({
      source: 'work_order_email',
      mailboxId: 'great-ocean-gmail',
      deliveryId: 'CAH-abc-mail.gmail.com',
      provider: 'breezeway',
      autoAssignedToVictoria: true,
    });

    // Today view surfaces the pending schedule card with Victoria's assigneeId.
    const todayRows = await call<any[]>(list, adminId, { view: 'today' });
    expect(todayRows).toEqual([
      expect.objectContaining({
        id: updateId,
        state: 'pending',
        action: 'schedule',
        provider: 'breezeway',
        propertyId: atlanticPropId,
        jobId: createdJob?._id,
        workDate: '2026-12-12',
        schedule: expect.objectContaining({
          property: 'Atlantic Villa 101',
          assignee: 'Victoria Morales',
          assigneeId: victoriaId,
          status: 'SCHEDULED',
        }),
      }),
    ]);

    // Admin approves and reassigns from Victoria to Synthetic Cleaner.
    await expect(call(approve, adminId, { updateId, assigneeId: workerId })).resolves.toBe('approved');

    const reassignedJob = await db.get(createdJob!._id as string);
    expect(reassignedJob?.assigneeId).toBe(workerId);
    const workerAssignments = db
      .rows('propertyAssignments')
      .filter(a => a.propertyId === atlanticPropId && a.userId === workerId && a.assignmentRole === 'CLEANER' && a.isActive);
    expect(workerAssignments).toHaveLength(1);

    const assignedEvents = db.rows('jobEvents').filter(e => e.jobId === createdJob?._id && e.eventType === 'JOB_ASSIGNED');
    expect(assignedEvents).toHaveLength(1);
    expect(JSON.parse(assignedEvents[0].metadata as string)).toMatchObject({
      previousAssigneeId: victoriaId,
      nextAssigneeId: workerId,
      updateId,
    });
  });

  it('proposes and approves a Breezeway reschedule from Dec 12 to Dec 15, increments revision, logs JOB_RESCHEDULED, and keeps pending schedule card fresh', async () => {
    // 1. Schedule Atlantic Villa 101 on Dec 12, 2026 (leave schedule card pending).
    const scheduleUpdateId = await call<string>(recordRequest, adminId, {
      mailboxId: 'great-ocean-gmail',
      deliveryId: '<bw-sched-101@mail.gmail.com>',
      message: 'Breezeway Departure Clean scheduled for Atlantic Villa 101 on 2026-12-12. Task #BW-101-12.',
    });
    const scheduleUpdate = await db.get(scheduleUpdateId);
    const jobId = scheduleUpdate!.jobId as string;
    const jobBefore = await db.get(jobId);

    // 2. Second Breezeway email (with omitted deliveryId -> deterministic auto-hash) moves it from Dec 12 to Dec 15.
    const rescheduleMessage =
      'Breezeway Task Updated: Departure Clean for Atlantic Villa 101 (Task #BW-101-12) moved from Dec 12, 2026 to Dec 15, 2026.';
    const rescheduleUpdateId = await call<string>(recordRequest, adminId, {
      mailboxId: 'great-ocean-gmail',
      message: rescheduleMessage,
    });

    // Duplicate paste with omitted deliveryId deduplicates cleanly.
    expect(
      await call<string>(recordRequest, adminId, {
        mailboxId: 'great-ocean-gmail',
        message: rescheduleMessage,
      }),
    ).toBe(rescheduleUpdateId);

    const rescheduleUpdate = await db.get(rescheduleUpdateId);
    expect(rescheduleUpdate).toMatchObject({
      state: 'pending',
      action: 'reschedule',
      provider: 'breezeway',
      jobId,
      propertyId: atlanticPropId,
      previousWorkDate: '2026-12-12',
      workDate: '2026-12-15',
    });
    expect(String(rescheduleUpdate?.deliveryId)).toMatch(/^auto-[0-9a-f]{16}$/);

    // Job date has not moved before approval.
    expect((await db.get(jobId))?.scheduledStart).toBe(jobBefore?.scheduledStart);

    // 3. Approve reschedule.
    await expect(call(approve, adminId, { updateId: rescheduleUpdateId })).resolves.toBe('approved');

    const expectedDec15 = buildPropertyLocalWindow('2026-12-15', 'America/New_York', 10, 3);
    const movedJob = await db.get(jobId);
    expect(movedJob).toMatchObject({
      scheduledStart: expectedDec15.scheduledStart,
      scheduledEnd: expectedDec15.scheduledEnd,
      status: 'SCHEDULED',
      providerWorkOrder: expect.objectContaining({
        provider: 'breezeway',
        providerJobId: 'bw-101-12',
        revision: 2,
      }),
    });

    const rescheduleEvents = db.rows('jobEvents').filter(e => e.jobId === jobId && e.eventType === 'JOB_RESCHEDULED');
    expect(rescheduleEvents).toHaveLength(1);
    expect(JSON.parse(rescheduleEvents[0].metadata as string)).toMatchObject({
      previousScheduledStart: jobBefore?.scheduledStart,
      nextScheduledStart: expectedDec15.scheduledStart,
      updateId: rescheduleUpdateId,
      mailboxId: 'great-ocean-gmail',
    });

    // Pending sibling schedule update was refreshed to 2026-12-15 and can still be approved cleanly.
    const refreshedScheduleUpdate = await db.get(scheduleUpdateId);
    expect(refreshedScheduleUpdate).toMatchObject({ state: 'pending', workDate: '2026-12-15' });
    await expect(call(approve, adminId, { updateId: scheduleUpdateId, assigneeId: workerId })).resolves.toBe('approved');
    expect((await db.get(jobId))?.assigneeId).toBe(workerId);
  });

  it('ignores pure guest arrivals, holds arrival cancellations and unsupported providers in review, and stales sibling pending updates on cancel', async () => {
    const arrivalId = await call<string>(recordRequest, adminId, {
      mailboxId: 'great-ocean-gmail',
      deliveryId: 'arrival-only-1',
      message: 'Guest Arrival Confirmation - Atlantic Villa 101 - Dec 12, 2026. Guest check-in at 4 PM.',
    });
    expect(await db.get(arrivalId)).toMatchObject({ state: 'ignored' });

    const arrivalCancelId = await call<string>(recordRequest, adminId, {
      mailboxId: 'great-ocean-gmail',
      deliveryId: 'arrival-cancel-1',
      message: 'Guest Arrival Cancelled - Atlantic Villa 101 - Dec 12, 2026. Check whether housekeeping schedule needs review.',
    });
    expect(await db.get(arrivalCancelId)).toMatchObject({ state: 'review' });

    const turnoId = await call<string>(recordRequest, adminId, {
      mailboxId: 'great-ocean-gmail',
      deliveryId: 'turno-notice-1',
      message: 'Turno Departure Clean scheduled for Atlantic Villa 101 on 2026-12-12.',
    });
    expect(await db.get(turnoId)).toMatchObject({ state: 'review' });

    // Schedule + Cancel sibling stale check:
    const schedId = await call<string>(recordRequest, adminId, {
      mailboxId: 'great-ocean-gmail',
      deliveryId: 'bw-sched-sibling',
      message: 'Breezeway Departure Clean scheduled for Atlantic Villa 101 on 2026-12-18. Task #BW-101-18.',
    });
    const cancelId = await call<string>(recordRequest, adminId, {
      mailboxId: 'great-ocean-gmail',
      deliveryId: 'bw-cancel-sibling',
      message: 'Breezeway Departure Clean for Atlantic Villa 101 on 2026-12-18 (Task #BW-101-18) has been cancelled.',
    });
    await expect(call(approve, adminId, { updateId: cancelId })).resolves.toBe('approved');
    expect(await db.get(schedId)).toMatchObject({ state: 'stale' });
  });

  it.each(['private-email', 'namecheap-mail'])('schedules direct %s work for Victoria without persisting the raw message', async (mailboxId) => {
    const propertyId = await db.insert('properties', { name: 'Oceanview House', isActive: true, timezone: 'America/New_York' });
    const args = { actorId: adminId, mailboxId, deliveryId: '<direct-sched@synthetic.invalid>',
      senderEmail: 'dispatch@breezeway.io',
      message: 'Can you schedule a clean at Oceanview House on 2026-12-14?\nGuest: Synthetic Guest\nDoor code: PRIVATE-4821' };
    const result = await call<{ id: string; imported: boolean }>(recordRequestInternal, null, args);
    expect(result.imported).toBe(true);
    const update = await db.get(result.id);
    expect(update).toMatchObject({ action: 'schedule', provider: 'direct', state: 'pending', propertyId,
      summary: 'Scheduled Business Private Email clean for Oceanview House on 2026-12-14.' });
    expect(await db.get(String(update?.jobId))).toMatchObject({ propertyId, assigneeId: victoriaId, intakeSource: 'EMAIL',
      clientLabel: 'Direct Business', providerWorkOrder: { provider: 'direct', clientId: 'dazzle-direct' } });
    expect(db.dump()).not.toMatch(/PRIVATE-4821|Synthetic Guest/);
    await expect(call(recordRequestInternal, null, args)).resolves.toEqual({ id: result.id, imported: false });
  });

  it.each([
    '"Breezeway, Dispatch" <Notice@Breezeway.IO>',
    'notices@automation.trackhs.com',
    'dispatch@billing.example.test',
    'ADMIN@SYNTHETIC.INVALID',
    'one@outside.example.test',
    'orders@alerts.partner.example.test',
    'orders@vendor.example.test',
  ])('automates Private Email intake for trusted sender %s', async (senderEmail) => {
    vi.stubEnv('PRIVATE_EMAIL_ALLOWED_SENDERS', ' One@Outside.Example.Test, @Partner.Example.Test, vendor.example.test ');
    await db.insert('invoiceClients', { isActive: true, billingEmail: ' Dispatch@Billing.Example.Test ' });
    try {
      const { id } = await call<{ id: string }>(recordRequestInternal, null, {
        actorId: adminId, mailboxId: 'private-email', senderEmail, deliveryId: 'trusted-schedule',
        message: 'Please schedule a clean at Atlantic Villa 101 on 2026-12-14.',
      });
      const update = await db.get(id);
      expect(update).toMatchObject({ state: 'pending', action: 'schedule' });
      expect(await db.get(String(update?.jobId))).toMatchObject({ status: 'SCHEDULED', assigneeId: victoriaId });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each([
    [undefined, 'Please schedule a clean at Atlantic Villa 101 on 2026-12-14.'],
    ['notice@breezeway.io.attacker.test', 'Please schedule a clean at Atlantic Villa 101 on 2026-12-14.'],
    ['notice@fakebreezeway.io', 'Please schedule a clean at Atlantic Villa 101 on 2026-12-14.'],
    ['Notice <notice@breezeway.io>, other@outside.test', 'Please schedule a clean at Atlantic Villa 101 on 2026-12-14.'],
    ['"notice@breezeway.io" <other@outside.test>', 'Please schedule a clean at Atlantic Villa 101 on 2026-12-14.'],
    ['other@outside.example.test', 'Please schedule a clean at Atlantic Villa 101 on 2026-12-14.'],
    ['other@fakepartner.example.test', 'Please schedule a clean at Atlantic Villa 101 on 2026-12-14.'],
    ['cleaner@synthetic.invalid', 'Reschedule the clean at Unit 507 from 2026-12-06 to 2026-12-07.'],
    ['inactive-admin@synthetic.invalid', 'Cancel the clean at Unit 507 on 2026-12-06.'],
    ['inactive-client@synthetic.invalid', 'Cancel the clean at Unit 507 on 2026-12-06.'],
  ])('holds automated Private Email from %s in review without job changes or actionable proposals', async (senderEmail, text) => {
    vi.stubEnv('PRIVATE_EMAIL_ALLOWED_SENDERS', 'one@outside.example.test, @partner.example.test');
    await db.insert('users', { isActive: false, role: 'ADMIN', email: 'inactive-admin@synthetic.invalid' });
    await db.insert('invoiceClients', { isActive: false, billingEmail: 'inactive-client@synthetic.invalid' });
    const jobsBefore = db.rows('jobs');
    const args = { actorId: adminId, mailboxId: 'private-email', senderEmail, deliveryId: 'unverified-delivery',
      message: `${text}\nDoor code: PRIVATE-4821` };
    try {
      const result = await call<{ id: string; imported: boolean }>(recordRequestInternal, null, args);
      expect(result.imported).toBe(true);
      await expect(call(recordRequestInternal, null, { ...args, senderEmail: 'dispatch@breezeway.io' }))
        .resolves.toEqual({ id: result.id, imported: false });
      expect(db.rows('workOrderUpdates')).toEqual([{
        _id: result.id, _creationTime: expect.any(Number), mailboxId: 'private-email', deliveryId: 'unverified-delivery',
        state: 'review', summary: 'Business Private Email work-order notice (unverified sender — review required).',
      }]);
      expect(db.rows('jobs')).toEqual(jobsBefore);
      expect(db.rows('jobEvents')).toEqual([]);
      expect(db.dump()).not.toContain('PRIVATE-4821');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('proposes a Private Email reschedule and cancellation for a non-Great Ocean property', async () => {
    const propertyId = await db.insert('properties', { name: 'Harbor Cottage', clientLabel: 'Harbor Homes', isActive: true });
    const send = (deliveryId: string, message: string) => call<string>(recordRequest, adminId, { mailboxId: 'private-email', deliveryId, message });
    const scheduleId = await send('harbor-schedule', 'Breezeway departure clean scheduled for Harbor Cottage on 2026-12-10. Task #BW-102.');
    const jobId = String((await db.get(scheduleId))?.jobId);
    expect(await db.get(jobId)).toMatchObject({ propertyId, clientLabel: 'Harbor Homes', providerWorkOrder: { clientId: 'dazzle-direct' } });
    const rescheduleId = await send('harbor-move', 'Breezeway work order for Harbor Cottage rescheduled from 2026-12-10 to 2026-12-12. Task #BW-102.');
    expect(await db.get(rescheduleId)).toMatchObject({ action: 'reschedule', state: 'pending', jobId, previousWorkDate: '2026-12-10', workDate: '2026-12-12' });
    await expect(call(approve, adminId, { updateId: rescheduleId })).resolves.toBe('approved');
    const cancelId = await send('harbor-cancel', 'Cancel the clean at Harbor Cottage on 2026-12-12.');
    expect(await db.get(cancelId)).toMatchObject({ action: 'cancel', provider: 'direct', state: 'pending', jobId,
      summary: 'Matched Business Private Email cancellation for Harbor Cottage on 2026-12-12.' });
    await expect(call(approve, adminId, { updateId: cancelId })).resolves.toBe('approved');
    expect(await db.get(jobId)).toMatchObject({ status: 'CANCELLED' });
  });

  it('accepts Track work on Private Email and retains the property’s Great Ocean client', async () => {
    const updateId = await call<string>(recordRequest, adminId, { mailboxId: 'private-email', deliveryId: 'private-track',
      message: 'Track new work order scheduled for Atlantic Villa 101 on 2026-12-15. Work order GO-WO-550.' });
    const update = await db.get(updateId);
    expect(update).toMatchObject({ action: 'schedule', provider: 'track', propertyId: atlanticPropId });
    expect(await db.get(String(update?.jobId))).toMatchObject({ clientLabel: 'Great Ocean', providerWorkOrder: { clientId: 'great-ocean' } });
  });

  it('does not auto-schedule a negated business cleaning request', async () => {
    const before = db.rows('jobs');
    const updateId = await call<string>(recordRequest, adminId, { mailboxId: 'private-email', deliveryId: 'negated-schedule',
      message: 'Do not schedule a clean at Atlantic Villa 101 on 2026-12-16.' });
    expect(await db.get(updateId)).toMatchObject({ state: 'review' });
    expect(db.rows('jobs')).toEqual(before);
  });

  it('returns the unconfigured Private Email status without opening a mailbox and still requires Admin', async () => {
    vi.stubEnv('PRIVATE_EMAIL_USER', undefined);
    vi.stubEnv('PRIVATE_EMAIL_PASSWORD', undefined);
    vi.stubEnv('PRIVATE_EMAIL_IMAP_HOST', undefined);
    vi.stubEnv('PRIVATE_EMAIL_IMAP_PORT', undefined);
    try {
      await expect(call(syncPrivateEmail, adminId, {})).resolves.toMatchObject({
        ok: false, configured: false, imported: 0, scanned: 0, host: 'mail.privateemail.com', port: 993,
        message: expect.stringContaining('credentials (PRIVATE_EMAIL_USER, PRIVATE_EMAIL_PASSWORD) are not set'),
      });
      await expect(call(syncPrivateEmail, workerId, {})).rejects.toThrow('Admin access required');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('reports both mailboxes, Resend readiness, and only a masked Private Email account hint', async () => {
    vi.stubEnv('GMAIL_CLIENT_ID', undefined);
    vi.stubEnv('PRIVATE_EMAIL_USER', ' jayne@dazzledivas.test ');
    vi.stubEnv('PRIVATE_EMAIL_PASSWORD', 'synthetic-test-password');
    vi.stubEnv('PRIVATE_EMAIL_IMAP_HOST', undefined);
    vi.stubEnv('PRIVATE_EMAIL_IMAP_PORT', undefined);
    vi.stubEnv('PRIVATE_EMAIL_SMTP_HOST', undefined);
    vi.stubEnv('PRIVATE_EMAIL_SMTP_PORT', undefined);
    vi.stubEnv('RESEND_API_KEY', 'synthetic-test-key');
    vi.stubEnv('RESEND_FROM_EMAIL', 'Dazzle Divas <mailer@dazzledivas.test>');
    vi.stubEnv('RESEND_REPLY_TO_EMAIL', 'dispatch@dazzledivas.test');
    vi.stubEnv('RESEND_WEBHOOK_SECRET', undefined);
    try {
      await expect(call(mailboxesStatus, adminId, {})).resolves.toEqual({
        defaultAssigneeName: 'Victoria Morales',
        gmail: { configured: false, mailboxId: 'great-ocean-gmail', label: 'Great Ocean Gmail', detail: 'OAuth 2.0 · Breezeway & Track' },
        privateEmail: { configured: true, mailboxId: 'private-email', label: 'Business Private Email', imapHost: 'mail.privateemail.com',
          imapPort: 993, encryption: 'SSL', smtpHost: 'mail.privateemail.com', smtpPort: 465, accountHint: 'j***@dazzledivas.test' },
        resend: { configured: true, fromEmail: 'Dazzle Divas <mailer@dazzledivas.test>', replyToEmail: 'dispatch@dazzledivas.test', webhookConfigured: false },
      });
      await expect(call(mailboxesStatus, workerId, {})).rejects.toThrow('Admin access required');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('reports gmailStatus and returns a clean unconfigured response from syncGmail without throwing', async () => {
    const saved = {
      id: process.env.GMAIL_CLIENT_ID,
      secret: process.env.GMAIL_CLIENT_SECRET,
      token: process.env.GMAIL_REFRESH_TOKEN,
    };
    delete process.env.GMAIL_CLIENT_ID;
    delete process.env.GMAIL_CLIENT_SECRET;
    delete process.env.GMAIL_REFRESH_TOKEN;
    try {
      const status = await call<any>(gmailStatus, adminId, {});
      expect(status).toEqual({
        configured: false,
        mailboxLabel: 'Great Ocean Gmail · Breezeway & Track',
        defaultAssigneeName: 'Victoria Morales',
      });

      const syncRes = await call<any>(syncGmail, adminId, {});
      expect(syncRes).toEqual({
        ok: false,
        configured: false,
        imported: 0,
        message:
          'Gmail API OAuth env vars (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN) are not set on this deployment yet. Use Paste Email or Quick Test Emails below.',
      });
    } finally {
      if (saved.id !== undefined) process.env.GMAIL_CLIENT_ID = saved.id;
      if (saved.secret !== undefined) process.env.GMAIL_CLIENT_SECRET = saved.secret;
      if (saved.token !== undefined) process.env.GMAIL_REFRESH_TOKEN = saved.token;
    }
  });

  const staleCases: Array<[string, () => Promise<unknown>]> = [
    ['job rescheduled', () => db.patch(dec6, { scheduledStart: DEC6 + 3_600_000 })],
    ['assignee changed', () => db.patch(dec6, { assigneeId: workerId })],
    ['provider revision bumped', async () => db.patch(dec6, { providerWorkOrder: { ...((await db.get(dec6))!.providerWorkOrder as object), revision: 2 } })],
    ['newer job event recorded', () => db.insert('jobEvents', { jobId: dec6, actorId: adminId, eventType: 'JOB_UPDATED', createdAt: DEC6 - 86_400_000 })],
    ['job already in progress', () => db.patch(dec6, { status: 'IN_PROGRESS' })],
    ['property archived', () => db.patch(propertyId, { isArchived: true })],
    ['property timezone changed', () => db.patch(propertyId, { timezone: 'America/Chicago' })],
  ];
  for (const [label, drift] of staleCases) {
    it(`marks approval stale without cancelling when ${label}`, async () => {
      const updateId = await propose();
      await drift();
      const [dec6Before, dec8Before, eventsBefore] = [await db.get(dec6), await db.get(dec8), db.rows('jobEvents')];

      await expect(call(approve, adminId, { updateId })).resolves.toBe('stale');

      expect(await db.get(dec6)).toEqual(dec6Before);
      expect(await db.get(dec8)).toEqual(dec8Before);
      expect(db.rows('jobEvents')).toEqual(eventsBefore);
      expect(await db.get(updateId)).toMatchObject({ state: 'stale', reviewedBy: adminId });
      await expect(call(approve, adminId, { updateId })).rejects.toThrow('no longer awaiting approval');
    });
  }

  it('denies workers, signed-out callers, and deactivated admins without writing anything', async () => {
    const updateId = await propose();
    const inactiveAdminId = await db.insert('users', { name: 'Former Admin', email: 'former@synthetic.invalid', role: 'ADMIN', isActive: false });
    const before = db.dump();

    for (const [userId, message] of [[workerId, 'Admin access required'], [null, 'Not authenticated'], [inactiveAdminId, 'Account is deactivated']] as const) {
      await expect(propose(userId, { deliveryId: 'go-gmail-denied-attempt' })).rejects.toThrow(message);
      await expect(call(approve, userId, { updateId })).rejects.toThrow(message);
      await expect(call(list, userId, { view: 'inbox' })).rejects.toThrow(message);
      await expect(call(gmailStatus, userId, {})).rejects.toThrow(message);
      await expect(call(syncGmail, userId, {})).rejects.toThrow(message);
    }

    expect(db.dump()).toBe(before);
    expect((await db.get(dec6))?.status).toBe('SCHEDULED');
    expect(await db.get(updateId)).toMatchObject({ state: 'pending' });
  });

  it('holds unidentifiable cancellation notices for review instead of guessing', async () => {
    const updateId = await propose(adminId, {
      providerJobId: '',
      deliveryId: 'go-gmail-unknown-unit',
      message: 'Work Order cancelled for Unit 999 on 2026-12-06.',
    });
    expect(await db.get(updateId)).toMatchObject({ state: 'review' });
    expect((await db.get(updateId))?.jobId).toBeUndefined();
    await expect(call(approve, adminId, { updateId })).rejects.toThrow('no longer awaiting approval');
  });
});

describe('seedLocalExample fixture routing (synthetic, in-memory ctx)', () => {
  const saved = { site: process.env.CONVEX_SITE_URL, fixtures: process.env.DAZZLE_HQ_FIXTURES };
  const restoreEnv = (key: string, value: string | undefined) => { if (value === undefined) delete process.env[key]; else process.env[key] = value; };
  beforeEach(async () => {
    await seed();
    process.env.CONVEX_SITE_URL = 'http://127.0.0.1:3211';
    process.env.DAZZLE_HQ_FIXTURES = '1';
  });
  afterEach(() => { restoreEnv('CONVEX_SITE_URL', saved.site); restoreEnv('DAZZLE_HQ_FIXTURES', saved.fixtures); });

  it('proposes only the Dec 6 work order across all fixture deliveries, then approval spares Dec 8', async () => {
    const updateId = await call<string>(seedLocalExample, null, { adminId });
    const byDelivery = Object.fromEntries(db.rows('workOrderUpdates').map(row => [row.deliveryId, row.state]));
    expect(byDelivery).toEqual({
      'go-gmail-20261206-wo6-cancel': 'pending',
      'nc-mail-20261206-domain-notice': 'ignored',
      'nc-mail-20261206-wo6-misrouted': 'review',
      'go-gmail-20261206-u507-arrival-notice': 'ignored',
      'go-gmail-20261206-u507-arrival-cancel': 'review',
      'go-gmail-20261206-u507-ambiguous-dates': 'review',
      'go-gmail-20261206-u507-slash-date': 'review',
      'go-gmail-20261206-u507-other-client': 'review',
      'go-gmail-20261206-wo6-created': 'ignored',
    });
    expect(Object.keys(byDelivery)).toHaveLength(fixtureDeliveries.length);

    const proposal = await db.get(updateId);
    const seededJobs = db.rows('jobs').filter(job => job.propertyId !== propertyId && job.propertyId !== atlanticPropId);
    const [seeded6, seeded8] = ['go-wo-6', 'go-wo-8'].map(id => seededJobs.find(job => (job.providerWorkOrder as { providerJobId: string }).providerJobId === id)!);
    expect(proposal).toMatchObject({ state: 'pending', jobId: seeded6._id, workDate: '2026-12-06' });

    expect(await call(seedLocalExample, null, { adminId })).toBe(updateId);
    expect(db.rows('jobs')).toHaveLength(4);

    expect(await call(approve, adminId, { updateId })).toBe('approved');
    expect((await db.get(seeded6._id))?.status).toBe('CANCELLED');
    expect(await db.get(seeded8._id)).toEqual(seeded8);
    expect(statusEvents()).toHaveLength(1);
    expect(db.dump()).not.toMatch(/SYNTHETIC-[A-Z-]+-\d{4}/);
  });

  it('refuses outside an explicitly enabled loopback backend or for a non-synthetic admin', async () => {
    process.env.CONVEX_SITE_URL = 'https://example.convex.site';
    await expect(call(seedLocalExample, null, { adminId })).rejects.toThrow('loopback');
    process.env.CONVEX_SITE_URL = 'http://127.0.0.1:3211';
    delete process.env.DAZZLE_HQ_FIXTURES;
    await expect(call(seedLocalExample, null, { adminId })).rejects.toThrow('loopback');
    process.env.DAZZLE_HQ_FIXTURES = '1';
    await expect(call(seedLocalExample, null, { adminId: workerId })).rejects.toThrow('synthetic admin');
    expect(db.rows('workOrderUpdates')).toEqual([]);
  });
});
