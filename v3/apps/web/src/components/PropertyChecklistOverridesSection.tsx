import { FormEvent, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { Id } from "convex/_generated/dataModel";
import { api } from "convex/_generated/api";
import toast from "react-hot-toast";
import {
  AlertTriangle,
  Bath,
  BedDouble,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  DoorOpen,
  Layers,
  ListChecks,
  Minus,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useEdition } from "@/editions/EditionContext";

type ChecklistType = "CLEANING" | "INSPECTION";
type RoomGenerationMode = "SINGLE" | "PER_BEDROOM" | "PER_BATHROOM";
type TaskListFilter = "ALL" | "CLEANING" | "INSPECTION";

type EffectiveTask = {
  key: string;
  checklistType: ChecklistType;
  description: string;
  sortOrder: number;
  requiredPhotoMin?: number;
};

type EffectiveRoom = {
  key: string;
  name: string;
  description?: string;
  sortOrder: number;
  generationMode?: RoomGenerationMode;
  isActive: boolean;
  tasks: EffectiveTask[];
};

type EffectiveTemplateLibrary = {
  source: "BASE_TEMPLATE" | "PROPERTY_OVERRIDE";
  hasOverrides: boolean;
  rooms: EffectiveRoom[];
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

function inferRoomGenerationMode(room: {
  name: string;
  generationMode?: RoomGenerationMode;
}) {
  if (room.generationMode) {
    return room.generationMode;
  }

  const normalizedName = room.name.trim().toLowerCase();
  if (normalizedName === "bedroom" || normalizedName.startsWith("bedroom ")) {
    return "PER_BEDROOM" as const;
  }

  if (normalizedName === "bathroom" || normalizedName.startsWith("bathroom ")) {
    return "PER_BATHROOM" as const;
  }

  return "SINGLE" as const;
}

function deriveRoomNames(params: {
  room: { name: string; generationMode?: RoomGenerationMode };
  bedrooms?: number;
  bathrooms?: number;
}) {
  const generationMode = inferRoomGenerationMode(params.room);

  if (generationMode === "PER_BEDROOM") {
    const count = Math.max(1, params.bedrooms ?? 1);
    return Array.from({ length: count }, (_, index) => `Bedroom ${index + 1}`);
  }

  if (generationMode === "PER_BATHROOM") {
    const count = Math.max(1, params.bathrooms ?? 1);
    return Array.from({ length: count }, (_, index) => `Bathroom ${index + 1}`);
  }

  return [params.room.name];
}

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

export function PropertyChecklistOverridesSection(props: {
  propertyId: Id<"properties">;
  propertyName: string;
  bedrooms?: number;
  bathrooms?: number;
  isArchived: boolean;
  bootstrapDisabled: boolean;
  onBootstrapTemplates: () => Promise<void>;
}) {
  const {
    propertyId,
    propertyName,
    bedrooms,
    bathrooms,
    isArchived,
    bootstrapDisabled,
    onBootstrapTemplates,
  } = props;

  const { edition } = useEdition();
  const isSpatialBento = edition === "edition-2";

  const library = useQuery(api.templates.listEffectiveForProperty, {
    propertyId,
    includeInactive: true,
  }) as EffectiveTemplateLibrary | undefined;

  const createPropertyOverrides = useMutation(api.templates.createPropertyOverrides);
  const resetPropertyOverrides = useMutation(api.templates.resetPropertyOverrides);
  const createPropertyRoom = useMutation(api.templates.createPropertyOverrideRoom);
  const updatePropertyRoom = useMutation(api.templates.updatePropertyOverrideRoom);
  const removePropertyRoom = useMutation(api.templates.removePropertyOverrideRoom);
  const createPropertyTask = useMutation(api.templates.createPropertyOverrideTask);
  const updatePropertyTask = useMutation(api.templates.updatePropertyOverrideTask);
  const removePropertyTask = useMutation(api.templates.removePropertyOverrideTask);

  const [previewCollapsed, setPreviewCollapsed] = useState(true);
  const [showAddRoomForm, setShowAddRoomForm] = useState(false);
  const [confirmAction, setConfirmAction] = useState<string | null>(null);
  const [taskFilter, setTaskFilter] = useState<TaskListFilter>(
    isSpatialBento ? "ALL" : "CLEANING"
  );
  const [selectedRoomKey, setSelectedRoomKey] = useState<string | null>(null);
  const [creatingOverrideCopy, setCreatingOverrideCopy] = useState(false);
  const [resettingOverrides, setResettingOverrides] = useState(false);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [savingRoom, setSavingRoom] = useState(false);
  const [creatingTaskType, setCreatingTaskType] = useState<ChecklistType | null>(null);
  const [savingTaskKey, setSavingTaskKey] = useState<string | null>(null);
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
    setTaskFilter(isSpatialBento ? "ALL" : "CLEANING");
  }, [isSpatialBento]);

  const selectedRoom = useMemo(
    () => library?.rooms.find((room) => room.key === selectedRoomKey) ?? null,
    [library?.rooms, selectedRoomKey]
  );

  useEffect(() => {
    if (!library?.hasOverrides || library.rooms.length === 0) {
      setSelectedRoomKey(null);
      return;
    }

    if (!selectedRoomKey || !library.rooms.some((room) => room.key === selectedRoomKey)) {
      setSelectedRoomKey(library.rooms[0].key);
    }
  }, [library?.hasOverrides, library?.rooms, selectedRoomKey]);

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
          task.key,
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
    if (!selectedRoom) {
      return {
        CLEANING: [] as EffectiveTask[],
        INSPECTION: [] as EffectiveTask[],
      };
    }

    return {
      CLEANING: selectedRoom.tasks
        .filter((task) => task.checklistType === "CLEANING")
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder),
      INSPECTION: selectedRoom.tasks
        .filter((task) => task.checklistType === "INSPECTION")
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder),
    };
  }, [selectedRoom]);

  const preview = useMemo(() => {
    if (!library) {
      return null;
    }

    const activeRooms = library.rooms.filter((room) => room.isActive);
    const previewRooms = activeRooms.flatMap((room) =>
      deriveRoomNames({
        room,
        bedrooms,
        bathrooms,
      }).map((roomName) => ({
        key: room.key,
        roomName,
        cleaningTasks: room.tasks.filter((task) => task.checklistType === "CLEANING"),
        inspectionTasks: room.tasks.filter((task) => task.checklistType === "INSPECTION"),
      }))
    );

    return {
      CLEANING: previewRooms.filter((room) => room.cleaningTasks.length > 0),
      INSPECTION: previewRooms.filter((room) => room.inspectionTasks.length > 0),
    };
  }, [bathrooms, bedrooms, library]);

  async function handleCreateOverrideCopy() {
    setCreatingOverrideCopy(true);
    try {
      const result = await createPropertyOverrides({ propertyId });
      toast.success(`Created ${result.roomsCopied} property override room(s)`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to create property overrides"
      );
    } finally {
      setCreatingOverrideCopy(false);
    }
  }

  async function handleResetOverrides() {
    setResettingOverrides(true);
    try {
      await resetPropertyOverrides({ propertyId });
      setConfirmAction(null);
      toast.success("Property checklist reset to the base template");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to reset property overrides"
      );
    } finally {
      setResettingOverrides(false);
    }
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
      const roomKey = await createPropertyRoom({
        propertyId,
        name: newRoomForm.name.trim(),
        description: newRoomForm.description.trim() || undefined,
        sortOrder,
        generationMode: newRoomForm.generationMode,
      });
      setSelectedRoomKey(roomKey);
      setNewRoomForm({
        ...defaultRoomForm,
        sortOrder: String(sortOrder + 10),
      });
      setShowAddRoomForm(false);
      toast.success("Property room created");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create property room");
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
      await updatePropertyRoom({
        propertyId,
        roomKey: selectedRoom.key,
        name: roomForm.name.trim(),
        description: roomForm.description.trim() || undefined,
        sortOrder,
        generationMode: roomForm.generationMode,
        isActive: roomForm.isActive,
      });
      toast.success("Property room updated");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save property room");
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
      await removePropertyRoom({
        propertyId,
        roomKey: selectedRoom.key,
      });
      setConfirmAction(null);
      toast.success("Property room removed");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to remove property room");
    } finally {
      setSavingRoom(false);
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
      await createPropertyTask({
        propertyId,
        roomKey: selectedRoom.key,
        checklistType: newTaskForm.checklistType,
        description: newTaskForm.description.trim(),
        sortOrder,
        requiredPhotoMin,
      });
      if (taskFilter !== "ALL" && taskFilter !== newTaskForm.checklistType) {
        setTaskFilter(newTaskForm.checklistType);
      }
      setNewTaskForm((current) => ({
        ...current,
        description: "",
        sortOrder: String(sortOrder + 1),
      }));
      toast.success("Property task created");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create property task");
    } finally {
      setCreatingTaskType(null);
    }
  }

  async function handleSaveTask(taskKey: string) {
    if (!selectedRoom) {
      return;
    }

    const draft = taskDrafts[taskKey];
    if (!draft) {
      return;
    }

    const sortOrder = Number(draft.sortOrder);
    const requiredPhotoMin = Number(draft.requiredPhotoMin);
    if (!Number.isFinite(sortOrder) || !Number.isFinite(requiredPhotoMin)) {
      toast.error("Task sort order and photo minimum must be numbers");
      return;
    }

    setSavingTaskKey(taskKey);
    try {
      await updatePropertyTask({
        propertyId,
        roomKey: selectedRoom.key,
        taskKey,
        description: draft.description.trim(),
        sortOrder,
        requiredPhotoMin,
      });
      toast.success("Property task updated");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save property task");
    } finally {
      setSavingTaskKey(null);
    }
  }

  async function handleRemoveTask(taskKey: string) {
    if (!selectedRoom) {
      return;
    }

    setSavingTaskKey(taskKey);
    try {
      await removePropertyTask({
        propertyId,
        roomKey: selectedRoom.key,
        taskKey,
      });
      setConfirmAction(null);
      toast.success("Property task removed");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to remove property task");
    } finally {
      setSavingTaskKey(null);
    }
  }

  const previewSourceLabel =
    library?.source === "PROPERTY_OVERRIDE" ? "Property-specific override" : "Base template";

  const editingLocked =
    isArchived ||
    creatingOverrideCopy ||
    resettingOverrides ||
    creatingRoom ||
    savingRoom ||
    creatingTaskType !== null ||
    savingTaskKey !== null;

  const visibleChecklistTypes: ChecklistType[] =
    taskFilter === "ALL" ? ["CLEANING", "INSPECTION"] : [taskFilter];

  const surfaceShell = isSpatialBento
    ? "min-w-0 rounded-[24px] border border-slate-200/90 bg-white p-3.5 shadow-sm sm:p-5"
    : "min-w-0 rounded-[26px] border border-brand-100 bg-white p-3.5 shadow-sm sm:p-6";

  return (
    <div className="min-w-0 space-y-4">
      {/* ── Live Effective Checklist Preview ── */}
      <section className={surfaceShell}>
        <button
          className="focus-ring flex min-h-[44px] w-full flex-wrap items-center justify-between gap-3 rounded-xl text-left"
          onClick={() => setPreviewCollapsed((prev) => !prev)}
          type="button"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span
              className={`grid size-10 shrink-0 place-items-center rounded-xl border ${
                library?.hasOverrides
                  ? "border-brand-200 bg-brand-50 text-brand-700"
                  : "border-cyan-200 bg-cyan-50 text-cyan-800"
              }`}
            >
              <ClipboardCheck aria-hidden className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 sm:text-lg">Effective Checklist Preview</h2>
                <span
                  className={
                    library?.hasOverrides ? "pill-badge" : "pill-badge accent"
                  }
                >
                  {previewSourceLabel}
                </span>
              </div>
              <p className="text-sm text-slate-600">
                Using {bedrooms ?? 1} bedroom(s) and {bathrooms ?? 1} bathroom(s) to expand
                worker checklists.
              </p>
            </div>
          </div>
          <span className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-extrabold uppercase tracking-wider text-slate-700">
            {previewCollapsed ? "Expand Preview" : "Collapse"}
            {previewCollapsed ? (
              <ChevronDown aria-hidden className="h-4 w-4 text-slate-500" />
            ) : (
              <ChevronUp aria-hidden className="h-4 w-4 text-slate-500" />
            )}
          </span>
        </button>

        {!previewCollapsed && (
          <div className="mt-4 border-t border-slate-100 pt-4">
            {library === undefined || preview === null ? (
              <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <div className="skeleton h-36 rounded-2xl" />
                <div className="skeleton h-36 rounded-2xl" />
              </div>
            ) : library.rooms.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5">
                <p className="text-sm font-bold text-slate-800">
                  No checklist template rooms exist yet.
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  Create the starter room library first, then this property can branch into its own
                  private override copy.
                </p>
                <button
                  className="field-button primary mt-3 inline-flex min-h-[44px] items-center gap-2 px-4"
                  disabled={bootstrapDisabled}
                  onClick={() => void onBootstrapTemplates()}
                  type="button"
                >
                  <Sparkles aria-hidden className="h-4 w-4" />
                  Create Starter Templates
                </button>
              </div>
            ) : library.rooms.every((room) => room.isActive !== true) ? (
              <div className="rounded-2xl border border-dashed border-amber-300 bg-amber-50/70 p-4">
                <p className="text-sm font-bold text-amber-900">
                  All effective rooms are inactive for this property.
                </p>
                <p className="mt-1 text-sm text-amber-800">
                  Reactivate at least one room before workers start new checklists here.
                </p>
              </div>
            ) : (
              <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                {(["CLEANING", "INSPECTION"] as ChecklistType[]).map((checklistType) => {
                  const isCleaning = checklistType === "CLEANING";
                  return (
                    <div
                      key={checklistType}
                      className={`min-w-0 rounded-2xl border p-3 sm:p-4 ${
                        isCleaning
                          ? "border-brand-200/90 bg-brand-50/35"
                          : "border-cyan-200/90 bg-cyan-50/35"
                      }`}
                    >
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider ${
                              isCleaning
                                ? "bg-brand-100 text-brand-800"
                                : "bg-cyan-100 text-cyan-800"
                            }`}
                          >
                            {isCleaning ? "Cleaning" : "Inspection"}
                          </span>
                          <h3 className="font-bold text-slate-900">Checklist</h3>
                        </div>
                        <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-slate-600 shadow-2xs">
                          {preview[checklistType].length} rooms
                        </span>
                      </div>

                      {preview[checklistType].length === 0 ? (
                        <p className="text-sm text-slate-500">
                          No {checklistType.toLowerCase()} rooms are active for this property.
                        </p>
                      ) : (
                        <div className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                          {preview[checklistType].map((room) => {
                            const tasks =
                              checklistType === "CLEANING"
                                ? room.cleaningTasks
                                : room.inspectionTasks;
                            const maxPhotos = Math.max(
                              2,
                              ...tasks.map((task) => task.requiredPhotoMin ?? 0)
                            );

                            return (
                              <div
                                key={`${checklistType}-${room.key}-${room.roomName}`}
                                className="min-w-0 rounded-xl border border-white bg-white p-3 shadow-xs"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <p className="min-w-0 break-words text-sm font-bold text-slate-900">
                                    {room.roomName}
                                  </p>
                                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                                    <Camera aria-hidden className="h-3 w-3 text-slate-500" />
                                    {maxPhotos}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-xs font-semibold text-slate-500">
                                  {tasks.length} {tasks.length === 1 ? "task" : "tasks"}
                                </p>
                                <ul className="mt-2 space-y-1 text-xs text-slate-600">
                                  {tasks.map((task) => (
                                    <li key={task.key} className="flex items-start gap-1.5">
                                      <span
                                        aria-hidden
                                        className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                                          isCleaning ? "bg-brand-400" : "bg-cyan-500"
                                        }`}
                                      />
                                      <span className="min-w-0 break-words">{task.description}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* ── Property Checklist Overrides Workbench ── */}
      <section className={surfaceShell}>
        <div className="mb-4 flex min-w-0 flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-brand-200 bg-brand-50 text-brand-700">
              <Layers aria-hidden className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold sm:text-lg text-slate-900">Property Checklist Overrides</h2>
              <p className="text-sm text-slate-600">
                Clone the shared template into a private copy for {propertyName}, then tailor room
                rules and task standards without affecting other properties.
              </p>
            </div>
          </div>

          {library?.hasOverrides ? (
            confirmAction === "resetOverrides" ? (
              <div className="animate-slide-up flex flex-wrap items-center gap-2">
                <button
                  className="field-button danger inline-flex min-h-[44px] items-center gap-1.5 px-4"
                  disabled={editingLocked}
                  onClick={() => void handleResetOverrides()}
                  type="button"
                >
                  <RotateCcw aria-hidden className="h-4 w-4" />
                  {resettingOverrides ? "Resetting..." : "Confirm Reset to Base"}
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
                className="field-button secondary inline-flex min-h-[44px] items-center gap-2 px-4"
                disabled={editingLocked}
                onClick={() => setConfirmAction("resetOverrides")}
                type="button"
              >
                <RotateCcw aria-hidden className="h-4 w-4" />
                Reset To Base Template
              </button>
            )
          ) : null}
        </div>

        {isArchived && (
          <div className="mb-4 flex items-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-sm font-medium text-amber-900">
            <AlertTriangle aria-hidden className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              This property is archived. Override edits are disabled until it is restored.
            </span>
          </div>
        )}

        {library === undefined ? (
          <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
            <div className="skeleton h-64 rounded-2xl" />
            <div className="skeleton h-64 rounded-2xl" />
          </div>
        ) : !library.hasOverrides ? (
          <div className="rounded-2xl border border-dashed border-brand-200 bg-linear-to-br from-brand-50/60 via-white to-cyan-50/50 p-5 sm:p-6">
            <p className="text-base font-bold text-slate-900">
              {library.rooms.length === 0
                ? "No base checklist library exists yet."
                : "Following the shared base template"}
            </p>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">
              {library.rooms.length === 0
                ? "Create the starter room library first, then branch into property-specific standards."
                : "Create a private property override copy to customize rooms, photo minimums, or custom tasks for this home alone."}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {library.rooms.length === 0 ? (
                <button
                  className="field-button primary inline-flex min-h-[44px] items-center gap-2 px-4"
                  disabled={bootstrapDisabled}
                  onClick={() => void onBootstrapTemplates()}
                  type="button"
                >
                  <Sparkles aria-hidden className="h-4 w-4" />
                  Create Starter Templates
                </button>
              ) : (
                <button
                  className="field-button primary inline-flex min-h-[44px] items-center gap-2 px-4"
                  disabled={editingLocked}
                  onClick={() => void handleCreateOverrideCopy()}
                  type="button"
                >
                  <Plus aria-hidden className="h-4 w-4" />
                  {creatingOverrideCopy ? "Creating Copy..." : "Create Property Override Copy"}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div
            className={`grid min-w-0 grid-cols-1 gap-4 ${
              isSpatialBento
                ? "xl:grid-cols-[minmax(0,20.5rem)_minmax(0,1fr)]"
                : "lg:grid-cols-[minmax(0,19.5rem)_minmax(0,1fr)]"
            }`}
          >
            {/* ── Left Room Rail (compact pill selector on phones) ── */}
            <aside className="min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-slate-50/75 p-3 sm:p-3.5">
              <div className="flex min-w-0 items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900">Override Rooms</h3>
                  <p className="text-xs text-slate-500">
                    {library.rooms.length} room{library.rooms.length === 1 ? "" : "s"} for{" "}
                    {propertyName}
                  </p>
                </div>
                <button
                  className="field-button secondary inline-flex min-h-[44px] shrink-0 items-center gap-1.5 px-3 text-xs"
                  disabled={editingLocked}
                  onClick={() => setShowAddRoomForm((prev) => !prev)}
                  type="button"
                >
                  {showAddRoomForm ? (
                    <>
                      <X aria-hidden className="h-3.5 w-3.5" />
                      Close
                    </>
                  ) : (
                    <>
                      <Plus aria-hidden className="h-3.5 w-3.5" />
                      Add Room
                    </>
                  )}
                </button>
              </div>

              {showAddRoomForm && (
                <form
                  className="animate-slide-up min-w-0 space-y-3 rounded-2xl border border-brand-200 bg-white p-3.5 shadow-xs"
                  onSubmit={handleCreateRoom}
                >
                  <h4 className="text-sm font-bold text-slate-900">New Override Room</h4>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                    Room name
                    <input
                      className="input mt-1 font-normal normal-case tracking-normal"
                      onChange={(event) =>
                        setNewRoomForm((current) => ({ ...current, name: event.target.value }))
                      }
                      placeholder="e.g. Sunroom or Pool Deck"
                      required
                      value={newRoomForm.name}
                    />
                  </label>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                    Description
                    <textarea
                      className="input mt-1 min-h-16 font-normal normal-case tracking-normal"
                      onChange={(event) =>
                        setNewRoomForm((current) => ({
                          ...current,
                          description: event.target.value,
                        }))
                      }
                      value={newRoomForm.description}
                    />
                  </label>
                  <div className="grid min-w-0 grid-cols-2 gap-2.5">
                    <label className="block min-w-0 text-xs font-bold uppercase tracking-wider text-slate-600">
                      Sort order
                      <input
                        className="input mt-1 font-normal normal-case tracking-normal"
                        onChange={(event) =>
                          setNewRoomForm((current) => ({
                            ...current,
                            sortOrder: event.target.value,
                          }))
                        }
                        type="number"
                        value={newRoomForm.sortOrder}
                      />
                    </label>
                    <label className="block min-w-0 text-xs font-bold uppercase tracking-wider text-slate-600">
                      Mode
                      <select
                        className="input mt-1 w-full min-w-0 max-w-full truncate font-normal normal-case tracking-normal"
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
                            {option.shortLabel}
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
                  <button
                    className="field-button primary inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4"
                    disabled={editingLocked}
                    type="submit"
                  >
                    <Plus aria-hidden className="h-4 w-4" />
                    {creatingRoom ? "Creating..." : "Create Property Room"}
                  </button>
                </form>
              )}

              {/* Phones/tablets: horizontal room pill selector keeps the editor above the fold */}
              <div
                aria-label="Override rooms"
                className="-mx-1 flex min-w-0 gap-2 overflow-x-auto px-1 pb-1 scrollbar-none snap-x lg:hidden"
                role="group"
              >
                {library.rooms.map((room) => {
                  const selected = selectedRoomKey === room.key;
                  return (
                    <button
                      key={room.key}
                      aria-pressed={selected}
                      className={`focus-ring inline-flex min-h-[44px] max-w-[14rem] shrink-0 snap-start items-center gap-1.5 rounded-full border px-3 text-xs font-bold whitespace-nowrap transition ${
                        selected
                          ? "border-brand-600 bg-brand-600 text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-700 hover:border-brand-300"
                      }`}
                      onClick={() => setSelectedRoomKey(room.key)}
                      type="button"
                    >
                      <span
                        aria-hidden
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          room.isActive
                            ? selected
                              ? "bg-white"
                              : "bg-emerald-500"
                            : "bg-slate-300"
                        }`}
                      />
                      <span className="truncate">{room.name}</span>
                      <span
                        className={`shrink-0 tabular-nums ${
                          selected ? "text-white/80" : "text-slate-400"
                        }`}
                      >
                        {room.tasks.length}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="hidden min-w-0 space-y-2 lg:block">
                {library.rooms.map((room) => {
                  const selected = selectedRoomKey === room.key;
                  const mode = inferRoomGenerationMode(room);
                  const cleanCount = room.tasks.filter(
                    (t) => t.checklistType === "CLEANING"
                  ).length;
                  const inspectCount = room.tasks.filter(
                    (t) => t.checklistType === "INSPECTION"
                  ).length;

                  return (
                    <button
                      key={room.key}
                      className={`focus-ring press-tactile min-h-[44px] w-full min-w-0 rounded-2xl border p-3 text-left transition ${
                        selected
                          ? "border-brand-500 bg-white ring-2 ring-brand-200/70 shadow-xs"
                          : "border-slate-200 bg-white/90 hover:border-brand-300 hover:bg-white"
                      }`}
                      onClick={() => setSelectedRoomKey(room.key)}
                      type="button"
                    >
                      <div className="flex min-w-0 items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="inline-flex h-5 min-w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 px-1.5 text-[11px] font-extrabold tabular-nums text-slate-700">
                              #{room.sortOrder}
                            </span>
                            <p className="truncate text-sm font-bold text-slate-900">
                              {room.name}
                            </p>
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                              <GenerationModeIcon mode={mode} />
                              {generationModeShortLabel(mode)}
                            </span>
                            <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-bold text-brand-700">
                              {cleanCount} clean
                            </span>
                            <span className="rounded-full bg-cyan-50 px-2 py-0.5 text-[10px] font-bold text-cyan-800">
                              {inspectCount} inspect
                            </span>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                            room.isActive
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-600"
                          }`}
                        >
                          {room.isActive ? "Active" : "Off"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* ── Right Room Override Studio ── */}
            <div className="min-w-0 space-y-4">
              {!selectedRoom ? (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-sm text-slate-600">
                  Select a property room to edit its rules and task overrides.
                </div>
              ) : (
                <>
                  {/* Room Metadata Card */}
                  <section className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50/60 p-3 sm:p-4">
                    <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="break-words text-base font-bold text-slate-900">
                          {selectedRoom.name} · Room Rules
                        </h3>
                        <p className="text-xs text-slate-500">
                          Applies only to {propertyName} checklists.
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold uppercase ${
                          roomForm.isActive
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-200 text-slate-600"
                        }`}
                      >
                        {roomForm.isActive ? "Active in checklists" : "Inactive"}
                      </span>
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
                            setRoomForm((current) => ({
                              ...current,
                              sortOrder: event.target.value,
                            }))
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

                    <label className="mt-3 block text-sm font-semibold text-slate-700">
                      Description
                      <textarea
                        className="input mt-1 min-h-20"
                        onChange={(event) =>
                          setRoomForm((current) => ({
                            ...current,
                            description: event.target.value,
                          }))
                        }
                        value={roomForm.description}
                      />
                    </label>

                    <div className="mt-3 flex min-w-0 flex-wrap items-center justify-between gap-3">
                      <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700">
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
                          disabled={editingLocked}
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
                              disabled={editingLocked}
                              onClick={() => void handleRemoveRoom()}
                              type="button"
                            >
                              <Trash2 aria-hidden className="h-4 w-4" />
                              Confirm Delete
                            </button>
                            <button
                              className="field-button ghost min-h-[44px] px-3"
                              onClick={() => setConfirmAction(null)}
                              type="button"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            className="field-button danger inline-flex min-h-[44px] items-center gap-1.5 px-4"
                            disabled={editingLocked}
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

                  {/* Quick + Add Property Task Bar */}
                  <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs sm:p-4">
                    <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-base font-bold text-slate-900">Add Property Task</h3>
                        <p className="text-xs text-slate-500">
                          Add a custom cleaning or inspection check to {selectedRoom.name}.
                        </p>
                      </div>
                      <div className="grid w-full grid-cols-2 rounded-xl border border-slate-200 bg-slate-100 p-1 sm:inline-flex sm:w-auto">
                        {(["CLEANING", "INSPECTION"] as ChecklistType[]).map((type) => {
                          const active = newTaskForm.checklistType === type;
                          return (
                            <button
                              key={type}
                              className={`min-h-[40px] rounded-lg px-3 text-xs font-extrabold uppercase tracking-wider whitespace-nowrap transition ${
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
                          placeholder={`Describe ${newTaskForm.checklistType.toLowerCase()} step...`}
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
                        <span>Min Photos</span>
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
                          disabled={editingLocked}
                          type="submit"
                        >
                          <Plus aria-hidden className="h-4 w-4" />
                          {creatingTaskType ? "Adding..." : "Add Task"}
                        </button>
                      </div>
                    </form>
                  </section>

                  {/* Segmented View Bar for Cleaning vs Inspection */}
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <div className="grid w-full min-w-0 grid-cols-3 rounded-xl border border-slate-200 bg-slate-100 p-1 sm:inline-flex sm:w-auto">
                      {(
                        [
                          {
                            id: "CLEANING" as TaskListFilter,
                            label: `Cleaning (${groupedTasks.CLEANING.length})`,
                          },
                          {
                            id: "INSPECTION" as TaskListFilter,
                            label: `Inspection (${groupedTasks.INSPECTION.length})`,
                          },
                          {
                            id: "ALL" as TaskListFilter,
                            label: "Both",
                          },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          className={`min-h-[44px] min-w-0 truncate rounded-lg px-2 text-xs font-extrabold whitespace-nowrap transition sm:px-3 ${
                            taskFilter === tab.id
                              ? "bg-white text-slate-900 shadow-xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                          onClick={() => setTaskFilter(tab.id)}
                          type="button"
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Jewel Task Cards Grid */}
                  <div
                    className={`grid min-w-0 grid-cols-1 gap-4 ${
                      taskFilter === "ALL" ? "2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : ""
                    }`}
                  >
                    {visibleChecklistTypes.map((type) => {
                      const isCleaning = type === "CLEANING";
                      const tasks = groupedTasks[type];

                      return (
                        <section
                          key={type}
                          className={`min-w-0 rounded-2xl border p-3 sm:p-4 ${
                            isCleaning
                              ? "border-brand-200 bg-brand-50/30"
                              : "border-cyan-200 bg-cyan-50/30"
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
                              <h3 className="text-base font-bold text-slate-900">
                                {isCleaning ? "Cleaning Tasks" : "Inspection Tasks"}
                              </h3>
                            </div>
                            <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-slate-600 shadow-2xs">
                              {tasks.length}
                            </span>
                          </div>

                          {tasks.length === 0 ? (
                            <div className="rounded-2xl border border-dashed border-slate-300 bg-white/80 p-5 text-center">
                              <ListChecks
                                aria-hidden
                                className="mx-auto h-6 w-6 text-slate-400"
                              />
                              <p className="mt-2 text-sm font-semibold text-slate-700">
                                No {type.toLowerCase()} tasks in {selectedRoom.name}.
                              </p>
                              <p className="mt-0.5 text-xs text-slate-500">
                                Use the Add Property Task bar above to create one.
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-3">
                              {tasks.map((task) => {
                                const draft = taskDrafts[task.key];
                                const photoMinNum = Number(draft?.requiredPhotoMin ?? 0);
                                const confirmKey = `removeTask:${task.key}`;

                                return (
                                  <div
                                    key={task.key}
                                    className={`min-w-0 rounded-2xl border bg-white p-3 shadow-xs transition sm:p-3.5 ${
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
                                          photoMinNum > 0
                                            ? "bg-amber-50 text-amber-800 border border-amber-200"
                                            : "bg-slate-100 text-slate-600"
                                        }`}
                                      >
                                        <Camera aria-hidden className="h-3 w-3" />
                                        {Number.isFinite(photoMinNum) ? photoMinNum : 0} photo
                                        {photoMinNum === 1 ? "" : "s"} min
                                      </span>
                                    </div>

                                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                                      Description
                                      <input
                                        className="input mt-1 font-normal normal-case tracking-normal"
                                        onChange={(event) =>
                                          setTaskDrafts((current) => ({
                                            ...current,
                                            [task.key]: {
                                              ...current[task.key],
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
                                              [task.key]: {
                                                ...current[task.key],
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
                                                [task.key]: {
                                                  ...current[task.key],
                                                  requiredPhotoMin: stepPhotoValue(
                                                    current[task.key]?.requiredPhotoMin ?? "0",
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
                                                [task.key]: {
                                                  ...current[task.key],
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
                                                [task.key]: {
                                                  ...current[task.key],
                                                  requiredPhotoMin: stepPhotoValue(
                                                    current[task.key]?.requiredPhotoMin ?? "0",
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
                                        disabled={editingLocked}
                                        onClick={() => void handleSaveTask(task.key)}
                                        type="button"
                                      >
                                        <Check aria-hidden className="h-4 w-4" />
                                        {savingTaskKey === task.key ? "Saving..." : "Save Task"}
                                      </button>

                                      {confirmAction === confirmKey ? (
                                        <div className="animate-slide-up flex flex-wrap gap-2">
                                          <button
                                            className="field-button danger inline-flex min-h-[44px] items-center gap-1.5 px-4"
                                            disabled={editingLocked}
                                            onClick={() => void handleRemoveTask(task.key)}
                                            type="button"
                                          >
                                            <Trash2 aria-hidden className="h-4 w-4" />
                                            Confirm Delete
                                          </button>
                                          <button
                                            className="field-button ghost min-h-[44px] px-3"
                                            onClick={() => setConfirmAction(null)}
                                            type="button"
                                          >
                                            Cancel
                                          </button>
                                        </div>
                                      ) : (
                                        <button
                                          className="field-button danger inline-flex min-h-[44px] items-center gap-1.5 px-4"
                                          disabled={editingLocked}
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
          </div>
        )}
      </section>
    </div>
  );
}
