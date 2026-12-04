import { query, mutation } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { requireInspectionAccess, requireRoomInspectionAccess } from "./lib/permissions";
import {
  adjustRoomInspectionMetrics,
  reopenRoomInspectionIfInvalid,
} from "./lib/inspectionMetrics";
import { photoKindValidator } from "./lib/validators";

type PhotoKind = Doc<"photos">["kind"];

export function normalizePhotoSaveInput(args: {
  fileName: string;
  fileSize: number;
  mimeType: string;
  localPhotoId?: string;
}) {
  const fileName = args.fileName.trim();
  if (!fileName) {
    throw new Error("Photo file name is required");
  }

  const mimeType = args.mimeType.trim();
  if (!mimeType) {
    throw new Error("Photo MIME type is required");
  }

  if (!Number.isFinite(args.fileSize) || args.fileSize < 0) {
    throw new Error("Invalid photo file size");
  }

  const localPhotoId =
    args.localPhotoId === undefined ? undefined : args.localPhotoId.trim();
  if (args.localPhotoId !== undefined && !localPhotoId) {
    throw new Error("localPhotoId cannot be empty");
  }

  return {
    fileName,
    fileSize: args.fileSize,
    mimeType,
    localPhotoId,
  };
}

export function isCoherentPhotoRecord(params: {
  existing: Pick<
    Doc<"photos">,
    | "inspectionId"
    | "roomInspectionId"
    | "uploadedById"
    | "storageId"
    | "fileName"
    | "fileSize"
    | "mimeType"
    | "kind"
  >;
  inspectionId: Id<"inspections">;
  roomInspectionId: Id<"roomInspections">;
  actorId: Id<"users">;
  storageId: Id<"_storage">;
  fileName: string;
  fileSize: number;
  mimeType: string;
  kind?: PhotoKind;
}) {
  const { existing } = params;
  return (
    existing.inspectionId === params.inspectionId &&
    existing.roomInspectionId === params.roomInspectionId &&
    existing.uploadedById === params.actorId &&
    existing.storageId === params.storageId &&
    existing.fileName === params.fileName &&
    existing.fileSize === params.fileSize &&
    existing.mimeType === params.mimeType &&
    (existing.kind ?? undefined) === (params.kind ?? undefined)
  );
}

export const generateUploadUrl = mutation({
  args: { roomInspectionId: v.id("roomInspections") },
  handler: async (ctx, args) => {
    await requireRoomInspectionAccess(ctx, args.roomInspectionId);
    return await ctx.storage.generateUploadUrl();
  },
});

export const save = mutation({
  args: {
    storageId: v.id("_storage"),
    roomInspectionId: v.id("roomInspections"),
    fileName: v.string(),
    fileSize: v.number(),
    mimeType: v.string(),
    kind: v.optional(photoKindValidator),
    localPhotoId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, inspection, roomInspection } = await requireRoomInspectionAccess(
      ctx,
      args.roomInspectionId
    );
    const normalized = normalizePhotoSaveInput(args);

    const storedFile = await ctx.db.system.get("_storage", args.storageId);
    if (!storedFile) {
      throw new Error("Photo storage id was not found");
    }

    const localPhotoId = normalized.localPhotoId;
    if (localPhotoId) {
      const existing = await ctx.db
        .query("photos")
        .withIndex("by_room_actor_local_photo", (q) =>
          q
            .eq("roomInspectionId", args.roomInspectionId)
            .eq("uploadedById", user._id)
            .eq("localPhotoId", localPhotoId)
        )
        .first();

      if (existing) {
        if (
          !isCoherentPhotoRecord({
            existing,
            inspectionId: inspection._id,
            roomInspectionId: args.roomInspectionId,
            actorId: user._id,
            storageId: args.storageId,
            fileName: normalized.fileName,
            fileSize: normalized.fileSize,
            mimeType: normalized.mimeType,
            kind: args.kind,
          })
        ) {
          throw new Error("Conflicting photo already exists for this localPhotoId");
        }

        return existing._id;
      }
    }

    const existingByStorage = await ctx.db
      .query("photos")
      .withIndex("by_storage_id", (q) => q.eq("storageId", args.storageId))
      .first();

    if (existingByStorage) {
      if (
        !normalized.localPhotoId &&
        !existingByStorage.localPhotoId &&
        isCoherentPhotoRecord({
          existing: existingByStorage,
          inspectionId: inspection._id,
          roomInspectionId: args.roomInspectionId,
          actorId: user._id,
          storageId: args.storageId,
          fileName: normalized.fileName,
          fileSize: normalized.fileSize,
          mimeType: normalized.mimeType,
          kind: args.kind,
        })
      ) {
        return existingByStorage._id;
      }

      throw new Error("Photo storage object is already attached to another photo");
    }

    const photoId = await ctx.db.insert("photos", {
      storageId: args.storageId,
      roomInspectionId: args.roomInspectionId,
      inspectionId: roomInspection.inspectionId,
      uploadedById: user._id,
      ...(normalized.localPhotoId ? { localPhotoId: normalized.localPhotoId } : {}),
      fileName: normalized.fileName,
      fileSize: normalized.fileSize,
      mimeType: normalized.mimeType,
      kind: args.kind,
    });

    await adjustRoomInspectionMetrics(ctx, roomInspection._id, {
      photoCount: 1,
    });

    return photoId;
  },
});

export const listByRoomInspection = query({
  args: { roomInspectionId: v.id("roomInspections") },
  handler: async (ctx, args) => {
    await requireRoomInspectionAccess(ctx, args.roomInspectionId);

    const photos = await ctx.db
      .query("photos")
      .withIndex("by_room_inspection", (q) =>
        q.eq("roomInspectionId", args.roomInspectionId)
      )
      .collect();

    return await Promise.all(
      photos.map(async (photo) => {
        const url = await ctx.storage.getUrl(photo.storageId);
        return {
          ...photo,
          url,
        };
      })
    );
  },
});

export const remove = mutation({
  args: { photoId: v.id("photos") },
  handler: async (ctx, args) => {
    const photo = await ctx.db.get(args.photoId);
    if (!photo) {
      throw new Error("Photo not found");
    }

    const roomInspection = await ctx.db.get(photo.roomInspectionId);

    await requireInspectionAccess(ctx, photo.inspectionId);

    await ctx.storage.delete(photo.storageId);
    await ctx.db.delete(args.photoId);

    const { metrics } = await adjustRoomInspectionMetrics(ctx, photo.roomInspectionId, {
      photoCount: -1,
    });

    if (roomInspection) {
      await reopenRoomInspectionIfInvalid(ctx, roomInspection, metrics);
    }
  },
});

