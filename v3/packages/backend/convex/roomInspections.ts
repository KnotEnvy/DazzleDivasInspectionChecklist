import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import { computeRoomInspectionMetrics } from "./lib/inspectionMetrics";
import { requireRoomInspectionAccess } from "./lib/permissions";

export const getById = query({
  args: { roomInspectionId: v.id("roomInspections") },
  handler: async (ctx, args) => {
    const { roomInspection } = await requireRoomInspectionAccess(
      ctx,
      args.roomInspectionId
    );

    const [taskResults, photos] = await Promise.all([
      ctx.db
        .query("taskResults")
        .withIndex("by_room_inspection", (q) =>
          q.eq("roomInspectionId", args.roomInspectionId)
        )
        .collect(),
      ctx.db
        .query("photos")
        .withIndex("by_room_inspection", (q) =>
          q.eq("roomInspectionId", args.roomInspectionId)
        )
        .collect(),
    ]);

    const photosWithUrls = await Promise.all(
      photos.map(async (photo) => {
        const url = await ctx.storage.getUrl(photo.storageId);
        return {
          ...photo,
          url,
        };
      })
    );

    return {
      ...roomInspection,
      taskResults: taskResults.sort((a, b) => a._creationTime - b._creationTime),
      photos: photosWithUrls,
    };
  },
});

export const updateNotes = mutation({
  args: {
    roomInspectionId: v.id("roomInspections"),
    notes: v.string(),
  },
  handler: async (ctx, args) => {
    await requireRoomInspectionAccess(ctx, args.roomInspectionId);

    await ctx.db.patch(args.roomInspectionId, {
      notes: args.notes,
    });
  },
});

export const complete = mutation({
  args: { roomInspectionId: v.id("roomInspections") },
  handler: async (ctx, args) => {
    const { roomInspection } = await requireRoomInspectionAccess(
      ctx,
      args.roomInspectionId
    );

    // Idempotent: admin + cleaner (or two teammates) may both close the same
    // room from different devices; the second close is a no-op, not a conflict.
    if (roomInspection.status === "COMPLETED") {
      return;
    }

    const metrics = await computeRoomInspectionMetrics(ctx, roomInspection._id);

    if (metrics.photoCount < roomInspection.requiredPhotoMin) {
      throw new Error(
        `At least ${roomInspection.requiredPhotoMin} photo(s) are required before completion`
      );
    }

    if (metrics.completedTasks < metrics.totalTasks) {
      throw new Error("All tasks in this room must be completed first");
    }

    await ctx.db.patch(args.roomInspectionId, {
      status: "COMPLETED",
      completedAt: Date.now(),
    });
  },
});

