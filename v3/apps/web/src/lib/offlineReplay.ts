import type { Id } from "convex/_generated/dataModel";
import { api } from "convex/_generated/api";
import type { ConvexReactClient } from "convex/react";
import {
  describeOutboxItem,
  getOutboxItems,
  remapProvisionalOutboxIds,
  setOutboxItemProcessing,
  setOutboxItemResult,
  setPhotoUploadReceipt as persistPhotoUploadReceipt,
  type OutboxItem,
  type UploadPhotoOutboxItem,
  resetProcessingItemsToQueued,
} from "@/lib/offlineOutbox";
import { readPhotoBytesFromVault } from "@/lib/offlinePhotoVault";
import {
  getProvisionalChecklist,
  isProvisionalEntityId,
  markProvisionalChecklistSynced,
  matchProvisionalToServerIds,
} from "@/lib/offlineProvisionalChecklist";

type ReplayClient = Pick<ConvexReactClient, "mutation"> &
  Partial<Pick<ConvexReactClient, "query">>;

type PhotoUploadReceiptSetter = (id: string, storageId: string) => Promise<void>;

type UploadPhotoPayloadWithMetadata = UploadPhotoOutboxItem["payload"];

/**
 * Fast exponential retries (1s, 2s, 4s, 8s, 16s, then 30s). After that a FAILED
 * item is never abandoned while online: it keeps retrying every
 * STEADY_RETRY_DELAY_MS until it syncs or turns into a CONFLICT.
 */
export const MAX_AUTO_RETRY_ATTEMPTS = 5;
export const BASE_RETRY_DELAY_MS = 1_000;
export const MAX_RETRY_DELAY_MS = 30_000;
export const STEADY_RETRY_DELAY_MS = 60_000;
/**
 * Abort a stalled photo POST so a weak (iOS cellular) connection fails fast and
 * retries instead of pinning the sync loop.
 */
export const PHOTO_UPLOAD_TIMEOUT_MS = 45_000;
/** Re-read the outbox after a pass so photos captured mid-flush sync in the same run. */
export const MAX_REPLAY_PASSES = 50;
/**
 * One FAILED item while online is an item-level hiccup: it backs off and the
 * pass keeps syncing other rooms. This many FAILED items in a row means the
 * connection itself is gone, so the pass stops.
 */
export const MAX_CONSECUTIVE_TRANSPORT_FAILURES = 2;

export const UNREADABLE_PHOTO_MESSAGE =
  "Saved photo on this device could not be read — please retake it.";

export type OfflineReplayResult = {
  attempted: number;
  synced: number;
  failed: number;
  conflicts: number;
  stoppedByNetwork: boolean;
  heldCompletions: number;
  nextRetryAt: number | null;
  /** Ready-to-send items remain (e.g. queued during the last pass): flush again now. */
  hasMorePending: boolean;
};

export type FlushOfflineOutboxOptions = {
  authenticatedUserId?: string;
  ignoreBackoff?: boolean;
  ignoreRetryLimit?: boolean;
  /**
   * Optional hard cap on automatic attempts per item. Defaults to Infinity:
   * auto-sync never abandons a FAILED item (it falls back to steady retries).
   */
  maxAttempts?: number;
  /**
   * Max concurrent photo uploads per wave. Defaults to 1 for deterministic
   * sequential replay; live sync passes 3 for ~3x faster multi-photo uploads.
   */
  photoConcurrency?: number;
  now?: () => number;
  setPhotoUploadReceipt?: PhotoUploadReceiptSetter;
};

export type OutboxOwnership = "SERVER" | "CLIENT";

export type ReplayConflictPolicy = {
  ownership: OutboxOwnership;
  summary: string;
  nextStep: string;
  canRetry: boolean;
};

const ROOM_PREREQUISITE_EVIDENCE_TYPES = new Set<OutboxItem["type"]>([
  "SET_TASK_COMPLETED",
  "SET_TASK_ISSUE",
  "UPDATE_ROOM_NOTES",
  "UPLOAD_PHOTO",
  "REMOVE_PHOTO",
]);

const INSPECTION_PREREQUISITE_TYPES = new Set<OutboxItem["type"]>([
  ...ROOM_PREREQUISITE_EVIDENCE_TYPES,
  "COMPLETE_ROOM",
]);

function toErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unknown replay failure";
}

/**
 * True for transport failures (fetch/WebSocket drops, timeouts) where the
 * action should be kept on the phone and replayed, never dropped.
 */
export function isLikelyNetworkFailure(error: unknown) {
  return isLikelyNetworkError(toErrorMessage(error));
}

function isLikelyNetworkError(message: string) {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("network") ||
    normalized.includes("failed to fetch") ||
    normalized.includes("fetch") ||
    normalized.includes("internet") ||
    normalized.includes("offline") ||
    normalized.includes("timeout") ||
    normalized.includes("timed out") ||
    // iOS Safari reports dropped fetch connections as "TypeError: Load failed".
    normalized.includes("load failed") ||
    normalized.includes("connection was lost")
  );
}

function isLikelyTransientServerError(message: string) {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("server error") ||
    normalized.includes("request id") ||
    normalized.includes("internal error") ||
    normalized.includes("internal server error") ||
    normalized.includes("service unavailable") ||
    normalized.includes("temporarily unavailable") ||
    normalized.includes("too many requests") ||
    normalized.includes("rate limit") ||
    normalized.includes("bad gateway") ||
    normalized.includes("gateway timeout") ||
    normalized.includes("status code 5")
  );
}

function isLikelyRetryablePhotoFailure(message: string) {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("upload failed") ||
    normalized.includes("upload url") ||
    normalized.includes("storage id") ||
    normalized.includes("waiting for authenticated user session")
  );
}

function isMissingStorageObjectError(message: string) {
  return message.toLowerCase().includes("photo storage id was not found");
}

function isUnreadablePhotoError(message?: string) {
  return Boolean(message?.includes(UNREADABLE_PHOTO_MESSAGE));
}

function isPhotoOwnerMismatchError(message?: string) {
  if (!message) {
    return false;
  }

  const normalized = message.toLowerCase();
  return (
    normalized.includes("does not match signed-in user") ||
    normalized.includes("different user account") ||
    normalized.includes("captured under a different account")
  );
}

export function getRetryBackoffMs(attempts: number) {
  if (attempts <= 0) {
    return 0;
  }

  return Math.min(MAX_RETRY_DELAY_MS, BASE_RETRY_DELAY_MS * 2 ** (attempts - 1));
}

/**
 * Delay before the next automatic retry after `attempts` failures:
 * 1s, 2s, 4s, 8s, 16s, 30s, then a steady STEADY_RETRY_DELAY_MS forever.
 */
export function getAutoRetryDelayMs(attempts: number) {
  if (attempts > MAX_AUTO_RETRY_ATTEMPTS + 1) {
    return STEADY_RETRY_DELAY_MS;
  }
  return getRetryBackoffMs(attempts);
}

/**
 * When a FAILED item is next due for an automatic retry.
 *
 * With the default `maxAttempts` (Infinity) this never returns null for a
 * FAILED item. Passing a finite `maxAttempts` keeps the bounded behaviour:
 * null once the item has used up its attempts.
 */
export function getItemNextRetryAt(
  item: Pick<OutboxItem, "status" | "attempts" | "lastProcessedAt" | "updatedAt" | "createdAt">,
  maxAttempts: number = Number.POSITIVE_INFINITY
) {
  if (item.status !== "FAILED" || item.attempts >= maxAttempts) {
    return null;
  }

  const delayMs = getAutoRetryDelayMs(item.attempts);
  const referenceTime = item.lastProcessedAt ?? item.updatedAt ?? item.createdAt;
  return referenceTime + delayMs;
}

export function isCompletionHeldByPrerequisite(
  item: OutboxItem,
  liveItems: Iterable<OutboxItem>
) {
  if (item.type === "COMPLETE_ROOM") {
    for (const candidate of liveItems) {
      if (candidate.id === item.id || candidate.status === "SYNCED") {
        continue;
      }

      if (
        ROOM_PREREQUISITE_EVIDENCE_TYPES.has(candidate.type) &&
        "roomInspectionId" in candidate.payload &&
        candidate.payload.roomInspectionId === item.payload.roomInspectionId
      ) {
        return true;
      }
    }

    return false;
  }

  if (item.type === "COMPLETE_INSPECTION") {
    for (const candidate of liveItems) {
      if (candidate.id === item.id || candidate.status === "SYNCED") {
        continue;
      }

      if (
        INSPECTION_PREREQUISITE_TYPES.has(candidate.type) &&
        "inspectionId" in candidate.payload &&
        candidate.payload.inspectionId === item.payload.inspectionId
      ) {
        return true;
      }
    }

    return false;
  }

  return false;
}

