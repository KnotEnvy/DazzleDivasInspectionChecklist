/**
 * Synthetic integration test for the real v3 `workOrderUpdates` Convex handlers
 * (recordRequest / approve / list / seedLocalExample), not the staging adapter.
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
 * - All data is synthetic (`*.invalid` emails, fixture deliveries from
 *   `@dazzle/shared` workOrderIntake). No secrets, network, or deploy.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { approve, list, recordRequest, seedLocalExample } from './workOrderUpdates';
import { fixtureDeliveries } from '../../shared/src/workOrderIntake.mjs';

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
let propertyId: string;
let dec6: string;
let dec8: string;

async function seed() {
  db = new FakeDb();
  adminId = await db.insert('users', { name: 'Synthetic Admin', email: 'admin@synthetic.invalid', role: 'ADMIN', isActive: true });
  workerId = await db.insert('users', { name: 'Synthetic Cleaner', email: 'cleaner@synthetic.invalid', role: 'CLEANER', isActive: true });
  propertyId = await db.insert('properties', { name: 'Unit 507 · Synthetic', address: 'Synthetic property', clientLabel: 'Great Ocean · Synthetic', propertyType: 'RESIDENTIAL', timezone: 'America/New_York', isActive: true });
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
      _id: updateId, state: 'pending', mailboxId: 'great-ocean-gmail', deliveryId: source.deliveryId,
      jobId: dec6, unit: '507', workDate: '2026-12-06', proposedBy: adminId,
    });
    expect(typeof rows[0].expectedState).toBe('string');
    expect(rows[0].summary).toContain('unit 507 on 2026-12-06');
    // A proposal alone never touches the schedule or writes events.
    expect(db.rows('jobs')).toEqual(jobsBefore);
    expect(db.rows('jobEvents')).toEqual([]);
    // The raw synthetic secret in the notice body is never persisted.
    expect(db.dump()).not.toContain('SYNTHETIC-RAW-DOOR-CODE-4821');
  });

  it('approval cancels Dec 6, leaves Dec 8 unchanged, and writes one audit event', async () => {
    const updateId = await propose();
    const [dec6Before, dec8Before] = [await db.get(dec6), await db.get(dec8)];

    await expect(call(approve, adminId, { updateId })).resolves.toBe('approved');

    expect(await db.get(dec6)).toEqual({ ...dec6Before, status: 'CANCELLED' });
    expect(await db.get(dec8)).toEqual(dec8Before);
    const update = await db.get(updateId);
    expect(update).toMatchObject({ state: 'approved', reviewedBy: adminId });
    expect(typeof update?.reviewedAt).toBe('number');

    const events = db.rows('jobEvents');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ jobId: dec6, actorId: adminId, eventType: 'JOB_STATUS_UPDATED', createdAt: update?.reviewedAt });
    expect(JSON.parse(events[0].metadata as string)).toEqual({
      previousStatus: 'SCHEDULED', nextStatus: 'CANCELLED', updateId, mailboxId: source.mailboxId, deliveryId: source.deliveryId,
    });

    const history = await call<any[]>(list, adminId, { view: 'history' });
    expect(history).toEqual([expect.objectContaining({
      id: updateId, state: 'approved', jobId: dec6, workDate: '2026-12-06', reviewer: 'Synthetic Admin',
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
    }

    expect(db.dump()).toBe(before);
    expect((await db.get(dec6))?.status).toBe('SCHEDULED');
    expect(await db.get(updateId)).toMatchObject({ state: 'pending' });
  });

  it('holds notices without a provider job id for review instead of guessing', async () => {
    const updateId = await propose(adminId, { providerJobId: '', deliveryId: 'go-gmail-no-provider-id' });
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
    const seededJobs = db.rows('jobs').filter(job => job.propertyId !== propertyId);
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
