import { ChangeEvent, KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { Id } from "convex/_generated/dataModel";
import {
  Aperture,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  Download,
  Flag,
  ImagePlus,
  LoaderCircle,
  Smartphone,
  Sparkles,
  StickyNote,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import toast from "react-hot-toast";
import type { PhotoKind } from "@/lib/offlineOutbox";

type RoomDetail = {
  _id: Id<"roomInspections">;
  roomName: string;
  status: "PENDING" | "COMPLETED";
  notes?: string;
  requiredPhotoMin: number;
  taskResults: Array<{
    _id: Id<"taskResults">;
    taskDescription: string;
    completed: boolean;
    hasIssue?: boolean;
    issueNotes?: string;
  }>;
  photos: Array<{
    _id: Id<"photos"> | string;
    fileName: string;
    mimeType: string;
    kind?: PhotoKind;
    url: string | null;
    isPendingUpload?: boolean;
    hasConflict?: boolean;
    blob?: Blob;
  }>;
};

type InspectionRoomPanelProps = {
  inspectionStatus: "IN_PROGRESS" | "COMPLETED";
  /** Drives the per-photo badge: pending photos read "Syncing…" online and "Saved on phone" offline. */
  isOnline?: boolean;
  room: RoomDetail | null | undefined;
  taskIssueDrafts: Record<string, string>;
  roomNotes: string;
  photoKind: PhotoKind;
  savingPhotoCount: number;
  unsavedPhotoCount: number;
  onRetryPhotos: () => void;
  confirmAction: string | null;
  savingTaskId: Id<"taskResults"> | null;
  savingIssueTaskId: Id<"taskResults"> | null;
  savingNotes: boolean;
  removingPhotoId: Id<"photos"> | null;
  completingRoomId: Id<"roomInspections"> | null;
  canCompleteRoom: boolean;
  setTaskIssueDrafts: Dispatch<SetStateAction<Record<string, string>>>;
  setRoomNotes: Dispatch<SetStateAction<string>>;
  setPhotoKind: Dispatch<SetStateAction<PhotoKind>>;
  setConfirmAction: Dispatch<SetStateAction<string | null>>;
  onTaskToggle: (taskResultId: Id<"taskResults">, completed: boolean) => Promise<void>;
  onTaskIssueSave: (taskResultId: Id<"taskResults">, hasIssue: boolean) => Promise<void>;
  onSaveNotes: () => Promise<void>;
  onPhotoUpload: (event: ChangeEvent<HTMLInputElement>) => Promise<void>;
  onRemovePhoto: (photo: { _id: string; isPendingUpload?: boolean }) => Promise<void>;
  onCompleteRoom: () => Promise<void>;
};

function isAndroidDevice() {
  if (typeof navigator === "undefined") {
    return false;
  }

  const navWithUserAgentData = navigator as Navigator & {
    userAgentData?: {
      platform?: string;
    };
  };

  return (
    /Android/i.test(navigator.userAgent) ||
    /Android/i.test(navWithUserAgentData.userAgentData?.platform ?? "")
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

async function savePhotoBackup(photo: { blob?: Blob; fileName: string; mimeType: string }) {
  if (!photo.blob) {
    throw new Error("Local photo backup is unavailable right now");
  }

  const file = new File([photo.blob], photo.fileName, {
    type: photo.mimeType || photo.blob.type || "application/octet-stream",
    lastModified: Date.now(),
  });

  if (supportsNativeFileShare()) {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: photo.fileName,
          text: "Local checklist photo backup",
        });
        return "shared";
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        return "cancelled";
      }
      throw error;
    }
  }

  triggerBlobDownload(photo.blob, photo.fileName);
  return "downloaded";
}