export function classifyReplayFailureStatus(
  message: string,
  itemType?: OutboxItem["type"]
) {
  // A local photo whose bytes are gone can never upload: surface it once.
  if (isUnreadablePhotoError(message)) {
    return "CONFLICT";
  }

  if (isLikelyNetworkError(message) || isLikelyTransientServerError(message)) {
    return "FAILED";
  }

  if (
    (itemType === "UPLOAD_PHOTO" || itemType === "REMOVE_PHOTO") &&
    isLikelyRetryablePhotoFailure(message)
  ) {
    return "FAILED";
  }

  return "CONFLICT";
}

export function getReplayConflictPolicy(item: OutboxItem): ReplayConflictPolicy {
  switch (item.type) {
    case "CREATE_INSPECTION":
      return {
        ownership: "SERVER",
        summary:
          "Checklist start is tied to the live schedule and server job state.",
        nextStep:
          "Refresh the schedule, confirm the assigned job still needs a checklist, then start or resume it from the live job card.",
        canRetry: false,
      };

    case "UPDATE_MY_JOB_STATUS":
      return {
        ownership: "SERVER",
        summary:
          "Worker job status is server-owned dispatch state and may have changed while this device was offline.",
        nextStep:
          "Refresh My Schedule, confirm the live job status, and then apply the new status again only if it is still correct.",
        canRetry: false,
      };

    case "UPLOAD_PHOTO":
      if (isUnreadablePhotoError(item.lastError)) {
        return {
          ownership: "CLIENT",
          summary:
            "The photo saved on this phone can no longer be read, so it cannot be uploaded.",
          nextStep:
            "Open the checklist, retake the photo for this room, then discard this item.",
          canRetry: false,
        };
      }
      if (isPhotoOwnerMismatchError(item.lastError)) {
        return {
          ownership: "CLIENT",
          summary:
            "This queued photo was captured under a different account than the one currently signed in.",
          nextStep:
            "Sign back in with the account that captured this photo to retry it, or discard it from the queue.",
          canRetry: true,
        };
      }
      return {
        ownership: "CLIENT",
        summary:
          "Checklist evidence is client-owned, but this replay could not be applied against the current server checklist state.",
        nextStep:
          "Open the checklist, compare the live room state, and retry this item if the field evidence should still be kept. Discard it if the server already has the right result or the checklist changed.",
        canRetry: true,
      };

    case "SET_TASK_COMPLETED":
    case "SET_TASK_ISSUE":
    case "UPDATE_ROOM_NOTES":
    case "REMOVE_PHOTO":
    case "COMPLETE_ROOM":
    case "COMPLETE_INSPECTION":
      return {
        ownership: "CLIENT",
        summary:
          "Checklist evidence is client-owned, but this replay could not be applied against the current server checklist state.",
        nextStep:
          "Open the checklist, compare the live room state, and retry this item if the field evidence should still be kept. Discard it if the server already has the right result or the checklist changed.",
        canRetry: true,
      };
  }
}

export function getOutboxReviewHref(item: OutboxItem) {
  if (item.type === "CREATE_INSPECTION" && item.payload.jobId) {
    return "/my-schedule";
  }

  if (item.type === "UPDATE_MY_JOB_STATUS") {
    return "/my-schedule";
  }

  if ("inspectionId" in item.payload) {
    return `/checklists/${item.payload.inspectionId}`;
  }

  return "/";
}

export function formatConflictMessage(item: OutboxItem) {
  const policy = getReplayConflictPolicy(item);
  const error = item.lastError ? ` Server response: ${item.lastError}.` : "";
  return `${describeOutboxItem(item)} conflicted. ${policy.summary}${error}`;
}

/**
 * Materializes the queued photo's bytes before any network work. A blob that
 * WebKit evicted from IndexedDB (read error) or that came back empty becomes a
 * non-retryable CONFLICT instead of poisoning the queue forever.
 */
