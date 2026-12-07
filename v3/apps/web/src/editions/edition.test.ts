import { afterEach, describe, expect, it, vi } from "vitest";
import type { Id } from "convex/_generated/dataModel";
import {
  DEFAULT_EDITION,
  EDITION_STORAGE_KEY,
  EDITIONS,
  getEditionMeta,
  getRouteModeCopy,
  nextEdition,
  parseEditionParam,
  readInitialEdition,
} from "@/editions/EditionContext";
import {
  computeOverallPercent,
  computeRoomPercent,
  getMomentumHeadline,
} from "@/editions/shared/useInspectionController";
import {
  canLaunchJobChecklist,
  getChecklistCtaLabel,
  workerFocusRank,
} from "@/editions/shared/useWorkerDashboardController";
import { getJobChecklistCardAction } from "@/editions/shared/useAdminTodayController";
import type { RoomSummaryItem, WorkerScheduleJob } from "@/editions/shared/types";

function makeRoom(overrides: Partial<RoomSummaryItem> = {}): RoomSummaryItem {
  return {
    _id: "room_1" as Id<"roomInspections">,
    roomName: "Kitchen",
    status: "PENDING",
    requiredPhotoMin: 2,
    completedTasks: 0,
    totalTasks: 4,
    photoCount: 0,
    ...overrides,
  };
}

function makeJob(overrides: Partial<WorkerScheduleJob> = {}): WorkerScheduleJob {
  return {
    _id: "job_1" as Id<"jobs">,
    propertyId: "prop_1" as Id<"properties">,
    scheduledStart: 1_700_000_000_000,
    scheduledEnd: 1_700_007_200_000,
    assigneeId: "user_1" as Id<"users">,
    propertyName: "123 Ocean Breeze",
    propertyAddress: "123 Ocean Breeze Dr",
    status: "SCHEDULED",
    jobType: "CLEANING",
    checklistType: "CLEANING",
    canStartChecklist: true,
    ...overrides,
  };
}

function stubBrowserWindow(search: string, initialStorage: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initialStorage));
  const localStorage = {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store.set(key, value);
    }),
  };

  vi.stubGlobal("window", {
    location: { search },
    localStorage,
  });

  return { store, localStorage };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("EDITIONS", () => {
  it("lists exactly the two winning modes with Spatial Bento first and as the default", () => {
    expect(EDITIONS.map((item) => item.id)).toEqual(["edition-2", "edition-1"]);
    expect(EDITIONS.map((item) => item.shortLabel)).toEqual(["Spatial Bento", "Focus Deck"]);
    expect(DEFAULT_EDITION).toBe("edition-2");
    expect(getEditionMeta("edition-1").shortLabel).toBe("Focus Deck");
    expect(getEditionMeta("edition-2").shortLabel).toBe("Spatial Bento");
  });
});

describe("parseEditionParam", () => {
  it("parses numeric, full, and alias identifiers for both modes", () => {
    for (const raw of ["2", "edition-2", "bento", "spatial"]) {
      expect(parseEditionParam(raw)).toBe("edition-2");
    }
    for (const raw of ["1", "edition-1", "focus", "deck"]) {
      expect(parseEditionParam(raw)).toBe("edition-1");
    }
  });

  it("maps the retired Butterfly Story edition to Spatial Bento", () => {
    expect(parseEditionParam("3")).toBe("edition-2");
    expect(parseEditionParam("edition-3")).toBe("edition-2");
    expect(parseEditionParam("story")).toBe("edition-2");
  });

  it("normalizes surrounding whitespace and letter casing", () => {
    expect(parseEditionParam("  FOCUS ")).toBe("edition-1");
    expect(parseEditionParam("Edition-2")).toBe("edition-2");
    expect(parseEditionParam(" DeCk\t")).toBe("edition-1");
    expect(parseEditionParam("  StOrY\n")).toBe("edition-2");
  });

  it("returns null for invalid, empty, null, or undefined values", () => {
    expect(parseEditionParam(null)).toBeNull();
    expect(parseEditionParam(undefined)).toBeNull();
    expect(parseEditionParam("")).toBeNull();
    expect(parseEditionParam("   ")).toBeNull();
    expect(parseEditionParam("0")).toBeNull();
    expect(parseEditionParam("4")).toBeNull();
    expect(parseEditionParam("edition-4")).toBeNull();
    expect(parseEditionParam("classic")).toBeNull();
  });
});

