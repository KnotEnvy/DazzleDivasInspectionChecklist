import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Download, LoaderCircle, Smartphone, Trash2, TriangleAlert } from "lucide-react";
import toast from "react-hot-toast";
import type { PhotoKind, RoomPhotoItem } from "@/editions/shared/types";
import { readPhotoBlobFromVault } from "@/lib/offlinePhotoVault";
import { hasNativeCamera, sharePhotoNative } from "@/lib/nativeBridge";

export const PHOTO_KIND_OPTIONS: ReadonlyArray<{ value: PhotoKind; label: string }> = [
  { value: "AFTER", label: "After" },
  { value: "BEFORE", label: "Before" },
  { value: "ISSUE", label: "Issue" },
  { value: "GENERAL", label: "General" },
];

export type PhotoSyncState = "conflict" | "syncing" | "saved-on-phone" | "confirmed";

export function detectAndroidDevice() {
  if (typeof navigator === "undefined") {
    return false;
  }
  const navWithUAData = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  return (
    /Android/i.test(navigator.userAgent) ||
    /Android/i.test(navWithUAData.userAgentData?.platform ?? "")
  );
}

export function getPhotoSyncState(
  photo: { isPendingUpload?: boolean; hasConflict?: boolean },
  isOnline: boolean
): PhotoSyncState {
  if (photo.hasConflict) return "conflict";
  if (photo.isPendingUpload) return isOnline ? "syncing" : "saved-on-phone";
  return "confirmed";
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

export async function saveLocalPhotoBackup(photo: {
  _id?: string;
  localPhotoId?: string;
  blob?: Blob;
  fileName: string;
  mimeType: string;
}) {
  let blob = photo.blob && photo.blob.size > 0 ? photo.blob : null;
  if (!blob) {
    const vaultId = photo.localPhotoId ?? (photo._id?.startsWith("local-photo:") ? photo._id : undefined);
    if (vaultId) {
      blob = await readPhotoBlobFromVault(vaultId);
    }
  }
  if (!blob) {
    throw new Error("Local photo backup is unavailable right now");
  }

  if (await sharePhotoNative({ blob, fileName: photo.fileName })) {
    return "shared" as const;
  }

  const file = new File([blob], photo.fileName, {
    type: photo.mimeType || blob.type || "application/octet-stream",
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
        return "shared" as const;
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        return "cancelled" as const;
      }
      throw error;
    }
  }

  triggerBlobDownload(blob, photo.fileName);
  return "downloaded" as const;
}

export function handleFileLabelKeyActivate(
  event: KeyboardEvent<HTMLLabelElement>,
  disabled?: boolean
) {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  if (!disabled) {
    document.getElementById(event.currentTarget.htmlFor)?.click();
  }
}

export function usePhotoInputIds() {
  const baseId = useId();
  return {
    cameraInputId: `${baseId}-cam`,
    galleryInputId: `${baseId}-gal`,
    prefersAndroidCamera: detectAndroidDevice(),
    useNativeCamera: hasNativeCamera(),
  };
}

export function PendingBlobImage({
  blob,
  localPhotoId,
  alt,
  previewKey,
  className = "h-full w-full object-cover",
}: {
  blob?: Blob;
  localPhotoId?: string;
  alt: string;
  previewKey: string;
  className?: string;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const blobRef = useRef(blob);
  blobRef.current = blob;
  const hasBlob = Boolean(blob && blob.size > 0);
  const vaultKey =
    localPhotoId ?? (previewKey.startsWith("local-photo:") ? previewKey : undefined);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;

    const mountBlob = (target: Blob | null) => {
      if (cancelled) return;
      if (!target || target.size === 0) {
        setPreviewUrl(null);
        return;
      }
      objectUrl = URL.createObjectURL(target);
      setPreviewUrl(objectUrl);
    };

    const currentBlob = blobRef.current;
    if (currentBlob && currentBlob.size > 0) {
      mountBlob(currentBlob);
    } else if (vaultKey) {
      void readPhotoBlobFromVault(vaultKey).then((vaultBlob) => mountBlob(vaultBlob));
    } else {
      setPreviewUrl(null);
    }

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [previewKey, hasBlob, vaultKey]);

  if (!previewUrl) {
    return (
      <div className="flex h-full min-h-28 w-full items-center justify-center bg-slate-100 p-2 text-center text-xs font-semibold text-slate-500">
        Preview unavailable
      </div>
    );
  }

  return <img alt={alt} className={className} decoding="async" loading="lazy" src={previewUrl} />;
}