async function readQueuedPhotoBytes(payload: UploadPhotoPayloadWithMetadata) {
  let bytes: ArrayBuffer | undefined;
  try {
    if (payload.fileBytes && payload.fileBytes.byteLength > 0) {
      bytes = payload.fileBytes;
    } else if (payload.vaulted && payload.localPhotoId) {
      const vaultEntry = await readPhotoBytesFromVault(payload.localPhotoId);
      if (vaultEntry && vaultEntry.bytes.byteLength > 0) {
        bytes = vaultEntry.bytes;
      }
    }

    if ((!bytes || bytes.byteLength === 0) && payload.file) {
      const candidate =
        typeof payload.file.arrayBuffer === "function"
          ? await payload.file.arrayBuffer()
          : await new Response(payload.file).arrayBuffer();
      if (candidate.byteLength > 0) {
        bytes = candidate;
      }
    }

    if ((!bytes || bytes.byteLength === 0) && payload.localPhotoId && !payload.vaulted) {
      const vaultEntry = await readPhotoBytesFromVault(payload.localPhotoId);
      if (vaultEntry && vaultEntry.bytes.byteLength > 0) {
        bytes = vaultEntry.bytes;
      }
    }
  } catch {
    bytes = undefined;
  }

  if (!bytes || bytes.byteLength === 0) {
    throw new Error(UNREADABLE_PHOTO_MESSAGE);
  }

  return bytes;
}

async function uploadPhotoBlob(
  client: ReplayClient,
  payload: UploadPhotoPayloadWithMetadata
) {
  const bytes = await readQueuedPhotoBytes(payload);

  const uploadUrl = await client.mutation(api.photos.generateUploadUrl, {
    roomInspectionId: payload.roomInspectionId as Id<"roomInspections">,
  });

  if (typeof uploadUrl !== "string" || uploadUrl.trim().length === 0) {
    throw new Error("Upload URL was not returned for queued photo");
  }

  const controller = typeof AbortController === "function" ? new AbortController() : undefined;
  const timeout = controller
    ? setTimeout(() => controller.abort(), PHOTO_UPLOAD_TIMEOUT_MS)
    : undefined;

  let response: Response;
  let body: { storageId?: Id<"_storage"> };
  try {
    response = await fetch(uploadUrl, {
      method: "POST",
      headers: {
        "Content-Type": payload.mimeType || "application/octet-stream",
      },
      // Plain bytes, not the IndexedDB Blob handle (iOS WebKit eviction bug).
      body: bytes,
      signal: controller?.signal,
    });

    if (!response.ok) {
      throwUploadHttpError(response.status, payload.fileName);
    }

    body = (await response.json()) as { storageId?: Id<"_storage"> };
  } catch (error) {
    if (error instanceof UploadHttpError) {
      throw error;
    }
    // Transport failures (Safari "Load failed", truncated JSON on a dropped
    // connection, our own timeout abort) must stay retryable, never CONFLICT.
    const reason = controller?.signal.aborted
      ? `network timeout after ${Math.round(PHOTO_UPLOAD_TIMEOUT_MS / 1000)}s`
      : `network error: ${toErrorMessage(error)}`;
    throw new Error(`Upload failed for ${payload.fileName} (${reason})`);
  } finally {
    if (timeout !== undefined) {
      clearTimeout(timeout);
    }
  }

  if (!body.storageId) {
    throw new Error(`Upload did not return a storage id for ${payload.fileName}`);
  }

  return String(body.storageId);
}

class UploadHttpError extends Error {}

/** Upload storage rejected the payload itself: retrying the same bytes cannot help. */
const PERMANENT_UPLOAD_HTTP_STATUSES = new Set([400, 413, 415, 422]);

function throwUploadHttpError(status: number, fileName: string): never {
  // 408, 429, 5xx (and anything else) stay retryable via "Upload failed".
  if (PERMANENT_UPLOAD_HTTP_STATUSES.has(status)) {
    throw new UploadHttpError(
      `Photo payload rejected by upload storage (HTTP ${status}) for ${fileName}`
    );
  }
  throw new UploadHttpError(`Upload failed for ${fileName} (HTTP ${status})`);
}

