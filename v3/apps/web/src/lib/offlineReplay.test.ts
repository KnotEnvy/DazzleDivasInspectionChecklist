import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OutboxItem, UploadPhotoOutboxItem } from "@/lib/offlineOutbox";

const outboxState = vi.hoisted(() => ({
  items: [] as OutboxItem[],
  receiptCalls: [] as Array<{ id: string; storageId: string }>,
}));

vi.mock("convex/_generated/api", () => ({
  api: {
    inspections: {
      create: "inspections:create",
      complete: "inspections:complete",
    },
    taskResults: {
      setCompleted: "taskResults:setCompleted",
      setIssue: "taskResults:setIssue",
    },
    roomInspections: {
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

vi.mock("@/lib/offlineOutbox", () => {
  const describeOutboxItem = (item: OutboxItem) => {
    switch (item.type) {
      case "UPLOAD_PHOTO":
        return `Queued photo upload: ${item.payload.fileName}`;
      case "COMPLETE_ROOM":
        return "Queued room completion";
      case "COMPLETE_INSPECTION":
        return "Queued checklist completion";
      default:
        return `Queued ${item.type}`;
    }
  };

  return {
    describeOutboxItem,
    resetProcessingItemsToQueued: vi.fn(async () => {
      outboxState.items = outboxState.items.map((item) =>
        item.status === "PROCESSING" ? { ...item, status: "QUEUED" } : item
      );
    }),
    getOutboxItems: vi.fn(async () =>
      outboxState.items
        .filter((item) => item.status !== "SYNCED")
        .sort((left, right) => left.createdAt - right.createdAt)
    ),
    getPendingOutboxItems: vi.fn(async () =>
      outboxState.items
        .filter((item) => item.status === "QUEUED" || item.status === "FAILED")
        .sort((left, right) => left.createdAt - right.createdAt)
    ),
    setOutboxItemProcessing: vi.fn(async (id: string) => {
      // Mirrors the real atomic claim: only a still-stored QUEUED/FAILED item is
      // claimed, and the freshest stored copy is returned.
      const existing = outboxState.items.find((item) => item.id === id);
      if (!existing || (existing.status !== "QUEUED" && existing.status !== "FAILED")) {
        return undefined;
      }
      const claimed = { ...existing, status: "PROCESSING", lastError: undefined } as OutboxItem;
      outboxState.items = outboxState.items.map((item) => (item.id === id ? claimed : item));
      return claimed;
    }),
    setOutboxItemResult: vi.fn(
      async (
        id: string,
        params: {
          status: "SYNCED" | "FAILED" | "CONFLICT" | "QUEUED";
          lastError?: string;
          resultId?: string;
        }
      ) => {
        outboxState.items = outboxState.items.map((item) =>
          item.id === id
            ? {
                ...item,
                status: params.status,
                attempts: params.status === "SYNCED" ? item.attempts : item.attempts + 1,
                lastError: params.lastError,
                resultId: params.resultId ?? item.resultId,
              }
            : item
        );
      }
    ),
    setPhotoUploadReceipt: vi.fn(async (id: string, storageId: string) => {
      const existing = outboxState.items.find((item) => item.id === id);
      if (!existing || existing.type !== "UPLOAD_PHOTO" || existing.status !== "PROCESSING") {
        throw new Error("Photo is no longer pending upload");
      }
      outboxState.receiptCalls.push({ id, storageId });
      outboxState.items = outboxState.items.map((item) =>
        item.id === id && item.type === "UPLOAD_PHOTO"
          ? {
              ...item,
              payload: {
                ...item.payload,
                uploadStorageId: storageId,
              } as UploadPhotoOutboxItem["payload"],
            }
          : item
      );
    }),
  };
});

import {
  BASE_RETRY_DELAY_MS,
  MAX_AUTO_RETRY_ATTEMPTS,
  MAX_REPLAY_PASSES,
  MAX_RETRY_DELAY_MS,
  STEADY_RETRY_DELAY_MS,
  UNREADABLE_PHOTO_MESSAGE,
  classifyReplayFailureStatus,
  flushOfflineOutbox,
  getAutoRetryDelayMs,
  getItemNextRetryAt,
  getOutboxReviewHref,
  getReplayConflictPolicy,
  getRetryBackoffMs,
  isCompletionHeldByPrerequisite,
} from "@/lib/offlineReplay";

function makeOutboxItem(overrides: Partial<OutboxItem>): OutboxItem {
  return {
    id: "item-1",
    type: "SET_TASK_COMPLETED",
    payload: {
      inspectionId: "inspection-1",
      roomInspectionId: "room-1",
      taskResultId: "task-1",
      completed: true,
    },
    createdAt: 1,
    updatedAt: 1,
    attempts: 1,
    status: "CONFLICT",
    ...overrides,
  } as OutboxItem;
}

function makeUploadPhotoItem(
  overrides: Omit<Partial<UploadPhotoOutboxItem>, "payload"> & {
    payload?: Partial<UploadPhotoOutboxItem["payload"]>;
  } = {}
): UploadPhotoOutboxItem {
  const { payload: payloadOverrides, ...itemOverrides } = overrides;
  return {
    id: "photo-item-1",
    type: "UPLOAD_PHOTO",
    createdAt: 1,
    updatedAt: 1,
    attempts: 0,
    status: "QUEUED",
    ...itemOverrides,
    payload: {
      inspectionId: "inspection-1",
      roomInspectionId: "room-1",
      localPhotoId: "local-photo:1",
      file: new Blob(["image-bytes"], { type: "image/jpeg" }),
      fileName: "kitchen.jpg",
      fileSize: 11,
      mimeType: "image/jpeg",
      kind: "AFTER",
      ...payloadOverrides,
    } as UploadPhotoOutboxItem["payload"],
  };
}

describe("classifyReplayFailureStatus", () => {
  it("treats connectivity failures as retryable", () => {
    expect(classifyReplayFailureStatus("Failed to fetch upload URL")).toBe("FAILED");
    expect(classifyReplayFailureStatus("Network timeout while replaying")).toBe("FAILED");
    expect(classifyReplayFailureStatus("Upload failed for kitchen.jpg", "UPLOAD_PHOTO")).toBe(
      "FAILED"
    );
    expect(classifyReplayFailureStatus("[CONVEX M(photos:save)] Server Error", "UPLOAD_PHOTO")).toBe(
      "FAILED"
    );
    expect(
      classifyReplayFailureStatus(
        "Waiting for authenticated user session to verify photo ownership",
        "UPLOAD_PHOTO"
      )
    ).toBe("FAILED");
  });

  it("keeps iOS Safari dropped-upload errors retryable instead of conflicting", () => {
    expect(classifyReplayFailureStatus("Load failed", "UPLOAD_PHOTO")).toBe("FAILED");
    expect(classifyReplayFailureStatus("The network connection was lost.", "UPLOAD_PHOTO")).toBe("FAILED");
    expect(
      classifyReplayFailureStatus("Upload failed for image.jpg (network timeout after 120s)", "UPLOAD_PHOTO")
    ).toBe("FAILED");
  });

  it("treats validation, ownership, and permission failures as conflicts", () => {
    expect(classifyReplayFailureStatus("Only the assigned worker can update this job")).toBe(
      "CONFLICT"
    );
    expect(classifyReplayFailureStatus("Property not found or inactive")).toBe("CONFLICT");
    expect(
      classifyReplayFailureStatus(
        "Queued photo owner does not match signed-in user",
        "UPLOAD_PHOTO"
      )
    ).toBe("CONFLICT");
    expect(
      classifyReplayFailureStatus(
        "Photo payload rejected by upload storage (HTTP 413) for kitchen.jpg",
        "UPLOAD_PHOTO"
      )
    ).toBe("CONFLICT");
    expect(
      classifyReplayFailureStatus(
        "Photo storage object is already attached to another photo",
        "UPLOAD_PHOTO"
      )
    ).toBe("CONFLICT");
  });
});

describe("getReplayConflictPolicy", () => {
  it("marks schedule state as server-owned and not retryable", () => {
    const policy = getReplayConflictPolicy(
      makeOutboxItem({
        type: "UPDATE_MY_JOB_STATUS",
        payload: {
          jobId: "job-1",
          status: "BLOCKED",
        },
      })
    );

    expect(policy.ownership).toBe("SERVER");
    expect(policy.canRetry).toBe(false);
  });

  it("marks checklist evidence as client-owned and retryable", () => {
    const policy = getReplayConflictPolicy(
      makeOutboxItem({
        type: "SET_TASK_ISSUE",
        payload: {
          inspectionId: "inspection-1",
          roomInspectionId: "room-1",
          taskResultId: "task-1",
          hasIssue: true,
          issueNotes: "Sink still dirty",
        },
      })
    );

    expect(policy.ownership).toBe("CLIENT");
    expect(policy.canRetry).toBe(true);
  });

  it("provides account guidance for photo owner mismatch conflicts", () => {
    const policy = getReplayConflictPolicy(
      makeUploadPhotoItem({
        status: "CONFLICT",
        lastError: "Queued photo owner does not match signed-in user",
      })
    );

    expect(policy.ownership).toBe("CLIENT");
    expect(policy.canRetry).toBe(true);
    expect(policy.summary).toContain("different account");
  });
});

describe("getOutboxReviewHref", () => {
  it("routes schedule conflicts back to My Schedule", () => {
    expect(
      getOutboxReviewHref(
        makeOutboxItem({
          type: "CREATE_INSPECTION",
          payload: {
            propertyId: "property-1",
            type: "CLEANING",
            jobId: "job-1",
          },
        })
      )
    ).toBe("/my-schedule");
  });

  it("routes checklist evidence conflicts back to the checklist", () => {
    expect(getOutboxReviewHref(makeOutboxItem({}))).toBe("/checklists/inspection-1");
  });
});

describe("backoff and prerequisite helpers", () => {
  it("computes bounded exponential backoff", () => {
    expect(getRetryBackoffMs(0)).toBe(0);
    expect(getRetryBackoffMs(1)).toBe(BASE_RETRY_DELAY_MS);
    expect(getRetryBackoffMs(2)).toBe(BASE_RETRY_DELAY_MS * 2);
    expect(getRetryBackoffMs(3)).toBe(BASE_RETRY_DELAY_MS * 4);
    expect(getRetryBackoffMs(10)).toBe(MAX_RETRY_DELAY_MS);
  });

  it("stops scheduling retries once max attempts are reached", () => {
    expect(
      getItemNextRetryAt(
        {
          status: "FAILED",
          attempts: 2,
          lastProcessedAt: 10_000,
          updatedAt: 10_000,
          createdAt: 1_000,
        },
        MAX_AUTO_RETRY_ATTEMPTS
      )
    ).toBe(10_000 + BASE_RETRY_DELAY_MS * 2);

    expect(
      getItemNextRetryAt(
        {
          status: "FAILED",
          attempts: MAX_AUTO_RETRY_ATTEMPTS,
          lastProcessedAt: 10_000,
          updatedAt: 10_000,
          createdAt: 1_000,
        },
        MAX_AUTO_RETRY_ATTEMPTS
      )
    ).toBeNull();
  });

  it("holds room and checklist completion behind unresolved prerequisite evidence", () => {
    const failedRoomPhoto = makeUploadPhotoItem({
      id: "photo-1",
      status: "FAILED",
    });
    const roomComplete = makeOutboxItem({
      id: "room-complete-1",
      type: "COMPLETE_ROOM",
      status: "QUEUED",
      payload: {
        inspectionId: "inspection-1",
        roomInspectionId: "room-1",
      },
    });
    const otherRoomComplete = makeOutboxItem({
      id: "room-complete-2",
      type: "COMPLETE_ROOM",
      status: "QUEUED",
      payload: {
        inspectionId: "inspection-1",
        roomInspectionId: "room-2",
      },
    });
    const inspectionComplete = makeOutboxItem({
      id: "inspection-complete-1",
      type: "COMPLETE_INSPECTION",
      status: "QUEUED",
      payload: {
        inspectionId: "inspection-1",
      },
    });

    const items = [failedRoomPhoto, roomComplete, otherRoomComplete, inspectionComplete];
    expect(isCompletionHeldByPrerequisite(roomComplete, items)).toBe(true);
    expect(isCompletionHeldByPrerequisite(otherRoomComplete, items)).toBe(false);
    expect(isCompletionHeldByPrerequisite(inspectionComplete, items)).toBe(true);
  });
});

describe("flushOfflineOutbox photo reliability", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    outboxState.items = [];
    outboxState.receiptCalls = [];
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.clearAllMocks();
  });

  it("checkpoints uploadStorageId before save and passes stable localPhotoId", async () => {
    outboxState.items = [
      makeUploadPhotoItem({
        payload: {
          ownerId: "user-1",
          localPhotoId: "local-photo:stable-1",
        },
      }),
    ];

    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ storageId: "storage-1" }),
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const mutationMock = vi.fn(async (fn: unknown, args: Record<string, unknown>) => {
      if (fn === "photos:generateUploadUrl") {
        return "https://upload.example.test/1";
      }
      if (fn === "photos:save") {
        expect(outboxState.receiptCalls).toEqual([
          { id: "photo-item-1", storageId: "storage-1" },
        ]);
        expect(args).toMatchObject({
          storageId: "storage-1",
          roomInspectionId: "room-1",
          fileName: "kitchen.jpg",
          localPhotoId: "local-photo:stable-1",
        });
        return "photo-doc-1";
      }
      throw new Error(`Unexpected mutation: ${String(fn)}`);
    });

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 50_000 }
    );

    expect(result).toEqual({
      attempted: 1,
      synced: 1,
      failed: 0,
      conflicts: 0,
      stoppedByNetwork: false,
      heldCompletions: 0,
      nextRetryAt: null,
      hasMorePending: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(outboxState.items[0]?.status).toBe("SYNCED");
    expect(outboxState.items[0]?.resultId).toBe("photo-doc-1");
  });

  it("reuses checkpointed uploadStorageId without re-uploading the blob", async () => {
    outboxState.items = [
      makeUploadPhotoItem({
        status: "FAILED",
        attempts: 1,
        lastProcessedAt: 1_000,
        payload: {
          ownerId: "user-1",
          localPhotoId: "local-photo:stable-2",
          uploadStorageId: "storage-existing",
        },
      }),
    ];

    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const mutationMock = vi.fn(async (fn: unknown, args: Record<string, unknown>) => {
      if (fn === "photos:save") {
        expect(args.storageId).toBe("storage-existing");
        expect(args.localPhotoId).toBe("local-photo:stable-2");
        return "photo-doc-2";
      }
      throw new Error(`Unexpected mutation: ${String(fn)}`);
    });

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 10_000 }
    );

    expect(result.synced).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mutationMock).toHaveBeenCalledTimes(1);
  });

  it("re-uploads if checkpointed storage object is missing from storage", async () => {
    outboxState.items = [
      makeUploadPhotoItem({
        status: "FAILED",
        attempts: 1,
        lastProcessedAt: 1_000,
        payload: {
          ownerId: "user-1",
          localPhotoId: "local-photo:stale",
          uploadStorageId: "storage-stale",
        },
      }),
    ];

    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ storageId: "storage-fresh" }),
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const mutationMock = vi.fn(async (fn: unknown, args: Record<string, unknown>) => {
      if (fn === "photos:save" && args.storageId === "storage-stale") {
        throw new Error("Photo storage id was not found");
      }
      if (fn === "photos:generateUploadUrl") {
        return "https://upload.example.test/fresh";
      }
      if (fn === "photos:save" && args.storageId === "storage-fresh") {
        return "photo-doc-fresh";
      }
      throw new Error(`Unexpected mutation: ${String(fn)}`);
    });

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 10_000 }
    );

    expect(result.synced).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(outboxState.receiptCalls).toEqual([
      { id: "photo-item-1", storageId: "storage-fresh" },
    ]);
  });

  it("marks incoherent prior photo save responses as conflicts", async () => {
    outboxState.items = [
      makeUploadPhotoItem({
        resultId: "photo-doc-original",
        payload: {
          ownerId: "user-1",
          localPhotoId: "local-photo:coherent",
          uploadStorageId: "storage-1",
        },
      }),
    ];

    const mutationMock = vi.fn(async () => "photo-doc-different");

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 10_000 }
    );

    expect(result.conflicts).toBe(1);
    expect(result.synced).toBe(0);
    expect(outboxState.items[0]?.status).toBe("CONFLICT");
    expect(outboxState.items[0]?.lastError).toContain("did not match prior photo record");
  });

  it("conflicts when photo ownerId does not match authenticated user", async () => {
    outboxState.items = [
      makeUploadPhotoItem({
        payload: {
          ownerId: "user-1",
          localPhotoId: "local-photo:owner",
        },
      }),
    ];

    const mutationMock = vi.fn();
    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-2", now: () => 10_000 }
    );

    expect(result.conflicts).toBe(1);
    expect(mutationMock).not.toHaveBeenCalled();
    expect(outboxState.items[0]?.status).toBe("CONFLICT");
    expect(outboxState.items[0]?.lastError).toContain("does not match signed-in user");
  });

  it("holds room and checklist completion when prerequisite photo conflicts", async () => {
    outboxState.items = [
      makeUploadPhotoItem({
        id: "photo-room-1",
        createdAt: 1,
        payload: {
          ownerId: "user-1",
          inspectionId: "inspection-1",
          roomInspectionId: "room-1",
          localPhotoId: "local-photo:blocked",
        },
      }),
      makeOutboxItem({
        id: "task-room-2",
        type: "SET_TASK_COMPLETED",
        status: "QUEUED",
        attempts: 0,
        createdAt: 2,
        payload: {
          inspectionId: "inspection-1",
          roomInspectionId: "room-2",
          taskResultId: "task-2",
          completed: true,
        },
      }),
      makeOutboxItem({
        id: "complete-room-1",
        type: "COMPLETE_ROOM",
        status: "QUEUED",
        attempts: 0,
        createdAt: 3,
        payload: {
          inspectionId: "inspection-1",
          roomInspectionId: "room-1",
        },
      }),
      makeOutboxItem({
        id: "complete-room-2",
        type: "COMPLETE_ROOM",
        status: "QUEUED",
        attempts: 0,
        createdAt: 4,
        payload: {
          inspectionId: "inspection-1",
          roomInspectionId: "room-2",
        },
      }),
      makeOutboxItem({
        id: "complete-inspection-1",
        type: "COMPLETE_INSPECTION",
        status: "QUEUED",
        attempts: 0,
        createdAt: 5,
        payload: {
          inspectionId: "inspection-1",
        },
      }),
    ];

    const calledMutations: string[] = [];
    const mutationMock = vi.fn(async (fn: unknown) => {
      calledMutations.push(String(fn));
      return undefined;
    });

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-2", now: () => 10_000 }
    );

    expect(result).toEqual({
      attempted: 3,
      synced: 2,
      failed: 0,
      conflicts: 1,
      stoppedByNetwork: false,
      heldCompletions: 2,
      nextRetryAt: null,
      hasMorePending: false,
    });
    expect(calledMutations).toEqual([
      "taskResults:setCompleted",
      "roomInspections:complete",
    ]);
    expect(outboxState.items.find((i) => i.id === "complete-room-1")?.status).toBe("QUEUED");
    expect(outboxState.items.find((i) => i.id === "complete-inspection-1")?.status).toBe("QUEUED");
  });

  it("enforces bounded retries with backoff and avoids hot loops", async () => {
    outboxState.items = [
      makeUploadPhotoItem({
        id: "photo-backoff",
        status: "FAILED",
        attempts: 2,
        lastProcessedAt: 10_000,
        createdAt: 1,
      }),
      makeOutboxItem({
        id: "complete-room-1",
        type: "COMPLETE_ROOM",
        status: "QUEUED",
        attempts: 0,
        createdAt: 2,
        payload: {
          inspectionId: "inspection-1",
          roomInspectionId: "room-1",
        },
      }),
    ];

    const mutationMock = vi.fn();

    // Explicit finite cap: the bounded (legacy) retry budget still applies.
    const skippedResult = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", maxAttempts: MAX_AUTO_RETRY_ATTEMPTS, now: () => 10_500 }
    );

    expect(skippedResult).toEqual({
      attempted: 0,
      synced: 0,
      failed: 0,
      conflicts: 0,
      stoppedByNetwork: false,
      heldCompletions: 1,
      nextRetryAt: 10_000 + BASE_RETRY_DELAY_MS * 2,
      hasMorePending: false,
    });
    expect(mutationMock).not.toHaveBeenCalled();

    outboxState.items[0] = {
      ...outboxState.items[0],
      attempts: MAX_AUTO_RETRY_ATTEMPTS,
      lastProcessedAt: 10_000,
    };

    const exhaustedResult = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", maxAttempts: MAX_AUTO_RETRY_ATTEMPTS, now: () => 999_000 }
    );

    expect(exhaustedResult).toEqual({
      attempted: 0,
      synced: 0,
      failed: 0,
      conflicts: 0,
      stoppedByNetwork: false,
      heldCompletions: 1,
      nextRetryAt: null,
      hasMorePending: false,
    });
    expect(mutationMock).not.toHaveBeenCalled();

    const pendingPhoto = outboxState.items[0];
    if (pendingPhoto.type !== "UPLOAD_PHOTO") throw new Error("Expected a pending photo");
    outboxState.items[0] = {
      ...pendingPhoto,
      payload: {
        ...pendingPhoto.payload,
        ownerId: "user-1",
        uploadStorageId: "storage-ready",
      },
    };

    const manualCalls: string[] = [];
    const manualMutationMock = vi.fn(async (fn: unknown) => {
      manualCalls.push(String(fn));
      if (fn === "photos:save") {
        return "photo-doc-manual";
      }
      return undefined;
    });

    const manualResult = await flushOfflineOutbox(
      { mutation: manualMutationMock as never },
      {
        authenticatedUserId: "user-1",
        ignoreBackoff: true,
        ignoreRetryLimit: true,
        now: () => 999_000,
      }
    );

    expect(manualResult).toEqual({
      attempted: 2,
      synced: 2,
      failed: 0,
      conflicts: 0,
      stoppedByNetwork: false,
      heldCompletions: 0,
      nextRetryAt: null,
      hasMorePending: false,
    });
    expect(manualCalls).toEqual(["photos:save", "roomInspections:complete"]);
  });

  it("treats missing authenticatedUserId as retryable when photo has ownerId", async () => {
    outboxState.items = [
      makeUploadPhotoItem({
        payload: {
          ownerId: "user-1",
          localPhotoId: "local-photo:auth-wait",
        },
      }),
    ];

    const mutationMock = vi.fn();
    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { now: () => 10_000 }
    );

    expect(result.failed).toBe(1);
    // A single failure while online backs off that item without stopping the pass.
    expect(result.stoppedByNetwork).toBe(false);
    expect(result.nextRetryAt).toBe(10_000 + BASE_RETRY_DELAY_MS);
    expect(outboxState.items[0]?.status).toBe("FAILED");
    expect(mutationMock).not.toHaveBeenCalled();
  });
});

