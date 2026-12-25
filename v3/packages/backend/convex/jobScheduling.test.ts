import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@convex-dev/auth/server", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getAuthUserId: async () => "users:admin",
}));

import { createManual, reassign, remove, reschedule, updateStatus } from "./jobs";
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
          schema.tables as unknown as Record<string, { " indexes"(): { indexDescriptor: string; fields: string[] }[] }>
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
    users: [
      { _id: "users:admin", role: "ADMIN", isActive: true, name: "Admin" },
      { _id: "users:c1", role: "CLEANER", isActive: true, name: "Cleaner One" },
      { _id: "users:c2", role: "CLEANER", isActive: true, name: "Cleaner Two" },
    ],
    // The same unit number in two buildings
    properties: ["p1", "p2"].map((id) => ({
      _id: `properties:${id}`,
      name: "Unit 4",
      address: id === "p1" ? "1 Sample Street" : "2 Example Avenue",
      isActive: true,
      ...property,
    })),
    propertyAssignments: ["p1", "p2"].map((id) => ({
      _id: `propertyAssignments:${id}`,
      propertyId: `properties:${id}`,
      userId: id === "p1" ? "users:c1" : "users:c2",
      assignmentRole: "CLEANER",
      startDate: 0,
      isActive: true,
    })),
    servicePlans: ["s1", "s2"].map((id) => ({
      _id: `servicePlans:${id}`,
      propertyId: id === "s1" ? "properties:p1" : "properties:p2",
      planType: "CLEANING",
      frequency: "WEEKLY",
      daysOfWeek: [1],
      timeWindowStart: "10:00",
      timeWindowEnd: "14:00",
      defaultDurationMinutes: 240,
      defaultAssigneeRole: "CLEANER",
      anchorDate: at("2027-01-04T15:00:00Z"),
      isActive: id === "s1",
    })),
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
    generate: (to = "2027-01-17T05:00:00Z") =>
      call(generateJobs, { from: at("2027-01-04T05:00:00Z"), to: at(to) }) as Promise<{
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
    cancel: (jobId: string) => call(updateStatus, { jobId, status: "CANCELLED" }),
    assign: (jobId: string, ...assigneeIds: string[]) =>
      call(reassign, { jobId, assigneeId: assigneeIds[0], assigneeIds }),
    editPlan: (changes: Record<string, unknown>) => db.patch("servicePlans:s1", changes),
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
    expect(await deadline({ timezone: " " }, "2027-01-08T15:00:00Z")).toBe("2027-01-08T21:00:00.000Z");
  });

  it("names the problem when the property's zone is not a real one", async () => {
    await expect(deadline({ timezone: "Bad/Zone" }, "2027-01-08T15:00:00Z")).rejects.toThrow(/time zone "Bad\/Zone"/);
  });

  it("stays on the property's day for an evening job, and on the day the clocks change", async () => {
    expect(await deadline({ timezone: "America/New_York" }, "2027-01-09T01:00:00Z")).toBe("2027-01-08T21:00:00.000Z");
    expect(await deadline({ timezone: "America/New_York" }, "2027-03-14T14:00:00Z")).toBe("2027-03-14T20:00:00.000Z");
  });

  it.each([
    ["winter", "2027-01-08", "-05:00"],
    ["summer", "2027-07-08", "-04:00"],
  ])("falls between 15:59 and 16:01 in New York in %s", async (_season, day, offset) => {
    for (const start of ["10:00", "15:59", "16:01"]) {
      const app = setup();
      await app.create(`${day}T${start}:00${offset}`, { isBackToBack: true });
      const saved = app.jobs()[0].arrivalDeadline as number;
      expect(saved - at(`${day}T15:59:00${offset}`)).toBe(60_000);
      expect(at(`${day}T16:01:00${offset}`) - saved).toBe(60_000);
    }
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

  const FIRST_WEEK = "2027-01-10T05:00:00Z";

  it("does not lose a later week when an earlier job is moved onto its start time", async () => {
    const app = setup();
    await app.generate(FIRST_WEEK);
    await app.move(app.jobs()[0]._id, "2027-01-11T15:00:00Z");
    expect((await app.generate()).created).toBe(1);
    expect(app.starts()).toEqual(["2027-01-11T15:00:00.000Z", "2027-01-11T15:00:00.000Z"]);
    expect((await app.generate()).created).toBe(0);
  });

  it("does not add a job when the plan is then edited to match where the job was moved", async () => {
    const app = setup();
    await app.generate(FIRST_WEEK);
    await app.move(app.jobs()[0]._id, "2027-01-04T14:00:00Z");
    await app.editPlan({ timeWindowStart: "09:00" });
    expect((await app.generate(FIRST_WEEK)).created).toBe(0);
  });

  it("keeps the chosen cleaners on a moved job and leaves the next week alone", async () => {
    const app = setup();
    await app.generate();
    const [first, second] = app.jobs();
    const later = { ...second };
    await app.assign(first._id, "users:c2", "users:c1");
    await app.move(first._id, "2027-01-06T15:00:00Z");
    await app.generate();
    expect(app.jobs()).toHaveLength(2);
    expect(first).toMatchObject({ assigneeId: "users:c2", additionalAssigneeIds: ["users:c1"] });
    expect(second).toEqual(later);
    expect(second.assigneeId).toBe("users:c1");
  });

  it.each([false, true])(
    "keeps one cancelled visit cancelled and the next week booked (moved first: %s)",
    async (moved) => {
      const app = setup();
      await app.generate();
      const [first, second] = app.jobs();
      const later = { ...second };
      if (moved) {
        await app.move(first._id, "2027-01-06T15:00:00Z");
      }
      await app.cancel(first._id);
      expect((await app.generate()).created).toBe(0);
      expect(first).toMatchObject({ status: "CANCELLED", assigneeId: "users:c1" });
      expect(second).toEqual(later);
    },
  );
});

