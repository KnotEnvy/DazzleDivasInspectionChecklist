import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useParams } from "react-router-dom";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import {
  CalendarCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  ImageOff,
  Images,
  Layers3,
  LinkIcon,
  MapPin,
  TriangleAlert,
  WifiOff,
  X,
} from "lucide-react";
import { SectionErrorBoundary } from "@/components/SectionErrorBoundary";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";

type PhotoKind = "BEFORE" | "AFTER" | "ISSUE" | "GENERAL";

type SharedPhoto = {
  url: string | null;
  kind: PhotoKind;
  capturedAt: number;
};

type SharedRoom = {
  name: string;
  tasksCompleted: number;
  tasksTotal: number;
  photos: SharedPhoto[];
  issues: Array<{ task: string; details: string | null }>;
};

/** Mirrors `buildSharedProofReport` in the backend: the full public payload. */
type SharedProofReport = {
  propertyName: string;
  propertyAddress: string | null;
  propertyTimeZone: string | null;
  checklistType: "CLEANING" | "INSPECTION";
  checklistLabel: string;
  completedAt: number;
  expiresAt: number | null;
  photoRetentionDays: number;
  photosExpired: boolean;
  totals: {
    rooms: number;
    photos: number;
    tasksCompleted: number;
    tasksTotal: number;
    issues: number;
  };
  rooms: SharedRoom[];
};

type ViewerPhoto = {
  key: string;
  url: string;
  roomName: string;
  kind: PhotoKind;
  capturedAt: number;
};

const KIND_LABELS: Record<PhotoKind, string> = {
  BEFORE: "Before",
  AFTER: "After",
  ISSUE: "Issue",
  GENERAL: "Photo",
};

const KIND_BADGE_CLASS: Record<PhotoKind, string> = {
  BEFORE: "bg-slate-900/75 text-white",
  AFTER: "bg-emerald-600/90 text-white",
  ISSUE: "bg-rose-600/90 text-white",
  GENERAL: "",
};

function formatDateTime(value: number, timeZone: string | null) {
  const options: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  };

  if (timeZone) {
    try {
      return new Intl.DateTimeFormat(undefined, { ...options, timeZone }).format(value);
    } catch {
      // Unknown zone name: fall back to the viewer's own time zone.
    }
  }

  return new Intl.DateTimeFormat(undefined, options).format(value);
}

function formatDate(value: number) {
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(value);
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** Keeps a private, tokenized page out of search results and referrer headers. */
function usePrivatePageHead(title: string) {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = title;

    const tags = [
      ["robots", "noindex, nofollow"],
      ["referrer", "no-referrer"],
    ].map(([name, content]) => {
      const tag = document.createElement("meta");
      tag.name = name!;
      tag.content = content!;
      document.head.appendChild(tag);
      return tag;
    });

    return () => {
      document.title = previousTitle;
      for (const tag of tags) {
        tag.remove();
      }
    };
  }, [title]);
}

export function SharedProofReportPage() {
  const { token } = useParams<{ token: string }>();

  return (
    <div className="min-h-[100dvh] bg-[linear-gradient(180deg,#fdf2f8_0%,#ffffff_38%,#f8fafc_100%)] text-slate-900">
      <div className="mx-auto w-full max-w-4xl pb-[max(2rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(1.25rem,env(safe-area-inset-top))] sm:pt-8">
        <header className="flex items-center gap-3">
          <img
            alt=""
            className="h-11 w-11 shrink-0 object-contain"
            height={44}
            src="/pink-dazzleLogo.WEBP"
            width={44}
          />
          <div className="min-w-0">
            <p className="font-display text-base font-extrabold leading-tight text-slate-900">
              Dazzle Divas Cleaning
            </p>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-brand-700">
              Completion &amp; Photo Report
            </p>
          </div>
        </header>

        <main className="mt-5">
          {/* A failed lookup reads the same as a dead link: nothing to tell them apart. */}
          <SectionErrorBoundary fallback={<UnavailableNotice />}>
            <ReportLoader token={token} />
          </SectionErrorBoundary>
        </main>

        <footer className="mt-8 border-t border-slate-200 pt-4 text-center text-xs text-slate-500">
          <p>
            Prepared by{" "}
            <a
              className="font-bold text-brand-700 underline-offset-2 hover:underline"
              href="https://www.dazzledivascleaning.com"
              rel="noopener noreferrer"
              target="_blank"
            >
              Dazzle Divas Cleaning
            </a>
          </p>
        </footer>
      </div>
    </div>
  );
}

