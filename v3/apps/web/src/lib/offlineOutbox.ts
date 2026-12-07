import { openDB } from "idb";

function generateLocalId() {
  if (typeof crypto !== "undefined") {
    if (typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }

    if (typeof crypto.getRandomValues === "function") {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
      return [
        hex.slice(0, 4).join(""),
        hex.slice(4, 6).join(""),
        hex.slice(6, 8).join(""),
        hex.slice(8, 10).join(""),
        hex.slice(10, 16).join(""),
      ].join("-");
    }
  }

  return `fallback-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export type CreateInspectionPayload = {
  propertyId: string;
  type: "CLEANING" | "INSPECTION";
  jobId?: string;
  /** Admin-only: start on behalf of an eligible worker. Omitted = run as the signed-in user. */
  assigneeId?: string;
};

export type SetTaskCompletedPayload = {
  inspectionId: string;
  roomInspectionId: string;
  taskResultId: string;
  completed: boolean;
  previousCompleted?: boolean;
};

export type SetTaskIssuePayload = {
  inspectionId: string;
  roomInspectionId: string;
  taskResultId: string;
  hasIssue: boolean;
  issueNotes?: string;
  previousHasIssue?: boolean;
};

export type UpdateRoomNotesPayload = {
  inspectionId: string;
  roomInspectionId: string;
  notes: string;
};

export type CompleteRoomPayload = {
  inspectionId: string;
  roomInspectionId: string;
};

export type CompleteInspectionPayload = {
  inspectionId: string;
  notes?: string;
};

export type WorkerEditableStatus = "IN_PROGRESS" | "BLOCKED";

export type UpdateMyJobStatusPayload = {
  jobId: string;
  status: WorkerEditableStatus;
};

export type PhotoKind = "BEFORE" | "AFTER" | "ISSUE" | "GENERAL";

export type UploadPhotoPayload = {
  inspectionId: string;
  roomInspectionId: string;
  localPhotoId: string;
  ownerId?: string;
  uploadStorageId?: string;
  /**
   * The photo. For photos queued by this build it is rebuilt from `fileBytes`
   * on every read; older records still store the Blob itself.
   */
  file: Blob;
  /**
   * Raw photo bytes persisted in IndexedDB. iOS Safari/WebKit can evict the
   * backing data of Blobs stored in IndexedDB ("WebKitBlobResource error"),
   * which used to poison uploads forever; plain bytes cannot be evicted that way.
   */
  fileBytes?: ArrayBuffer;
  fileName: string;
  fileSize: number;
  mimeType: string;
  kind?: PhotoKind;
};

export type RemovePhotoPayload = {
  inspectionId: string;
  roomInspectionId: string;
  photoId: string;
};

export type OutboxItemStatus =
  | "QUEUED"
  | "PROCESSING"
  | "FAILED"
  | "CONFLICT"
  | "SYNCED";

export type OutboxItemType =
  | "CREATE_INSPECTION"
  | "SET_TASK_COMPLETED"
  | "SET_TASK_ISSUE"
  | "UPDATE_ROOM_NOTES"
  | "UPLOAD_PHOTO"
  | "REMOVE_PHOTO"
  | "COMPLETE_ROOM"
  | "COMPLETE_INSPECTION"
  | "UPDATE_MY_JOB_STATUS";

type BaseOutboxItem<TType extends OutboxItemType, TPayload> = {
  id: string;
  type: TType;
  payload: TPayload;
  createdAt: number;
  updatedAt: number;
  attempts: number;
  status: OutboxItemStatus;
  lastError?: string;
  lastProcessedAt?: number;
  dedupeKey?: string;
  resultId?: string;
};

export type CreateInspectionOutboxItem = BaseOutboxItem<
  "CREATE_INSPECTION",
  CreateInspectionPayload
>;

export type SetTaskCompletedOutboxItem = BaseOutboxItem<
  "SET_TASK_COMPLETED",
  SetTaskCompletedPayload
>;

export type SetTaskIssueOutboxItem = BaseOutboxItem<
  "SET_TASK_ISSUE",
  SetTaskIssuePayload
>;

export type UpdateRoomNotesOutboxItem = BaseOutboxItem<
  "UPDATE_ROOM_NOTES",
  UpdateRoomNotesPayload
>;

export type UploadPhotoOutboxItem = BaseOutboxItem<"UPLOAD_PHOTO", UploadPhotoPayload>;

export type RemovePhotoOutboxItem = BaseOutboxItem<"REMOVE_PHOTO", RemovePhotoPayload>;

export type CompleteRoomOutboxItem = BaseOutboxItem<
  "COMPLETE_ROOM",
  CompleteRoomPayload
>;

export type CompleteInspectionOutboxItem = BaseOutboxItem<
  "COMPLETE_INSPECTION",
  CompleteInspectionPayload
>;

export type UpdateMyJobStatusOutboxItem = BaseOutboxItem<
  "UPDATE_MY_JOB_STATUS",
  UpdateMyJobStatusPayload
>;

export type OutboxItem =
  | CreateInspectionOutboxItem
  | SetTaskCompletedOutboxItem
  | SetTaskIssueOutboxItem
  | UpdateRoomNotesOutboxItem
  | UploadPhotoOutboxItem
  | RemovePhotoOutboxItem
  | CompleteRoomOutboxItem
  | CompleteInspectionOutboxItem
  | UpdateMyJobStatusOutboxItem;

type QueueActionableItem = Exclude<OutboxItem, { status: "SYNCED" | "CONFLICT" }>;

const DB_NAME = "dazzle-divas-v3";
const DB_VERSION = 3;
const STORE = "outbox";
/** [status, payload.ownerId] — only owned photo uploads are indexed. */
const STATUS_OWNER_INDEX = "statusOwner";

function notifyOutboxChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("dazzle:outbox-changed"));
  }
}

function isResolvedStatus(status: OutboxItemStatus) {
  return status === "SYNCED";
}

function isActionableStatus(status: OutboxItemStatus) {
  return status !== "SYNCED" && status !== "CONFLICT";
}

function isDiscardableStatus(status: OutboxItemStatus) {
  return status !== "SYNCED";
}

function isArrayBufferLike(value: unknown): value is ArrayBuffer {
  if (typeof ArrayBuffer !== "undefined" && value instanceof ArrayBuffer) {
    return true;
  }
  // Records cloned across realms (tests, workers) fail instanceof checks.
  return (
    typeof value === "object" &&
    value !== null &&
    Object.prototype.toString.call(value) === "[object ArrayBuffer]"
  );
}

function isBlobLike(value: unknown): value is Blob {
  if (typeof Blob !== "undefined" && value instanceof Blob) {
    return true;
  }
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Blob).size === "number" &&
    typeof (value as Blob).slice === "function"
  );
}

/** Reads a Blob's bytes, with a Response fallback for older WebKit builds. */
export async function readBlobBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") {
    return await blob.arrayBuffer();
  }
  return await new Response(blob).arrayBuffer();
}

function hydrateUploadPhotoPayload(payload: Partial<UploadPhotoPayload>) {
  const mimeType = payload.mimeType || "application/octet-stream";
  if (isArrayBufferLike(payload.fileBytes) && payload.fileBytes.byteLength > 0) {
    return { ...payload, file: new Blob([payload.fileBytes], { type: mimeType }) };
  }
  if (!isBlobLike(payload.file)) {
    // Missing/corrupted: an empty Blob makes replay classify the item as an
    // unreadable-photo CONFLICT instead of retrying it forever.
    return { ...payload, file: new Blob([], { type: mimeType }) };
  }
  return payload;
}

export function normalizeOutboxItem(raw: Partial<OutboxItem> & { id: string; type: OutboxItemType }) {
  const createdAt = raw.createdAt ?? Date.now();
  const status = raw.status ?? "QUEUED";
  const rawPayload = raw.payload ?? {};

  return {
    ...raw,
    createdAt,
    updatedAt: raw.updatedAt ?? createdAt,
    attempts: raw.attempts ?? 0,
    status,
    payload:
      raw.type === "UPLOAD_PHOTO"
        ? hydrateUploadPhotoPayload(rawPayload as Partial<UploadPhotoPayload>)
        : rawPayload,
  } as OutboxItem;
}

/**
 * Shape written to IndexedDB. Photos that carry `fileBytes` drop the hydrated
 * Blob so bytes are stored once; legacy Blob-only records are kept as-is.
 */
export function toStoredRecord(item: OutboxItem): OutboxItem {
  if (
    item.type === "UPLOAD_PHOTO" &&
    isArrayBufferLike(item.payload.fileBytes) &&
    item.payload.fileBytes.byteLength > 0
  ) {
    const { file: _file, ...payload } = item.payload;
    return { ...item, payload } as unknown as OutboxItem;
  }
  return item;
}

let connection: ReturnType<typeof openDB> | undefined;

function db() {
  return connection ??= openDB(DB_NAME, DB_VERSION, {
    blocking() {
      void connection?.then((database) => database.close());
      connection = undefined;
    },
    terminated() { connection = undefined; },
    upgrade(database, _oldVersion, _newVersion, transaction) {
      if (!database.objectStoreNames.contains(STORE)) {
        const store = database.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt");
        store.createIndex("status", "status");
        store.createIndex(STATUS_OWNER_INDEX, ["status", "payload.ownerId"]);
        return;
      }

      const store = transaction.objectStore(STORE);

      if (!store.indexNames.contains("createdAt")) {
        store.createIndex("createdAt", "createdAt");
      }

      if (!store.indexNames.contains("status")) {
        store.createIndex("status", "status");
      }

      if (!store.indexNames.contains(STATUS_OWNER_INDEX)) {
        store.createIndex(STATUS_OWNER_INDEX, ["status", "payload.ownerId"]);
      }
    },
  }).catch((error) => { connection = undefined; throw error; });
}

async function listItemsInternal() {
  const database = await db();
  const items = await database.getAllFromIndex(STORE, "createdAt");
  return (items as Array<Partial<OutboxItem> & { id: string; type: OutboxItemType }>)
    .map(normalizeOutboxItem)
    .sort((left, right) => left.createdAt - right.createdAt);
}

async function putItem(item: OutboxItem) {
  const database = await db();
  await database.put(STORE, toStoredRecord(item));
  notifyOutboxChanged();
}

async function putItems(items: OutboxItem[]) {
  if (items.length === 0) {
    return;
  }

  const database = await db();
  const transaction = database.transaction(STORE, "readwrite");
  for (const item of items) {
    await transaction.store.put(toStoredRecord(item));
  }
  await transaction.done;
  notifyOutboxChanged();
}

async function deleteItems(ids: string[]) {
  if (ids.length === 0) {
    return;
  }

  const database = await db();
  const transaction = database.transaction(STORE, "readwrite");
  for (const id of ids) {
    await transaction.store.delete(id);
  }
  await transaction.done;
  notifyOutboxChanged();
}

async function deleteMatchingItems(predicate: (item: OutboxItem) => boolean) {
  const items = await listItemsInternal();
  const ids = items.filter(predicate).map((item) => item.id);
  await deleteItems(ids);
}

async function replaceByDedupeKey<T extends OutboxItem>(
  item: T,
  predicate: (existing: OutboxItem) => boolean
) {
  const items = await listItemsInternal();
  const database = await db();
  const transaction = database.transaction(STORE, "readwrite");

  for (const existing of items) {
    if (predicate(existing)) {
      await transaction.store.delete(existing.id);
    }
  }

  await transaction.store.put(toStoredRecord(item));
  await transaction.done;
  notifyOutboxChanged();
}

function makeBaseItem<TType extends OutboxItemType, TPayload>(
  type: TType,
  payload: TPayload,
  dedupeKey?: string
): BaseOutboxItem<TType, TPayload> {
  const createdAt = Date.now();
  return {
    id: generateLocalId(),
    type,
    payload,
    createdAt,
    updatedAt: createdAt,
    attempts: 0,
    status: "QUEUED",
    dedupeKey,
  };
}

async function clearPendingInspectionCompletion(inspectionId: string) {
  await deleteMatchingItems(
    (item) =>
      isActionableStatus(item.status) &&
      item.type === "COMPLETE_INSPECTION" &&
      item.payload.inspectionId === inspectionId
  );
}

async function clearPendingRoomCompletion(inspectionId: string, roomInspectionId: string) {
  await deleteMatchingItems(
    (item) =>
      isActionableStatus(item.status) &&
      ((item.type === "COMPLETE_ROOM" &&
        item.payload.roomInspectionId === roomInspectionId) ||
        (item.type === "COMPLETE_INSPECTION" &&
          item.payload.inspectionId === inspectionId))
  );
}

export function isOutboxActionable(item: OutboxItem): item is QueueActionableItem {
  return isActionableStatus(item.status);
}

export function isOutboxResolved(item: OutboxItem) {
  return isResolvedStatus(item.status);
}

function getInspectionIdForItem(item: OutboxItem) {
  return "inspectionId" in item.payload ? item.payload.inspectionId : undefined;
}

function getRoomInspectionIdForItem(item: OutboxItem) {
  return "roomInspectionId" in item.payload ? item.payload.roomInspectionId : undefined;
}

function shouldCascadeDiscardCompletionItems(item: OutboxItem) {
  switch (item.type) {
    case "SET_TASK_COMPLETED":
    case "UPLOAD_PHOTO":
    case "REMOVE_PHOTO":
    case "COMPLETE_ROOM":
      return true;
    default:
      return false;
  }
}

export function getDiscardedOutboxItemIds(items: OutboxItem[], id: string) {
  const target = items.find((candidate) => candidate.id === id);

  if (!target) {
    return [];
  }

  const discardedIds = new Set<string>([target.id]);

  if (!shouldCascadeDiscardCompletionItems(target)) {
    return [...discardedIds];
  }

  const inspectionId = getInspectionIdForItem(target);
  const roomInspectionId = getRoomInspectionIdForItem(target);

  for (const item of items) {
    if (!isDiscardableStatus(item.status) || item.id === target.id) {
      continue;
    }

    if (
      roomInspectionId &&
      item.type === "COMPLETE_ROOM" &&
      item.payload.roomInspectionId === roomInspectionId
    ) {
      discardedIds.add(item.id);
      continue;
    }

    if (
      inspectionId &&
      item.type === "COMPLETE_INSPECTION" &&
      item.payload.inspectionId === inspectionId
    ) {
      discardedIds.add(item.id);
    }
  }

  return [...discardedIds];
}

export function getDiscardedDependentOutboxItemCount(items: OutboxItem[], id: string) {
  return Math.max(0, getDiscardedOutboxItemIds(items, id).length - 1);
}

export function describeOutboxItem(item: OutboxItem) {
  switch (item.type) {
    case "CREATE_INSPECTION":
      return item.payload.jobId ? "Queued checklist start from schedule" : "Queued checklist start";
    case "SET_TASK_COMPLETED":
      return item.payload.completed ? "Queued task completion" : "Queued task reopen";
    case "SET_TASK_ISSUE":
      return item.payload.hasIssue ? "Queued task issue" : "Queued issue clear";
    case "UPDATE_ROOM_NOTES":
      return "Queued room notes";
    case "UPLOAD_PHOTO":
      return `Queued photo upload: ${item.payload.fileName}`;
    case "REMOVE_PHOTO":
      return "Queued photo removal";
    case "COMPLETE_ROOM":
      return "Queued room completion";
    case "COMPLETE_INSPECTION":
      return "Queued checklist completion";
    case "UPDATE_MY_JOB_STATUS":
      return `Queued worker status: ${item.payload.status}`;
  }
}

export async function queueCreateInspection(payload: CreateInspectionPayload) {
  const item = makeBaseItem(
    "CREATE_INSPECTION",
    payload,
    payload.jobId ? `CREATE_INSPECTION:${payload.jobId}` : undefined
  );

  if (item.dedupeKey) {
    await replaceByDedupeKey(
      item,
      (existing) =>
        isActionableStatus(existing.status) && existing.dedupeKey === item.dedupeKey
    );
  } else {
    await putItem(item);
  }

  return item.id;
}

export async function queueSetTaskCompleted(payload: SetTaskCompletedPayload) {
  const item = makeBaseItem(
    "SET_TASK_COMPLETED",
    payload,
    `TASK_RESULT:${payload.taskResultId}`
  );

  if (!payload.completed) {
    await clearPendingRoomCompletion(payload.inspectionId, payload.roomInspectionId);
  }

  await replaceByDedupeKey(
    item,
    (existing) => isActionableStatus(existing.status) && existing.dedupeKey === item.dedupeKey
  );

  return item.id;
}

export async function queueSetTaskIssue(payload: SetTaskIssuePayload) {
  const item = makeBaseItem(
    "SET_TASK_ISSUE",
    {
      ...payload,
      issueNotes: payload.hasIssue ? payload.issueNotes?.trim() || undefined : undefined,
    },
    `TASK_ISSUE:${payload.taskResultId}`
  );

  await replaceByDedupeKey(
    item,
    (existing) => isActionableStatus(existing.status) && existing.dedupeKey === item.dedupeKey
  );

  return item.id;
}

export async function queueUpdateRoomNotes(payload: UpdateRoomNotesPayload) {
  const item = makeBaseItem(
    "UPDATE_ROOM_NOTES",
    payload,
    `ROOM_NOTES:${payload.roomInspectionId}`
  );

  await replaceByDedupeKey(
    item,
    (existing) => isActionableStatus(existing.status) && existing.dedupeKey === item.dedupeKey
  );

  return item.id;
}

export async function queueUploadPhoto(
  payload: Omit<UploadPhotoPayload, "localPhotoId">
) {
  const [localPhotoId] = await queueUploadPhotos([payload]);
  return localPhotoId;
}

export async function queueUploadPhotos(
  payloads: Array<Omit<UploadPhotoPayload, "localPhotoId">>
) {
  if (payloads.length === 0) {
    return [];
  }

  const items = await Promise.all(
    payloads.map(async (payload) => {
      let fileBytes: ArrayBuffer | undefined;
      try {
        const bytes = await readBlobBytes(payload.file);
        fileBytes = bytes.byteLength > 0 ? bytes : undefined;
      } catch {
        // Fall back to storing the Blob itself (pre-bytes behaviour).
        fileBytes = undefined;
      }

      return makeBaseItem("UPLOAD_PHOTO", {
        ...payload,
        ...(fileBytes ? { fileBytes } : {}),
        localPhotoId: `local-photo:${generateLocalId()}`,
      });
    })
  );

  await putItems(items);
  return items.map((item) => item.payload.localPhotoId);
}

export async function removeQueuedLocalPhoto(localPhotoId: string) {
  await deleteMatchingItems(
    (item) =>
      item.status !== "SYNCED" &&
      item.type === "UPLOAD_PHOTO" &&
      item.payload.localPhotoId === localPhotoId
  );
}

export async function queueRemovePhoto(payload: RemovePhotoPayload) {
  await clearPendingRoomCompletion(payload.inspectionId, payload.roomInspectionId);

  const item = makeBaseItem("REMOVE_PHOTO", payload, `REMOVE_PHOTO:${payload.photoId}`);
  await replaceByDedupeKey(
    item,
    (existing) => isActionableStatus(existing.status) && existing.dedupeKey === item.dedupeKey
  );

  return item.id;
}

export async function queueCompleteRoom(payload: CompleteRoomPayload) {
  const item = makeBaseItem("COMPLETE_ROOM", payload, `COMPLETE_ROOM:${payload.roomInspectionId}`);

  await replaceByDedupeKey(
    item,
    (existing) => isActionableStatus(existing.status) && existing.dedupeKey === item.dedupeKey
  );

  return item.id;
}

export async function queueCompleteInspection(payload: CompleteInspectionPayload) {
  const item = makeBaseItem(
    "COMPLETE_INSPECTION",
    payload,
    `COMPLETE_INSPECTION:${payload.inspectionId}`
  );

  await replaceByDedupeKey(
    item,
    (existing) => isActionableStatus(existing.status) && existing.dedupeKey === item.dedupeKey
  );

  return item.id;
}

export async function queueUpdateMyJobStatus(payload: UpdateMyJobStatusPayload) {
  const item = makeBaseItem(
    "UPDATE_MY_JOB_STATUS",
    payload,
    `MY_JOB_STATUS:${payload.jobId}`
  );

  await replaceByDedupeKey(
    item,
    (existing) => isActionableStatus(existing.status) && existing.dedupeKey === item.dedupeKey
  );

  return item.id;
}

export async function getOutboxItems(options?: { includeResolved?: boolean }) {
  const items = await listItemsInternal();
  if (options?.includeResolved) {
    return items;
  }
  return items.filter((item) => !isResolvedStatus(item.status));
}

const UNSENT_STATUSES: OutboxItemStatus[] = ["QUEUED", "PROCESSING", "FAILED"];

/**
 * Unsent (not SYNCED/CONFLICT) item count.
 *
 * `ownerId` scopes photo uploads to the signed-in user, matching
 * `useOutboxItems`: photos captured under another account on a shared phone
 * are not counted. `null` (signed-in user not known yet) excludes every owned
 * photo; `undefined` counts everything.
 */
export async function getOutboxCount(options?: { ownerId?: string | null }) {
  const database = await db();
  const transaction = database.transaction(STORE);
  const status = transaction.store.index("status");
  const [total, synced, conflicts] = await Promise.all([transaction.store.count(), status.count("SYNCED"), status.count("CONFLICT")]);
  const unsent = total - synced - conflicts;

  if (options?.ownerId === undefined || !transaction.store.indexNames.contains(STATUS_OWNER_INDEX)) {
    return unsent;
  }

  const ownerIndex = transaction.store.index(STATUS_OWNER_INDEX);
  const ownerId = options.ownerId;
  const foreignCounts = await Promise.all(
    UNSENT_STATUSES.map(async (itemStatus) => {
      // Array keys sort after strings, so [status, []] bounds every ownerId.
      const owned = await ownerIndex.count(IDBKeyRange.bound([itemStatus], [itemStatus, []]));
      const mine = ownerId ? await ownerIndex.count(IDBKeyRange.only([itemStatus, ownerId])) : 0;
      return owned - mine;
    })
  );
  return Math.max(0, unsent - foreignCounts.reduce((sum, value) => sum + value, 0));
}

export async function getActiveOutboxItems() {
  const items = await listItemsInternal();
  return items.filter(isOutboxActionable);
}

export async function getPendingOutboxItems() {
  const items = await listItemsInternal();
  return items.filter((item) => item.status === "QUEUED" || item.status === "FAILED");
}

/**
 * Atomically claims a pending (QUEUED/FAILED) item for replay and returns the
 * freshest stored copy. Returns undefined when the item was removed, superseded,
 * or is no longer pending, so replay never acts on a stale snapshot.
 */
export async function setOutboxItemProcessing(id: string): Promise<OutboxItem | undefined> {
  const database = await db();
  const transaction = database.transaction(STORE, "readwrite");
  const raw = (await transaction.store.get(id)) as
    | (Partial<OutboxItem> & { id: string; type: OutboxItemType })
    | undefined;
  const item = raw ? normalizeOutboxItem(raw) : undefined;

  if (!item || (item.status !== "QUEUED" && item.status !== "FAILED")) {
    await transaction.done;
    return undefined;
  }

  const claimed = {
    ...item,
    status: "PROCESSING",
    lastError: undefined,
    updatedAt: Date.now(),
  } as OutboxItem;
  await transaction.store.put(toStoredRecord(claimed));
  await transaction.done;
  notifyOutboxChanged();
  return claimed;
}

export async function setPhotoUploadReceipt(id: string, storageId: string) {
  const database = await db();
  const transaction = database.transaction(STORE, "readwrite");
  const item = await transaction.store.get(id) as OutboxItem | undefined;
  if (!item || item.type !== "UPLOAD_PHOTO" || item.status !== "PROCESSING") {
    throw new Error("Photo is no longer pending upload");
  }
  await transaction.store.put({ ...item, payload: { ...item.payload, uploadStorageId: storageId } });
  await transaction.done;
}

export async function setOutboxItemResult(
  id: string,
  params: {
    status: "SYNCED" | "FAILED" | "CONFLICT" | "QUEUED";
    lastError?: string;
    resultId?: string;
  }
) {
  const database = await db();
  const transaction = database.transaction(STORE, "readwrite");
  const item = (await transaction.store.get(id)) as OutboxItem | undefined;

  // Read and write in one transaction so a photo the cleaner removed mid-upload
  // is never resurrected by a late replay result.
  if (!item) {
    await transaction.done;
    return;
  }

  // Once the server has the photo, drop the local copy to free device storage.
  let payload: OutboxItem["payload"] = item.payload;
  if (item.type === "UPLOAD_PHOTO" && params.status === "SYNCED" && params.resultId) {
    const { fileBytes: _fileBytes, ...rest } = item.payload;
    payload = { ...rest, file: new Blob([]) };
  }
  await transaction.store.put({
    ...item,
    payload,
    status: params.status,
    attempts: params.status === "SYNCED" ? item.attempts : item.attempts + 1,
    updatedAt: Date.now(),
    lastProcessedAt: Date.now(),
    lastError: params.lastError,
    resultId: params.resultId ?? item.resultId,
  } as OutboxItem);
  await transaction.done;
  notifyOutboxChanged();
}

export async function resetProcessingItemsToQueued() {
  const items = await listItemsInternal();
  const processingItems = items.filter((item) => item.status === "PROCESSING");

  if (processingItems.length === 0) {
    return;
  }

  const database = await db();
  const transaction = database.transaction(STORE, "readwrite");

  for (const item of processingItems) {
    await transaction.store.put(
      toStoredRecord({
        ...item,
        status: "QUEUED",
        updatedAt: Date.now(),
      })
    );
  }

  await transaction.done;
  notifyOutboxChanged();
}

export async function clearResolvedOutboxItems() {
  await deleteMatchingItems((item) => isResolvedStatus(item.status));
}

export async function retryOutboxItem(id: string) {
  const items = await listItemsInternal();
  const item = items.find((candidate) => candidate.id === id);

  if (!item) {
    return;
  }

  await putItem({
    ...item,
    status: "QUEUED",
    updatedAt: Date.now(),
    lastError: undefined,
  });
}

export async function discardOutboxItem(id: string) {
  const items = await listItemsInternal();
  await deleteItems(getDiscardedOutboxItemIds(items, id));
}



