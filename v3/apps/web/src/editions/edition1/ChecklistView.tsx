import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { Id } from "convex/_generated/dataModel";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Flag,
  ImagePlus,
  LoaderCircle,
  NotebookPen,
  PartyPopper,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import {
  ChecklistCelebrationModal,
  ChecklistSyncFooter,
  CompletedAdminReviewView,
  UnstartedStopBanner,
} from "@/editions/shared/ChecklistCommonBlocks";
import {
  PHOTO_KIND_OPTIONS,
  PhotoProofCard,
  handleFileLabelKeyActivate,
  usePhotoInputIds,
} from "@/editions/shared/PhotoCapturePrimitives";
import {
  computeRoomPercent,
  getMomentumHeadline,
  useInspectionController,
} from "@/editions/shared/useInspectionController";
import type { CelebrationSignal, RoomDetailView, RoomTaskItem } from "@/editions/shared/types";

type Controller = ReturnType<typeof useInspectionController>;

/** Shows the latest celebration message briefly, then lets the butterfly go quiet again. */
function useTransientWhisper(signal: CelebrationSignal | null, ms = 2600) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    if (!signal) return;
    setText(signal.message);
    const id = window.setTimeout(() => setText(null), ms);
    return () => window.clearTimeout(id);
  }, [signal?.seq, ms]); // eslint-disable-line react-hooks/exhaustive-deps
  return text;
}

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/* ───────────────────────── Sticky HUD + room step bar ───────────────────────── */

function RoomDeckHud({ controller }: { controller: Controller }) {
  const view = controller.inspectionView!;
  const whisper = useTransientWhisper(controller.celebration);
  const pillRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const rooms = controller.rooms;
  const index = controller.selectedRoomIndex;
  const onFinalize = controller.selectedRoomId === null;
  const percent = controller.totals.percent;

  useEffect(() => {
    const key = controller.selectedRoomId ?? "__finalize";
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    pillRefs.current[key]?.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth",
      block: "nearest",
      inline: "center",
    });
  }, [controller.selectedRoomId]);

  function goPrev() {
    if (onFinalize) {
      const last = rooms[rooms.length - 1];
      if (last) controller.setSelectedRoomId(last._id);
      return;
    }
    if (index > 0) controller.setSelectedRoomId(rooms[index - 1]!._id);
  }

  function goNext() {
    if (onFinalize) return;
    if (index >= 0 && index < rooms.length - 1) {
      controller.setSelectedRoomId(rooms[index + 1]!._id);
    } else {
      controller.setSelectedRoomId(null);
    }
  }

  return (
    <div className="sticky top-[max(0.5rem,env(safe-area-inset-top))] z-30 min-w-0 rounded-3xl border border-white/80 bg-white/95 p-2.5 shadow-lift ring-1 ring-brand-100 backdrop-blur sm:p-3">
      <div className="flex items-center gap-2.5">
        <DazzleButterfly
          celebrateKey={controller.celebration?.seq}
          interactive
          mood={percent >= 100 ? "celebrate" : "guiding"}
          size="sm"
          whisper={whisper}
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[10px] font-extrabold uppercase tracking-[0.18em] text-brand-700">
            {view.type === "INSPECTION" ? "Inspection" : "Cleaning"} · {controller.totals.completedRooms}/
            {controller.totals.rooms} rooms
          </p>
          <h1 className="truncate font-display text-base font-extrabold text-slate-900 sm:text-lg">
            {view.propertyName}
          </h1>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-sm font-extrabold tabular-nums ${
            percent >= 100 ? "bg-emerald-500 text-white" : "bg-brand-50 text-brand-800 ring-1 ring-brand-200"
          }`}
        >
          {percent}%
        </span>
      </div>

      <div
        aria-label={`Checklist ${percent}% complete`}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={percent}
        className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"
        role="progressbar"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-700 ease-spring ${
            percent >= 100
              ? "bg-[linear-gradient(90deg,#10b981,#34d399)]"
              : "bg-[linear-gradient(90deg,#ec4899,#db2777,#06b6d4)]"
          }`}
          style={{ width: `${percent}%` }}
        />
      </div>

      {rooms.length > 0 ? (
        <div className="mt-2.5 flex min-w-0 items-center gap-1.5">
          <button
            aria-label="Previous room"
            className="press-tactile focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 disabled:opacity-40"
            disabled={!onFinalize && index <= 0}
            onClick={goPrev}
            type="button"
          >
            <ChevronLeft aria-hidden className="h-5 w-5" />
          </button>

          <div
            aria-label="Rooms"
            className="scrollbar-none flex min-w-0 flex-1 snap-x gap-1.5 overflow-x-auto overscroll-x-contain py-0.5"
            role="group"
          >
            {rooms.map((room, roomIndex) => {
              const selected = room._id === controller.selectedRoomId;
              const done = room.status === "COMPLETED";
              return (
                <button
                  key={room._id}
                  ref={(node) => {
                    pillRefs.current[room._id] = node;
                  }}
                  aria-pressed={selected}
                  className={`press-tactile focus-ring inline-flex min-h-[44px] max-w-[15rem] shrink-0 snap-center items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-sm font-extrabold transition ${
                    selected
                      ? "bg-[linear-gradient(135deg,#ec4899_0%,#be185d_100%)] text-white shadow-glow-brand"
                      : done
                        ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                        : "bg-white text-slate-700 ring-1 ring-slate-200"
                  }`}
                  onClick={() => controller.setSelectedRoomId(room._id)}
                  type="button"
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] tabular-nums ${
                      done
                        ? "bg-emerald-500 text-white"
                        : selected
                          ? "bg-white/25 text-white"
                          : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {done ? <Check aria-hidden className="h-3 w-3" strokeWidth={3.5} /> : roomIndex + 1}
                  </span>
                  <span className="min-w-0 truncate">{room.roomName}</span>
                  {!done && !selected && room.totalTasks > 0 ? (
                    <span className="shrink-0 text-[10px] font-bold text-slate-400">{computeRoomPercent(room)}%</span>
                  ) : null}
                </button>
              );
            })}
            <button
              ref={(node) => {
                pillRefs.current.__finalize = node;
              }}
              aria-pressed={onFinalize}
              className={`press-tactile focus-ring inline-flex min-h-[44px] shrink-0 snap-center items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-sm font-extrabold transition ${
                onFinalize
                  ? "bg-emerald-600 text-white shadow-glow-go"
                  : controller.roomsRemaining === 0
                    ? "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300"
                    : "bg-white text-slate-400 ring-1 ring-slate-200"
              }`}
              onClick={() => controller.setSelectedRoomId(null)}
              type="button"
            >
              <Sparkles aria-hidden className="h-4 w-4" />
              Finish
            </button>
          </div>

          <button
            aria-label={index === rooms.length - 1 ? "Go to finish" : "Next room"}
            className="press-tactile focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 disabled:opacity-40"
            disabled={onFinalize}
            onClick={goNext}
            type="button"
          >
            <ChevronRight aria-hidden className="h-5 w-5" />
          </button>
        </div>
      ) : null}
    </div>
  );
}

