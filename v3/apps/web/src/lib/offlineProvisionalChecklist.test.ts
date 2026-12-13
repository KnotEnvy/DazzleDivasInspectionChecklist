import { describe, expect, it } from "vitest";
import {
  buildProvisionalChecklistRecord,
  isProvisionalEntityId,
  isProvisionalInspectionId,
  matchProvisionalToServerIds,
  provisionalRecordToViews,
} from "@/lib/offlineProvisionalChecklist";

describe("offlineProvisionalChecklist", () => {
  it("builds a complete provisional checklist and view shapes from cached templates", () => {
    const record = buildProvisionalChecklistRecord({
      ownerId: "user-1",
      propertyId: "prop-1",
      propertyName: "Oceanview Villa",
      type: "CLEANING",
      jobId: "job-1",
      assigneeName: "Maria",
      templateRooms: [
        {
          roomName: "Kitchen",
          requiredPhotoMin: 2,
          tasks: [
            { description: "Sweep floor", sortOrder: 2 },
            { description: "Sanitize counters", sortOrder: 1 },
          ],
        },
        {
          roomName: "Bedroom 1",
          requiredPhotoMin: 3,
          tasks: [{ description: "Make bed", sortOrder: 1 }],
        },
      ],
    });

    expect(isProvisionalInspectionId(record.localInspectionId)).toBe(true);
    expect(isProvisionalEntityId(record.rooms[0]!.localRoomId)).toBe(true);
    expect(isProvisionalEntityId(record.rooms[0]!.tasks[0]!.localTaskId)).toBe(true);
    expect(isProvisionalInspectionId("convex_real_id")).toBe(false);

    // Tasks sorted by sortOrder
    expect(record.rooms[0]!.tasks.map((t) => t.taskDescription)).toEqual([
      "Sanitize counters",
      "Sweep floor",
    ]);

    const { inspection, roomsById } = provisionalRecordToViews(record);
    expect(inspection.propertyName).toBe("Oceanview Villa");
    expect(inspection.status).toBe("IN_PROGRESS");
    expect(inspection.roomInspections).toHaveLength(2);
    expect(inspection.roomInspections[0]!.totalTasks).toBe(2);
    expect(roomsById[record.rooms[0]!.localRoomId]!.taskResults).toHaveLength(2);
  });

  it("deterministically maps provisional local IDs to server Convex IDs on sync", () => {
    const record = buildProvisionalChecklistRecord({
      ownerId: "user-1",
      propertyId: "prop-1",
      propertyName: "Oceanview Villa",
      type: "CLEANING",
      assigneeName: "Maria",
      templateRooms: [
        {
          roomName: "Kitchen",
          requiredPhotoMin: 2,
          tasks: [
            { description: "Sanitize counters", sortOrder: 1 },
            { description: "Mop floor", sortOrder: 2 },
          ],
        },
        {
          roomName: "Bathroom 1",
          requiredPhotoMin: 2,
          tasks: [{ description: "Polish mirror", sortOrder: 1 }],
        },
      ],
    });

    const kitchenLocal = record.rooms[0]!;
    const bathLocal = record.rooms[1]!;

    const mapping = matchProvisionalToServerIds(record, "server-insp-99", [
      // Returned in a different order than local to prove name-based matching works
      {
        _id: "server-room-bath",
        roomName: "  bathroom 1 ",
        taskResults: [{ _id: "server-task-mirror", taskDescription: "Polish mirror" }],
      },
      {
        _id: "server-room-kitchen",
        roomName: "Kitchen",
        taskResults: [
          { _id: "server-task-mop", taskDescription: "Mop floor" },
          { _id: "server-task-counters", taskDescription: "Sanitize counters" },
        ],
      },
    ]);

    expect(mapping.inspectionIdMap.get(record.localInspectionId)).toBe("server-insp-99");
    expect(mapping.roomIdMap.get(kitchenLocal.localRoomId)).toBe("server-room-kitchen");
    expect(mapping.roomIdMap.get(bathLocal.localRoomId)).toBe("server-room-bath");
    expect(mapping.taskIdMap.get(kitchenLocal.tasks[0]!.localTaskId)).toBe("server-task-counters");
    expect(mapping.taskIdMap.get(kitchenLocal.tasks[1]!.localTaskId)).toBe("server-task-mop");
    expect(mapping.taskIdMap.get(bathLocal.tasks[0]!.localTaskId)).toBe("server-task-mirror");
  });
});
