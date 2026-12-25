import { openOfflineDb, PROVISIONAL_CHECKLISTS_STORE } from "@/lib/offlineDb";
import type { InspectionDetailView, RoomDetailView } from "@/editions/shared/types";
import type { Id } from "convex/_generated/dataModel";

export const LOCAL_INSPECTION_PREFIX = "local-insp:";
export const LOCAL_ROOM_PREFIX = "local-room:";
export const LOCAL_TASK_PREFIX = "local-task:";

export type ProvisionalChecklistTask = {
  localTaskId: string;
  taskDescription: string;
  sortOrder: number;
};

export type ProvisionalChecklistRoom = {
  localRoomId: string;
  roomName: string;
  requiredPhotoMin: number;
  tasks: ProvisionalChecklistTask[];
};

export type ProvisionalChecklistRecord = {
  localInspectionId: string;
  ownerId: string;
  propertyId: string;
  propertyName: string;
  type: "CLEANING" | "INSPECTION";
  jobId?: string;
  assigneeId?: string;
  assigneeName: string;
  createdAt: number;
  syncedServerInspectionId?: string;
  rooms: ProvisionalChecklistRoom[];
};

export type OfflineTemplateRoom = {
  roomName: string;
  requiredPhotoMin: number;
  tasks: Array<{ description: string; sortOrder: number }>;
};

export type OfflinePropertyTemplateBundleItem = {
  propertyId: string;
  propertyName: string;
  bedrooms?: number;
  bathrooms?: number;
  cleaningRooms: OfflineTemplateRoom[];
  inspectionRooms: OfflineTemplateRoom[];
};

function makeLocalUuid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isProvisionalInspectionId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith(LOCAL_INSPECTION_PREFIX);
}

export function isProvisionalEntityId(id: string | null | undefined): boolean {
  return (
    typeof id === "string" &&
    (id.startsWith(LOCAL_INSPECTION_PREFIX) ||
      id.startsWith(LOCAL_ROOM_PREFIX) ||
      id.startsWith(LOCAL_TASK_PREFIX))
  );
}

function notifyProvisionalChanged(detail?: {
  localInspectionId?: string;
  serverInspectionId?: string;
}) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("dazzle:provisional-changed", { detail }));
  }
}

export function buildProvisionalChecklistRecord(params: {
  ownerId: string;
  propertyId: string;
  propertyName: string;
  type: "CLEANING" | "INSPECTION";
  jobId?: string;
  assigneeId?: string;
  assigneeName: string;
  templateRooms: OfflineTemplateRoom[];
}): ProvisionalChecklistRecord {
  const localInspectionId = `${LOCAL_INSPECTION_PREFIX}${makeLocalUuid()}`;
  const rooms: ProvisionalChecklistRoom[] = params.templateRooms.map((room) => ({
    localRoomId: `${LOCAL_ROOM_PREFIX}${makeLocalUuid()}`,
    roomName: room.roomName,
    requiredPhotoMin: Math.max(0, room.requiredPhotoMin),
    tasks: room.tasks
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((task) => ({
        localTaskId: `${LOCAL_TASK_PREFIX}${makeLocalUuid()}`,
        taskDescription: task.description,
        sortOrder: task.sortOrder,
      })),
  }));

  return {
    localInspectionId,
    ownerId: params.ownerId,
    propertyId: params.propertyId,
    propertyName: params.propertyName,
    type: params.type,
    jobId: params.jobId,
    assigneeId: params.assigneeId,
    assigneeName: params.assigneeName,
    createdAt: Date.now(),
    rooms,
  };
}

export async function saveProvisionalChecklist(
  record: ProvisionalChecklistRecord
): Promise<void> {
  const database = await openOfflineDb();
  await database.put(PROVISIONAL_CHECKLISTS_STORE, record);
  notifyProvisionalChanged({ localInspectionId: record.localInspectionId });
}

export async function getProvisionalChecklist(
  localInspectionId: string
): Promise<ProvisionalChecklistRecord | null> {
  if (!isProvisionalInspectionId(localInspectionId)) return null;
  try {
    const database = await openOfflineDb();
    const record = (await database.get(PROVISIONAL_CHECKLISTS_STORE, localInspectionId)) as
      | ProvisionalChecklistRecord
      | undefined;
    return record ?? null;
  } catch {
    return null;
  }
}