async function savePhotoAndVerifyResponse(
  client: ReplayClient,
  item: UploadPhotoOutboxItem,
  payload: UploadPhotoPayloadWithMetadata,
  storageId: string,
  localPhotoId: string
) {
  const photoId = await client.mutation(api.photos.save, {
    storageId: storageId as Id<"_storage">,
    roomInspectionId: payload.roomInspectionId as Id<"roomInspections">,
    fileName: payload.fileName,
    fileSize: payload.fileSize,
    mimeType: payload.mimeType,
    kind: payload.kind,
    localPhotoId,
  });

  if (typeof photoId !== "string" || photoId.trim().length === 0) {
    throw new Error(`Photo save returned an invalid response for ${payload.fileName}`);
  }

  const normalizedPhotoId = photoId.trim();
  if (item.resultId && item.resultId !== normalizedPhotoId) {
    throw new Error(
      `Photo save response (${normalizedPhotoId}) did not match prior photo record (${item.resultId})`
    );
  }

  return normalizedPhotoId;
}

async function replayUploadPhoto(
  client: ReplayClient,
  item: UploadPhotoOutboxItem,
  context: {
    authenticatedUserId?: string;
    setPhotoUploadReceipt?: PhotoUploadReceiptSetter;
  }
) {
  const payload = item.payload as UploadPhotoPayloadWithMetadata;
  const ownerId = payload.ownerId?.trim();
  if (ownerId) {
    if (!context.authenticatedUserId) {
      throw new Error("Waiting for authenticated user session to verify photo ownership");
    }

    if (ownerId !== context.authenticatedUserId) {
      throw new Error("Queued photo owner does not match signed-in user");
    }
  }

  const localPhotoId = payload.localPhotoId?.trim();
  if (!localPhotoId) {
    throw new Error(`Queued photo is missing localPhotoId for ${payload.fileName}`);
  }

  let storageId = payload.uploadStorageId?.trim() || undefined;
  const usedCheckpointedStorage = Boolean(storageId);

  if (!storageId) {
    storageId = await uploadPhotoBlob(client, payload);
    if (context.setPhotoUploadReceipt) {
      await context.setPhotoUploadReceipt(item.id, storageId);
    }
  }

  try {
    return await savePhotoAndVerifyResponse(client, item, payload, storageId, localPhotoId);
  } catch (error) {
    if (usedCheckpointedStorage && isMissingStorageObjectError(toErrorMessage(error))) {
      const refreshedStorageId = await uploadPhotoBlob(client, payload);
      if (context.setPhotoUploadReceipt) {
        await context.setPhotoUploadReceipt(item.id, refreshedStorageId);
      }
      return await savePhotoAndVerifyResponse(
        client,
        item,
        payload,
        refreshedStorageId,
        localPhotoId
      );
    }

    throw error;
  }
}

async function reconcileProvisionalInspection(
  client: ReplayClient,
  localInspectionId: string,
  serverInspectionId: string
) {
  const provisional = await getProvisionalChecklist(localInspectionId);
  if (!provisional || typeof client.query !== "function") {
    await markProvisionalChecklistSynced(localInspectionId, serverInspectionId);
    return;
  }

  type ServerRoomWithTasks = {
    _id: string;
    roomName: string;
    taskResults: Array<{ _id: string; taskDescription: string }>;
  };

  let serverRooms: ServerRoomWithTasks[] = [];
  try {
    const full = (await client.query(api.inspections.getFullById, {
      inspectionId: serverInspectionId as Id<"inspections">,
    })) as { roomDetails?: ServerRoomWithTasks[] } | null;
    if (full?.roomDetails) {
      serverRooms = full.roomDetails;
    }
  } catch {
    // Backwards-compatible fallback when backend hasn't deployed `getFullById` yet.
    try {
      const summary = (await client.query(api.inspections.getById, {
        inspectionId: serverInspectionId as Id<"inspections">,
      })) as { roomInspections?: Array<{ _id: string; roomName: string }> } | null;
      if (summary?.roomInspections?.length) {
        const details = await Promise.all(
          summary.roomInspections.map((room) =>
            client.query!(api.roomInspections.getById, {
              roomInspectionId: room._id as Id<"roomInspections">,
            }) as Promise<ServerRoomWithTasks | null>
          )
        );
        serverRooms = details.filter((room): room is ServerRoomWithTasks => room !== null);
      }
    } catch {
      // If loading server rooms fails transiently, keep the map minimal; items will wait.
      throw new Error("Network error: could not load newly created checklist rooms to finish sync");
    }
  }

  const mapping = matchProvisionalToServerIds(provisional, serverInspectionId, serverRooms);
  if (typeof remapProvisionalOutboxIds === "function") {
    await remapProvisionalOutboxIds(mapping);
  }
  await markProvisionalChecklistSynced(localInspectionId, serverInspectionId);
}

