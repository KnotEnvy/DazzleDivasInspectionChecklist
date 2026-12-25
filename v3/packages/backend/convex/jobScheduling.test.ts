import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@convex-dev/auth/server", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getAuthUserId: async () => "users:admin",
}));

import { createManual, remove, reschedule } from "./jobs";
import { generateJobs } from "./scheduling";
import schema from "./schema";

type Row = Record<string, unknown> & { _id: string; _creationTime: number };
type Handler = { _handler: (ctx: unknown, args: unknown) => Promise<unknown> };

const HOUR = 60 * 60 * 1000;
const at = (iso: string) => Date.parse(iso);

/** In-memory stand-in for ctx.db. Index fields come from the real schema, so an unknown index fails here too. */
function fakeDb(seed: Record<string, Record<string, unknown>[]>) {
  const tables = new Map<string, Row[]>();
  let nextId = 0;
  const table = (name: string) => tables.get(name) ?? tables.set(name, []).get(name)!;
  const find = (id: string) => table(id.split(":")[0]).find((row) => row._id === id) ?? null;
  for (const [name, rows] of Object.entries(seed)) {
    table(name).push(...rows.map((row) => ({ _creationTime: 0, ...row }) as Row));
  }

  return {
    rows: table,
    get: async (id: string) => find(id),
    insert: async (name: string, value: Record<string, unknown>) => {
      const _id = `${name}:new${(nextId += 1)}`;
      table(name).push({ ...value, _id, _creationTime: 0 });
      return _id;
    },
    patch: async (id: string, value: Record<string, unknown>) => {
      Object.assign(find(id)!, value);
    },
    delete: async (id: string) => {
      table(id.split(":")[0]).splice(table(id.split(":")[0]).indexOf(find(id)!), 1);
    },
    query: (name: string) => ({
      withIndex: (index: string, build: (q: unknown) => unknown) => {
        const definition = (
          schema.tables as unknown as Record<
            string,
            { " indexes"(): { indexDescriptor: string; fields: string[] }[] }
          >
        )[name][" indexes"]().find((entry) => entry.indexDescriptor === index);
        if (!definition) {
          throw new Error(`No index ${index} on ${name}`);
        }
        const tests: ((row: Row) => boolean)[] = [];
        const q: Record<string, (field: string, bound: unknown) => unknown> = {};
        const operator = (matches: (value: number, bound: number) => boolean) => (field: string, bound: unknown) => {
          if (!definition.fields.includes(field)) {
            throw new Error(`Index ${index} does not cover ${field}`);
          }
          tests.push((row) => matches(row[field] as number, bound as number));
          return q;
        };
        q.eq = operator((value, bound) => value === bound);
        // A missing field sorts before every number in Convex, so it never matches a range
        q.gte = operator((value, bound) => value !== undefined && value >= bound);
        q.lte = operator((value, bound) => value !== undefined && value <= bound);
        build(q);
        return { collect: async () => table(name).filter((row) => tests.every((test) => test(row))) };
      },
    }),
  };
}

function setup(property: Record<string, unknown> = { timezone: "America/New_York" }) {
  const db = fakeDb({
    users: [{ _id: "users:admin", role: "ADMIN", isActive: true, name: "Admin" }],
    properties: [{ _id: "properties:p1", name: "Sample House", isActive: true, ...property }],
    servicePlans: [
      {
        _id: "servicePlans:s1",
        propertyId: "properties:p1",
        planType: "CLEANING",
        frequency: "WEEKLY",
        daysOfWeek: [1],
        timeWindowStart: "10:00",
        timeWindowEnd: "14:00",
        defaultDurationMinutes: 240,
        defaultAssigneeRole: "CLEANER",
        anchorDate: at("2027-01-04T15:00:00Z"),
        isActive: true,
      },
    ],
  });
  const call = (fn: unknown, args: unknown) => (fn as Handler)._handler({ db }, args);
  return {
    db,
    jobs: () => db.rows("jobs"),
    starts: () =>
      db
        .rows("jobs")
        .map((job) => new Date(job.scheduledStart as number).toISOString())
        .sort(),
    generate: () =>
      call(generateJobs, { from: at("2027-01-04T05:00:00Z"), to: at("2027-01-17T05:00:00Z") }) as Promise<{
        created: number;
        skippedExisting: number;
      }>,
    move: (jobId: string, start: string, extra = {}) =>
      call(reschedule, { jobId, scheduledStart: at(start), scheduledEnd: at(start) + 4 * HOUR, ...extra }),
    create: (start: string, extra = {}) =>
      call(createManual, {
        propertyId: "properties:p1",
        jobType: "CLEANING",
        scheduledStart: at(start),
        scheduledEnd: at(start) + 4 * HOUR,
        intakeSource: "MANUAL",
        ...extra,
      }),
    remove: (jobId: string) => call(remove, { jobId }),
  };
}