describe("nextEdition", () => {
  it("toggles cleanly between Spatial Bento and Focus Deck", () => {
    expect(nextEdition("edition-2")).toBe("edition-1");
    expect(nextEdition("edition-1")).toBe("edition-2");
    expect(nextEdition(nextEdition("edition-2"))).toBe("edition-2");
  });
});

describe("readInitialEdition", () => {
  it("gives URL ?edition=1 precedence over localStorage and persists the URL choice", () => {
    const { store, localStorage } = stubBrowserWindow("?edition=1", {
      [EDITION_STORAGE_KEY]: "edition-2",
    });

    expect(readInitialEdition()).toBe("edition-1");
    expect(localStorage.setItem).toHaveBeenCalledWith(EDITION_STORAGE_KEY, "edition-1");
    expect(store.get(EDITION_STORAGE_KEY)).toBe("edition-1");
  });

  it("supports mode aliases in URL params", () => {
    const { store } = stubBrowserWindow("?edition=spatial", {
      [EDITION_STORAGE_KEY]: "edition-1",
    });

    expect(readInitialEdition()).toBe("edition-2");
    expect(store.get(EDITION_STORAGE_KEY)).toBe("edition-2");
  });

  it("maps a legacy ?edition=3 bookmark to Spatial Bento", () => {
    const { store } = stubBrowserWindow("?edition=3", {
      [EDITION_STORAGE_KEY]: "edition-1",
    });

    expect(readInitialEdition()).toBe("edition-2");
    expect(store.get(EDITION_STORAGE_KEY)).toBe("edition-2");
  });

  it("falls back to localStorage when the URL param is absent or invalid", () => {
    stubBrowserWindow("", { [EDITION_STORAGE_KEY]: "edition-1" });
    expect(readInitialEdition()).toBe("edition-1");

    stubBrowserWindow("?edition=unknown", { [EDITION_STORAGE_KEY]: "focus" });
    expect(readInitialEdition()).toBe("edition-1");
  });

  it("rewrites a legacy stored edition-3 preference to edition-2", () => {
    const { store, localStorage } = stubBrowserWindow("", {
      [EDITION_STORAGE_KEY]: "edition-3",
    });

    expect(readInitialEdition()).toBe("edition-2");
    expect(localStorage.setItem).toHaveBeenCalledWith(EDITION_STORAGE_KEY, "edition-2");
    expect(store.get(EDITION_STORAGE_KEY)).toBe("edition-2");
  });

  it("does not rewrite storage when the stored value is already canonical", () => {
    const { localStorage } = stubBrowserWindow("", { [EDITION_STORAGE_KEY]: "edition-1" });
    expect(readInitialEdition()).toBe("edition-1");
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });

  it("defaults to edition-2 when neither URL nor localStorage has a valid edition", () => {
    stubBrowserWindow("");
    expect(readInitialEdition()).toBe("edition-2");

    stubBrowserWindow("?edition=99", { [EDITION_STORAGE_KEY]: "not-an-edition" });
    expect(readInitialEdition()).toBe("edition-2");
  });

  it("returns edition-2 safely when window is unavailable or localStorage throws", () => {
    expect(readInitialEdition()).toBe("edition-2");

    vi.stubGlobal("window", {
      location: { search: "" },
      localStorage: {
        getItem: () => {
          throw new Error("Storage blocked");
        },
        setItem: () => {
          throw new Error("Storage blocked");
        },
      },
    });
    expect(readInitialEdition()).toBe("edition-2");
  });
});

