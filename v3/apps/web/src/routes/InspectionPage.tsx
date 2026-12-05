import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { useNavigate, useParams } from "react-router-dom";
import type { Id } from "convex/_generated/dataModel";
import { api } from "convex/_generated/api";
import toast from "react-hot-toast";
import {
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ListChecks,
  PartyPopper,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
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

/** Room progress counts every task plus each required proof photo, so momentum builds with every tap. */
function roomPercent(room: Pick<RoomSummary, "status" | "completedTasks" | "totalTasks" | "photoCount" | "requiredPhotoMin">) {
  if (room.status === "COMPLETED") return 100;
  const units = room.totalTasks + room.requiredPhotoMin;
  if (units === 0) return 0;
  const done = room.completedTasks + Math.min(room.photoCount, room.requiredPhotoMin);
  return Math.round((done / units) * 100);
}

function overallPercent(rooms: RoomSummary[]) {
  let units = 0;
  let done = 0;
  for (const room of rooms) {
    const roomUnits = Math.max(1, room.totalTasks + room.requiredPhotoMin);
    units += roomUnits;
    done += room.status === "COMPLETED"
      ? roomUnits
      : room.completedTasks + Math.min(room.photoCount, room.requiredPhotoMin);
  }
  return units === 0 ? 0 : Math.min(100, Math.round((done / units) * 100));
}

function momentumCopy(percent: number, roomsRemaining: number) {
  if (percent >= 100 || roomsRemaining === 0) return "Every room is done — finalize below! 🎉";
  if (percent >= 75) return "Almost there — finish strong! 💪";
  if (percent >= 40) return "Great momentum — keep it rolling ✨";
  if (percent > 0) return "Nice start! Every tap counts.";
  return "Let's make it sparkle — open a room to begin.";
}

const CONFETTI_COLORS = ["#ec4899", "#10b981", "#f59e0b", "#38bdf8", "#a855f7", "#f472b6"];
const CONFETTI_PIECES = Array.from({ length: 30 }, (_, index) => ({
  left: (index * 37 + 7) % 100,
  delay: (index % 8) * 0.07,
  duration: 1.15 + ((index * 13) % 7) * 0.09,
  drift: ((index * 29) % 80) - 40,
  spin: 240 + ((index * 53) % 360),
  color: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
  shape: index % 3,
}));

const CELEBRATION_KEYFRAMES = `
@media (prefers-reduced-motion: no-preference) {
  @keyframes dz-confetti-fall {
    0% { opacity: 0; transform: translate3d(0, -24px, 0) rotate(0deg); }
    12% { opacity: 1; }
    100% { opacity: 0; transform: translate3d(var(--dz-drift), 360px, 0) rotate(var(--dz-spin)); }
  }
  @keyframes dz-pop {
    0% { opacity: 0; transform: scale(0.4); }
    60% { opacity: 1; transform: scale(1.12); }
    100% { opacity: 1; transform: scale(1); }
  }
  @keyframes dz-twinkle {
    0%, 100% { opacity: 0.25; transform: scale(0.6) rotate(0deg); }
    50% { opacity: 1; transform: scale(1.1) rotate(20deg); }
  }
}
`;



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
      requiredPhotos: rooms.reduce((sum, room) => sum + room.requiredPhotoMin, 0),
      percent: overallPercent(rooms),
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
          aria-labelledby="checklist-complete-heading"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-5 backdrop-blur-sm"
          role="dialog"
        >
          <style>{CELEBRATION_KEYFRAMES}</style>
          <div className="animate-slide-up relative w-full max-w-md overflow-hidden rounded-3xl border border-emerald-200 bg-white shadow-2xl">
            {/* Confetti burst — only rendered for motion-safe users */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 hidden overflow-hidden motion-safe:block">
              {CONFETTI_PIECES.map((piece, index) => (
                <span
                  key={index}
                  className="absolute top-0 block motion-safe:animate-[dz-confetti-fall_1.4s_cubic-bezier(0.2,0.7,0.4,1)_both]"
                  style={{
                    left: `${piece.left}%`,
                    width: piece.shape === 2 ? 4 : 8,
                    height: piece.shape === 1 ? 8 : 12,
                    borderRadius: piece.shape === 1 ? 9999 : 2,
                    background: piece.color,
                    animationDelay: `${piece.delay}s`,
                    animationDuration: `${piece.duration}s`,
                    ["--dz-drift" as string]: `${piece.drift}px`,
                    ["--dz-spin" as string]: `${piece.spin}deg`,
                  }}
                />
              ))}
            </div>
            <div className="relative bg-linear-to-br from-emerald-500 via-emerald-600 to-teal-600 px-5 py-4 text-white">
              <div className="flex items-center gap-2">
                <PartyPopper className="h-5 w-5" />
                <p className="text-sm font-extrabold uppercase tracking-[0.18em]">Finished</p>
              </div>
              <Sparkles aria-hidden="true" className="absolute right-5 top-3 h-5 w-5 text-emerald-100 motion-safe:animate-[dz-twinkle_1.6s_ease-in-out_infinite]" />
              <Sparkles aria-hidden="true" className="absolute right-12 top-7 h-3 w-3 text-white motion-safe:animate-[dz-twinkle_1.6s_ease-in-out_0.5s_infinite]" />
            </div>
            <div className="relative p-6 text-center" ref={completionRewardRef} tabIndex={-1}>
              <div className="relative mx-auto flex h-24 w-24 items-center justify-center">
                <span aria-hidden="true" className="absolute inset-0 rounded-full bg-emerald-200/70 motion-safe:animate-ping" />
                <span className="relative flex h-24 w-24 items-center justify-center rounded-full bg-linear-to-br from-emerald-100 to-emerald-200 text-emerald-700 shadow-inner motion-safe:animate-[dz-pop_0.55s_cubic-bezier(0.22,1,0.36,1)_both]">
                  <CheckCircle2 className="h-14 w-14" />
                </span>
              </div>
              <h2 className="mt-5 text-2xl font-extrabold tracking-tight text-slate-900" id="checklist-complete-heading">
                Checklist Complete
              </h2>
              <p className="mt-1 text-base font-bold text-emerald-700">
                {user?.name ? `Sparkling work, ${user.name.trim().split(/\s+/)[0]}!` : "Sparkling work!"} ✨
              </p>
              <p className="mt-2 text-sm text-slate-600">
                {inspectionView.propertyName} is finished and saved for admin review. Guests are going to love it.
              </p>
              <div className="mt-5 grid grid-cols-3 gap-2 text-sm">
                <div className="rounded-2xl bg-emerald-50 p-3 ring-1 ring-emerald-100">
                  <p className="text-xs font-semibold text-emerald-700">Rooms</p>
                  <p className="text-xl font-extrabold text-slate-900">{totals.rooms}</p>
                </div>
                <div className="rounded-2xl bg-emerald-50 p-3 ring-1 ring-emerald-100">
                  <p className="text-xs font-semibold text-emerald-700">Tasks</p>
                  <p className="text-xl font-extrabold text-slate-900">{totals.totalTasks}</p>
                </div>
                <div className="rounded-2xl bg-emerald-50 p-3 ring-1 ring-emerald-100">
                  <p className="text-xs font-semibold text-emerald-700">Photos</p>
                  <p className="text-xl font-extrabold text-slate-900">{totals.photos}</p>
                </div>
              </div>
              {totals.issues > 0 ? (
                <p className="mt-3 text-xs font-semibold text-rose-700">
                  {totals.issues} issue{totals.issues === 1 ? "" : "s"} flagged for follow-up — thanks for catching {totals.issues === 1 ? "it" : "them"}!
                </p>
              ) : (
                <p className="mt-3 text-xs font-semibold text-slate-500">No issues flagged. Spotless. 🧽</p>
              )}
            </div>
          </div>
        </div>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">
            {inspectionView.type}
          </p>
          <h1 className="text-2xl font-extrabold tracking-tight">{inspectionView.propertyName}</h1>
          <p className="text-sm text-slate-600">Status: {inspection?.status !== "COMPLETED" && inspectionView.status === "COMPLETED" ? "Finish saved on device · Awaiting confirmation" : inspectionView.status}</p>
        </div>
        <div
          className={`inline-flex max-w-sm items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${
            isOnline
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 flex-shrink-0 rounded-full ${isOnline ? "bg-emerald-500" : "bg-amber-500 motion-safe:animate-pulse"}`}
          />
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

      {/* ── Sticky progress HUD ── */}
      <section
        aria-label="Checklist progress"
        className="sticky top-2 z-30 rounded-3xl border border-border bg-white/95 p-3 shadow-lg shadow-slate-900/5 backdrop-blur"
      >
        <div className="flex items-center gap-3">
          <ProgressRing percent={totals.percent} />
          <div className="min-w-0 flex-1">
            <p aria-live="polite" className="truncate text-sm font-extrabold text-slate-900">
              {hasNoRooms ? "No rooms on this checklist yet" : momentumCopy(totals.percent, roomsRemaining)}
            </p>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full transition-[width] duration-500 ease-out ${
                  totals.percent >= 100
                    ? "bg-emerald-500"
                    : "bg-linear-to-r from-brand-500 via-fuchsia-500 to-emerald-500 bg-[length:200%_100%] motion-safe:animate-[dz-hud-shimmer_3s_linear_infinite]"
                }`}
                style={{ width: `${Math.max(totals.percent, totals.percent > 0 ? 4 : 0)}%` }}
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
              <HudStat
                done={totals.rooms > 0 && totals.completedRooms === totals.rooms}
                label="Rooms"
                value={`${totals.completedRooms}/${totals.rooms}`}
              />
              <HudStat
                done={totals.totalTasks > 0 && totals.completedTasks === totals.totalTasks}
                label="Tasks"
                value={`${totals.completedTasks}/${totals.totalTasks}`}
              />
              <HudStat
                done={totals.requiredPhotos > 0 && totals.photos >= totals.requiredPhotos}
                label="Photos"
                value={String(totals.photos)}
              />
              {totals.issues > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-rose-700 ring-1 ring-rose-200">
                  <TriangleAlert aria-hidden="true" className="h-3 w-3" />
                  {totals.issues} issue{totals.issues === 1 ? "" : "s"}
                </span>
              ) : null}
            </div>
          </div>
        </div>
        {!hasNoRooms && nextPendingRoom && selectedRoomId !== nextPendingRoom._id ? (
          <button
            className="mt-2.5 flex min-h-[44px] w-full items-center justify-between gap-2 rounded-2xl bg-brand-50 px-3 py-2 text-left text-sm font-bold text-brand-800 ring-1 ring-brand-200 transition hover:bg-brand-100 motion-safe:active:scale-[0.99]"
            onClick={() => {
              setSelectedRoomId(nextPendingRoom._id);
              requestAnimationFrame(() =>
                document
                  .getElementById(`room-${nextPendingRoom._id}`)
                  ?.scrollIntoView({ behavior: "smooth", block: "start" })
              );
            }}
            type="button"
          >
            <span className="min-w-0 truncate">
              Jump to {nextPendingRoom.roomName}
              <span className="ml-1.5 font-semibold text-brand-600">
                · {roomsRemaining} room{roomsRemaining === 1 ? "" : "s"} left
              </span>
            </span>
            <ArrowRight aria-hidden="true" className="h-4 w-4 flex-shrink-0" />
          </button>
        ) : selectedRoomSummary ? (
          <p className="mt-2 truncate px-1 text-xs font-semibold text-slate-500">
            Working in <span className="text-brand-700">{selectedRoomSummary.roomName}</span>
          </p>
        ) : null}
        <style>{`@media (prefers-reduced-motion: no-preference) { @keyframes dz-hud-shimmer { 0% { background-position: 0% 50%; } 100% { background-position: 200% 50%; } } }`}</style>
      </section>

      <section className="space-y-4">
        <section className="rounded-3xl border border-border bg-white p-4">
          <div className="mb-3 flex items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold tracking-tight">Rooms</h2>
              <p className="text-sm text-slate-600">
                Tap a room to open its tasks, photos, and notes. One room at a time keeps things quick.
              </p>
            </div>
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
            <div className="space-y-2.5">
              {inspectionView.roomInspections.map((room, roomIndex) => {
                const isOpen = selectedRoomId === room._id;
                const isDone = room.status === "COMPLETED";
                const percent = roomPercent(room);
                const tasksDone = room.totalTasks > 0 && room.completedTasks >= room.totalTasks;
                const photosMet = room.photoCount >= room.requiredPhotoMin;

                return (
                  <div
                    key={room._id}
                    id={`room-${room._id}`}
                    className={`scroll-mt-40 overflow-hidden rounded-2xl border transition-all duration-200 ${
                      isOpen
                        ? "border-brand-500 bg-white shadow-md shadow-brand-500/10 ring-2 ring-brand-200"
                        : isDone
                          ? "border-emerald-300 bg-emerald-50/70 shadow-[0_0_0_3px_rgba(16,185,129,0.10),0_10px_24px_-14px_rgba(16,185,129,0.55)]"
                          : "border-border bg-white hover:border-brand-300"
                    }`}
                  >
                    <button
                      aria-expanded={isOpen}
                      className="flex min-h-[68px] w-full items-center gap-3 p-3 text-left transition motion-safe:active:scale-[0.995]"
                      onClick={() => setSelectedRoomId((current) => (current === room._id ? null : room._id))}
                      type="button"
                    >
                      <span
                        aria-hidden="true"
                        className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-sm font-extrabold transition ${
                          isDone
                            ? "bg-emerald-500 text-white shadow-md shadow-emerald-500/30"
                            : isOpen
                              ? "bg-brand-600 text-white"
                              : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {isDone ? <Check className="h-5 w-5" strokeWidth={3} /> : roomIndex + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className={`truncate font-bold ${isDone ? "text-emerald-900" : "text-slate-900"}`}>
                            {room.roomName}
                          </p>
                          {isDone ? (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-emerald-700">
                              Done
                            </span>
                          ) : null}
                          <span className="ml-auto flex-shrink-0 text-slate-400">
                            {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                          <div
                            className={`h-full rounded-full transition-[width] duration-500 ease-out ${
                              isDone ? "bg-emerald-500" : "bg-linear-to-r from-brand-500 to-emerald-500"
                            }`}
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] font-bold">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ring-1 ${
                              tasksDone || isDone
                                ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                                : "bg-slate-50 text-slate-600 ring-slate-200"
                            }`}
                          >
                            <ListChecks aria-hidden="true" className="h-3 w-3" />
                            Tasks {room.completedTasks}/{room.totalTasks}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ring-1 ${
                              photosMet || isDone
                                ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                                : "bg-slate-50 text-slate-600 ring-slate-200"
                            }`}
                          >
                            <Camera aria-hidden="true" className="h-3 w-3" />
                            Photos {room.photoCount}/{room.requiredPhotoMin}
                          </span>
                          {(room.issueCount ?? 0) > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-rose-700 ring-1 ring-rose-200">
                              <TriangleAlert aria-hidden="true" className="h-3 w-3" />
                              {room.issueCount} issue{room.issueCount === 1 ? "" : "s"} flagged
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </button>

                    {isOpen ? (
                      <div className="animate-slide-up border-t border-brand-100 bg-white p-4">
                        <InspectionRoomPanel
                          canCompleteRoom={canCompleteSelectedRoom}
                          completingRoomId={completingRoomId}
                          confirmAction={confirmAction}
                          inspectionStatus={inspectionView.status}
                          isOnline={isOnline}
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
          <div className="rounded-2xl border border-dashed border-border bg-white p-4 text-center text-sm text-slate-500">
            Select a room to open its checklist steps.
          </div>
        ) : null}

        <section className="space-y-4">
          <div
            className={`rounded-3xl border p-4 transition ${
              canCompleteInspection
                ? "border-emerald-300 bg-linear-to-b from-emerald-50 to-white shadow-[0_0_0_3px_rgba(16,185,129,0.10)]"
                : "border-border bg-white"
            }`}
          >
            <div className="mb-3">
              <h2 className="text-lg font-extrabold tracking-tight">Finalize Checklist</h2>
              <p className="text-sm text-slate-600">
                Complete the final checklist only after every room is marked complete.
              </p>
            </div>
            {roomsRemaining > 0 ? (
              <div className="mb-3 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                Complete the remaining {roomsRemaining} room{roomsRemaining === 1 ? "" : "s"} before
                finishing the checklist.
              </div>
            ) : canCompleteInspection ? (
              <div className="mb-3 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-white p-3 text-sm font-bold text-emerald-800">
                <PartyPopper aria-hidden="true" className="h-4 w-4 flex-shrink-0" />
                Every room is done — add a quick summary and finish strong!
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
                  className="min-h-[48px] flex-1 rounded-2xl bg-emerald-600 px-4 font-extrabold text-white shadow-md shadow-emerald-600/25 transition hover:bg-emerald-700 motion-safe:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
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
                className={`mt-3 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl px-5 font-extrabold transition duration-150 motion-safe:active:scale-[0.98] disabled:cursor-not-allowed ${
                  canCompleteInspection
                    ? "bg-linear-to-r from-emerald-500 to-emerald-600 text-white shadow-lg shadow-emerald-600/25 hover:from-emerald-600 hover:to-emerald-700"
                    : "bg-slate-100 text-slate-400"
                }`}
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

function ProgressRing({ percent }: { percent: number }) {
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const complete = clamped >= 100;
  return (
    <div
      aria-label={`${clamped}% complete`}
      aria-valuemax={100}
      aria-valuemin={0}
      aria-valuenow={clamped}
      className="relative h-14 w-14 flex-shrink-0"
      role="progressbar"
    >
      <svg aria-hidden="true" className="h-14 w-14 -rotate-90" viewBox="0 0 56 56">
        <defs>
          <linearGradient id="dz-hud-ring" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0%" stopColor="#ec4899" />
            <stop offset="100%" stopColor="#10b981" />
          </linearGradient>
        </defs>
        <circle cx="28" cy="28" fill="none" r={radius} stroke="#f1f5f9" strokeWidth="6" />
        <circle
          cx="28"
          cy="28"
          fill="none"
          r={radius}
          stroke={complete ? "#10b981" : "url(#dz-hud-ring)"}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped / 100)}
          strokeLinecap="round"
          strokeWidth="6"
          style={{ transition: "stroke-dashoffset 500ms cubic-bezier(0.22, 1, 0.36, 1)" }}
        />
      </svg>
      <span
        className={`absolute inset-0 flex items-center justify-center text-[13px] font-extrabold tabular-nums ${
          complete ? "text-emerald-600" : "text-slate-900"
        }`}
      >
        {complete ? <Check className="h-6 w-6" strokeWidth={3} /> : `${clamped}%`}
      </span>
    </div>
  );
}

function HudStat({ label, value, done }: { label: string; value: string; done: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ring-1 transition-colors ${
        done ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-slate-50 text-slate-600 ring-slate-200"
      }`}
    >
      {done ? <Check aria-hidden="true" className="h-3 w-3" strokeWidth={3} /> : null}
      <span className="font-semibold">{label}</span>
      <span className="tabular-nums text-slate-900">{value}</span>
    </span>
  );
}
