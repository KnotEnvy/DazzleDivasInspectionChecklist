import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { useNavigate, useParams } from "react-router-dom";
import type { Id } from "convex/_generated/dataModel";
import { api } from "convex/_generated/api";
import toast from "react-hot-toast";
import { CheckCircle2, ChevronDown, ChevronUp, Sparkles } from "lucide-react";
import { CompletedInspectionReview } from "@/components/CompletedInspectionReview";
import { InspectionFinancePanel, type InspectionFinanceReview } from "@/components/InspectionFinancePanel";
import { InspectionRoomPanel } from "@/components/InspectionRoomPanel";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { useOutboxItems } from "@/hooks/useOutboxItems";
import { OfflineQueuePanel } from "@/components/OfflineQueuePanel";

import {
  getOutboxItems,
  queueCompleteInspection,
  queueCompleteRoom,
  queueRemovePhoto,
  queueSetTaskCompleted,
  queueSetTaskIssue,
  queueUpdateRoomNotes,
  queueUploadPhoto,

  removeQueuedLocalPhoto,
  isOutboxActionable,
  type PhotoKind,

} from "@/lib/offlineOutbox";
import { getNextHydratedDraft } from "@/lib/draftHydration";
import { applyInspectionOutboxOverlay } from "@/lib/offlineInspectionState";
import { saveCapturedPhoto } from "@/lib/photoUploadOptimization";
import { roomStatusTone } from "@/lib/statusColors";

type RoomSummary = {
  _id: Id<"roomInspections">;
  roomName: string;
  status: "PENDING" | "COMPLETED";
  notes?: string;
  requiredPhotoMin: number;
  completedTasks: number;
  totalTasks: number;
  issueCount?: number;
  photoCount: number;
};

type InspectionDetail = {
  _id: Id<"inspections">;
  propertyName: string;
  type: "CLEANING" | "INSPECTION";
  status: "IN_PROGRESS" | "COMPLETED";
  notes?: string;
  canStop: boolean;
  roomInspections: RoomSummary[];
};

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
    _id: Id<"photos">;
    fileName: string;
    mimeType: string;
    kind?: PhotoKind;
    url: string | null;
    localPhotoId?: string;
  }>;
};

type CompletedReview = {
  property_name: string;
  property_address: string;
  checklist_type: "CLEANING" | "INSPECTION";
  assignee_name?: string;
  inspection_date: string;
  status: "COMPLETED";
  notes: string | null;
  issue_count: number;
  photo_count: number;
  rooms: Array<{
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
    photos: Array<{
      photo_id: Id<"photos">;
      room_inspection_id: Id<"roomInspections">;
      room_name: string;
      file_name: string;
      file_size: number;
      mime_type: string;
      kind: PhotoKind | null;
      url: string | null;
      captured_at: string;
      export_file_name: string;
    }>;
  }>;
};

type UnsavedCapture = { file: File; kind: PhotoKind; roomId: string; ownerId: string };

function parseFinanceDraftValue(value: string) {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}