describe("getRouteModeCopy", () => {
  it("names the two modes for dispatch, finance, and checklist screens", () => {
    expect(getRouteModeCopy("/schedule").modes["edition-2"].name).toBe("Dispatch Cockpit");
    expect(getRouteModeCopy("/schedule/").modes["edition-1"].name).toBe("Guided List");
    expect(getRouteModeCopy("/finance").modes["edition-2"].name).toBe("Executive Bento");
    expect(getRouteModeCopy("/finance").modes["edition-1"].name).toBe("Guided Ledger");
    expect(getRouteModeCopy("/checklists/abc123").modes["edition-2"].name).toBe("House Map");
    expect(getRouteModeCopy("/checklists/abc123").modes["edition-1"].name).toBe("One-Thumb Deck");
  });

  it("distinguishes the checklist list from a single checklist", () => {
    expect(getRouteModeCopy("/checklists/active").area).toBe("Checklists");
    expect(getRouteModeCopy("/checklists/xyz").area).toBe("Checklist");
  });

  it("matches admin sub-routes before the generic admin copy", () => {
    expect(getRouteModeCopy("/admin/inbox").area).toBe("Work Orders");
    expect(getRouteModeCopy("/admin/properties").area).toBe("Properties");
    expect(getRouteModeCopy("/admin/copilot").area).toBe("Copilot");
    expect(getRouteModeCopy("/admin/copilot").modes["edition-2"].name).toBe("Copilot Studio");
    expect(getRouteModeCopy("/admin/copilot").modes["edition-1"].name).toBe("Guided Copilot");
    expect(getRouteModeCopy("/admin").area).toBe("Admin");
  });

  it("uses role-specific copy on the Today dashboard", () => {
    expect(getRouteModeCopy("/", true).modes["edition-2"].name).toBe("Live Ops Cockpit");
    expect(getRouteModeCopy("/", false).modes["edition-2"].name).toBe("Jewel Runway");
  });

  it("falls back to generic mode names on unknown routes", () => {
    const copy = getRouteModeCopy("/history");
    expect(copy.area).toBe("Workspace");
    expect(copy.modes["edition-2"].name).toBe("Spatial Bento");
    expect(copy.modes["edition-1"].name).toBe("Focus Deck");
  });
});

describe("computeRoomPercent", () => {
  it("returns 0 for a pending room with no completed work or zero total units", () => {
    expect(computeRoomPercent(makeRoom())).toBe(0);
    expect(
      computeRoomPercent(makeRoom({ totalTasks: 0, requiredPhotoMin: 0, completedTasks: 0, photoCount: 0 }))
    ).toBe(0);
  });

  it("calculates partial task and photo progress accurately", () => {
    // 2 of 4 tasks + 1 of 2 photos = 3 / 6 = 50%
    expect(
      computeRoomPercent(makeRoom({ completedTasks: 2, totalTasks: 4, photoCount: 1, requiredPhotoMin: 2 }))
    ).toBe(50);

    // 3 of 4 tasks + 2 of 2 photos = 5 / 6 = 83.33% -> 83%
    expect(
      computeRoomPercent(makeRoom({ completedTasks: 3, totalTasks: 4, photoCount: 2, requiredPhotoMin: 2 }))
    ).toBe(83);
  });

  it("caps extra photos at requiredPhotoMin so extra photos do not inflate task progress", () => {
    // 1 of 4 tasks + min(9, 2) photos = 3 / 6 = 50%
    expect(
      computeRoomPercent(makeRoom({ completedTasks: 1, totalTasks: 4, photoCount: 9, requiredPhotoMin: 2 }))
    ).toBe(50);

    // 0 of 3 tasks + 5 photos when requiredPhotoMin is 0 => 0%
    expect(
      computeRoomPercent(makeRoom({ completedTasks: 0, totalTasks: 3, photoCount: 5, requiredPhotoMin: 0 }))
    ).toBe(0);
  });

  it("returns 100 for completed rooms regardless of underlying counts", () => {
    expect(
      computeRoomPercent(makeRoom({ status: "COMPLETED", completedTasks: 0, photoCount: 0 }))
    ).toBe(100);
  });
});

describe("computeOverallPercent", () => {
  it("returns 0 for an empty room list", () => {
    expect(computeOverallPercent([])).toBe(0);
  });

  it("aggregates pending, partial, extra-photo-capped, and completed rooms", () => {
    const rooms = [
      // COMPLETED: 4 + 2 = 6 units, 6 done
      makeRoom({
        _id: "r1" as Id<"roomInspections">,
        status: "COMPLETED",
        totalTasks: 4,
        completedTasks: 4,
        requiredPhotoMin: 2,
        photoCount: 2,
      }),
      // Partial with extra photos: 4 + 2 = 6 units, 1 + min(7, 2) = 3 done
      makeRoom({
        _id: "r2" as Id<"roomInspections">,
        status: "PENDING",
        totalTasks: 4,
        completedTasks: 1,
        requiredPhotoMin: 2,
        photoCount: 7,
      }),
      // Pending untouched: 2 + 1 = 3 units, 0 done
      makeRoom({
        _id: "r3" as Id<"roomInspections">,
        status: "PENDING",
        totalTasks: 2,
        completedTasks: 0,
        requiredPhotoMin: 1,
        photoCount: 0,
      }),
    ];

    // Total units = 15, done = 9 -> 60%
    expect(computeOverallPercent(rooms)).toBe(60);
  });

  it("returns 100 when all rooms are completed, including zero-unit rooms", () => {
    const rooms = [
      makeRoom({
        _id: "r1" as Id<"roomInspections">,
        status: "COMPLETED",
        totalTasks: 0,
        completedTasks: 0,
        requiredPhotoMin: 0,
        photoCount: 0,
      }),
      makeRoom({
        _id: "r2" as Id<"roomInspections">,
        status: "COMPLETED",
        totalTasks: 3,
        completedTasks: 3,
        requiredPhotoMin: 1,
        photoCount: 4,
      }),
    ];

    expect(computeOverallPercent(rooms)).toBe(100);
  });
});