describe("flushOfflineOutbox 3-photo weak-connection interruption", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    outboxState.items = [];
    outboxState.receiptCalls = [];
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.clearAllMocks();
  });

  function iosCameraPhoto(
    id: string,
    localPhotoId: string,
    createdAt: number,
    overrides: Omit<Partial<UploadPhotoOutboxItem>, "payload"> & {
      payload?: Partial<UploadPhotoOutboxItem["payload"]>;
    } = {}
  ) {
    const { payload, ...rest } = overrides;
    return makeUploadPhotoItem({
      id,
      createdAt,
      ...rest,
      payload: {
        ownerId: "user-1",
        localPhotoId,
        // iOS camera hands every capture the same name.
        fileName: "image.jpg",
        file: new Blob([`bytes-${localPhotoId}`], { type: "image/jpeg" }),
        ...payload,
      },
    });
  }

  it("survives reload mid-upload, a photo captured mid-flush, lost acks, and double replay without duplicates", async () => {
    // State after the page reloaded while Photo 1 and Photo 2 were in flight:
    // - Photo 1 had uploaded, checkpointed its receipt, and photos.save even
    //   committed on the server, but the ack never reached the device.
    // - Photo 2 was mid-upload with no receipt yet.
    outboxState.items = [
      iosCameraPhoto("photo-1", "local-photo:a", 1, {
        status: "PROCESSING",
        payload: { uploadStorageId: "storage-p1" },
      }),
      iosCameraPhoto("photo-2", "local-photo:b", 2, { status: "PROCESSING" }),
    ];

    // Minimal photos.save model: idempotent per (room, actor, localPhotoId).
    const serverRows = new Map<string, { photoId: string; storageId: string; fileName: string }>([
      ["local-photo:a", { photoId: "photo-doc-a", storageId: "storage-p1", fileName: "image.jpg" }],
    ]);
    let insertedRows = 0;
    let dropAckFor: string | null = "local-photo:c";
    let capturedMidFlush = false;
    const saveCalls: Array<{ localPhotoId: string; storageId: string }> = [];
    const completeCalls: string[] = [];
    let uploadUrlCount = 0;

    const fetchMock = vi.fn(async (url: string) => {
      const storageByUrl: Record<string, string> = {
        "https://upload.test/1": "storage-p2",
        "https://upload.test/2": "storage-p3",
      };
      return {
        ok: true,
        status: 200,
        json: async () => ({ storageId: storageByUrl[url] }),
      };
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const mutationMock = vi.fn(async (fn: unknown, args: Record<string, unknown>) => {
      if (fn === "photos:generateUploadUrl") {
        uploadUrlCount += 1;
        return `https://upload.test/${uploadUrlCount}`;
      }

      if (fn === "photos:save") {
        const localPhotoId = String(args.localPhotoId);
        const storageId = String(args.storageId);
        saveCalls.push({ localPhotoId, storageId });

        if (localPhotoId === "local-photo:a" && !capturedMidFlush) {
          // While Photo 1/2 are still awaiting server confirmation, the cleaner
          // captures Photo 3 (same image.jpg name) and taps Finish Room.
          capturedMidFlush = true;
          outboxState.items.push(
            iosCameraPhoto("photo-3", "local-photo:c", 3),
            makeOutboxItem({
              id: "complete-room-1",
              type: "COMPLETE_ROOM",
              status: "QUEUED",
              attempts: 0,
              createdAt: 4,
              payload: { inspectionId: "inspection-1", roomInspectionId: "room-1" },
            })
          );
        }

        const existing = serverRows.get(localPhotoId);
        if (existing) {
          if (existing.storageId !== storageId) {
            throw new Error("Conflicting photo already exists for this localPhotoId");
          }
          return existing.photoId;
        }

        insertedRows += 1;
        const photoId = `photo-doc-${localPhotoId.slice(-1)}`;
        serverRows.set(localPhotoId, { photoId, storageId, fileName: String(args.fileName) });
        if (dropAckFor === localPhotoId) {
          dropAckFor = null;
          throw new Error("Network connection lost before the server response arrived");
        }
        return photoId;
      }

      if (fn === "roomInspections:complete") {
        // Room completion must only run once every queued photo is confirmed.
        const roomPhotos = outboxState.items.filter((item) => item.type === "UPLOAD_PHOTO");
        expect(roomPhotos.map((item) => item.status)).toEqual(["SYNCED", "SYNCED", "SYNCED"]);
        expect(serverRows.size).toBe(3);
        completeCalls.push(String(args.roomInspectionId));
        return undefined;
      }

      throw new Error(`Unexpected mutation: ${String(fn)}`);
    });

    // Connection returns: first sync run.
    const first = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 10_000 }
    );

    expect(first).toEqual({
      attempted: 3,
      synced: 2,
      failed: 1,
      conflicts: 0,
      // One lost ack while online is item-level; nothing else was left to send.
      stoppedByNetwork: false,
      // The room completion is still checked (and held behind Photo 3).
      heldCompletions: 1,
      nextRetryAt: 10_000 + BASE_RETRY_DELAY_MS,
      hasMorePending: false,
    });
    // Photo 1 reused its receipt (no re-upload); Photo 2 and the mid-flush
    // Photo 3 were each uploaded exactly once and checkpointed before save.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(outboxState.receiptCalls).toEqual([
      { id: "photo-2", storageId: "storage-p2" },
      { id: "photo-3", storageId: "storage-p3" },
    ]);
    const photo3 = outboxState.items.find((item) => item.id === "photo-3");
    expect(photo3?.status).toBe("FAILED");
    expect(photo3?.type === "UPLOAD_PHOTO" && photo3.payload.uploadStorageId).toBe("storage-p3");
    expect(outboxState.items.find((item) => item.id === "complete-room-1")?.status).toBe("QUEUED");
    expect(completeCalls).toEqual([]);

    // Second sync attempt after backoff: Photo 3 replays its receipt and the
    // server returns the row its lost ack already created.
    const second = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 10_000 + BASE_RETRY_DELAY_MS }
    );

    expect(second).toEqual({
      attempted: 2,
      synced: 2,
      failed: 0,
      conflicts: 0,
      stoppedByNetwork: false,
      heldCompletions: 0,
      nextRetryAt: null,
      hasMorePending: false,
    });
    expect(completeCalls).toEqual(["room-1"]);

    // A further replay is a no-op.
    const third = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 999_000 }
    );
    expect(third.attempted).toBe(0);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(insertedRows).toBe(2);
    expect(serverRows.size).toBe(3);
    expect(new Set([...serverRows.values()].map((row) => row.storageId)).size).toBe(3);
    expect([...serverRows.values()].every((row) => row.fileName === "image.jpg")).toBe(true);
    expect(saveCalls).toEqual([
      { localPhotoId: "local-photo:a", storageId: "storage-p1" },
      { localPhotoId: "local-photo:b", storageId: "storage-p2" },
      { localPhotoId: "local-photo:c", storageId: "storage-p3" },
      { localPhotoId: "local-photo:c", storageId: "storage-p3" },
    ]);
    const photoItems = outboxState.items.filter((item) => item.type === "UPLOAD_PHOTO");
    expect(photoItems.map((item) => [item.id, item.status, item.resultId])).toEqual([
      ["photo-1", "SYNCED", "photo-doc-a"],
      ["photo-2", "SYNCED", "photo-doc-b"],
      ["photo-3", "SYNCED", "photo-doc-c"],
    ]);
  });

  it("keeps Safari 'Load failed' uploads retryable and holds room completion", async () => {
    outboxState.items = [
      iosCameraPhoto("photo-1", "local-photo:a", 1),
      makeOutboxItem({
        id: "complete-room-1",
        type: "COMPLETE_ROOM",
        status: "QUEUED",
        attempts: 0,
        createdAt: 2,
        payload: { inspectionId: "inspection-1", roomInspectionId: "room-1" },
      }),
    ];
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError("Load failed");
    }) as unknown as typeof fetch;
    const mutationMock = vi.fn(async (fn: unknown) =>
      fn === "photos:generateUploadUrl" ? "https://upload.test/1" : undefined
    );

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 10_000 }
    );

    expect(result.failed).toBe(1);
    expect(result.conflicts).toBe(0);
    expect(outboxState.items[0]?.status).toBe("FAILED");
    expect(outboxState.items[0]?.lastError).toContain("Upload failed for image.jpg");
    expect(outboxState.items[1]?.status).toBe("QUEUED");
    expect(mutationMock).not.toHaveBeenCalledWith("roomInspections:complete", expect.anything());
  });

  it("skips items removed or superseded after the replay snapshot was taken", async () => {
    outboxState.items = [
      iosCameraPhoto("photo-1", "local-photo:a", 1),
      iosCameraPhoto("photo-2", "local-photo:b", 2, {
        payload: { uploadStorageId: "storage-p2" },
      }),
      makeOutboxItem({
        id: "complete-room-1",
        type: "COMPLETE_ROOM",
        status: "QUEUED",
        attempts: 0,
        createdAt: 3,
        payload: { inspectionId: "inspection-1", roomInspectionId: "room-1" },
      }),
    ];
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ storageId: "storage-p1" }),
    })) as unknown as typeof fetch;

    const calls: string[] = [];
    const mutationMock = vi.fn(async (fn: unknown, args: Record<string, unknown>) => {
      calls.push(`${String(fn)}:${String(args.localPhotoId ?? args.roomInspectionId)}`);
      if (fn === "photos:generateUploadUrl") return "https://upload.test/1";
      if (fn === "photos:save") {
        // While Photo 1 saves, the cleaner deletes queued Photo 2, which also
        // clears the pending room completion.
        outboxState.items = outboxState.items.filter(
          (item) => item.id !== "photo-2" && item.id !== "complete-room-1"
        );
        return "photo-doc-a";
      }
      return undefined;
    });

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 10_000 }
    );

    expect(result.synced).toBe(1);
    expect(calls).toEqual([
      "photos:generateUploadUrl:room-1",
      "photos:save:local-photo:a",
    ]);
    expect(outboxState.items.map((item) => item.id)).toEqual(["photo-1"]);
  });
});