export function InspectionPage() {
  const navigate = useNavigate();
  const { user, isAdmin } = useCurrentUser();
  const isOnline = useNetworkStatus();
  const params = useParams();
  const inspectionId = params.inspectionId as Id<"inspections"> | undefined;

  const inspection = useQuery(
    api.inspections.getById,
    inspectionId ? { inspectionId } : "skip"
  ) as InspectionDetail | null | undefined;
  const { items: outboxItems } = useOutboxItems();


  const [selectedRoomId, setSelectedRoomId] = useState<Id<"roomInspections"> | null>(null);
  const isCompletedAdminReview = isAdmin && inspection?.status === "COMPLETED";
  const selectedRoom = useQuery(
    api.roomInspections.getById,
    !isCompletedAdminReview && selectedRoomId ? { roomInspectionId: selectedRoomId } : "skip"
  ) as RoomDetail | null | undefined;
  const completedReview = useQuery(
    api.inspections.getCompletedReview,
    inspectionId && isCompletedAdminReview ? { inspectionId } : "skip"
  ) as CompletedReview | null | undefined;
  const financeReview = useQuery(
    api.finance.getInspectionReview,
    inspectionId && isCompletedAdminReview ? { inspectionId } : "skip"
  ) as InspectionFinanceReview | null | undefined;

  const completeInspection = useMutation(api.inspections.complete);
  const stopUnstartedInspection = useMutation(api.inspections.stopUnstarted);
  const setTaskCompleted = useMutation(api.taskResults.setCompleted);
  const setTaskIssue = useMutation(api.taskResults.setIssue);
  const updateRoomNotes = useMutation(api.roomInspections.updateNotes);
  const completeRoom = useMutation(api.roomInspections.complete);
  const removePhoto = useMutation(api.photos.remove);

  const saveJobFinancialDraft = useMutation(api.finance.saveJobFinancialDraft);
  const approveJobFinancial = useMutation(api.finance.approveJobFinancial);
  const unlockJobFinancial = useMutation(api.finance.unlockJobFinancial);

  const [confirmAction, setConfirmAction] = useState<string | null>(null);
  const [roomNotes, setRoomNotes] = useState("");
  const [inspectionNotes, setInspectionNotes] = useState("");
  const [taskIssueDrafts, setTaskIssueDrafts] = useState<Record<string, string>>({});
  const [photoKind, setPhotoKind] = useState<PhotoKind>("AFTER");
  const [savingTaskId, setSavingTaskId] = useState<Id<"taskResults"> | null>(null);
  const [savingIssueTaskId, setSavingIssueTaskId] = useState<Id<"taskResults"> | null>(null);
  const [savingNotes, setSavingNotes] = useState(false);
  const [removingPhotoId, setRemovingPhotoId] = useState<Id<"photos"> | null>(null);
  const [completingRoomId, setCompletingRoomId] = useState<Id<"roomInspections"> | null>(null);
  const [completingInspection, setCompletingInspection] = useState(false);
  const [stoppingInspection, setStoppingInspection] = useState(false);
  const [showCompletionCelebration, setShowCompletionCelebration] = useState(false);
  const [savingFinance, setSavingFinance] = useState(false);
  const [approvingFinance, setApprovingFinance] = useState(false);
  const [unlockingFinance, setUnlockingFinance] = useState(false);
  const lastHydratedRoomNotes = useRef("");
  const lastHydratedRoomId = useRef<string | null>(null);
  const lastHydratedInspectionNotes = useRef("");
  const lastHydratedInspectionId = useRef<string | null>(null);
  const completionRewardRef = useRef<HTMLDivElement | null>(null);
  const [savingByRoom, setSavingByRoom] = useState<Record<string, number>>({});
  const [unsaved, setUnsaved] = useState<UnsavedCapture[]>([]);

  // When photos.save committed but its ack was lost (weak signal), the server
  // row already carries this localPhotoId while the outbox item still waits for
  // its idempotent replay. Hide that pending copy so the room never shows a
  // duplicate card or double-counts the photo toward the required minimum.
  const overlayOutboxItems = useMemo(() => {
    const serverLocalPhotoIds = new Set(
      (selectedRoom?.photos ?? []).flatMap((photo) =>
        photo.localPhotoId ? [photo.localPhotoId] : []
      )
    );
    if (serverLocalPhotoIds.size === 0) {
      return outboxItems;
    }
    return outboxItems.filter(
      (item) =>
        item.type !== "UPLOAD_PHOTO" ||
        item.status === "CONFLICT" ||
        !serverLocalPhotoIds.has(item.payload.localPhotoId)
    );
  }, [outboxItems, selectedRoom]);
  const inspectionOverlay = useMemo(
    () => applyInspectionOutboxOverlay(inspection, selectedRoom, overlayOutboxItems),
    [inspection, overlayOutboxItems, selectedRoom]
  );
  const inspectionView = inspectionOverlay.inspection;
  const selectedRoomView = inspectionOverlay.selectedRoom;
  const savingPhotos = Object.values(savingByRoom).some(Boolean);
  const roomFailures = unsaved.filter((capture) => capture.roomId === selectedRoomId && capture.ownerId === user?._id);
  const inspectionQueueItems = useMemo(() => {
    if (!inspectionId) {
      return [];
    }

    return outboxItems.filter((item) => {
      if (item.type === "CREATE_INSPECTION" || item.type === "UPDATE_MY_JOB_STATUS") {
        return false;
      }

      return "inspectionId" in item.payload && item.payload.inspectionId === inspectionId;
    });
  }, [inspectionId, outboxItems]);


  const totals = useMemo(() => {
    const rooms = inspectionView?.roomInspections ?? [];
    return {
      rooms: rooms.length,
      completedRooms: rooms.filter((room) => room.status === "COMPLETED").length,
      totalTasks: rooms.reduce((sum, room) => sum + room.totalTasks, 0),
      completedTasks: rooms.reduce((sum, room) => sum + room.completedTasks, 0),
      issues: rooms.reduce((sum, room) => sum + (room.issueCount ?? 0), 0),
      photos: rooms.reduce((sum, room) => sum + room.photoCount, 0),
    };
  }, [inspectionView]);

  useEffect(() => {
    if (!inspectionView || inspectionView.roomInspections.length === 0) {
      setSelectedRoomId(null);
      return;
    }

    if (
      selectedRoomId &&
      !inspectionView.roomInspections.some((room) => room._id === selectedRoomId)
    ) {
      setSelectedRoomId(inspectionView.roomInspections[0]._id);
    }
  }, [inspectionView, selectedRoomId]);

  useEffect(() => {
    setConfirmAction(null);
  }, [selectedRoomId]);

  useEffect(() => {
    if (!showCompletionCelebration) {
      return;
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
    requestAnimationFrame(() => completionRewardRef.current?.focus());
  }, [showCompletionCelebration]);

  useEffect(() => {
    if (!selectedRoomView) {
      setRoomNotes("");
      lastHydratedRoomNotes.current = "";
      lastHydratedRoomId.current = null;
      return;
    }

    const nextSourceDraft = selectedRoomView.notes ?? "";
    const nextDraft = getNextHydratedDraft({
      currentDraft: roomNotes,
      lastHydratedDraft: lastHydratedRoomNotes.current,
      nextSourceDraft,
      sourceKeyChanged: lastHydratedRoomId.current !== selectedRoomView._id,
    });

    setRoomNotes(nextDraft);
    lastHydratedRoomNotes.current = nextSourceDraft;
    lastHydratedRoomId.current = selectedRoomView._id;
  }, [roomNotes, selectedRoomView?._id, selectedRoomView?.notes]);

  useEffect(() => {
    if (!selectedRoomView) {
      setTaskIssueDrafts({});
      return;
    }

    setTaskIssueDrafts(
      Object.fromEntries(
        selectedRoomView.taskResults.map((task) => [task._id, task.issueNotes ?? ""])
      )
    );
  }, [selectedRoomView]);

  useEffect(() => {
    if (!inspectionView) {
      setInspectionNotes("");
      lastHydratedInspectionNotes.current = "";
      lastHydratedInspectionId.current = null;
      return;
    }

    const nextSourceDraft = inspectionView.notes ?? "";
    const nextDraft = getNextHydratedDraft({
      currentDraft: inspectionNotes,
      lastHydratedDraft: lastHydratedInspectionNotes.current,
      nextSourceDraft,
      sourceKeyChanged: lastHydratedInspectionId.current !== inspectionView._id,
    });

    setInspectionNotes(nextDraft);
    lastHydratedInspectionNotes.current = nextSourceDraft;
    lastHydratedInspectionId.current = inspectionView._id;
  }, [inspectionNotes, inspectionView?._id, inspectionView?.notes]);


  if (!inspectionId) {
    return <p className="text-slate-600">Missing inspection id.</p>;
  }

  async function handleTaskToggle(taskResultId: Id<"taskResults">, completed: boolean) {
    setSavingTaskId(taskResultId);

    try {
      if (!inspectionId || !selectedRoomView) {
        return;
      }

      if (!isOnline) {
        const task = selectedRoomView.taskResults.find((candidate) => candidate._id === taskResultId);
        await queueSetTaskCompleted({
          inspectionId,
          roomInspectionId: selectedRoomView._id,
          taskResultId,
          completed,
          previousCompleted: task?.completed,
        });
        toast.success("Task update queued for sync");
        return;
      }

      await setTaskCompleted({
        taskResultId,
        completed,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update task");
    } finally {
      setSavingTaskId(null);
    }
  }

  async function handleTaskIssueSave(taskResultId: Id<"taskResults">, hasIssue: boolean) {
    setSavingIssueTaskId(taskResultId);

    try {
      if (!inspectionId || !selectedRoomView) {
        return;
      }

      const task = selectedRoomView.taskResults.find((candidate) => candidate._id === taskResultId);
      const issueNotes = hasIssue ? taskIssueDrafts[taskResultId] ?? "" : "";

      if (!isOnline) {
        await queueSetTaskIssue({
          inspectionId,
          roomInspectionId: selectedRoomView._id,
          taskResultId,
          hasIssue,
          issueNotes,
          previousHasIssue: task?.hasIssue,
        });
        toast.success(hasIssue ? "Task issue queued for sync" : "Issue clear queued for sync");
        return;
      }

      await setTaskIssue({
        taskResultId,
        hasIssue,
        issueNotes,
      });
      toast.success(hasIssue ? "Task issue saved" : "Task issue cleared");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save task issue");
    } finally {
      setSavingIssueTaskId(null);
    }
  }

  async function handleSaveNotes() {
    if (!inspectionId || !selectedRoomView) {
      return;
    }

    setSavingNotes(true);
    try {
      if (!isOnline) {
        await queueUpdateRoomNotes({
          inspectionId,
          roomInspectionId: selectedRoomView._id,
          notes: roomNotes.trim(),
        });
        toast.success("Room notes saved offline");
        return;
      }

      await updateRoomNotes({
        roomInspectionId: selectedRoomView._id,
        notes: roomNotes.trim(),
      });
      toast.success("Room notes saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save room notes");
    } finally {
      setSavingNotes(false);
    }
  }

  async function storeCapture(capture: UnsavedCapture) {
    if (!inspectionId) return false;
    const { file, kind, roomId, ownerId } = capture;
    setSavingByRoom((counts) => ({ ...counts, [roomId]: (counts[roomId] ?? 0) + 1 }));
    try {
      await saveCapturedPhoto(file, (photo) => queueUploadPhoto({
        inspectionId, roomInspectionId: roomId, ownerId, kind,
        file: photo.blob, fileName: photo.fileName, fileSize: photo.fileSize, mimeType: photo.mimeType,
      }));
      return true;
    } catch {
      setUnsaved((captures) => [...captures, capture]);
      return false;
    } finally {
      setSavingByRoom((counts) => ({ ...counts, [roomId]: counts[roomId] - 1 }));
    }
  }

  async function handlePhotoUpload(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length || !selectedRoomView) return;
    if (!user) { toast.error("Open this checklist while signed in before taking photos."); return; }
    const results = await Promise.all(files.map((file) => storeCapture({ file, kind: photoKind, roomId: selectedRoomView._id, ownerId: user._id })));
    const saved = results.filter(Boolean).length;
    if (saved) toast.success(`${saved} photo${saved === 1 ? "" : "s"} saved on this device`);
    if (saved !== files.length) toast.error("Some photos were not saved. Keep this checklist open and retry below.");
  }

  function retryRoomPhotos() {
    setUnsaved((captures) => captures.filter((photo) => !roomFailures.includes(photo)));
    for (const capture of roomFailures) void storeCapture(capture);
  }

  async function handleRemovePhoto(photo: {
    _id: string;
    isPendingUpload?: boolean;
  }) {
    if (!inspectionId || !selectedRoomView) {
      return;
    }

    if (photo.isPendingUpload) {
      await removeQueuedLocalPhoto(photo._id);
      toast.success("Queued photo removed");
      return;
    }

    setRemovingPhotoId(photo._id as Id<"photos">);
    try {
      if (!isOnline) {
        await queueRemovePhoto({
          inspectionId,
          roomInspectionId: selectedRoomView._id,
          photoId: photo._id,
        });
        toast.success("Photo removal queued for sync");
        return;
      }

      await removePhoto({ photoId: photo._id as Id<"photos"> });
      toast.success("Photo removed");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to remove photo");
    } finally {
      setRemovingPhotoId(null);
    }
  }

  async function handleCompleteRoom() {
    if (!inspectionId || !selectedRoomView) {
      return;
    }

    setCompletingRoomId(selectedRoomView._id);
    try {
      if (savingByRoom[selectedRoomView._id] || roomFailures.length) return;
      const pending = (await getOutboxItems()).some((item) =>
        "roomInspectionId" in item.payload && item.payload.roomInspectionId === selectedRoomView._id);
      if (pending || !isOnline) {
        await queueCompleteRoom({ inspectionId, roomInspectionId: selectedRoomView._id });
        toast.success("Room finish saved on this device. Photos and tasks sync first.");
      } else {
        await completeRoom({ roomInspectionId: selectedRoomView._id });
        toast.success("Room marked complete");
      }

      const currentRoomIndex =
        inspectionView?.roomInspections.findIndex((room) => room._id === selectedRoomView._id) ?? -1;
      const nextPendingRoom =
        currentRoomIndex >= 0
          ? inspectionView?.roomInspections
              .slice(currentRoomIndex + 1)
              .find((room) => room.status !== "COMPLETED")
          : undefined;
      if (nextPendingRoom) {
        setSelectedRoomId(null);
        requestAnimationFrame(() =>
          document.getElementById(`room-${nextPendingRoom._id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" })
        );
      } else {
        setSelectedRoomId(null);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to complete room");
    } finally {
      setCompletingRoomId(null);
    }
  }

  async function handleSaveFinanceDraft(draft: {
    revenueAmount: string;
    roomComboUnits: string;
    perRoomComboRate: string;
    unitBonus: string;
    adminNotes: string;
  }) {
    if (!financeReview) {
      return;
    }

    setSavingFinance(true);
    try {
      await saveJobFinancialDraft({
        jobId: financeReview.jobId as Id<"jobs">,
        revenueAmount: parseFinanceDraftValue(draft.revenueAmount),
        roomComboUnits: parseFinanceDraftValue(draft.roomComboUnits),
        perRoomComboRate: parseFinanceDraftValue(draft.perRoomComboRate),
        unitBonus: parseFinanceDraftValue(draft.unitBonus),
        adminNotes: draft.adminNotes.trim() || undefined,
      });
      toast.success("Finance draft saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save finance draft");
    } finally {
      setSavingFinance(false);
    }
  }

  async function handleApproveFinance(draft: {
    revenueAmount: string;
    roomComboUnits: string;
    perRoomComboRate: string;
    unitBonus: string;
    adminNotes: string;
  }) {
    if (!financeReview) {
      return;
    }

    setApprovingFinance(true);
    try {
      await approveJobFinancial({
        jobId: financeReview.jobId as Id<"jobs">,
        revenueAmount: parseFinanceDraftValue(draft.revenueAmount),
        roomComboUnits: parseFinanceDraftValue(draft.roomComboUnits),
        perRoomComboRate: parseFinanceDraftValue(draft.perRoomComboRate),
        unitBonus: parseFinanceDraftValue(draft.unitBonus),
        adminNotes: draft.adminNotes.trim() || undefined,
      });
      toast.success("Finance approved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to approve finance");
    } finally {
      setApprovingFinance(false);
    }
  }

  async function handleUnlockFinance(reason: string) {
    if (!financeReview) {
      return;
    }

    setUnlockingFinance(true);
    try {
      await unlockJobFinancial({
        jobId: financeReview.jobId as Id<"jobs">,
        reason,
      });
      toast.success("Finance approval unlocked");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to unlock finance approval");
    } finally {
      setUnlockingFinance(false);
    }
  }

  async function handleCompleteInspection() {
    if (!inspectionId) {
      return;
    }

    if (roomsRemaining > 0) {
      toast.error(
        `Complete the remaining ${roomsRemaining} room${roomsRemaining === 1 ? "" : "s"} before finishing the checklist`
      );
      return;
    }

    setCompletingInspection(true);
    try {
      const pending = (await getOutboxItems()).some((item) =>
        "inspectionId" in item.payload && item.payload.inspectionId === inspectionId);
      if (!isOnline || pending) {
        await queueCompleteInspection({
          inspectionId,
          notes: inspectionNotes.trim() || undefined,
        });
        toast.success("Checklist completion queued for sync");
        return;
      }

      await completeInspection({
        inspectionId,
        notes: inspectionNotes.trim() || undefined,
      });
      toast.success("Checklist marked as completed");
      setShowCompletionCelebration(true);
      window.setTimeout(() => navigate("/history"), 1700);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to complete checklist");
    } finally {
      setCompletingInspection(false);
    }
  }

  async function handleStopInspection() {
    if (!inspectionId || !isOnline) {
      toast.error("Connect to the internet before stopping this checklist");
      return;
    }

    if (inspectionQueueItems.some(isOutboxActionable) || savingPhotos || unsaved.length > 0) {
      toast.error("Wait for pending checklist changes to finish syncing first");
      return;
    }

    setStoppingInspection(true);
    try {
      const result = await stopUnstartedInspection({ inspectionId });
      toast.success("Checklist stopped. It can be restarted later.");
      navigate(
        isAdmin && result.jobId
          ? `/schedule?jobId=${result.jobId}#dispatch-drawer`
          : isAdmin
            ? "/schedule"
            : "/my-schedule"
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to stop checklist");
    } finally {
      setStoppingInspection(false);
      setConfirmAction(null);
    }
  }

  if (inspectionView === undefined) {
    return (
      <div className="space-y-4">
        <div className="skeleton h-6 w-2/3 rounded" />
        <div className="skeleton h-4 w-full rounded" />
        <div className="skeleton h-20 rounded-xl" />
      </div>
    );
  }

  if (!inspectionView) {
    return <p className="text-slate-600">Checklist not found.</p>;
  }

  if (isCompletedAdminReview) {
    if (completedReview === undefined || financeReview === undefined) {
      return (
        <div className="space-y-4">
          <div className="skeleton h-6 w-2/3 rounded" />
          <div className="skeleton h-4 w-full rounded" />
          <div className="skeleton h-32 rounded-2xl" />
        </div>
      );
    }

    if (!completedReview) {
      return <p className="text-slate-600">Completed review not found.</p>;
    }

    return (
      <div className="animate-fade-in space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">
              {inspectionView.type}
            </p>
            <h1 className="text-2xl font-bold">{inspectionView.propertyName}</h1>
            <p className="text-sm text-slate-600">
              Completed checklists stay read-only for admin review and photo saving.
            </p>
          </div>
          <Link className="field-button secondary px-4" to="/history">
            Back to History
          </Link>
        </div>

        <InspectionFinancePanel
          approving={approvingFinance}
          onApprove={handleApproveFinance}
          onSave={handleSaveFinanceDraft}
          onUnlock={handleUnlockFinance}
          review={financeReview}
          saving={savingFinance}
          unlocking={unlockingFinance}
        />

        <CompletedInspectionReview review={completedReview} />
      </div>
    );
  }

  const selectedRoomSummary =
    inspectionView.roomInspections.find((room) => room._id === selectedRoomId) ?? null;
  const roomTasksComplete =
    selectedRoomView?.taskResults.every((task) => task.completed) ?? false;
  const roomHasEnoughPhotos =
    selectedRoomView !== undefined && selectedRoomView !== null
      ? selectedRoomView.photos.filter((photo) => !("hasConflict" in photo && photo.hasConflict)).length >=
        selectedRoomView.requiredPhotoMin
      : false;
  const canCompleteSelectedRoom =
    inspectionView.status !== "COMPLETED" &&
    selectedRoomView !== null &&
    selectedRoomView !== undefined &&
    roomTasksComplete &&
    roomHasEnoughPhotos && !savingByRoom[selectedRoomView._id] && !roomFailures.length &&
    selectedRoomView.status !== "COMPLETED";

  const hasNoRooms = inspectionView.roomInspections.length === 0;
  const nextPendingRoom = inspectionView.roomInspections.find((room) => room.status !== "COMPLETED");
  const roomsRemaining = totals.rooms - totals.completedRooms;
  const canCompleteInspection =
    inspectionView.status !== "COMPLETED" && !hasNoRooms && roomsRemaining === 0 && !savingPhotos && !unsaved.length;
  const showChecklistSyncStatus = !isOnline || inspectionQueueItems.length > 0;

  return (
    <div className="animate-fade-in space-y-5">
      {showCompletionCelebration ? (
        <div
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-5 backdrop-blur-sm"
          role="dialog"
        >
          <div className="animate-slide-up w-full max-w-md overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-2xl">
            <div className="bg-emerald-600 px-5 py-4 text-white">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5" />
                <p className="text-sm font-bold uppercase tracking-[0.18em]">Finished</p>
              </div>
            </div>
            <div className="p-6 text-center" ref={completionRewardRef} tabIndex={-1}>
              <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <CheckCircle2 className="h-12 w-12" />
              </div>
              <h2 className="mt-4 text-2xl font-bold text-slate-900">Checklist Complete</h2>
              <p className="mt-2 text-sm text-slate-600">
                {inspectionView.propertyName} is finished and saved for admin review.
              </p>
              <div className="mt-5 grid grid-cols-3 gap-2 text-sm">
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Rooms</p>
                  <p className="font-bold text-slate-900">{totals.rooms}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Tasks</p>
                  <p className="font-bold text-slate-900">{totals.totalTasks}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Photos</p>
                  <p className="font-bold text-slate-900">{totals.photos}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">
            {inspectionView.type}
          </p>
          <h1 className="text-2xl font-bold">{inspectionView.propertyName}</h1>
          <p className="text-sm text-slate-600">Status: {inspection?.status !== "COMPLETED" && inspectionView.status === "COMPLETED" ? "Finish saved on device · Awaiting confirmation" : inspectionView.status}</p>
        </div>
        <div className="max-w-sm rounded-2xl border border-border bg-white p-3 text-sm text-slate-600">
          {isOnline
            ? "Live sync active. Any queued field edits will replay automatically."
            : "Offline detected. Field edits are being queued on this device."}
        </div>
      </div>

      {inspectionView.canStop ? (
        <section className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
          {confirmAction === "stopInspection" ? (
            <div className="animate-slide-up flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-700">
                Stop this untouched checklist and return the job to scheduled status?
              </p>
              <div className="flex gap-2">
                <button
                  className="field-button danger px-4"
                  disabled={stoppingInspection}
                  onClick={() => void handleStopInspection()}
                  type="button"
                >
                  {stoppingInspection ? "Stopping..." : "Yes, Stop Checklist"}
                </button>
                <button
                  className="field-button ghost px-4"
                  disabled={stoppingInspection}
                  onClick={() => setConfirmAction(null)}
                  type="button"
                >
                  Keep Open
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-600">
                Started by mistake? You can stop it until any task, note, issue, room, or photo is marked.
              </p>
              <button
                className="field-button secondary px-4"
                disabled={
                  !isOnline ||
                  roomNotes.trim().length > 0 ||
                  inspectionNotes.trim().length > 0 ||
                  inspectionQueueItems.some(isOutboxActionable) ||
                  savingPhotos || unsaved.length > 0
                }
                onClick={() => setConfirmAction("stopInspection")}
                type="button"
              >
                Stop Checklist
              </button>
            </div>
          )}
        </section>
      ) : null}

      <section className="grid gap-3 md:grid-cols-5">
        <SummaryCard label="Rooms" value={`${totals.completedRooms}/${totals.rooms}`} />
        <SummaryCard label="Tasks" value={`${totals.completedTasks}/${totals.totalTasks}`} />
        <SummaryCard label="Issues" value={String(totals.issues)} />
        <SummaryCard label="Photos" value={String(totals.photos)} />
        <SummaryCard label="Selected Room" value={selectedRoomSummary?.roomName ?? "None"} />
      </section>

      {!hasNoRooms && nextPendingRoom ? (
        <section className="rounded-2xl border border-border bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">Field Progress</h2>
              <p className="text-sm text-slate-600">
                {roomsRemaining} room{roomsRemaining === 1 ? "" : "s"} remaining. Focus on one
                room at a time and move in order.
              </p>
            </div>
            <button
              className="field-button secondary px-4"
              onClick={() => setSelectedRoomId(nextPendingRoom._id)}
              type="button"
            >
              Jump to {nextPendingRoom.roomName}
            </button>
          </div>
        </section>
      ) : null}

      <section className="space-y-4">
        <section className="rounded-2xl border border-border bg-white p-4">
          <div className="mb-3">
            <h2 className="text-lg font-bold">Rooms</h2>
            <p className="text-sm text-slate-600">
              Select a room to open its tasks, photos, and notes. Selecting a different room closes the
              current one.
            </p>
          </div>
          {hasNoRooms ? (
            <div className="rounded-2xl border border-dashed border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
              <p className="font-semibold">No room templates were added to this checklist.</p>
              <p className="mt-2">
                This usually means the room/task template library is empty for the selected checklist
                type. New checklists only include rooms that have tasks configured.
              </p>
              <p className="mt-2">
                Admins can fix this in{" "}
                <Link className="font-semibold underline" to="/admin/templates">
                  Checklist Templates
                </Link>
                .
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {inspectionView.roomInspections.map((room) => {
                const isOpen = selectedRoomId === room._id;

                return (
                  <div
                    key={room._id}
                    id={`room-${room._id}`}
                    className={`overflow-hidden rounded-2xl border transition ${
                      isOpen ? "border-brand-500 bg-brand-50" : "border-border bg-slate-50"
                    }`}
                  >
                    <button
                      aria-expanded={isOpen}
                      className={`w-full p-3 text-left transition ${isOpen ? "" : "hover:bg-white"}`}
                      onClick={() => setSelectedRoomId((current) => (current === room._id ? null : room._id))}
                      type="button"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="font-semibold">{room.roomName}</p>
                            {isOpen ? (
                              <ChevronUp className="h-4 w-4 text-slate-500" />
                            ) : (
                              <ChevronDown className="h-4 w-4 text-slate-500" />
                            )}
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                              style={{ width: `${room.totalTasks > 0 ? (room.completedTasks / room.totalTasks) * 100 : 0}%` }}
                            />
                          </div>
                          <p className="mt-1 text-xs text-slate-500">
                            Tasks {room.completedTasks}/{room.totalTasks} | Photos {room.photoCount}/
                            {room.requiredPhotoMin}
                          </p>
                          {(room.issueCount ?? 0) > 0 ? (
                            <p className="mt-1 text-xs text-rose-700">
                              {room.issueCount} issue{room.issueCount === 1 ? "" : "s"} flagged
                            </p>
                          ) : null}
                          {room.status !== "COMPLETED" ? (
                            <p className="mt-1 text-xs text-amber-700">
                              {room.totalTasks - room.completedTasks} tasks left and{" "}
                              {Math.max(0, room.requiredPhotoMin - room.photoCount)} photos still needed
                            </p>
                          ) : (
                            <p className="mt-1 text-xs text-emerald-700">Room completed and ready.</p>
                          )}
                        </div>
                        <span
                          className={`rounded-full border px-2 py-1 text-[11px] font-semibold ${roomStatusTone(
                            room.status
                          )}`}
                        >
                          {room.status}
                        </span>
                      </div>
                    </button>

                    {isOpen ? (
                      <div className="border-t border-brand-100 bg-white p-4">
                        <InspectionRoomPanel
                          canCompleteRoom={canCompleteSelectedRoom}
                          completingRoomId={completingRoomId}
                          confirmAction={confirmAction}
                          inspectionStatus={inspectionView.status}
                          onCompleteRoom={handleCompleteRoom}
                          onPhotoUpload={handlePhotoUpload}
                          onRemovePhoto={handleRemovePhoto}
                          onSaveNotes={handleSaveNotes}
                          onTaskIssueSave={handleTaskIssueSave}
                          onTaskToggle={handleTaskToggle}
                          savingPhotoCount={savingByRoom[selectedRoomView?._id ?? ""] ?? 0}
                          unsavedPhotoCount={roomFailures.length}
                          onRetryPhotos={retryRoomPhotos}
                          photoKind={photoKind}
                          removingPhotoId={removingPhotoId}
                          room={selectedRoomView}
                          roomNotes={roomNotes}
                          savingIssueTaskId={savingIssueTaskId}
                          savingNotes={savingNotes}
                          savingTaskId={savingTaskId}
                          setConfirmAction={setConfirmAction}
                          setPhotoKind={setPhotoKind}
                          setRoomNotes={setRoomNotes}
                          setTaskIssueDrafts={setTaskIssueDrafts}
                          taskIssueDrafts={taskIssueDrafts}
                        />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {!selectedRoomId && !hasNoRooms ? (
          <div className="rounded-2xl border border-dashed border-border bg-white p-4 text-sm text-slate-500">
            Select a room to open its checklist steps.
          </div>
        ) : null}

        <section className="space-y-4">
          <div className="rounded-2xl border border-border bg-white p-4">
            <div className="mb-3">
              <h2 className="text-lg font-bold">Finalize Checklist</h2>
              <p className="text-sm text-slate-600">
                Complete the final checklist only after every room is marked complete.
              </p>
            </div>
            {roomsRemaining > 0 ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                Complete the remaining {roomsRemaining} room{roomsRemaining === 1 ? "" : "s"} before
                finishing the checklist.
              </div>
            ) : null}
            <textarea
              className="input min-h-28"
              disabled={inspectionView.status === "COMPLETED"}
              onChange={(event) => setInspectionNotes(event.target.value)}
              placeholder="Add overall inspection notes or shift summary"
              value={inspectionNotes}
            />
            {confirmAction === "completeInspection" ? (
              <div className="animate-slide-up mt-3 flex gap-2">
                <button
                  className="field-button danger flex-1 px-4"
                  disabled={!canCompleteInspection || completingInspection}
                  onClick={() => { setConfirmAction(null); void handleCompleteInspection(); }}
                  type="button"
                >
                  {completingInspection ? "Completing..." : "Complete Checklist"}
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
                className="field-button primary mt-3 w-full px-5"
                disabled={!canCompleteInspection || completingInspection}
                onClick={() => setConfirmAction("completeInspection")}
                type="button"
              >
                {completingInspection
                  ? "Completing Checklist..."
                  : inspectionView.status === "COMPLETED"
                    ? "Checklist Completed"
                    : "Complete Checklist"}
              </button>
            )}
          </div>
        </section>

        {showChecklistSyncStatus ? (
          <OfflineQueuePanel
            description="Your photos, tasks, notes, and room finishes save on this phone first and send automatically when signal returns."
            items={inspectionQueueItems}
            maxItems={4}
            title="Checklist Sync Status"
          />
        ) : null}
      </section>

    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-border bg-white p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="text-2xl font-bold">{value}</p>
    </div>
  );
}

















