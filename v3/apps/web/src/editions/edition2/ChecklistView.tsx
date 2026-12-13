import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, Camera, Check, ChevronDown, ClipboardCheck, Flag, Grid2X2, Images, LockKeyhole, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import type { Id } from "convex/_generated/dataModel";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { ChecklistCelebrationModal, ChecklistSyncFooter, CompletedAdminReviewView, UnstartedStopBanner } from "@/editions/shared/ChecklistCommonBlocks";
import { handleFileLabelKeyActivate, PHOTO_KIND_OPTIONS, PhotoProofCard, usePhotoInputIds } from "@/editions/shared/PhotoCapturePrimitives";
import type { RoomDetailView } from "@/editions/shared/types";
import { computeRoomPercent, useInspectionController } from "@/editions/shared/useInspectionController";

type Controller = ReturnType<typeof useInspectionController>;

const overline = "text-[11px] font-extrabold uppercase tracking-[0.19em]";
const panel = "min-w-0 rounded-[26px] border border-slate-200 bg-white p-4 shadow-sm sm:p-5";
const field = "focus-ring w-full rounded-xl border border-slate-300 bg-white p-3 text-base text-slate-900 placeholder:text-slate-500";

function HouseMap({ controller, onSelect }: { controller: Controller; onSelect: (roomId: Id<"roomInspections">) => void }) {
  return (
    <section aria-labelledby="edition2-map-title" className={panel}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0"><p className={`${overline} text-cyan-800`}>01 / Navigate</p><h2 id="edition2-map-title" className="mt-1 font-display text-xl font-extrabold text-slate-950">House map</h2><p className="mt-0.5 text-sm text-slate-600">Pick a room. Sealed rooms turn emerald.</p></div>
        <div className="shrink-0 rounded-xl bg-accent-100 p-2.5 text-cyan-800"><Grid2X2 aria-hidden className="size-5" /></div>
      </div>
      {controller.hasNoRooms ? <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-950">This checklist has no rooms. Ask an admin to check the property’s checklist template.</p> : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 xl:grid-cols-5">
          {controller.rooms.map((room, index) => {
            const selected = controller.selectedRoomId === room._id;
            const sealed = room.status === "COMPLETED";
            const percent = computeRoomPercent(room);
            return (
              <button aria-pressed={selected} className={`focus-ring press-tactile relative flex min-h-[88px] min-w-0 flex-col items-stretch justify-between gap-1.5 rounded-2xl border p-2.5 text-left sm:p-3 ${selected ? "border-brand-500 ring-2 ring-accent-400/70 shadow-[0_0_18px_#ec48992b]" : sealed ? "border-emerald-200 shadow-[0_0_14px_#6ee7b744] hover:border-emerald-600" : "border-slate-200 hover:border-brand-300"} ${sealed ? "bg-linear-to-br from-emerald-100 via-white to-accent-100" : selected ? "bg-linear-to-br from-brand-100 via-white to-accent-100" : "bg-linear-to-br from-slate-50 to-white"}`} key={room._id} onClick={() => onSelect(room._id)} type="button">
                <span className="flex items-center justify-between gap-2"><span className={`${overline} tabular-nums ${sealed ? "text-emerald-900" : "text-slate-600"}`}>RM {String(index + 1).padStart(2, "0")}</span>{sealed ? <span className="grid size-5 shrink-0 place-items-center rounded-md bg-emerald-700 text-white"><Check aria-hidden className="size-4" strokeWidth={3} /><span className="sr-only">Sealed</span></span> : selected ? <span className="size-2.5 rounded-full bg-brand-600" aria-hidden /> : null}</span>
                <span className="break-words font-display text-sm font-extrabold leading-tight text-slate-950">{room.roomName}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-slate-200" aria-hidden><span className={`block h-full rounded-full transition-[width] motion-reduce:transition-none ${sealed ? "bg-emerald-600" : "bg-linear-to-r from-brand-600 to-accent-600"}`} style={{ width: `${percent}%` }} /></span>
                <span className="flex flex-wrap justify-between gap-x-1 text-[11px] font-bold tabular-nums text-slate-700"><span>{room.completedTasks}/{room.totalTasks} tasks</span><span className="inline-flex items-center gap-1"><Camera aria-hidden className="size-3" /><span className="sr-only">Photos:</span>{room.photoCount}{room.requiredPhotoMin > 0 ? `/${room.requiredPhotoMin}` : ""}</span></span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

function RoomTasks({ controller, room, locked }: { controller: Controller; room: RoomDetailView; locked: boolean }) {
  const [expandedIssue, setExpandedIssue] = useState<Id<"taskResults"> | null>(null);
  const completedCount = room.taskResults.filter((task) => task.completed).length;
  const operationInFlight = controller.completingRoomId !== null || controller.completingInspection;
  return (
    <section className={panel} aria-labelledby="edition2-task-title">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0"><p className={`${overline} text-brand-700`}>Zone A / Do the work</p><h3 id="edition2-task-title" className="mt-1 font-display text-lg font-extrabold text-slate-950">Task matrix</h3></div>
        <p className="rounded-xl bg-brand-50 px-2.5 py-1.5 text-xs font-extrabold tabular-nums text-brand-900">{completedCount} / {room.taskResults.length} done</p>
      </div>
      {room.taskResults.length ? (
        <ul className="grid gap-2">
          {room.taskResults.map((task) => {
            const expanded = expandedIssue === task._id;
            const issuePanelId = `edition2-task-issue-${task._id}`;
            const savingTask = controller.savingTaskId === task._id;
            const savingIssue = controller.savingIssueTaskId === task._id;
            return (
              <li className={`min-w-0 overflow-hidden rounded-2xl border ${task.completed ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-slate-50"}`} key={task._id}>
                <div className="flex min-w-0 items-stretch gap-1 pr-2">
                  <button aria-busy={savingTask} aria-pressed={task.completed} className="focus-ring press-tactile flex min-h-[62px] min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2 text-left disabled:cursor-default enabled:hover:bg-white/75" disabled={locked || operationInFlight || controller.savingTaskId !== null} onClick={() => void controller.toggleTask(task._id, !task.completed)} type="button">
                    <span className={`grid size-8 shrink-0 place-items-center rounded-xl border-2 ${task.completed ? "border-emerald-700 bg-emerald-700 text-white" : "border-slate-300 bg-white"}`} aria-hidden>{task.completed && <Check className="size-5" strokeWidth={3} />}</span>
                    <span className="min-w-0 break-words text-sm font-extrabold leading-snug text-slate-950 sm:text-base">{task.taskDescription}{savingTask && <span className="block text-xs font-semibold text-slate-600">Saving…</span>}</span>
                  </button>
                  {(!locked || task.hasIssue) && <button aria-controls={expanded ? issuePanelId : undefined} aria-expanded={expanded} aria-label={`${task.hasIssue ? "Flagged issue for" : "Flag issue for"} ${task.taskDescription}`} className={`focus-ring press-tactile my-2 inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-extrabold ${task.hasIssue ? "bg-amber-100 text-amber-950 hover:bg-amber-200" : "bg-white text-slate-700 hover:bg-brand-100"}`} onClick={() => setExpandedIssue(expanded ? null : task._id)} type="button"><Flag aria-hidden className="size-4" />{task.hasIssue ? "Flagged" : "Flag"}</button>}
                </div>
                {expanded && <div className="space-y-2 border-t border-slate-200 bg-white p-3" id={issuePanelId}>
                  {locked ? <p className="whitespace-pre-wrap break-words text-sm text-slate-700">{task.issueNotes || "Flagged with no note."}</p> : <>
                    <label className="block text-sm font-extrabold text-slate-900" htmlFor={`${issuePanelId}-note`}>Issue note</label>
                    <textarea className={field} id={`${issuePanelId}-note`} onChange={(event) => {
                      const value = event.target.value;
                      controller.setTaskIssueDrafts((previous) => ({ ...previous, [task._id]: value }));
                    }} placeholder="What should the team know?" rows={2} value={controller.taskIssueDrafts[task._id] ?? ""} />
                    <div className="flex flex-wrap gap-2">
                      <button className="field-button primary min-h-12 flex-1 px-3 text-sm sm:flex-none" disabled={operationInFlight || controller.savingIssueTaskId !== null} onClick={() => void controller.saveTaskIssue(task._id, true)} type="button">{savingIssue ? "Saving…" : "Save issue"}</button>
                      {task.hasIssue && <button className="field-button secondary min-h-12 flex-1 px-3 text-sm sm:flex-none" disabled={operationInFlight || controller.savingIssueTaskId !== null} onClick={() => void controller.saveTaskIssue(task._id, false)} type="button">Clear flag</button>}
                    </div>
                  </>}
                </div>}
              </li>
            );
          })}
        </ul>
      ) : <p className="rounded-2xl bg-slate-50 p-3 text-sm text-slate-600">No tasks required in this room.</p>}
      <details className="group mt-4 rounded-2xl border border-slate-200 bg-slate-50">
        <summary className="focus-ring flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-3 py-2 text-sm font-extrabold text-slate-900 [&::-webkit-details-marker]:hidden">
          Room notes <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
        </summary>
        <div className="space-y-2 px-3 pb-3">
          {locked ? <p className="whitespace-pre-wrap break-words text-sm text-slate-700">{room.notes || "No room notes."}</p> : <>
            <textarea aria-label={`Notes for ${room.roomName}`} className={field} onChange={(event) => controller.setRoomNotes(event.target.value)} placeholder="Anything worth handing off?" rows={3} value={controller.roomNotes} />
            <button className="field-button secondary min-h-12 w-full px-3 text-sm sm:w-auto" disabled={operationInFlight || controller.savingNotes} onClick={() => void controller.saveRoomNotes()} type="button">{controller.savingNotes ? "Saving…" : "Save room notes"}</button>
          </>}
        </div>
      </details>
    </section>
  );
}

function ProofStudio({ controller, room, locked, onSeal }: { controller: Controller; room: RoomDetailView; locked: boolean; onSeal: () => void }) {
  const { cameraInputId, galleryInputId, prefersAndroidCamera, useNativeCamera } = usePhotoInputIds();
  const photoCount = controller.effectiveRoomPhotoCount;
  const target = room.requiredPhotoMin;
  const segments = Math.min(target, 12);
  const fill = target > 0 ? Math.floor(Math.min(photoCount, target) / target * segments) : 0;
  const sealing = controller.completingRoomId === room._id;
  const ready = controller.canCompleteSelectedRoom && !controller.savingTaskId && !controller.savingIssueTaskId && !controller.savingNotes && !controller.removingPhotoId;
  const captureDisabled = !controller.user || controller.completingRoomId !== null || controller.completingInspection;
  const missingPhotos = Math.max(0, target - photoCount);
  const captureClass = "focus-ring press-tactile flex min-h-[64px] w-full items-center justify-center gap-3 rounded-2xl bg-linear-to-r from-brand-800 to-cyan-800 px-3 text-center font-display text-base font-extrabold text-white shadow-sm hover:from-brand-900 hover:to-cyan-900";
  return (
    <section aria-labelledby="edition2-proof-title" className="min-w-0 rounded-[26px] border border-cyan-200 bg-linear-to-br from-accent-50 via-white to-brand-50 p-4 shadow-sm sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><p className={`${overline} text-cyan-800`}>Zone B / Show the work</p><h3 id="edition2-proof-title" className="mt-1 font-display text-lg font-extrabold text-slate-950">Proof studio</h3></div>
        <div className="shrink-0 rounded-xl bg-accent-100 p-2.5 text-cyan-900"><Camera aria-hidden className="size-5" /></div>
      </div>
      <div className="my-3 rounded-2xl border border-cyan-200 bg-white/85 p-3">
        <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-bold text-slate-700"><span className="font-extrabold tabular-nums">{photoCount} {photoCount === 1 ? "photo" : "photos"}</span><span>{target > 0 ? controller.roomHasEnoughPhotos ? "Minimum met" : `${target} required` : "No minimum"}</span></div>
        {segments > 0 && <div aria-hidden className="mt-2 flex gap-1">{Array.from({ length: segments }, (_, index) => <span className={`h-2 flex-1 rounded-full ${index < fill ? "bg-linear-to-r from-emerald-600 to-accent-600" : "bg-cyan-100"}`} key={index} />)}</div>}
      </div>
      {!locked && <div className="space-y-2.5">
        <div aria-label="Photo type" className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4" role="group">
          {PHOTO_KIND_OPTIONS.map((option) => <button aria-pressed={controller.photoKind === option.value} className={`focus-ring press-tactile min-h-12 min-w-0 break-words rounded-xl border px-1 text-sm font-extrabold leading-tight disabled:opacity-60 ${controller.photoKind === option.value ? "border-cyan-700 bg-cyan-800 text-white" : "border-cyan-200 bg-white text-cyan-900 hover:bg-accent-100"}`} disabled={captureDisabled} key={option.value} onClick={() => controller.setPhotoKind(option.value)} type="button">{option.label}</button>)}
        </div>
        {useNativeCamera ? (
          <>
            <button
              className={`${captureClass} ${captureDisabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
              disabled={captureDisabled}
              onClick={() => void controller.captureNative("camera")}
              type="button"
            >
              <Camera aria-hidden className="size-6 shrink-0" /> Take photo
            </button>
            <button
              className={`focus-ring press-tactile flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-cyan-200 bg-white px-3 text-sm font-extrabold text-cyan-900 hover:bg-accent-100 ${captureDisabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
              disabled={captureDisabled}
              onClick={() => void controller.captureNative("gallery")}
              type="button"
            >
              <Images aria-hidden className="size-4" /> Choose from gallery
            </button>
          </>
        ) : (
          <>
            <input accept="image/*" capture={prefersAndroidCamera ? "environment" : undefined} className="hidden" disabled={captureDisabled} id={cameraInputId} multiple={!prefersAndroidCamera} onChange={(event) => void controller.uploadPhotos(event)} type="file" />
            <label aria-disabled={captureDisabled} className={`${captureClass} ${captureDisabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`} htmlFor={cameraInputId} onKeyDown={(event) => handleFileLabelKeyActivate(event, captureDisabled)} role="button" tabIndex={captureDisabled ? -1 : 0}><Camera aria-hidden className="size-6 shrink-0" /> {prefersAndroidCamera ? "Open camera" : "Add photos"}</label>
            {prefersAndroidCamera && <>
              <input accept="image/*" className="hidden" disabled={captureDisabled} id={galleryInputId} multiple onChange={(event) => void controller.uploadPhotos(event)} type="file" />
              <label aria-disabled={captureDisabled} className={`focus-ring press-tactile flex min-h-12 items-center justify-center gap-2 rounded-xl border border-cyan-200 bg-white px-3 text-sm font-extrabold text-cyan-900 hover:bg-accent-100 ${captureDisabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`} htmlFor={galleryInputId} onKeyDown={(event) => handleFileLabelKeyActivate(event, captureDisabled)} role="button" tabIndex={captureDisabled ? -1 : 0}><Images aria-hidden className="size-4" /> Choose from gallery</label>
            </>}
          </>
        )}
        {controller.savingSelectedRoomPhotoCount > 0 && <p className="text-sm font-bold text-cyan-900" role="status">Saving photos to this device…</p>}
      </div>}
      {controller.roomFailuresCount > 0 && <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><p role="alert" className="font-bold">{controller.roomFailuresCount} {controller.roomFailuresCount === 1 ? "photo couldn’t" : "photos couldn’t"} save. Keep this checklist open and retry.</p><button className="field-button secondary mt-2 min-h-12 w-full px-3 text-sm sm:w-auto" disabled={controller.savingSelectedRoomPhotoCount > 0} onClick={controller.retryUnsavedPhotos} type="button">Retry saving photos</button></div>}
      {room.photos.length > 0 && <div aria-label={`${room.roomName} photos`} className="mt-4 grid grid-cols-2 gap-2 xl:grid-cols-3" role="group">{room.photos.map((photo) => <PhotoProofCard isLocked={locked || controller.completingRoomId !== null} isOnline={controller.isOnline} isRemoving={controller.removingPhotoId !== null} key={photo._id} onRemove={controller.removeRoomPhoto} photo={photo} variant="polaroid" />)}</div>}
      <div className="mt-4 border-t border-cyan-200 pt-3">
        {locked || room.status === "COMPLETED" ? <p className="flex min-h-[54px] items-center gap-2 rounded-xl bg-emerald-100 px-3 text-sm font-extrabold text-emerald-900"><LockKeyhole aria-hidden className="size-4 shrink-0" /> {room.status === "COMPLETED" ? "Room sealed" : "Checklist closed"}</p> : <>
          <p className="mb-2 text-xs font-bold text-slate-700" role="status">{sealing ? "Saving room…" : ready ? "Proof and tasks ready. Seal this room to move on." : [!controller.roomTasksComplete && "Check off remaining tasks", missingPhotos > 0 && `add ${missingPhotos} ${missingPhotos === 1 ? "photo" : "photos"}`, controller.roomFailuresCount > 0 && "retry unsaved photos"].filter(Boolean).join(" · ") || "Waiting on room changes to save…"}</p>
          <button className="focus-ring press-tactile sticky bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-30 flex min-h-[62px] w-full items-center justify-between gap-2 rounded-2xl bg-linear-to-r from-emerald-800 to-cyan-800 px-4 py-2 text-left font-display text-base font-extrabold text-white shadow-[0_10px_24px_-14px_rgba(15,23,42,0.45)] enabled:shadow-[0_4px_18px_#05966944] md:bottom-4 enabled:hover:from-emerald-900 enabled:hover:to-cyan-900 disabled:cursor-not-allowed disabled:bg-none disabled:bg-slate-200 disabled:text-slate-700" disabled={!ready || controller.completingRoomId !== null} onClick={onSeal} type="button"><span className="min-w-0 break-words">{sealing ? "Sealing room…" : `Seal ${room.roomName}`}</span><Check aria-hidden className="size-5 shrink-0" strokeWidth={3} /></button>
        </>}
      </div>
    </section>
  );
}

function RoomWorkbench({ controller, room, complete, onSeal }: { controller: Controller; room: RoomDetailView; complete: boolean; onSeal: () => void }) {
  const [editingSealed, setEditingSealed] = useState(false);
  const locked = complete || (room.status === "COMPLETED" && !editingSealed);
  return (
    <>
      {!complete && room.status === "COMPLETED" && <button aria-pressed={editingSealed} className="field-button secondary mb-2.5 px-3 text-sm" disabled={controller.completingInspection} onClick={() => setEditingSealed(!editingSealed)} type="button">{editingSealed ? "Done making corrections" : "Edit sealed room"}</button>}
      <div className="grid grid-cols-1 gap-2.5 sm:gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.95fr)]">
        <RoomTasks controller={controller} locked={locked} room={room} />
        <ProofStudio controller={controller} locked={locked} onSeal={onSeal} room={room} />
      </div>
    </>
  );
}

export function Edition2ChecklistView({ inspectionId }: { inspectionId: Id<"inspections"> }) {
  const controller = useInspectionController(inspectionId);
  const workbenchRef = useRef<HTMLElement>(null);
  const finalizeRef = useRef<HTMLElement>(null);
  const requestedFocus = useRef<{ from: Id<"roomInspections"> | null; to?: Id<"roomInspections"> } | null>(null);
  const inspection = controller.inspectionView;
  const room = controller.selectedRoomView?._id === controller.selectedRoomId ? controller.selectedRoomView : null;
  const complete = inspection?.status === "COMPLETED";

  useEffect(() => {
    const request = requestedFocus.current;
    if (!request) return;
    if (request.to && request.to !== controller.selectedRoomId) return;
    if (!request.to && request.from === controller.selectedRoomId) {
      if (!controller.completingRoomId) requestedFocus.current = null;
      return;
    }
    const target = controller.selectedRoomId ? workbenchRef.current : finalizeRef.current;
    if (target) {
      requestedFocus.current = null;
      target.focus();
    }
  }, [controller.completingRoomId, controller.selectedRoomId]);

  if (inspection === undefined) return <div aria-busy="true" className="mx-auto max-w-7xl space-y-4" role="status"><p className="sr-only">Loading checklist…</p><div className="h-44 rounded-[26px] bg-slate-200 motion-safe:animate-pulse" /><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{Array.from({ length: 5 }, (_, index) => <div className="h-24 rounded-2xl bg-slate-100 motion-safe:animate-pulse" key={index} />)}</div><div className="h-52 rounded-[26px] bg-slate-100 motion-safe:animate-pulse" /></div>;
  if (!inspection) return <section className={panel}><h1 className="font-display text-xl font-extrabold text-slate-950">Checklist unavailable</h1><p className="mt-2 text-sm text-slate-600">This checklist may have moved or you may not have access.</p><Link className="field-button secondary mt-3 inline-flex items-center gap-2 px-3" to="/checklists/active"><ArrowLeft aria-hidden className="size-4" /> Active checklists</Link></section>;
  if (controller.isCompletedAdminReview) return <CompletedAdminReviewView controller={controller} />;

  const { totals } = controller;
  const sealRoom = () => {
    requestedFocus.current = { from: controller.selectedRoomId };
    void controller.completeCurrentRoom({ autoAdvance: true });
  };

  return (
    <div className="mx-auto min-w-0 max-w-7xl space-y-3 font-body sm:space-y-4">
      <ChecklistCelebrationModal controller={controller} />
      <header className="relative isolate overflow-hidden rounded-[26px] bg-slate-950 bg-[radial-gradient(ellipse_at_100%_0%,#155e75_0%,transparent_60%),radial-gradient(ellipse_at_0%_100%,#831843_0%,transparent_65%)] p-4 text-white shadow-lg sm:p-6">
        <Link className="focus-ring mb-2 inline-flex min-h-11 items-center gap-2 rounded-xl text-sm font-extrabold text-accent-100 hover:underline" to={controller.isAdmin ? "/" : "/checklists/active"}><ArrowLeft aria-hidden className="size-4" /> {controller.isAdmin ? "Operations" : "Active checklists"}</Link>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
          <div className="min-w-0"><p className={`${overline} text-accent-100`}>Edition 02 / {inspection.type === "INSPECTION" ? "Inspection" : "Cleaning"} studio</p><h1 className="mt-1 break-words font-display text-xl font-extrabold sm:text-3xl">{inspection.propertyName}</h1></div>
          <DazzleButterfly interactive celebrateKey={controller.celebration?.seq} whisper={controller.celebration?.message} size="md" mood={totals.percent >= 100 ? "celebrate" : "flutter"} />
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-3" role="status">
          <div className="flex items-center gap-3 rounded-2xl border border-white/20 bg-white/10 p-2.5 sm:pr-4">
            <div aria-hidden className="grid size-[62px] shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(#67e8f9 ${totals.percent}%, #ffffff38 0)` }}><span className="grid size-[51px] place-items-center rounded-full bg-slate-950 font-display text-sm font-extrabold">{totals.percent}%</span></div>
            <div><p className={`${overline} text-accent-100`}>Work progress</p><p className="text-sm font-bold text-white">{totals.percent}% done</p></div>
          </div>
          <dl className="grid grid-cols-3 gap-1.5 sm:gap-2">
            {[["Rooms sealed", `${totals.completedRooms}/${totals.rooms}`], ["Tasks done", `${totals.completedTasks}/${totals.totalTasks}`], ["Photos", String(totals.photos)]].map(([label, value]) => <div className="min-w-0 rounded-2xl border border-white/20 bg-white/10 px-1.5 py-2 text-center sm:p-3" key={label}><dt className="break-words text-[10px] font-extrabold uppercase leading-tight tracking-wide text-accent-100 sm:text-[11px]">{label}</dt><dd className="mt-1 font-display text-lg font-extrabold tabular-nums sm:text-xl">{value}</dd></div>)}
          </dl>
        </div>
      </header>
      <UnstartedStopBanner controller={controller} />
      <HouseMap controller={controller} onSelect={(roomId) => {
        if (roomId === controller.selectedRoomId) {
          workbenchRef.current?.focus();
          return;
        }
        requestedFocus.current = { from: controller.selectedRoomId, to: roomId };
        controller.setSelectedRoomId(roomId);
      }} />
      {controller.selectedRoomId && <section aria-labelledby="edition2-workbench-title" className="scroll-mt-24 rounded-[26px] border border-slate-200 bg-slate-100/70 p-2.5 outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:p-3" ref={workbenchRef} tabIndex={-1}>
        <header className="px-2 pb-3 pt-1"><p className={`${overline} text-brand-700`}>02 / Room workbench · RM {String(controller.selectedRoomIndex + 1).padStart(2, "0")}</p><h2 className="mt-1 break-words font-display text-xl font-extrabold text-slate-950" id="edition2-workbench-title">{room?.roomName ?? controller.selectedRoomSummary?.roomName ?? "Room workbench"}</h2></header>
        {room ? <RoomWorkbench complete={complete} controller={controller} key={room._id} onSeal={sealRoom} room={room} /> : <p className="px-2 pb-3 text-sm text-slate-600" role="status">{controller.selectedRoomView === null ? "This room is unavailable." : "Loading room workbench…"}</p>}
      </section>}
      <section aria-labelledby="edition2-finish-title" className="scroll-mt-24 rounded-[26px] border border-emerald-200 bg-linear-to-br from-emerald-50 via-white to-accent-50 p-4 shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 sm:p-5" ref={finalizeRef} tabIndex={-1}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1"><p className={`${overline} text-emerald-900`}>03 / Finalize runway</p><h2 className="mt-1 font-display text-xl font-extrabold text-slate-950" id="edition2-finish-title">{complete ? "Property checklist complete" : "Wrap up the property"}</h2><p className="mt-1 text-sm font-semibold text-slate-700">{complete ? "All done. Check sync status before leaving if you’re offline." : controller.hasNoRooms ? "Add rooms to the property checklist before finishing." : controller.roomsRemaining ? `${controller.roomsRemaining} ${controller.roomsRemaining === 1 ? "room" : "rooms"} left to seal.` : controller.canCompleteInspection ? "All rooms sealed. Add a handoff note or complete the checklist." : "Wait for photos to save, or retry any unsaved photos, before finishing."}</p></div>
          <div className="shrink-0 rounded-xl bg-emerald-100 p-2.5 text-emerald-900"><Sparkles aria-hidden className="size-5" /></div>
        </div>
        {!complete ? <div className="mt-4 grid gap-2">
          <label className="text-sm font-extrabold text-slate-950" htmlFor="edition2-handoff-note">Shift summary <span className="font-semibold text-slate-600">(optional)</span></label>
          <textarea className={field} disabled={controller.completingInspection} id="edition2-handoff-note" onChange={(event) => controller.setInspectionNotes(event.target.value)} placeholder="Leave a note for the team…" rows={3} value={controller.inspectionNotes} />
          <button className="focus-ring press-tactile sticky bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-30 flex min-h-[62px] items-center justify-between gap-3 rounded-2xl bg-emerald-800 px-4 py-2 text-left font-display text-base font-extrabold text-white shadow-[0_10px_24px_-14px_rgba(15,23,42,0.45)] md:bottom-4 enabled:hover:bg-emerald-900 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-700 sm:justify-center" disabled={!controller.canCompleteInspection || controller.completingInspection || controller.completingRoomId !== null || controller.savingTaskId !== null || controller.savingIssueTaskId !== null || controller.savingNotes || controller.removingPhotoId !== null} onClick={() => void controller.finishInspection()} type="button"><ClipboardCheck aria-hidden className="size-5 shrink-0" /> {controller.completingInspection ? "Completing checklist…" : "Complete Property Checklist"}</button>
          {controller.nextPendingRoom && <button className="field-button ghost min-h-12 justify-self-start px-3 text-sm" onClick={() => {
            if (!controller.nextPendingRoom) return;
            requestedFocus.current = { from: controller.selectedRoomId, to: controller.nextPendingRoom._id };
            if (controller.nextPendingRoom._id === controller.selectedRoomId) {
              requestedFocus.current = null;
              workbenchRef.current?.focus();
            } else controller.setSelectedRoomId(controller.nextPendingRoom._id);
          }} type="button">Go to next unsealed room <ArrowDown aria-hidden className="ml-1 inline size-4 rotate-180" /></button>}
        </div> : controller.inspectionNotes && <p className="mt-4 whitespace-pre-wrap break-words rounded-xl bg-white p-3 text-sm text-slate-700">{controller.inspectionNotes}</p>}
      </section>
      <ChecklistSyncFooter controller={controller} />
    </div>
  );
}