describe("flushOfflineOutbox queued checklist starts", () => {
  beforeEach(() => {
    outboxState.items = [];
    outboxState.receiptCalls = [];
  });

  it("replays an admin's optional assigneeId and omits it when not queued", async () => {
    outboxState.items = [
      makeOutboxItem({
        id: "create-for-worker",
        type: "CREATE_INSPECTION",
        status: "QUEUED",
        attempts: 0,
        createdAt: 1,
        payload: { propertyId: "property-1", type: "CLEANING", assigneeId: "cleaner-1" },
      }),
      makeOutboxItem({
        id: "create-for-self",
        type: "CREATE_INSPECTION",
        status: "QUEUED",
        attempts: 0,
        createdAt: 2,
        payload: { propertyId: "property-1", type: "INSPECTION" },
      }),
    ];

    const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    const mutationMock = vi.fn(async (fn: unknown, args: Record<string, unknown>) => {
      calls.push({ fn: String(fn), args });
      return `inspection-${calls.length}`;
    });

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "admin-1", now: () => 10_000 }
    );

    expect(result.synced).toBe(2);
    expect(calls).toEqual([
      { fn: "inspections:create", args: { propertyId: "property-1", type: "CLEANING", assigneeId: "cleaner-1" } },
      { fn: "inspections:create", args: { propertyId: "property-1", type: "INSPECTION" } },
    ]);
  });
});

