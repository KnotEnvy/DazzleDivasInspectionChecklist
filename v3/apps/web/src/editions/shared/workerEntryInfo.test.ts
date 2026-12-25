import { describe, expect, it } from "vitest";
import type { Id } from "convex/_generated/dataModel";
import {
  pickJobEntryInfo,
  pickListEntryInfo,
  selectEntryLookupJobIds,
} from "@/editions/shared/useWorkerDashboardController";
import type { JobStatus } from "@/editions/shared/types";

const DAY = 24 * 60 * 60 * 1000;
const TODAY = new Date(2026, 11, 14).getTime();

function job(id: string, scheduledStart: number, status: JobStatus = "SCHEDULED") {
  return { _id: id as Id<"jobs">, scheduledStart, status };
}

describe("pickJobEntryInfo", () => {
  it("returns trimmed address and entry details from a job detail", () => {
    expect(
      pickJobEntryInfo({
        property: {
          name: "Townhouse",
          address: " 208 Cypress View Dr, Kissimmee, FL ",
          entryMethod: " Smart lock ",
          accessInstructions: " Use smart lock code 2468. ",
        },
      })
    ).toEqual({
      address: "208 Cypress View Dr, Kissimmee, FL",
      entryMethod: "Smart lock",
      accessInstructions: "Use smart lock code 2468.",
    });
  });

  it("keeps the address when no entry details are on file", () => {
    expect(pickJobEntryInfo({ property: { name: "Studio", address: "14 Juniper Walk" } })).toEqual({
      address: "14 Juniper Walk",
      entryMethod: undefined,
      accessInstructions: undefined,
    });
  });

  it("returns null when there is nothing usable", () => {
    expect(pickJobEntryInfo(undefined)).toBeNull();
    expect(pickJobEntryInfo(null)).toBeNull();
    expect(pickJobEntryInfo({ property: null })).toBeNull();
    expect(
      pickJobEntryInfo({ property: { name: "Blank", address: "  ", entryMethod: "", accessInstructions: " " } })
    ).toBeNull();
  });
});

describe("selectEntryLookupJobIds", () => {
  it("looks up today-onward jobs first in start order, then carried-over work", () => {
    const jobs = [
      job("overdue", TODAY - DAY),
      job("tomorrow", TODAY + DAY + 9 * 60 * 60 * 1000),
      job("today-pm", TODAY + 14 * 60 * 60 * 1000),
      job("today-am", TODAY + 8 * 60 * 60 * 1000),
    ];
    expect(selectEntryLookupJobIds(jobs, TODAY)).toEqual(["today-am", "today-pm", "tomorrow", "overdue"]);
  });

  it("skips completed and cancelled jobs", () => {
    const jobs = [
      job("done", TODAY + 1, "COMPLETED"),
      job("cancelled", TODAY + 2, "CANCELLED"),
      job("live", TODAY + 3, "IN_PROGRESS"),
      job("blocked", TODAY + 4, "BLOCKED"),
    ];
    expect(selectEntryLookupJobIds(jobs, TODAY)).toEqual(["live", "blocked"]);
  });

  it("caps the number of lookups, keeping the nearest upcoming jobs", () => {
    const jobs = Array.from({ length: 10 }, (_, index) => job(`job-${index}`, TODAY + (10 - index) * 1_000));
    expect(selectEntryLookupJobIds(jobs, TODAY, 3)).toEqual(["job-9", "job-8", "job-7"]);
    expect(selectEntryLookupJobIds(jobs, TODAY, 0)).toEqual([]);
    expect(selectEntryLookupJobIds([], TODAY)).toEqual([]);
  });
});

describe("pickListEntryInfo", () => {
  it("reads entry fields carried on schedule list items", () => {
    expect(
      pickListEntryInfo({
        propertyAddress: " 1 Main St ",
        propertyEntryMethod: "Lockbox",
        propertyAccessInstructions: " Lockbox code 4821 ",
      })
    ).toEqual({ address: "1 Main St", entryMethod: "Lockbox", accessInstructions: "Lockbox code 4821" });
  });

  it("returns null for older list payloads without entry fields", () => {
    expect(pickListEntryInfo({ propertyAddress: "1 Main St" })).toBeNull();
    expect(
      pickListEntryInfo({ propertyAddress: "1 Main St", propertyEntryMethod: "  ", propertyAccessInstructions: "" })
    ).toBeNull();
  });
});