/* ───────────────────────── Task row ───────────────────────── */

function TaskButton({
  controller,
  task,
  locked,
}: {
  controller: Controller;
  task: RoomTaskItem;
  locked: boolean;
}) {
  const [issueOpen, setIssueOpen] = useState(false);
  const saving = controller.savingTaskId === task._id;
  const savingIssue = controller.savingIssueTaskId === task._id;
  const draft = controller.taskIssueDrafts[task._id] ?? "";

  return (
    <li>
      <div className="flex items-stretch gap-2">
        <button
          aria-pressed={task.completed}
          className={`press-tactile focus-ring group flex min-h-[64px] min-w-0 flex-1 items-center gap-3 rounded-2xl px-3 py-3 text-left sm:px-3.5 transition-all duration-300 ease-spring disabled:cursor-not-allowed ${
            task.completed
              ? "bg-emerald-50 ring-2 ring-emerald-400"
              : task.hasIssue
                ? "bg-white ring-2 ring-rose-300"
                : "bg-white shadow-soft ring-1 ring-slate-200 hover:ring-brand-300"
          }`}
          disabled={locked || saving}
          onClick={() => void controller.toggleTask(task._id, !task.completed)}
          type="button"
        >
          <span
            key={task.completed ? "on" : "off"}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors duration-300 ${
              task.completed
                ? "animate-pop bg-emerald-500 text-white shadow-glow-go"
                : "border-2 border-slate-300 bg-white text-transparent group-hover:border-brand-400"
            }`}
          >
            {saving ? (
              <LoaderCircle aria-hidden className="h-4 w-4 text-brand-500 motion-safe:animate-spin" />
            ) : (
              <Check aria-hidden className="h-5 w-5" strokeWidth={3.5} />
            )}
          </span>
          <span className="min-w-0 flex-1 leading-snug">
            <span
              className={`block break-words text-[15px] font-bold transition-colors duration-300 ${
                task.completed ? "text-emerald-900/70 line-through decoration-emerald-400 decoration-2" : "text-slate-900"
              }`}
            >
              {task.taskDescription}
            </span>
            {task.hasIssue && task.issueNotes ? (
              <span className="mt-0.5 flex items-start gap-1 break-words text-xs font-semibold not-italic text-rose-600">
                <Flag aria-hidden className="mt-0.5 h-3 w-3 shrink-0" />
                <span className="min-w-0">{task.issueNotes}</span>
              </span>
            ) : null}
          </span>
        </button>
        <button
          aria-expanded={issueOpen}
          aria-label={task.hasIssue ? "Edit flagged issue" : "Flag an issue on this task"}
          className={`press-tactile focus-ring flex min-h-[48px] w-12 shrink-0 items-center justify-center rounded-2xl transition ${
            task.hasIssue
              ? "bg-rose-600 text-white shadow-sm"
              : issueOpen
                ? "bg-rose-50 text-rose-600 ring-1 ring-rose-300"
                : "bg-slate-50 text-slate-400 ring-1 ring-slate-200 hover:text-rose-500"
          }`}
          disabled={locked}
          onClick={() => setIssueOpen((value) => !value)}
          type="button"
        >
          <Flag aria-hidden className="h-4 w-4" />
        </button>
      </div>

      {issueOpen && !locked ? (
        <div className="animate-fade-in mt-2 rounded-2xl border border-rose-200 bg-rose-50/70 p-3">
          <label className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-rose-700" htmlFor={`issue-${task._id}`}>
            What's wrong?
          </label>
          <textarea
            className="mt-1.5 w-full rounded-xl border border-rose-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-200"
            id={`issue-${task._id}`}
            onChange={(event) =>
              controller.setTaskIssueDrafts((drafts) => ({ ...drafts, [task._id]: event.target.value }))
            }
            placeholder="Broken lamp, stain on rug, missing towels…"
            rows={2}
            value={draft}
          />
          <div className="mt-2 flex gap-2">
            <button
              className="press-tactile focus-ring flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 text-sm font-extrabold text-white disabled:opacity-60"
              disabled={savingIssue}
              onClick={async () => {
                await controller.saveTaskIssue(task._id, true);
                setIssueOpen(false);
              }}
              type="button"
            >
              {savingIssue ? <LoaderCircle aria-hidden className="h-4 w-4 motion-safe:animate-spin" /> : <Flag aria-hidden className="h-4 w-4" />}
              {task.hasIssue ? "Update issue" : "Flag issue"}
            </button>
            {task.hasIssue ? (
              <button
                className="press-tactile focus-ring flex min-h-[48px] items-center justify-center rounded-xl bg-white px-4 text-sm font-extrabold text-slate-700 ring-1 ring-slate-200 disabled:opacity-60"
                disabled={savingIssue}
                onClick={async () => {
                  await controller.saveTaskIssue(task._id, false);
                  setIssueOpen(false);
                }}
                type="button"
              >
                Clear
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </li>
  );
}

/* ───────────────────────── Photo shutter + proof ───────────────────────── */

function ShutterStrip({ controller, room, locked }: { controller: Controller; room: RoomDetailView; locked: boolean }) {
  const { cameraInputId, galleryInputId, prefersAndroidCamera, useNativeCamera } = usePhotoInputIds();
  const count = controller.effectiveRoomPhotoCount;
  const min = room.requiredPhotoMin;
  const saving = controller.savingSelectedRoomPhotoCount;
  const met = count >= min;
  const captureDisabled = Boolean(controller.completingRoomId) || controller.completingInspection;

  return (
    <section aria-label="Room photos" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-slate-500">Photo proof</h3>
        <span className={`shrink-0 ${met ? "pill-badge success" : "pill-badge warn"}`}>
          {min > 0 ? `${Math.min(count, min)}/${min} required` : `${count} photo${count === 1 ? "" : "s"}`}
          {met && min > 0 ? <Check aria-hidden className="h-3 w-3" strokeWidth={3} /> : null}
        </span>
      </div>

      {min > 0 ? (
        <div aria-hidden className="flex gap-1">
          {Array.from({ length: min }, (_, idx) => (
            <span
              key={idx}
              className={`h-2 flex-1 rounded-full transition-colors duration-500 ${
                idx < count ? "bg-emerald-500" : idx < count + saving ? "bg-brand-300 motion-safe:animate-pulse" : "bg-slate-200"
              }`}
            />
          ))}
        </div>
      ) : null}

      {!locked ? (
        <>
          <div aria-label="Photo type" className="grid grid-cols-4 gap-1.5" role="group">
            {PHOTO_KIND_OPTIONS.map((option) => {
              const selected = controller.photoKind === option.value;
              return (
                <button
                  key={option.value}
                  aria-pressed={selected}
                  className={`press-tactile focus-ring min-h-[48px] min-w-0 break-words rounded-xl px-1 text-[13px] font-extrabold leading-tight transition sm:text-sm ${
                    selected
                      ? option.value === "ISSUE"
                        ? "bg-rose-600 text-white shadow-sm"
                        : "bg-slate-900 text-white shadow-sm"
                      : "bg-white text-slate-600 ring-1 ring-slate-200"
                  }`}
                  onClick={() => controller.setPhotoKind(option.value)}
                  type="button"
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="flex gap-2">
            {useNativeCamera ? (
              <>
                <button
                  className={`press-tactile focus-ring relative flex min-h-[68px] min-w-0 flex-1 items-center justify-center gap-2.5 overflow-hidden rounded-2xl bg-[linear-gradient(135deg,#0f172a_0%,#334155_100%)] px-3 text-center text-base font-extrabold leading-tight text-white shadow-lift sm:gap-3 sm:text-lg ${
                    captureDisabled ? "pointer-events-none cursor-not-allowed opacity-60" : "cursor-pointer"
                  }`}
                  disabled={captureDisabled}
                  onClick={() => void controller.captureNative("camera")}
                  type="button"
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 ring-2 ring-white/50">
                    {saving > 0 ? (
                      <LoaderCircle aria-hidden className="h-5 w-5 motion-safe:animate-spin" />
                    ) : (
                      <Camera aria-hidden className="h-5 w-5" />
                    )}
                  </span>
                  {saving > 0
                    ? `Saving ${plural(saving, "photo")}…`
                    : `Snap ${PHOTO_KIND_OPTIONS.find((o) => o.value === controller.photoKind)?.label ?? ""} photo`}
                </button>
                <button
                  aria-label="Choose from gallery"
                  className={`press-tactile focus-ring flex min-h-[68px] w-[72px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl bg-white text-[11px] font-extrabold text-slate-700 ring-1 ring-slate-200 ${
                    captureDisabled ? "pointer-events-none cursor-not-allowed opacity-60" : "cursor-pointer"
                  }`}
                  disabled={captureDisabled}
                  onClick={() => void controller.captureNative("gallery")}
                  type="button"
                >
                  <ImagePlus aria-hidden className="h-5 w-5" />
                  Gallery
                </button>
              </>
            ) : (
              <>
                <label
                  aria-disabled={captureDisabled || undefined}
                  className={`press-tactile focus-ring relative flex min-h-[68px] min-w-0 flex-1 items-center justify-center gap-2.5 overflow-hidden rounded-2xl bg-[linear-gradient(135deg,#0f172a_0%,#334155_100%)] px-3 text-center text-base font-extrabold leading-tight text-white shadow-lift sm:gap-3 sm:text-lg ${
                    captureDisabled ? "pointer-events-none cursor-not-allowed opacity-60" : "cursor-pointer"
                  }`}
                  htmlFor={cameraInputId}
                  onClick={(event) => {
                    if (captureDisabled) event.preventDefault();
                  }}
                  onKeyDown={(event) => handleFileLabelKeyActivate(event, captureDisabled)}
                  role="button"
                  tabIndex={captureDisabled ? -1 : 0}
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 ring-2 ring-white/50">
                    {saving > 0 ? (
                      <LoaderCircle aria-hidden className="h-5 w-5 motion-safe:animate-spin" />
                    ) : (
                      <Camera aria-hidden className="h-5 w-5" />
                    )}
                  </span>
                  {saving > 0
                    ? `Saving ${plural(saving, "photo")}…`
                    : `Snap ${PHOTO_KIND_OPTIONS.find((o) => o.value === controller.photoKind)?.label ?? ""} photo`}
                </label>
                {prefersAndroidCamera ? (
                  <label
                    aria-disabled={captureDisabled || undefined}
                    aria-label="Choose from gallery"
                    className={`press-tactile focus-ring flex min-h-[68px] w-[72px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl bg-white text-[11px] font-extrabold text-slate-700 ring-1 ring-slate-200 ${
                      captureDisabled ? "pointer-events-none cursor-not-allowed opacity-60" : "cursor-pointer"
                    }`}
                    htmlFor={galleryInputId}
                    onClick={(event) => {
                      if (captureDisabled) event.preventDefault();
                    }}
                    onKeyDown={(event) => handleFileLabelKeyActivate(event, captureDisabled)}
                    role="button"
                    tabIndex={captureDisabled ? -1 : 0}
                  >
                    <ImagePlus aria-hidden className="h-5 w-5" />
                    Gallery
                  </label>
                ) : null}
                <input
                  accept="image/*"
                  aria-label={prefersAndroidCamera ? "Take photo" : "Add photo"}
                  capture={prefersAndroidCamera ? "environment" : undefined}
                  className="hidden"
                  disabled={captureDisabled}
                  id={cameraInputId}
                  multiple={!prefersAndroidCamera}
                  onChange={(event) => void controller.uploadPhotos(event)}
                  type="file"
                />
                {prefersAndroidCamera ? (
                  <input
                    accept="image/*"
                    aria-label="Choose photo from gallery"
                    className="hidden"
                    disabled={captureDisabled}
                    id={galleryInputId}
                    multiple
                    onChange={(event) => void controller.uploadPhotos(event)}
                    type="file"
                  />
                ) : null}
              </>
            )}
          </div>
        </>
      ) : null}

      {controller.roomFailuresCount > 0 ? (
        <div className="flex items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-3">
          <p className="min-w-0 flex-1 text-sm font-bold text-amber-900">
            {plural(controller.roomFailuresCount, "photo")} didn't save. Keep this open and retry.
          </p>
          <button
            className="press-tactile focus-ring flex min-h-[48px] shrink-0 items-center gap-1.5 rounded-xl bg-amber-500 px-3 text-sm font-extrabold text-amber-950"
            onClick={controller.retryUnsavedPhotos}
            type="button"
          >
            <RotateCcw aria-hidden className="h-4 w-4" />
            Retry
          </button>
        </div>
      ) : null}

      {room.photos.length > 0 ? (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {room.photos.map((photo) => (
            <PhotoProofCard
              key={String(photo._id)}
              isLocked={locked}
              isOnline={controller.isOnline}
              isRemoving={controller.removingPhotoId === photo._id}
              onRemove={controller.removeRoomPhoto}
              photo={photo}
              variant="compact"
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

/* ───────────────────────── Room focus card ───────────────────────── */

function RoomFocusCard({ controller, room, locked }: { controller: Controller; room: RoomDetailView; locked: boolean }) {
  const [notesOpen, setNotesOpen] = useState(Boolean(room.notes));
  const tasksLeft = room.taskResults.filter((task) => !task.completed).length;
  const photosLeft = Math.max(0, room.requiredPhotoMin - controller.effectiveRoomPhotoCount);
  const roomDone = room.status === "COMPLETED";
  const completing = controller.completingRoomId === room._id;
  const isLastPending = controller.rooms.filter((r) => r.status !== "COMPLETED" && r._id !== room._id).length === 0;
  const index = controller.selectedRoomIndex;

  useEffect(() => {
    setNotesOpen(Boolean(room.notes));
  }, [room._id]); // eslint-disable-line react-hooks/exhaustive-deps

  let ctaLabel: string;
  if (completing) ctaLabel = "Saving room…";
  else if (controller.canCompleteSelectedRoom)
    ctaLabel = isLastPending ? `Complete ${room.roomName} & Finish` : `Complete ${room.roomName} & Next Room`;
  else if (controller.roomFailuresCount > 0) ctaLabel = "Retry unsaved photos first";
  else if (controller.savingSelectedRoomPhotoCount > 0) ctaLabel = "Saving photos…";
  else {
    const parts: string[] = [];
    if (tasksLeft > 0) parts.push(plural(tasksLeft, "task"));
    if (photosLeft > 0) parts.push(plural(photosLeft, "photo"));
    ctaLabel = parts.length > 0 ? `${parts.join(" & ")} left to finish ${room.roomName}` : `Finish ${room.roomName}`;
  }

  function goNextRoom() {
    const rooms = controller.rooms;
    const next =
      rooms.slice(index + 1).find((r) => r.status !== "COMPLETED") ??
      rooms.find((r) => r.status !== "COMPLETED" && r._id !== room._id);
    controller.setSelectedRoomId(next ? next._id : null);
  }

  return (
    <article key={room._id} className="animate-slide-up min-w-0 space-y-5 rounded-[28px] bg-white p-3.5 shadow-lift ring-1 ring-brand-100 sm:p-5">
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-brand-700">
            Room {index + 1} of {controller.rooms.length}
          </p>
          <h2 className="break-words font-display text-[22px] font-extrabold leading-tight text-slate-900 sm:text-2xl">{room.roomName}</h2>
          <p className="mt-0.5 text-sm font-semibold text-slate-500">
            {room.taskResults.length - tasksLeft}/{room.taskResults.length} tasks ·{" "}
            {controller.effectiveRoomPhotoCount} photo{controller.effectiveRoomPhotoCount === 1 ? "" : "s"}
          </p>
        </div>
        {roomDone ? (
          <span className="animate-pop inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500 px-3 py-1 text-xs font-extrabold text-white shadow-glow-go">
            <Check aria-hidden className="h-3.5 w-3.5" strokeWidth={3.5} />
            Sparkling
          </span>
        ) : null}
      </header>

      {room.taskResults.length > 0 ? (
        <ul className="space-y-2">
          {room.taskResults.map((task) => (
            <TaskButton key={task._id} controller={controller} locked={locked} task={task} />
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl bg-slate-50 p-4 text-sm font-semibold text-slate-500">
          No tasks in this room — just capture your proof photos.
        </p>
      )}

      <ShutterStrip controller={controller} locked={locked} room={room} />

      {/* Optional notes drawer */}
      <section className="overflow-hidden rounded-2xl ring-1 ring-slate-200">
        <button
          aria-expanded={notesOpen}
          className="press-tactile focus-ring flex min-h-[52px] w-full items-center gap-2 bg-slate-50 px-4 text-left text-sm font-extrabold text-slate-700"
          onClick={() => setNotesOpen((value) => !value)}
          type="button"
        >
          <NotebookPen aria-hidden className="h-4 w-4 text-slate-500" />
          <span className="min-w-0 flex-1">Room notes {room.notes ? "· saved" : "(optional)"}</span>
          <ChevronDown aria-hidden className={`h-4 w-4 transition-transform duration-300 ${notesOpen ? "rotate-180" : ""}`} />
        </button>
        {notesOpen ? (
          <div className="animate-fade-in space-y-2 bg-white p-3">
            <textarea
              aria-label={`${room.roomName} notes`}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 disabled:bg-slate-50"
              disabled={locked}
              onChange={(event) => controller.setRoomNotes(event.target.value)}
              placeholder="Anything the office should know about this room?"
              rows={3}
              value={controller.roomNotes}
            />
            {!locked ? (
              <button
                className="field-button secondary w-full"
                disabled={controller.savingNotes || controller.roomNotes.trim() === (room.notes ?? "").trim()}
                onClick={() => void controller.saveRoomNotes()}
                type="button"
              >
                {controller.savingNotes ? "Saving…" : "Save notes"}
              </button>
            ) : null}
          </div>
        ) : null}
      </section>

      {/*
        Single-tap room completion. Sticky so it stays in reach through long task lists;
        on phones it floats just above the AppShell dock (z-40) instead of under it.
      */}
      {locked ? null : roomDone ? (
        <button
          className="press-tactile focus-ring sticky bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-30 flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-2 text-center text-base font-extrabold leading-tight text-white shadow-glow-go md:bottom-4"
          onClick={goNextRoom}
          type="button"
        >
          {controller.roomsRemaining === 0 ? "All rooms done — go finish" : "Room sparkling — next room"}
          <ArrowRight aria-hidden className="h-5 w-5 shrink-0" />
        </button>
      ) : (
        <button
          className={`press-tactile focus-ring sticky bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-30 flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl px-4 py-2 text-center text-base font-extrabold leading-tight transition-all duration-300 ease-spring disabled:cursor-not-allowed md:bottom-4 ${
            controller.canCompleteSelectedRoom
              ? "bg-[linear-gradient(135deg,#059669_0%,#10b981_60%,#06b6d4_140%)] text-white shadow-glow-go"
              : "bg-slate-100 text-slate-500 shadow-[0_10px_24px_-14px_rgba(15,23,42,0.45)] ring-1 ring-slate-200"
          }`}
          disabled={!controller.canCompleteSelectedRoom || completing}
          onClick={() => void controller.completeCurrentRoom({ autoAdvance: true })}
          type="button"
        >
          {completing ? <LoaderCircle aria-hidden className="h-5 w-5 shrink-0 motion-safe:animate-spin" /> : null}
          <span className="min-w-0 break-words">{ctaLabel}</span>
          {!completing && controller.canCompleteSelectedRoom ? <ArrowRight aria-hidden className="h-5 w-5 shrink-0" /> : null}
        </button>
      )}
    </article>
  );
}

/* ───────────────────────── Finalize card ───────────────────────── */

function FinalizeCard({ controller, locked }: { controller: Controller; locked: boolean }) {
  const pendingRooms = controller.rooms.filter((room) => room.status !== "COMPLETED");
  const ready = controller.roomsRemaining === 0;
  const t = controller.totals;

  return (
    <article
      className={`animate-scale-in min-w-0 space-y-4 rounded-[28px] p-3.5 shadow-lift ring-1 sm:p-5 ${
        ready ? "bg-[linear-gradient(160deg,#ecfdf5_0%,#ffffff_55%,#ecfeff_100%)] ring-emerald-200" : "bg-white ring-slate-200"
      }`}
    >
      <header className="flex items-center gap-3">
        <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white ${ready ? "bg-emerald-500 shadow-glow-go" : "bg-slate-300"}`}>
          <PartyPopper aria-hidden className="h-6 w-6" />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-emerald-700">Finish line</p>
          <h2 className="break-words font-display text-[22px] font-extrabold leading-tight text-slate-900 sm:text-2xl">
            {locked ? "Checklist submitted" : getMomentumHeadline(t.percent, controller.roomsRemaining)}
          </h2>
        </div>
      </header>

      <dl className="grid grid-cols-4 gap-1.5 text-center sm:gap-2">
        {[
          { label: "Rooms", value: `${t.completedRooms}/${t.rooms}` },
          { label: "Tasks", value: `${t.completedTasks}/${t.totalTasks}` },
          { label: "Photos", value: String(t.photos) },
          { label: "Issues", value: String(t.issues) },
        ].map((stat) => (
          <div key={stat.label} className="min-w-0 rounded-2xl bg-white/80 px-1 py-2 ring-1 ring-slate-200 sm:p-2">
            <dt className="truncate text-[10px] font-extrabold uppercase tracking-wide text-slate-500 sm:tracking-wider">{stat.label}</dt>
            <dd className="font-display text-base font-extrabold tabular-nums text-slate-900">{stat.value}</dd>
          </div>
        ))}
      </dl>

      {!ready ? (
        <div className="space-y-2">
          <p className="text-sm font-bold text-slate-700">
            {plural(pendingRooms.length, "room")} still to go — tap one to jump in:
          </p>
          {pendingRooms.map((room) => (
            <button
              key={room._id}
              className="press-tactile focus-ring flex min-h-[56px] w-full items-center gap-3 rounded-2xl bg-white px-4 text-left shadow-soft ring-1 ring-slate-200"
              onClick={() => controller.setSelectedRoomId(room._id)}
              type="button"
            >
              <span className="min-w-0 flex-1 truncate font-extrabold text-slate-900">{room.roomName}</span>
              <span className="shrink-0 text-xs font-bold text-slate-500">{computeRoomPercent(room)}%</span>
              <ArrowRight aria-hidden className="h-4 w-4 shrink-0 text-brand-600" />
            </button>
          ))}
        </div>
      ) : null}

      {!locked ? (
        <>
          <div>
            <label className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-slate-500" htmlFor="e1-shift-summary">
              Shift summary (optional)
            </label>
            <textarea
              className="mt-1.5 w-full rounded-2xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
              id="e1-shift-summary"
              onChange={(event) => controller.setInspectionNotes(event.target.value)}
              placeholder="Supplies low, guest left items, anything worth a heads-up…"
              rows={3}
              value={controller.inspectionNotes}
            />
          </div>

          <button
            className={`press-tactile focus-ring sticky bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-30 flex min-h-[64px] w-full items-center justify-center gap-2 rounded-2xl px-4 py-2 text-center text-lg font-extrabold leading-tight transition disabled:cursor-not-allowed md:bottom-4 ${
              controller.canCompleteInspection
                ? "bg-[linear-gradient(135deg,#059669_0%,#10b981_55%,#ec4899_160%)] text-white shadow-glow-go"
                : "bg-slate-100 text-slate-500 ring-1 ring-slate-200"
            }`}
            disabled={!controller.canCompleteInspection || controller.completingInspection}
            onClick={() => void controller.finishInspection()}
            type="button"
          >
            {controller.completingInspection ? (
              <>
                <LoaderCircle aria-hidden className="h-5 w-5 motion-safe:animate-spin" />
                Submitting…
              </>
            ) : ready ? (
              controller.savingPhotos || controller.unsavedTotalCount > 0 ? (
                "Waiting for photos to save…"
              ) : (
                "Finish & Submit Checklist"
              )
            ) : (
              `Finish ${plural(controller.roomsRemaining, "room")} first`
            )}
          </button>
        </>
      ) : (
        <Link className="field-button secondary flex w-full items-center justify-center gap-2" to="/history">
          <ArrowLeft aria-hidden className="h-4 w-4" />
          Back to history
        </Link>
      )}
    </article>
  );
}

/* ───────────────────────── Page ───────────────────────── */

export function Edition1ChecklistView({ inspectionId }: { inspectionId: Id<"inspections"> }) {
  const controller = useInspectionController(inspectionId);

  if (controller.inspectionView === undefined) {
    return (
      <div className="mx-auto max-w-2xl space-y-4" aria-busy="true">
        <div className="skeleton h-32 rounded-3xl" />
        <div className="skeleton h-16 rounded-2xl" />
        <div className="skeleton h-16 rounded-2xl" />
        <div className="skeleton h-16 rounded-2xl" />
        <div className="skeleton h-[68px] rounded-2xl" />
      </div>
    );
  }

  if (controller.isCompletedAdminReview) {
    return <CompletedAdminReviewView controller={controller} />;
  }

  if (!controller.inspectionView) {
    return (
      <div className="mx-auto max-w-md rounded-3xl bg-white p-6 text-center shadow-soft ring-1 ring-slate-200">
        <DazzleButterfly mood="resting" size="lg" />
        <h1 className="mt-3 font-display text-xl font-extrabold text-slate-900">Checklist not found</h1>
        <p className="mt-1 text-sm text-slate-600">It may have been stopped or you no longer have access.</p>
        <Link className="field-button primary mt-4 inline-flex items-center px-5" to="/my-schedule">
          Back to my schedule
        </Link>
      </div>
    );
  }

  const locked = controller.inspectionView.status === "COMPLETED";
  const room = controller.selectedRoomView;
  const showFinalize = controller.selectedRoomId === null && !controller.hasNoRooms;

  return (
    <div className="mx-auto min-w-0 max-w-2xl space-y-4 pb-4">
      <ChecklistCelebrationModal controller={controller} />
      <RoomDeckHud controller={controller} />
      <UnstartedStopBanner controller={controller} />

      {controller.hasNoRooms ? (
        <div className="rounded-3xl bg-white p-6 text-center shadow-soft ring-1 ring-slate-200">
          <p className="font-display text-lg font-extrabold text-slate-900">No rooms on this checklist</p>
          <p className="mt-1 text-sm text-slate-600">Ask the office to add rooms to this property's template.</p>
        </div>
      ) : showFinalize ? (
        <FinalizeCard controller={controller} locked={locked} />
      ) : room === undefined || (room && room._id !== controller.selectedRoomId) ? (
        <div className="space-y-2" aria-busy="true">
          <div className="skeleton h-20 rounded-3xl" />
          <div className="skeleton h-16 rounded-2xl" />
          <div className="skeleton h-16 rounded-2xl" />
          <div className="skeleton h-[68px] rounded-2xl" />
        </div>
      ) : room === null ? (
        <p className="rounded-2xl bg-white p-4 text-sm text-slate-600 ring-1 ring-slate-200">Room not found.</p>
      ) : (
        <RoomFocusCard key={room._id} controller={controller} locked={locked} room={room} />
      )}

      <ChecklistSyncFooter controller={controller} />
    </div>
  );
}
