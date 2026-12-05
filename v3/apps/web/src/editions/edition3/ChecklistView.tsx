import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import type { Id } from "convex/_generated/dataModel";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  Images,
  LoaderCircle,
  NotebookPen,
  RefreshCw,
  Sparkles,
  Sun,
  WifiOff,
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

export function Edition3ChecklistView({
  inspectionId,
}: {
  inspectionId: Id<"inspections">;
}) {
  const controller = useInspectionController(inspectionId);
  const { cameraInputId, galleryInputId, prefersAndroidCamera } = usePhotoInputIds();
  const roomNotesId = useId();
  const [openIssueTaskId, setOpenIssueTaskId] = useState<string | null>(null);

  useEffect(() => {
    setOpenIssueTaskId(null);
  }, [controller.selectedRoomId]);

  if (controller.inspectionView === undefined) {
    return (
      <div className="space-y-4 animate-fade-in">
        <div className="skeleton h-40 rounded-[30px]" />
        <div className="flex gap-2 overflow-hidden">
          <div className="skeleton h-12 w-32 shrink-0 rounded-full" />
          <div className="skeleton h-12 w-32 shrink-0 rounded-full" />
          <div className="skeleton h-12 w-32 shrink-0 rounded-full" />
        </div>
        <div className="skeleton h-80 rounded-[30px]" />
      </div>
    );
  }

  if (!controller.inspectionView) {
    return (
      <div className="mx-auto max-w-lg rounded-[30px] border border-brand-200 bg-gradient-to-br from-[#fffdf9] via-brand-50/60 to-accent-50/50 p-7 text-center shadow-sm">
        <div className="mx-auto flex justify-center">
          <DazzleButterfly mood="resting" size="lg" />
        </div>
        <h1 className="mt-3 font-display text-2xl font-extrabold text-slate-900">
          Checklist not found
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          This checklist may have been removed or is not available to your account.
        </p>
        <Link
          className="field-button primary mt-5 inline-flex items-center gap-2 px-6"
          to="/"
        >
          <ArrowLeft aria-hidden className="h-4 w-4" />
          Return Home
        </Link>
      </div>
    );
  }

  if (controller.isCompletedAdminReview) {
    return <CompletedAdminReviewView controller={controller} />;
  }

  const inspection = controller.inspectionView;
  const isLocked = inspection.status === "COMPLETED";
  const photoCaptureDisabled =
    Boolean(controller.completingRoomId) || controller.completingInspection;
  const selectedRoom = controller.selectedRoomView;
  const selectedSummary = controller.selectedRoomSummary;
  const selectedChapterNumber =
    controller.selectedRoomIndex >= 0 ? controller.selectedRoomIndex + 1 : 1;

  const remainingRoomTasks = selectedRoom
    ? selectedRoom.taskResults.filter((t) => !t.completed).length
    : 0;
  const remainingRoomPhotos = selectedRoom
    ? Math.max(0, selectedRoom.requiredPhotoMin - controller.effectiveRoomPhotoCount)
    : 0;

  const trimmedRoomDraft = controller.roomNotes.trim();
  const savedRoomNotes = (selectedRoom?.notes ?? "").trim();
  const roomNotesDirty = trimmedRoomDraft !== savedRoomNotes;

  return (
    <div className="space-y-5 pb-12 animate-fade-in">
      <ChecklistCelebrationModal controller={controller} />

      {/* Back link + online badge */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-brand-200/80 bg-white/90 px-3.5 text-xs font-extrabold text-brand-800 shadow-xs transition hover:bg-brand-50"
          to="/"
        >
          <ArrowLeft aria-hidden className="h-3.5 w-3.5" />
          Back to Story
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {!controller.isOnline ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-100/95 px-3 py-1 text-xs font-extrabold text-amber-950">
              <WifiOff aria-hidden className="h-3.5 w-3.5" />
              Offline Mode — Safe on Device
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-white/90 px-3 py-1 text-xs font-extrabold text-brand-800">
            <Sun aria-hidden className="h-3.5 w-3.5 text-amber-500" />
            {inspection.type === "INSPECTION" ? "Inspection Story" : "Cleaning Story"}
          </span>
        </div>
      </div>

      {/* ── Floating Companion Header ── */}
      <header className="relative overflow-hidden rounded-[32px] border border-brand-200/85 bg-gradient-to-br from-[#fffdf9] via-brand-50/75 to-accent-50/65 p-5 shadow-[0_18px_42px_-24px_rgba(190,24,93,0.3)] sm:p-6">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3.5">
              <DazzleButterfly
                celebrateKey={controller.celebration?.seq}
                interactive
                mood={controller.totals.percent >= 100 ? "celebrate" : "guiding"}
                size="md"
                whisper={controller.celebration?.message}
              />
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-brand-700">
                  {getMomentumHeadline(controller.totals.percent, controller.roomsRemaining)}
                </p>
                <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900">
                  {inspection.propertyName}
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-emerald-800 tabular-nums">
                {controller.totals.completedRooms}/{controller.totals.rooms} rooms
              </span>
              <span className="rounded-full border border-brand-200 bg-white px-3 py-1 text-brand-800 tabular-nums">
                {controller.totals.completedTasks}/{controller.totals.totalTasks} tasks
              </span>
              <span className="rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1 text-cyan-800 tabular-nums">
                {controller.totals.photos} photos
              </span>
            </div>
          </div>

          {/* Smooth gradient progress ribbon */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold text-slate-600">
              <span>Home Sparkle Progress</span>
              <span className="font-display text-sm font-extrabold text-brand-700 tabular-nums">
                {controller.totals.percent}%
              </span>
            </div>
            <div className="h-3.5 overflow-hidden rounded-full bg-white/90 p-0.5 ring-1 ring-brand-200/70">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-400 via-brand-500 to-emerald-500 transition-all duration-500"
                style={{ width: `${controller.totals.percent}%` }}
              />
            </div>
          </div>

          {/* Story Chapter Strip */}
          {controller.rooms.length > 0 ? (
            <nav
              aria-label="Room story chapters"
              className="flex gap-2 overflow-x-auto pt-1 pb-0.5 scrollbar-none"
            >
              {controller.rooms.map((room, index) => {
                const isSelected = room._id === controller.selectedRoomId;
                const isDone = room.status === "COMPLETED";
                const roomPct = computeRoomPercent(room);

                return (
                  <button
                    key={room._id}
                    className={`press-tactile focus-ring flex min-h-[48px] shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-left text-xs font-extrabold transition ${
                      isSelected
                        ? "border-brand-500 bg-gradient-to-r from-brand-600 to-brand-500 text-white shadow-[0_8px_18px_-8px_rgba(190,24,93,0.65)]"
                        : isDone
                          ? "border-emerald-200 bg-emerald-50/90 text-emerald-900 hover:bg-emerald-100/80"
                          : "border-brand-200/80 bg-white/95 text-slate-700 hover:border-brand-300"
                    }`}
                    onClick={() => controller.setSelectedRoomId(room._id)}
                    type="button"
                  >
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-extrabold ${
                        isSelected
                          ? "bg-white/25 text-white"
                          : isDone
                            ? "bg-emerald-500 text-white"
                            : "bg-brand-100 text-brand-800"
                      }`}
                    >
                      {isDone ? <Check aria-hidden className="h-3 w-3 stroke-[3]" /> : index + 1}
                    </span>
                    <span className="whitespace-nowrap">
                      Chapter {index + 1}: {room.roomName}
                    </span>
                    {!isDone && roomPct > 0 ? (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                          isSelected ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {roomPct}%
                      </span>
                    ) : null}
                    {(room.issueCount ?? 0) > 0 ? (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                          isSelected
                            ? "bg-rose-500 text-white"
                            : "bg-rose-100 text-rose-700"
                        }`}
                      >
                        !{room.issueCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
          ) : null}
        </div>
      </header>

      <UnstartedStopBanner controller={controller} />

      {/* ── Active Room Story Card ── */}
      {controller.hasNoRooms ? (
        <section className="rounded-[28px] border border-amber-200 bg-amber-50/80 p-6 text-center">
          <h2 className="font-display text-xl font-extrabold text-slate-900">
            No rooms found in this checklist
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Contact dispatch to add room templates for this property.
          </p>
        </section>
      ) : !controller.selectedRoomId ? (
        <section className="rounded-[28px] border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-cyan-50 p-6 text-center shadow-sm">
          <div className="mx-auto flex justify-center">
            <DazzleButterfly
              celebrateKey={controller.celebration?.seq}
              interactive
              mood="celebrate"
              size="lg"
            />
          </div>
          <h2 className="mt-3 font-display text-2xl font-extrabold text-slate-900">
            All room chapters complete!
          </h2>
          <p className="mt-1 text-sm font-medium text-slate-600">
            Tap any chapter above to review, or wrap up your clean right below.
          </p>
        </section>
      ) : selectedRoom === undefined ? (
        <div className="skeleton h-96 rounded-[30px]" />
      ) : selectedRoom === null ? (
        <section className="rounded-[28px] border border-amber-200 bg-amber-50/80 p-6 text-center">
          <h2 className="font-display text-xl font-extrabold text-slate-900">
            Room chapter unavailable
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Tap another chapter above to continue your checklist.
          </p>
        </section>
      ) : (
        <section
          aria-label={`Chapter ${selectedChapterNumber}: ${selectedRoom.roomName}`}
          className="space-y-5 rounded-[32px] border border-brand-200/75 bg-white p-4 shadow-[0_14px_38px_-24px_rgba(15,23,42,0.2)] sm:p-6"
        >
          {/* Room Header */}
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-brand-100 pb-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-3 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-brand-700 ring-1 ring-brand-200/80">
                  Chapter {selectedChapterNumber} of {controller.rooms.length}
                </span>
                {selectedRoom.status === "COMPLETED" ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-0.5 text-[11px] font-extrabold text-emerald-800">
                    <CheckCircle2 aria-hidden className="h-3.5 w-3.5" />
                    Sparkling Complete
                  </span>
                ) : null}
              </div>
              <h2 className="font-display text-2xl font-extrabold text-slate-900">
                {selectedRoom.roomName}
              </h2>
            </div>

            {selectedSummary ? (
              <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
                <span
                  className={`rounded-full px-3 py-1 tabular-nums ${
                    controller.roomTasksComplete
                      ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                      : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {selectedSummary.completedTasks}/{selectedSummary.totalTasks} tasks
                </span>
                <span
                  className={`rounded-full px-3 py-1 tabular-nums ${
                    controller.roomHasEnoughPhotos
                      ? "bg-cyan-50 text-cyan-900 ring-1 ring-cyan-200"
                      : "bg-amber-50 text-amber-900 ring-1 ring-amber-200"
                  }`}
                >
                  {controller.effectiveRoomPhotoCount}/{selectedRoom.requiredPhotoMin} photos
                </span>
              </div>
            ) : null}
          </div>

          {/* ── Lush Soft-Pill Tactile Task Buttons ── */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-[0.18em] text-slate-500">
                Room Tasks — Tap to Sparkle
              </h3>
              {controller.roomTasksComplete ? (
                <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700">
                  <Sparkles aria-hidden className="h-3.5 w-3.5" />
                  All tasks bloomed!
                </span>
              ) : null}
            </div>

            <div className="space-y-2.5">
              {selectedRoom.taskResults.map((task) => {
                const isSaving = controller.savingTaskId === task._id;
                const isIssueOpen = openIssueTaskId === task._id;
                const issueDraft = controller.taskIssueDrafts[task._id] ?? "";
                const isSavingIssue = controller.savingIssueTaskId === task._id;

                return (
                  <div
                    key={task._id}
                    className={`rounded-3xl border p-2 transition ${
                      task.completed
                        ? "border-emerald-200 bg-gradient-to-r from-emerald-50/90 via-teal-50/60 to-white shadow-[0_6px_18px_-12px_rgba(16,185,129,0.45)]"
                        : task.hasIssue
                          ? "border-rose-200 bg-rose-50/45"
                          : "border-slate-200/90 bg-gradient-to-r from-[#fffdf9] to-white hover:border-brand-200"
                    }`}
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <button
                        aria-pressed={task.completed}
                        className="press-tactile focus-ring flex min-h-[64px] flex-1 items-center gap-3.5 rounded-2xl px-3.5 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-65"
                        disabled={isLocked || isSaving}
                        onClick={() => void controller.toggleTask(task._id, !task.completed)}
                        type="button"
                      >
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 transition ${
                            task.completed
                              ? "border-emerald-500 bg-gradient-to-br from-emerald-500 to-teal-500 text-white shadow-sm"
                              : "border-brand-300 bg-white text-transparent"
                          }`}
                        >
                          {isSaving ? (
                            <LoaderCircle className="h-4 w-4 motion-safe:animate-spin text-brand-600" />
                          ) : (
                            <Check className="h-5 w-5 stroke-[3]" />
                          )}
                        </span>

                        <span className="min-w-0 flex-1">
                          <span
                            className={`block text-[15px] font-bold leading-snug ${
                              task.completed ? "text-emerald-950" : "text-slate-900"
                            }`}
                          >
                            {task.taskDescription}
                          </span>
                          {task.hasIssue && task.issueNotes ? (
                            <span className="mt-0.5 block text-xs font-semibold text-rose-700">
                              Issue noted: {task.issueNotes}
                            </span>
                          ) : null}
                        </span>

                        {task.completed ? (
                          <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-extrabold text-emerald-800">
                            Done ✓
                          </span>
                        ) : null}
                      </button>

                      {!isLocked ? (
                        <button
                          className={`press-tactile focus-ring inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 self-end rounded-full border px-3.5 text-xs font-extrabold transition sm:self-center ${
                            task.hasIssue || isIssueOpen
                              ? "border-rose-300 bg-rose-100 text-rose-900"
                              : "border-slate-200 bg-white text-slate-600 hover:border-rose-200 hover:text-rose-700"
                          }`}
                          onClick={() =>
                            setOpenIssueTaskId(isIssueOpen ? null : task._id)
                          }
                          type="button"
                        >
                          <AlertTriangle aria-hidden className="h-3.5 w-3.5" />
                          {task.hasIssue ? "Issue Flagged" : "Report Issue"}
                        </button>
                      ) : null}
                    </div>

                    {isIssueOpen && !isLocked ? (
                      <div className="animate-fade-in mt-2 space-y-2.5 rounded-2xl border border-rose-200 bg-white p-3.5">
                        <label className="block text-xs font-bold text-slate-700">
                          What should dispatch or maintenance know?
                          <textarea
                            className="input mt-1.5 min-h-[76px] text-sm"
                            onChange={(e) =>
                              controller.setTaskIssueDrafts((prev) => ({
                                ...prev,
                                [task._id]: e.target.value,
                              }))
                            }
                            placeholder="Describe broken item, stain, missing supply…"
                            value={issueDraft}
                          />
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            className="field-button primary inline-flex items-center gap-1.5 px-4 text-xs"
                            disabled={isSavingIssue}
                            onClick={async () => {
                              await controller.saveTaskIssue(task._id, true);
                              setOpenIssueTaskId(null);
                            }}
                            type="button"
                          >
                            {isSavingIssue ? "Saving…" : "Save Issue Note"}
                          </button>
                          {task.hasIssue ? (
                            <button
                              className="field-button secondary px-3.5 text-xs"
                              disabled={isSavingIssue}
                              onClick={async () => {
                                await controller.saveTaskIssue(task._id, false);
                                setOpenIssueTaskId(null);
                              }}
                              type="button"
                            >
                              Clear Issue
                            </button>
                          ) : null}
                          <button
                            className="field-button ghost px-3 text-xs"
                            onClick={() => setOpenIssueTaskId(null)}
                            type="button"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          {/* ── Sunlit Daylight Photo Studio ── */}
          <section
            aria-label="Sunlit daylight photo studio"
            className="space-y-4 rounded-[28px] border border-brand-200/75 bg-gradient-to-br from-[#fffdf9] via-brand-50/45 to-accent-50/55 p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-brand-700">
                  Sunlit Photo Studio
                </p>
                <h3 className="font-display text-lg font-extrabold text-slate-900">
                  Capture Sparkle Proof
                </h3>
              </div>

              {/* Photo milestone pearls */}
              <div className="flex items-center gap-2 rounded-full border border-white bg-white/90 px-3 py-1.5 shadow-xs">
                <div className="flex items-center gap-1" aria-hidden="true">
                  {Array.from(
                    { length: Math.max(1, selectedRoom.requiredPhotoMin) },
                    (_, i) => {
                      const filled = i < controller.effectiveRoomPhotoCount;
                      return (
                        <span
                          key={i}
                          className={`h-3 w-3 rounded-full transition ${
                            filled
                              ? "bg-gradient-to-br from-emerald-400 to-cyan-500 shadow-xs"
                              : "bg-slate-200"
                          }`}
                        />
                      );
                    }
                  )}
                </div>
                <span className="text-xs font-extrabold text-slate-700 tabular-nums">
                  {controller.effectiveRoomPhotoCount}/{selectedRoom.requiredPhotoMin} required
                </span>
              </div>
            </div>

            {!isLocked ? (
              <>
                {/* Photo category pills */}
                <div className="flex flex-wrap gap-2" role="group" aria-label="Photo category">
                  {PHOTO_KIND_OPTIONS.map((option) => {
                    const active = controller.photoKind === option.value;
                    return (
                      <button
                        key={option.value}
                        aria-pressed={active}
                        className={`press-tactile focus-ring min-h-[44px] rounded-full border px-4 text-xs font-extrabold transition ${
                          active
                            ? "border-brand-500 bg-brand-600 text-white shadow-xs"
                            : "border-brand-200/80 bg-white text-slate-700 hover:border-brand-300"
                        }`}
                        onClick={() => controller.setPhotoKind(option.value)}
                        type="button"
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>

                {/* Hidden file inputs */}
                <input
                  accept="image/*"
                  capture={prefersAndroidCamera ? "environment" : undefined}
                  className="hidden"
                  disabled={photoCaptureDisabled}
                  id={cameraInputId}
                  multiple={!prefersAndroidCamera}
                  onChange={(e) => void controller.uploadPhotos(e)}
                  type="file"
                />
                <input
                  accept="image/*"
                  className="hidden"
                  disabled={photoCaptureDisabled}
                  id={galleryInputId}
                  multiple
                  onChange={(e) => void controller.uploadPhotos(e)}
                  type="file"
                />

                {/* Oversized Daylight Shutter & Gallery Controls */}
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <label
                    aria-disabled={photoCaptureDisabled || undefined}
                    className={`press-tactile focus-ring flex min-h-[66px] flex-1 items-center justify-center gap-3 rounded-full bg-gradient-to-r from-brand-600 via-brand-500 to-accent-500 px-6 text-base font-extrabold text-white shadow-[0_14px_28px_-12px_rgba(190,24,93,0.6)] transition ${
                      photoCaptureDisabled
                        ? "pointer-events-none cursor-not-allowed opacity-55"
                        : "cursor-pointer hover:brightness-105"
                    }`}
                    htmlFor={cameraInputId}
                    onKeyDown={(e) => handleFileLabelKeyActivate(e, photoCaptureDisabled)}
                    role="button"
                    tabIndex={photoCaptureDisabled ? -1 : 0}
                  >
                    {controller.savingSelectedRoomPhotoCount > 0 ? (
                      <LoaderCircle aria-hidden className="h-5 w-5 motion-safe:animate-spin" />
                    ) : (
                      <Camera aria-hidden className="h-5 w-5" />
                    )}
                    <span>
                      {controller.savingSelectedRoomPhotoCount > 0
                        ? "Saving photo to phone…"
                        : `Take ${controller.photoKind.toLowerCase()} photo`}
                    </span>
                  </label>

                  <label
                    aria-disabled={photoCaptureDisabled || undefined}
                    className={`press-tactile focus-ring flex min-h-[56px] items-center justify-center gap-2 rounded-full border border-brand-200 bg-white px-5 text-xs font-extrabold text-brand-800 shadow-xs transition sm:min-h-[66px] ${
                      photoCaptureDisabled
                        ? "pointer-events-none cursor-not-allowed opacity-55"
                        : "cursor-pointer hover:bg-brand-50"
                    }`}
                    htmlFor={galleryInputId}
                    onKeyDown={(e) => handleFileLabelKeyActivate(e, photoCaptureDisabled)}
                    role="button"
                    tabIndex={photoCaptureDisabled ? -1 : 0}
                  >
                    <Images aria-hidden className="h-4 w-4 text-brand-600" />
                    {prefersAndroidCamera ? "Gallery / Picker" : "Choose from Library"}
                  </label>
                </div>
              </>
            ) : null}

            {controller.roomFailuresCount > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-900">
                <span>
                  {controller.roomFailuresCount} photo
                  {controller.roomFailuresCount === 1 ? "" : "s"} couldn’t save on the first try.
                </span>
                <button
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-rose-600 px-4 text-xs font-extrabold text-white hover:bg-rose-700"
                  onClick={controller.retryUnsavedPhotos}
                  type="button"
                >
                  <RefreshCw aria-hidden className="h-3.5 w-3.5" />
                  Retry Save
                </button>
              </div>
            ) : null}

            {selectedRoom.photos.length > 0 ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {selectedRoom.photos.map((photo) => (
                  <PhotoProofCard
                    key={String(photo._id)}
                    isLocked={isLocked}
                    isOnline={controller.isOnline}
                    isRemoving={controller.removingPhotoId === photo._id}
                    onRemove={controller.removeRoomPhoto}
                    photo={photo}
                    variant="polaroid"
                  />
                ))}
              </div>
            ) : (
              <p className="rounded-2xl border border-dashed border-brand-200 bg-white/75 px-4 py-4 text-center text-xs font-semibold text-slate-500">
                No photos added to {selectedRoom.roomName} yet — snap a bright after-shot above!
              </p>
            )}
          </section>

          {/* Optional Gentle Room Note Journal */}
          <div className="rounded-[24px] border border-slate-200/80 bg-[#fffdf9] p-4">
            <label
              className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-600"
              htmlFor={roomNotesId}
            >
              <NotebookPen aria-hidden className="h-3.5 w-3.5 text-brand-500" />
              Room Note Journal (Optional)
            </label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end">
              <textarea
                className="input min-h-[64px] flex-1 text-sm"
                disabled={isLocked}
                id={roomNotesId}
                onChange={(e) => controller.setRoomNotes(e.target.value)}
                placeholder={`Any helpful note about ${selectedRoom.roomName}…`}
                value={controller.roomNotes}
              />
              {!isLocked ? (
                <button
                  className="press-tactile focus-ring min-h-[48px] shrink-0 rounded-full border border-brand-200 bg-white px-5 text-xs font-extrabold text-brand-800 transition hover:bg-brand-50 disabled:opacity-50"
                  disabled={controller.savingNotes || !roomNotesDirty}
                  onClick={() => void controller.saveRoomNotes()}
                  type="button"
                >
                  {controller.savingNotes
                    ? "Saving…"
                    : roomNotesDirty
                      ? "Save Note"
                      : "Saved"}
                </button>
              ) : null}
            </div>
          </div>

          {/* ── Celebratory Single-Tap Room Milestone Button ── */}
          {!isLocked ? (
            <div className="pt-1">
              {selectedRoom.status === "COMPLETED" ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[24px] border border-emerald-200 bg-emerald-50/90 p-4">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 aria-hidden className="h-6 w-6 text-emerald-600" />
                    <div>
                      <p className="font-display text-sm font-extrabold text-emerald-950">
                        {selectedRoom.roomName} is sparkling complete!
                      </p>
                      <p className="text-xs font-medium text-emerald-800">
                        {controller.nextPendingRoom
                          ? `Next up: ${controller.nextPendingRoom.roomName}`
                          : "Every room chapter is finished — wrap up below!"}
                      </p>
                    </div>
                  </div>
                  {controller.nextPendingRoom ? (
                    <button
                      className="press-tactile focus-ring inline-flex min-h-[48px] items-center gap-2 rounded-full bg-emerald-600 px-5 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-700"
                      onClick={() =>
                        controller.setSelectedRoomId(controller.nextPendingRoom!._id)
                      }
                      type="button"
                    >
                      Fly to {controller.nextPendingRoom.roomName}
                      <ArrowRight aria-hidden className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>
              ) : controller.canCompleteSelectedRoom ? (
                <button
                  className="press-tactile focus-ring inline-flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-full bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-600 px-6 py-3.5 text-base font-extrabold text-white shadow-[0_14px_30px_-12px_rgba(16,185,129,0.65)] transition hover:brightness-105 disabled:opacity-60"
                  disabled={controller.completingRoomId === selectedRoom._id}
                  onClick={() => void controller.completeCurrentRoom({ autoAdvance: true })}
                  type="button"
                >
                  <Sparkles aria-hidden className="h-5 w-5" />
                  {controller.completingRoomId === selectedRoom._id
                    ? `Celebrating ${selectedRoom.roomName}…`
                    : `${selectedRoom.roomName} Sparkling — Fly to Next Room →`}
                </button>
              ) : (
                <div className="rounded-[24px] border border-amber-200/80 bg-amber-50/75 p-4">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-amber-900">
                    Almost ready to complete {selectedRoom.roomName}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {remainingRoomTasks > 0 ? (
                      <span className="rounded-full border border-amber-300 bg-white px-3 py-1 text-xs font-bold text-amber-950">
                        {remainingRoomTasks} task{remainingRoomTasks === 1 ? "" : "s"} left
                      </span>
                    ) : null}
                    {remainingRoomPhotos > 0 ? (
                      <span className="rounded-full border border-amber-300 bg-white px-3 py-1 text-xs font-bold text-amber-950">
                        {remainingRoomPhotos} more photo{remainingRoomPhotos === 1 ? "" : "s"} needed
                      </span>
                    ) : null}
                    {controller.savingSelectedRoomPhotoCount > 0 ? (
                      <span className="rounded-full border border-cyan-300 bg-white px-3 py-1 text-xs font-bold text-cyan-900">
                        Saving photo…
                      </span>
                    ) : null}
                    {controller.roomFailuresCount > 0 ? (
                      <span className="rounded-full border border-rose-300 bg-white px-3 py-1 text-xs font-bold text-rose-900">
                        Retry unsaved photo above
                      </span>
                    ) : null}
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </section>
      )}

      {/* ── Final Story Milestone Card ── */}
      {isLocked ? (
        <section className="rounded-[30px] border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-cyan-50 p-6 text-center shadow-sm">
          <div className="mx-auto flex justify-center">
            <DazzleButterfly interactive mood="celebrate" size="lg" />
          </div>
          <h2 className="mt-3 font-display text-2xl font-extrabold text-slate-900">
            Completed &amp; Celebrated!
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {inspection.propertyName} is locked in as finished.
          </p>
          <Link
            className="field-button primary mt-4 inline-flex items-center gap-2 px-6"
            to="/history"
          >
            View History
            <ArrowRight aria-hidden className="h-4 w-4" />
          </Link>
        </section>
      ) : (
        <section
          aria-label="Final story milestone"
          className={`space-y-4 rounded-[32px] border p-5 transition sm:p-6 ${
            controller.canCompleteInspection
              ? "border-emerald-300 bg-gradient-to-br from-emerald-50/90 via-[#fffdf9] to-cyan-50/80 shadow-[0_18px_44px_-22px_rgba(16,185,129,0.45)]"
              : "border-brand-200/75 bg-gradient-to-br from-[#fffdf9] via-white to-brand-50/40"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-brand-700">
                Final Story Chapter
              </p>
              <h2 className="font-display text-xl font-extrabold text-slate-900">
                {controller.canCompleteInspection
                  ? "Every room shines — ready to celebrate!"
                  : `${controller.roomsRemaining} room${controller.roomsRemaining === 1 ? "" : "s"} left before wrap-up`}
              </h2>
            </div>
            <DazzleButterfly
              mood={controller.canCompleteInspection ? "celebrate" : "idle"}
              size="sm"
            />
          </div>

          <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600">
            Final Shift Notes (Optional)
            <textarea
              className="input mt-1.5 min-h-[76px] text-sm font-normal"
              onChange={(e) => controller.setInspectionNotes(e.target.value)}
              placeholder="Share supply alerts, guest notes, or anything special from today's clean…"
              value={controller.inspectionNotes}
            />
          </label>

          <button
            className={`press-tactile focus-ring inline-flex min-h-[64px] w-full items-center justify-center gap-2.5 rounded-full px-6 text-base font-extrabold text-white transition disabled:cursor-not-allowed disabled:opacity-55 ${
              controller.canCompleteInspection
                ? "bg-gradient-to-r from-brand-600 via-brand-500 to-emerald-500 shadow-[0_16px_34px_-12px_rgba(190,24,93,0.65)] hover:brightness-105"
                : "bg-slate-400"
            }`}
            disabled={!controller.canCompleteInspection || controller.completingInspection}
            onClick={() => void controller.finishInspection()}
            type="button"
          >
            <Sparkles aria-hidden className="h-5 w-5" />
            {controller.completingInspection
              ? "Wrapping up…"
              : "Complete & Celebrate Clean"}
          </button>
        </section>
      )}

      <ChecklistSyncFooter controller={controller} />
    </div>
  );
}
