/**
 * Day-sequence ordering for worker job cards: earliest start first, stable for
 * ties, and anything without a usable start time at the end.
 */

type Schedulable = { scheduledStart?: number | null };

export function hasScheduledTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** Returns a new array; the input is not mutated. */
export function sortJobsByStart<T extends Schedulable>(jobs: readonly T[]): T[] {
  return jobs
    .map((job, index) => ({ job, index }))
    .sort((a, b) => {
      const aTimed = hasScheduledTime(a.job.scheduledStart);
      const bTimed = hasScheduledTime(b.job.scheduledStart);
      if (aTimed && bTimed) {
        const delta = (a.job.scheduledStart as number) - (b.job.scheduledStart as number);
        if (delta !== 0) return delta;
      } else if (aTimed !== bTimed) {
        return aTimed ? -1 : 1;
      }
      return a.index - b.index;
    })
    .map((entry) => entry.job);
}

export type DayStop<T> = {
  job: T;
  /** 1-based position in the day's sequence. */
  order: number;
  total: number;
};

/** Sorted jobs with their 1-based stop number, ready to render as a sequence. */
export function buildDaySequence<T extends Schedulable>(jobs: readonly T[]): DayStop<T>[] {
  const sorted = sortJobsByStart(jobs);
  return sorted.map((job, index) => ({ job, order: index + 1, total: sorted.length }));
}
