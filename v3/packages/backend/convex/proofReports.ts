import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { loadInspectionTaskResults } from "./lib/inspectionMetrics";
import { requireAdmin } from "./lib/permissions";
import { PHOTO_RETENTION_DAYS } from "./lib/photoRetention";
import {
  buildProofShareAdminState,
  buildSharedProofReport,
  DEFAULT_PROOF_SHARE_EXPIRY,
  findActiveProofShare,
  generateProofShareToken,
  isProofShareActive,
  isProofShareTokenFormat,
  normalizePublicWebOrigin,
  PROOF_REPORT_MAX_PHOTOS,
  PROOF_REPORT_MAX_ROOMS,
  PROOF_SHARE_LOOKUP_LIMIT,
  resolveProofShareExpiresAt,
} from "./lib/proofReportShare";

const expiryValidator = v.union(v.literal("7d"), v.literal("30d"), v.literal("never"));

async function loadRecentShares(ctx: QueryCtx | MutationCtx, inspectionId: Id<"inspections">) {
  return await ctx.db
    .query("proofReportShares")
    .withIndex("by_inspection", (q) => q.eq("inspectionId", inspectionId))
    .order("desc")
    .take(PROOF_SHARE_LOOKUP_LIMIT);
}

function buildAdminResult(share: Doc<"proofReportShares"> | null) {
  return {
    share: buildProofShareAdminState(share),
    // The web app origin Convex Auth already uses for invite links. The native
    // app needs it because its own origin is https://localhost.
    publicWebOrigin: normalizePublicWebOrigin(process.env.SITE_URL),
  };
}

export const getShareState = query({
  args: { inspectionId: v.id("inspections") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const shares = await loadRecentShares(ctx, args.inspectionId);
    return buildAdminResult(findActiveProofShare(shares, Date.now()));
  },
});

export const createShare = mutation({
  args: {
    inspectionId: v.id("inspections"),
    expiry: v.optional(expiryValidator),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);

    const inspection = await ctx.db.get(args.inspectionId);
    if (!inspection) {
      throw new Error("Checklist not found");
    }
    if (inspection.status !== "COMPLETED") {
      throw new Error("A proof report can only be shared for a completed checklist");
    }

    const now = Date.now();
    const existing = findActiveProofShare(await loadRecentShares(ctx, args.inspectionId), now);
    if (existing) {
      return buildAdminResult(existing);
    }

    const shareId = await ctx.db.insert("proofReportShares", {
      inspectionId: args.inspectionId,
      token: generateProofShareToken(),
      createdById: admin._id,
      createdAt: now,
      expiresAt: resolveProofShareExpiresAt(args.expiry ?? DEFAULT_PROOF_SHARE_EXPIRY, now),
    });

    return buildAdminResult(await ctx.db.get(shareId));
  },
});

export const setShareExpiry = mutation({
  args: {
    inspectionId: v.id("inspections"),
    expiry: expiryValidator,
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const now = Date.now();
    const active = findActiveProofShare(await loadRecentShares(ctx, args.inspectionId), now);
    if (!active) {
      throw new Error("There is no active proof report link to update");
    }

    await ctx.db.patch(active._id, {
      expiresAt: resolveProofShareExpiresAt(args.expiry, now),
    });

    return buildAdminResult(await ctx.db.get(active._id));
  },
});

export const revokeShare = mutation({
  args: { inspectionId: v.id("inspections") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const now = Date.now();
    const shares = await loadRecentShares(ctx, args.inspectionId);
    let revoked = 0;

    for (const share of shares) {
      if (share.revokedAt === undefined) {
        await ctx.db.patch(share._id, { revokedAt: now });
        revoked += 1;
      }
    }

    return { revoked };
  },
});

/**
 * Public, unauthenticated read of one shared proof report.
 *
 * An unknown, malformed, expired, or revoked token and a deleted or reopened
 * checklist all return the same `null`, so a caller learns nothing about which
 * links ever existed. The payload comes only from `buildSharedProofReport`.
 */
export const getSharedProofReport = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    if (!isProofShareTokenFormat(args.token)) {
      return null;
    }

    const share = await ctx.db
      .query("proofReportShares")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();

    const now = Date.now();
    if (!share || !isProofShareActive(share, now)) {
      return null;
    }

    const inspection = await ctx.db.get(share.inspectionId);
    if (!inspection || inspection.status !== "COMPLETED") {
      return null;
    }

    const [property, roomInspections, photos] = await Promise.all([
      ctx.db.get(inspection.propertyId),
      ctx.db
        .query("roomInspections")
        .withIndex("by_inspection", (q) => q.eq("inspectionId", inspection._id))
        .take(PROOF_REPORT_MAX_ROOMS),
      ctx.db
        .query("photos")
        .withIndex("by_inspection", (q) => q.eq("inspectionId", inspection._id))
        .take(PROOF_REPORT_MAX_PHOTOS),
    ]);

    const [taskResults, photosWithUrls] = await Promise.all([
      loadInspectionTaskResults(ctx, inspection._id, roomInspections),
      Promise.all(
        photos.map(async (photo) => ({
          roomInspectionId: photo.roomInspectionId,
          kind: photo.kind,
          url: await ctx.storage.getUrl(photo.storageId),
          _creationTime: photo._creationTime,
        }))
      ),
    ]);

    return buildSharedProofReport({
      inspection,
      property,
      roomInspections,
      taskResults,
      photos: photosWithUrls,
      expiresAt: share.expiresAt,
      photoRetentionDays: PHOTO_RETENTION_DAYS,
      now,
    });
  },
});
