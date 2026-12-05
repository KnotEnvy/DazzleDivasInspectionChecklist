import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Id } from "convex/_generated/dataModel";
import {
  CalendarCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Filter,
  Images,
  MapPin,
  Maximize2,
  TriangleAlert,
  User,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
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

async function buildIphoneSizedFile(photo: ReviewPhoto) {
  if (!photo.url) {
    throw new Error("Photo preview is unavailable right now");
  }

  const response = await fetch(photo.url);
  if (!response.ok) {
    throw new Error(`Download failed for ${photo.export_file_name}`);
  }

  const sourceBlob = await response.blob();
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

  const response = await fetch(photo.url);
  if (!response.ok) {
    throw new Error(`Download failed for ${photo.export_file_name}`);
  }

  const sourceBlob = await response.blob();
  const download = await buildIphoneSizedDownload(photo, sourceBlob);
  triggerBlobDownload(download.blob, download.fileName);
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
}: {
  review: CompletedInspectionReviewData;
}) {
  const [downloadingPhotoId, setDownloadingPhotoId] = useState<string | null>(null);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [activeRoomId, setActiveRoomId] = useState<string>("ALL");
  const [kindFilter, setKindFilter] = useState<KindFilter>("ALL");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const allPhotos = useMemo(
    () => review.rooms.flatMap((room) => room.photos),
    [review.rooms]
  );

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

  // Close the lightbox if filters remove the photo it was showing.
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

  const isFiltered = activeRoomId !== "ALL" || kindFilter !== "ALL";
  const filteredPhotosWithUrl = filteredPhotos.filter((photo) => photo.url);
  const activeRoom =
    activeRoomId === "ALL" ? null : review.rooms.find((room) => room.room_inspection_id === activeRoomId) ?? null;
  const lightboxPhoto = lightboxIndex !== null ? filteredPhotos[lightboxIndex] ?? null : null;

  function openPhoto(photo: ReviewPhoto) {
    const index = photoIndexById.get(photo.photo_id);
    if (index !== undefined) {
      setLightboxIndex(index);
    }
  }

  function focusRoom(roomId: string) {
    setActiveRoomId(roomId);
    requestAnimationFrame(() =>
      document.getElementById("completed-review-gallery")?.scrollIntoView({ behavior: "smooth", block: "start" })
    );
  }

  return (
    <div className="space-y-4">
      {/* ── Summary ── */}
      <section className="rounded-3xl border border-border bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">
              Completed Review
            </p>
            <h2 className="text-2xl font-extrabold tracking-tight">{review.property_name}</h2>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
              {review.property_address ? (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-4 w-4 text-slate-400" />
                  {review.property_address}
                </span>
              ) : null}
              {review.assignee_name ? (
                <span className="inline-flex items-center gap-1">
                  <User className="h-4 w-4 text-slate-400" />
                  {review.assignee_name}
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1">
                <CalendarCheck className="h-4 w-4 text-slate-400" />
                Completed {formatDateTime(review.inspection_date)}
              </span>
            </div>
          </div>
          <button
            className="field-button primary inline-flex items-center px-4"
            disabled={allPhotos.length === 0 || downloadingAll}
            onClick={() => void handleDownloadMany(allPhotos, review.property_name)}
            type="button"
          >
            <Download className="mr-2 h-4 w-4" />
            {downloadingAll ? "Saving iPhone Photos..." : "Save All for iPhone"}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
          <StatTile label="Checklist" value={review.checklist_type} />
          <StatTile label="Rooms" value={String(review.rooms.length)} />
          <StatTile icon={<Images className="h-4 w-4" />} label="Photos" value={String(review.photo_count)} />
          <StatTile
            icon={<TriangleAlert className="h-4 w-4" />}
            label="Issues"
            tone={review.issue_count > 0 ? "alert" : "ok"}
            value={String(review.issue_count)}
          />
        </div>

        {review.notes ? (
          <div className="mt-3 rounded-2xl border border-brand-100 bg-brand-50 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">
              Checklist Notes
            </p>
            <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{review.notes}</p>
          </div>
        ) : null}

        <p className="mt-3 text-xs text-slate-500">
          Tap any photo to inspect it full-size. Open keeps the original; Save creates a smaller
          iPhone-friendly copy and uses the native share sheet when available so images can go
          straight to Photos.
        </p>
      </section>

      {/* ── Issue callouts ── */}
      {flaggedIssues.length > 0 ? (
        <section className="rounded-3xl border border-rose-200 bg-rose-50/60 p-4">
          <div className="mb-2 flex items-center gap-2">
            <TriangleAlert className="h-5 w-5 text-rose-600" />
            <h3 className="font-extrabold text-rose-900">
              {flaggedIssues.length} flagged issue{flaggedIssues.length === 1 ? "" : "s"} to follow up
            </h3>
          </div>
          <ul className="grid gap-2 md:grid-cols-2">
            {flaggedIssues.map((issue) => (
              <li key={issue.key} className="rounded-2xl border border-rose-200 bg-white p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-rose-900">{issue.description}</p>
                  <button
                    className="flex-shrink-0 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700 transition hover:bg-rose-200"
                    onClick={() => focusRoom(issue.roomId)}
                    type="button"
                  >
                    {issue.roomName}
                  </button>
                </div>
                {issue.notes ? <p className="mt-1 text-sm text-rose-800">{issue.notes}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* ── Evidence gallery ── */}
      <section className="scroll-mt-4 rounded-3xl border border-border bg-white p-4" id="completed-review-gallery">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-extrabold tracking-tight">Room Evidence</h3>
          {isFiltered && filteredPhotosWithUrl.length > 0 ? (
            <button
              className="field-button secondary inline-flex items-center px-3 text-sm"
              disabled={downloadingAll}
              onClick={() =>
                void handleDownloadMany(
                  filteredPhotosWithUrl,
                  activeRoom ? `${review.property_name} – ${activeRoom.room_name}` : review.property_name
                )
              }
              type="button"
            >
              <Download className="mr-1.5 h-4 w-4" />
              Save {filteredPhotosWithUrl.length} shown
            </button>
          ) : null}
        </div>

        {/* Room tabs */}
        <div aria-label="Filter by room" className="-mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist">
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
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Filter aria-hidden="true" className="h-3.5 w-3.5 text-slate-400" />
          {KIND_FILTERS.map((filter) => (
            <button
              key={filter.value}
              aria-pressed={kindFilter === filter.value}
              className={`rounded-full px-2.5 py-1 text-xs font-bold transition disabled:opacity-40 ${
                kindFilter === filter.value
                  ? filter.value === "ISSUE"
                    ? "bg-rose-600 text-white"
                    : "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
              disabled={filter.value !== "ALL" && kindCounts[filter.value] === 0}
              onClick={() => setKindFilter(filter.value)}
              type="button"
            >
              {filter.label} <span className="tabular-nums opacity-70">{kindCounts[filter.value]}</span>
            </button>
          ))}
        </div>

        <div className="mt-4 space-y-5">
          {visibleRooms.map((room) => {
            const roomPhotos =
              kindFilter === "ALL" ? room.photos : room.photos.filter((photo) => photoKindOf(photo) === kindFilter);
            const completedTasks = room.tasks.filter((task) => task.completed).length;
            const roomIssues = room.tasks.filter((task) => task.has_issue);
            const photoMinMet = room.photo_count >= room.required_photo_min;

            return (
              <div key={room.room_inspection_id}>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <h4 className="truncate font-bold">{room.room_name}</h4>
                    {room.issue_count > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                        <TriangleAlert className="h-3 w-3" />
                        {room.issue_count} issue{room.issue_count === 1 ? "" : "s"}
                      </span>
                    ) : (
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                        Complete
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-bold text-slate-600">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5">
                      Tasks {completedTasks}/{room.tasks.length}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 ${
                        photoMinMet ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      Photos {room.photo_count}/{room.required_photo_min}
                    </span>
                  </div>
                </div>

                {room.notes ? (
                  <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">
                    <span className="font-semibold text-slate-500">Room note: </span>
                    {room.notes}
                  </p>
                ) : null}

                {activeRoom && roomIssues.length > 0 ? (
                  <div className="mt-2 space-y-1.5">
                    {roomIssues.map((issue, index) => (
                      <div
                        key={`${room.room_inspection_id}-${index}-${issue.description}`}
                        className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm"
                      >
                        <p className="font-semibold text-rose-900">{issue.description}</p>
                        {issue.issue_notes ? <p className="text-rose-800">{issue.issue_notes}</p> : null}
                      </div>
                    ))}
                  </div>
                ) : null}

                {roomPhotos.length === 0 ? (
                  <div className="mt-2 rounded-xl border border-dashed border-border bg-slate-50 p-3 text-center text-sm text-slate-500">
                    {room.photos.length === 0 ? "No photos saved for this room." : "No photos match this filter."}
                  </div>
                ) : (
                  <div className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-6">
                    {roomPhotos.map((photo) => (
                      <button
                        key={photo.photo_id}
                        aria-label={`View ${photo.export_file_name}`}
                        className="group relative aspect-square overflow-hidden rounded-xl bg-slate-100 ring-1 ring-black/5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                        onClick={() => openPhoto(photo)}
                        type="button"
                      >
                        {photo.url ? (
                          <img
                            alt={photo.export_file_name}
                            className="h-full w-full object-cover transition duration-300 motion-safe:group-hover:scale-105"
                            decoding="async"
                            loading="lazy"
                            src={photo.url}
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center p-2 text-center text-[11px] text-slate-500">
                            Preview unavailable
                          </span>
                        )}
                        <span
                          className={`absolute left-1 top-1 rounded-full px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-white ${
                            photoKindOf(photo) === "ISSUE" ? "bg-rose-600/90" : "bg-black/60"
                          }`}
                        >
                          {photoKindOf(photo)}
                        </span>
                        <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/25 group-hover:opacity-100">
                          <Maximize2 className="h-5 w-5 text-white drop-shadow" />
                        </span>
                      </button>
                    ))}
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
  tone?: "neutral" | "alert" | "ok";
}) {
  const toneClass =
    tone === "alert"
      ? "border-rose-200 bg-rose-50 text-rose-700"
      : tone === "ok"
        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
        : "border-border bg-slate-50 text-slate-500";
  return (
    <div className={`rounded-2xl border p-3 ${toneClass}`}>
      <p className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wide">
        {icon}
        {label}
      </p>
      <p className="mt-0.5 text-lg font-extrabold text-slate-900">{value}</p>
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
      className={`inline-flex min-h-[36px] flex-shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold whitespace-nowrap transition ${
        active
          ? "border-brand-600 bg-brand-600 text-white shadow-sm"
          : "border-border bg-white text-slate-700 hover:border-brand-300"
      }`}
      onClick={onSelect}
      role="tab"
      type="button"
    >
      {hasIssue ? (
        <span aria-label="Has issues" className="h-1.5 w-1.5 rounded-full bg-rose-500" />
      ) : isComplete ? (
        <Check aria-hidden="true" className={`h-3 w-3 ${active ? "text-white" : "text-emerald-600"}`} strokeWidth={3} />
      ) : null}
      {label}
      <span className={`tabular-nums ${active ? "text-white/75" : "text-slate-400"}`}>{count}</span>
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
  const hasPrev = index > 0;
  const hasNext = index < total - 1;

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
      className="animate-fade-in fixed inset-0 z-[60] flex flex-col bg-slate-950/95 text-white"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="dialog"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold">
            {photo.room_name} · {photoKindOf(photo)}
          </p>
          <p className="text-xs tabular-nums text-slate-400">
            {index + 1} of {total}
          </p>
        </div>
        <button
          aria-label="Close photo viewer"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 transition hover:bg-white/20"
          onClick={onClose}
          ref={closeRef}
          type="button"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center px-2"
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        {photo.url ? (
          <img
            key={photo.photo_id}
            alt={photo.export_file_name}
            className="animate-fade-in max-h-full max-w-full rounded-lg object-contain shadow-2xl"
            src={photo.url}
          />
        ) : (
          <p className="text-sm text-slate-400">Preview unavailable</p>
        )}
        {hasPrev ? (
          <button
            aria-label="Previous photo"
            className="absolute left-2 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 transition hover:bg-black/70"
            onClick={() => onNavigate(index - 1)}
            type="button"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        ) : null}
        {hasNext ? (
          <button
            aria-label="Next photo"
            className="absolute right-2 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 transition hover:bg-black/70"
            onClick={() => onNavigate(index + 1)}
            type="button"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="min-w-0 text-xs text-slate-400">
          <p className="truncate font-semibold text-slate-200">{photo.export_file_name}</p>
          <p>
            Captured {formatDateTime(photo.captured_at)} · {formatFileSize(photo.file_size)}
          </p>
        </div>
        <div className="flex gap-2">
          <a
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/10 px-3 text-sm font-bold transition hover:bg-white/20 ${
              photo.url ? "" : "pointer-events-none opacity-50"
            }`}
            href={photo.url ?? undefined}
            rel="noreferrer"
            target="_blank"
          >
            <ExternalLink className="h-4 w-4" />
            Open
          </a>
          <button
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-brand-600 px-3 text-sm font-bold transition hover:bg-brand-700 disabled:opacity-60"
            disabled={!photo.url || downloading}
            onClick={onSave}
            type="button"
          >
            <Download className="h-4 w-4" />
            {downloading ? "Saving..." : "Save Phone Size"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
