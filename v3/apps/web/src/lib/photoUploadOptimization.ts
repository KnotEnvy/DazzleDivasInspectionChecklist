export const PHOTO_UPLOAD_MAX_DIMENSION = 1600;
export const PHOTO_UPLOAD_JPEG_QUALITY = 0.8;
export const PHOTO_UPLOAD_REENCODE_MIN_BYTES = 350 * 1024;

/**
 * Serialized capture lane (`1` at a time) so rapid multi-photo bursts keep
 * deterministic order and never spike peak memory on lower-tier phones, while
 * `createImageBitmap` + `OffscreenCanvas` accelerates each encode off-DOM.
 */
const MAX_CONCURRENT_CAPTURES = 1;
let activeCaptures = 0;
const captureQueue: Array<() => void> = [];

async function withCaptureSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeCaptures >= MAX_CONCURRENT_CAPTURES) {
    await new Promise<void>((resolve) => captureQueue.push(resolve));
  }
  activeCaptures += 1;
  try {
    return await task();
  } finally {
    activeCaptures -= 1;
    const next = captureQueue.shift();
    if (next) next();
  }
}

export function saveCapturedPhoto(
  file: File,
  persist: (photo: Awaited<ReturnType<typeof optimizePhotoForUpload>>) => Promise<unknown>
) {
  return withCaptureSlot(async () => {
    if (!file.size) throw new Error("The camera returned an empty photo");
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength !== file.size) throw new Error("The photo could not be read in full");
    const mimeType = file.type || "application/octet-stream";
    const owned = new Blob([bytes], { type: mimeType });
    const photo = await optimizePhotoForUpload({
      file: owned,
      fileName: file.name || `photo-${Date.now()}`,
      mimeType,
    });
    await persist(photo);
  });
}

export function getUploadPhotoDimensions(
  width: number,
  height: number,
  maxDimension = PHOTO_UPLOAD_MAX_DIMENSION
) {
  if (width <= 0 || height <= 0) {
    return {
      width: maxDimension,
      height: maxDimension,
    };
  }

  const largestDimension = Math.max(width, height);
  if (largestDimension <= maxDimension) {
    return {
      width,
      height,
    };
  }

  const scale = maxDimension / largestDimension;

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function getOptimizedUploadMimeType(mimeType: string) {
  const normalized = mimeType.trim().toLowerCase();
  if (normalized === "image/gif" || normalized === "image/svg+xml") {
    return normalized;
  }

  return "image/jpeg";
}

export function getOptimizedUploadFileName(fileName: string, mimeType: string) {
  const extension = mimeType === "image/jpeg" ? ".jpg" : mimeType === "image/gif" ? ".gif" : "";

  if (!extension) {
    return fileName;
  }

  if (/\.[A-Za-z0-9]+$/.test(fileName)) {
    return fileName.replace(/\.[A-Za-z0-9]+$/, extension);
  }

  return `${fileName}${extension}`;
}

function makePhotoPayload(blob: Blob, fileName: string, mimeType: string, wasOptimized: boolean) {
  return {
    blob,
    fileName,
    mimeType,
    fileSize: blob.size,
    wasOptimized,
  };
}

function shouldBypassOptimization(blob: Blob, mimeType: string) {
  return (
    !mimeType.startsWith("image/") ||
    mimeType === "image/gif" ||
    mimeType === "image/svg+xml" ||
    typeof window === "undefined"
  );
}

/**
 * Hardware-accelerated fast path using `createImageBitmap` + `OffscreenCanvas`.
 * Decodes off the main thread and encodes directly without touching the DOM.
 */
async function tryFastBitmapOptimize(params: {
  file: Blob;
  normalizedMimeType: string;
}): Promise<{ blob: Blob; mimeType: string; wasOptimized: boolean } | null> {
  if (
    typeof createImageBitmap !== "function" ||
    typeof OffscreenCanvas !== "function"
  ) {
    return null;
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(params.file);
    const nextSize = getUploadPhotoDimensions(bitmap.width, bitmap.height);
    const nextMimeType = getOptimizedUploadMimeType(params.normalizedMimeType);
    const shouldResize =
      nextSize.width !== bitmap.width || nextSize.height !== bitmap.height;
    const shouldReencode =
      shouldResize ||
      nextMimeType !== params.normalizedMimeType ||
      params.file.size >= PHOTO_UPLOAD_REENCODE_MIN_BYTES;

    if (!shouldReencode) {
      return {
        blob: params.file,
        mimeType: params.normalizedMimeType,
        wasOptimized: false,
      };
    }

    const canvas = new OffscreenCanvas(nextSize.width, nextSize.height);
    const context = canvas.getContext("2d");
    if (!context) return null;

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, nextSize.width, nextSize.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, nextSize.width, nextSize.height);

    const optimizedBlob = await canvas.convertToBlob({
      type: nextMimeType,
      quality: nextMimeType === "image/jpeg" ? PHOTO_UPLOAD_JPEG_QUALITY : undefined,
    });

    if (optimizedBlob.size <= 0 || optimizedBlob.size >= params.file.size) {
      return {
        blob: params.file,
        mimeType: params.normalizedMimeType,
        wasOptimized: false,
      };
    }

    return {
      blob: optimizedBlob,
      mimeType: nextMimeType,
      wasOptimized: true,
    };
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

function loadImageFromBlob(blob: Blob) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };

    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not load photo for upload optimization"));
    };

    image.src = objectUrl;
  });
}