describe.each(["UTC", "America/New_York", "Asia/Tokyo"])("guest arrival deadline, server in %s", (serverZone) => {
  const original = process.env.TZ;
  beforeEach(() => {
    process.env.TZ = serverZone;
  });
  afterEach(() => {
    if (original === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = original;
    }
  });

  const deadline = async (property: Record<string, unknown>, start: string) => {
    const app = setup(property);
    await app.create(start, { isBackToBack: true });
    return new Date(app.jobs()[0].arrivalDeadline as number).toISOString();
  };

  it("is 4 PM at the property in winter and summer", async () => {
    expect(await deadline({ timezone: "America/New_York" }, "2027-01-08T15:00:00Z")).toBe("2027-01-08T21:00:00.000Z");
    expect(await deadline({ timezone: "America/New_York" }, "2027-07-08T14:00:00Z")).toBe("2027-07-08T20:00:00.000Z");
  });

  it("uses each property's own zone, and Eastern when none is set", async () => {
    expect(await deadline({ timezone: "America/Chicago" }, "2027-01-08T16:00:00Z")).toBe("2027-01-08T22:00:00.000Z");
    expect(await deadline({}, "2027-01-08T15:00:00Z")).toBe("2027-01-08T21:00:00.000Z");
  });

  it("stays on the property's day for an evening job, and on the day the clocks change", async () => {
    expect(await deadline({ timezone: "America/New_York" }, "2027-01-09T01:00:00Z")).toBe("2027-01-08T21:00:00.000Z");
    expect(await deadline({ timezone: "America/New_York" }, "2027-03-14T14:00:00Z")).toBe("2027-03-14T20:00:00.000Z");
  });

  it("moves with a rescheduled job", async () => {
    const app = setup();
    const jobId = (await app.create("2027-01-08T15:00:00Z", { isBackToBack: true })) as string;
    await app.move(jobId, "2027-01-11T15:00:00Z");
    expect(app.jobs()[0].arrivalDeadline).toBe(at("2027-01-11T21:00:00Z"));
  });
});

describe("generating plan jobs again", () => {
  it("adds nothing the second time", async () => {
    const app = setup();
    expect((await app.generate()).created).toBe(2);
    expect(await app.generate()).toMatchObject({ created: 0, skippedExisting: 2 });
  });

  it("does not refill the slot a job was moved out of", async () => {
    const app = setup();
    await app.generate();
    await app.move(app.jobs()[0]._id, "2027-01-06T15:00:00Z");
    expect((await app.generate()).created).toBe(0);
    expect(app.starts()).toEqual(["2027-01-06T15:00:00.000Z", "2027-01-11T15:00:00.000Z"]);
  });

  it("remembers the first slot through several moves, even past the generated window", async () => {
    const app = setup();
    await app.generate();
    const jobId = app.jobs()[0]._id;
    await app.move(jobId, "2027-01-06T15:00:00Z");
    await app.move(jobId, "2027-02-03T15:00:00Z");
    expect((await app.generate()).created).toBe(0);
  });

  it("still creates the other weeks of the plan", async () => {
    const app = setup();
    await app.generate();
    const [first, second] = app.jobs();
    await app.move(first._id, "2027-01-06T15:00:00Z");
    await app.remove(second._id);
    expect((await app.generate()).created).toBe(1);
  });

  it("leaves the slot alone when only the end time or the B2B flag changes", async () => {
    const app = setup();
    await app.generate();
    await app.move(app.jobs()[0]._id, "2027-01-04T15:00:00Z", { isBackToBack: true });
    expect(app.jobs()[0].planOccurrenceStart).toBeUndefined();
    expect((await app.generate()).created).toBe(0);
  });

  it("does not mark manual jobs as plan slots", async () => {
    const app = setup();
    const jobId = (await app.create("2027-01-04T15:00:00Z")) as string;
    await app.move(jobId, "2027-01-06T15:00:00Z");
    expect(app.jobs()[0].planOccurrenceStart).toBeUndefined();
  });
});
