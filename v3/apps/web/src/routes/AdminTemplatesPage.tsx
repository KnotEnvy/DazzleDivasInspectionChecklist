import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { Id } from "convex/_generated/dataModel";
import { api } from "convex/_generated/api";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  Bath,
  BedDouble,
  Camera,
  Check,
  ClipboardCheck,
  DoorOpen,
  LayoutTemplate,
  ListChecks,
  Minus,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { ButterflyEmptyState } from "@/components/ButterflyEmptyState";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { useEdition } from "@/editions/EditionContext";

type ChecklistType = "CLEANING" | "INSPECTION";
type RoomGenerationMode = "SINGLE" | "PER_BEDROOM" | "PER_BATHROOM";
type TaskViewFilter = "ALL" | "CLEANING" | "INSPECTION";

type TemplateTask = {
  _id: Id<"tasks">;
  checklistType: ChecklistType;
  description: string;
  sortOrder: number;
  requiredPhotoMin?: number;
};

type TemplateRoom = {
  _id: Id<"rooms">;
  name: string;
  description?: string;
  sortOrder: number;
  generationMode?: RoomGenerationMode;
  isActive: boolean;
  tasks: TemplateTask[];
};

type RoomFormState = {
  name: string;
  description: string;
  sortOrder: string;
  generationMode: RoomGenerationMode;
  isActive: boolean;
};

type TaskDrafts = Record<
  string,
  {
    description: string;
    sortOrder: string;
    requiredPhotoMin: string;
  }
>;

const defaultRoomForm: RoomFormState = {
  name: "",
  description: "",
  sortOrder: "1",
  generationMode: "SINGLE",
  isActive: true,
};

const roomGenerationModeOptions: Array<{
  value: RoomGenerationMode;
  label: string;
  shortLabel: string;
  hint: string;
}> = [
  {
    value: "SINGLE",
    label: "One room per checklist",
    shortLabel: "Single Room",
    hint: "Use one shared room like Kitchen, Living Room, or Entrance.",
  },
  {
    value: "PER_BEDROOM",
    label: "Repeat for each bedroom",
    shortLabel: "Per Bedroom",
    hint: "Generates Bedroom 1, Bedroom 2, and so on from the property bedroom count.",
  },
  {
    value: "PER_BATHROOM",
    label: "Repeat for each bathroom",
    shortLabel: "Per Bathroom",
    hint: "Generates Bathroom 1, Bathroom 2, and so on from the property bathroom count.",
  },
];

function generationModeShortLabel(mode: RoomGenerationMode) {
  return roomGenerationModeOptions.find((option) => option.value === mode)?.shortLabel ?? mode;
}

function GenerationModeIcon({ mode }: { mode: RoomGenerationMode }) {
  if (mode === "PER_BEDROOM") return <BedDouble aria-hidden className="h-3.5 w-3.5" />;
  if (mode === "PER_BATHROOM") return <Bath aria-hidden className="h-3.5 w-3.5" />;
  return <DoorOpen aria-hidden className="h-3.5 w-3.5" />;
}

function stepPhotoValue(raw: string, delta: number) {
  const parsed = Number(raw);
  const base = Number.isFinite(parsed) ? Math.floor(parsed) : 0;
  return String(Math.max(0, base + delta));
}