function PendingPhotoPreview({
  blob,
  alt,
  previewKey,
  className = "h-40 w-full object-cover",
}: {
  blob?: Blob;
  alt: string;
  previewKey: string;
  className?: string;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  // Every outbox refresh re-reads IndexedDB and hands us a new Blob instance for
  // the same immutable local photo. Keying the object URL on the stable
  // localPhotoId (not Blob identity) keeps previews from being revoked and
  // re-created on each PROCESSING/FAILED transition during a weak-signal sync.
  const blobRef = useRef(blob);
  blobRef.current = blob;
  const hasBlob = Boolean(blob && blob.size > 0);

  useEffect(() => {
    const currentBlob = blobRef.current;
    if (!currentBlob || currentBlob.size === 0) {
      setPreviewUrl(null);
      return;
    }

    const objectUrl = URL.createObjectURL(currentBlob);
    setPreviewUrl(objectUrl);

    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [previewKey, hasBlob]);

  if (!previewUrl) {
    return (
      <div className="flex h-full min-h-40 w-full items-center justify-center bg-slate-100 text-sm text-slate-500">
        Preview unavailable
      </div>
    );
  }

  return <img alt={alt} className={className} decoding="async" loading="lazy" src={previewUrl} />;
}

const PHOTO_KINDS: Array<{ value: PhotoKind; label: string }> = [
  { value: "BEFORE", label: "Before" },
  { value: "AFTER", label: "After" },
  { value: "ISSUE", label: "Issue" },
  { value: "GENERAL", label: "General" },
];

type PhotoSyncState = "conflict" | "syncing" | "saved-on-phone" | "confirmed";

function photoSyncState(
  photo: { isPendingUpload?: boolean; hasConflict?: boolean },
  isOnline: boolean
): PhotoSyncState {
  if (photo.hasConflict) return "conflict";
  if (photo.isPendingUpload) return isOnline ? "syncing" : "saved-on-phone";
  return "confirmed";
}

function PhotoStatusBadge({ state }: { state: PhotoSyncState | "saving" }) {
  const base =
    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold shadow-sm backdrop-blur-sm";
  switch (state) {
    case "saving":
      return (
        <span className={`${base} bg-white/90 text-brand-700`} role="status">
          <LoaderCircle aria-hidden="true" className="h-3 w-3 motion-safe:animate-spin" />
          Saving to phone…
        </span>
      );
    case "saved-on-phone":
      return (
        <span className={`${base} bg-amber-400/95 text-amber-950`}>
          <Smartphone aria-hidden="true" className="h-3 w-3" />
          Saved on phone
        </span>
      );
    case "syncing":
      return (
        <span className={`${base} bg-sky-500/95 text-white`}>
          <LoaderCircle aria-hidden="true" className="h-3 w-3 motion-safe:animate-spin" />
          Syncing…
        </span>
      );
    case "conflict":
      return (
        <span className={`${base} bg-rose-600/95 text-white`}>
          <TriangleAlert aria-hidden="true" className="h-3 w-3" />
          Needs review
        </span>
      );
    case "confirmed":
      return <span className={`${base} bg-emerald-500/95 text-white`}>Confirmed ✓</span>;
  }
}

function studioMicroCopy(count: number, required: number) {
  if (count === 0) {
    return required > 0
      ? "Show off that sparkle — snap your first shot!"
      : "No photos required here, but a proud shot never hurts.";
  }
  if (count < required) {
    const remaining = required - count;
    return `Looking good! ${remaining} more shot${remaining === 1 ? "" : "s"} to go.`;
  }
  return "Extra angles are always welcome. Keep snapping!";
}

export function InspectionRoomPanel(props: InspectionRoomPanelProps) {
  const {
    inspectionStatus,
    isOnline = true,
    room,
    taskIssueDrafts,
    roomNotes,
    photoKind,
    savingPhotoCount,
    unsavedPhotoCount,
    onRetryPhotos,
    confirmAction,
    savingTaskId,
    savingIssueTaskId,
    savingNotes,
    removingPhotoId,
    completingRoomId,
    canCompleteRoom,
    setTaskIssueDrafts,
    setRoomNotes,
    setPhotoKind,
    setConfirmAction,
    onTaskToggle,
    onTaskIssueSave,
    onSaveNotes,
    onPhotoUpload,
    onRemovePhoto,
    onCompleteRoom,
  } = props;
  const [savingBackupId, setSavingBackupId] = useState<string | null>(null);
  const [notesExpanded, setNotesExpanded] = useState(false);
  const photoInputId = useId();
  const cameraInputId = `${photoInputId}-camera`;
  const galleryInputId = `${photoInputId}-gallery`;
  const taskInputPrefix = `${photoInputId}-task`;

  useEffect(() => {
    setNotesExpanded(false);
  }, [room?._id]);

  useEffect(() => {
    if (roomNotes.trim().length > 0) {
      setNotesExpanded(true);
    }
  }, [roomNotes]);

  if (room === undefined) {
    return (
      <div className="space-y-3">
        <div className="skeleton h-6 w-2/3 rounded" />
        <div className="skeleton h-4 w-full rounded" />
        <div className="skeleton h-20 rounded-xl" />
      </div>
    );
  }

  if (!room) {
    return <p className="text-sm text-slate-500">Room not found.</p>;
  }

  const isLocked = inspectionStatus === "COMPLETED";
  const completedTaskCount = room.taskResults.filter((task) => task.completed).length;
  const issueTaskCount = room.taskResults.filter((task) => task.hasIssue).length;
  const roomTasksComplete = room.taskResults.every((task) => task.completed);
  const effectivePhotoCount = room.photos.filter((photo) => !photo.hasConflict).length;
  const roomHasEnoughPhotos = effectivePhotoCount >= room.requiredPhotoMin;
  const photoMinimumCelebrated = room.requiredPhotoMin > 0 && roomHasEnoughPhotos;
  const hasAnyPhotoCards = room.photos.length > 0 || savingPhotoCount > 0;
  const prefersAndroidCameraCapture = isAndroidDevice();
  const meterSegments = Math.min(room.requiredPhotoMin, 8);

  function handleFileLabelKeyDown(event: KeyboardEvent<HTMLLabelElement>) {
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }

    event.preventDefault();
    if (inspectionStatus !== "COMPLETED") {
      document.getElementById(event.currentTarget.htmlFor)?.click();
    }
  }

  async function handleSaveBackup(photo: RoomDetail["photos"][number]) {
    setSavingBackupId(String(photo._id));

    try {
      const result = await savePhotoBackup(photo);
      if (result === "shared") {
        toast.success(`Opened save options for ${photo.fileName}`);
      } else if (result === "downloaded") {
        toast.success(`Downloaded backup copy of ${photo.fileName}`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save backup photo");
    } finally {
      setSavingBackupId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* ── Room header ── */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-extrabold tracking-tight">{room.roomName}</h3>
          <p className="text-sm text-slate-600">
            {completedTaskCount}/{room.taskResults.length} tasks complete | {issueTaskCount} issues |{" "}
            {effectivePhotoCount}/{room.requiredPhotoMin} required photos
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold ${
            room.status === "COMPLETED"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-brand-200 bg-brand-50 text-brand-700"
          }`}
        >
          {room.status === "COMPLETED" ? <Check aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={3} /> : null}
          {room.status}
        </span>
      </div>

      {/* ── Step 1: tasks ── */}
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="font-bold">Step 1: Complete room tasks</h3>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold tabular-nums ${
              roomTasksComplete ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600"
            }`}
          >
            {roomTasksComplete ? "All done ✓" : `${completedTaskCount}/${room.taskResults.length} done`}
          </span>
        </div>
        <div className="space-y-2">
          {room.taskResults.map((task) => {
            const checkboxId = `${taskInputPrefix}-${task._id}`;
            return (
              <div
                key={task._id}
                className={`overflow-hidden rounded-2xl border transition-colors duration-200 ${
                  task.hasIssue
                    ? "border-rose-200 bg-rose-50"
                    : task.completed
                      ? "border-emerald-200 bg-emerald-50/70"
                      : "border-border bg-white"
                }`}
              >
                <div className="flex min-h-[56px] items-center gap-3 px-3 py-2">
                  <input
                    aria-label={`Mark ${task.taskDescription} as ${task.completed ? "incomplete" : "complete"}`}
                    checked={task.completed}
                    disabled={inspectionStatus === "COMPLETED" || savingTaskId === task._id}
                    id={checkboxId}
                    onChange={(event) => void onTaskToggle(task._id, event.target.checked)}
                    style={{ width: 28, height: 28, accentColor: task.completed ? "#059669" : undefined }}
                    type="checkbox"
                  />
                  <label
                    className={`min-w-0 flex-1 cursor-pointer select-none py-1.5 text-[15px] leading-snug transition-colors duration-200 ${
                      task.completed
                        ? "text-slate-500 line-through decoration-emerald-500 decoration-2"
                        : "font-medium text-slate-800"
                    }`}
                    htmlFor={checkboxId}
                  >
                    {task.taskDescription}
                  </label>
                  {task.completed && !task.hasIssue ? (
                    <span
                      aria-hidden="true"
                      className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm shadow-emerald-500/40 motion-safe:animate-[dz-check-pop_0.35s_cubic-bezier(0.22,1,0.36,1)_both]"
                    >
                      <Check className="h-3.5 w-3.5" strokeWidth={3.5} />
                    </span>
                  ) : null}
                  {task.hasIssue ? (
                    <span className="flex-shrink-0 rounded-full border border-rose-200 bg-white px-2 py-1 text-[11px] font-bold text-rose-700">
                      Issue Flagged
                    </span>
                  ) : (
                    <button
                      className="inline-flex min-h-[40px] flex-shrink-0 items-center gap-1 rounded-xl px-2 text-[11px] font-bold text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={inspectionStatus === "COMPLETED" || savingIssueTaskId === task._id}
                      onClick={() => void onTaskIssueSave(task._id, true)}
                      type="button"
                    >
                      <Flag aria-hidden="true" className="h-3.5 w-3.5" />
                      Flag Issue
                    </button>
                  )}
                </div>
                {task.hasIssue ? (
                  <div className="animate-slide-up space-y-2 border-t border-rose-200 bg-white/60 p-3">
                    <textarea
                      className="input min-h-24"
                      disabled={inspectionStatus === "COMPLETED"}
                      onChange={(event) =>
                        setTaskIssueDrafts((current) => ({
                          ...current,
                          [task._id]: event.target.value,
                        }))
                      }
                      placeholder="Describe what was wrong or what needs follow-up"
                      value={taskIssueDrafts[task._id] ?? ""}
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        className="field-button secondary px-3"
                        disabled={inspectionStatus === "COMPLETED" || savingIssueTaskId === task._id}
                        onClick={() => void onTaskIssueSave(task._id, true)}
                        type="button"
                      >
                        {savingIssueTaskId === task._id ? "Saving..." : "Save Issue Note"}
                      </button>
                      <button
                        className="field-button ghost px-3"
                        disabled={
                          inspectionStatus === "COMPLETED" ||
                          savingIssueTaskId === task._id ||
                          !task.hasIssue
                        }
                        onClick={() => void onTaskIssueSave(task._id, false)}
                        type="button"
                      >
                        Clear Issue
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Step 2: Camera Capture Studio ── */}
      <div className="relative overflow-hidden rounded-3xl bg-linear-to-br from-slate-900 via-slate-900 to-fuchsia-950 p-4 text-white shadow-xl shadow-slate-900/20 sm:p-5">
        <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-brand-500/25 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-12 -left-8 h-36 w-36 rounded-full bg-emerald-500/15 blur-3xl" />

        <div className="relative flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.22em] text-brand-300">
              <Aperture aria-hidden="true" className="h-3.5 w-3.5" />
              Capture Studio
            </p>
            <h3 className="mt-0.5 text-lg font-extrabold tracking-tight">Step 2: Add proof photos</h3>
            <p className="mt-0.5 text-sm text-slate-300">{studioMicroCopy(effectivePhotoCount, room.requiredPhotoMin)}</p>
          </div>
          {photoMinimumCelebrated ? (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-emerald-400 px-3 py-1 text-xs font-extrabold text-emerald-950 shadow-lg shadow-emerald-500/30 motion-safe:animate-[dz-check-pop_0.45s_cubic-bezier(0.22,1,0.36,1)_both]"
              role="status"
            >
              Photo minimum met!
            </span>
          ) : null}
        </div>

        {/* Photo minimum meter */}
        {room.requiredPhotoMin > 0 ? (
          <div className="relative mt-3 flex items-center gap-2">
            <div className="flex flex-1 gap-1">
              {Array.from({ length: meterSegments }).map((_, index) => (
                <span
                  key={index}
                  className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${
                    index < effectivePhotoCount ? "bg-emerald-400" : "bg-white/15"
                  }`}
                />
              ))}
            </div>
            <span className="text-xs font-extrabold tabular-nums text-slate-200">
              {effectivePhotoCount}/{room.requiredPhotoMin}
            </span>
          </div>
        ) : null}

        {/* Photo type chips */}
        <div className="relative mt-4">
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400">Photo Type</p>
          <div aria-label="Select photo category" className="grid grid-cols-4 gap-1 rounded-2xl bg-white/10 p-1" role="radiogroup">
            {PHOTO_KINDS.map((kind) => {
              const isActive = photoKind === kind.value;
              return (
                <button
                  key={kind.value}
                  aria-checked={isActive}
                  className={`min-h-[40px] rounded-xl px-1 text-xs font-extrabold transition duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
                    isActive
                      ? kind.value === "ISSUE"
                        ? "bg-rose-500 text-white shadow-md"
                        : "bg-white text-slate-900 shadow-md"
                      : "text-slate-300 hover:bg-white/10 hover:text-white"
                  }`}
                  disabled={isLocked}
                  onClick={() => setPhotoKind(kind.value)}
                  role="radio"
                  type="button"
                >
                  {kind.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Shutter CTA */}
        <div className="relative mt-4 flex flex-wrap gap-2">
          <label
            aria-disabled={inspectionStatus === "COMPLETED"}
            className={`group flex min-h-[64px] flex-1 cursor-pointer items-center justify-center gap-3 rounded-2xl bg-linear-to-r from-brand-500 to-fuchsia-600 px-5 text-base font-extrabold text-white shadow-lg shadow-brand-600/40 transition duration-150 hover:from-brand-600 hover:to-fuchsia-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-300/60 motion-safe:active:scale-[0.97] ${
              inspectionStatus === "COMPLETED" ? "pointer-events-none opacity-50" : ""
            }`}
            htmlFor={cameraInputId}
            onKeyDown={handleFileLabelKeyDown}
            role="button"
            tabIndex={inspectionStatus === "COMPLETED" ? -1 : 0}
          >
            <span
              aria-hidden="true"
              className="relative flex h-11 w-11 items-center justify-center rounded-full bg-white ring-4 ring-white/30 transition duration-150 motion-safe:group-active:scale-90"
            >
              <span className="absolute inset-1.5 rounded-full border-2 border-brand-500" />
              <Camera className="relative h-5 w-5 text-brand-600" />
            </span>
            Add Photo
          </label>
          {prefersAndroidCameraCapture ? (
            <label
              aria-disabled={inspectionStatus === "COMPLETED"}
              className={`flex min-h-[64px] cursor-pointer items-center justify-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-4 text-sm font-bold text-white transition hover:bg-white/20 motion-safe:active:scale-[0.97] ${
                inspectionStatus === "COMPLETED" ? "pointer-events-none opacity-50" : ""
              }`}
              htmlFor={galleryInputId}
              onKeyDown={handleFileLabelKeyDown}
              role="button"
              tabIndex={inspectionStatus === "COMPLETED" ? -1 : 0}
            >
              <ImagePlus aria-hidden="true" className="h-4 w-4" />
              Gallery
            </label>
          ) : null}
          <input
            accept="image/*"
            aria-label={prefersAndroidCameraCapture ? "Take photo" : "Add photo"}
            capture={prefersAndroidCameraCapture ? "environment" : undefined}
            className="sr-only"
            disabled={inspectionStatus === "COMPLETED"}
            id={cameraInputId}
            multiple={!prefersAndroidCameraCapture}
            onChange={(event) => void onPhotoUpload(event)}
            type="file"
          />
          {prefersAndroidCameraCapture ? (
            <input
              accept="image/*"
              aria-label="Choose photo from gallery"
              className="sr-only"
              disabled={inspectionStatus === "COMPLETED"}
              id={galleryInputId}
              multiple
              onChange={(event) => void onPhotoUpload(event)}
              type="file"
            />
          ) : null}
        </div>
        <p className="relative mt-2 text-xs text-slate-400">
          {prefersAndroidCameraCapture
            ? "Add Photo opens the camera. Use Gallery to attach an existing image."
            : "Opens your camera or photo library."}{" "}
          Snap away — no need to wait for uploads. Keep this page open until each photo says Saved on phone.
        </p>

        {savingPhotoCount > 0 ? (
          <p
            className="relative mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-brand-200 ring-1 ring-white/15"
            role="status"
          >
            <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full bg-brand-400 motion-safe:animate-pulse" />
            Saving {savingPhotoCount} photo{savingPhotoCount === 1 ? "" : "s"} on this device…
          </p>
        ) : null}
        {unsavedPhotoCount > 0 ? (
          <div className="relative mt-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
            {unsavedPhotoCount} not saved. Check device storage, then retry before leaving this room.
            <button className="field-button secondary mt-2 block px-4" onClick={onRetryPhotos} type="button">
              Retry saving
            </button>
          </div>
        ) : null}

        {/* Gallery */}
        {!hasAnyPhotoCards ? (
          <div className="relative mt-4 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-white/15 px-4 py-8 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-brand-200">
              <Camera aria-hidden="true" className="h-6 w-6" />
            </span>
            <p className="mt-2 text-sm font-bold">No photos captured yet</p>
            <p className="mt-0.5 text-xs text-slate-400">
              {prefersAndroidCameraCapture
                ? "Tap Add Photo to open the camera, or Gallery to attach an existing image."
                : "Tap Add Photo to use your device's normal camera or library flow."}
            </p>
          </div>
        ) : (
          <div className="relative mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {room.photos.map((photo, index) => {
              const state = photoSyncState(photo, isOnline);
              return (
                <figure
                  key={photo._id}
                  className={`flex flex-col rounded-xl bg-white p-1.5 pb-2 text-slate-900 shadow-lg shadow-black/40 ring-1 ring-black/5 transition duration-200 hover:rotate-0 ${
                    index % 2 === 0 ? "-rotate-1" : "rotate-1"
                  } ${state === "conflict" ? "ring-2 ring-rose-400" : ""}`}
                >
                  <div className="relative aspect-square overflow-hidden rounded-md bg-slate-100">
                    {photo.url ? (
                      <img
                        alt={photo.fileName}
                        className="h-full w-full object-cover"
                        crossOrigin="anonymous"
                        decoding="async"
                        loading="lazy"
                        src={photo.url}
                      />
                    ) : photo.blob ? (
                      <PendingPhotoPreview
                        alt={photo.fileName}
                        blob={photo.blob}
                        className="h-full w-full object-cover"
                        previewKey={String(photo._id)}
                      />
                    ) : (
                      <div
                        className={`flex h-full w-full items-center justify-center p-2 text-center text-xs font-semibold ${
                          photo.hasConflict
                            ? "bg-rose-50 text-rose-600"
                            : photo.isPendingUpload
                              ? "bg-amber-50 text-amber-700"
                              : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {photo.hasConflict
                          ? "Sync needs review"
                          : photo.isPendingUpload
                            ? "Queued — waiting to upload"
                            : "Preview unavailable"}
                      </div>
                    )}
                    <span
                      className={`absolute left-1.5 top-1.5 rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-white ${
                        photo.kind === "ISSUE" ? "bg-rose-600/90" : "bg-black/60"
                      }`}
                    >
                      {photo.kind ?? "GENERAL"}
                    </span>
                    <span className="absolute bottom-1.5 left-1.5">
                      <PhotoStatusBadge state={state} />
                    </span>
                  </div>
                  <figcaption className="mt-1.5 truncate px-0.5 text-[11px] font-semibold text-slate-600">
                    {photo.fileName}
                  </figcaption>
                  <div className="mt-1.5 flex flex-col gap-1">
                    {photo.blob ? (
                      <button
                        className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg bg-slate-100 px-2 text-[11px] font-bold text-slate-700 transition hover:bg-slate-200 disabled:opacity-60"
                        disabled={savingBackupId === String(photo._id)}
                        onClick={() => void handleSaveBackup(photo)}
                        type="button"
                      >
                        <Download aria-hidden="true" className="h-3.5 w-3.5" />
                        {savingBackupId === String(photo._id) ? "Opening..." : "Save Backup"}
                      </button>
                    ) : null}
                    {confirmAction === `removePhoto:${photo._id}` ? (
                      <div className="animate-slide-up flex gap-1">
                        <button
                          className="min-h-[36px] flex-1 rounded-lg bg-rose-600 px-2 text-[11px] font-bold text-white transition hover:bg-rose-700 disabled:opacity-60"
                          disabled={removingPhotoId === photo._id}
                          onClick={() => {
                            setConfirmAction(null);
                            void onRemovePhoto({
                              _id: String(photo._id),
                              isPendingUpload: photo.isPendingUpload,
                            });
                          }}
                          type="button"
                        >
                          {removingPhotoId === photo._id ? "Removing..." : "Confirm"}
                        </button>
                        <button
                          className="min-h-[36px] flex-1 rounded-lg bg-slate-100 px-2 text-[11px] font-bold text-slate-700 transition hover:bg-slate-200"
                          onClick={() => setConfirmAction(null)}
                          type="button"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-bold text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                        disabled={inspectionStatus === "COMPLETED" || removingPhotoId === photo._id}
                        onClick={() => setConfirmAction(`removePhoto:${photo._id}`)}
                        type="button"
                      >
                        <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                        {removingPhotoId === photo._id ? "Removing..." : "Remove Photo"}
                      </button>
                    )}
                  </div>
                </figure>
              );
            })}
            {Array.from({ length: savingPhotoCount }).map((_, index) => (
              <figure
                key={`saving-${index}`}
                aria-label="Photo saving to phone"
                className="flex flex-col rounded-xl bg-white/95 p-1.5 pb-2 shadow-lg shadow-black/40"
              >
                <div className="skeleton relative aspect-square overflow-hidden rounded-md">
                  <span className="absolute bottom-1.5 left-1.5">
                    <PhotoStatusBadge state="saving" />
                  </span>
                </div>
                <figcaption className="mt-1.5 px-0.5 text-[11px] font-semibold text-slate-400">Developing…</figcaption>
              </figure>
            ))}
          </div>
        )}
        <style>{`@media (prefers-reduced-motion: no-preference) { @keyframes dz-check-pop { 0% { transform: scale(0.3); opacity: 0; } 60% { transform: scale(1.18); opacity: 1; } 100% { transform: scale(1); opacity: 1; } } }`}</style>
      </div>

      {/* ── Step 3A: notes ── */}
      <div
        className={`rounded-2xl border transition ${
          notesExpanded ? "border-border bg-slate-50 p-3" : "border-border/80 bg-white px-3 py-2"
        }`}
      >
        <button
          aria-expanded={notesExpanded}
          className="flex min-h-[40px] w-full items-center justify-between gap-3 text-left"
          onClick={() => setNotesExpanded((current) => !current)}
          type="button"
        >
          <div className="flex items-center gap-2">
            <StickyNote aria-hidden="true" className="h-4 w-4 text-slate-400" />
            <h3 className="font-bold">Step 3A: Room Notes</h3>
            <span className="text-xs font-medium text-slate-400">optional</span>
          </div>
          {notesExpanded ? (
            <ChevronUp className="h-4 w-4 text-slate-500" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-500" />
          )}
        </button>
        {notesExpanded ? (
          <div className="animate-slide-up mt-3 space-y-3">
            <textarea
              className="input min-h-20"
              disabled={inspectionStatus === "COMPLETED"}
              onChange={(event) => setRoomNotes(event.target.value)}
              placeholder="Add optional room notes"
              value={roomNotes}
            />
            <div className="flex justify-end">
              <button
                className="field-button secondary px-4"
                disabled={inspectionStatus === "COMPLETED" || savingNotes}
                onClick={() => void onSaveNotes()}
                type="button"
              >
                {savingNotes ? "Saving..." : "Save Notes"}
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* ── Step 3B: finish ── */}
      <div
        className={`rounded-2xl border p-4 transition ${
          canCompleteRoom
            ? "border-emerald-300 bg-linear-to-b from-emerald-50 to-white shadow-[0_0_0_3px_rgba(16,185,129,0.10)]"
            : "border-border bg-white"
        }`}
      >
        <div className="mb-3">
          <h3 className="font-bold">Step 3B: Finish room</h3>
          <p className="text-sm text-slate-600">
            A room can only be completed when every task is checked and the photo minimum is met.
          </p>
        </div>
        <ul className="mb-3 space-y-1.5 text-sm">
          <RequirementRow
            done={roomTasksComplete}
            label={
              roomTasksComplete
                ? "All tasks checked"
                : "Finish all tasks before completing this room."
            }
            value={`${completedTaskCount}/${room.taskResults.length}`}
          />
          <RequirementRow
            done={roomHasEnoughPhotos}
            label={
              roomHasEnoughPhotos
                ? "Photo minimum met"
                : `Upload at least ${room.requiredPhotoMin} photo(s) for this room before completing it.`
            }
            value={`${effectivePhotoCount}/${room.requiredPhotoMin}`}
          />
          {savingPhotoCount > 0 || unsavedPhotoCount > 0 ? (
            <RequirementRow
              done={false}
              label={
                unsavedPhotoCount > 0
                  ? "Retry unsaved photos above first"
                  : "Waiting for photos to save on this phone…"
              }
            />
          ) : null}
        </ul>
        {confirmAction === "completeRoom" ? (
          <div className="animate-slide-up flex gap-2">
            <button
              className="min-h-[48px] flex-1 rounded-2xl bg-emerald-600 px-4 font-extrabold text-white shadow-md shadow-emerald-600/25 transition hover:bg-emerald-700 motion-safe:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              disabled={!canCompleteRoom || completingRoomId === room._id}
              onClick={() => {
                setConfirmAction(null);
                void onCompleteRoom();
              }}
              type="button"
            >
              {completingRoomId === room._id ? "Completing..." : "Mark Room Complete"}
            </button>
            <button
              className="field-button ghost flex-1 px-4"
              onClick={() => setConfirmAction(null)}
              type="button"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            className={`flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl px-5 font-extrabold transition duration-150 motion-safe:active:scale-[0.98] disabled:cursor-not-allowed ${
              canCompleteRoom
                ? "bg-linear-to-r from-emerald-500 to-emerald-600 text-white shadow-lg shadow-emerald-600/25 hover:from-emerald-600 hover:to-emerald-700"
                : room.status === "COMPLETED"
                  ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                  : "bg-slate-100 text-slate-400"
            }`}
            disabled={!canCompleteRoom || completingRoomId === room._id}
            onClick={() => setConfirmAction("completeRoom")}
            type="button"
          >
            {canCompleteRoom ? <Sparkles aria-hidden="true" className="h-4 w-4" /> : null}
            {completingRoomId === room._id
              ? "Completing Room..."
              : room.status === "COMPLETED"
                ? "Room Completed"
                : "Mark Room Complete"}
          </button>
        )}
      </div>
    </div>
  );
}

function RequirementRow({ done, label, value }: { done: boolean; label: string; value?: string }) {
  return (
    <li
      className={`flex items-center gap-2 rounded-xl px-3 py-2 ${
        done ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"
      }`}
    >
      {done ? (
        <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
          <Check aria-hidden="true" className="h-3 w-3" strokeWidth={3.5} />
        </span>
      ) : (
        <Circle aria-hidden="true" className="h-5 w-5 flex-shrink-0 text-amber-400" />
      )}
      <span className="min-w-0 flex-1 font-semibold">{label}</span>
      {value ? <span className="flex-shrink-0 text-xs font-extrabold tabular-nums">{value}</span> : null}
    </li>
  );
}