describe("bookings that only look like duplicates", () => {
  it("keeps two separate manual jobs in the same window, beside the plan job", async () => {
    const app = setup();
    await app.generate();
    const window = "2027-01-04T15:00:00Z";
    await app.create(window, { assigneeIds: ["users:c1"], clientLabel: "Request A" });
    await app.create(window, { assigneeIds: ["users:c1"], clientLabel: "Request B" });
    expect((await app.generate()).created).toBe(0);
    expect(app.starts().filter((start) => at(start) === at(window))).toHaveLength(3);
  });

  it("keeps a touch-up apart from the departure clean in the same window", async () => {
    const app = setup();
    const window = "2027-01-08T15:00:00Z";
    await app.create(window, { isBackToBack: true, notes: "Departure clean" });
    await app.create(window, { notes: "Tentative touch-up after the installer" });
    const [departure, touchUp] = app.jobs();
    await app.move(touchUp._id, "2027-01-09T15:00:00Z");
    expect(departure).toMatchObject({ scheduledStart: at(window), arrivalDeadline: at("2027-01-08T21:00:00Z") });
    expect(touchUp.arrivalDeadline).toBeUndefined();
    await app.cancel(touchUp._id);
    expect(departure.status).toBe("SCHEDULED");
  });

  it("treats the same unit number in two buildings as two places", async () => {
    const app = setup();
    await app.db.patch("servicePlans:s2", { isActive: true });
    expect((await app.generate()).created).toBe(4);
    const inBuilding = (id: string) => app.jobs().filter((job) => job.propertyId === `properties:${id}`);
    const other = inBuilding("p2").map((job) => ({ ...job }));
    await app.move(inBuilding("p1")[0]._id, "2027-01-06T15:00:00Z");
    await app.cancel(inBuilding("p1")[1]._id);
    expect((await app.generate()).created).toBe(0);
    expect(inBuilding("p2")).toEqual(other);
    expect(other.map((job) => job.assigneeId)).toEqual(["users:c2", "users:c2"]);
  });
});
