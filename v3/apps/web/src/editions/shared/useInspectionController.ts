import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConvex, useMutation, useQuery } from "convex/react";
import { useNavigate } from "react-router-dom";
import type { Id } from "convex/_generated/dataModel";
import { api } from "convex/_generated/api";
import toast from "react-hot-toast";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useCachedQuery } from "@/hooks/useCachedQuery";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { useOutboxItems } from "@/hooks/useOutboxItems";
import { useWakeLock } from "@/hooks/useWakeLock";
import { useOfflineSync } from "@/app/OfflineSyncProvider";
import { isLikelyNetworkFailure } from "@/lib/offlineReplay";
import {
  getOutboxItems,
  isOutboxActionable,
  queueCompleteInspection,
  queueCompleteRoom,
  queueRemovePhoto,
  queueSetTaskCompleted,
  queueSetTaskIssue,
  queueUpdateRoomNotes,
  queueUploadPhoto,
  removeQueuedLocalPhoto,
  type PhotoKind,
} from "@/lib/offlineOutbox";
import { getNextHydratedDraft } from "@/lib/draftHydration";
import { applyInspectionOutboxOverlay } from "@/lib/offlineInspectionState";
import { saveCapturedPhoto } from "@/lib/photoUploadOptimization";
import { writeCacheBatch } from "@/lib/offlineCache";
import { OFFLINE_CACHE_KEYS } from "@/lib/offlinePrewarmer";
import {
  getProvisionalChecklist,
  isProvisionalInspectionId,
  provisionalRecordToViews,
  type ProvisionalChecklistRecord,
} from "@/lib/offlineProvisionalChecklist";
import { captureNativePhotos, triggerHaptic } from "@/lib/nativeBridge";
import type {
  CelebrationSignal,
  CompletedReviewData,
  InspectionDetailView,
  InspectionFinanceReview,
  RoomDetailView,
  RoomSummaryItem,
} from "@/editions/shared/types";

type UnsavedCapture = { file: File; kind: PhotoKind; roomId: string; ownerId: string };

type OptimisticOverlay = {
  taskCompleted: Record<string, { roomId: string; completed: boolean; baseCompleted: boolean }>;
  taskIssue: Record<
    string,
    { roomId: string; hasIssue: boolean; issueNotes?: string; baseHasIssue: boolean }
  >;
  roomNotes: Record<string, string>;
  completedRoomIds: Record<string, boolean>;
};

const EMPTY_OPTIMISTIC: OptimisticOverlay = {
  taskCompleted: {},
  taskIssue: {},
  roomNotes: {},
  completedRoomIds: {},
};

/**
 * On lie-fi the Convex client can keep a mutation pending instead of failing.
 * 5s keeps optimistic work snappy and transitions cleanly to durable outbox
 * replay (every checklist mutation used here is idempotent).
 */
const ONLINE_MUTATION_TIMEOUT_MS = 5_000;
const SAVED_ON_PHONE_MESSAGE = "Saved on phone — will sync automatically";

