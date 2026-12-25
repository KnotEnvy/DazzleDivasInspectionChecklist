import { describe, expect, it } from "vitest";
import type { OutboxItem } from "@/lib/offlineOutbox";
import {
  getDiscardedDependentOutboxItemCount,
  getDiscardedOutboxItemIds,
  normalizeOutboxItem,
  toStoredRecord,
  type UploadPhotoOutboxItem,
} from "@/lib/offlineOutbox";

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
    attempts: 0,
    status: "CONFLICT",
    ...overrides,
  } as OutboxItem;
}

describe("getDiscardedOutboxItemIds", () => {
  it("cascades discard through dependent room and checklist completion items", () => {
    const ids = getDiscardedOutboxItemIds(
      [
        makeOutboxItem({
          id: "task-conflict",
          type: "SET_TASK_COMPLETED",
        }),
        makeOutboxItem({
          id: "room-complete",
          type: "COMPLETE_ROOM",
          status: "QUEUED",
          payload: {
            inspectionId: "inspection-1",
            roomInspectionId: "room-1",
          },
        }),
        makeOutboxItem({
          id: "inspection-complete",
          type: "COMPLETE_INSPECTION",
          status: "FAILED",
          payload: {
            inspectionId: "inspection-1",
          },
        }),
      ],
      "task-conflict"
    );

    expect(ids).toEqual(
      expect.arrayContaining(["task-conflict", "room-complete", "inspection-complete"])
    );
  });

  it("cascades room completion discard into checklist completion only", () => {
    const ids = getDiscardedOutboxItemIds(
      [
        makeOutboxItem({
          id: "room-conflict",
          type: "COMPLETE_ROOM",
          payload: {
            inspectionId: "inspection-1",
            roomInspectionId: "room-1",
          },
        }),
        makeOutboxItem({
          id: "inspection-complete",
          type: "COMPLETE_INSPECTION",
          status: "CONFLICT",
          payload: {
            inspectionId: "inspection-1",
          },
        }),
        makeOutboxItem({
          id: "other-room-complete",
          type: "COMPLETE_ROOM",
          status: "QUEUED",
          payload: {
            inspectionId: "inspection-1",
            roomInspectionId: "room-2",
          },
        }),
      ],
      "room-conflict"
    );

    expect(ids).toEqual(expect.arrayContaining(["room-conflict", "inspection-complete"]));
    expect(ids).not.toContain("other-room-complete");
  });

  it("leaves unrelated evidence conflicts isolated", () => {
    const ids = getDiscardedOutboxItemIds(
      [
        makeOutboxItem({
          id: "notes-conflict",
          type: "UPDATE_ROOM_NOTES",
          payload: {
            inspectionId: "inspection-1",
            roomInspectionId: "room-1",
            notes: "Needs follow-up",
          },
        }),
        makeOutboxItem({
          id: "inspection-complete",
          type: "COMPLETE_INSPECTION",
          status: "QUEUED",
          payload: {
            inspectionId: "inspection-1",
          },
        }),
      ],
      "notes-conflict"
    );

    expect(ids).toEqual(["notes-conflict"]);
    expect(getDiscardedDependentOutboxItemCount(
      [
        makeOutboxItem({
          id: "notes-conflict",
          type: "UPDATE_ROOM_NOTES",
          payload: {
            inspectionId: "inspection-1",
            roomInspectionId: "room-1",
            notes: "Needs follow-up",
          },
        }),
        makeOutboxItem({
          id: "inspection-complete",
          type: "COMPLETE_INSPECTION",
          status: "QUEUED",
          payload: {
            inspectionId: "inspection-1",
          },
        }),
      ],
      "notes-conflict"
    )).toBe(0);
  });
});

describe("photo byte storage (iOS WebKit IndexedDB Blob eviction)", () => {
  const basePhoto = {
    id: "photo-1",
    type: "UPLOAD_PHOTO" as const,
    createdAt: 1,
    updatedAt: 1,
    attempts: 0,
    status: "QUEUED" as const,
  };
  const basePayload = {
    inspectionId: "inspection-1",
    roomInspectionId: "room-1",
    localPhotoId: "local-photo:1",
    fileName: "image.jpg",
    fileSize: 5,
    mimeType: "image/jpeg",
  };

  it("stores raw bytes once and rebuilds the Blob on read", async () => {
    const fileBytes = new TextEncoder().encode("jpeg!").buffer as ArrayBuffer;
    const item = { ...basePhoto, payload: { ...basePayload, file: new Blob(["jpeg!"]), fileBytes } } as UploadPhotoOutboxItem;

    const stored = toStoredRecord(item) as UploadPhotoOutboxItem;
    expect("file" in stored.payload).toBe(false);
    expect(stored.payload.fileBytes).toBe(fileBytes);

    const read = normalizeOutboxItem(structuredClone(stored)) as UploadPhotoOutboxItem;
    expect(read.payload.file).toBeInstanceOf(Blob);
    expect(read.payload.file.type).toBe("image/jpeg");
    expect(new TextDecoder().decode(await read.payload.file.arrayBuffer())).toBe("jpeg!");
  });

  it("keeps legacy Blob-only records readable", async () => {
    const legacy = { ...basePhoto, payload: { ...basePayload, file: new Blob(["old"], { type: "image/jpeg" }) } } as UploadPhotoOutboxItem;
    expect(toStoredRecord(legacy)).toBe(legacy);
    const read = normalizeOutboxItem(legacy) as UploadPhotoOutboxItem;
    expect(new TextDecoder().decode(await read.payload.file.arrayBuffer())).toBe("old");
  });

  it("hydrates a missing/corrupted file as an empty Blob so replay can flag it", () => {
    const corrupted = { ...basePhoto, payload: { ...basePayload, file: { broken: true } } } as unknown as UploadPhotoOutboxItem;
    const read = normalizeOutboxItem(corrupted) as UploadPhotoOutboxItem;
    expect(read.payload.file).toBeInstanceOf(Blob);
    expect(read.payload.file.size).toBe(0);
  });
});
