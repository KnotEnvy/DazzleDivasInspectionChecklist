import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OutboxItem, UploadPhotoOutboxItem } from "@/lib/offlineOutbox";
import { buildProvisionalChecklistRecord } from "@/lib/offlineProvisionalChecklist";

const state = vi.hoisted(() => ({
  items: [] as OutboxItem[],
  provisionalMap: new Map<string, ReturnType<typeof buildProvisionalChecklistRecord>>(),
  syncedLocalIds: new Map<string, string>(),
}));

vi.mock("convex/_generated/api", () => ({
  api: {
    inspections: {
      create: "inspections:create",
      complete: "inspections:complete",
      getFullById: "inspections:getFullById",
      getById: "inspections:getById",
    },
    taskResults: {
      setCompleted: "taskResults:setCompleted",
      setIssue: "taskResults:setIssue",
    },
    roomInspections: {
      getById: "roomInspections:getById",
      updateNotes: "roomInspections:updateNotes",
      complete: "roomInspections:complete",
    },
    photos: {
      generateUploadUrl: "photos:generateUploadUrl",
      save: "photos:save",
      remove: "photos:remove",
    },
    jobs: {
      updateMyStatus: "jobs:updateMyStatus",
    },
  },
}));

vi.mock("@/lib/offlineProvisionalChecklist", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/offlineProvisionalChecklist")>();
  return {
    ...actual,
    getProvisionalChecklist: vi.fn(async (id: string) => state.provisionalMap.get(id) ?? null),
    markProvisionalChecklistSynced: vi.fn(async (localId: string, serverId: string) => {
      state.syncedLocalIds.set(localId, serverId);
    }),
  };
});

vi.mock("@/lib/offlineOutbox", () => ({
  describeOutboxItem: (item: OutboxItem) => `Queued ${item.type}`,
  resetProcessingItemsToQueued: vi.fn(async () => undefined),
  getOutboxItems: vi.fn(async () =>
    state.items
      .filter((item) => item.status !== "SYNCED")
      .sort((a, b) => a.createdAt - b.createdAt)
  ),
  setOutboxItemProcessing: vi.fn(async (id: string) => {
    const found = state.items.find((item) => item.id === id);
    if (!found || (found.status !== "QUEUED" && found.status !== "FAILED")) return undefined;
    const claimed = { ...found, status: "PROCESSING" } as OutboxItem;
    state.items = state.items.map((item) => (item.id === id ? claimed : item));
    return claimed;
  }),
  setOutboxItemResult: vi.fn(
    async (
      id: string,
      params: { status: "SYNCED" | "FAILED" | "CONFLICT" | "QUEUED"; lastError?: string; resultId?: string }
    ) => {
      state.items = state.items.map((item) =>
        item.id === id
          ? {
              ...item,
              status: params.status,
              lastError: params.lastError,
              resultId: params.resultId ?? item.resultId,
            }
          : item
      );
    }
  ),
  setPhotoUploadReceipt: vi.fn(async (id: string, storageId: string) => {
    state.items = state.items.map((item) =>
      item.id === id && item.type === "UPLOAD_PHOTO"
        ? { ...item, payload: { ...item.payload, uploadStorageId: storageId } }
        : item
    );
  }),
  remapProvisionalOutboxIds: vi.fn(
    async (mapping: {
      inspectionIdMap: Map<string, string>;
      roomIdMap: Map<string, string>;
      taskIdMap: Map<string, string>;
    }) => {
      let count = 0;
      state.items = state.items.map((item) => {
        if (item.status === "SYNCED") return item;
        const payload = { ...item.payload } as Record<string, unknown>;
        let changed = false;
        if (typeof payload.inspectionId === "string" && mapping.inspectionIdMap.has(payload.inspectionId)) {
          payload.inspectionId = mapping.inspectionIdMap.get(payload.inspectionId);
          changed = true;
        }
        if (typeof payload.roomInspectionId === "string" && mapping.roomIdMap.has(payload.roomInspectionId)) {
          payload.roomInspectionId = mapping.roomIdMap.get(payload.roomInspectionId);
          changed = true;
        }
        if (typeof payload.taskResultId === "string" && mapping.taskIdMap.has(payload.taskResultId)) {
          payload.taskResultId = mapping.taskIdMap.get(payload.taskResultId);
          changed = true;
        }
        if (changed) count += 1;
        return changed ? ({ ...item, payload } as OutboxItem) : item;
      });
      return count;
    }
  ),
}));

import { flushOfflineOutbox } from "@/lib/offlineReplay";

