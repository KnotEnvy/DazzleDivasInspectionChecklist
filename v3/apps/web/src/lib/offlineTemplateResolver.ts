import { readCache } from "@/lib/offlineCache";
import { OFFLINE_CACHE_KEYS } from "@/lib/offlinePrewarmer";
import { queueCreateInspection } from "@/lib/offlineOutbox";
import {
  buildProvisionalChecklistRecord,
  getProvisionalChecklistForJob,
  saveProvisionalChecklist,
  type OfflinePropertyTemplateBundleItem,
  type OfflineTemplateRoom,
} from "@/lib/offlineProvisionalChecklist";

type BaseTemplateRoomLike = {
  name: string;
  sortOrder: number;
  generationMode?: "SINGLE" | "PER_BEDROOM" | "PER_BATHROOM";
  isActive: boolean;
  tasks: Array<{
    checklistType: "CLEANING" | "INSPECTION";
    description: string;
    sortOrder: number;
    requiredPhotoMin?: number;
  }>;
};

function inferGenerationMode(room: {
  name: string;
  generationMode?: "SINGLE" | "PER_BEDROOM" | "PER_BATHROOM";
}) {
  if (room.generationMode) return room.generationMode;
  const normalized = room.name.trim().toLowerCase();
  if (normalized === "bedroom" || normalized.startsWith("bedroom ")) return "PER_BEDROOM" as const;
  if (normalized === "bathroom" || normalized.startsWith("bathroom ")) return "PER_BATHROOM" as const;
  return "SINGLE" as const;
}

function deriveRoomNamesLocal(
  room: { name: string; generationMode?: "SINGLE" | "PER_BEDROOM" | "PER_BATHROOM" },
  bedrooms?: number,
  bathrooms?: number
) {
  const mode = inferGenerationMode(room);
  if (mode === "PER_BEDROOM") {
    const count = Math.max(1, bedrooms ?? 1);
    return Array.from({ length: count }, (_, idx) => `Bedroom ${idx + 1}`);
  }
  if (mode === "PER_BATHROOM") {
    const count = Math.max(1, bathrooms ?? 1);
    return Array.from({ length: count }, (_, idx) => `Bathroom ${idx + 1}`);
  }
  return [room.name];
}

/**
 * Resolves the effective rooms & tasks for a property from the local offline
 * shift pack so cleaners can start and complete a brand-new checklist offline.
 */
export async function resolveOfflineTemplateRooms(params: {
  propertyId: string;
  type: "CLEANING" | "INSPECTION";
  bedrooms?: number;
  bathrooms?: number;
  userId?: string | null;
}): Promise<OfflineTemplateRoom[] | null> {
  const bundleHit = await readCache<OfflinePropertyTemplateBundleItem[]>(
    OFFLINE_CACHE_KEYS.templateBundle,
    { userId: params.userId }
  );
  if (bundleHit?.data) {
    const match = bundleHit.data.find((entry) => entry.propertyId === params.propertyId);
    if (match) {
      const rooms = params.type === "CLEANING" ? match.cleaningRooms : match.inspectionRooms;
      if (rooms.length > 0) {
        return rooms;
      }
    }
  }

  const baseHit = await readCache<BaseTemplateRoomLike[]>(OFFLINE_CACHE_KEYS.baseTemplates, {
    userId: params.userId,
  });
  if (!baseHit?.data?.length) {
    return null;
  }

  const derived: OfflineTemplateRoom[] = [];
  const sortedRooms = baseHit.data
    .filter((room) => room.isActive)
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder);

  for (const room of sortedRooms) {
    const tasks = room.tasks
      .filter((task) => task.checklistType === params.type)
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder);
    if (tasks.length === 0) continue;

    const requiredPhotoMin = Math.max(2, ...tasks.map((task) => task.requiredPhotoMin ?? 0));
    const names = deriveRoomNamesLocal(room, params.bedrooms, params.bathrooms);
    for (const roomName of names) {
      derived.push({
        roomName,
        requiredPhotoMin,
        tasks: tasks.map((task) => ({
          description: task.description,
          sortOrder: task.sortOrder,
        })),
      });
    }
  }

  return derived.length > 0 ? derived : null;
}

/**
 * Starts a usable, full-featured provisional checklist completely offline when
 * templates are cached, or falls back to queueing a deferred checklist start.
 */
export async function startChecklistOffline(params: {
  ownerId: string;
  propertyId: string;
  propertyName: string;
  type: "CLEANING" | "INSPECTION";
  jobId?: string;
  assigneeId?: string;
  assigneeName: string;
  bedrooms?: number;
  bathrooms?: number;
}): Promise<{ localInspectionId: string | null }> {
  if (params.jobId) {
    const existing = await getProvisionalChecklistForJob(params.jobId, params.ownerId);
    if (existing) {
      return { localInspectionId: existing.localInspectionId };
    }
  }

  const templateRooms = await resolveOfflineTemplateRooms({
    propertyId: params.propertyId,
    type: params.type,
    bedrooms: params.bedrooms,
    bathrooms: params.bathrooms,
    userId: params.ownerId,
  });

  if (!templateRooms || templateRooms.length === 0) {
    await queueCreateInspection({
      propertyId: params.propertyId,
      type: params.type,
      ...(params.jobId ? { jobId: params.jobId } : {}),
      ...(params.assigneeId ? { assigneeId: params.assigneeId } : {}),
    });
    return { localInspectionId: null };
  }

  const record = buildProvisionalChecklistRecord({
    ownerId: params.ownerId,
    propertyId: params.propertyId,
    propertyName: params.propertyName,
    type: params.type,
    jobId: params.jobId,
    assigneeId: params.assigneeId,
    assigneeName: params.assigneeName,
    templateRooms,
  });

  await saveProvisionalChecklist(record);
  await queueCreateInspection({
    propertyId: params.propertyId,
    type: params.type,
    ...(params.jobId ? { jobId: params.jobId } : {}),
    ...(params.assigneeId ? { assigneeId: params.assigneeId } : {}),
    localInspectionId: record.localInspectionId,
  });

  return { localInspectionId: record.localInspectionId };
}