function ReportLoader({ token }: { token: string | undefined }) {
  const isOnline = useNetworkStatus();
  const report = useQuery(
    api.proofReports.getSharedProofReport,
    token ? { token } : "skip"
  ) as SharedProofReport | null | undefined;

  usePrivatePageHead(
    report ? `${report.propertyName} · Completion Report` : "Completion Report · Dazzle Divas"
  );

  if (!token || report === null) {
    return <UnavailableNotice />;
  }
  if (report === undefined) {
    return <LoadingReport isOnline={isOnline} />;
  }
  return <ReportBody report={report} />;
}

function LoadingReport({ isOnline }: { isOnline: boolean }) {
  return (
    <div aria-busy="true" className="space-y-4">
      <p className="sr-only" role="status">
        Loading report
      </p>
      {!isOnline ? (
        <p className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm font-semibold text-amber-900">
          <WifiOff className="h-4 w-4 shrink-0" />
          You&apos;re offline. The report will load when your connection is back.
        </p>
      ) : null}
      <div className="skeleton h-40 rounded-3xl" />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="skeleton h-20 rounded-2xl" />
        <div className="skeleton h-20 rounded-2xl" />
        <div className="skeleton h-20 rounded-2xl" />
        <div className="skeleton h-20 rounded-2xl" />
      </div>
      <div className="skeleton h-64 rounded-3xl" />
    </div>
  );
}

function UnavailableNotice() {
  return (
    <section className="mx-auto mt-8 max-w-md rounded-3xl border border-border bg-white p-6 text-center shadow-2xs sm:mt-14">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
        <LinkIcon className="h-6 w-6" />
      </div>
      <h1 className="mt-4 font-display text-xl font-extrabold text-slate-900">
        This report link isn&apos;t available
      </h1>
      <p className="mt-2 text-sm text-slate-600">
        The link may have expired or been turned off. Ask Dazzle Divas Cleaning to send you a new
        one.
      </p>
    </section>
  );
}

