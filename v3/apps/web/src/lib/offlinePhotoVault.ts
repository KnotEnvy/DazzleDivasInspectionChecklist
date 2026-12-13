import { openOfflineDb, PHOTO_BLOBS_STORE } from "@/lib/offlineDb";
import {
  deleteNativePhotoBytes,
  getNativePhotoPreviewUrl,
  hasNativeFilesystem,
  readNativePhotoBytes,
  writeNativePhotoBytes,
} from "@/lib/nativeBridge";

type StoredPhotoBlobRecord = {
  localPhotoId: string;
  mimeType: string;
  bytes?: ArrayBuffer;
  nativePath?: string;
  size: number;
  createdAt: number;
};

/**
 * In-memory LRU preview cache so photo cards never re-read megabyte buffers
 * from IndexedDB or native disk while scrolling or toggling tasks in a room.
 */
const MAX_CACHED_BLOBS = 48;
const memoryBlobCache = new Map<string, Blob>();

function rememberBlob(localPhotoId: string, blob: Blob) {
  if (memoryBlobCache.has(localPhotoId)) {
    memoryBlobCache.delete(localPhotoId);
  }
  memoryBlobCache.set(localPhotoId, blob);
  if (memoryBlobCache.size > MAX_CACHED_BLOBS) {
    const oldestKey = memoryBlobCache.keys().next().value;
    if (oldestKey) memoryBlobCache.delete(oldestKey);
  }
}

export function getCachedPhotoBlobSync(localPhotoId: string): Blob | undefined {
  return memoryBlobCache.get(localPhotoId);
}

/**
 * Persists raw photo bytes in the fastest, most durable vault available:
 * - Native Capacitor app: directly to native disk (`Directory.Data/dazzle-photos`)
 *   so WebKit/OS memory pressure can never evict them.
 * - Web / PWA: dedicated IndexedDB `photoBlobs` store separated from outbox
 *   metadata so task/count reads never touch megabyte payloads.
 */
export async function savePhotoToVault(params: {
  localPhotoId: string;
  bytes: ArrayBuffer;
  mimeType: string;
}): Promise<{ storage: "native-fs" | "idb-vault"; previewUrl: string | null }> {
  const mimeType = params.mimeType || "image/jpeg";
  rememberBlob(params.localPhotoId, new Blob([params.bytes], { type: mimeType }));

  if (hasNativeFilesystem()) {
    try {
      const nativeResult = await writeNativePhotoBytes(params.localPhotoId, params.bytes);
      if (nativeResult) {
        // Store a tiny pointer record in IndexedDB too so diagnostics/cleanup know it exists.
        try {
          const database = await openOfflineDb();
          await database.put(PHOTO_BLOBS_STORE, {
            localPhotoId: params.localPhotoId,
            mimeType,
            nativePath: nativeResult.path,
            size: params.bytes.byteLength,
            createdAt: Date.now(),
          } satisfies StoredPhotoBlobRecord);
        } catch {
          // Native file itself is already durably written.
        }
        return { storage: "native-fs", previewUrl: nativeResult.previewUrl };
      }
    } catch {
      // Fall through to IndexedDB vault.
    }
  }

  const database = await openOfflineDb();
  await database.put(PHOTO_BLOBS_STORE, {
    localPhotoId: params.localPhotoId,
    mimeType,
    bytes: params.bytes,
    size: params.bytes.byteLength,
    createdAt: Date.now(),
  } satisfies StoredPhotoBlobRecord);

  return { storage: "idb-vault", previewUrl: null };
}

export async function readPhotoBytesFromVault(
  localPhotoId: string
): Promise<{ bytes: ArrayBuffer; mimeType: string } | null> {
  const cached = memoryBlobCache.get(localPhotoId);
  if (cached && cached.size > 0) {
    try {
      const bytes = await cached.arrayBuffer();
      if (bytes.byteLength > 0) {
        return { bytes, mimeType: cached.type || "image/jpeg" };
      }
    } catch {
      memoryBlobCache.delete(localPhotoId);
    }
  }

  if (hasNativeFilesystem()) {
    const nativeBytes = await readNativePhotoBytes(localPhotoId);
    if (nativeBytes && nativeBytes.byteLength > 0) {
      let mimeType = "image/jpeg";
      try {
        const database = await openOfflineDb();
        const rec = (await database.get(PHOTO_BLOBS_STORE, localPhotoId)) as
          | StoredPhotoBlobRecord
          | undefined;
        if (rec?.mimeType) mimeType = rec.mimeType;
      } catch {
        // Default mimeType is fine.
      }
      rememberBlob(localPhotoId, new Blob([nativeBytes], { type: mimeType }));
      return { bytes: nativeBytes, mimeType };
    }
  }

  try {
    const database = await openOfflineDb();
    const record = (await database.get(PHOTO_BLOBS_STORE, localPhotoId)) as
      | StoredPhotoBlobRecord
      | undefined;
    if (!record) return null;

    if (record.bytes && record.bytes.byteLength > 0) {
      const mimeType = record.mimeType || "image/jpeg";
      rememberBlob(localPhotoId, new Blob([record.bytes], { type: mimeType }));
      return { bytes: record.bytes, mimeType };
    }
  } catch {
    return null;
  }

  return null;
}

export async function readPhotoBlobFromVault(localPhotoId: string): Promise<Blob | null> {
  const cached = memoryBlobCache.get(localPhotoId);
  if (cached && cached.size > 0) return cached;

  const entry = await readPhotoBytesFromVault(localPhotoId);
  if (!entry) return null;
  const blob = new Blob([entry.bytes], { type: entry.mimeType });
  rememberBlob(localPhotoId, blob);
  return blob;
}

export async function getVaultPhotoPreviewUrl(localPhotoId: string): Promise<string | null> {
  if (hasNativeFilesystem()) {
    const nativeUrl = await getNativePhotoPreviewUrl(localPhotoId);
    if (nativeUrl) return nativeUrl;
  }
  return null;
}

export async function deletePhotoFromVault(localPhotoId: string): Promise<void> {
  memoryBlobCache.delete(localPhotoId);
  if (hasNativeFilesystem()) {
    await deleteNativePhotoBytes(localPhotoId);
  }
  try {
    const database = await openOfflineDb();
    await database.delete(PHOTO_BLOBS_STORE, localPhotoId);
  } catch {
    // Ignore cleanup errors.
  }
}

export async function deletePhotosFromVault(localPhotoIds: string[]): Promise<void> {
  if (localPhotoIds.length === 0) return;
  for (const id of localPhotoIds) {
    memoryBlobCache.delete(id);
  }
  if (hasNativeFilesystem()) {
    await Promise.all(localPhotoIds.map((id) => deleteNativePhotoBytes(id)));
  }
  try {
    const database = await openOfflineDb();
    const tx = database.transaction(PHOTO_BLOBS_STORE, "readwrite");
    for (const id of localPhotoIds) {
      await tx.store.delete(id);
    }
    await tx.done;
  } catch {
    // Ignore cleanup errors.
  }
}