async function withNetworkTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Network timeout: the server did not confirm in time")),
          ONLINE_MUTATION_TIMEOUT_MS
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function parseFinanceDraftValue(value: string) {
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function computeRoomPercent(
  room: Pick<
    RoomSummaryItem,
    "status" | "completedTasks" | "totalTasks" | "photoCount" | "requiredPhotoMin"
  >
) {
  if (room.status === "COMPLETED") return 100;
  const units = room.totalTasks + room.requiredPhotoMin;
  if (units === 0) return 0;
  const done = room.completedTasks + Math.min(room.photoCount, room.requiredPhotoMin);
  return Math.round((done / units) * 100);
}

export function computeOverallPercent(rooms: RoomSummaryItem[]) {
  let units = 0;
  let done = 0;
  for (const room of rooms) {
    const roomUnits = Math.max(1, room.totalTasks + room.requiredPhotoMin);
    units += roomUnits;
    done +=
      room.status === "COMPLETED"
        ? roomUnits
        : room.completedTasks + Math.min(room.photoCount, room.requiredPhotoMin);
  }
  return units === 0 ? 0 : Math.min(100, Math.round((done / units) * 100));
}

export function getMomentumHeadline(percent: number, roomsRemaining: number) {
  if (percent >= 100 || roomsRemaining === 0) return "Every room sparkles — ready to finish!";
  if (percent >= 75) return "Home stretch — finish strong!";
  if (percent >= 40) return "Awesome rhythm — keep flowing!";
  if (percent > 0) return "Great start! Every tap builds shine.";
  return "Ready to make this home dazzle!";
}

function applyOptimisticOverlay(
  inspection: InspectionDetailView | null | undefined,
  selectedRoom: RoomDetailView | null | undefined,
  optimistic: OptimisticOverlay
): {
  inspection: InspectionDetailView | null | undefined;
  selectedRoom: RoomDetailView | null | undefined;
} {
  if (!inspection) {
    return { inspection, selectedRoom };
  }

  const hasTaskDeltas = Object.keys(optimistic.taskCompleted).length > 0;
  const hasIssueDeltas = Object.keys(optimistic.taskIssue).length > 0;
  const hasNotes = Object.keys(optimistic.roomNotes).length > 0;
  const hasCompletedRooms = Object.keys(optimistic.completedRoomIds).length > 0;

  if (!hasTaskDeltas && !hasIssueDeltas && !hasNotes && !hasCompletedRooms) {
    return { inspection, selectedRoom };
  }

  const taskDeltaByRoom = new Map<string, number>();
  for (const entry of Object.values(optimistic.taskCompleted)) {
    const delta =
      entry.completed === entry.baseCompleted ? 0 : entry.completed ? 1 : -1;
    if (delta !== 0) {
      taskDeltaByRoom.set(entry.roomId, (taskDeltaByRoom.get(entry.roomId) ?? 0) + delta);
    }
  }

  const issueDeltaByRoom = new Map<string, number>();
  for (const entry of Object.values(optimistic.taskIssue)) {
    const delta = entry.hasIssue === entry.baseHasIssue ? 0 : entry.hasIssue ? 1 : -1;
    if (delta !== 0) {
      issueDeltaByRoom.set(entry.roomId, (issueDeltaByRoom.get(entry.roomId) ?? 0) + delta);
    }
  }

  const nextInspection: InspectionDetailView = {
    ...inspection,
    roomInspections: inspection.roomInspections.map((room) => ({
      ...room,
      status: optimistic.completedRoomIds[room._id] ? "COMPLETED" : room.status,
      notes: optimistic.roomNotes[room._id] ?? room.notes,
      completedTasks: Math.max(
        0,
        Math.min(room.totalTasks, room.completedTasks + (taskDeltaByRoom.get(room._id) ?? 0))
      ),
      issueCount: Math.max(0, (room.issueCount ?? 0) + (issueDeltaByRoom.get(room._id) ?? 0)),
    })),
  };

  if (!selectedRoom) {
    return { inspection: nextInspection, selectedRoom };
  }

  const nextSelectedRoom: RoomDetailView = {
    ...selectedRoom,
    status: optimistic.completedRoomIds[selectedRoom._id] ? "COMPLETED" : selectedRoom.status,
    notes: optimistic.roomNotes[selectedRoom._id] ?? selectedRoom.notes,
    taskResults: selectedRoom.taskResults.map((task) => {
      const optComplete = optimistic.taskCompleted[task._id];
      const optIssue = optimistic.taskIssue[task._id];
      return {
        ...task,
        completed: optComplete ? optComplete.completed : task.completed,
        hasIssue: optIssue ? optIssue.hasIssue : task.hasIssue,
        issueNotes: optIssue ? optIssue.issueNotes : task.issueNotes,
      };
    }),
  };

  return { inspection: nextInspection, selectedRoom: nextSelectedRoom };
}

export function useInspectionController(inspectionId: Id<"inspections"> | undefined) {
  const convex = useConvex();
  const navigate = useNavigate();
  const { user, isAdmin } = useCurrentUser();
  const isOnline = useNetworkStatus();
  const { items: outboxItems } = useOutboxItems();
  const { flushNow } = useOfflineSync();

  const isProvisional = isProvisionalInspectionId(inspectionId);

  // Kick the outbox right away so online work shows up live on other devices.
  const kickSync = useCallback(() => {
    void flushNow({ manual: false }).catch(() => undefined);
  }, [flushNow]);

  // Local provisional checklist (started offline with cached templates)
  const [provisionalState, setProvisionalState] = useState<{
    id: string | null;
    loaded: boolean;
    record: ProvisionalChecklistRecord | null;
  }>({ id: null, loaded: false, record: null });

  useEffect(() => {
    if (!isProvisional || !inspectionId) {
      setProvisionalState({ id: null, loaded: true, record: null });
      return;
    }

    let cancelled = false;
    const load = () => {
      void getProvisionalChecklist(String(inspectionId)).then((record) => {
        if (cancelled) return;
        if (record?.syncedServerInspectionId) {
          navigate(`/checklists/${record.syncedServerInspectionId}`, { replace: true });
          return;
        }
        setProvisionalState({ id: String(inspectionId), loaded: true, record });
      });
    };

    load();
    const onProvisionalChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ localInspectionId?: string; serverInspectionId?: string }>)
        .detail;
      if (detail?.localInspectionId === inspectionId && detail.serverInspectionId) {
        navigate(`/checklists/${detail.serverInspectionId}`, { replace: true });
        return;
      }
      load();
    };
    window.addEventListener("dazzle:provisional-changed", onProvisionalChanged);
    return () => {
      cancelled = true;
      window.removeEventListener("dazzle:provisional-changed", onProvisionalChanged);
    };
  }, [inspectionId, isProvisional, navigate]);

  const provisionalViews = useMemo(
    () => (provisionalState.record ? provisionalRecordToViews(provisionalState.record) : null),
    [provisionalState.record]
  );

  // Cached Convex query for real inspections: renders in 0ms on reopen or offline!
  const { data: queriedInspection, isFromCache: isInspectionFromCache } = useCachedQuery(
    api.inspections.getById,
    inspectionId && !isProvisional ? { inspectionId } : "skip",
    {
      cacheKey: inspectionId && !isProvisional ? OFFLINE_CACHE_KEYS.inspection(inspectionId) : null,
      category: "inspection",
      userId: user?._id ?? null,
    }
  );

  const inspection = (
    isProvisional
      ? provisionalState.loaded && provisionalState.id === inspectionId
        ? provisionalViews?.inspection ?? null
        : undefined
      : queriedInspection
  ) as InspectionDetailView | null | undefined;

  const [selectedRoomId, setSelectedRoomId] = useState<Id<"roomInspections"> | null>(null);
  const hasAutoSelectedRoomRef = useRef<string | null>(null);

  const isCompletedAdminReview = Boolean(
    !isProvisional && isAdmin && inspection?.status === "COMPLETED"
  );

  const { data: queriedSelectedRoom } = useCachedQuery(
    api.roomInspections.getById,
    !isProvisional && !isCompletedAdminReview && selectedRoomId
      ? { roomInspectionId: selectedRoomId }
      : "skip",
    {
      cacheKey:
        !isProvisional && selectedRoomId ? OFFLINE_CACHE_KEYS.roomDetail(selectedRoomId) : null,
      category: "room",
      userId: user?._id ?? null,
    }
  );

  const selectedRoom = (
    isProvisional
      ? selectedRoomId && provisionalViews
        ? provisionalViews.roomsById[String(selectedRoomId)] ?? null
        : undefined
      : queriedSelectedRoom
  ) as RoomDetailView | null | undefined;

  // Keep phone screen awake while actively running a checklist
  useWakeLock(Boolean(inspection && inspection.status === "IN_PROGRESS"));

  // Proactively warm ALL rooms of this inspection into IndexedDB + memory the moment
  // the checklist opens online, so switching rooms is 0ms instant & 100% offline-ready!
  const warmedInspectionRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      !inspectionId ||
      isProvisional ||
      !isOnline ||
      !user?._id ||
      !inspection ||
      inspection.status === "COMPLETED" ||
      warmedInspectionRef.current === String(inspectionId)
    ) {
      return;
    }
    warmedInspectionRef.current = String(inspectionId);
    let cancelled = false;

    void (async () => {
      try {
        const full = (await convex.query(api.inspections.getFullById, {
          inspectionId,
        })) as { roomDetails?: RoomDetailView[] } | null;
        if (cancelled || !full?.roomDetails?.length) return;
        await writeCacheBatch(
          full.roomDetails.map((room) => ({
            cacheKey: OFFLINE_CACHE_KEYS.roomDetail(room._id),
            data: room,
            category: "room" as const,
          })),
          user._id
        );
      } catch {
        // Fallback for older backend deployments without `getFullById`: prefetch each room.
        const roomsToWarm = inspection.roomInspections.filter(
          (room) => room._id !== selectedRoomId
        );
        for (let i = 0; i < roomsToWarm.length && !cancelled; i += 3) {
          const slice = roomsToWarm.slice(i, i + 3);
          const loaded = await Promise.all(
            slice.map((room) =>
              convex
                .query(api.roomInspections.getById, { roomInspectionId: room._id })
                .catch(() => null)
            )
          );
          const entries = loaded
            .filter((room): room is NonNullable<typeof room> => Boolean(room))
            .map((room) => ({
              cacheKey: OFFLINE_CACHE_KEYS.roomDetail(room._id),
              data: room,
              category: "room" as const,
            }));
          if (!cancelled && entries.length > 0) {
            await writeCacheBatch(entries, user._id);
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [convex, inspection, inspectionId, isOnline, isProvisional, selectedRoomId, user?._id]);

  const completedReview = useQuery(
    api.inspections.getCompletedReview,
    !isProvisional && inspectionId && isCompletedAdminReview ? { inspectionId } : "skip"
  ) as CompletedReviewData | null | undefined;

  const financeReview = useQuery(
    api.finance.getInspectionReview,
    !isProvisional && inspectionId && isCompletedAdminReview ? { inspectionId } : "skip"
  ) as InspectionFinanceReview | null | undefined;

  const completeInspectionMut = useMutation(api.inspections.complete);
  const stopUnstartedInspectionMut = useMutation(api.inspections.stopUnstarted);
  const setTaskCompletedMut = useMutation(api.taskResults.setCompleted);
  const setTaskIssueMut = useMutation(api.taskResults.setIssue);
  const updateRoomNotesMut = useMutation(api.roomInspections.updateNotes);
  const completeRoomMut = useMutation(api.roomInspections.complete);
  const removePhotoMut = useMutation(api.photos.remove);

  const saveJobFinancialDraftMut = useMutation(api.finance.saveJobFinancialDraft);
  const approveJobFinancialMut = useMutation(api.finance.approveJobFinancial);
  const unlockJobFinancialMut = useMutation(api.finance.unlockJobFinancial);
  const setJobBillingModeOverrideMut = useMutation(api.finance.setJobBillingModeOverride);

  const [optimistic, setOptimistic] = useState<OptimisticOverlay>(EMPTY_OPTIMISTIC);
  const [roomNotes, setRoomNotes] = useState("");
  const [inspectionNotes, setInspectionNotes] = useState("");
  const [taskIssueDrafts, setTaskIssueDrafts] = useState<Record<string, string>>({});
  const [photoKind, setPhotoKind] = useState<PhotoKind>("AFTER");
  // Keep savingTaskId null during optimistic taps so rapid multi-task tapping never blocks!
  const [savingTaskId] = useState<Id<"taskResults"> | null>(null);
  const [savingIssueTaskId, setSavingIssueTaskId] = useState<Id<"taskResults"> | null>(null);
  const [savingNotes, setSavingNotes] = useState(false);
  const [removingPhotoId, setRemovingPhotoId] = useState<Id<"photos"> | null>(null);
  const [completingRoomId, setCompletingRoomId] = useState<Id<"roomInspections"> | null>(null);
  const [completingInspection, setCompletingInspection] = useState(false);
  const [stoppingInspection, setStoppingInspection] = useState(false);
  const [showCompletionCelebration, setShowCompletionCelebration] = useState(false);
  const [awaitingCompletionFor, setAwaitingCompletionFor] = useState<string | null>(null);
  const [savingFinance, setSavingFinance] = useState(false);
  const [approvingFinance, setApprovingFinance] = useState(false);
  const [unlockingFinance, setUnlockingFinance] = useState(false);
  const [updatingBillingMode, setUpdatingBillingMode] = useState(false);
  const [savingByRoom, setSavingByRoom] = useState<Record<string, number>>({});
  const [unsaved, setUnsaved] = useState<UnsavedCapture[]>([]);
  const [celebration, setCelebration] = useState<CelebrationSignal | null>(null);

  const lastHydratedRoomNotes = useRef("");
  const lastHydratedRoomId = useRef<string | null>(null);
  const lastHydratedInspectionNotes = useRef("");
  const lastHydratedInspectionId = useRef<string | null>(null);

  // Clear optimistic overlay when switching checklists.
  useEffect(() => {
    setOptimistic(EMPTY_OPTIMISTIC);
  }, [inspectionId]);

  const fireCelebration = useCallback(
    (kind: CelebrationSignal["kind"], message: string) => {
      setCelebration((prev) => ({
        seq: (prev?.seq ?? 0) + 1,
        kind,
        message,
      }));
    },
    []
  );

  // Deduplicate pending outbox photos when server ack arrived with matching localPhotoId
  const overlayOutboxItems = useMemo(() => {
    const serverLocalPhotoIds = new Set(
      (selectedRoom?.photos ?? []).flatMap((photo) =>
        photo.localPhotoId ? [photo.localPhotoId] : []
      )
    );
    if (serverLocalPhotoIds.size === 0) return outboxItems;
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

  const withOptimistic = useMemo(
    () =>
      applyOptimisticOverlay(
        inspectionOverlay.inspection as InspectionDetailView | null | undefined,
        inspectionOverlay.selectedRoom as RoomDetailView | null | undefined,
        optimistic
      ),
    [inspectionOverlay.inspection, inspectionOverlay.selectedRoom, optimistic]
  );

  const inspectionView = withOptimistic.inspection;
  const selectedRoomView = withOptimistic.selectedRoom;

  const savingPhotos = Object.values(savingByRoom).some(Boolean);
  const roomFailures = useMemo(
    () =>
      unsaved.filter(
        (capture) => capture.roomId === selectedRoomId && capture.ownerId === user?._id
      ),
    [selectedRoomId, unsaved, user?._id]
  );

  const inspectionQueueItems = useMemo(() => {
    if (!inspectionId) return [];
    return outboxItems.filter((item) => {
      if (item.type === "UPDATE_MY_JOB_STATUS") {
        return false;
      }
      if (item.type === "CREATE_INSPECTION") {
        return isProvisional && item.payload.localInspectionId === inspectionId;
      }
      return "inspectionId" in item.payload && item.payload.inspectionId === inspectionId;
    });
  }, [inspectionId, isProvisional, outboxItems]);

  const totals = useMemo(() => {
    const rooms = inspectionView?.roomInspections ?? [];
    return {
      rooms: rooms.length,
      completedRooms: rooms.filter((r) => r.status === "COMPLETED").length,
      totalTasks: rooms.reduce((sum, r) => sum + r.totalTasks, 0),
      completedTasks: rooms.reduce((sum, r) => sum + r.completedTasks, 0),
      issues: rooms.reduce((sum, r) => sum + (r.issueCount ?? 0), 0),
      photos: rooms.reduce((sum, r) => sum + r.photoCount, 0),
      requiredPhotos: rooms.reduce((sum, r) => sum + r.requiredPhotoMin, 0),
      percent: computeOverallPercent(rooms),
    };
  }, [inspectionView]);

  // Auto-open the first incomplete room on initial checklist open so workers never see an empty state!
  useEffect(() => {
    if (!inspectionView || inspectionView.roomInspections.length === 0) {
      setSelectedRoomId(null);
      return;
    }

    if (hasAutoSelectedRoomRef.current !== inspectionView._id) {
      hasAutoSelectedRoomRef.current = inspectionView._id;
      const firstPending = inspectionView.roomInspections.find((r) => r.status !== "COMPLETED");
      setSelectedRoomId((firstPending ?? inspectionView.roomInspections[0]!)._id);
      return;
    }

    if (
      selectedRoomId &&
      !inspectionView.roomInspections.some((room) => room._id === selectedRoomId)
    ) {
      const firstPending = inspectionView.roomInspections.find((r) => r.status !== "COMPLETED");
      setSelectedRoomId((firstPending ?? inspectionView.roomInspections[0]!)._id);
    }
  }, [inspectionView, selectedRoomId]);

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
  }, [selectedRoomView?._id]);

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

  const toggleTask = useCallback(
    async (taskResultId: Id<"taskResults">, completed: boolean) => {
      if (!inspectionId || !selectedRoomView) return;
      const roomId = selectedRoomView._id;
      const baseTask = (
        inspectionOverlay.selectedRoom as RoomDetailView | null | undefined
      )?.taskResults.find((c) => c._id === taskResultId);
      const currentTask = selectedRoomView.taskResults.find((c) => c._id === taskResultId);
      const baseCompleted = baseTask?.completed ?? currentTask?.completed ?? !completed;

      // Instant frame-0 visual & haptic response!
      const remainingAfter = completed
        ? selectedRoomView.taskResults.filter((t) => t._id !== taskResultId && !t.completed).length
        : 1;
      triggerHaptic(completed && remainingAfter === 0 ? "success" : "light");
      if (completed) {
        fireCelebration(
          "task",
          remainingAfter === 0 ? "All room tasks checked!" : "Nice check!"
        );
      }

      if (!isOnline || isProvisional) {
        await queueSetTaskCompleted({
          inspectionId,
          roomInspectionId: roomId,
          taskResultId,
          completed,
          previousCompleted: baseCompleted,
        });
        return;
      }

      // Apply instant optimistic overlay while mutation confirms in background.
      setOptimistic((prev) => ({
        ...prev,
        taskCompleted: {
          ...prev.taskCompleted,
          [taskResultId]: { roomId, completed, baseCompleted },
        },
      }));

      try {
        await withNetworkTimeout(setTaskCompletedMut({ taskResultId, completed }));
        setOptimistic((prev) => {
          const next = { ...prev.taskCompleted };
          if (next[taskResultId]?.completed === completed) {
            delete next[taskResultId];
          }
          return { ...prev, taskCompleted: next };
        });
      } catch (error) {
        if (isLikelyNetworkFailure(error)) {
          await queueSetTaskCompleted({
            inspectionId,
            roomInspectionId: roomId,
            taskResultId,
            completed,
            previousCompleted: baseCompleted,
          });
          setOptimistic((prev) => {
            const next = { ...prev.taskCompleted };
            delete next[taskResultId];
            return { ...prev, taskCompleted: next };
          });
          toast.success(SAVED_ON_PHONE_MESSAGE);
          kickSync();
          return;
        }
        // Revert optimistic state on genuine server rejection.
        setOptimistic((prev) => {
          const next = { ...prev.taskCompleted };
          delete next[taskResultId];
          return { ...prev, taskCompleted: next };
        });
        toast.error(error instanceof Error ? error.message : "Failed to update task");
      }
    },
    [
      fireCelebration,
      inspectionId,
      inspectionOverlay.selectedRoom,
      isOnline,
      isProvisional,
      kickSync,
      selectedRoomView,
      setTaskCompletedMut,
    ]
  );

  const saveTaskIssue = useCallback(
    async (taskResultId: Id<"taskResults">, hasIssue: boolean) => {
      if (!inspectionId || !selectedRoomView) return;
      setSavingIssueTaskId(taskResultId);
      const roomId = selectedRoomView._id;
      const baseTask = (
        inspectionOverlay.selectedRoom as RoomDetailView | null | undefined
      )?.taskResults.find((c) => c._id === taskResultId);
      const baseHasIssue = Boolean(baseTask?.hasIssue);
      const issueNotes = hasIssue ? taskIssueDrafts[taskResultId] ?? "" : "";

      triggerHaptic(hasIssue ? "warning" : "light");

      try {
        if (!isOnline || isProvisional) {
          await queueSetTaskIssue({
            inspectionId,
            roomInspectionId: roomId,
            taskResultId,
            hasIssue,
            issueNotes,
            previousHasIssue: baseHasIssue,
          });
          toast.success(hasIssue ? "Task issue saved on phone" : "Issue clear saved on phone");
          return;
        }

        setOptimistic((prev) => ({
          ...prev,
          taskIssue: {
            ...prev.taskIssue,
            [taskResultId]: { roomId, hasIssue, issueNotes, baseHasIssue },
          },
        }));

        try {
          await withNetworkTimeout(setTaskIssueMut({ taskResultId, hasIssue, issueNotes }));
          setOptimistic((prev) => {
            const next = { ...prev.taskIssue };
            delete next[taskResultId];
            return { ...prev, taskIssue: next };
          });
        } catch (error) {
          if (!isLikelyNetworkFailure(error)) {
            setOptimistic((prev) => {
              const next = { ...prev.taskIssue };
              delete next[taskResultId];
              return { ...prev, taskIssue: next };
            });
            throw error;
          }
          await queueSetTaskIssue({
            inspectionId,
            roomInspectionId: roomId,
            taskResultId,
            hasIssue,
            issueNotes,
            previousHasIssue: baseHasIssue,
          });
          setOptimistic((prev) => {
            const next = { ...prev.taskIssue };
            delete next[taskResultId];
            return { ...prev, taskIssue: next };
          });
          toast.success(SAVED_ON_PHONE_MESSAGE);
          kickSync();
          return;
        }
        toast.success(hasIssue ? "Issue noted" : "Issue cleared");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to save task issue");
      } finally {
        setSavingIssueTaskId(null);
      }
    },
    [
      inspectionId,
      inspectionOverlay.selectedRoom,
      isOnline,
      isProvisional,
      kickSync,
      selectedRoomView,
      setTaskIssueMut,
      taskIssueDrafts,
    ]
  );

  const saveRoomNotes = useCallback(async () => {
    if (!inspectionId || !selectedRoomView) return;
    setSavingNotes(true);
    const trimmed = roomNotes.trim();
    const roomId = selectedRoomView._id;
    triggerHaptic("light");

    try {
      if (!isOnline || isProvisional) {
        await queueUpdateRoomNotes({
          inspectionId,
          roomInspectionId: roomId,
          notes: trimmed,
        });
        toast.success("Room notes saved on phone");
        return;
      }

      setOptimistic((prev) => ({
        ...prev,
        roomNotes: { ...prev.roomNotes, [roomId]: trimmed },
      }));

      try {
        await withNetworkTimeout(
          updateRoomNotesMut({
            roomInspectionId: roomId,
            notes: trimmed,
          })
        );
        setOptimistic((prev) => {
          const next = { ...prev.roomNotes };
          delete next[roomId];
          return { ...prev, roomNotes: next };
        });
      } catch (error) {
        if (!isLikelyNetworkFailure(error)) {
          setOptimistic((prev) => {
            const next = { ...prev.roomNotes };
            delete next[roomId];
            return { ...prev, roomNotes: next };
          });
          throw error;
        }
        await queueUpdateRoomNotes({
          inspectionId,
          roomInspectionId: roomId,
          notes: trimmed,
        });
        setOptimistic((prev) => {
          const next = { ...prev.roomNotes };
          delete next[roomId];
          return { ...prev, roomNotes: next };
        });
        toast.success(SAVED_ON_PHONE_MESSAGE);
        kickSync();
        return;
      }
      toast.success("Room notes saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save room notes");
    } finally {
      setSavingNotes(false);
    }
  }, [inspectionId, isOnline, isProvisional, kickSync, roomNotes, selectedRoomView, updateRoomNotesMut]);

  const storeCapture = useCallback(
    async (capture: UnsavedCapture) => {
      if (!inspectionId) return false;
      const { file, kind, roomId, ownerId } = capture;
      setSavingByRoom((counts) => ({ ...counts, [roomId]: (counts[roomId] ?? 0) + 1 }));
      try {
        await saveCapturedPhoto(file, (photo) =>
          queueUploadPhoto({
            inspectionId,
            roomInspectionId: roomId,
            ownerId,
            kind,
            file: photo.blob,
            fileName: photo.fileName,
            fileSize: photo.fileSize,
            mimeType: photo.mimeType,
          })
        );
        return true;
      } catch {
        setUnsaved((captures) => [...captures, capture]);
        return false;
      } finally {
        setSavingByRoom((counts) => ({ ...counts, [roomId]: (counts[roomId] ?? 1) - 1 }));
      }
    },
    [inspectionId]
  );

  const persistPhotoFiles = useCallback(
    async (files: File[]) => {
      if (!files.length || !selectedRoomView) return;
      if (!user) {
        toast.error("Open this checklist while signed in before taking photos.");
        return;
      }

      const priorCount = selectedRoomView.photos.filter((p) => !p.hasConflict).length;
      const requiredMin = selectedRoomView.requiredPhotoMin;

      const results = await Promise.all(
        files.map((file) =>
          storeCapture({
            file,
            kind: photoKind,
            roomId: selectedRoomView._id,
            ownerId: user._id,
          })
        )
      );
      const saved = results.filter(Boolean).length;
      if (saved) {
        kickSync();
        const metMinimum =
          requiredMin > 0 && priorCount < requiredMin && priorCount + saved >= requiredMin;
        triggerHaptic(metMinimum ? "success" : "medium");
        toast.success(`${saved} photo${saved === 1 ? "" : "s"} saved on this device`);
        if (metMinimum) {
          fireCelebration("photo-min", "Photo minimum met!");
        } else {
          fireCelebration("task", "Photo captured!");
        }
      }
      if (saved !== files.length) {
        triggerHaptic("error");
        toast.error("Some photos were not saved. Keep this checklist open and retry below.");
      }
    },
    [fireCelebration, kickSync, photoKind, selectedRoomView, storeCapture, user]
  );

  const uploadPhotos = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = "";
      await persistPhotoFiles(files);
    },
    [persistPhotoFiles]
  );

  const captureNative = useCallback(
    async (mode: "camera" | "gallery") => {
      if (!selectedRoomView || !user) return;
      try {
        const files = await captureNativePhotos(mode);
        if (files && files.length > 0) {
          await persistPhotoFiles(files);
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Could not open camera on this device"
        );
      }
    },
    [persistPhotoFiles, selectedRoomView, user]
  );

  const retryUnsavedPhotos = useCallback(() => {
    setUnsaved((captures) => captures.filter((photo) => !roomFailures.includes(photo)));
    void Promise.all(roomFailures.map((capture) => storeCapture(capture))).then((results) => {
      if (results.some(Boolean)) kickSync();
    });
  }, [kickSync, roomFailures, storeCapture]);

  const removeRoomPhoto = useCallback(
    async (photo: { _id: string; isPendingUpload?: boolean }) => {
      if (!inspectionId || !selectedRoomView) return;
      triggerHaptic("light");
      if (photo.isPendingUpload) {
        await removeQueuedLocalPhoto(photo._id);
        toast.success("Queued photo removed");
        return;
      }

      setRemovingPhotoId(photo._id as Id<"photos">);
      try {
        if (!isOnline || isProvisional) {
          await queueRemovePhoto({
            inspectionId,
            roomInspectionId: selectedRoomView._id,
            photoId: photo._id,
          });
          toast.success("Photo removal queued for sync");
          return;
        }
        await removePhotoMut({ photoId: photo._id as Id<"photos"> });
        toast.success("Photo removed");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to remove photo");
      } finally {
        setRemovingPhotoId(null);
      }
    },
    [inspectionId, isOnline, isProvisional, removePhotoMut, selectedRoomView]
  );

  const rooms = inspectionView?.roomInspections ?? [];
  const selectedRoomIndex = useMemo(
    () => rooms.findIndex((r) => r._id === selectedRoomId),
    [rooms, selectedRoomId]
  );
  const selectedRoomSummary = selectedRoomIndex >= 0 ? rooms[selectedRoomIndex]! : null;

  const roomTasksComplete = Boolean(
    selectedRoomView && selectedRoomView.taskResults.every((task) => task.completed)
  );
  const effectiveRoomPhotoCount = selectedRoomView
    ? selectedRoomView.photos.filter((photo) => !photo.hasConflict).length
    : 0;
  const roomHasEnoughPhotos = selectedRoomView
    ? effectiveRoomPhotoCount >= selectedRoomView.requiredPhotoMin
    : false;
  const savingSelectedRoomPhotoCount = selectedRoomView
    ? savingByRoom[selectedRoomView._id] ?? 0
    : 0;

  const canCompleteSelectedRoom = Boolean(
    inspectionView &&
      inspectionView.status !== "COMPLETED" &&
      selectedRoomView &&
      roomTasksComplete &&
      roomHasEnoughPhotos &&
      !savingSelectedRoomPhotoCount &&
      !roomFailures.length &&
      selectedRoomView.status !== "COMPLETED"
  );

  const completeCurrentRoom = useCallback(
    async (options?: { autoAdvance?: boolean }) => {
      if (!inspectionId || !selectedRoomView) return;
      if (savingByRoom[selectedRoomView._id] || roomFailures.length) return;

      const roomId = selectedRoomView._id;
      const currentRoomName = selectedRoomView.roomName;
      setCompletingRoomId(roomId);
      triggerHaptic("success");

      try {
        const trimmedDraft = roomNotes.trim();
        const serverDraft = (selectedRoomView.notes ?? "").trim();
        let queueRest = !isOnline || isProvisional;
        if (trimmedDraft !== serverDraft) {
          const queueNotes = () =>
            queueUpdateRoomNotes({
              inspectionId,
              roomInspectionId: roomId,
              notes: trimmedDraft,
            });
          if (queueRest) {
            await queueNotes();
          } else {
            try {
              await withNetworkTimeout(
                updateRoomNotesMut({
                  roomInspectionId: roomId,
                  notes: trimmedDraft,
                })
              );
            } catch (error) {
              if (!isLikelyNetworkFailure(error)) throw error;
              await queueNotes();
              queueRest = true;
            }
          }
        }

        const pending = (await getOutboxItems()).some(
          (item) => "roomInspectionId" in item.payload && item.payload.roomInspectionId === roomId
        );

        const queueRoom = async () => {
          await queueCompleteRoom({ inspectionId, roomInspectionId: roomId });
          toast.success(
            isOnline && !isProvisional
              ? `${currentRoomName} saved — syncing now`
              : `${currentRoomName} saved on phone!`
          );
          kickSync();
        };

        if (pending || queueRest) {
          await queueRoom();
        } else {
          setOptimistic((prev) => ({
            ...prev,
            completedRoomIds: { ...prev.completedRoomIds, [roomId]: true },
          }));
          try {
            await withNetworkTimeout(completeRoomMut({ roomInspectionId: roomId }));
            setOptimistic((prev) => {
              const next = { ...prev.completedRoomIds };
              delete next[roomId];
              return { ...prev, completedRoomIds: next };
            });
            toast.success(`${currentRoomName} complete!`);
          } catch (error) {
            setOptimistic((prev) => {
              const next = { ...prev.completedRoomIds };
              delete next[roomId];
              return { ...prev, completedRoomIds: next };
            });
            if (!isLikelyNetworkFailure(error)) throw error;
            await queueRoom();
          }
        }

        fireCelebration("room", `${currentRoomName} sparkles!`);

        if (options?.autoAdvance !== false && inspectionView) {
          const idx = inspectionView.roomInspections.findIndex((r) => r._id === roomId);
          const nextAfter =
            idx >= 0
              ? inspectionView.roomInspections
                  .slice(idx + 1)
                  .find((r) => r.status !== "COMPLETED" && r._id !== roomId)
              : undefined;
          const fallbackPending = inspectionView.roomInspections.find(
            (r) => r.status !== "COMPLETED" && r._id !== roomId
          );
          const nextRoom = nextAfter ?? fallbackPending ?? null;
          setSelectedRoomId(nextRoom ? nextRoom._id : null);
        }
      } catch (error) {
        triggerHaptic("error");
        toast.error(error instanceof Error ? error.message : "Failed to complete room");
      } finally {
        setCompletingRoomId(null);
      }
    },
    [
      completeRoomMut,
      fireCelebration,
      inspectionId,
      inspectionView,
      isOnline,
      isProvisional,
      kickSync,
      roomFailures.length,
      roomNotes,
      savingByRoom,
      selectedRoomView,
      updateRoomNotesMut,
    ]
  );

  const hasNoRooms = rooms.length === 0;
  const nextPendingRoom = rooms.find((r) => r.status !== "COMPLETED") ?? null;
  const roomsRemaining = totals.rooms - totals.completedRooms;
  const canCompleteInspection = Boolean(
    inspectionView &&
      inspectionView.status !== "COMPLETED" &&
      !hasNoRooms &&
      roomsRemaining === 0 &&
      !savingPhotos &&
      !unsaved.length
  );

  const finishInspection = useCallback(async () => {
    if (!inspectionId) return;
    if (roomsRemaining > 0) {
      triggerHaptic("warning");
      toast.error(
        `Complete the remaining ${roomsRemaining} room${roomsRemaining === 1 ? "" : "s"} before finishing the checklist`
      );
      return;
    }

    setCompletingInspection(true);
    triggerHaptic("success");
    try {
      const notes = inspectionNotes.trim() || undefined;
      const queueFinish = async () => {
        await queueCompleteInspection({ inspectionId, notes });
        setAwaitingCompletionFor(inspectionId);
        fireCelebration("checklist", "Checklist saved on phone!");
        toast.success(
          isOnline && !isProvisional
            ? "Checklist saved — finishing as soon as photos sync"
            : "Checklist complete! Saved on phone and ready to sync"
        );
        kickSync();
      };

      const pending = (await getOutboxItems()).some(
        (item) => "inspectionId" in item.payload && item.payload.inspectionId === inspectionId
      );
      if (!isOnline || isProvisional || pending) {
        await queueFinish();
        return;
      }

      try {
        await withNetworkTimeout(completeInspectionMut({ inspectionId, notes }));
      } catch (error) {
        if (!isLikelyNetworkFailure(error)) throw error;
        await queueFinish();
        return;
      }
      fireCelebration("checklist", "Property 100% Dazzling!");
      toast.success("Checklist marked as completed");
      setShowCompletionCelebration(true);
      window.setTimeout(() => navigate("/history"), 1850);
    } catch (error) {
      triggerHaptic("error");
      toast.error(error instanceof Error ? error.message : "Failed to complete checklist");
    } finally {
      setCompletingInspection(false);
    }
  }, [
    completeInspectionMut,
    fireCelebration,
    inspectionId,
    inspectionNotes,
    isOnline,
    isProvisional,
    kickSync,
    navigate,
    roomsRemaining,
  ]);

  const rawInspectionStatus = inspection?.status;
  const completionNavTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (completionNavTimerRef.current !== null)
        window.clearTimeout(completionNavTimerRef.current);
    },
    []
  );
  useEffect(() => {
    if (
      !awaitingCompletionFor ||
      awaitingCompletionFor !== inspectionId ||
      rawInspectionStatus !== "COMPLETED"
    ) {
      return;
    }
    setAwaitingCompletionFor(null);
    triggerHaptic("success");
    fireCelebration("checklist", "Property 100% Dazzling!");
    toast.success("Checklist synced and completed");
    setShowCompletionCelebration(true);
    completionNavTimerRef.current = window.setTimeout(() => navigate("/history"), 1850);
  }, [awaitingCompletionFor, fireCelebration, inspectionId, navigate, rawInspectionStatus]);

  const stopInspection = useCallback(async () => {
    if (!inspectionId || !isOnline || isProvisional) {
      toast.error("Connect to the internet before stopping this checklist");
      return;
    }
    if (inspectionQueueItems.some(isOutboxActionable) || savingPhotos || unsaved.length > 0) {
      toast.error("Wait for pending checklist changes to finish syncing first");
      return;
    }

    setStoppingInspection(true);
    try {
      const result = await stopUnstartedInspectionMut({ inspectionId });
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
    }
  }, [
    inspectionId,
    inspectionQueueItems,
    isAdmin,
    isOnline,
    isProvisional,
    navigate,
    savingPhotos,
    stopUnstartedInspectionMut,
    unsaved.length,
  ]);

  const saveFinanceDraft = useCallback(
    async (draft: {
      revenueAmount: string;
      roomComboUnits: string;
      perRoomComboRate: string;
      unitBonus: string;
      adminNotes: string;
    }) => {
      if (!financeReview) return;
      setSavingFinance(true);
      try {
        await saveJobFinancialDraftMut({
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
    },
    [financeReview, saveJobFinancialDraftMut]
  );

  const approveFinance = useCallback(
    async (draft: {
      revenueAmount: string;
      roomComboUnits: string;
      perRoomComboRate: string;
      unitBonus: string;
      adminNotes: string;
    }) => {
      if (!financeReview) return;
      setApprovingFinance(true);
      try {
        await approveJobFinancialMut({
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
    },
    [approveJobFinancialMut, financeReview]
  );

  const unlockFinance = useCallback(
    async (reason: string) => {
      if (!financeReview) return;
      setUnlockingFinance(true);
      try {
        await unlockJobFinancialMut({
          jobId: financeReview.jobId as Id<"jobs">,
          reason,
        });
        toast.success("Finance approval unlocked");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to unlock finance approval");
      } finally {
        setUnlockingFinance(false);
      }
    },
    [financeReview, unlockJobFinancialMut]
  );

  const updateJobBillingMode = useCallback(
    async (billingModeOverride: "PER_JOB" | "MONTHLY" | "EXTERNAL_AUTO" | "NO_INVOICE" | null) => {
      if (!financeReview) return;
      setUpdatingBillingMode(true);
      try {
        await setJobBillingModeOverrideMut({
          jobId: financeReview.jobId as Id<"jobs">,
          billingModeOverride,
        });
        toast.success(
          billingModeOverride === null
            ? "Reset job billing to property default"
            : "Updated job billing method"
        );
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to update billing method");
      } finally {
        setUpdatingBillingMode(false);
      }
    },
    [financeReview, setJobBillingModeOverrideMut]
  );

  const stopDisabled =
    !isOnline ||
    isProvisional ||
    roomNotes.trim().length > 0 ||
    inspectionNotes.trim().length > 0 ||
    inspectionQueueItems.some(isOutboxActionable) ||
    savingPhotos ||
    unsaved.length > 0;

  return {
    user,
    isAdmin,
    isOnline,
    isProvisional,
    isInspectionFromCache,
    rawInspectionStatus,
    inspectionView,
    selectedRoomId,
    setSelectedRoomId,
    selectedRoomIndex,
    selectedRoomSummary,
    selectedRoomView,
    isCompletedAdminReview,
    completedReview,
    financeReview,
    totals,
    rooms,
    hasNoRooms,
    nextPendingRoom,
    roomsRemaining,
    roomTasksComplete,
    effectiveRoomPhotoCount,
    roomHasEnoughPhotos,
    savingSelectedRoomPhotoCount,
    roomFailuresCount: roomFailures.length,
    canCompleteSelectedRoom,
    canCompleteInspection,
    savingPhotos,
    unsavedTotalCount: unsaved.length,
    inspectionQueueItems,
    showChecklistSyncStatus: !isOnline || isProvisional || inspectionQueueItems.length > 0,
    roomNotes,
    setRoomNotes,
    inspectionNotes,
    setInspectionNotes,
    taskIssueDrafts,
    setTaskIssueDrafts,
    photoKind,
    setPhotoKind,
    savingTaskId,
    savingIssueTaskId,
    savingNotes,
    removingPhotoId,
    completingRoomId,
    completingInspection,
    stoppingInspection,
    stopDisabled,
    showCompletionCelebration,
    savingFinance,
    approvingFinance,
    unlockingFinance,
    updatingBillingMode,
    celebration,
    toggleTask,
    saveTaskIssue,
    saveRoomNotes,
    uploadPhotos,
    captureNative,
    retryUnsavedPhotos,
    removeRoomPhoto,
    completeCurrentRoom,
    finishInspection,
    stopInspection,
    saveFinanceDraft,
    approveFinance,
    unlockFinance,
    updateJobBillingMode,
  };
}
