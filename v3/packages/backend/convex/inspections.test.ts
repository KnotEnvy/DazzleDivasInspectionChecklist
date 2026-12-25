/**
 * Synthetic integration test for the real v3 `inspections.create` handler (and the
 * admin-facing `jobs` start state), covering admins starting checklists whenever
 * they need to while cleaner / inspector rules stay strict.
 *
 * Scope and limitations (read before trusting a green run):
 * - No Convex backend runs here. Handlers are invoked through the registered
 *   function's `_handler` with an in-memory fake `ctx.db` + `ctx.auth` (same
 *   pattern as `workOrderUpdates.test.ts`).
 * - The fake db supports only what these handlers use (get/insert/patch,
 *   query().withIndex().order().first/unique/take/collect). It does NOT enforce
 *   schema validators, index definitions, argument validators, or OCC conflicts.
 *   Mutations roll back on throw to mimic transactional behaviour.
 * - Auth goes through the real `requireAuth` -> `getAuthUserId` path with a fake
 *   identity whose subject is `<userId>|<sessionId>`.
 * - All data is synthetic (`*.invalid` emails). No secrets, network, or deploy.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { create, listActive } from './inspections';
import { complete as completeRoom } from './roomInspections';
import { getById as getJobById, listAdminDispatch, listMyUpcoming, updateMyStatus } from './jobs';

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
    row._creationTime = Date.UTC(2026, 11, 1, 14) + this.seq;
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

// Dec 7 2026, 10:00 AM America/New_York (EST, UTC-5).
const NOW_AFTER_7AM = Date.UTC(2026, 11, 7, 15);
// Dec 7 2026, 6:30 AM America/New_York.
const NOW_BEFORE_7AM = Date.UTC(2026, 11, 7, 11, 30);
const TODAY_9AM = Date.UTC(2026, 11, 7, 14);
const IN_TWO_DAYS = Date.UTC(2026, 11, 9, 15);

let adminId: string;
let cleanerId: string;
let cleaner2Id: string;
let inspectorId: string;
let inactiveCleanerId: string;
let unassignedCleanerId: string;
let propertyId: string;

async function seed() {
  db = new FakeDb();
  adminId = await db.insert('users', { name: 'Synthetic Admin', email: 'admin@synthetic.invalid', role: 'ADMIN', isActive: true });
  cleanerId = await db.insert('users', { name: 'Synthetic Cleaner', email: 'cleaner@synthetic.invalid', role: 'CLEANER', isActive: true });
  cleaner2Id = await db.insert('users', { name: 'Synthetic Cleaner Two', email: 'cleaner2@synthetic.invalid', role: 'CLEANER', isActive: true });
  inspectorId = await db.insert('users', { name: 'Synthetic Inspector', email: 'inspector@synthetic.invalid', role: 'INSPECTOR', isActive: true });
  inactiveCleanerId = await db.insert('users', { name: 'Inactive Cleaner', email: 'inactive@synthetic.invalid', role: 'CLEANER', isActive: false });
  unassignedCleanerId = await db.insert('users', { name: 'Floating Cleaner', email: 'floating@synthetic.invalid', role: 'CLEANER', isActive: true });
  propertyId = await db.insert('properties', {
    name: 'Synthetic Villa', address: 'Synthetic address', propertyType: 'RESIDENTIAL',
    timezone: 'America/New_York', bedrooms: 2, bathrooms: 1, isActive: true,
  });
  for (const [userId, assignmentRole] of [
    [cleanerId, 'CLEANER'], [cleaner2Id, 'CLEANER'], [inspectorId, 'INSPECTOR'], [inactiveCleanerId, 'CLEANER'],
  ] as const) {
    await db.insert('propertyAssignments', { propertyId, userId, assignmentRole, startDate: Date.UTC(2026, 0, 1), isActive: true });
  }

  const kitchen = await db.insert('rooms', { name: 'Kitchen', sortOrder: 1, generationMode: 'SINGLE', isActive: true });
  const bedroom = await db.insert('rooms', { name: 'Bedroom', sortOrder: 2, generationMode: 'PER_BEDROOM', isActive: true });
  await db.insert('tasks', { roomId: kitchen, checklistType: 'CLEANING', description: 'Wipe counters', sortOrder: 1 });
  await db.insert('tasks', { roomId: kitchen, checklistType: 'CLEANING', description: 'Mop floor', sortOrder: 2 });
  await db.insert('tasks', { roomId: kitchen, checklistType: 'INSPECTION', description: 'Inspect appliances', sortOrder: 1 });
  await db.insert('tasks', { roomId: bedroom, checklistType: 'CLEANING', description: 'Make bed', sortOrder: 1 });
}

const insertJob = (overrides: Record<string, unknown> = {}) => db.insert('jobs', {
  propertyId, jobType: 'CLEANING', status: 'SCHEDULED', scheduledStart: TODAY_9AM,
  scheduledEnd: TODAY_9AM + 7_200_000, createdById: adminId, ...overrides,
});

const fillActiveChecklists = async (userId: string, count: number) => {
  for (let index = 0; index < count; index += 1) {
    await db.insert('inspections', {
      propertyId, propertyName: 'Synthetic Villa', type: 'CLEANING', assigneeId: userId,
      assigneeName: 'Busy', createdById: adminId, status: 'IN_PROGRESS', issueCount: 0,
    });
  }
};

const startChecklist = (userId: string, args: Record<string, unknown>) =>
  call<string>(create, userId, { propertyId, ...args });

describe('inspections.create — admins can start checklists (synthetic, in-memory ctx)', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW_AFTER_7AM);
    await seed();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('starts standalone CLEANING and INSPECTION checklists as the admin with rooms and tasks', async () => {
    const cleaningId = await startChecklist(adminId, { type: 'CLEANING' });
    const inspectionId = await startChecklist(adminId, { type: 'INSPECTION' });

    const cleaning = await db.get(cleaningId);
    expect(cleaning).toMatchObject({
      type: 'CLEANING', assigneeId: adminId, assigneeName: 'Synthetic Admin', createdById: adminId, status: 'IN_PROGRESS',
    });
    const cleaningRooms = db.rows('roomInspections').filter(room => room.inspectionId === cleaningId);
    expect(cleaningRooms.map(room => room.roomName).sort()).toEqual(['Bedroom 1', 'Bedroom 2', 'Kitchen']);
    expect(db.rows('taskResults').filter(task => task.inspectionId === cleaningId)).toHaveLength(4);

    expect(await db.get(inspectionId)).toMatchObject({ type: 'INSPECTION', assigneeId: adminId, status: 'IN_PROGRESS' });
    const inspectionRooms = db.rows('roomInspections').filter(room => room.inspectionId === inspectionId);
    expect(inspectionRooms.map(room => room.roomName)).toEqual(['Kitchen']);
    expect(db.rows('taskResults').filter(task => task.inspectionId === inspectionId)).toHaveLength(1);
  });

  it('does not cap how many active checklists an admin runs themselves', async () => {
    for (let index = 0; index < 7; index += 1) {
      await startChecklist(adminId, { type: index % 2 === 0 ? 'CLEANING' : 'INSPECTION' });
    }
    const adminActive = db.rows('inspections').filter(row => row.assigneeId === adminId && row.status === 'IN_PROGRESS');
    expect(adminActive).toHaveLength(7);
  });

  it('starts a standalone checklist on behalf of an eligible worker', async () => {
    const cleaningId = await startChecklist(adminId, { type: 'CLEANING', assigneeId: cleanerId });
    expect(await db.get(cleaningId)).toMatchObject({ assigneeId: cleanerId, assigneeName: 'Synthetic Cleaner', createdById: adminId });

    const inspectionId = await startChecklist(adminId, { type: 'INSPECTION', assigneeId: inspectorId });
    expect(await db.get(inspectionId)).toMatchObject({ assigneeId: inspectorId, type: 'INSPECTION' });
  });

  it('rejects on-behalf starts for ineligible workers without writing anything', async () => {
    const inspectionsBefore = db.rows('inspections').length;

    await expect(startChecklist(adminId, { type: 'INSPECTION', assigneeId: cleanerId }))
      .rejects.toThrow('Assignee must have role INSPECTOR');
    await expect(startChecklist(adminId, { type: 'CLEANING', assigneeId: inspectorId }))
      .rejects.toThrow('Assignee must have role CLEANER');
    await expect(startChecklist(adminId, { type: 'CLEANING', assigneeId: inactiveCleanerId }))
      .rejects.toThrow('Assignee account is deactivated');
    await expect(startChecklist(adminId, { type: 'CLEANING', assigneeId: unassignedCleanerId }))
      .rejects.toThrow('Assignee is not assigned to this property for this checklist type');

    await fillActiveChecklists(cleanerId, 3);
    await expect(startChecklist(adminId, { type: 'CLEANING', assigneeId: cleanerId }))
      .rejects.toThrow('Cleaner already has 3 active checklists. Limit is 3.');

    await fillActiveChecklists(inspectorId, 5);
    await expect(startChecklist(adminId, { type: 'INSPECTION', assigneeId: inspectorId }))
      .rejects.toThrow('Inspector already has 5 active checklists. Limit is 5.');

    expect(db.rows('inspections')).toHaveLength(inspectionsBefore + 8);
    expect(db.rows('roomInspections')).toHaveLength(0);
  });

  it('starts an unassigned scheduled job as the admin and links it', async () => {
    const jobId = await insertJob();
    const inspectionId = await startChecklist(adminId, { type: 'CLEANING', jobId });

    expect(await db.get(inspectionId)).toMatchObject({ assigneeId: adminId, status: 'IN_PROGRESS' });
    expect(await db.get(jobId)).toMatchObject({ status: 'IN_PROGRESS', linkedInspectionId: inspectionId, assigneeId: adminId });
    const events = db.rows('jobEvents').filter(event => event.jobId === jobId);
    expect(events.map(event => event.eventType)).toContain('CHECKLIST_STARTED');
    expect(JSON.parse(String(events.find(event => event.eventType === 'CHECKLIST_STARTED')!.metadata)))
      .toEqual({ inspectionId, checklistType: 'CLEANING' });

    // Re-starting the same job reuses the linked checklist instead of creating another.
    expect(await startChecklist(adminId, { type: 'CLEANING', jobId })).toBe(inspectionId);
  });

  it('lets admins start future-dated and pre-7am jobs while cleaners stay gated', async () => {
    const futureJobId = await insertJob({ assigneeId: cleanerId, scheduledStart: IN_TWO_DAYS, scheduledEnd: IN_TWO_DAYS + 7_200_000 });
    await expect(startChecklist(cleanerId, { type: 'CLEANING', jobId: futureJobId }))
      .rejects.toThrow(/This checklist can start on Dec 9, 7:00 AM/);
    const futureInspectionId = await startChecklist(adminId, { type: 'CLEANING', jobId: futureJobId });
    expect(await db.get(futureInspectionId)).toMatchObject({ assigneeId: cleanerId, createdById: adminId });
    expect(await db.get(futureJobId)).toMatchObject({ status: 'IN_PROGRESS', assigneeId: cleanerId, linkedInspectionId: futureInspectionId });

    vi.setSystemTime(NOW_BEFORE_7AM);
    const earlyJobId = await insertJob({ assigneeId: cleanerId });
    await expect(startChecklist(cleanerId, { type: 'CLEANING', jobId: earlyJobId }))
      .rejects.toThrow(/Checklists can start at Dec 7, 7:00 AM or later/);
    const earlyInspectionId = await startChecklist(adminId, { type: 'CLEANING', jobId: earlyJobId, assigneeId: adminId });
    expect(await db.get(earlyJobId)).toMatchObject({ status: 'IN_PROGRESS', linkedInspectionId: earlyInspectionId });
  });

  it('lets an admin step in on a job whose worker is at capacity, preserving the crew', async () => {
    await fillActiveChecklists(cleanerId, 3);
    const jobId = await insertJob({ assigneeId: cleanerId, additionalAssigneeIds: [cleaner2Id] });

    await expect(startChecklist(adminId, { type: 'CLEANING', jobId }))
      .rejects.toThrow('Cleaner already has 3 active checklists. Limit is 3.');

    const inspectionId = await startChecklist(adminId, { type: 'CLEANING', jobId, assigneeId: adminId });
    expect(await db.get(inspectionId)).toMatchObject({ assigneeId: adminId, assigneeName: 'Synthetic Admin' });
    expect(await db.get(jobId)).toMatchObject({
      status: 'IN_PROGRESS', linkedInspectionId: inspectionId, assigneeId: cleanerId, additionalAssigneeIds: [cleaner2Id],
    });
  });

  it('keeps cleaners and inspectors from starting for others or the wrong checklist type', async () => {
    await expect(startChecklist(cleanerId, { type: 'CLEANING', assigneeId: cleaner2Id }))
      .rejects.toThrow('Only admins can create inspections for other users');
    await expect(startChecklist(cleanerId, { type: 'CLEANING', assigneeId: adminId }))
      .rejects.toThrow('Only admins can create inspections for other users');
    await expect(startChecklist(inspectorId, { type: 'INSPECTION', assigneeId: adminId }))
      .rejects.toThrow('Only admins can create inspections for other users');
    await expect(startChecklist(cleanerId, { type: 'INSPECTION' }))
      .rejects.toThrow('INSPECTOR role is required for this checklist type');
    await expect(startChecklist(inspectorId, { type: 'CLEANING' }))
      .rejects.toThrow('CLEANER role is required for this checklist type');

    const jobId = await insertJob({ assigneeId: cleanerId });
    await expect(startChecklist(cleaner2Id, { type: 'CLEANING', jobId }))
      .rejects.toThrow('You are not assigned to this job');
    expect(db.rows('inspections')).toHaveLength(0);

    // The worker's own normal start still works.
    const ownId = await startChecklist(cleanerId, { type: 'CLEANING' });
    expect(await db.get(ownId)).toMatchObject({ assigneeId: cleanerId, createdById: cleanerId });
  });
});

describe('jobs start state — admin viewer vs worker viewer', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW_AFTER_7AM);
    await seed();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('lets admins start unassigned, future, and at-capacity jobs while workers stay gated', async () => {
    const unassignedJobId = await insertJob();
    const futureJobId = await insertJob({ assigneeId: cleanerId, scheduledStart: IN_TWO_DAYS, scheduledEnd: IN_TWO_DAYS + 7_200_000 });
    const cappedJobId = await insertJob({ assigneeId: cleaner2Id });
    const maintenanceJobId = await insertJob({ jobType: 'MAINTENANCE', assigneeId: cleanerId });
    await fillActiveChecklists(cleaner2Id, 3);

    const dispatch = await call<Array<Record<string, any>>>(listAdminDispatch, adminId, {
      from: Date.UTC(2026, 11, 6), to: Date.UTC(2026, 11, 12),
    });
    const byId = new Map(dispatch.map(job => [job._id, job]));

    expect(byId.get(unassignedJobId)).toMatchObject({ canStartChecklist: true, canStartChecklistForAssignee: false });
    expect(byId.get(unassignedJobId)!.checklistStartNote).toMatch(/Unassigned/);
    expect(byId.get(futureJobId)).toMatchObject({ canStartChecklist: true, canStartChecklistForAssignee: true });
    expect(byId.get(futureJobId)!.checklistStartNote).toMatch(/Early start/);
    expect(byId.get(cappedJobId)).toMatchObject({ canStartChecklist: true, canStartChecklistForAssignee: false });
    expect(byId.get(cappedJobId)!.checklistStartNote).toMatch(/Limit is 3/);
    expect(byId.get(maintenanceJobId)).toMatchObject({ canStartChecklist: false });

    const adminDetail = await call<Record<string, any>>(getJobById, adminId, { jobId: futureJobId });
    expect(adminDetail).toMatchObject({ canStartChecklist: true });

    // Worker views keep the strict 7:00 AM / same-day and active-limit rules.
    const workerDetail = await call<Record<string, any>>(getJobById, cleanerId, { jobId: futureJobId });
    expect(workerDetail).toMatchObject({ canStartChecklist: false, checklistStartNote: undefined });
    expect(workerDetail.checklistStartBlockReason).toMatch(/This checklist can start on Dec 9/);

    const cappedWorker = await call<Array<Record<string, any>>>(listMyUpcoming, cleaner2Id, {
      from: Date.UTC(2026, 11, 6), to: Date.UTC(2026, 11, 12),
    });
    expect(cappedWorker.find(job => job._id === cappedJobId)).toMatchObject({
      canStartChecklist: false, checklistStartBlockReason: 'Cleaner already has 3 active checklists. Limit is 3.',
    });

    // Admins run jobs from My Schedule like cleaners, with the admin start rules.
    const adminSchedule = await call<Array<Record<string, any>>>(listMyUpcoming, adminId, {
      from: Date.UTC(2026, 11, 6), to: Date.UTC(2026, 11, 12),
    });
    const adminById = new Map(adminSchedule.map(job => [job._id, job]));
    expect(adminById.get(unassignedJobId)).toMatchObject({ canStartChecklist: true, canStartChecklistForAssignee: false });
    expect(adminById.get(futureJobId)).toMatchObject({ canStartChecklist: true, canStartChecklistForAssignee: true });
    expect(adminById.get(cappedJobId)).toMatchObject({ canStartChecklist: true, canStartChecklistForAssignee: false });
    expect(adminById.get(maintenanceJobId)).toMatchObject({ canStartChecklist: false });
  });

  it('lets admins update status on any open job from My Schedule while unassigned cleaners stay blocked', async () => {
    const unassignedJobId = await insertJob();
    const assignedJobId = await insertJob({ assigneeId: cleanerId });

    await expect(call(updateMyStatus, cleaner2Id, { jobId: assignedJobId, status: 'IN_PROGRESS' }))
      .rejects.toThrow('Only the assigned worker can update this job');
    await expect(call(updateMyStatus, cleanerId, { jobId: unassignedJobId, status: 'IN_PROGRESS' }))
      .rejects.toThrow('Only the assigned worker can update this job');
    expect(await db.get(assignedJobId)).toMatchObject({ status: 'SCHEDULED' });

    await call(updateMyStatus, adminId, { jobId: unassignedJobId, status: 'IN_PROGRESS' });
    await call(updateMyStatus, adminId, { jobId: assignedJobId, status: 'BLOCKED' });
    expect(await db.get(unassignedJobId)).toMatchObject({ status: 'IN_PROGRESS' });
    expect(await db.get(assignedJobId)).toMatchObject({ status: 'BLOCKED', assigneeId: cleanerId });

    // The assigned cleaner can still drive their own job.
    await call(updateMyStatus, cleanerId, { jobId: assignedJobId, status: 'IN_PROGRESS' });
    expect(await db.get(assignedJobId)).toMatchObject({ status: 'IN_PROGRESS' });

    const completedJobId = await insertJob({ status: 'COMPLETED' });
    await expect(call(updateMyStatus, adminId, { jobId: completedJobId, status: 'IN_PROGRESS' }))
      .rejects.toThrow('This job can no longer be updated from the worker schedule');
  });
});

describe('live team sync — shared active checklists and idempotent room completion', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW_AFTER_7AM);
    await seed();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('lists a crew job checklist for teammates in additionalAssigneeIds, not just the primary assignee', async () => {
    const crewJobId = await insertJob({ assigneeId: cleanerId, additionalAssigneeIds: [cleaner2Id] });
    const crewInspectionId = await startChecklist(cleanerId, { type: 'CLEANING', jobId: crewJobId });
    expect(await db.get(crewJobId)).toMatchObject({ linkedInspectionId: crewInspectionId });
    const adminOwnId = await startChecklist(adminId, { type: 'CLEANING' });

    const ids = async (userId: string) =>
      (await call<Array<{ _id: string }>>(listActive, userId, {})).map(row => row._id).sort();

    expect(await ids(cleanerId)).toEqual([crewInspectionId]);
    // Teammate sees the exact same live checklist.
    expect(await ids(cleaner2Id)).toEqual([crewInspectionId]);
    // Not on the crew: sees nothing new.
    expect(await ids(inspectorId)).toEqual([]);
    // Admin sees every active checklist.
    expect(await ids(adminId)).toEqual([crewInspectionId, adminOwnId].sort());

    // An admin taking over the crew job keeps the whole crew on the live checklist.
    const takeoverJobId = await insertJob({ assigneeId: cleanerId, additionalAssigneeIds: [cleaner2Id] });
    const takeoverId = await startChecklist(adminId, { type: 'CLEANING', jobId: takeoverJobId, assigneeId: adminId });
    expect(await ids(cleaner2Id)).toEqual([crewInspectionId, takeoverId].sort());
    expect(await ids(cleanerId)).toEqual([crewInspectionId, takeoverId].sort());
  });

  it('roomInspections.complete is idempotent when two devices close the same room', async () => {
    const crewJobId = await insertJob({ assigneeId: cleanerId, additionalAssigneeIds: [cleaner2Id] });
    const inspectionId = await startChecklist(cleanerId, { type: 'CLEANING', jobId: crewJobId });
    const kitchen = db.rows('roomInspections').find(room => room.inspectionId === inspectionId && room.roomName === 'Kitchen')!;
    await db.patch(kitchen._id, { requiredPhotoMin: 1 });
    for (const task of db.rows('taskResults').filter(row => row.roomInspectionId === kitchen._id)) {
      await db.patch(task._id, { completed: true });
    }
    await db.insert('photos', { roomInspectionId: kitchen._id, inspectionId, storageId: '_storage:1', fileName: 'k.jpg' });

    await call(completeRoom, cleanerId, { roomInspectionId: kitchen._id });
    const firstClose = await db.get(kitchen._id);
    expect(firstClose).toMatchObject({ status: 'COMPLETED' });

    // The teammate's (or admin's) queued close replays later from another phone —
    // even after server state drifted — and must not surface a conflict.
    vi.setSystemTime(NOW_AFTER_7AM + 60_000);
    for (const photo of db.rows('photos')) await db.patch(photo._id, { roomInspectionId: 'roomInspections:gone' });
    await expect(call(completeRoom, cleaner2Id, { roomInspectionId: kitchen._id })).resolves.toBeUndefined();
    await expect(call(completeRoom, adminId, { roomInspectionId: kitchen._id })).resolves.toBeUndefined();
    expect(await db.get(kitchen._id)).toMatchObject({ status: 'COMPLETED', completedAt: firstClose!.completedAt });

    // Pending rooms still enforce the evidence rules.
    const bedroom = db.rows('roomInspections').find(room => room.inspectionId === inspectionId && room.status !== 'COMPLETED')!;
    await expect(call(completeRoom, cleanerId, { roomInspectionId: bedroom._id })).rejects.toThrow();
  });
});