export async function listProvisionalChecklistsForUser(
  ownerId: string | null | undefined
): Promise<ProvisionalChecklistRecord[]> {
  if (!ownerId) return [];
  try {
    const database = await openOfflineDb();
    const records = (await database.getAllFromIndex(
      PROVISIONAL_CHECKLISTS_STORE,
      "ownerId",
      ownerId
    )) as ProvisionalChecklistRecord[];
    return records
      .filter((record) => !record.syncedServerInspectionId)
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export async function getProvisionalChecklistForJob(
  jobId: string,
  ownerId?: string | null
): Promise<ProvisionalChecklistRecord | null> {
  try {
    const database = await openOfflineDb();
    const records = (await database.getAllFromIndex(
      PROVISIONAL_CHECKLISTS_STORE,
      "jobId",
      jobId
    )) as ProvisionalChecklistRecord[];
    return (
      records.find(
        (record) =>
          !record.syncedServerInspectionId && (!ownerId || record.ownerId === ownerId)
      ) ?? null
    );
  } catch {
    return null;
  }
}

export async function markProvisionalChecklistSynced(
  localInspectionId: string,
  serverInspectionId: string
): Promise<void> {
  try {
    const database = await openOfflineDb();
    const existing = (await database.get(PROVISIONAL_CHECKLISTS_STORE, localInspectionId)) as
      | ProvisionalChecklistRecord
      | undefined;
    if (existing) {
      await database.put(PROVISIONAL_CHECKLISTS_STORE, {
        ...existing,
        syncedServerInspectionId: serverInspectionId,
      });
    }
    notifyProvisionalChanged({ localInspectionId, serverInspectionId });
  } catch {
    // Non-fatal.
  }
}

export async function deleteProvisionalChecklist(localInspectionId: string): Promise<void> {
  try {
    const database = await openOfflineDb();
    await database.delete(PROVISIONAL_CHECKLISTS_STORE, localInspectionId);
    notifyProvisionalChanged({ localInspectionId });
  } catch {
    // Non-fatal.
  }
}

export async function clearProvisionalChecklistsForUser(ownerId?: string): Promise<void> {
  try {
    const database = await openOfflineDb();
    if (!ownerId) {
      await database.clear(PROVISIONAL_CHECKLISTS_STORE);
      notifyProvisionalChanged();
      return;
    }
    const records = (await database.getAllFromIndex(
      PROVISIONAL_CHECKLISTS_STORE,
      "ownerId",
      ownerId
    )) as ProvisionalChecklistRecord[];
    const tx = database.transaction(PROVISIONAL_CHECKLISTS_STORE, "readwrite");
    for (const record of records) {
      await tx.store.delete(record.localInspectionId);
    }
    await tx.done;
    notifyProvisionalChanged();
  } catch {
    // Non-fatal.
  }
}

/**
 * Converts a stored provisional checklist into the exact `InspectionDetailView`
 * and `RoomDetailView` shapes consumed by `useInspectionController`.
 */
export function provisionalRecordToViews(record: ProvisionalChecklistRecord): {
  inspection: InspectionDetailView;
  roomsById: Record<string, RoomDetailView>;
} {
  const inspection: InspectionDetailView = {
    _id: record.localInspectionId as Id<"inspections">,
    propertyName: record.propertyName,
    type: record.type,
    status: "IN_PROGRESS",
    notes: undefined,
    canStop: false,
    roomInspections: record.rooms.map((room) => ({
      _id: room.localRoomId as Id<"roomInspections">,
      roomName: room.roomName,
      status: "PENDING",
      notes: undefined,
      requiredPhotoMin: room.requiredPhotoMin,
      completedTasks: 0,
      totalTasks: room.tasks.length,
      issueCount: 0,
      photoCount: 0,
    })),
  };

  const roomsById: Record<string, RoomDetailView> = {};
  for (const room of record.rooms) {
    roomsById[room.localRoomId] = {
      _id: room.localRoomId as Id<"roomInspections">,
      roomName: room.roomName,
      status: "PENDING",
      notes: undefined,
      requiredPhotoMin: room.requiredPhotoMin,
      taskResults: room.tasks.map((task) => ({
        _id: task.localTaskId as Id<"taskResults">,
        taskDescription: task.taskDescription,
        completed: false,
        hasIssue: false,
        issueNotes: undefined,
      })),
      photos: [],
    };
  }

  return { inspection, roomsById };
}

/**
 * Deterministically maps local provisional room/task IDs to newly created
 * server Convex IDs by matching roomName (in creation order) and taskDescription.
 */
export function matchProvisionalToServerIds(
  record: ProvisionalChecklistRecord,
  serverInspectionId: string,
  serverRooms: Array<{
    _id: string;
    roomName: string;
    taskResults: Array<{ _id: string; taskDescription: string }>;
  }>
): {
  inspectionIdMap: Map<string, string>;
  roomIdMap: Map<string, string>;
  taskIdMap: Map<string, string>;
} {
  const inspectionIdMap = new Map<string, string>([
    [record.localInspectionId, serverInspectionId],
  ]);
  const roomIdMap = new Map<string, string>();
  const taskIdMap = new Map<string, string>();

  const usedServerRoomIds = new Set<string>();
  const normalize = (value: string) => value.trim().toLowerCase();

  for (let roomIdx = 0; roomIdx < record.rooms.length; roomIdx += 1) {
    const localRoom = record.rooms[roomIdx]!;
    const targetName = normalize(localRoom.roomName);

    const matchedServerRoom =
      serverRooms.find(
        (candidate) =>
          !usedServerRoomIds.has(candidate._id) &&
          normalize(candidate.roomName) === targetName
      ) ??
      (serverRooms[roomIdx] && !usedServerRoomIds.has(serverRooms[roomIdx]!._id)
        ? serverRooms[roomIdx]
        : undefined);

    if (!matchedServerRoom) continue;
    usedServerRoomIds.add(matchedServerRoom._id);
    roomIdMap.set(localRoom.localRoomId, matchedServerRoom._id);

    const usedServerTaskIds = new Set<string>();
    for (let taskIdx = 0; taskIdx < localRoom.tasks.length; taskIdx += 1) {
      const localTask = localRoom.tasks[taskIdx]!;
      const targetDesc = normalize(localTask.taskDescription);

      const matchedServerTask =
        matchedServerRoom.taskResults.find(
          (candidate) =>
            !usedServerTaskIds.has(candidate._id) &&
            normalize(candidate.taskDescription) === targetDesc
        ) ??
        (matchedServerRoom.taskResults[taskIdx] &&
        !usedServerTaskIds.has(matchedServerRoom.taskResults[taskIdx]!._id)
          ? matchedServerRoom.taskResults[taskIdx]
          : undefined);

      if (!matchedServerTask) continue;
      usedServerTaskIds.add(matchedServerTask._id);
      taskIdMap.set(localTask.localTaskId, matchedServerTask._id);
    }
  }

  return { inspectionIdMap, roomIdMap, taskIdMap };
}