describe("getMomentumHeadline", () => {
  it("returns the matching motivational milestone headline for each threshold", () => {
    expect(getMomentumHeadline(0, 4)).toBe("Ready to make this home dazzle!");
    expect(getMomentumHeadline(1, 4)).toBe("Great start! Every tap builds shine.");
    expect(getMomentumHeadline(39, 3)).toBe("Great start! Every tap builds shine.");
    expect(getMomentumHeadline(40, 3)).toBe("Awesome rhythm — keep flowing!");
    expect(getMomentumHeadline(74, 2)).toBe("Awesome rhythm — keep flowing!");
    expect(getMomentumHeadline(75, 1)).toBe("Home stretch — finish strong!");
    expect(getMomentumHeadline(99, 1)).toBe("Home stretch — finish strong!");
    expect(getMomentumHeadline(100, 1)).toBe("Every room sparkles — ready to finish!");
    expect(getMomentumHeadline(80, 0)).toBe("Every room sparkles — ready to finish!");
  });
});

describe("canLaunchJobChecklist", () => {
  it("returns false for null, completed, or cancelled jobs even with a linked checklist", () => {
    expect(canLaunchJobChecklist(null)).toBe(false);
    expect(
      canLaunchJobChecklist(
        makeJob({
          status: "COMPLETED",
          linkedInspectionId: "insp_1" as Id<"inspections">,
        })
      )
    ).toBe(false);
    expect(
      canLaunchJobChecklist(
        makeJob({
          status: "CANCELLED",
          linkedInspectionId: "insp_1" as Id<"inspections">,
        })
      )
    ).toBe(false);
  });

  it("allows resuming any non-terminal job that already has a linked inspection", () => {
    expect(
      canLaunchJobChecklist(
        makeJob({
          status: "IN_PROGRESS",
          linkedInspectionId: "insp_1" as Id<"inspections">,
          canStartChecklist: false,
          assigneeId: undefined,
        })
      )
    ).toBe(true);
  });

  it("requires assigneeId, non-null checklistType, and canStartChecklist when starting fresh", () => {
    expect(canLaunchJobChecklist(makeJob())).toBe(true);
    expect(canLaunchJobChecklist(makeJob({ assigneeId: undefined }))).toBe(false);
    expect(canLaunchJobChecklist(makeJob({ checklistType: null }))).toBe(false);
    expect(canLaunchJobChecklist(makeJob({ canStartChecklist: false }))).toBe(false);
  });

  it("lets admins launch unassigned jobs from My Schedule while workers stay gated", () => {
    const unassignedJob = makeJob({ assigneeId: undefined });
    expect(canLaunchJobChecklist(unassignedJob)).toBe(false);
    expect(canLaunchJobChecklist(unassignedJob, { isAdmin: false })).toBe(false);
    expect(canLaunchJobChecklist(unassignedJob, { isAdmin: true })).toBe(true);
    expect(canLaunchJobChecklist(makeJob({ assigneeId: undefined, checklistType: null }), { isAdmin: true })).toBe(false);
    expect(canLaunchJobChecklist(makeJob({ assigneeId: undefined, canStartChecklist: false }), { isAdmin: true })).toBe(false);
    expect(canLaunchJobChecklist(makeJob({ assigneeId: undefined, status: "COMPLETED" }), { isAdmin: true })).toBe(false);
  });
});

describe("getJobChecklistCardAction", () => {
  const base = { status: "SCHEDULED" as const, checklistType: "CLEANING", linkedInspectionId: undefined };

  it("offers Start Checklist on open, checklist-eligible jobs without a checklist", () => {
    expect(getJobChecklistCardAction(base)).toBe("start");
    expect(getJobChecklistCardAction({ ...base, status: "BLOCKED" })).toBe("start");
    expect(getJobChecklistCardAction({ ...base, checklistType: null })).toBeNull();
    expect(getJobChecklistCardAction({ ...base, status: "COMPLETED" })).toBeNull();
    expect(getJobChecklistCardAction({ ...base, status: "CANCELLED" })).toBeNull();
  });

  it("links to the live checklist when one exists and the main action doesn't already", () => {
    expect(getJobChecklistCardAction({ ...base, linkedInspectionId: "insp_1" })).toBe("resume");
    expect(getJobChecklistCardAction({ ...base, status: "IN_PROGRESS", linkedInspectionId: "insp_1" })).toBeNull();
  });
});