function itemUsesProvisionalIds(item: OutboxItem): boolean {
  if (item.type === "CREATE_INSPECTION") return false;
  const payload = item.payload as Record<string, unknown>;
  return (
    isProvisionalEntityId(payload.inspectionId as string | undefined) ||
    isProvisionalEntityId(payload.roomInspectionId as string | undefined) ||
    isProvisionalEntityId(payload.taskResultId as string | undefined)
  );
}

async function replayItem(
  client: ReplayClient,
  item: OutboxItem,
  context: {
    authenticatedUserId?: string;
    setPhotoUploadReceipt?: PhotoUploadReceiptSetter;
  }
) {
  switch (item.type) {
    case "CREATE_INSPECTION": {
      const result = await client.mutation(api.inspections.create, {
        propertyId: item.payload.propertyId as Id<"properties">,
        type: item.payload.type,
        ...(item.payload.jobId ? { jobId: item.payload.jobId as Id<"jobs"> } : {}),
        ...(item.payload.assigneeId
          ? { assigneeId: item.payload.assigneeId as Id<"users"> }
          : {}),
      });
      const serverInspectionId = result ? String(result) : undefined;
      if (serverInspectionId && item.payload.localInspectionId) {
        await reconcileProvisionalInspection(
          client,
          item.payload.localInspectionId,
          serverInspectionId
        );
      }
      return serverInspectionId;
    }

    case "SET_TASK_COMPLETED":
      await client.mutation(api.taskResults.setCompleted, {
        taskResultId: item.payload.taskResultId as Id<"taskResults">,
        completed: item.payload.completed,
      });
      return undefined;

    case "SET_TASK_ISSUE":
      await client.mutation(api.taskResults.setIssue, {
        taskResultId: item.payload.taskResultId as Id<"taskResults">,
        hasIssue: item.payload.hasIssue,
        issueNotes: item.payload.issueNotes,
      });
      return undefined;

    case "UPDATE_ROOM_NOTES":
      await client.mutation(api.roomInspections.updateNotes, {
        roomInspectionId: item.payload.roomInspectionId as Id<"roomInspections">,
        notes: item.payload.notes,
      });
      return undefined;

    case "UPLOAD_PHOTO":
      return await replayUploadPhoto(client, item, context);

    case "REMOVE_PHOTO":
      await client.mutation(api.photos.remove, {
        photoId: item.payload.photoId as Id<"photos">,
      });
      return undefined;

    case "COMPLETE_ROOM":
      await client.mutation(api.roomInspections.complete, {
        roomInspectionId: item.payload.roomInspectionId as Id<"roomInspections">,
      });
      return undefined;

    case "COMPLETE_INSPECTION":
      await client.mutation(api.inspections.complete, {
        inspectionId: item.payload.inspectionId as Id<"inspections">,
        notes: item.payload.notes,
      });
      return undefined;

    case "UPDATE_MY_JOB_STATUS":
      await client.mutation(api.jobs.updateMyStatus, {
        jobId: item.payload.jobId as Id<"jobs">,
        status: item.payload.status,
      });
      return undefined;
  }
}

function isCompletionItem(item: OutboxItem) {
  return item.type === "COMPLETE_ROOM" || item.type === "COMPLETE_INSPECTION";
}

