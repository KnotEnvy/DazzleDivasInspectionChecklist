import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useParams } from "react-router-dom";
import type { Id } from "convex/_generated/dataModel";
import {
  Archive,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  ClipboardList,
  Download,
  ExternalLink,
  Filter,
  Images,
  Layers3,
  MapPin,
  Maximize2,
  Smartphone,
  TriangleAlert,
  User,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import toast from "react-hot-toast";
import { ProofReportSharePanel } from "@/components/ProofReportSharePanel";
import { SectionErrorBoundary } from "@/components/SectionErrorBoundary";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import {
  getIphoneExportDimensions,
  getIphoneExportFileName,
  getIphoneExportMimeType,
  IPHONE_EXPORT_QUALITY,
} from "@/lib/iphonePhotoExport";

type ReviewPhoto = {
  photo_id: Id<"photos">;
  room_inspection_id: Id<"roomInspections">;
  room_name: string;
  file_name: string;
  file_size: number;
  mime_type: string;
  kind: "BEFORE" | "AFTER" | "ISSUE" | "GENERAL" | null;
  url: string | null;
  captured_at: string;
  export_file_name: string;
};

type ReviewRoom = {
  room_inspection_id: Id<"roomInspections">;
  room_name: string;
  status: "PENDING" | "COMPLETED";
  notes: string | null;
  required_photo_min: number;
  issue_count: number;
  photo_count: number;
  tasks: Array<{
    description: string;
    completed: boolean;
    has_issue: boolean;
    issue_notes: string | null;
  }>;
  photos: ReviewPhoto[];
};

type CompletedInspectionReviewData = {
  property_name: string;
  property_address: string;
  checklist_type: "CLEANING" | "INSPECTION";
  assignee_name?: string;
  inspection_date: string;
  status: "COMPLETED";
  notes: string | null;
  issue_count: number;
  photo_count: number;
  rooms: ReviewRoom[];
};

function formatDateTime(value: string) {
  return new Date(value).toLocaleString();
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 102.4) / 10} KB`;
  }

  return `${Math.round(bytes / 104857.6) / 10} MB`;
}

function isShareAborted(error: unknown) {
  return (
    error instanceof Error &&
    (error.name === "AbortError" || error.message.toLowerCase().includes("abort"))
  );
}

function supportsNativeFileShare() {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function"
  );
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

async function loadImageElement(blob: Blob) {
  const objectUrl = URL.createObjectURL(blob);

  return await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };

    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not prepare photo for iPhone export"));
    };

    image.src = objectUrl;
  });
}

async function buildIphoneSizedDownload(photo: ReviewPhoto, sourceBlob: Blob) {
  const exportMimeType = getIphoneExportMimeType(photo.mime_type);
  const exportFileName = getIphoneExportFileName(photo.export_file_name, exportMimeType);

  if (!photo.mime_type.startsWith("image/") || exportMimeType === "image/gif") {
    return {
      blob: sourceBlob,
      fileName: exportFileName,
    };
  }

  const image = await loadImageElement(sourceBlob);
  const nextSize = getIphoneExportDimensions(
    image.naturalWidth || image.width,
    image.naturalHeight || image.height
  );

  const canvas = document.createElement("canvas");
  canvas.width = nextSize.width;
  canvas.height = nextSize.height;

  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Could not prepare photo for iPhone export");
  }

  context.drawImage(image, 0, 0, nextSize.width, nextSize.height);

  const optimizedBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Could not prepare photo for iPhone export"));
          return;
        }

        resolve(blob);
      },
      exportMimeType,
      IPHONE_EXPORT_QUALITY
    );
  });

  return {
    blob: optimizedBlob,
    fileName: exportFileName,
  };
}

function canShareFiles(files: File[]) {
  if (!supportsNativeFileShare()) {
    return false;
  }

  try {
    return navigator.canShare({ files });
  } catch {
    return false;
  }
}

/**
 * Fetches a review photo via CORS and self-heals if a stale Service Worker cache
 * ever returns an opaque response ("Response served by service worker is opaque").
 */
async function fetchReviewPhotoBlob(url: string, exportFileName: string): Promise<Blob> {
  const attempt = async (cacheMode?: RequestCache) => {
    const response = await fetch(url, {
      mode: "cors",
      credentials: "omit",
      ...(cacheMode ? { cache: cacheMode } : {}),
    });
    if (response.type === "opaque") {
      throw new Error("Response served by service worker is opaque");
    }
    if (!response.ok) {
      throw new Error(`Download failed for ${exportFileName}`);
    }
    return await response.blob();
  };

  try {
    return await attempt();
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    if (message.includes("opaque") || message.includes("service worker")) {
      if (typeof caches !== "undefined") {
        await caches.delete("dazzle-proof-photos-v1").catch(() => undefined);
      }
      return await attempt("reload");
    }
    throw error;
  }
}

async function buildIphoneSizedFile(photo: ReviewPhoto) {
  if (!photo.url) {
    throw new Error("Photo preview is unavailable right now");
  }

  const sourceBlob = await fetchReviewPhotoBlob(photo.url, photo.export_file_name);
  const download = await buildIphoneSizedDownload(photo, sourceBlob);

  return new File([download.blob], download.fileName, {
    type: download.blob.type || getIphoneExportMimeType(photo.mime_type),
    lastModified: Date.now(),
  });
}

async function shareReviewPhotos(
  photos: ReviewPhoto[],
  options: {
    title: string;
    text: string;
  }
) {
  if (!supportsNativeFileShare()) {
    return false;
  }

  const files = await Promise.all(photos.map((photo) => buildIphoneSizedFile(photo)));
  if (!canShareFiles(files)) {
    return false;
  }

  await navigator.share({
    files,
    title: options.title,
    text: options.text,
  });

  return true;
}

async function downloadReviewPhoto(photo: ReviewPhoto) {
  if (!photo.url) {
    throw new Error("Photo preview is unavailable right now");
  }

  const sourceBlob = await fetchReviewPhotoBlob(photo.url, photo.export_file_name);
  const download = await buildIphoneSizedDownload(photo, sourceBlob);
  triggerBlobDownload(download.blob, download.fileName);
}

// Lightweight store-mode ZIP archive builder (ideal for already-compressed JPEGs, zero extra deps).
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipBlob(entries: Array<{ name: string; data: Uint8Array }>): Blob {
  const encoder = new TextEncoder();
  const parts: BlobPart[] = [];
  const centralHeaders: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const crc = computeCrc32(entry.data);
    const size = entry.data.byteLength;

    const localHeader = new ArrayBuffer(30 + nameBytes.byteLength);
    const localView = new DataView(localHeader);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, 0, true);
    localView.setUint16(12, 0, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, size, true);
    localView.setUint32(22, size, true);
    localView.setUint16(26, nameBytes.byteLength, true);
    localView.setUint16(28, 0, true);
    new Uint8Array(localHeader, 30).set(nameBytes);

    parts.push(localHeader);
    const dataCopy = new Uint8Array(new ArrayBuffer(size));
    dataCopy.set(entry.data);
    parts.push(dataCopy.buffer);

    const centralHeader = new ArrayBuffer(46 + nameBytes.byteLength);
    const centralView = new DataView(centralHeader);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, 0, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, size, true);
    centralView.setUint32(24, size, true);
    centralView.setUint16(28, nameBytes.byteLength, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, offset, true);
    new Uint8Array(centralHeader, 46).set(nameBytes);

    centralHeaders.push(new Uint8Array(centralHeader));
    offset += localHeader.byteLength + size;
  }

  let centralSize = 0;
  for (const header of centralHeaders) {
    parts.push(header.buffer as ArrayBuffer);
    centralSize += header.byteLength;
  }

  const endRecord = new ArrayBuffer(22);
  const endView = new DataView(endRecord);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  endView.setUint16(20, 0, true);
  parts.push(endRecord);

  return new Blob(parts, { type: "application/zip" });
}

function makeSafeArchiveName(label: string) {
  return (
    label
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "inspection-photos"
  );
}

function makeUniqueEntryName(fileName: string, seen: Map<string, number>) {
  const count = seen.get(fileName) ?? 0;
  seen.set(fileName, count + 1);
  if (count === 0) return fileName;
  const dotIndex = fileName.lastIndexOf(".");
  if (dotIndex > 0) {
    return `${fileName.slice(0, dotIndex)}-${count + 1}${fileName.slice(dotIndex)}`;
  }
  return `${fileName}-${count + 1}`;
}

type KindFilter = "ALL" | NonNullable<ReviewPhoto["kind"]>;

const KIND_FILTERS: Array<{ value: KindFilter; label: string }> = [
  { value: "ALL", label: "All types" },
  { value: "BEFORE", label: "Before" },
  { value: "AFTER", label: "After" },
  { value: "ISSUE", label: "Issue" },
  { value: "GENERAL", label: "General" },
];

function photoKindOf(photo: ReviewPhoto): NonNullable<ReviewPhoto["kind"]> {
  return photo.kind ?? "GENERAL";
}

export function CompletedInspectionReview({
  review,
  inspectionId,
}: {
  review: CompletedInspectionReviewData;
  /** Defaults to the `:inspectionId` of the checklist route this review is shown on. */
  inspectionId?: Id<"inspections">;
}) {
  const routeParams = useParams<{ inspectionId: string }>();
  const { isAdmin } = useCurrentUser();
  const shareInspectionId =
    inspectionId ?? (routeParams.inspectionId as Id<"inspections"> | undefined);
  const [downloadingPhotoId, setDownloadingPhotoId] = useState<string | null>(null);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null);
  const [activeRoomId, setActiveRoomId] = useState<string>("ALL");
  const [kindFilter, setKindFilter] = useState<KindFilter>("ALL");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [expandedTaskRooms, setExpandedTaskRooms] = useState<Record<string, boolean>>({});

  const allPhotos = useMemo(
    () => review.rooms.flatMap((room) => room.photos),
    [review.rooms]
  );

  const taskTotals = useMemo(() => {
    let completed = 0;
    let total = 0;
    for (const room of review.rooms) {
      total += room.tasks.length;
      completed += room.tasks.filter((task) => task.completed).length;
    }
    return { completed, total };
  }, [review.rooms]);

  const flaggedIssues = useMemo(
    () =>
      review.rooms.flatMap((room) =>
        room.tasks
          .filter((task) => task.has_issue)
          .map((task, index) => ({
            key: `${room.room_inspection_id}-${index}-${task.description}`,
            roomId: room.room_inspection_id as string,
            roomName: room.room_name,
            description: task.description,
            notes: task.issue_notes,
          }))
      ),
    [review.rooms]
  );

  const visibleRooms = useMemo(
    () =>
      activeRoomId === "ALL"
        ? review.rooms
        : review.rooms.filter((room) => room.room_inspection_id === activeRoomId),
    [activeRoomId, review.rooms]
  );

  const roomScopedPhotos = useMemo(
    () => visibleRooms.flatMap((room) => room.photos),
    [visibleRooms]
  );

  const filteredPhotos = useMemo(
    () =>
      kindFilter === "ALL"
        ? roomScopedPhotos
        : roomScopedPhotos.filter((photo) => photoKindOf(photo) === kindFilter),
    [kindFilter, roomScopedPhotos]
  );

  const kindCounts = useMemo(() => {
    const counts: Record<KindFilter, number> = {
      ALL: roomScopedPhotos.length,
      BEFORE: 0,
      AFTER: 0,
      ISSUE: 0,
      GENERAL: 0,
    };
    for (const photo of roomScopedPhotos) {
      counts[photoKindOf(photo)] += 1;
    }
    return counts;
  }, [roomScopedPhotos]);

  const photoIndexById = useMemo(
    () => new Map(filteredPhotos.map((photo, index) => [photo.photo_id as string, index])),
    [filteredPhotos]
  );

  useEffect(() => {
    if (lightboxIndex !== null && lightboxIndex >= filteredPhotos.length) {
      setLightboxIndex(filteredPhotos.length > 0 ? filteredPhotos.length - 1 : null);
    }
  }, [filteredPhotos.length, lightboxIndex]);

  async function handleDownloadPhoto(photo: ReviewPhoto) {
    setDownloadingPhotoId(photo.photo_id);

    try {
      const shared = await shareReviewPhotos([photo], {
        title: photo.export_file_name,
        text: `iPhone-sized export from ${review.property_name}`,
      });

      if (shared) {
        toast.success(`Opened iPhone share options for ${photo.export_file_name}`);
        return;
      }

      await downloadReviewPhoto(photo);
      toast.success(`Saved iPhone-sized copy of ${photo.export_file_name}`);
    } catch (error) {
      if (isShareAborted(error)) {
        return;
      }
      toast.error(error instanceof Error ? error.message : "Failed to save photo");
    } finally {
      setDownloadingPhotoId(null);
    }
  }

  async function handleDownloadMany(photos: ReviewPhoto[], label: string) {
    setDownloadingAll(true);

    try {
      const shared = await shareReviewPhotos(photos, {
        title: `${label} photos`,
        text: `${photos.length} iPhone-sized photo${photos.length === 1 ? "" : "s"} from ${label}`,
      });

      if (shared) {
        toast.success(
          `Opened iPhone share options for ${photos.length} photo${photos.length === 1 ? "" : "s"}`
        );
        return;
      }

      for (const photo of photos) {
        await downloadReviewPhoto(photo);
      }

      toast.success(
        `Started ${photos.length} iPhone-sized photo download${photos.length === 1 ? "" : "s"}`
      );
    } catch (error) {
      if (isShareAborted(error)) {
        return;
      }
      toast.error(error instanceof Error ? error.message : "Failed to save photos");
    } finally {
      setDownloadingAll(false);
    }
  }

  async function handleDownloadZip(photos: ReviewPhoto[], label: string) {
    const validPhotos = photos.filter((photo) => Boolean(photo.url));
    if (validPhotos.length === 0) {
      toast.error("No downloadable photos are available in this view");
      return;
    }

    setZipProgress({ done: 0, total: validPhotos.length });
    try {
      const entries: Array<{ name: string; data: Uint8Array }> = [];
      const seenNames = new Map<string, number>();

      for (let index = 0; index < validPhotos.length; index += 1) {
        const photo = validPhotos[index]!;
        const sourceBlob = await fetchReviewPhotoBlob(photo.url!, photo.export_file_name);
        const sized = await buildIphoneSizedDownload(photo, sourceBlob);
        const buffer = await sized.blob.arrayBuffer();
        entries.push({
          name: makeUniqueEntryName(sized.fileName, seenNames),
          data: new Uint8Array(buffer),
        });
        setZipProgress({ done: index + 1, total: validPhotos.length });
      }

      const zipBlob = buildZipBlob(entries);
      const dateStamp = new Date(review.inspection_date).toISOString().slice(0, 10);
      triggerBlobDownload(zipBlob, `${makeSafeArchiveName(label)}-${dateStamp}.zip`);
      toast.success(
        `Downloaded ZIP with ${entries.length} iPhone-sized photo${entries.length === 1 ? "" : "s"}`
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to build photo ZIP archive");
    } finally {
      setZipProgress(null);
    }
  }

  const isFiltered = activeRoomId !== "ALL" || kindFilter !== "ALL";
  const allPhotosWithUrl = allPhotos.filter((photo) => Boolean(photo.url));
  const filteredPhotosWithUrl = filteredPhotos.filter((photo) => Boolean(photo.url));
  const activeRoom =
    activeRoomId === "ALL"
      ? null
      : review.rooms.find((room) => room.room_inspection_id === activeRoomId) ?? null;
  const lightboxPhoto = lightboxIndex !== null ? filteredPhotos[lightboxIndex] ?? null : null;
  const exportBusy = downloadingAll || zipProgress !== null;

  function openPhoto(photo: ReviewPhoto) {
    const index = photoIndexById.get(photo.photo_id);
    if (index !== undefined) {
      setLightboxIndex(index);
    }
  }

  function focusRoom(roomId: string) {
    setActiveRoomId(roomId);
    setExpandedTaskRooms((prev) => ({ ...prev, [roomId]: true }));
    requestAnimationFrame(() =>
      document
        .getElementById("completed-review-gallery")
        ?.scrollIntoView({ behavior: "smooth", block: "start" })
    );
  }

  return (
    <div className="space-y-4">
      {/* ── Archive Summary & KPI Ribbon ── */}
      <section className="min-w-0 overflow-hidden rounded-3xl border border-border bg-white shadow-2xs">
        <div className="border-b border-border/80 bg-[linear-gradient(135deg,#ffffff_0%,#fdf2f8_55%,#ecfeff_100%)] p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="pill-badge">{review.checklist_type}</span>
                <span className="pill-badge success">Completed Archive</span>
              </div>
              <h2 className="break-words font-display text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
                {review.property_name}
              </h2>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-slate-600">
                {review.property_address ? (
                  <span className="flex min-w-0 items-start gap-1.5 break-words">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    <span className="min-w-0">{review.property_address}</span>
                  </span>
                ) : null}
                {review.assignee_name ? (
                  <span className="inline-flex min-w-0 items-center gap-1.5 break-words">
                    <User className="h-4 w-4 shrink-0 text-slate-400" />
                    {review.assignee_name}
                  </span>
                ) : null}
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <CalendarCheck className="h-4 w-4 shrink-0 text-slate-400" />
                  Completed {formatDateTime(review.inspection_date)}
                </span>
              </div>
            </div>
          </div>

          {/* Summary KPI Ribbon */}
          <div className="mt-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <StatTile
              icon={<Layers3 className="h-4 w-4" />}
              label="Rooms"
              tone="brand"
              value={String(review.rooms.length)}
            />
            <StatTile
              icon={<Images className="h-4 w-4" />}
              label="Photos"
              tone="cyan"
              value={String(review.photo_count)}
            />
            <StatTile
              icon={<TriangleAlert className="h-4 w-4" />}
              label="Issues"
              tone={review.issue_count > 0 ? "alert" : "ok"}
              value={String(review.issue_count)}
            />
            <StatTile
              icon={<ClipboardList className="h-4 w-4" />}
              label="Tasks Audited"
              tone="neutral"
              value={`${taskTotals.completed}/${taskTotals.total}`}
            />
          </div>
        </div>

        {/* Batch iPhone / ZIP Photo Export Studio Bar */}
        <div className="p-4 sm:p-5">
          <div className="flex flex-col gap-3 rounded-2xl border border-brand-100 bg-brand-50/45 p-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 flex-1">
              <p className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-brand-800">
                <Smartphone className="h-3.5 w-3.5 shrink-0" />
                iPhone &amp; ZIP Photo Export Studio
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                Tap any photo to inspect full-size. Save for iPhone creates a fast phone-sized copy
                and triggers the native share sheet when supported; Download ZIP bundles all photos
                into one archive.
              </p>
            </div>
            <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center lg:shrink-0">
              <button
                className="field-button primary inline-flex w-full items-center justify-center gap-2 px-4 text-xs sm:w-auto sm:text-sm"
                disabled={allPhotosWithUrl.length === 0 || exportBusy}
                onClick={() => void handleDownloadMany(allPhotosWithUrl, review.property_name)}
                type="button"
              >
                <Download className="h-4 w-4 shrink-0" />
                {downloadingAll
                  ? "Saving iPhone Photos..."
                  : `Save All for iPhone (${allPhotosWithUrl.length})`}
              </button>
              <button
                className="field-button secondary inline-flex w-full items-center justify-center gap-2 px-4 text-xs sm:w-auto sm:text-sm"
                disabled={allPhotosWithUrl.length === 0 || exportBusy}
                onClick={() => void handleDownloadZip(allPhotosWithUrl, review.property_name)}
                type="button"
              >
                <Archive className="h-4 w-4 shrink-0" />
                {zipProgress
                  ? `Packing ZIP ${zipProgress.done}/${zipProgress.total}...`
                  : "Download ZIP"}
              </button>
            </div>
          </div>

          {isAdmin && shareInspectionId ? (
            <SectionErrorBoundary fallback={null}>
              <ProofReportSharePanel
                inspectionId={shareInspectionId}
                propertyName={review.property_name}
              />
            </SectionErrorBoundary>
          ) : null}

          {review.notes ? (
            <div className="mt-3 rounded-2xl border border-brand-100 bg-white p-3.5 shadow-2xs">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-brand-700">
                Checklist Notes
              </p>
              <p className="mt-1 whitespace-pre-line break-words text-sm text-slate-700">{review.notes}</p>
            </div>
          ) : null}
        </div>
      </section>

      {/* ── Flagged Issues Audit Callouts ── */}
      {flaggedIssues.length > 0 ? (
        <section className="min-w-0 rounded-3xl border border-rose-200 bg-rose-50/70 p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2">
            <div className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
              <TriangleAlert className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-extrabold text-rose-950">
                {flaggedIssues.length} Flagged Issue{flaggedIssues.length === 1 ? "" : "s"} to
                Follow Up
              </h3>
              <p className="text-xs text-rose-800">
                Tap a room pill to jump straight to that room&apos;s photos and task audit.
              </p>
            </div>
          </div>
          <ul className="grid gap-2.5 md:grid-cols-2">
            {flaggedIssues.map((issue) => (
              <li
                key={issue.key}
                className="min-w-0 rounded-2xl border border-rose-200 bg-white p-3.5 shadow-2xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="min-w-0 flex-1 break-words font-bold text-rose-950">{issue.description}</p>
                  <button
                    className="inline-flex min-h-[44px] max-w-full shrink-0 items-center rounded-full bg-rose-100 px-3 text-xs font-bold text-rose-800 transition hover:bg-rose-200"
                    onClick={() => focusRoom(issue.roomId)}
                    type="button"
                  >
                    <span className="truncate">{issue.roomName}</span>
                  </button>
                </div>
                {issue.notes ? (
                  <p className="mt-1.5 break-words rounded-xl bg-rose-50 px-2.5 py-1.5 text-sm text-rose-900">
                    {issue.notes}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* ── Room Evidence Gallery & Task Audit ── */}
      <section
        className="min-w-0 scroll-mt-4 rounded-3xl border border-border bg-white p-4 shadow-2xs sm:p-5"
        id="completed-review-gallery"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h3 className="font-display text-lg font-extrabold tracking-tight text-slate-900">
              Room Photos &amp; Task Audit
            </h3>
            <p className="text-xs text-slate-500">
              Filter by room or photo category, inspect photos full-screen, or expand room task rows.
            </p>
          </div>

          {isFiltered && filteredPhotosWithUrl.length > 0 ? (
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
              <button
                className="field-button secondary inline-flex items-center justify-center gap-1.5 px-2.5 text-xs sm:px-3.5"
                disabled={exportBusy}
                onClick={() =>
                  void handleDownloadMany(
                    filteredPhotosWithUrl,
                    activeRoom
                      ? `${review.property_name} - ${activeRoom.room_name}`
                      : review.property_name
                  )
                }
                type="button"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Save {filteredPhotosWithUrl.length} Shown</span>
              </button>
              <button
                className="field-button secondary inline-flex items-center justify-center gap-1.5 px-2.5 text-xs sm:px-3.5"
                disabled={exportBusy}
                onClick={() =>
                  void handleDownloadZip(
                    filteredPhotosWithUrl,
                    activeRoom
                      ? `${review.property_name}-${activeRoom.room_name}`
                      : `${review.property_name}-filtered`
                  )
                }
                type="button"
              >
                <Archive className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">ZIP {filteredPhotosWithUrl.length} Shown</span>
              </button>
            </div>
          ) : null}
        </div>

        {/* Room filter / jump pills */}
        <div
          aria-label="Filter by room"
          className="-mx-1 mt-3.5 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-none"
          role="tablist"
        >
          <RoomTab
            active={activeRoomId === "ALL"}
            count={allPhotos.length}
            label="All rooms"
            onSelect={() => setActiveRoomId("ALL")}
          />
          {review.rooms.map((room) => (
            <RoomTab
              key={room.room_inspection_id}
              active={activeRoomId === room.room_inspection_id}
              count={room.photos.length}
              hasIssue={room.issue_count > 0}
              isComplete={room.status === "COMPLETED"}
              label={room.room_name}
              onSelect={() => setActiveRoomId(room.room_inspection_id)}
            />
          ))}
        </div>

        {/* Kind filters */}
        <div className="-mx-1 mt-3 flex items-center gap-1.5 overflow-x-auto whitespace-nowrap px-1 pb-1 scrollbar-none sm:flex-wrap sm:overflow-visible sm:pb-0">
          <Filter aria-hidden="true" className="mr-1 h-4 w-4 shrink-0 text-slate-400" />
          {KIND_FILTERS.map((filter) => (
            <button
              key={filter.value}
              aria-pressed={kindFilter === filter.value}
              className={`min-h-[44px] shrink-0 rounded-full px-3.5 text-xs font-bold transition disabled:opacity-40 ${
                kindFilter === filter.value
                  ? filter.value === "ISSUE"
                    ? "bg-rose-600 text-white shadow-2xs"
                    : "bg-slate-900 text-white shadow-2xs"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
              disabled={filter.value !== "ALL" && kindCounts[filter.value] === 0}
              onClick={() => setKindFilter(filter.value)}
              type="button"
            >
              {filter.label}{" "}
              <span className="tabular-nums opacity-75">{kindCounts[filter.value]}</span>
            </button>
          ))}
        </div>

        {/* Room Sections */}
        <div className="mt-5 space-y-6">
          {visibleRooms.map((room) => {
            const roomPhotos =
              kindFilter === "ALL"
                ? room.photos
                : room.photos.filter((photo) => photoKindOf(photo) === kindFilter);
            const completedTasks = room.tasks.filter((task) => task.completed).length;
            const photoMinMet = room.photo_count >= room.required_photo_min;
            const tasksExpanded =
              expandedTaskRooms[room.room_inspection_id] ??
              (activeRoom !== null || room.issue_count > 0);

            return (
              <div
                key={room.room_inspection_id}
                className="min-w-0 rounded-2xl border border-border bg-slate-50/55 p-3.5 sm:p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 pb-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <h4 className="min-w-0 break-words font-display text-base font-extrabold text-slate-900">
                      {room.room_name}
                    </h4>
                    {room.issue_count > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                        <TriangleAlert className="h-3 w-3" />
                        {room.issue_count} issue{room.issue_count === 1 ? "" : "s"}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                        <Check className="h-3 w-3" strokeWidth={3} />
                        Complete
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
                    <span
                      className={`rounded-full px-2.5 py-1 ${
                        photoMinMet
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-800"
                      }`}
                    >
                      Photos {room.photo_count}/{room.required_photo_min}
                    </span>
                    <button
                      aria-expanded={tasksExpanded}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-border bg-white px-3 text-xs font-bold text-slate-700 transition hover:border-brand-300 hover:text-brand-700"
                      onClick={() =>
                        setExpandedTaskRooms((prev) => ({
                          ...prev,
                          [room.room_inspection_id]: !tasksExpanded,
                        }))
                      }
                      type="button"
                    >
                      <ClipboardList className="h-3.5 w-3.5" />
                      Tasks {completedTasks}/{room.tasks.length}
                      {tasksExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {room.notes ? (
                  <p className="mt-3 break-words rounded-xl border border-brand-100 bg-white px-3.5 py-2.5 text-sm text-slate-700">
                    <span className="font-bold text-brand-700">Room note: </span>
                    {room.notes}
                  </p>
                ) : null}

                {/* Task & Issue Audit Rows */}
                {tasksExpanded && room.tasks.length > 0 ? (
                  <div className="mt-3 space-y-1.5">
                    {room.tasks.map((task, index) => (
                      <div
                        key={`${room.room_inspection_id}-task-${index}-${task.description}`}
                        className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 text-sm ${
                          task.has_issue
                            ? "border-rose-200 bg-rose-50/90"
                            : task.completed
                              ? "border-emerald-100 bg-white"
                              : "border-amber-200 bg-amber-50/60"
                        }`}
                      >
                        {task.has_issue ? (
                          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                        ) : task.completed ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                        ) : (
                          <Circle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p
                              className={`min-w-0 break-words font-semibold ${
                                task.has_issue ? "text-rose-950" : "text-slate-800"
                              }`}
                            >
                              {task.description}
                            </p>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                                task.has_issue
                                  ? "bg-rose-100 text-rose-800"
                                  : task.completed
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {task.has_issue
                                ? "Issue Flagged"
                                : task.completed
                                  ? "Verified"
                                  : "Unchecked"}
                            </span>
                          </div>
                          {task.issue_notes ? (
                            <p className="mt-1 break-words text-xs font-medium text-rose-900">
                              {task.issue_notes}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}

                {/* Crisp Photo Gallery Cards */}
                {roomPhotos.length === 0 ? (
                  <div className="mt-3 rounded-2xl border border-dashed border-border bg-white p-4 text-center text-sm text-slate-500">
                    {room.photos.length === 0
                      ? "No photos saved for this room."
                      : "No photos match this filter."}
                  </div>
                ) : (
                  <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                    {roomPhotos.map((photo) => {
                      const kind = photoKindOf(photo);
                      return (
                        <button
                          key={photo.photo_id}
                          aria-label={`View ${photo.export_file_name}`}
                          className="group relative aspect-square min-w-0 overflow-hidden rounded-2xl bg-slate-200 shadow-2xs ring-1 ring-black/5 transition hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                          onClick={() => openPhoto(photo)}
                          type="button"
                        >
                          {photo.url ? (
                            <img
                              alt={photo.export_file_name}
                              className="h-full w-full object-cover transition duration-300 motion-safe:group-hover:scale-105"
                              crossOrigin="anonymous"
                              decoding="async"
                              loading="lazy"
                              src={photo.url}
                            />
                          ) : (
                            <span className="flex h-full w-full items-center justify-center p-2 text-center text-xs text-slate-500">
                              Preview unavailable
                            </span>
                          )}
                          <span
                            className={`absolute left-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white shadow-xs ${
                              kind === "ISSUE"
                                ? "bg-rose-600/95"
                                : kind === "AFTER"
                                  ? "bg-emerald-600/90"
                                  : kind === "BEFORE"
                                    ? "bg-sky-600/90"
                                    : "bg-slate-900/75"
                            }`}
                          >
                            {kind}
                          </span>
                          <span className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/70 via-black/30 to-transparent px-2.5 pb-2 pt-6 text-[10px] font-bold text-white/95 opacity-0 transition group-hover:opacity-100">
                            <span className="truncate">{formatFileSize(photo.file_size)}</span>
                            <Maximize2 className="h-3.5 w-3.5 shrink-0" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {lightboxPhoto && lightboxIndex !== null ? (
        <PhotoLightbox
          downloading={downloadingAll || downloadingPhotoId === lightboxPhoto.photo_id}
          index={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onNavigate={(next) => setLightboxIndex(next)}
          onSave={() => void handleDownloadPhoto(lightboxPhoto)}
          photo={lightboxPhoto}
          total={filteredPhotos.length}
        />
      ) : null}
    </div>
  );
}

function StatTile({
  label,
  value,
  icon,
  tone = "neutral",
}: {
  label: string;
  value: string;
  icon?: ReactNode;
  tone?: "neutral" | "brand" | "cyan" | "alert" | "ok";
}) {
  const toneClass =
    tone === "alert"
      ? "border-rose-200 bg-rose-50 text-rose-700"
      : tone === "ok"
        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
        : tone === "brand"
          ? "border-brand-200/80 bg-white text-brand-700"
          : tone === "cyan"
            ? "border-cyan-200/80 bg-white text-cyan-700"
            : "border-border bg-white text-slate-600";
  return (
    <div className={`min-w-0 rounded-2xl border p-3 shadow-2xs sm:p-3.5 ${toneClass}`}>
      <p className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase leading-tight tracking-wider sm:text-[11px]">
        <span className="shrink-0">{icon}</span>
        <span className="min-w-0 truncate">{label}</span>
      </p>
      <p className="mt-1 break-words text-lg font-black tabular-nums text-slate-900 sm:text-xl">{value}</p>
    </div>
  );
}

function RoomTab({
  label,
  count,
  active,
  hasIssue,
  isComplete,
  onSelect,
}: {
  label: string;
  count: number;
  active: boolean;
  hasIssue?: boolean;
  isComplete?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      aria-selected={active}
      className={`inline-flex min-h-[44px] flex-shrink-0 items-center gap-2 rounded-full border px-3.5 text-xs font-bold whitespace-nowrap transition ${
        active
          ? "border-brand-700 bg-brand-700 text-white shadow-sm"
          : "border-border bg-white text-slate-700 hover:border-brand-300 hover:text-brand-700"
      }`}
      onClick={onSelect}
      role="tab"
      type="button"
    >
      {hasIssue ? (
        <span aria-label="Has issues" className="h-2 w-2 rounded-full bg-rose-500" />
      ) : isComplete ? (
        <Check
          aria-hidden="true"
          className={`h-3.5 w-3.5 ${active ? "text-white" : "text-emerald-600"}`}
          strokeWidth={3}
        />
      ) : null}
      {label}
      <span className={`tabular-nums ${active ? "text-white/80" : "text-slate-400"}`}>
        {count}
      </span>
    </button>
  );
}

function PhotoLightbox({
  photo,
  index,
  total,
  downloading,
  onClose,
  onNavigate,
  onSave,
}: {
  photo: ReviewPhoto;
  index: number;
  total: number;
  downloading: boolean;
  onClose: () => void;
  onNavigate: (index: number) => void;
  onSave: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const hasPrev = index > 0;
  const hasNext = index < total - 1;

  useEffect(() => {
    setZoomed(false);
  }, [photo.photo_id]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, []);

  useEffect(() => {
    function handleKey(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      } else if (event.key === "ArrowLeft" && hasPrev) {
        onNavigate(index - 1);
      } else if (event.key === "ArrowRight" && hasNext) {
        onNavigate(index + 1);
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [hasNext, hasPrev, index, onClose, onNavigate]);

  return createPortal(
    <div
      aria-label={`${photo.room_name} photo ${index + 1} of ${total}`}
      aria-modal="true"
      className="animate-fade-in fixed inset-0 z-[60] flex h-[100dvh] flex-col bg-slate-950/95 text-white"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="dialog"
    >
      <div className="flex items-center justify-between gap-3 pb-3 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold">
            {photo.room_name} &middot; {photoKindOf(photo)}
          </p>
          <p className="text-xs tabular-nums text-slate-400">
            {index + 1} of {total}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {photo.url ? (
            <button
              aria-label={zoomed ? "Reset photo zoom" : "Zoom in photo"}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/10 px-3 text-xs font-bold transition hover:bg-white/20"
              onClick={() => setZoomed((current) => !current)}
              type="button"
            >
              {zoomed ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
              {zoomed ? "1x" : "Zoom"}
            </button>
          ) : null}
          <button
            aria-label="Close photo viewer"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 transition hover:bg-white/20"
            onClick={onClose}
            ref={closeRef}
            type="button"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto px-2"
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        {photo.url ? (
          <img
            key={photo.photo_id}
            alt={photo.export_file_name}
            className={`animate-fade-in rounded-lg object-contain shadow-2xl transition-transform duration-200 ${
              zoomed ? "max-h-none max-w-none scale-150 cursor-zoom-out" : "max-h-full max-w-full cursor-zoom-in"
            }`}
            crossOrigin="anonymous"
            onClick={() => setZoomed((current) => !current)}
            src={photo.url}
          />
        ) : (
          <p className="text-sm text-slate-400">Preview unavailable</p>
        )}
        {hasPrev ? (
          <button
            aria-label="Previous photo"
            className="absolute left-[max(0.5rem,env(safe-area-inset-left))] top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 transition hover:bg-black/75"
            onClick={() => onNavigate(index - 1)}
            type="button"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        ) : null}
        {hasNext ? (
          <button
            aria-label="Next photo"
            className="absolute right-[max(0.5rem,env(safe-area-inset-right))] top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 transition hover:bg-black/75"
            onClick={() => onNavigate(index + 1)}
            type="button"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        ) : null}
      </div>

      <div className="flex flex-col gap-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
        <div className="min-w-0 text-xs text-slate-400">
          <p className="truncate font-semibold text-slate-200">{photo.export_file_name}</p>
          <p className="truncate">
            Captured {formatDateTime(photo.captured_at)} &middot; {formatFileSize(photo.file_size)}
          </p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:shrink-0">
          <a
            className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-white/10 px-3 text-xs font-bold whitespace-nowrap transition hover:bg-white/20 sm:px-3.5 sm:text-sm ${
              photo.url ? "" : "pointer-events-none opacity-50"
            }`}
            href={photo.url ?? undefined}
            rel="noreferrer"
            target="_blank"
          >
            <ExternalLink className="h-4 w-4 shrink-0" />
            Open Original
          </a>
          <button
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-3 text-xs font-bold whitespace-nowrap transition hover:bg-brand-700 disabled:opacity-60 sm:px-3.5 sm:text-sm"
            disabled={!photo.url || downloading}
            onClick={onSave}
            type="button"
          >
            <Download className="h-4 w-4 shrink-0" />
            {downloading ? "Saving..." : "Save Phone Size"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