describe("getChecklistCtaLabel", () => {
  it("returns default, queued, start, and resume labels for cleaners and inspectors", () => {
    expect(getChecklistCtaLabel(null)).toBe("Open Checklist");
    expect(getChecklistCtaLabel(makeJob(), false, true)).toBe("Checklist Queued");

    expect(getChecklistCtaLabel(makeJob({ checklistType: "CLEANING" }), false)).toBe(
      "Start Checklist"
    );
    expect(
      getChecklistCtaLabel(
        makeJob({
          checklistType: "CLEANING",
          linkedInspectionId: "insp_1" as Id<"inspections">,
        }),
        false
      )
    ).toBe("Resume Checklist");

    expect(getChecklistCtaLabel(makeJob({ checklistType: "INSPECTION" }), false)).toBe(
      "Start Inspection"
    );
    expect(
      getChecklistCtaLabel(
        makeJob({
          checklistType: "INSPECTION",
          linkedInspectionId: "insp_2" as Id<"inspections">,
        }),
        false
      )
    ).toBe("Resume Inspection");

    expect(getChecklistCtaLabel(makeJob({ checklistType: "CLEANING" }), true)).toBe(
      "Start Inspection"
    );
    expect(
      getChecklistCtaLabel(
        makeJob({
          checklistType: "CLEANING",
          linkedInspectionId: "insp_3" as Id<"inspections">,
        }),
        true
      )
    ).toBe("Resume Inspection");
  });
});

describe("workerFocusRank", () => {
  const now = 1_700_000_000_000;

  it("prioritizes active linked checklists first, then active, blocked, and scheduled jobs", () => {
    const activeLinked = makeJob({
      _id: "active_linked" as Id<"jobs">,
      status: "IN_PROGRESS",
      linkedInspectionId: "insp_a" as Id<"inspections">,
    });
    const activePlain = makeJob({
      _id: "active_plain" as Id<"jobs">,
      status: "IN_PROGRESS",
    });
    const blockedLinked = makeJob({
      _id: "blocked_linked" as Id<"jobs">,
      status: "BLOCKED",
      linkedInspectionId: "insp_b" as Id<"inspections">,
    });
    const blockedPlain = makeJob({
      _id: "blocked_plain" as Id<"jobs">,
      status: "BLOCKED",
    });
    const scheduledLinked = makeJob({
      _id: "scheduled_linked" as Id<"jobs">,
      status: "SCHEDULED",
      linkedInspectionId: "insp_c" as Id<"inspections">,
      scheduledStart: now + 60_000,
    });
    const scheduledDue = makeJob({
      _id: "scheduled_due" as Id<"jobs">,
      status: "SCHEDULED",
      scheduledStart: now,
    });
    const scheduledFuture = makeJob({
      _id: "scheduled_future" as Id<"jobs">,
      status: "SCHEDULED",
      scheduledStart: now + 3_600_000,
    });

    expect(workerFocusRank(activeLinked, now)).toBe(0);
    expect(workerFocusRank(activePlain, now)).toBe(1);
    expect(workerFocusRank(blockedLinked, now)).toBe(2);
    expect(workerFocusRank(blockedPlain, now)).toBe(3);
    expect(workerFocusRank(scheduledLinked, now)).toBe(4);
    expect(workerFocusRank(scheduledDue, now)).toBe(5);
    expect(workerFocusRank(scheduledFuture, now)).toBe(6);

    const unsorted = [
      scheduledFuture,
      blockedPlain,
      scheduledDue,
      activePlain,
      scheduledLinked,
      blockedLinked,
      activeLinked,
    ];
    const sortedIds = unsorted
      .slice()
      .sort((a, b) => workerFocusRank(a, now) - workerFocusRank(b, now))
      .map((job) => job._id);

    expect(sortedIds).toEqual([
      "active_linked",
      "active_plain",
      "blocked_linked",
      "blocked_plain",
      "scheduled_linked",
      "scheduled_due",
      "scheduled_future",
    ]);
  });
});