describe("turbo offline replay (parallel photos + provisional checklist reconciliation)", () => {
  beforeEach(() => {
    state.items = [];
    state.provisionalMap.clear();
    state.syncedLocalIds.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uploads up to photoConcurrency photos in parallel while holding room completion until all finish", async () => {
    const bytes = new TextEncoder().encode("img").buffer as ArrayBuffer;
    const makePhoto = (idx: number): UploadPhotoOutboxItem => ({
      id: `photo-${idx}`,
      type: "UPLOAD_PHOTO",
      createdAt: idx,
      updatedAt: idx,
      attempts: 0,
      status: "QUEUED",
      payload: {
        inspectionId: "insp-1",
        roomInspectionId: "room-1",
        localPhotoId: `local-photo:${idx}`,
        file: new Blob(["img"], { type: "image/jpeg" }),
        fileBytes: bytes,
        fileName: `photo-${idx}.jpg`,
        fileSize: 3,
        mimeType: "image/jpeg",
      },
    });

    state.items = [
      makePhoto(1),
      makePhoto(2),
      makePhoto(3),
      {
        id: "complete-room-1",
        type: "COMPLETE_ROOM",
        createdAt: 10,
        updatedAt: 10,
        attempts: 0,
        status: "QUEUED",
        payload: { inspectionId: "insp-1", roomInspectionId: "room-1" },
      },
    ];

    let activeFetches = 0;
    let peakFetches = 0;
    const events: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        activeFetches += 1;
        peakFetches = Math.max(peakFetches, activeFetches);
        await new Promise((resolve) => setTimeout(resolve, 15));
        activeFetches -= 1;
        return {
          ok: true,
          json: async () => ({ storageId: `storage-${url}` }),
        };
      })
    );

    const client = {
      mutation: vi.fn(async (fn: string, args: Record<string, unknown>) => {
        events.push(fn);
        if (fn === "photos:generateUploadUrl") return `https://upload.test/${Math.random()}`;
        if (fn === "photos:save") return `saved-${String(args.localPhotoId)}`;
        return undefined;
      }),
    };

    const result = await flushOfflineOutbox(client as never, { photoConcurrency: 3 });
    expect(result.synced).toBe(4);
    expect(result.failed).toBe(0);
    expect(peakFetches).toBe(3);
    // Room completion runs strictly AFTER all 3 photos finish saving
    expect(events[events.length - 1]).toBe("roomInspections:complete");
  });

  it("reconciles an entire offline-started provisional checklist end-to-end in one flush", async () => {
    const provisional = buildProvisionalChecklistRecord({
      ownerId: "user-1",
      propertyId: "prop-1",
      propertyName: "Coastal Retreat",
      type: "CLEANING",
      jobId: "job-42",
      assigneeName: "Maria",
      templateRooms: [
        {
          roomName: "Kitchen",
          requiredPhotoMin: 0,
          tasks: [{ description: "Sanitize counters", sortOrder: 1 }],
        },
      ],
    });
    state.provisionalMap.set(provisional.localInspectionId, provisional);
    const localRoom = provisional.rooms[0]!;
    const localTask = localRoom.tasks[0]!;

    // Intentionally place child actions even before/after CREATE_INSPECTION to
    // prove provisional IDs are never sent before CREATE_INSPECTION remaps them!
    state.items = [
      {
        id: "task-1",
        type: "SET_TASK_COMPLETED",
        createdAt: 2,
        updatedAt: 2,
        attempts: 0,
        status: "QUEUED",
        payload: {
          inspectionId: provisional.localInspectionId,
          roomInspectionId: localRoom.localRoomId,
          taskResultId: localTask.localTaskId,
          completed: true,
        },
      },
      {
        id: "create-1",
        type: "CREATE_INSPECTION",
        createdAt: 1,
        updatedAt: 1,
        attempts: 0,
        status: "QUEUED",
        payload: {
          propertyId: "prop-1",
          type: "CLEANING",
          jobId: "job-42",
          localInspectionId: provisional.localInspectionId,
        },
      },
      {
        id: "room-done",
        type: "COMPLETE_ROOM",
        createdAt: 3,
        updatedAt: 3,
        attempts: 0,
        status: "QUEUED",
        payload: {
          inspectionId: provisional.localInspectionId,
          roomInspectionId: localRoom.localRoomId,
        },
      },
      {
        id: "insp-done",
        type: "COMPLETE_INSPECTION",
        createdAt: 4,
        updatedAt: 4,
        attempts: 0,
        status: "QUEUED",
        payload: {
          inspectionId: provisional.localInspectionId,
          notes: "All spotless offline!",
        },
      },
    ];

    const mutationLog: Array<{ fn: string; args: Record<string, unknown> }> = [];
    const client = {
      mutation: vi.fn(async (fn: string, args: Record<string, unknown>) => {
        mutationLog.push({ fn, args });
        if (fn === "inspections:create") return "server-insp-777";
        return undefined;
      }),
      query: vi.fn(async (fn: string) => {
        if (fn === "inspections:getFullById") {
          return {
            _id: "server-insp-777",
            roomDetails: [
              {
                _id: "server-room-777",
                roomName: "Kitchen",
                taskResults: [
                  { _id: "server-task-777", taskDescription: "Sanitize counters" },
                ],
              },
            ],
          };
        }
        return null;
      }),
    };

    const result = await flushOfflineOutbox(client as never, { photoConcurrency: 3 });

    expect(result.synced).toBe(4);
    expect(result.conflicts).toBe(0);
    expect(result.failed).toBe(0);
    expect(state.syncedLocalIds.get(provisional.localInspectionId)).toBe("server-insp-777");
    expect(mutationLog).toEqual([
      {
        fn: "inspections:create",
        args: { propertyId: "prop-1", type: "CLEANING", jobId: "job-42" },
      },
      {
        fn: "taskResults:setCompleted",
        args: { taskResultId: "server-task-777", completed: true },
      },
      {
        fn: "roomInspections:complete",
        args: { roomInspectionId: "server-room-777" },
      },
      {
        fn: "inspections:complete",
        args: { inspectionId: "server-insp-777", notes: "All spotless offline!" },
      },
    ]);
  });
});