describe("flushOfflineOutbox live sync resilience (Castle Reef incident)", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    outboxState.items = [];
    outboxState.receiptCalls = [];
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  function roomPhoto(id: string, room: string, createdAt: number, overrides: Partial<UploadPhotoOutboxItem["payload"]> = {}) {
    return makeUploadPhotoItem({
      id,
      createdAt,
      payload: {
        ownerId: "user-1",
        inspectionId: "inspection-1",
        roomInspectionId: room,
        localPhotoId: `local-photo:${id}`,
        fileName: `${id}.jpg`,
        file: new Blob([`bytes-${id}`], { type: "image/jpeg" }),
        ...overrides,
      },
    });
  }

  function roomComplete(room: string, createdAt: number) {
    return makeOutboxItem({
      id: `complete-${room}`,
      type: "COMPLETE_ROOM",
      status: "QUEUED",
      attempts: 0,
      createdAt,
      payload: { inspectionId: "inspection-1", roomInspectionId: room },
    });
  }

  function okUploadFetch() {
    let n = 0;
    return vi.fn(async () => {
      n += 1;
      return { ok: true, status: 200, json: async () => ({ storageId: `storage-${n}` }) };
    });
  }

  it("a single photo upload failure while online does not block other rooms' photos or room completions", async () => {
    outboxState.items = [
      roomPhoto("kitchen-photo", "kitchen", 1),
      roomComplete("kitchen", 2),
      roomPhoto("backyard-photo", "backyard", 3),
      roomComplete("backyard", 4),
      roomPhoto("bath-photo", "bath", 5),
      roomComplete("bath", 6),
    ];

    let uploadCount = 0;
    globalThis.fetch = vi.fn(async () => {
      uploadCount += 1;
      if (uploadCount === 1) {
        // generateUploadUrl succeeded in 14ms, then the POST dropped.
        throw new TypeError("Load failed");
      }
      return { ok: true, status: 200, json: async () => ({ storageId: `storage-${uploadCount}` }) };
    }) as unknown as typeof fetch;

    const calls: string[] = [];
    const mutationMock = vi.fn(async (fn: unknown, args: Record<string, unknown>) => {
      calls.push(`${String(fn)}:${String(args.roomInspectionId ?? args.localPhotoId)}`);
      if (fn === "photos:generateUploadUrl") return `https://upload.test/${calls.length}`;
      if (fn === "photos:save") return `doc-${String(args.localPhotoId)}`;
      return undefined;
    });

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 10_000 }
    );

    expect(result).toEqual({
      attempted: 5,
      synced: 4,
      failed: 1,
      conflicts: 0,
      stoppedByNetwork: false,
      heldCompletions: 1,
      nextRetryAt: 10_000 + BASE_RETRY_DELAY_MS,
      hasMorePending: false,
    });
    const status = (id: string) => outboxState.items.find((item) => item.id === id)?.status;
    expect(status("kitchen-photo")).toBe("FAILED");
    // Kitchen completion stays held behind its own failed photo...
    expect(status("complete-kitchen")).toBe("QUEUED");
    // ...while every other room keeps syncing live to admin/teammate devices.
    expect(status("backyard-photo")).toBe("SYNCED");
    expect(status("complete-backyard")).toBe("SYNCED");
    expect(status("bath-photo")).toBe("SYNCED");
    expect(status("complete-bath")).toBe("SYNCED");
    expect(calls.filter((call) => call.startsWith("roomInspections:complete"))).toEqual([
      "roomInspections:complete:backyard",
      "roomInspections:complete:bath",
    ]);

    // Retry after backoff finishes the kitchen.
    const retry = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 10_000 + BASE_RETRY_DELAY_MS }
    );
    expect(retry).toMatchObject({ synced: 2, failed: 0, stoppedByNetwork: false, heldCompletions: 0 });
    expect(status("complete-kitchen")).toBe("SYNCED");
  });

  it("stops the pass after two consecutive transport failures and schedules a retry", async () => {
    outboxState.items = [
      roomPhoto("p1", "kitchen", 1),
      roomPhoto("p2", "backyard", 2),
      roomPhoto("p3", "bath", 3),
      roomComplete("bath", 4),
    ];
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError("Load failed");
    }) as unknown as typeof fetch;
    const mutationMock = vi.fn(async (fn: unknown) =>
      fn === "photos:generateUploadUrl" ? "https://upload.test/x" : undefined
    );

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 20_000 }
    );

    expect(result).toEqual({
      attempted: 2,
      synced: 0,
      failed: 2,
      conflicts: 0,
      stoppedByNetwork: true,
      heldCompletions: 0,
      nextRetryAt: 20_000 + BASE_RETRY_DELAY_MS,
      hasMorePending: false,
    });
    expect(outboxState.items.map((item) => [item.id, item.status])).toEqual([
      ["p1", "FAILED"],
      ["p2", "FAILED"],
      ["p3", "QUEUED"],
      ["complete-bath", "QUEUED"],
    ]);
  });

  it("a successful item between failures resets the consecutive-failure counter", async () => {
    outboxState.items = [
      roomPhoto("p1", "kitchen", 1),
      roomPhoto("p2", "backyard", 2),
      roomPhoto("p3", "bath", 3),
      roomPhoto("p4", "porch", 4),
    ];
    let n = 0;
    globalThis.fetch = vi.fn(async () => {
      n += 1;
      if (n % 2 === 1) throw new TypeError("Load failed");
      return { ok: true, status: 200, json: async () => ({ storageId: `storage-${n}` }) };
    }) as unknown as typeof fetch;
    const mutationMock = vi.fn(async (fn: unknown) =>
      fn === "photos:generateUploadUrl" ? "https://upload.test/x" : "photo-doc"
    );

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 20_000 }
    );
    expect(result).toMatchObject({ attempted: 4, synced: 2, failed: 2, stoppedByNetwork: false });
  });

  it("stops immediately when the browser reports it is offline", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    outboxState.items = [roomPhoto("p1", "kitchen", 1), roomComplete("bath", 2)];
    const mutationMock = vi.fn();

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 20_000 }
    );

    expect(result).toMatchObject({ attempted: 0, stoppedByNetwork: true, hasMorePending: false });
    expect(mutationMock).not.toHaveBeenCalled();
    expect(outboxState.items.map((item) => item.status)).toEqual(["QUEUED", "QUEUED"]);
  });

  it("stops after one failure when the connection drops mid-pass", async () => {
    const connectivity = { onLine: true };
    vi.stubGlobal("navigator", connectivity);
    outboxState.items = [roomPhoto("p1", "kitchen", 1), roomPhoto("p2", "bath", 2)];
    globalThis.fetch = vi.fn(async () => {
      connectivity.onLine = false;
      throw new TypeError("Load failed");
    }) as unknown as typeof fetch;
    const mutationMock = vi.fn(async () => "https://upload.test/x");

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 20_000 }
    );

    expect(result).toMatchObject({ attempted: 1, failed: 1, stoppedByNetwork: true });
    expect(outboxState.items.map((item) => item.status)).toEqual(["FAILED", "QUEUED"]);
  });

  it("classifies an unreadable or 0-byte local photo as CONFLICT instead of retrying forever", async () => {
    const evictedBlob = new Blob(["x"], { type: "image/jpeg" });
    Object.defineProperty(evictedBlob, "arrayBuffer", {
      value: async () => {
        throw new DOMException("WebKitBlobResource error 1", "NotReadableError");
      },
    });
    outboxState.items = [
      roomPhoto("empty", "kitchen", 1, { file: new Blob([], { type: "image/jpeg" }) }),
      roomPhoto("evicted", "bath", 2, { file: evictedBlob }),
      roomPhoto("good", "porch", 3),
      roomComplete("porch", 4),
    ];
    const fetchMock = okUploadFetch();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const calls: string[] = [];
    const mutationMock = vi.fn(async (fn: unknown) => {
      calls.push(String(fn));
      if (fn === "photos:generateUploadUrl") return "https://upload.test/x";
      if (fn === "photos:save") return "photo-doc-good";
      return undefined;
    });

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 20_000 }
    );

    expect(result).toMatchObject({ conflicts: 2, failed: 0, synced: 2, stoppedByNetwork: false, nextRetryAt: null });
    const empty = outboxState.items.find((item) => item.id === "empty")!;
    const evicted = outboxState.items.find((item) => item.id === "evicted")!;
    expect(empty.status).toBe("CONFLICT");
    expect(evicted.status).toBe("CONFLICT");
    expect(empty.lastError).toBe(UNREADABLE_PHOTO_MESSAGE);
    expect(classifyReplayFailureStatus(UNREADABLE_PHOTO_MESSAGE, "UPLOAD_PHOTO")).toBe("CONFLICT");
    expect(getReplayConflictPolicy(evicted)).toMatchObject({ canRetry: false });
    // Unreadable photos never burn an upload URL.
    expect(calls.filter((call) => call === "photos:generateUploadUrl")).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uploads from persisted fileBytes when the stored Blob is empty", async () => {
    const bytes = new TextEncoder().encode("persisted-jpeg-bytes").buffer as ArrayBuffer;
    outboxState.items = [
      roomPhoto("p1", "kitchen", 1, { file: new Blob([]), fileBytes: bytes }),
    ];
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.body).toBe(bytes);
      return { ok: true, status: 200, json: async () => ({ storageId: "storage-1" }) };
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const mutationMock = vi.fn(async (fn: unknown) =>
      fn === "photos:generateUploadUrl" ? "https://upload.test/x" : "photo-doc"
    );

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 20_000 }
    );
    expect(result.synced).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("treats upload HTTP 400/413/415/422 as permanent and 408/429/5xx as retryable", async () => {
    // Interleaved so no two retryable failures are back to back in the pass.
    const statuses = [400, 408, 413, 429, 415, 500, 422, 503];
    outboxState.items = statuses.map((code, index) => roomPhoto(`p${code}`, `room-${code}`, index + 1));
    globalThis.fetch = vi.fn(async (url: string) => {
      const status = Number(url.split("room-")[1]);
      return { ok: false, status, json: async () => ({}) };
    }) as unknown as typeof fetch;
    const mutationMock = vi.fn(
      async (_fn: unknown, args: Record<string, unknown>) => `https://upload.test/${String(args.roomInspectionId)}`
    );

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 20_000 }
    );
    expect(result).toMatchObject({ attempted: 8, conflicts: 4, failed: 4, stoppedByNetwork: false });

    const byId = new Map(outboxState.items.map((item) => [item.id, item.status]));
    expect(byId.get("p400")).toBe("CONFLICT");
    expect(byId.get("p413")).toBe("CONFLICT");
    expect(byId.get("p415")).toBe("CONFLICT");
    expect(byId.get("p422")).toBe("CONFLICT");
    expect(byId.get("p408")).toBe("FAILED");
    expect(byId.get("p429")).toBe("FAILED");
    expect(byId.get("p500")).toBe("FAILED");
    expect(byId.get("p503")).toBe("FAILED");
  });

  it("never abandons FAILED items: steady-state retries recover items past 5 attempts", async () => {
    expect([1, 2, 3, 4, 5, 6, 7, 20].map(getAutoRetryDelayMs)).toEqual([
      1_000, 2_000, 4_000, 8_000, 16_000, MAX_RETRY_DELAY_MS, STEADY_RETRY_DELAY_MS, STEADY_RETRY_DELAY_MS,
    ]);
    const stuck = {
      status: "FAILED" as const,
      attempts: 9,
      lastProcessedAt: 100_000,
      updatedAt: 100_000,
      createdAt: 1,
    };
    // Default: never null for a FAILED item.
    expect(getItemNextRetryAt(stuck)).toBe(100_000 + STEADY_RETRY_DELAY_MS);
    // Explicit finite cap keeps the bounded behaviour.
    expect(getItemNextRetryAt(stuck, MAX_AUTO_RETRY_ATTEMPTS)).toBeNull();

    outboxState.items = [
      {
        ...roomPhoto("stuck", "kitchen", 1, { uploadStorageId: "storage-ready" }),
        status: "FAILED",
        attempts: 9,
        lastProcessedAt: 100_000,
      },
      roomComplete("kitchen", 2),
    ];
    const mutationMock = vi.fn(async (fn: unknown) => (fn === "photos:save" ? "photo-doc" : undefined));

    const tooSoon = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 100_000 + 5_000 }
    );
    expect(tooSoon).toMatchObject({ attempted: 0, nextRetryAt: 100_000 + STEADY_RETRY_DELAY_MS, heldCompletions: 1 });

    const steady = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 100_000 + STEADY_RETRY_DELAY_MS }
    );
    expect(steady).toMatchObject({ attempted: 2, synced: 2, nextRetryAt: null, heldCompletions: 0 });

    // ignoreRetryLimit also recovers an item a finite cap had exhausted.
    outboxState.items = [
      {
        ...roomPhoto("capped", "bath", 3, { uploadStorageId: "storage-ready-2" }),
        status: "FAILED",
        attempts: MAX_AUTO_RETRY_ATTEMPTS,
        lastProcessedAt: 100_000,
      },
    ];
    const capped = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", maxAttempts: MAX_AUTO_RETRY_ATTEMPTS, now: () => 999_000 }
    );
    expect(capped.attempted).toBe(0);
    const recovered = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      {
        authenticatedUserId: "user-1",
        maxAttempts: MAX_AUTO_RETRY_ATTEMPTS,
        ignoreRetryLimit: true,
        now: () => 999_000,
      }
    );
    expect(recovered).toMatchObject({ attempted: 1, synced: 1 });
  });

  it("finishes a multi-room checklist with more than 5 sequential waves in a single flush run", async () => {
    const WAVES = 9;
    outboxState.items = [roomPhoto("wave-0", "room-0", 1), roomComplete("room-0", 2)];
    globalThis.fetch = okUploadFetch() as unknown as typeof fetch;
    let wave = 0;
    let createdAt = 10;
    const completed: string[] = [];
    const mutationMock = vi.fn(async (fn: unknown, args: Record<string, unknown>) => {
      if (fn === "photos:generateUploadUrl") return "https://upload.test/x";
      if (fn === "photos:save") {
        // While each room's photo is saving, the cleaner moves on and captures
        // the next room's photo and taps Finish Room.
        if (wave < WAVES - 1) {
          wave += 1;
          outboxState.items.push(
            roomPhoto(`wave-${wave}`, `room-${wave}`, createdAt++),
            roomComplete(`room-${wave}`, createdAt++)
          );
        }
        return `doc-${String(args.localPhotoId)}`;
      }
      if (fn === "roomInspections:complete") {
        completed.push(String(args.roomInspectionId));
      }
      return undefined;
    });

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 20_000 }
    );

    expect(result).toMatchObject({
      synced: WAVES * 2,
      failed: 0,
      stoppedByNetwork: false,
      heldCompletions: 0,
      hasMorePending: false,
    });
    expect(completed).toHaveLength(WAVES);
    expect(outboxState.items.every((item) => item.status === "SYNCED")).toBe(true);
  });

  it("reports hasMorePending when the pass budget runs out so the provider flushes again", async () => {
    outboxState.items = [roomPhoto("seed", "room-0", 1, { uploadStorageId: "s" })];
    let createdAt = 10;
    const mutationMock = vi.fn(async () => {
      // Every save spawns another photo: more waves than the pass budget.
      outboxState.items.push(
        roomPhoto(`spawn-${createdAt}`, "room-0", createdAt++, { uploadStorageId: "s" })
      );
      return `doc-${createdAt}`;
    });

    const result = await flushOfflineOutbox(
      { mutation: mutationMock as never },
      { authenticatedUserId: "user-1", now: () => 20_000 }
    );

    expect(result.synced).toBe(MAX_REPLAY_PASSES);
    expect(result.hasMorePending).toBe(true);
  });
});