export async function flushOfflineOutbox(
  client: ReplayClient,
  options?: FlushOfflineOutboxOptions
): Promise<OfflineReplayResult> {
  // Anything left PROCESSING was interrupted (reload, backgrounded tab, crash).
  // Its uploadStorageId receipt, if any, survives the reset.
  await resetProcessingItemsToQueued();

  const nowFn = options?.now ?? Date.now;
  const maxAttempts = options?.maxAttempts ?? Number.POSITIVE_INFINITY;
  const photoConcurrency = Math.max(1, Math.min(6, options?.photoConcurrency ?? 1));
  const ignoreBackoff = options?.ignoreBackoff ?? false;
  const ignoreRetryLimit = options?.ignoreRetryLimit ?? false;
  const setPhotoUploadReceipt =
    options?.setPhotoUploadReceipt ?? persistPhotoUploadReceipt;

  let earliestNextRetryAt: number | null = null;
  const recordNextRetryAt = (candidate: number | null) => {
    if (
      candidate !== null &&
      (earliestNextRetryAt === null || candidate < earliestNextRetryAt)
    ) {
      earliestNextRetryAt = candidate;
    }
  };

  const result: OfflineReplayResult = {
    attempted: 0,
    synced: 0,
    failed: 0,
    conflicts: 0,
    stoppedByNetwork: false,
    heldCompletions: 0,
    nextRetryAt: null,
    hasMorePending: false,
  };

  // FAILED items in a row while online; reset by any server response.
  let consecutiveFailures = 0;
  let passesExhausted = true;

  // Items decided this run (replayed, skipped by backoff/limit, or gone).
  const visitedIds = new Set<string>();
  // Completions still waiting on room/checklist evidence at their last check.
  const heldIds = new Set<string>();

  const isItemReadyForAttempt = (snapshotItem: OutboxItem): boolean => {
    if (snapshotItem.status === "FAILED") {
      if (!ignoreRetryLimit && snapshotItem.attempts >= maxAttempts) {
        visitedIds.add(snapshotItem.id);
        return false;
      }

      if (!ignoreBackoff) {
        const retryAt = getItemNextRetryAt(
          snapshotItem,
          ignoreRetryLimit ? Number.POSITIVE_INFINITY : maxAttempts
        );
        if (retryAt !== null && nowFn() < retryAt) {
          recordNextRetryAt(retryAt);
          visitedIds.add(snapshotItem.id);
          return false;
        }
      }
    }
    return true;
  };

  const executeClaimedItem = async (item: OutboxItem) => {
    result.attempted += 1;
    try {
      const replayResultId = await replayItem(client, item, {
        authenticatedUserId: options?.authenticatedUserId,
        setPhotoUploadReceipt,
      });
      await setOutboxItemResult(item.id, {
        status: "SYNCED",
        resultId: replayResultId,
      });
      return { outcome: "SYNCED" as const };
    } catch (error) {
      const message = toErrorMessage(error);
      const failureStatus = classifyReplayFailureStatus(message, item.type);
      const processedAt = nowFn();
      const nextAttempts = item.attempts + 1;

      await setOutboxItemResult(item.id, {
        status: failureStatus,
        lastError: message,
      });

      return {
        outcome: failureStatus,
        nextRetryAt:
          failureStatus === "FAILED" && (ignoreRetryLimit || nextAttempts < maxAttempts)
            ? processedAt + getAutoRetryDelayMs(nextAttempts)
            : null,
      };
    }
  };

  for (let pass = 0; pass < MAX_REPLAY_PASSES && !result.stoppedByNetwork; pass += 1) {
    // Re-read each pass so photos captured while earlier ones were uploading
    // (and completions queued after them) sync in this same run.
    const pendingItems = (await getOutboxItems()).filter(
      (item) =>
        (item.status === "QUEUED" || item.status === "FAILED") && !visitedIds.has(item.id)
    );
    let progressed = false;

    for (let idx = 0; idx < pendingItems.length; idx += 1) {
      const snapshotItem = pendingItems[idx]!;
      if (isBrowserOffline()) {
        result.stoppedByNetwork = true;
        break;
      }

      // Items belonging to an offline-started provisional checklist must wait
      // until its CREATE_INSPECTION item syncs and remaps their local IDs.
      if (itemUsesProvisionalIds(snapshotItem)) {
        heldIds.add(snapshotItem.id);
        continue;
      }

      if (isCompletionItem(snapshotItem)) {
        // Check against live storage, not the pass snapshot: a photo may have
        // been captured for this room after the snapshot was taken.
        if (isCompletionHeldByPrerequisite(snapshotItem, await getOutboxItems())) {
          heldIds.add(snapshotItem.id);
          continue;
        }
      }

      if (!isItemReadyForAttempt(snapshotItem)) {
        continue;
      }

      // Parallel photo upload burst when photoConcurrency > 1:
      // claim up to `photoConcurrency` adjacent ready UPLOAD_PHOTO items so a
      // 12-photo room finishes ~3x faster without violating completion ordering.
      if (photoConcurrency > 1 && snapshotItem.type === "UPLOAD_PHOTO") {
        const batch: OutboxItem[] = [];
        let cursor = idx;
        while (cursor < pendingItems.length && batch.length < photoConcurrency) {
          const candidate = pendingItems[cursor]!;
          if (candidate.type !== "UPLOAD_PHOTO" || itemUsesProvisionalIds(candidate)) {
            break;
          }
          if (!isItemReadyForAttempt(candidate)) {
            cursor += 1;
            continue;
          }
          visitedIds.add(candidate.id);
          heldIds.delete(candidate.id);
          const claimed = await setOutboxItemProcessing(candidate.id);
          if (claimed) {
            batch.push(claimed);
          }
          cursor += 1;
        }
        idx = cursor - 1;

        if (batch.length === 0) {
          continue;
        }

        progressed = true;
        const outcomes = await Promise.all(batch.map((claimed) => executeClaimedItem(claimed)));

        for (const entry of outcomes) {
          if (entry.outcome === "SYNCED") {
            result.synced += 1;
            consecutiveFailures = 0;
          } else if (entry.outcome === "FAILED") {
            result.failed += 1;
            consecutiveFailures += 1;
            recordNextRetryAt(entry.nextRetryAt);
          } else {
            consecutiveFailures = 0;
            result.conflicts += 1;
          }
        }

        if (
          result.failed > 0 &&
          (isBrowserOffline() || consecutiveFailures >= MAX_CONSECUTIVE_TRANSPORT_FAILURES)
        ) {
          result.stoppedByNetwork = true;
          break;
        }
        continue;
      }

      visitedIds.add(snapshotItem.id);
      heldIds.delete(snapshotItem.id);

      // Claim the freshest stored copy. Items removed or superseded since the
      // snapshot (deleted queued photo, cleared room completion, replaced task
      // toggle) are skipped instead of replaying stale intent.
      const item = await setOutboxItemProcessing(snapshotItem.id);
      if (!item) {
        continue;
      }

      progressed = true;
      const entry = await executeClaimedItem(item);

      if (entry.outcome === "SYNCED") {
        result.synced += 1;
        consecutiveFailures = 0;
        // If a provisional CREATE_INSPECTION just remapped child items, immediately
        // start a fresh pass so remapped items are read with their new server IDs.
        if (item.type === "CREATE_INSPECTION" && item.payload.localInspectionId) {
          break;
        }
      } else if (entry.outcome === "FAILED") {
        result.failed += 1;
        consecutiveFailures += 1;
        recordNextRetryAt(entry.nextRetryAt);
        // One failure while online is item-level (a single dropped photo
        // POST): keep syncing other rooms. Its own room/checklist completion
        // stays held by isCompletionHeldByPrerequisite. Stop only when the
        // device is offline or failures repeat back to back.
        if (
          isBrowserOffline() ||
          consecutiveFailures >= MAX_CONSECUTIVE_TRANSPORT_FAILURES
        ) {
          result.stoppedByNetwork = true;
          break;
        }
      } else {
        // A conflict is still a server response: the connection works.
        consecutiveFailures = 0;
        result.conflicts += 1;
      }
    }

    if (!progressed) {
      passesExhausted = false;
      break;
    }
  }

  result.heldCompletions = heldIds.size;
  result.nextRetryAt = earliestNextRetryAt;
  if (!result.stoppedByNetwork) {
    result.hasMorePending =
      passesExhausted || (await hasReadyPendingItems(visitedIds));
  }
  return result;
}

function isBrowserOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/**
 * True when an item not handled this run is ready to send right now (queued
 * after the last pass's snapshot, or a completion whose prerequisites just
 * synced), so the caller should flush again instead of waiting.
 */
async function hasReadyPendingItems(visitedIds: Set<string>) {
  const liveItems = await getOutboxItems();
  return liveItems.some(
    (item) =>
      item.status === "QUEUED" &&
      !visitedIds.has(item.id) &&
      !itemUsesProvisionalIds(item) &&
      !(isCompletionItem(item) && isCompletionHeldByPrerequisite(item, liveItems))
  );
}