export function AdminTemplatesPage() {
  const { edition } = useEdition();
  const isSpatialBento = edition === "edition-2";

  const rooms = useQuery(api.templates.listWithTasks, {
    includeInactive: true,
  }) as TemplateRoom[] | undefined;

  const createRoom = useMutation(api.templates.createRoom);
  const updateRoom = useMutation(api.templates.updateRoom);
  const removeRoom = useMutation(api.templates.removeRoom);
  const bootstrapStarterTemplates = useMutation(api.templates.bootstrapStarterTemplates);
  const createTask = useMutation(api.templates.createTask);
  const updateTask = useMutation(api.templates.updateTask);
  const removeTask = useMutation(api.templates.removeTask);

  const [confirmAction, setConfirmAction] = useState<string | null>(null);
  const [showAddRoom, setShowAddRoom] = useState(false);
  const [taskView, setTaskView] = useState<TaskViewFilter>(
    isSpatialBento ? "ALL" : "CLEANING"
  );
  const [selectedRoomId, setSelectedRoomId] = useState<Id<"rooms"> | null>(null);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [savingRoom, setSavingRoom] = useState(false);
  const [savingTaskId, setSavingTaskId] = useState<Id<"tasks"> | null>(null);
  const [creatingTaskType, setCreatingTaskType] = useState<ChecklistType | null>(null);
  const [celebrateKey, setCelebrateKey] = useState(0);
  const [whisperText, setWhisperText] = useState<string | null>(null);
  // Phones/tablets (< lg) drill down: room blueprint list OR the focused room studio.
  const [mobilePane, setMobilePane] = useState<"list" | "detail">("list");
  const studioPaneRef = useRef<HTMLDivElement | null>(null);
  const roomListPaneRef = useRef<HTMLElement | null>(null);

  const [roomForm, setRoomForm] = useState<RoomFormState>(defaultRoomForm);
  const [newRoomForm, setNewRoomForm] = useState<RoomFormState>({
    ...defaultRoomForm,
    sortOrder: "10",
  });
  const [taskDrafts, setTaskDrafts] = useState<TaskDrafts>({});
  const [newTaskForm, setNewTaskForm] = useState({
    checklistType: "CLEANING" as ChecklistType,
    description: "",
    sortOrder: "1",
    requiredPhotoMin: "2",
  });

  useEffect(() => {
    setTaskView(isSpatialBento ? "ALL" : "CLEANING");
  }, [isSpatialBento]);

  const blueprintStats = useMemo(() => {
    const list = rooms ?? [];
    let cleaningTasks = 0;
    let inspectionTasks = 0;
    for (const room of list) {
      for (const task of room.tasks) {
        if (task.checklistType === "CLEANING") cleaningTasks += 1;
        else inspectionTasks += 1;
      }
    }
    return {
      totalRooms: list.length,
      activeRooms: list.filter((room) => room.isActive).length,
      cleaningTasks,
      inspectionTasks,
    };
  }, [rooms]);

  const selectedRoom = useMemo(() => {
    return (rooms ?? []).find((room) => room._id === selectedRoomId) ?? null;
  }, [rooms, selectedRoomId]);

  useEffect(() => {
    if (!rooms || rooms.length === 0) {
      setSelectedRoomId(null);
      return;
    }

    if (!selectedRoomId || !rooms.some((room) => room._id === selectedRoomId)) {
      setSelectedRoomId(rooms[0]._id);
    }
  }, [rooms, selectedRoomId]);

  useEffect(() => {
    setConfirmAction(null);
    if (!selectedRoom) {
      setRoomForm(defaultRoomForm);
      setTaskDrafts({});
      return;
    }

    setRoomForm({
      name: selectedRoom.name,
      description: selectedRoom.description ?? "",
      sortOrder: String(selectedRoom.sortOrder),
      generationMode: selectedRoom.generationMode ?? "SINGLE",
      isActive: selectedRoom.isActive,
    });
    setTaskDrafts(
      Object.fromEntries(
        selectedRoom.tasks.map((task) => [
          task._id,
          {
            description: task.description,
            sortOrder: String(task.sortOrder),
            requiredPhotoMin: String(task.requiredPhotoMin ?? 2),
          },
        ])
      )
    );
    setNewTaskForm({
      checklistType: "CLEANING",
      description: "",
      sortOrder: String(
        Math.max(
          1,
          ...selectedRoom.tasks
            .filter((task) => task.checklistType === "CLEANING")
            .map((task) => task.sortOrder + 1)
        )
      ),
      requiredPhotoMin: "2",
    });
  }, [selectedRoom]);

  const groupedTasks = useMemo(() => {
    const room = selectedRoom;
    if (!room) {
      return {
        CLEANING: [] as TemplateTask[],
        INSPECTION: [] as TemplateTask[],
      };
    }

    return {
      CLEANING: room.tasks
        .filter((task) => task.checklistType === "CLEANING")
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder),
      INSPECTION: room.tasks
        .filter((task) => task.checklistType === "INSPECTION")
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder),
    };
  }, [selectedRoom]);

  function celebrate(message: string) {
    setWhisperText(message);
    setCelebrateKey((prev) => prev + 1);
  }

  async function handleCreateRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const sortOrder = Number(newRoomForm.sortOrder);
    if (!Number.isFinite(sortOrder)) {
      toast.error("Room sort order must be a number");
      return;
    }

    setCreatingRoom(true);
    try {
      const roomId = await createRoom({
        name: newRoomForm.name.trim(),
        description: newRoomForm.description.trim() || undefined,
        sortOrder,
        generationMode: newRoomForm.generationMode,
      });
      setNewRoomForm({
        ...defaultRoomForm,
        sortOrder: String(sortOrder + 10),
      });
      setSelectedRoomId(roomId);
      setMobilePane("detail");
      setShowAddRoom(false);
      toast.success("Room template created");
      celebrate("Blueprint room added!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create room");
    } finally {
      setCreatingRoom(false);
    }
  }

  async function handleSaveRoom() {
    if (!selectedRoom) {
      return;
    }

    const sortOrder = Number(roomForm.sortOrder);
    if (!Number.isFinite(sortOrder)) {
      toast.error("Room sort order must be a number");
      return;
    }

    setSavingRoom(true);
    try {
      await updateRoom({
        roomId: selectedRoom._id,
        name: roomForm.name.trim(),
        description: roomForm.description.trim() || undefined,
        sortOrder,
        generationMode: roomForm.generationMode,
        isActive: roomForm.isActive,
      });
      toast.success("Room template updated");
      celebrate("Blueprint saved!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save room");
    } finally {
      setSavingRoom(false);
    }
  }

  async function handleRemoveRoom() {
    if (!selectedRoom) {
      return;
    }

    setSavingRoom(true);
    try {
      await removeRoom({ roomId: selectedRoom._id });
      toast.success("Room template removed");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to remove room");
    } finally {
      setSavingRoom(false);
    }
  }

  async function handleSaveTask(taskId: Id<"tasks">) {
    const draft = taskDrafts[taskId];
    if (!draft) {
      return;
    }

    const sortOrder = Number(draft.sortOrder);
    const requiredPhotoMin = Number(draft.requiredPhotoMin);
    if (!Number.isFinite(sortOrder) || !Number.isFinite(requiredPhotoMin)) {
      toast.error("Task sort order and photo minimum must be numbers");
      return;
    }

    setSavingTaskId(taskId);
    try {
      await updateTask({
        taskId,
        description: draft.description.trim(),
        sortOrder,
        requiredPhotoMin,
      });
      toast.success("Task updated");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update task");
    } finally {
      setSavingTaskId(null);
    }
  }

  async function handleRemoveTask(taskId: Id<"tasks">) {
    setSavingTaskId(taskId);
    try {
      await removeTask({ taskId });
      toast.success("Task removed");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to remove task");
    } finally {
      setSavingTaskId(null);
    }
  }

  async function handleCreateTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedRoom) {
      return;
    }

    const sortOrder = Number(newTaskForm.sortOrder);
    const requiredPhotoMin = Number(newTaskForm.requiredPhotoMin);
    if (!Number.isFinite(sortOrder) || !Number.isFinite(requiredPhotoMin)) {
      toast.error("Task sort order and photo minimum must be numbers");
      return;
    }

    setCreatingTaskType(newTaskForm.checklistType);
    try {
      await createTask({
        roomId: selectedRoom._id,
        checklistType: newTaskForm.checklistType,
        description: newTaskForm.description.trim(),
        sortOrder,
        requiredPhotoMin,
      });
      if (taskView !== "ALL" && taskView !== newTaskForm.checklistType) {
        setTaskView(newTaskForm.checklistType);
      }
      setNewTaskForm((current) => ({
        ...current,
        description: "",
        sortOrder: String(sortOrder + 1),
      }));
      toast.success("Task added");
      celebrate("Task added to blueprint!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to add task");
    } finally {
      setCreatingTaskType(null);
    }
  }

  async function handleBootstrapTemplates() {
    setCreatingRoom(true);
    try {
      const result = await bootstrapStarterTemplates({});
      toast.success(`Created ${result.roomsCreated} starter room templates`);
      celebrate("Starter library ready!");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to create starter templates"
      );
    } finally {
      setCreatingRoom(false);
    }
  }

  function isBelowLg() {
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(max-width: 1023.98px)").matches
    );
  }

  function scrollPaneIntoView(element: HTMLElement | null) {
    if (!element || !isBelowLg()) return;
    window.requestAnimationFrame(() => {
      const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      element.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    });
  }

  function openRoomStudio(roomId: Id<"rooms">) {
    setSelectedRoomId(roomId);
    setMobilePane("detail");
    scrollPaneIntoView(studioPaneRef.current);
  }

  function returnToRoomList() {
    setMobilePane("list");
    scrollPaneIntoView(roomListPaneRef.current);
  }

  const visibleChecklistTypes: ChecklistType[] =
    taskView === "ALL" ? ["CLEANING", "INSPECTION"] : [taskView];

  const headerClass = isSpatialBento
    ? "min-w-0 rounded-[26px] border border-slate-200/90 bg-linear-to-br from-white via-white to-cyan-50/75 p-4 shadow-sm sm:p-6"
    : "min-w-0 rounded-[28px] border border-brand-200/80 bg-linear-to-br from-white via-brand-50/35 to-fuchsia-50/40 p-4 shadow-sm sm:p-6";

  const panelClass = isSpatialBento
    ? "min-w-0 rounded-[24px] border border-slate-200/90 bg-white p-3.5 shadow-sm sm:p-5"
    : "min-w-0 rounded-[26px] border border-brand-100 bg-white p-3.5 shadow-sm sm:p-5";

  return (
    <div className="animate-fade-in space-y-5">
      {/* ── Master Checklist Blueprint Studio Header ── */}
      <header className={headerClass}>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div className="flex min-w-0 flex-wrap items-center gap-3.5">
            <DazzleButterfly
              celebrateKey={celebrateKey}
              interactive
              label="Checklist Blueprint Studio mascot"
              mood="flutter"
              size="md"
              whisper={whisperText}
            />
            <div className="min-w-0 flex-[1_1_14rem]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="pill-badge">
                  {isSpatialBento ? "Spatial Bento · Blueprints" : "Focus Deck · Blueprints"}
                </span>
                <span className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">
                  Global Checklist Standards
                </span>
              </div>
              <h1 className="mt-1 text-xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
                Master Checklist Blueprint Studio
              </h1>
              <p className="mt-0.5 hidden text-sm text-slate-600 sm:block">
                Design the base room templates and photo requirements that power every cleaning
                and inspection checklist.
              </p>
            </div>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
            <button
              className={`field-button inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 sm:w-auto ${
                showAddRoom ? "secondary" : "primary"
              }`}
              onClick={() => setShowAddRoom((prev) => !prev)}
              type="button"
            >
              {showAddRoom ? (
                <>
                  <X aria-hidden className="h-4 w-4" />
                  Close Room Builder
                </>
              ) : (
                <>
                  <Plus aria-hidden className="h-4 w-4" />
                  Add Room Template
                </>
              )}
            </button>
          </div>
        </div>

        {/* Live Counts KPI Strip */}
        <div className="mt-4 grid min-w-0 grid-cols-3 gap-2 sm:mt-5 sm:gap-2.5">
          <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white/95 px-2.5 py-2 shadow-2xs sm:p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[10px] font-extrabold uppercase tracking-wider sm:text-[11px] text-slate-500">
                Active Rooms
              </span>
              <LayoutTemplate aria-hidden className="hidden h-4 w-4 shrink-0 text-emerald-600 sm:block" />
            </div>
            <div className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-2">
              <p className="font-display text-xl sm:text-2xl font-extrabold tabular-nums text-slate-950">
                {rooms === undefined ? "—" : blueprintStats.activeRooms}
              </p>
              {rooms !== undefined && (
                <span className="text-[11px] font-semibold text-slate-500 sm:text-xs">
                  of {blueprintStats.totalRooms}<span className="hidden sm:inline"> total</span>
                </span>
              )}
            </div>
          </div>

          <div className="min-w-0 rounded-2xl border border-brand-200/80 bg-white/95 px-2.5 py-2 shadow-2xs sm:p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[10px] font-extrabold uppercase tracking-wider sm:text-[11px] text-brand-700">
                Cleaning Tasks
              </span>
              <Sparkles aria-hidden className="hidden h-4 w-4 shrink-0 text-brand-600 sm:block" />
            </div>
            <p className="mt-1 font-display text-xl font-extrabold tabular-nums text-slate-950 sm:text-2xl">
              {rooms === undefined ? "—" : blueprintStats.cleaningTasks}
            </p>
          </div>

          <div className="min-w-0 rounded-2xl border border-cyan-200/80 bg-white/95 px-2.5 py-2 shadow-2xs sm:p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[10px] font-extrabold uppercase tracking-wider sm:text-[11px] text-cyan-800">
                Inspection Tasks
              </span>
              <ClipboardCheck aria-hidden className="hidden h-4 w-4 shrink-0 text-cyan-700 sm:block" />
            </div>
            <p className="mt-1 font-display text-xl font-extrabold tabular-nums text-slate-950 sm:text-2xl">
              {rooms === undefined ? "—" : blueprintStats.inspectionTasks}
            </p>
          </div>
        </div>
      </header>

      {/* ── Collapsible + Add Room Template Card ── */}
      {showAddRoom && (
        <section className="animate-slide-up min-w-0 rounded-[26px] border border-brand-200 bg-white p-4 shadow-md sm:p-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2.5">
              <span className="grid size-10 place-items-center rounded-xl bg-brand-100 text-brand-700">
                <Plus aria-hidden className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-lg font-extrabold text-slate-950">Add Room Template</h2>
                <p className="text-sm text-slate-600">
                  Create a shared room blueprint. Bedroom and bathroom modes auto-expand per
                  property.
                </p>
              </div>
            </div>
            <button
              className="field-button ghost inline-flex min-h-[44px] items-center gap-1.5 px-3"
              onClick={() => setShowAddRoom(false)}
              type="button"
            >
              <X aria-hidden className="h-4 w-4" />
              Close
            </button>
          </div>

          <form
            className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
            onSubmit={handleCreateRoom}
          >
            <div className="min-w-0 space-y-3">
              <label className="block text-sm font-semibold text-slate-700">
                Room name
                <input
                  className="input mt-1"
                  onChange={(event) =>
                    setNewRoomForm((current) => ({ ...current, name: event.target.value }))
                  }
                  placeholder="e.g. Kitchen, Bedroom, Patio"
                  required
                  value={newRoomForm.name}
                />
              </label>
              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <label className="block text-sm font-semibold text-slate-700">
                  Sort order
                  <input
                    className="input mt-1"
                    onChange={(event) =>
                      setNewRoomForm((current) => ({ ...current, sortOrder: event.target.value }))
                    }
                    type="number"
                    value={newRoomForm.sortOrder}
                  />
                </label>
                <label className="block text-sm font-semibold text-slate-700">
                  Generation mode
                  <select
                    className="input mt-1 w-full min-w-0 max-w-full truncate"
                    onChange={(event) =>
                      setNewRoomForm((current) => ({
                        ...current,
                        generationMode: event.target.value as RoomGenerationMode,
                      }))
                    }
                    value={newRoomForm.generationMode}
                  >
                    {roomGenerationModeOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="text-xs text-slate-500">
                {
                  roomGenerationModeOptions.find(
                    (option) => option.value === newRoomForm.generationMode
                  )?.hint
                }
              </p>
            </div>

            <div className="flex min-w-0 flex-col justify-between space-y-3">
              <label className="block text-sm font-semibold text-slate-700">
                Description
                <textarea
                  className="input mt-1 min-h-24"
                  onChange={(event) =>
                    setNewRoomForm((current) => ({ ...current, description: event.target.value }))
                  }
                  placeholder="Room purpose or worker guidance..."
                  value={newRoomForm.description}
                />
              </label>

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  className="field-button ghost min-h-[44px] px-4"
                  onClick={() => setShowAddRoom(false)}
                  type="button"
                >
                  Cancel
                </button>
                <button
                  className="field-button primary inline-flex min-h-[44px] items-center gap-2 px-5"
                  disabled={creatingRoom}
                  type="submit"
                >
                  <Plus aria-hidden className="h-4 w-4" />
                  {creatingRoom ? "Creating..." : "Create Room"}
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      {/* ── Main Blueprint Studio Body ── */}
      {rooms === undefined ? (
        <section className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-3">
            <div className="skeleton h-24 rounded-2xl" />
            <div className="skeleton h-24 rounded-2xl" />
            <div className="skeleton h-24 rounded-2xl" />
          </div>
          <div className="skeleton h-[34rem] rounded-3xl" />
        </section>
      ) : rooms.length === 0 ? (
        <ButterflyEmptyState
          action={
            <div className="flex flex-wrap justify-center gap-2.5">
              <button
                className="field-button primary inline-flex min-h-[44px] items-center gap-2 px-5"
                disabled={creatingRoom}
                onClick={() => void handleBootstrapTemplates()}
                type="button"
              >
                <Sparkles aria-hidden className="h-4 w-4" />
                {creatingRoom ? "Creating Starter Set..." : "Create Starter Templates"}
              </button>
              <button
                className="field-button secondary inline-flex min-h-[44px] items-center gap-2 px-4"
                onClick={() => setShowAddRoom(true)}
                type="button"
              >
                <Plus aria-hidden className="h-4 w-4" />
                Add Custom Room
              </button>
            </div>
          }
          animated
          description="Bootstrap the Dazzle Divas starter room library in one click, or build custom room blueprints from scratch."
          eyebrow="Checklist Blueprints"
          heading="No room templates yet"
        />
      ) : (
        <section
          className={`grid min-w-0 grid-cols-1 gap-4 lg:items-start ${
            isSpatialBento
              ? "lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,22.5rem)_minmax(0,1fr)]"
              : "lg:grid-cols-[minmax(0,20.5rem)_minmax(0,1fr)]"
          }`}
        >
          {/* ── Visual Room Blueprint Grid / Rail (mobile: "list" pane) ── */}
          <aside
            aria-label="Room blueprints"
            className={`${panelClass} scroll-mt-4 lg:sticky lg:top-4 lg:block ${
              mobilePane === "list" ? "block" : "hidden"
            }`}
            ref={roomListPaneRef}
          >
            <div className="mb-3 flex min-w-0 items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-slate-950">Room Blueprints</h2>
                <p className="text-xs text-slate-500">
                  Select a room to customize its cleaning &amp; inspection checklist.
                </p>
              </div>
              <span className="pill-badge neutral shrink-0 tabular-nums">{rooms.length}</span>
            </div>

            <div className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:max-h-[calc(100vh-12rem)] lg:grid-cols-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
              {rooms.map((room) => {
                const selected = selectedRoomId === room._id;
                const mode = room.generationMode ?? "SINGLE";
                const cleaningCount = room.tasks.filter(
                  (t) => t.checklistType === "CLEANING"
                ).length;
                const inspectionCount = room.tasks.filter(
                  (t) => t.checklistType === "INSPECTION"
                ).length;

                return (
                  <button
                    key={room._id}
                    aria-label={`Select room template: ${room.name}`}
                    aria-pressed={selected}
                    className={`focus-ring press-tactile min-h-[44px] w-full min-w-0 rounded-2xl border p-3 text-left transition sm:p-3.5 ${
                      selected
                        ? isSpatialBento
                          ? "border-cyan-500 bg-linear-to-br from-white to-cyan-50/75 ring-2 ring-cyan-200/80 shadow-xs"
                          : "border-brand-500 bg-linear-to-br from-white to-brand-50/75 ring-2 ring-brand-200/80 shadow-xs"
                        : "border-slate-200 bg-slate-50/60 hover:border-brand-300 hover:bg-white"
                    }`}
                    onClick={() => openRoomStudio(room._id)}
                    type="button"
                  >
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="inline-flex h-6 min-w-7 shrink-0 items-center justify-center rounded-lg bg-slate-900 px-1.5 text-[11px] font-extrabold tabular-nums text-white">
                          #{room.sortOrder}
                        </span>
                        <p className="truncate text-sm font-extrabold text-slate-950">
                          {room.name}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                          room.isActive
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-200 text-slate-600"
                        }`}
                      >
                        {room.isActive ? "Active" : "Inactive"}
                      </span>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-bold text-slate-700">
                        <GenerationModeIcon mode={mode} />
                        {generationModeShortLabel(mode)}
                      </span>
                      <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-extrabold text-brand-800">
                        {cleaningCount} clean
                      </span>
                      <span className="rounded-full bg-cyan-100 px-2 py-0.5 text-[10px] font-extrabold text-cyan-800">
                        {inspectionCount} inspect
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* ── Focused Room Task Studio (mobile: "detail" pane) ── */}
          <div
            className={`min-w-0 scroll-mt-4 space-y-4 lg:block ${
              mobilePane === "detail" ? "block" : "hidden"
            }`}
            ref={studioPaneRef}
          >
            <div className="sticky top-2 z-20 lg:hidden">
              <button
                className="field-button secondary inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 shadow-sm backdrop-blur"
                onClick={returnToRoomList}
                type="button"
              >
                <ArrowLeft aria-hidden className="h-4 w-4" />
                All Room Templates ({rooms.length})
              </button>
            </div>
            {!selectedRoom ? (
              <div className={panelClass}>
                <p className="text-sm text-slate-500">
                  Select a room template to review and edit the tasks used in checklists.
                </p>
              </div>
            ) : (
              <>
                {/* Room Template Detail Card */}
                <section className={panelClass}>
                  <div className="mb-3 flex min-w-0 flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <h2 className="min-w-0 break-words text-lg font-extrabold text-slate-950 sm:text-xl">
                          {selectedRoom.name}
                        </h2>
                        <span className="pill-badge neutral">
                          {generationModeShortLabel(selectedRoom.generationMode ?? "SINGLE")}
                        </span>
                        <span
                          className={
                            roomForm.isActive ? "pill-badge success" : "pill-badge neutral"
                          }
                        >
                          {roomForm.isActive ? "Active" : "Inactive"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-sm text-slate-600">
                        Configure room metadata, repetition rules, and checklist activation.
                      </p>
                    </div>
                  </div>

                  <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,0.6fr)_minmax(0,1fr)]">
                    <label className="block text-sm font-semibold text-slate-700">
                      Room name
                      <input
                        className="input mt-1"
                        onChange={(event) =>
                          setRoomForm((current) => ({ ...current, name: event.target.value }))
                        }
                        value={roomForm.name}
                      />
                    </label>
                    <label className="block text-sm font-semibold text-slate-700">
                      Sort order
                      <input
                        className="input mt-1"
                        onChange={(event) =>
                          setRoomForm((current) => ({ ...current, sortOrder: event.target.value }))
                        }
                        type="number"
                        value={roomForm.sortOrder}
                      />
                    </label>
                    <label className="block text-sm font-semibold text-slate-700">
                      Generation mode
                      <select
                        className="input mt-1 w-full min-w-0 max-w-full truncate"
                        onChange={(event) =>
                          setRoomForm((current) => ({
                            ...current,
                            generationMode: event.target.value as RoomGenerationMode,
                          }))
                        }
                        value={roomForm.generationMode}
                      >
                        {roomGenerationModeOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <p className="mt-1.5 text-xs text-slate-500">
                    {
                      roomGenerationModeOptions.find(
                        (option) => option.value === roomForm.generationMode
                      )?.hint
                    }
                  </p>

                  <label className="mt-3 block text-sm font-semibold text-slate-700">
                    Description
                    <textarea
                      className="input mt-1 min-h-20"
                      onChange={(event) =>
                        setRoomForm((current) => ({ ...current, description: event.target.value }))
                      }
                      value={roomForm.description}
                    />
                  </label>

                  <div className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                    <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-semibold text-slate-700">
                      <input
                        checked={roomForm.isActive}
                        onChange={(event) =>
                          setRoomForm((current) => ({
                            ...current,
                            isActive: event.target.checked,
                          }))
                        }
                        type="checkbox"
                      />
                      Room active in future checklists
                    </label>

                    <div className="flex flex-wrap gap-2">
                      <button
                        className="field-button primary inline-flex min-h-[44px] items-center gap-2 px-4"
                        disabled={savingRoom}
                        onClick={() => void handleSaveRoom()}
                        type="button"
                      >
                        <Check aria-hidden className="h-4 w-4" />
                        {savingRoom ? "Saving..." : "Save Room"}
                      </button>

                      {confirmAction === "removeRoom" ? (
                        <div className="animate-slide-up flex flex-wrap gap-2">
                          <button
                            className="field-button danger inline-flex min-h-[44px] items-center gap-1.5 px-4"
                            disabled={savingRoom}
                            onClick={() => {
                              setConfirmAction(null);
                              void handleRemoveRoom();
                            }}
                            type="button"
                          >
                            <Trash2 aria-hidden className="h-4 w-4" />
                            Delete Room &amp; Tasks
                          </button>
                          <button
                            className="field-button ghost min-h-[44px] px-4"
                            onClick={() => setConfirmAction(null)}
                            type="button"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          className="field-button danger inline-flex min-h-[44px] items-center gap-1.5 px-4"
                          disabled={savingRoom}
                          onClick={() => setConfirmAction("removeRoom")}
                          type="button"
                        >
                          <Trash2 aria-hidden className="h-4 w-4" />
                          Remove Room
                        </button>
                      )}
                    </div>
                  </div>
                </section>

                {/* Quick + Add Task Bar */}
                <section className={panelClass}>
                  <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-base font-extrabold text-slate-950">Quick Add Task</h3>
                      <p className="text-xs text-slate-500">
                        Add cleaning or inspection steps to {selectedRoom.name}.
                      </p>
                    </div>
                    <div className="grid w-full grid-cols-2 rounded-xl border border-slate-200 bg-slate-100 p-1 sm:inline-flex sm:w-auto">
                      {(["CLEANING", "INSPECTION"] as ChecklistType[]).map((type) => {
                        const active = newTaskForm.checklistType === type;
                        return (
                          <button
                            key={type}
                            className={`min-h-[40px] rounded-lg px-3.5 text-xs font-extrabold uppercase tracking-wider whitespace-nowrap transition ${
                              active
                                ? type === "CLEANING"
                                  ? "bg-brand-600 text-white shadow-xs"
                                  : "bg-cyan-700 text-white shadow-xs"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                            onClick={() =>
                              setNewTaskForm((current) => ({ ...current, checklistType: type }))
                            }
                            type="button"
                          >
                            {type === "CLEANING" ? "Cleaning" : "Inspection"}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <form
                    className="grid min-w-0 grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,6.5rem)_minmax(0,10.5rem)_auto]"
                    onSubmit={handleCreateTask}
                  >
                    <label className="col-span-2 block min-w-0 text-xs xl:col-span-1 font-bold uppercase tracking-wider text-slate-600">
                      Task description
                      <input
                        className="input mt-1 font-normal normal-case tracking-normal"
                        onChange={(event) =>
                          setNewTaskForm((current) => ({
                            ...current,
                            description: event.target.value,
                          }))
                        }
                        placeholder={`Describe ${newTaskForm.checklistType.toLowerCase()} task...`}
                        required
                        value={newTaskForm.description}
                      />
                    </label>

                    <label className="block min-w-0 text-xs font-bold uppercase tracking-wider text-slate-600">
                      Sort
                      <input
                        className="input mt-1 font-normal normal-case tracking-normal"
                        onChange={(event) =>
                          setNewTaskForm((current) => ({
                            ...current,
                            sortOrder: event.target.value,
                          }))
                        }
                        type="number"
                        value={newTaskForm.sortOrder}
                      />
                    </label>

                    <div className="block min-w-0 text-xs font-bold uppercase tracking-wider text-slate-600">
                      <span>Photos min</span>
                      <div className="mt-1 flex min-w-0 items-center gap-1">
                        <button
                          aria-label="Decrease required photos"
                          className="field-button secondary inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-2"
                          onClick={() =>
                            setNewTaskForm((current) => ({
                              ...current,
                              requiredPhotoMin: stepPhotoValue(current.requiredPhotoMin, -1),
                            }))
                          }
                          type="button"
                        >
                          <Minus aria-hidden className="h-4 w-4" />
                        </button>
                        <input
                          aria-label="Required photos minimum"
                          className="input min-w-0 flex-1 px-1 text-center font-bold tabular-nums"
                          min="0"
                          onChange={(event) =>
                            setNewTaskForm((current) => ({
                              ...current,
                              requiredPhotoMin: event.target.value,
                            }))
                          }
                          type="number"
                          value={newTaskForm.requiredPhotoMin}
                        />
                        <button
                          aria-label="Increase required photos"
                          className="field-button secondary inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-2"
                          onClick={() =>
                            setNewTaskForm((current) => ({
                              ...current,
                              requiredPhotoMin: stepPhotoValue(current.requiredPhotoMin, 1),
                            }))
                          }
                          type="button"
                        >
                          <Plus aria-hidden className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="col-span-2 flex items-end xl:col-span-1">
                      <button
                        className="field-button primary inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 px-4 xl:w-auto"
                        disabled={creatingTaskType !== null}
                        type="submit"
                      >
                        <Plus aria-hidden className="h-4 w-4" />
                        {creatingTaskType ? "Adding..." : "Add Task"}
                      </button>
                    </div>
                  </form>
                </section>

                {/* Checklist View Switcher */}
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <div className="grid w-full min-w-0 grid-cols-3 gap-0.5 rounded-xl border border-slate-200 bg-white p-1 shadow-2xs sm:inline-flex sm:w-auto">
                    {(
                      [
                        {
                          id: "CLEANING" as TaskViewFilter,
                          label: `Cleaning Checklist (${groupedTasks.CLEANING.length})`,
                          shortLabel: `Cleaning (${groupedTasks.CLEANING.length})`,
                        },
                        {
                          id: "INSPECTION" as TaskViewFilter,
                          label: `Inspection Checklist (${groupedTasks.INSPECTION.length})`,
                          shortLabel: `Inspect (${groupedTasks.INSPECTION.length})`,
                        },
                        {
                          id: "ALL" as TaskViewFilter,
                          label: "Side-by-Side",
                          shortLabel: "Both",
                        },
                      ] as const
                    ).map((option) => (
                      <button
                        key={option.id}
                        aria-pressed={taskView === option.id}
                        className={`focus-ring min-h-[44px] min-w-0 truncate rounded-lg px-1.5 text-xs font-extrabold whitespace-nowrap transition sm:px-3.5 ${
                          taskView === option.id
                            ? "bg-slate-900 text-white shadow-xs"
                            : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                        }`}
                        onClick={() => setTaskView(option.id)}
                        type="button"
                      >
                        <span className="sm:hidden">{option.shortLabel}</span>
                        <span className="hidden sm:inline">{option.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Task Studio Columns */}
                <div
                  className={`grid min-w-0 grid-cols-1 gap-4 ${
                    taskView === "ALL" ? "xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : ""
                  }`}
                >
                  {visibleChecklistTypes.map((type) => {
                    const isCleaning = type === "CLEANING";
                    const tasks = groupedTasks[type];

                    return (
                      <section
                        key={type}
                        className={`min-w-0 rounded-[24px] border p-3 shadow-sm sm:p-5 ${
                          isCleaning
                            ? "border-brand-200 bg-linear-to-b from-brand-50/45 to-white"
                            : "border-cyan-200 bg-linear-to-b from-cyan-50/45 to-white"
                        }`}
                      >
                        <div className="mb-3 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider ${
                                isCleaning
                                  ? "bg-brand-600 text-white"
                                  : "bg-cyan-700 text-white"
                              }`}
                            >
                              {isCleaning ? "Cleaning" : "Inspection"}
                            </span>
                            <h3 className="text-lg font-extrabold text-slate-950">
                              {isCleaning ? "Cleaning Checklist" : "Inspection Checklist"}
                            </h3>
                          </div>
                          <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-slate-700">
                            {tasks.length} {tasks.length === 1 ? "task" : "tasks"}
                          </span>
                        </div>

                        {tasks.length === 0 ? (
                          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/90 p-6 text-center">
                            <ListChecks
                              aria-hidden
                              className="mx-auto h-7 w-7 text-slate-400"
                            />
                            <p className="mt-2 text-sm font-bold text-slate-800">
                              No {type.toLowerCase()} tasks yet
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              Use the Quick Add Task bar above to add a{" "}
                              {type.toLowerCase()} step.
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {tasks.map((task) => {
                              const draft = taskDrafts[task._id];
                              const photoMin = Number(draft?.requiredPhotoMin ?? 0);
                              const confirmKey = `removeTask:${task._id}`;

                              return (
                                <div
                                  key={task._id}
                                  className={`min-w-0 rounded-2xl border bg-white p-3 shadow-2xs transition sm:p-3.5 ${
                                    isCleaning
                                      ? "border-brand-100 hover:border-brand-300"
                                      : "border-cyan-100 hover:border-cyan-300"
                                  }`}
                                >
                                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <span className="inline-flex h-6 items-center rounded-lg bg-slate-100 px-2 text-xs font-extrabold tabular-nums text-slate-700">
                                        #{draft?.sortOrder || task.sortOrder}
                                      </span>
                                      <span
                                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                                          isCleaning
                                            ? "bg-brand-50 text-brand-700"
                                            : "bg-cyan-50 text-cyan-800"
                                        }`}
                                      >
                                        {isCleaning ? "Cleaning" : "Inspection"}
                                      </span>
                                    </div>
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                        photoMin > 0
                                          ? "border border-amber-200 bg-amber-50 text-amber-800"
                                          : "bg-slate-100 text-slate-600"
                                      }`}
                                    >
                                      <Camera aria-hidden className="h-3 w-3" />
                                      {Number.isFinite(photoMin) ? photoMin : 0} photo
                                      {photoMin === 1 ? "" : "s"} min
                                    </span>
                                  </div>

                                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                                    Description
                                    <input
                                      className="input mt-1 font-normal normal-case tracking-normal"
                                      onChange={(event) =>
                                        setTaskDrafts((current) => ({
                                          ...current,
                                          [task._id]: {
                                            ...current[task._id],
                                            description: event.target.value,
                                          },
                                        }))
                                      }
                                      value={draft?.description ?? ""}
                                    />
                                  </label>

                                  <div className="mt-3 grid min-w-0 grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] gap-3">
                                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                                      Sort order
                                      <input
                                        className="input mt-1 font-normal normal-case tracking-normal"
                                        onChange={(event) =>
                                          setTaskDrafts((current) => ({
                                            ...current,
                                            [task._id]: {
                                              ...current[task._id],
                                              sortOrder: event.target.value,
                                            },
                                          }))
                                        }
                                        type="number"
                                        value={draft?.sortOrder ?? ""}
                                      />
                                    </label>
                                    <div className="block min-w-0 text-xs font-bold uppercase tracking-wider text-slate-600">
                                      <span>Required photos</span>
                                      <div className="mt-1 flex min-w-0 items-center gap-1">
                                        <button
                                          aria-label="Decrease required photos"
                                          className="field-button secondary inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-2"
                                          onClick={() =>
                                            setTaskDrafts((current) => ({
                                              ...current,
                                              [task._id]: {
                                                ...current[task._id],
                                                requiredPhotoMin: stepPhotoValue(
                                                  current[task._id]?.requiredPhotoMin ?? "0",
                                                  -1
                                                ),
                                              },
                                            }))
                                          }
                                          type="button"
                                        >
                                          <Minus aria-hidden className="h-4 w-4" />
                                        </button>
                                        <input
                                          aria-label="Required photos"
                                          className="input min-w-0 flex-1 px-1 text-center font-bold tabular-nums"
                                          min="0"
                                          onChange={(event) =>
                                            setTaskDrafts((current) => ({
                                              ...current,
                                              [task._id]: {
                                                ...current[task._id],
                                                requiredPhotoMin: event.target.value,
                                              },
                                            }))
                                          }
                                          type="number"
                                          value={draft?.requiredPhotoMin ?? ""}
                                        />
                                        <button
                                          aria-label="Increase required photos"
                                          className="field-button secondary inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-2"
                                          onClick={() =>
                                            setTaskDrafts((current) => ({
                                              ...current,
                                              [task._id]: {
                                                ...current[task._id],
                                                requiredPhotoMin: stepPhotoValue(
                                                  current[task._id]?.requiredPhotoMin ?? "0",
                                                  1
                                                ),
                                              },
                                            }))
                                          }
                                          type="button"
                                        >
                                          <Plus aria-hidden className="h-4 w-4" />
                                        </button>
                                      </div>
                                    </div>
                                  </div>

                                  <div className="mt-3 flex flex-wrap gap-2">
                                    <button
                                      className="field-button primary inline-flex min-h-[44px] items-center gap-1.5 px-4"
                                      disabled={savingTaskId === task._id}
                                      onClick={() => void handleSaveTask(task._id)}
                                      type="button"
                                    >
                                      <Check aria-hidden className="h-4 w-4" />
                                      {savingTaskId === task._id ? "Saving..." : "Save Task"}
                                    </button>

                                    {confirmAction === confirmKey ? (
                                      <div className="animate-slide-up flex flex-wrap gap-2">
                                        <button
                                          className="field-button danger inline-flex min-h-[44px] items-center gap-1.5 px-4"
                                          disabled={savingTaskId === task._id}
                                          onClick={() => {
                                            setConfirmAction(null);
                                            void handleRemoveTask(task._id);
                                          }}
                                          type="button"
                                        >
                                          <Trash2 aria-hidden className="h-4 w-4" />
                                          Confirm Delete
                                        </button>
                                        <button
                                          className="field-button ghost min-h-[44px] px-4"
                                          onClick={() => setConfirmAction(null)}
                                          type="button"
                                        >
                                          Cancel
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        className="field-button danger inline-flex min-h-[44px] items-center gap-1.5 px-4"
                                        disabled={savingTaskId === task._id}
                                        onClick={() => setConfirmAction(confirmKey)}
                                        type="button"
                                      >
                                        <Trash2 aria-hidden className="h-4 w-4" />
                                        Remove Task
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