function ReportBody({ report }: { report: SharedProofReport }) {
  const [brokenPhotoKeys, setBrokenPhotoKeys] = useState<Record<string, true>>({});
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const viewerPhotos = useMemo(() => {
    const photos: ViewerPhoto[] = [];
    report.rooms.forEach((room, roomIndex) => {
      room.photos.forEach((photo, photoIndex) => {
        const key = `${roomIndex}-${photoIndex}`;
        if (photo.url && !brokenPhotoKeys[key]) {
          photos.push({
            key,
            url: photo.url,
            roomName: room.name,
            kind: photo.kind,
            capturedAt: photo.capturedAt,
          });
        }
      });
    });
    return photos;
  }, [brokenPhotoKeys, report.rooms]);

  const viewerIndexByKey = useMemo(
    () => new Map(viewerPhotos.map((photo, index) => [photo.key, index])),
    [viewerPhotos]
  );

  const flaggedIssues = useMemo(
    () =>
      report.rooms.flatMap((room, roomIndex) =>
        room.issues.map((issue, issueIndex) => ({
          key: `${roomIndex}-${issueIndex}`,
          roomName: room.name,
          task: issue.task,
          details: issue.details,
        }))
      ),
    [report.rooms]
  );

  const markBroken = useCallback((key: string) => {
    setBrokenPhotoKeys((current) => (current[key] ? current : { ...current, [key]: true }));
  }, []);

  const closeViewer = useCallback(() => setViewerIndex(null), []);
  const activePhoto = viewerIndex !== null ? viewerPhotos[viewerIndex] ?? null : null;

  return (
    <div className="animate-fade-in space-y-4">
      <section className="overflow-hidden rounded-3xl border border-border bg-white shadow-2xs">
        <div className="bg-[linear-gradient(135deg,#ffffff_0%,#fdf2f8_55%,#ecfeff_100%)] p-4 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="pill-badge">{report.checklistLabel}</span>
            <span className="pill-badge success">Completed</span>
          </div>
          <h1 className="mt-2 break-words font-display text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            {report.propertyName}
          </h1>
          <div className="mt-2 space-y-1.5 text-sm text-slate-600">
            {report.propertyAddress ? (
              <p className="flex items-start gap-1.5 break-words">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <span className="min-w-0">{report.propertyAddress}</span>
              </p>
            ) : null}
            <p className="flex items-start gap-1.5">
              <CalendarCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <span className="min-w-0">
                Completed{" "}
                <time
                  className="font-bold text-slate-900"
                  dateTime={new Date(report.completedAt).toISOString()}
                >
                  {formatDateTime(report.completedAt, report.propertyTimeZone)}
                </time>
              </span>
            </p>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <SummaryTile
              icon={<Layers3 className="h-4 w-4" />}
              label="Rooms"
              value={String(report.totals.rooms)}
            />
            <SummaryTile
              icon={<Images className="h-4 w-4" />}
              label="Photos"
              value={String(report.totals.photos)}
            />
            <SummaryTile
              icon={<ClipboardList className="h-4 w-4" />}
              label="Tasks done"
              value={`${report.totals.tasksCompleted}/${report.totals.tasksTotal}`}
            />
            <SummaryTile
              alert={report.totals.issues > 0}
              icon={<TriangleAlert className="h-4 w-4" />}
              label="Flagged"
              value={String(report.totals.issues)}
            />
          </div>
        </div>
      </section>

      {flaggedIssues.length > 0 ? (
        <section className="rounded-3xl border border-rose-200 bg-rose-50/70 p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-display text-base font-extrabold text-rose-950">
            <TriangleAlert className="h-5 w-5 shrink-0 text-rose-600" />
            {plural(flaggedIssues.length, "item")} flagged for follow-up
          </h2>
          <ul className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {flaggedIssues.map((issue) => (
              <li
                className="min-w-0 rounded-2xl border border-rose-200 bg-white p-3.5 shadow-2xs"
                key={issue.key}
              >
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700">
                  {issue.roomName}
                </p>
                <p className="mt-0.5 break-words font-bold text-rose-950">{issue.task}</p>
                {issue.details ? (
                  <p className="mt-1.5 whitespace-pre-line break-words rounded-xl bg-rose-50 px-2.5 py-1.5 text-sm text-rose-900">
                    {issue.details}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm font-semibold text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          No issues were flagged during this visit.
        </p>
      )}

      {report.photosExpired ? (
        <p className="flex items-start gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-slate-700">
          <ImageOff className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
          Photos are kept for {report.photoRetentionDays} days after a visit, so the photos for this
          one are no longer available.
        </p>
      ) : null}

      {report.rooms.map((room, roomIndex) => (
        <section
          className="rounded-3xl border border-border bg-white p-4 shadow-2xs sm:p-5"
          key={`${roomIndex}-${room.name}`}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 className="min-w-0 break-words font-display text-lg font-extrabold tracking-tight text-slate-900">
              {room.name}
            </h2>
            <p className="text-xs font-semibold text-slate-500">
              {room.tasksTotal > 0
                ? `${room.tasksCompleted}/${room.tasksTotal} tasks done · `
                : ""}
              {plural(room.photos.length, "photo")}
            </p>
          </div>

          {room.photos.length > 0 ? (
            <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
              {room.photos.map((photo, photoIndex) => {
                const key = `${roomIndex}-${photoIndex}`;
                const index = viewerIndexByKey.get(key);

                return (
                  <li className="min-w-0" key={key}>
                    {photo.url && index !== undefined ? (
                      <button
                        aria-label={`Open ${room.name} ${KIND_LABELS[photo.kind].toLowerCase()} ${photoIndex + 1} of ${room.photos.length}`}
                        className="group relative block aspect-square w-full overflow-hidden rounded-2xl border border-border bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
                        onClick={() => setViewerIndex(index)}
                        type="button"
                      >
                        <img
                          alt={`${room.name} ${KIND_LABELS[photo.kind].toLowerCase()} ${photoIndex + 1}`}
                          className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.03]"
                          decoding="async"
                          loading="lazy"
                          onError={() => markBroken(key)}
                          referrerPolicy="no-referrer"
                          src={photo.url}
                        />
                        {photo.kind !== "GENERAL" ? (
                          <span
                            className={`absolute left-1.5 top-1.5 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${KIND_BADGE_CLASS[photo.kind]}`}
                          >
                            {KIND_LABELS[photo.kind]}
                          </span>
                        ) : null}
                      </button>
                    ) : (
                      <div className="flex aspect-square w-full flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-2 text-center text-xs font-semibold text-slate-500">
                        <ImageOff className="h-5 w-5 text-slate-400" />
                        Photo no longer available
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-slate-500">
              {report.photosExpired
                ? "Photos no longer available."
                : "No photos were taken in this room."}
            </p>
          )}
        </section>
      ))}

      {report.rooms.length === 0 ? (
        <p className="rounded-2xl border border-border bg-white px-3.5 py-3 text-sm text-slate-600">
          No room details were recorded for this visit.
        </p>
      ) : null}

      {report.expiresAt ? (
        <p className="text-center text-xs text-slate-500">
          This link works until {formatDate(report.expiresAt)}.
        </p>
      ) : null}

      {activePhoto && viewerIndex !== null ? (
        <PhotoViewer
          index={viewerIndex}
          onClose={closeViewer}
          onNavigate={setViewerIndex}
          photo={activePhoto}
          timeZone={report.propertyTimeZone}
          total={viewerPhotos.length}
        />
      ) : null}
    </div>
  );
}

function SummaryTile({
  icon,
  label,
  value,
  alert = false,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  alert?: boolean;
}) {
  return (
    <div
      className={`min-w-0 rounded-2xl border p-3 shadow-2xs ${
        alert ? "border-rose-200 bg-rose-50 text-rose-700" : "border-border bg-white text-slate-600"
      }`}
    >
      <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider">
        <span className="shrink-0">{icon}</span>
        <span className="min-w-0 truncate">{label}</span>
      </p>
      <p className="mt-1 text-xl font-black tabular-nums text-slate-900">{value}</p>
    </div>
  );
}

function PhotoViewer({
  photo,
  index,
  total,
  timeZone,
  onClose,
  onNavigate,
}: {
  photo: ViewerPhoto;
  index: number;
  total: number;
  timeZone: string | null;
  onClose: () => void;
  onNavigate: (index: number) => void;
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const hasPrev = index > 0;
  const hasNext = index < total - 1;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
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
      aria-label={`${photo.roomName} photo ${index + 1} of ${total}`}
      aria-modal="true"
      className="animate-fade-in fixed inset-0 z-[60] flex h-[100dvh] flex-col bg-slate-950/95 text-white"
      role="dialog"
    >
      <div className="flex items-center justify-between gap-3 pb-3 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold">
            {photo.roomName}
            {photo.kind !== "GENERAL" ? ` · ${KIND_LABELS[photo.kind]}` : ""}
          </p>
          <p className="truncate text-xs tabular-nums text-slate-400">
            {index + 1} of {total} · {formatDateTime(photo.capturedAt, timeZone)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <a
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/10 px-3 text-xs font-bold transition hover:bg-white/20"
            href={photo.url}
            rel="noopener noreferrer"
            target="_blank"
          >
            <ExternalLink className="h-4 w-4 shrink-0" />
            Full size
          </a>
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
        className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <img
          alt={`${photo.roomName} photo ${index + 1}`}
          className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
          key={photo.key}
          referrerPolicy="no-referrer"
          src={photo.url}
        />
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
    </div>,
    document.body
  );
}
