import { describe, expect, it } from "vitest";
import { buildDaySequence, hasScheduledTime, sortJobsByStart } from "@/lib/dayOrder";

const at = (hour: number, minute = 0) => new Date(2026, 11, 14, hour, minute).getTime();

describe("sortJobsByStart", () => {
  it("orders jobs by scheduled start time", () => {
    const jobs = [
      { id: "noon", scheduledStart: at(12) },
      { id: "early", scheduledStart: at(8, 30) },
      { id: "late", scheduledStart: at(15) },
    ];
    expect(sortJobsByStart(jobs).map((job) => job.id)).toEqual(["early", "noon", "late"]);
  });

  it("keeps the incoming order for jobs that start at the same time", () => {
    const jobs = [
      { id: "b", scheduledStart: at(9) },
      { id: "first", scheduledStart: at(8) },
      { id: "a", scheduledStart: at(9) },
      { id: "c", scheduledStart: at(9) },
    ];
    expect(sortJobsByStart(jobs).map((job) => job.id)).toEqual(["first", "b", "a", "c"]);
  });

  it("puts jobs without a usable start time last, in their incoming order", () => {
    const jobs = [
      { id: "nan", scheduledStart: Number.NaN },
      { id: "ten", scheduledStart: at(10) },
      { id: "missing" },
      { id: "null", scheduledStart: null },
      { id: "zero", scheduledStart: 0 },
      { id: "eight", scheduledStart: at(8) },
    ];
    expect(sortJobsByStart(jobs).map((job) => job.id)).toEqual(["eight", "ten", "nan", "missing", "null", "zero"]);
  });

  it("does not mutate the input", () => {
    const jobs = [{ scheduledStart: at(12) }, { scheduledStart: at(8) }];
    const snapshot = [...jobs];
    sortJobsByStart(jobs);
    expect(jobs).toEqual(snapshot);
  });
});

describe("buildDaySequence", () => {
  it("numbers the stops in day order", () => {
    const sequence = buildDaySequence([
      { id: "second", scheduledStart: at(13) },
      { id: "first", scheduledStart: at(9) },
    ]);
    expect(sequence.map(({ job, order, total }) => [job.id, order, total])).toEqual([
      ["first", 1, 2],
      ["second", 2, 2],
    ]);
  });

  it("returns an empty sequence for an empty day", () => {
    expect(buildDaySequence([])).toEqual([]);
  });
});

describe("hasScheduledTime", () => {
  it("accepts only finite positive timestamps", () => {
    expect(hasScheduledTime(at(9))).toBe(true);
    for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, null, undefined, "9:00"]) {
      expect(hasScheduledTime(value)).toBe(false);
    }
  });
});