export function PhotoSyncBadge({ state }: { state: PhotoSyncState | "saving" }) {
  const base =
    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold shadow-sm backdrop-blur-sm";
  switch (state) {
    case "saving":
      return (
        <span className={`${base} bg-white/95 text-brand-700`} role="status">
          <LoaderCircle aria-hidden className="h-3 w-3 motion-safe:animate-spin" />
          Saving…
        </span>
      );
    case "saved-on-phone":
      return (
        <span className={`${base} bg-amber-400/95 text-amber-950`}>
          <Smartphone aria-hidden className="h-3 w-3" />
          Saved on phone
        </span>
      );
    case "syncing":
      return (
        <span className={`${base} bg-sky-500/95 text-white`}>
          <LoaderCircle aria-hidden className="h-3 w-3 motion-safe:animate-spin" />
          Syncing…
        </span>
      );
    case "conflict":
      return (
        <span className={`${base} bg-rose-600/95 text-white`}>
          <TriangleAlert aria-hidden className="h-3 w-3" />
          Needs review
        </span>
      );
    case "confirmed":
      return <span className={`${base} bg-emerald-500/95 text-white`}>Confirmed ✓</span>;
  }
}

export function PhotoProofCard({
  photo,
  isOnline,
  isLocked,
  isRemoving,
  onRemove,
  variant = "sleek",
}: {
  photo: RoomPhotoItem;
  isOnline: boolean;
  isLocked: boolean;
  isRemoving: boolean;
  onRemove: (photo: { _id: string; isPendingUpload?: boolean }) => Promise<void>;
  variant?: "sleek" | "polaroid" | "compact";
}) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [savingBackup, setSavingBackup] = useState(false);
  const state = getPhotoSyncState(photo, isOnline);

  async function handleBackup() {
    setSavingBackup(true);
    try {
      const result = await saveLocalPhotoBackup(photo);
      if (result === "shared") {
        toast.success(`Opened save options for ${photo.fileName}`);
      } else if (result === "downloaded") {
        toast.success(`Downloaded backup copy of ${photo.fileName}`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save backup photo");
    } finally {
      setSavingBackup(false);
    }
  }

  return (
    <figure
      className={`group relative flex flex-col overflow-hidden transition ${
        variant === "polaroid"
          ? "rounded-2xl bg-white p-1.5 pb-2.5 text-slate-900 shadow-lg ring-1 ring-slate-200"
          : variant === "compact"
            ? "rounded-xl border border-slate-200 bg-white p-1"
            : "rounded-2xl border border-slate-200/90 bg-white p-1.5 shadow-sm"
      } ${state === "conflict" ? "ring-2 ring-rose-400" : ""}`}
    >
      <div className="relative aspect-square overflow-hidden rounded-xl bg-slate-100">
        {photo.url ? (
          <img
            alt={photo.fileName}
            className="h-full w-full object-cover"
            crossOrigin="anonymous"
            decoding="async"
            loading="lazy"
            src={photo.url}
          />
        ) : photo.blob || photo.isPendingUpload ? (
          <PendingBlobImage
            alt={photo.fileName}
            blob={photo.blob}
            localPhotoId={String(photo._id)}
            previewKey={String(photo._id)}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center p-2 text-center text-xs font-semibold text-slate-500">
            {photo.hasConflict
              ? "Sync needs review"
              : photo.isPendingUpload
                ? "Queued on device"
                : "Preview unavailable"}
          </div>
        )}

        <span
          className={`absolute left-1.5 top-1.5 rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-white ${
            photo.kind === "ISSUE" ? "bg-rose-600/90" : "bg-slate-900/70"
          }`}
        >
          {photo.kind ?? "AFTER"}
        </span>
        <span className="absolute bottom-1.5 left-1.5">
          <PhotoSyncBadge state={state} />
        </span>
      </div>

      {variant !== "compact" ? (
        <figcaption className="mt-1.5 truncate px-1 text-[11px] font-semibold text-slate-600">
          {photo.fileName}
        </figcaption>
      ) : null}

      {!isLocked ? (
        <div className="mt-1.5 flex flex-col gap-1">
          {photo.blob || photo.isPendingUpload ? (
            <button
              className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg bg-slate-100 px-2 text-[11px] font-bold text-slate-700 transition hover:bg-slate-200 disabled:opacity-60"
              disabled={savingBackup}
              onClick={() => void handleBackup()}
              type="button"
            >
              <Download aria-hidden className="h-3 w-3" />
              {savingBackup ? "Opening..." : "Backup"}
            </button>
          ) : null}

          {confirmRemove ? (
            <div className="flex gap-1">
              <button
                className="min-h-[34px] flex-1 rounded-lg bg-rose-600 px-2 text-[11px] font-bold text-white hover:bg-rose-700 disabled:opacity-60"
                disabled={isRemoving}
                onClick={() => {
                  setConfirmRemove(false);
                  void onRemove({ _id: String(photo._id), isPendingUpload: photo.isPendingUpload });
                }}
                type="button"
              >
                {isRemoving ? "..." : "Remove"}
              </button>
              <button
                className="min-h-[34px] flex-1 rounded-lg bg-slate-100 px-2 text-[11px] font-bold text-slate-700 hover:bg-slate-200"
                onClick={() => setConfirmRemove(false)}
                type="button"
              >
                Keep
              </button>
            </div>
          ) : (
            <button
              className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-bold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
              disabled={isRemoving}
              onClick={() => setConfirmRemove(true)}
              type="button"
            >
              <Trash2 aria-hidden className="h-3 w-3" />
              Remove
            </button>
          )}
        </div>
      ) : null}
    </figure>
  );
}
