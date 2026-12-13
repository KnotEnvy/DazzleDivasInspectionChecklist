import { openDB, type IDBPDatabase } from "idb";

export const OFFLINE_DB_NAME = "dazzle-divas-v3";
export const OFFLINE_DB_VERSION = 4;

export const OUTBOX_STORE = "outbox";
export const PHOTO_BLOBS_STORE = "photoBlobs";
export const QUERY_CACHE_STORE = "queryCache";
export const PROVISIONAL_CHECKLISTS_STORE = "provisionalChecklists";

/** [status, payload.ownerId] — only owned photo uploads are indexed. */
export const OUTBOX_STATUS_OWNER_INDEX = "statusOwner";
export const OUTBOX_DEDUPE_KEY_INDEX = "dedupeKey";

let connection: Promise<IDBPDatabase> | undefined;

export function openOfflineDb(): Promise<IDBPDatabase> {
  return (connection ??= openDB(OFFLINE_DB_NAME, OFFLINE_DB_VERSION, {
    blocking() {
      void connection?.then((database) => database.close());
      connection = undefined;
    },
    terminated() {
      connection = undefined;
    },
    upgrade(database, _oldVersion, _newVersion, transaction) {
      if (!database.objectStoreNames.contains(OUTBOX_STORE)) {
        const outboxStore = database.createObjectStore(OUTBOX_STORE, { keyPath: "id" });
        outboxStore.createIndex("createdAt", "createdAt");
        outboxStore.createIndex("status", "status");
        outboxStore.createIndex(OUTBOX_STATUS_OWNER_INDEX, ["status", "payload.ownerId"]);
        outboxStore.createIndex(OUTBOX_DEDUPE_KEY_INDEX, "dedupeKey");
      } else {
        const outboxStore = transaction.objectStore(OUTBOX_STORE);
        if (!outboxStore.indexNames.contains("createdAt")) {
          outboxStore.createIndex("createdAt", "createdAt");
        }
        if (!outboxStore.indexNames.contains("status")) {
          outboxStore.createIndex("status", "status");
        }
        if (!outboxStore.indexNames.contains(OUTBOX_STATUS_OWNER_INDEX)) {
          outboxStore.createIndex(OUTBOX_STATUS_OWNER_INDEX, ["status", "payload.ownerId"]);
        }
        if (!outboxStore.indexNames.contains(OUTBOX_DEDUPE_KEY_INDEX)) {
          outboxStore.createIndex(OUTBOX_DEDUPE_KEY_INDEX, "dedupeKey");
        }
      }

      if (!database.objectStoreNames.contains(PHOTO_BLOBS_STORE)) {
        const photoStore = database.createObjectStore(PHOTO_BLOBS_STORE, {
          keyPath: "localPhotoId",
        });
        photoStore.createIndex("createdAt", "createdAt");
      }

      if (!database.objectStoreNames.contains(QUERY_CACHE_STORE)) {
        const cacheStore = database.createObjectStore(QUERY_CACHE_STORE, {
          keyPath: "key",
        });
        cacheStore.createIndex("scope", "scope");
        cacheStore.createIndex("expiresAt", "expiresAt");
      }

      if (!database.objectStoreNames.contains(PROVISIONAL_CHECKLISTS_STORE)) {
        const provisionalStore = database.createObjectStore(PROVISIONAL_CHECKLISTS_STORE, {
          keyPath: "localInspectionId",
        });
        provisionalStore.createIndex("ownerId", "ownerId");
        provisionalStore.createIndex("jobId", "jobId");
      }
    },
  }).catch((error) => {
    connection = undefined;
    throw error;
  }));
}

export function resetOfflineDbConnectionForTests() {
  connection = undefined;
}