function renderOptimizedPhoto(params: {
  image: HTMLImageElement;
  width: number;
  height: number;
  mimeType: string;
}) {
  return new Promise<Blob>((resolve, reject) => {
    const canvas = document.createElement("canvas");
    canvas.width = params.width;
    canvas.height = params.height;

    const context = canvas.getContext("2d");
    if (!context) {
      reject(new Error("Could not prepare photo canvas"));
      return;
    }

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, params.width, params.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(params.image, 0, 0, params.width, params.height);

    canvas.toBlob(
      (blob) => {
        canvas.width = 0;
        canvas.height = 0;
        if (!blob) {
          reject(new Error("Could not build optimized photo blob"));
          return;
        }

        resolve(blob);
      },
      params.mimeType,
      params.mimeType === "image/jpeg" ? PHOTO_UPLOAD_JPEG_QUALITY : undefined
    );
  });
}

export async function optimizePhotoForUpload(params: {
  file: Blob;
  fileName: string;
  mimeType: string;
}) {
  const normalizedMimeType = (params.mimeType || params.file.type || "application/octet-stream")
    .trim()
    .toLowerCase();

  if (shouldBypassOptimization(params.file, normalizedMimeType)) {
    return makePhotoPayload(params.file, params.fileName, normalizedMimeType, false);
  }

  const fastResult = await tryFastBitmapOptimize({
    file: params.file,
    normalizedMimeType,
  });
  if (fastResult) {
    return makePhotoPayload(
      fastResult.blob,
      fastResult.wasOptimized
        ? getOptimizedUploadFileName(params.fileName, fastResult.mimeType)
        : params.fileName,
      fastResult.mimeType,
      fastResult.wasOptimized
    );
  }

  try {
    const image = await loadImageFromBlob(params.file);
    const nextSize = getUploadPhotoDimensions(image.naturalWidth, image.naturalHeight);
    const nextMimeType = getOptimizedUploadMimeType(normalizedMimeType);
    const shouldResize =
      nextSize.width !== image.naturalWidth || nextSize.height !== image.naturalHeight;
    const shouldReencode =
      shouldResize ||
      nextMimeType !== normalizedMimeType ||
      params.file.size >= PHOTO_UPLOAD_REENCODE_MIN_BYTES;

    if (!shouldReencode) {
      return makePhotoPayload(params.file, params.fileName, normalizedMimeType, false);
    }

    const optimizedBlob = await renderOptimizedPhoto({
      image,
      width: nextSize.width,
      height: nextSize.height,
      mimeType: nextMimeType,
    });

    if (optimizedBlob.size <= 0 || optimizedBlob.size >= params.file.size) {
      return makePhotoPayload(params.file, params.fileName, normalizedMimeType, false);
    }

    return makePhotoPayload(
      optimizedBlob,
      getOptimizedUploadFileName(params.fileName, nextMimeType),
      nextMimeType,
      true
    );
  } catch {
    return makePhotoPayload(params.file, params.fileName, normalizedMimeType, false);
  }
}
