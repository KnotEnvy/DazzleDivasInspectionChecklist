import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { Id } from "convex/_generated/dataModel";
import { api } from "convex/_generated/api";
import toast from "react-hot-toast";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bath,
  BedDouble,
  BriefcaseBusiness,
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  Clock,
  Copy,
  DollarSign,
  FileText,
  Globe,
  Home,
  KeyRound,
  Layers,
  Lock,
  MapPin,
  Pause,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { PROPERTY_TYPES } from "@dazzle/shared";
import { ButterflyEmptyState } from "@/components/ButterflyEmptyState";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { PropertyChecklistOverridesSection } from "@/components/PropertyChecklistOverridesSection";
import { useEdition } from "@/editions/EditionContext";
import {
  BILLING_MODE_OPTIONS,
  getBillingModeMeta,
  type BillingMode,
} from "@/lib/billingModes";

const DAY_MS = 24 * 60 * 60 * 1000;

type PropertyStatusFilter = "ACTIVE" | "ALL" | "ARCHIVED";
type WorkbenchTab = "DETAILS" | "CREW" | "PLANS" | "OVERRIDES";

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || name;
}

type AssignmentSummary = {
  cleaners: number;
  inspectors: number;
};

type ScheduleSummary = {
  activePlans: number;
};

type AdminProperty = {
  _id: Id<"properties">;
  name: string;
  address: string;
  clientLabel?: string;
  billingMode?: BillingMode;
  propertyType: "RESIDENTIAL" | "COMMERCIAL";
  bedrooms?: number;
  bathrooms?: number;
  timezone?: string;
  accessInstructions?: string;
  entryMethod?: string;
  serviceNotes?: string;
  isArchived?: boolean;
  assignmentSummary: AssignmentSummary;
  scheduleSummary: ScheduleSummary;
};

type ServicePlan = {
  _id: Id<"servicePlans">;
  planType: "CLEANING" | "INSPECTION" | "DEEP_CLEAN" | "MAINTENANCE";
  frequency: "DAILY" | "WEEKLY" | "BIWEEKLY" | "MONTHLY" | "CUSTOM_RRULE";
  daysOfWeek?: number[];
  timeWindowStart: string;
  timeWindowEnd: string;
  defaultDurationMinutes: number;
  defaultAssigneeRole: "CLEANER" | "INSPECTOR";
  defaultAssigneeId?: Id<"users">;
  priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  notes?: string;
  isActive: boolean;
};

type PropertyJob = {
  _id: Id<"jobs">;
  scheduledStart: number;
  status: "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "BLOCKED";
  jobType: "CLEANING" | "INSPECTION" | "DEEP_CLEAN" | "MAINTENANCE";
  assigneeName?: string | null;
};

type PropertyFormState = {
  name: string;
  address: string;
  clientLabel: string;
  billingMode: BillingMode;
  propertyType: "RESIDENTIAL" | "COMMERCIAL";
  bedrooms: string;
  bathrooms: string;
  timezone: string;
  accessInstructions: string;
  entryMethod: string;
  serviceNotes: string;
};

type AssignmentUser = {
  _id: Id<"users">;
  name: string;
  email: string;
  role: "CLEANER" | "INSPECTOR";
  isActive: boolean;
};

type PropertyAssignment = {
  _id: Id<"propertyAssignments">;
  propertyId: Id<"properties">;
  userId: Id<"users">;
  assignmentRole: "CLEANER" | "INSPECTOR";
  startDate: number;
  endDate?: number;
  isActive: boolean;
  user?: AssignmentUser | null;
};

type PropertyFinanceConfig = {
  _id: Id<"financePropertyConfigs">;
  propertyId: Id<"properties">;
  cleaningRevenuePerJob: number;
  roomComboUnits: number;
  notes?: string;
};

const weekdayLabels: Array<{ value: number; label: string }> = [
  { value: 0, label: "Sun" },
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
];

const ENTRY_METHOD_PRESETS = [
  "Smart Lock",
  "Lockbox",
  "Keypad",
  "Key Fob",
  "Concierge",
];

const JOB_STATUS_BADGE: Record<PropertyJob["status"], string> = {
  SCHEDULED: "pill-badge neutral",
  IN_PROGRESS: "pill-badge accent",
  COMPLETED: "pill-badge success",
  CANCELLED: "pill-badge neutral",
  BLOCKED: "pill-badge danger",
};

function parseOptionalCount(value: string) {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  return Math.floor(parsed);
}

function deriveDefaultRoomComboUnits(params: { bedrooms?: number; bathrooms?: number }) {
  const bedrooms = Math.max(0, params.bedrooms ?? 0);
  const bathrooms = Math.max(0, params.bathrooms ?? 0);

  if (bedrooms === 0 && bathrooms === 0) {
    return undefined;
  }

  return Math.round(((bedrooms + bathrooms) / 2) * 100) / 100;
}

function parseOptionalDecimal(value: string) {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  return Math.round(parsed * 100) / 100;
}

function buildOptionalField<T>(key: string, value: T | undefined) {
  return value === undefined ? {} : { [key]: value };
}

function sortPropertiesByName<T extends { name: string }>(properties: T[]) {
  return properties.slice().sort((left, right) =>
    left.name.localeCompare(right.name, undefined, {
      numeric: true,
      sensitivity: "base",
    })
  );
}

/** Mobile directory window size: keeps the phone DOM light even with 200+ properties. */
const MOBILE_DIRECTORY_PAGE_SIZE = 25;

/** True at Tailwind's `xl` breakpoint and above (side-by-side directory + studio). */
function useIsXlViewport() {
  const query = "(min-width: 80rem)";
  const [matches, setMatches] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(query).matches
      : true
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(query);
    const onChange = () => setMatches(media.matches);
    onChange();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  return matches;
}

function formatWeekdayList(days?: number[]) {
  if (!days || days.length === 0) return "";
  return days
    .map((day) => weekdayLabels.find((w) => w.value === day)?.label ?? String(day))
    .join(", ");
}

export function AdminPropertiesPage() {
  const { edition } = useEdition();
  const isSpatialBento = edition === "edition-2";

  const [confirmAction, setConfirmAction] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<PropertyStatusFilter>("ACTIVE");
  const [searchTerm, setSearchTerm] = useState("");
  const [showCreateStudio, setShowCreateStudio] = useState(false);
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>("DETAILS");
  const [selectedPropertyId, setSelectedPropertyId] = useState<Id<"properties"> | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [celebrateKey, setCelebrateKey] = useState(0);
  const [whisperText, setWhisperText] = useState<string | null>(null);
  // Mobile/tablet (< xl) master-detail drill-down: directory list OR property studio.
  const [mobilePane, setMobilePane] = useState<"list" | "detail">("list");
  const [mobileDirectoryLimit, setMobileDirectoryLimit] = useState(MOBILE_DIRECTORY_PAGE_SIZE);
  const [detailScrollNonce, setDetailScrollNonce] = useState(0);
  const detailPaneRef = useRef<HTMLElement | null>(null);
  const directoryPaneRef = useRef<HTMLElement | null>(null);
  const isXlViewport = useIsXlViewport();

  const allProperties = useQuery(api.properties.listAdmin, {
    includeArchived: true,
  }) as AdminProperty[] | undefined;

  const trimmedSearchTerm = searchTerm.trim().toLowerCase();

  const kpiStats = useMemo(() => {
    const list = allProperties ?? [];
    const active = list.filter((p) => p.isArchived !== true);
    const archived = list.filter((p) => p.isArchived === true);
    return {
      total: list.length,
      activeCount: active.length,
      residentialCount: active.filter((p) => p.propertyType === "RESIDENTIAL").length,
      commercialCount: active.filter((p) => p.propertyType === "COMMERCIAL").length,
      assignedPlansCount: active.reduce(
        (sum, p) => sum + p.scheduleSummary.activePlans,
        0
      ),
      archivedCount: archived.length,
    };
  }, [allProperties]);

  const activeList = useMemo(() => {
    if (!allProperties) return undefined;

    const statusFiltered = allProperties.filter((property) => {
      if (statusFilter === "ACTIVE") return property.isArchived !== true;
      if (statusFilter === "ARCHIVED") return property.isArchived === true;
      return true;
    });

    const searched =
      trimmedSearchTerm.length === 0
        ? statusFiltered
        : statusFiltered.filter((property) => {
            const haystacks = [
              property.name,
              property.address,
              property.clientLabel ?? "",
            ];
            return haystacks.some((value) =>
              value.toLowerCase().includes(trimmedSearchTerm)
            );
          });

    return sortPropertiesByName(searched);
  }, [allProperties, statusFilter, trimmedSearchTerm]);

  // Reset the mobile directory window whenever search or status filter changes.
  useEffect(() => {
    setMobileDirectoryLimit(MOBILE_DIRECTORY_PAGE_SIZE);
  }, [statusFilter, trimmedSearchTerm]);

  const visibleDirectoryProperties = useMemo(() => {
    if (!activeList) return [];
    if (isXlViewport) return activeList;
    const windowed = activeList.slice(0, mobileDirectoryLimit);
    // Keep the selected property visible in the directory even if it sits past the window.
    if (
      selectedPropertyId &&
      !windowed.some((property) => property._id === selectedPropertyId)
    ) {
      const selected = activeList.find((property) => property._id === selectedPropertyId);
      if (selected) return [...windowed, selected];
    }
    return windowed;
  }, [activeList, isXlViewport, mobileDirectoryLimit, selectedPropertyId]);

  const hiddenDirectoryCount = Math.max(
    0,
    (activeList?.length ?? 0) - visibleDirectoryProperties.length
  );

  useEffect(() => {
    if (detailScrollNonce === 0 || isXlViewport) return;
    const frame = window.requestAnimationFrame(() => {
      detailPaneRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [detailScrollNonce, isXlViewport]);

  function openPropertyDetail(propertyId: Id<"properties">) {
    setSelectedPropertyId(propertyId);
    setMobilePane("detail");
    setDetailScrollNonce((value) => value + 1);
  }

  function returnToDirectory() {
    setMobilePane("list");
    window.requestAnimationFrame(() => {
      directoryPaneRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  const createProperty = useMutation(api.properties.create);
  const updateProperty = useMutation(api.properties.update);
  const archiveProperty = useMutation(api.properties.archive);
  const propertyFinanceConfigs = useQuery(api.finance.listPropertyConfigs) as
    | PropertyFinanceConfig[]
    | undefined;
  const upsertPropertyConfig = useMutation(api.finance.upsertPropertyConfig);
  const createPlan = useMutation(api.servicePlans.create);
  const setPlanActive = useMutation(api.servicePlans.setActive);
  const setPlanDefaultAssignee = useMutation(api.servicePlans.setDefaultAssignee);
  const bootstrapStarterTemplates = useMutation(api.templates.bootstrapStarterTemplates);
  const generateJobs = useMutation(api.scheduling.generateJobs);
  const assignProperty = useMutation(api.propertyAssignments.assign);
  const unassignProperty = useMutation(api.propertyAssignments.unassign);

  const [createForm, setCreateForm] = useState({
    name: "",
    address: "",
    clientLabel: "",
    billingMode: "PER_JOB" as BillingMode,
    propertyType: "RESIDENTIAL" as "RESIDENTIAL" | "COMMERCIAL",
    bedrooms: "",
    bathrooms: "",
    timezone: "America/New_York",
    accessInstructions: "",
    entryMethod: "",
    serviceNotes: "",
    cleaningRevenuePerJob: "",
    roomComboUnits: "",
    financeNotes: "",
  });

  const selectedProperty = useMemo(() => {
    return (activeList ?? []).find((property) => property._id === selectedPropertyId) ?? null;
  }, [activeList, selectedPropertyId]);

  const [editForm, setEditForm] = useState<PropertyFormState>({
    name: "",
    address: "",
    clientLabel: "",
    billingMode: "PER_JOB",
    propertyType: "RESIDENTIAL" as "RESIDENTIAL" | "COMMERCIAL",
    bedrooms: "",
    bathrooms: "",
    timezone: "America/New_York",
    accessInstructions: "",
    entryMethod: "",
    serviceNotes: "",
  });
  const [financeForm, setFinanceForm] = useState({
    cleaningRevenuePerJob: "",
    roomComboUnits: "",
    notes: "",
  });

  const selectedPropertyFinanceConfig = useMemo(() => {
    if (!selectedProperty) {
      return null;
    }

    return (
      (propertyFinanceConfigs ?? []).find(
        (config) => config.propertyId === selectedProperty._id
      ) ?? null
    );
  }, [propertyFinanceConfigs, selectedProperty]);

  const selectedPropertyFormDefaults = useMemo<PropertyFormState | null>(() => {
    if (!selectedProperty) {
      return null;
    }

    return {
      name: selectedProperty.name,
      address: selectedProperty.address,
      clientLabel: selectedProperty.clientLabel ?? "",
      billingMode: selectedProperty.billingMode ?? "PER_JOB",
      propertyType: selectedProperty.propertyType,
      bedrooms: selectedProperty.bedrooms ? String(selectedProperty.bedrooms) : "",
      bathrooms: selectedProperty.bathrooms ? String(selectedProperty.bathrooms) : "",
      timezone: selectedProperty.timezone ?? "America/New_York",
      accessInstructions: selectedProperty.accessInstructions ?? "",
      entryMethod: selectedProperty.entryMethod ?? "",
      serviceNotes: selectedProperty.serviceNotes ?? "",
    };
  }, [
    selectedPropertyId,
    selectedProperty?.name,
    selectedProperty?.address,
    selectedProperty?.clientLabel,
    selectedProperty?.billingMode,
    selectedProperty?.propertyType,
    selectedProperty?.bedrooms,
    selectedProperty?.bathrooms,
    selectedProperty?.timezone,
    selectedProperty?.accessInstructions,
    selectedProperty?.entryMethod,
    selectedProperty?.serviceNotes,
  ]);

  useEffect(() => {
    if (!activeList || activeList.length === 0) {
      setSelectedPropertyId(null);
      return;
    }

    if (
      !selectedPropertyId ||
      !activeList.some((property) => property._id === selectedPropertyId)
    ) {
      setSelectedPropertyId(activeList[0]._id);
    }
  }, [activeList, selectedPropertyId]);

  useEffect(() => {
    setConfirmAction(null);
  }, [selectedPropertyId]);

  useEffect(() => {
    if (!selectedPropertyFormDefaults) {
      return;
    }

    setEditForm((current) => {
      if (
        current.name === selectedPropertyFormDefaults.name &&
        current.address === selectedPropertyFormDefaults.address &&
        current.clientLabel === selectedPropertyFormDefaults.clientLabel &&
        current.billingMode === selectedPropertyFormDefaults.billingMode &&
        current.propertyType === selectedPropertyFormDefaults.propertyType &&
        current.bedrooms === selectedPropertyFormDefaults.bedrooms &&
        current.bathrooms === selectedPropertyFormDefaults.bathrooms &&
        current.timezone === selectedPropertyFormDefaults.timezone &&
        current.accessInstructions === selectedPropertyFormDefaults.accessInstructions &&
        current.entryMethod === selectedPropertyFormDefaults.entryMethod &&
        current.serviceNotes === selectedPropertyFormDefaults.serviceNotes
      ) {
        return current;
      }

      return selectedPropertyFormDefaults;
    });
  }, [selectedPropertyFormDefaults]);

  useEffect(() => {
    if (!selectedProperty) {
      setFinanceForm({
        cleaningRevenuePerJob: "",
        roomComboUnits: "",
        notes: "",
      });
      return;
    }

    const derivedRoomComboUnits = deriveDefaultRoomComboUnits({
      bedrooms: selectedProperty.bedrooms,
      bathrooms: selectedProperty.bathrooms,
    });

    setFinanceForm({
      cleaningRevenuePerJob: selectedPropertyFinanceConfig
        ? String(selectedPropertyFinanceConfig.cleaningRevenuePerJob)
        : "",
      roomComboUnits: selectedPropertyFinanceConfig
        ? String(selectedPropertyFinanceConfig.roomComboUnits)
        : derivedRoomComboUnits !== undefined
          ? String(derivedRoomComboUnits)
          : "",
      notes: selectedPropertyFinanceConfig?.notes ?? "",
    });
  }, [selectedProperty, selectedPropertyFinanceConfig]);

  const jobsWindow = useMemo(() => {
    const now = Date.now();
    return {
      from: now - DAY_MS,
      to: now + 14 * DAY_MS,
    };
  }, [selectedPropertyId]);

  const plans = useQuery(
    api.servicePlans.listByProperty,
    selectedPropertyId ? { propertyId: selectedPropertyId, includeInactive: true } : "skip"
  ) as ServicePlan[] | undefined;

  const jobs = useQuery(
    api.jobs.listByProperty,
    selectedPropertyId
      ? {
          propertyId: selectedPropertyId,
          from: jobsWindow.from,
          to: jobsWindow.to,
        }
      : "skip"
  ) as PropertyJob[] | undefined;

  const assignments = useQuery(
    api.propertyAssignments.listByProperty,
    selectedPropertyId ? { propertyId: selectedPropertyId } : "skip"
  ) as PropertyAssignment[] | undefined;

  const cleanerUsers = useQuery(api.users.listByRole, { role: "CLEANER" }) as
    | AssignmentUser[]
    | undefined;
  const inspectorUsers = useQuery(api.users.listByRole, { role: "INSPECTOR" }) as
    | AssignmentUser[]
    | undefined;

  const [planForm, setPlanForm] = useState({
    planType: "CLEANING" as "CLEANING" | "INSPECTION" | "DEEP_CLEAN" | "MAINTENANCE",
    frequency: "WEEKLY" as "DAILY" | "WEEKLY" | "BIWEEKLY" | "MONTHLY" | "CUSTOM_RRULE",
    daysOfWeek: [1, 3, 5] as number[],
    timeWindowStart: "09:00",
    timeWindowEnd: "11:00",
    defaultDurationMinutes: "120",
    defaultAssigneeRole: "CLEANER" as "CLEANER" | "INSPECTOR",
    defaultAssigneeId: "",
    priority: "MEDIUM" as "LOW" | "MEDIUM" | "HIGH" | "URGENT",
    notes: "",
  });
  const [selectedCleanerId, setSelectedCleanerId] = useState("");
  const [selectedInspectorId, setSelectedInspectorId] = useState("");

  const activeAssignments = useMemo(() => {
    return (assignments ?? [])
      .filter((assignment) => assignment.isActive)
      .sort((left, right) => (left.user?.name ?? "").localeCompare(right.user?.name ?? ""));
  }, [assignments]);

  const assignmentUserById = useMemo(() => {
    return new Map(
      activeAssignments
        .filter((assignment) => assignment.user)
        .map((assignment) => [assignment.userId, assignment.user as AssignmentUser])
    );
  }, [activeAssignments]);

  const cleanerAssignments = useMemo(() => {
    return activeAssignments.filter((assignment) => assignment.assignmentRole === "CLEANER");
  }, [activeAssignments]);

  const inspectorAssignments = useMemo(() => {
    return activeAssignments.filter((assignment) => assignment.assignmentRole === "INSPECTOR");
  }, [activeAssignments]);

  const availableCleaners = useMemo(() => {
    const assignedIds = new Set(cleanerAssignments.map((assignment) => assignment.userId));
    return (cleanerUsers ?? [])
      .filter((user) => user.isActive && !assignedIds.has(user._id))
      .sort((left, right) => left.name.localeCompare(right.name));
  }, [cleanerAssignments, cleanerUsers]);

  const availableInspectors = useMemo(() => {
    const assignedIds = new Set(inspectorAssignments.map((assignment) => assignment.userId));
    return (inspectorUsers ?? [])
      .filter((user) => user.isActive && !assignedIds.has(user._id))
      .sort((left, right) => left.name.localeCompare(right.name));
  }, [inspectorAssignments, inspectorUsers]);

  const eligiblePlanAssignees = useMemo(() => {
    return activeAssignments.filter(
      (assignment) =>
        assignment.assignmentRole === planForm.defaultAssigneeRole && assignment.user?.isActive
    );
  }, [activeAssignments, planForm.defaultAssigneeRole]);

  const previewBedrooms = useMemo(() => {
    const parsed = parseOptionalCount(editForm.bedrooms);
    return parsed === null ? selectedProperty?.bedrooms : parsed;
  }, [editForm.bedrooms, selectedProperty?.bedrooms]);

  const previewBathrooms = useMemo(() => {
    const parsed = parseOptionalCount(editForm.bathrooms);
    return parsed === null ? selectedProperty?.bathrooms : parsed;
  }, [editForm.bathrooms, selectedProperty?.bathrooms]);

  useEffect(() => {
    setSelectedCleanerId("");
    setSelectedInspectorId("");
  }, [selectedPropertyId]);

  useEffect(() => {
    if (
      planForm.defaultAssigneeId.length > 0 &&
      !eligiblePlanAssignees.some(
        (assignment) => assignment.userId === planForm.defaultAssigneeId
      )
    ) {
      setPlanForm((current) => ({ ...current, defaultAssigneeId: "" }));
    }
  }, [eligiblePlanAssignees, planForm.defaultAssigneeId]);

  function celebrate(message: string) {
    setWhisperText(message);
    setCelebrateKey((prev) => prev + 1);
  }

  async function handleCreateProperty(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const bedrooms = parseOptionalCount(createForm.bedrooms);
    const bathrooms = parseOptionalCount(createForm.bathrooms);
    const cleaningRevenuePerJob = parseOptionalDecimal(createForm.cleaningRevenuePerJob);
    const roomComboUnitsInput = parseOptionalDecimal(createForm.roomComboUnits);
    if (bedrooms === null || bathrooms === null) {
      toast.error("Bedrooms and bathrooms must be positive numbers when provided");
      return;
    }

    if (cleaningRevenuePerJob === null || roomComboUnitsInput === null) {
      toast.error("Cleaning revenue and room combo units must be positive numbers when provided");
      return;
    }

    const derivedRoomComboUnits = deriveDefaultRoomComboUnits({ bedrooms, bathrooms });
    const roomComboUnits = roomComboUnitsInput ?? derivedRoomComboUnits;
    const shouldSaveFinance =
      cleaningRevenuePerJob !== undefined ||
      roomComboUnits !== undefined ||
      createForm.financeNotes.trim().length > 0;

    if (shouldSaveFinance && cleaningRevenuePerJob === undefined) {
      toast.error("Enter a cleaning revenue per job before saving property finance settings");
      return;
    }

    if (shouldSaveFinance && roomComboUnits === undefined) {
      toast.error("Set room combo units or provide bedrooms and bathrooms for this property");
      return;
    }

    setIsSaving(true);

    try {
      const propertyId = await createProperty({
        name: createForm.name.trim(),
        address: createForm.address.trim(),
        propertyType: createForm.propertyType,
        timezone: createForm.timezone.trim(),
        ...buildOptionalField("clientLabel", createForm.clientLabel.trim() || undefined),
        billingMode: createForm.billingMode,
        ...buildOptionalField("bedrooms", bedrooms),
        ...buildOptionalField("bathrooms", bathrooms),
        ...buildOptionalField(
          "accessInstructions",
          createForm.accessInstructions.trim() || undefined
        ),
        ...buildOptionalField("entryMethod", createForm.entryMethod.trim() || undefined),
        ...buildOptionalField("serviceNotes", createForm.serviceNotes.trim() || undefined),
      });

      if (shouldSaveFinance && cleaningRevenuePerJob !== undefined && roomComboUnits !== undefined) {
        await upsertPropertyConfig({
          propertyId,
          cleaningRevenuePerJob,
          roomComboUnits,
          notes: createForm.financeNotes.trim() || undefined,
        });
      }

      toast.success("Property created");
      celebrate("New property added!");
      setCreateForm({
        name: "",
        address: "",
        clientLabel: "",
        billingMode: "PER_JOB",
        propertyType: "RESIDENTIAL",
        bedrooms: "",
        bathrooms: "",
        timezone: "America/New_York",
        accessInstructions: "",
        entryMethod: "",
        serviceNotes: "",
        cleaningRevenuePerJob: "",
        roomComboUnits: "",
        financeNotes: "",
      });
      setStatusFilter("ACTIVE");
      setShowCreateStudio(false);
      openPropertyDetail(propertyId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create property");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSaveProperty() {
    if (!selectedPropertyId) {
      return;
    }

    const bedrooms = parseOptionalCount(editForm.bedrooms);
    const bathrooms = parseOptionalCount(editForm.bathrooms);
    if (bedrooms === null || bathrooms === null) {
      toast.error("Bedrooms and bathrooms must be positive numbers when provided");
      return;
    }

    setIsSaving(true);
    try {
      await updateProperty({
        propertyId: selectedPropertyId,
        name: editForm.name.trim(),
        address: editForm.address.trim(),
        propertyType: editForm.propertyType,
        timezone: editForm.timezone.trim(),
        ...buildOptionalField("clientLabel", editForm.clientLabel.trim() || undefined),
        billingMode: editForm.billingMode,
        ...buildOptionalField("bedrooms", bedrooms),
        ...buildOptionalField("bathrooms", bathrooms),
        ...buildOptionalField(
          "accessInstructions",
          editForm.accessInstructions.trim() || undefined
        ),
        ...buildOptionalField("entryMethod", editForm.entryMethod.trim() || undefined),
        ...buildOptionalField("serviceNotes", editForm.serviceNotes.trim() || undefined),
      });

      toast.success("Property updated");
      celebrate("Vault updated!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update property");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleArchiveToggle(property: AdminProperty) {
    setIsSaving(true);
    try {
      await archiveProperty({
        propertyId: property._id,
        isArchived: property.isArchived !== true,
      });
      toast.success(property.isArchived ? "Property restored" : "Property archived");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update archive state");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleAssignUser(
    assignmentRole: "CLEANER" | "INSPECTOR",
    userId: string
  ) {
    if (!selectedPropertyId || userId.length === 0) {
      toast.error("Choose a user to assign");
      return;
    }

    setIsSaving(true);
    try {
      await assignProperty({
        propertyId: selectedPropertyId,
        userId: userId as Id<"users">,
        assignmentRole,
      });

      if (assignmentRole === "CLEANER") {
        setSelectedCleanerId("");
      } else {
        setSelectedInspectorId("");
      }

      toast.success(`${assignmentRole === "CLEANER" ? "Cleaner" : "Inspector"} assigned`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to assign user");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleUnassignUser(assignmentId: Id<"propertyAssignments">) {
    setIsSaving(true);
    try {
      await unassignProperty({ assignmentId });
      toast.success("Assignment removed");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to remove assignment");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSavePropertyFinance() {
    if (!selectedPropertyId) {
      return;
    }

    const cleaningRevenuePerJob = Number(financeForm.cleaningRevenuePerJob);
    const roomComboUnits = Number(financeForm.roomComboUnits);

    if (!Number.isFinite(cleaningRevenuePerJob) || cleaningRevenuePerJob <= 0) {
      toast.error("Cleaning revenue per job must be greater than 0");
      return;
    }

    if (!Number.isFinite(roomComboUnits) || roomComboUnits <= 0) {
      toast.error("Room combo units must be greater than 0");
      return;
    }

    setIsSaving(true);
    try {
      await upsertPropertyConfig({
        propertyId: selectedPropertyId,
        cleaningRevenuePerJob,
        roomComboUnits,
        notes: financeForm.notes.trim() || undefined,
      });
      toast.success("Property finance settings saved");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save property finance settings"
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleCreatePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedPropertyId) {
      return;
    }

    const duration = Number(planForm.defaultDurationMinutes);
    if (!Number.isFinite(duration) || duration <= 0) {
      toast.error("Duration must be a positive number");
      return;
    }

    setIsSaving(true);
    try {
      await createPlan({
        propertyId: selectedPropertyId,
        planType: planForm.planType,
        frequency: planForm.frequency,
        daysOfWeek:
          planForm.frequency === "WEEKLY" || planForm.frequency === "BIWEEKLY"
            ? planForm.daysOfWeek
            : undefined,
        timeWindowStart: planForm.timeWindowStart,
        timeWindowEnd: planForm.timeWindowEnd,
        defaultDurationMinutes: duration,
        defaultAssigneeRole: planForm.defaultAssigneeRole,
        defaultAssigneeId:
          planForm.defaultAssigneeId.length > 0
            ? (planForm.defaultAssigneeId as Id<"users">)
            : undefined,
        priority: planForm.priority,
        notes: planForm.notes.trim() || undefined,
      });

      toast.success("Service plan created");
      celebrate("Service plan live!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create service plan");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleTogglePlan(plan: ServicePlan) {
    setIsSaving(true);
    try {
      await setPlanActive({
        servicePlanId: plan._id,
        isActive: !plan.isActive,
      });
      toast.success(plan.isActive ? "Plan paused" : "Plan activated");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update plan");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleGenerate14Days() {
    setIsGenerating(true);
    try {
      const now = Date.now();
      const result = await generateJobs({
        from: now,
        to: now + 14 * DAY_MS,
      });
      toast.success(`Generated ${result.created} job(s) for the next 14 days`);
      celebrate(`+${result.created} jobs scheduled!`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to generate jobs");
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleBootstrapTemplates() {
    setIsSaving(true);
    try {
      const result = await bootstrapStarterTemplates({});
      toast.success(`Created ${result.roomsCreated} starter room templates`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to create starter templates"
      );
    } finally {
      setIsSaving(false);
    }
  }

  function toggleDayOfWeek(day: number) {
    setPlanForm((current) => {
      const exists = current.daysOfWeek.includes(day);
      return {
        ...current,
        daysOfWeek: exists
          ? current.daysOfWeek.filter((value) => value !== day)
          : [...current.daysOfWeek, day].sort((a, b) => a - b),
      };
    });
  }

  function getEligibleAssignmentsForRole(role: "CLEANER" | "INSPECTOR") {
    return activeAssignments.filter(
      (assignment) => assignment.assignmentRole === role && assignment.user?.isActive
    );
  }

  async function handleSetPlanDefaultAssignee(
    servicePlanId: Id<"servicePlans">,
    defaultAssigneeId: string
  ) {
    setIsSaving(true);
    try {
      await setPlanDefaultAssignee({
        servicePlanId,
        defaultAssigneeId:
          defaultAssigneeId.length > 0 ? (defaultAssigneeId as Id<"users">) : null,
      });
      toast.success("Plan assignment updated");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update plan assignment");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleCopyAccessVault() {
    const text = editForm.accessInstructions.trim();
    if (!text) {
      toast.error("No access instructions saved yet");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Access instructions copied");
    } catch {
      toast.error("Could not copy to clipboard");
    }
  }

  const headerCardClass = isSpatialBento
    ? "rounded-[26px] border border-slate-200/90 bg-linear-to-br from-white via-white to-cyan-50/70 p-4 shadow-sm sm:p-6"
    : "rounded-[28px] border border-brand-200/80 bg-linear-to-br from-white via-brand-50/35 to-fuchsia-50/40 p-4 shadow-sm sm:p-6";

  const cardSurfaceClass = isSpatialBento
    ? "min-w-0 rounded-[24px] border border-slate-200/90 bg-white p-3.5 shadow-sm sm:p-5"
    : "min-w-0 rounded-[26px] border border-brand-100 bg-white p-3.5 shadow-sm sm:p-5";

  return (
    <div className="animate-fade-in space-y-5">
      {/* ── Luminous Property Command Header ── */}
      <header className={headerCardClass}>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div className="flex min-w-0 flex-wrap items-center gap-3.5">
            <DazzleButterfly
              celebrateKey={celebrateKey}
              interactive
              label="Properties Vault mascot"
              mood="flutter"
              size="md"
              whisper={whisperText}
            />
            <div className="min-w-0 flex-[1_1_14rem]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="pill-badge">
                  {isSpatialBento ? "Spatial Bento · Vault" : "Focus Deck · Vault"}
                </span>
                <span className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">
                  Admin Property Registry
                </span>
              </div>
              <h1 className="mt-1 text-xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
                Properties Vault &amp; Access Studio
              </h1>
              <p className="mt-0.5 hidden text-sm text-slate-600 sm:block">
                Manage access codes, crew assignments, recurring service plans, and custom room
                overrides from one command surface.
              </p>
            </div>
          </div>

          <div className="grid w-full min-w-0 grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-2.5">
            <button
              className={`field-button inline-flex min-h-[44px] min-w-0 items-center justify-center gap-2 px-3 sm:px-4 ${
                showCreateStudio ? "secondary" : "primary"
              }`}
              onClick={() => setShowCreateStudio((prev) => !prev)}
              type="button"
            >
              {showCreateStudio ? (
                <>
                  <X aria-hidden className="h-4 w-4" />
                  <span className="truncate">Close New</span>
                </>
              ) : (
                <>
                  <Plus aria-hidden className="h-4 w-4" />
                  <span className="truncate">New Property</span>
                </>
              )}
            </button>
            <button
              className="field-button secondary inline-flex min-h-[44px] min-w-0 items-center justify-center gap-2 px-3 sm:px-4"
              disabled={isGenerating}
              onClick={() => void handleGenerate14Days()}
              type="button"
            >
              <CalendarClock aria-hidden className="h-4 w-4 shrink-0 text-brand-700" />
              <span className="truncate">
                {isGenerating ? (
                  "Generating..."
                ) : (
                  <>
                    <span className="sm:hidden">14-Day Jobs</span>
                    <span className="hidden sm:inline">Generate 14-Day Jobs</span>
                  </>
                )}
              </span>
            </button>
          </div>
        </div>

        {/* ── KPI Strip ── */}
        <div className="mt-4 grid min-w-0 grid-cols-2 gap-2 sm:mt-5 sm:grid-cols-3 sm:gap-2.5 lg:grid-cols-5">
          <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white/95 px-2.5 py-2 shadow-2xs sm:p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[10px] font-extrabold uppercase tracking-wider text-slate-500 sm:text-[11px]">
                Active Properties
              </span>
              <Building2 aria-hidden className="h-4 w-4 shrink-0 text-brand-600" />
            </div>
            <p className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-slate-950 sm:mt-1 sm:text-2xl">
              {allProperties === undefined ? "—" : kpiStats.activeCount}
            </p>
          </div>

          <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white/95 px-2.5 py-2 shadow-2xs sm:p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[10px] font-extrabold uppercase tracking-wider text-slate-500 sm:text-[11px]">
                Residential
              </span>
              <Home aria-hidden className="h-4 w-4 text-emerald-600" />
            </div>
            <p className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-slate-950 sm:mt-1 sm:text-2xl">
              {allProperties === undefined ? "—" : kpiStats.residentialCount}
            </p>
          </div>

          <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white/95 px-2.5 py-2 shadow-2xs sm:p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[10px] font-extrabold uppercase tracking-wider text-slate-500 sm:text-[11px]">
                Commercial
              </span>
              <BriefcaseBusiness aria-hidden className="h-4 w-4 text-cyan-700" />
            </div>
            <p className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-slate-950 sm:mt-1 sm:text-2xl">
              {allProperties === undefined ? "—" : kpiStats.commercialCount}
            </p>
          </div>

          <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white/95 px-2.5 py-2 shadow-2xs sm:p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[10px] font-extrabold uppercase tracking-wider text-slate-500 sm:text-[11px]">
                Assigned Plans
              </span>
              <CalendarClock aria-hidden className="h-4 w-4 text-fuchsia-600" />
            </div>
            <p className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-slate-950 sm:mt-1 sm:text-2xl">
              {allProperties === undefined ? "—" : kpiStats.assignedPlansCount}
            </p>
          </div>

          <div className="col-span-2 min-w-0 rounded-2xl border border-slate-200/80 bg-white/95 px-2.5 py-2 shadow-2xs sm:col-span-1 sm:p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[10px] font-extrabold uppercase tracking-wider text-slate-500 sm:text-[11px]">
                Archived
              </span>
              <Archive aria-hidden className="h-4 w-4 text-slate-500" />
            </div>
            <p className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-slate-950 sm:mt-1 sm:text-2xl">
              {allProperties === undefined ? "—" : kpiStats.archivedCount}
            </p>
          </div>
        </div>

        {/* ── Search & Quick Filter Bar ── */}
        <div className="mt-4 flex min-w-0 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400"
            />
            <input
              aria-label="Search properties by name, address, or client"
              className="input min-h-[44px] pr-10 pl-10"
              onChange={(event) => {
                setSearchTerm(event.target.value);
                // Searching on a phone always lands back on the directory results.
                setMobilePane("list");
              }}
              placeholder="Search by property name, address, or client label..."
              value={searchTerm}
            />
            {searchTerm.length > 0 && (
              <button
                aria-label="Clear search"
                className="icon-button absolute top-1/2 right-2 h-8 w-8 -translate-y-1/2"
                onClick={() => {
                  setSearchTerm("");
                  setMobilePane("list");
                }}
                type="button"
              >
                <X aria-hidden className="h-4 w-4" />
              </button>
            )}
          </div>

          <div
            aria-label="Property status filter"
            className="grid w-full min-w-0 grid-cols-3 gap-1 rounded-2xl border border-slate-200 bg-white/90 p-1 sm:inline-flex sm:w-auto sm:items-center sm:gap-1.5"
            role="group"
          >
            {(
              [
                { id: "ACTIVE" as PropertyStatusFilter, label: "Active", count: kpiStats.activeCount },
                { id: "ALL" as PropertyStatusFilter, label: "All", count: kpiStats.total },
                {
                  id: "ARCHIVED" as PropertyStatusFilter,
                  label: "Archived",
                  count: kpiStats.archivedCount,
                },
              ] as const
            ).map((pill) => {
              const active = statusFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  aria-pressed={active}
                  className={`focus-ring inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl px-2.5 text-xs font-extrabold transition sm:px-3.5 ${
                    active
                      ? "bg-brand-600 text-white shadow-xs"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                  onClick={() => {
                    setStatusFilter(pill.id);
                    setMobilePane("list");
                  }}
                  type="button"
                >
                  {pill.label}
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                      active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {allProperties === undefined ? "…" : pill.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* ── Toggleable + New Property Creation Studio ── */}
      {showCreateStudio && (
        <section className="animate-slide-up min-w-0 rounded-[26px] border border-brand-200 bg-white p-4 shadow-md sm:p-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-brand-100 text-brand-700">
                <Plus aria-hidden className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-lg font-extrabold text-slate-950">
                  New Property Creation Studio
                </h2>
                <p className="text-sm text-slate-600">
                  Add property details, access vault credentials, and optional finance rates.
                </p>
              </div>
            </div>
            <button
              className="field-button ghost inline-flex min-h-[44px] items-center gap-1.5 px-3"
              onClick={() => setShowCreateStudio(false)}
              type="button"
            >
              <X aria-hidden className="h-4 w-4" />
              Close
            </button>
          </div>

          <form
            className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
            onSubmit={handleCreateProperty}
          >
            <div className="min-w-0 space-y-3">
              <label className="block text-sm font-semibold text-slate-700">
                Name
                <input
                  className="input mt-1"
                  onChange={(event) =>
                    setCreateForm((current) => ({ ...current, name: event.target.value }))
                  }
                  placeholder="e.g. Harborview Penthouse 4B"
                  required
                  value={createForm.name}
                />
              </label>
              <label className="block text-sm font-semibold text-slate-700">
                Address
                <input
                  className="input mt-1"
                  onChange={(event) =>
                    setCreateForm((current) => ({ ...current, address: event.target.value }))
                  }
                  placeholder="Street, city, state"
                  required
                  value={createForm.address}
                />
              </label>
              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <label className="block text-sm font-semibold text-slate-700">
                  Client / Account
                  <input
                    className="input mt-1"
                    onChange={(event) =>
                      setCreateForm((current) => ({ ...current, clientLabel: event.target.value }))
                    }
                    placeholder="Optional (e.g. Great Ocean)"
                    value={createForm.clientLabel}
                  />
                </label>
                <label className="block text-sm font-semibold text-slate-700">
                  Billing Method
                  <select
                    className="input mt-1"
                    onChange={(event) =>
                      setCreateForm((current) => ({
                        ...current,
                        billingMode: event.target.value as BillingMode,
                      }))
                    }
                    value={createForm.billingMode}
                  >
                    {BILLING_MODE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <label className="block text-sm font-semibold text-slate-700">
                  Property Type
                  <select
                    className="input mt-1"
                    onChange={(event) =>
                      setCreateForm((current) => ({
                        ...current,
                        propertyType: event.target.value as "RESIDENTIAL" | "COMMERCIAL",
                      }))
                    }
                    value={createForm.propertyType}
                  >
                    {PROPERTY_TYPES.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm font-semibold text-slate-700">
                  Timezone
                  <input
                    className="input mt-1"
                    onChange={(event) =>
                      setCreateForm((current) => ({ ...current, timezone: event.target.value }))
                    }
                    required
                    value={createForm.timezone}
                  />
                </label>
              </div>
              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <label className="block text-sm font-semibold text-slate-700">
                  Bedrooms
                  <input
                    className="input mt-1"
                    min="1"
                    onChange={(event) =>
                      setCreateForm((current) => ({ ...current, bedrooms: event.target.value }))
                    }
                    placeholder="Optional"
                    type="number"
                    value={createForm.bedrooms}
                  />
                </label>
                <label className="block text-sm font-semibold text-slate-700">
                  Bathrooms
                  <input
                    className="input mt-1"
                    min="1"
                    onChange={(event) =>
                      setCreateForm((current) => ({ ...current, bathrooms: event.target.value }))
                    }
                    placeholder="Optional"
                    type="number"
                    value={createForm.bathrooms}
                  />
                </label>
              </div>
            </div>

            <div className="min-w-0 space-y-3">
              <label className="block text-sm font-semibold text-slate-700">
                Entry Method
                <input
                  className="input mt-1"
                  onChange={(event) =>
                    setCreateForm((current) => ({ ...current, entryMethod: event.target.value }))
                  }
                  placeholder="Smart Lock, Lockbox, Key Fob..."
                  value={createForm.entryMethod}
                />
              </label>
              <label className="block text-sm font-semibold text-slate-700">
                Access Instructions
                <textarea
                  className="input mt-1 min-h-20"
                  onChange={(event) =>
                    setCreateForm((current) => ({
                      ...current,
                      accessInstructions: event.target.value,
                    }))
                  }
                  placeholder="Gate code, lockbox location, alarm notes..."
                  value={createForm.accessInstructions}
                />
              </label>
              <label className="block text-sm font-semibold text-slate-700">
                Service Notes
                <textarea
                  className="input mt-1 min-h-20"
                  onChange={(event) =>
                    setCreateForm((current) => ({ ...current, serviceNotes: event.target.value }))
                  }
                  placeholder="Parking, pets, linen preferences..."
                  value={createForm.serviceNotes}
                />
              </label>

              <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                <h3 className="text-sm font-bold text-slate-900">Cleaning Finance (Optional)</h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Save revenue rate and room combo units on creation.
                </p>
                <div className="mt-3 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                    Revenue per job
                    <input
                      className="input mt-1 font-normal normal-case tracking-normal"
                      onChange={(event) =>
                        setCreateForm((current) => ({
                          ...current,
                          cleaningRevenuePerJob: event.target.value,
                        }))
                      }
                      placeholder="Optional"
                      step="0.01"
                      type="number"
                      value={createForm.cleaningRevenuePerJob}
                    />
                  </label>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                    Room combo units
                    <input
                      className="input mt-1 font-normal normal-case tracking-normal"
                      onChange={(event) =>
                        setCreateForm((current) => ({
                          ...current,
                          roomComboUnits: event.target.value,
                        }))
                      }
                      placeholder={(() => {
                        const bedrooms = parseOptionalCount(createForm.bedrooms);
                        const bathrooms = parseOptionalCount(createForm.bathrooms);
                        const derived =
                          bedrooms !== null && bathrooms !== null
                            ? deriveDefaultRoomComboUnits({ bedrooms, bathrooms })
                            : undefined;
                        return derived !== undefined ? `Suggested: ${derived}` : "Optional";
                      })()}
                      step="0.5"
                      type="number"
                      value={createForm.roomComboUnits}
                    />
                  </label>
                </div>
                <label className="mt-3 block text-xs font-bold uppercase tracking-wider text-slate-600">
                  Finance notes
                  <textarea
                    className="input mt-1 min-h-16 font-normal normal-case tracking-normal"
                    onChange={(event) =>
                      setCreateForm((current) => ({
                        ...current,
                        financeNotes: event.target.value,
                      }))
                    }
                    value={createForm.financeNotes}
                  />
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3 lg:col-span-2">
              <button
                className="field-button ghost min-h-[44px] px-4"
                onClick={() => setShowCreateStudio(false)}
                type="button"
              >
                Cancel
              </button>
              <button
                className="field-button primary inline-flex min-h-[44px] items-center gap-2 px-5"
                disabled={isSaving}
                type="submit"
              >
                <Check aria-hidden className="h-4 w-4" />
                {isSaving ? "Creating..." : "Create Property"}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* ── Main Explorer + Tabbed Workbench ── */}
      {activeList === undefined ? (
        <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-3">
            <div className="skeleton h-28 rounded-2xl" />
            <div className="skeleton h-28 rounded-2xl" />
            <div className="skeleton h-28 rounded-2xl" />
          </div>
          <div className="skeleton h-[34rem] rounded-3xl" />
        </div>
      ) : activeList.length === 0 ? (
        <ButterflyEmptyState
          action={
            trimmedSearchTerm.length > 0 || statusFilter !== "ACTIVE" ? (
              <button
                className="field-button primary inline-flex min-h-[44px] items-center gap-2 px-5"
                onClick={() => {
                  setSearchTerm("");
                  setStatusFilter("ALL");
                }}
                type="button"
              >
                <X aria-hidden className="h-4 w-4" />
                Show All Properties
              </button>
            ) : (
              <button
                className="field-button primary inline-flex min-h-[44px] items-center gap-2 px-5"
                onClick={() => setShowCreateStudio(true)}
                type="button"
              >
                <Plus aria-hidden className="h-4 w-4" />
                Create First Property
              </button>
            )
          }
          animated
          description={
            trimmedSearchTerm.length > 0
              ? `No properties matched "${searchTerm.trim()}". Try clearing your search or switching status filters.`
              : "Create your first property in the vault to organize access codes, crew rosters, recurring plans, and checklist overrides."
          }
          eyebrow="Properties Vault"
          heading={
            trimmedSearchTerm.length > 0 ? "No matching properties" : "No properties in this view"
          }
        />
      ) : (
        <div
          className={`grid min-w-0 grid-cols-1 gap-4 xl:items-start ${
            isSpatialBento
              ? "xl:grid-cols-[minmax(0,23rem)_minmax(0,1fr)]"
              : "xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]"
          }`}
        >
          {/* ── Left Property Directory Rail (mobile: "list" pane) ── */}
          <aside
            aria-label="Property directory"
            className={`${cardSurfaceClass} min-w-0 scroll-mt-4 xl:sticky xl:top-4 xl:block ${
              mobilePane === "list" ? "block" : "hidden"
            }`}
            ref={directoryPaneRef}
          >
            <div className="mb-3 flex min-w-0 items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-slate-950">Property Directory</h2>
                <p className="text-xs text-slate-500">
                  {activeList.length} propert{activeList.length === 1 ? "y" : "ies"} shown
                  <span className="xl:hidden"> · tap one to open its studio</span>
                </p>
              </div>
              <span className="pill-badge neutral shrink-0 tabular-nums">{activeList.length}</span>
            </div>

            <div className="min-w-0 space-y-2.5 xl:max-h-[calc(100vh-14rem)] xl:overflow-y-auto xl:overscroll-contain xl:pr-1">
              {visibleDirectoryProperties.map((property) => {
                const selected = property._id === selectedPropertyId;
                const crewCount =
                  property.assignmentSummary.cleaners + property.assignmentSummary.inspectors;
                return (
                  <button
                    key={property._id}
                    aria-label={`Select property: ${property.name}`}
                    aria-pressed={selected}
                    className={`focus-ring press-tactile min-h-[44px] w-full min-w-0 rounded-2xl border p-3 text-left transition sm:p-3.5 ${
                      selected
                        ? isSpatialBento
                          ? "border-cyan-500 bg-linear-to-br from-white to-cyan-50/75 ring-2 ring-cyan-200/80 shadow-xs"
                          : "border-brand-500 bg-linear-to-br from-white to-brand-50/75 ring-2 ring-brand-200/80 shadow-xs"
                        : "border-slate-200 bg-white hover:border-brand-300 hover:bg-slate-50/60"
                    }`}
                    onClick={() => openPropertyDetail(property._id)}
                    type="button"
                  >
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-extrabold text-slate-950">
                          {property.name}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-slate-600">
                          <MapPin aria-hidden className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <span className="truncate">{property.address}</span>
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                          property.isArchived
                            ? "bg-slate-200 text-slate-600"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {property.isArchived ? "Archived" : "Active"}
                      </span>
                    </div>

                    <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-1.5">
                      {property.clientLabel ? (
                        <span className="pill-badge max-w-full truncate">{property.clientLabel}</span>
                      ) : null}

                      {property.billingMode && property.billingMode !== "PER_JOB" ? (
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold ${getBillingModeMeta(property.billingMode).pillClass}`}
                        >
                          {getBillingModeMeta(property.billingMode).shortLabel}
                        </span>
                      ) : null}

                      <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                        <BedDouble aria-hidden className="h-3 w-3 text-slate-500" />
                        {property.bedrooms ?? 1}
                        <span className="text-slate-300">/</span>
                        <Bath aria-hidden className="h-3 w-3 text-slate-500" />
                        {property.bathrooms ?? 1}
                      </span>

                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          property.entryMethod
                            ? "border border-amber-200 bg-amber-50 text-amber-800"
                            : "border border-slate-200 bg-slate-50 text-slate-500"
                        }`}
                      >
                        <KeyRound aria-hidden className="h-3 w-3 shrink-0" />
                        <span className="max-w-[12rem] truncate">
                          {property.entryMethod ? property.entryMethod : "No entry set"}
                        </span>
                      </span>
                    </div>

                    <div className="mt-2.5 flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-slate-100 pt-2 text-[11px] font-bold text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Users aria-hidden className="h-3.5 w-3.5 text-slate-400" />
                        {crewCount} crew ({property.assignmentSummary.cleaners}C /{" "}
                        {property.assignmentSummary.inspectors}I)
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock aria-hidden className="h-3.5 w-3.5 text-slate-400" />
                        {property.scheduleSummary.activePlans} active plan
                        {property.scheduleSummary.activePlans === 1 ? "" : "s"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {hiddenDirectoryCount > 0 && (
              <button
                className="field-button secondary mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 xl:hidden"
                onClick={() =>
                  setMobileDirectoryLimit((current) => current + MOBILE_DIRECTORY_PAGE_SIZE)
                }
                type="button"
              >
                <ChevronDown aria-hidden className="h-4 w-4" />
                Show more properties ({hiddenDirectoryCount} remaining)
              </button>
            )}
          </aside>

          {/* ── Right Tabbed Property Workbench (mobile: "detail" pane) ── */}
          <section
            aria-label="Property studio"
            className={`min-w-0 scroll-mt-4 space-y-4 xl:block ${
              mobilePane === "detail" ? "block" : "hidden"
            }`}
            ref={detailPaneRef}
          >
            {/* Mobile/tablet back to the searchable directory */}
            <div className="sticky top-2 z-20 xl:hidden">
              <button
                className="field-button secondary inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 shadow-sm backdrop-blur"
                onClick={returnToDirectory}
                type="button"
              >
                <ArrowLeft aria-hidden className="h-4 w-4" />
                All Properties ({activeList.length})
              </button>
            </div>

            {!selectedProperty ? (
              <div className={cardSurfaceClass}>
                <p className="text-sm text-slate-500">
                  Select a property from the directory to open its workbench.
                </p>
              </div>
            ) : (
              <>
                {/* Selected Property Hero Strip + Tabs */}
                <div className={cardSurfaceClass}>
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <h2 className="min-w-0 break-words text-lg font-extrabold text-slate-950 sm:text-xl">
                          {selectedProperty.name}
                        </h2>
                        <span
                          className={
                            selectedProperty.propertyType === "COMMERCIAL"
                              ? "pill-badge accent"
                              : "pill-badge"
                          }
                        >
                          {selectedProperty.propertyType}
                        </span>
                        <span
                          className={
                            selectedProperty.isArchived
                              ? "pill-badge neutral"
                              : "pill-badge success"
                          }
                        >
                          {selectedProperty.isArchived ? "Archived" : "Active"}
                        </span>
                        {selectedProperty.billingMode &&
                        selectedProperty.billingMode !== "PER_JOB" ? (
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${getBillingModeMeta(selectedProperty.billingMode).pillClass}`}
                          >
                            {getBillingModeMeta(selectedProperty.billingMode).label}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-sm text-slate-600">
                        <span className="inline-flex min-w-0 items-center gap-1">
                          <MapPin aria-hidden className="h-4 w-4 shrink-0 text-slate-400" />
                          <span className="min-w-0 break-words">{selectedProperty.address}</span>
                        </span>
                        {selectedProperty.clientLabel ? (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                            Client: {selectedProperty.clientLabel}
                          </span>
                        ) : null}
                      </p>
                    </div>

                    {!selectedProperty.isArchived && confirmAction === "archiveProperty" ? (
                      <div className="animate-slide-up flex flex-wrap gap-2">
                        <button
                          className="field-button danger inline-flex min-h-[44px] items-center gap-1.5 px-4"
                          disabled={isSaving}
                          onClick={() => {
                            setConfirmAction(null);
                            void handleArchiveToggle(selectedProperty);
                          }}
                          type="button"
                        >
                          <Archive aria-hidden className="h-4 w-4" />
                          Confirm Archive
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
                        className="field-button secondary inline-flex min-h-[44px] items-center gap-1.5 px-4"
                        disabled={isSaving}
                        onClick={() =>
                          selectedProperty.isArchived
                            ? void handleArchiveToggle(selectedProperty)
                            : setConfirmAction("archiveProperty")
                        }
                        type="button"
                      >
                        {selectedProperty.isArchived ? (
                          <>
                            <ArchiveRestore aria-hidden className="h-4 w-4 text-emerald-700" />
                            Restore Property
                          </>
                        ) : (
                          <>
                            <Archive aria-hidden className="h-4 w-4 text-slate-600" />
                            Archive Property
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {/* Workbench Section Tabs */}
                  <nav
                    aria-label="Property workbench sections"
                    className="mt-4 grid min-w-0 grid-cols-2 gap-2 border-t border-slate-100 pt-4 sm:flex sm:flex-wrap"
                  >
                    {(
                      [
                        {
                          id: "DETAILS" as WorkbenchTab,
                          label: "Details & Access Vault",
                          shortLabel: "Details",
                          icon: <KeyRound aria-hidden className="h-4 w-4" />,
                          badge: null,
                        },
                        {
                          id: "CREW" as WorkbenchTab,
                          label: "Crew Assignments",
                          shortLabel: "Crew",
                          icon: <Users aria-hidden className="h-4 w-4" />,
                          badge: activeAssignments.length,
                        },
                        {
                          id: "PLANS" as WorkbenchTab,
                          label: "Service Plans & Schedule",
                          shortLabel: "Plans",
                          icon: <CalendarClock aria-hidden className="h-4 w-4" />,
                          badge: selectedProperty.scheduleSummary.activePlans,
                        },
                        {
                          id: "OVERRIDES" as WorkbenchTab,
                          label: "Checklist Overrides",
                          shortLabel: "Overrides",
                          icon: <Layers aria-hidden className="h-4 w-4" />,
                          badge: null,
                        },
                      ] as const
                    ).map((tab) => {
                      const active = workbenchTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          aria-pressed={active}
                          aria-label={tab.label}
                          className={`focus-ring press-tactile inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold whitespace-nowrap transition sm:justify-start sm:gap-2 sm:px-3.5 sm:text-sm ${
                            active
                              ? isSpatialBento
                                ? "border-cyan-600 bg-cyan-700 text-white shadow-xs"
                                : "border-brand-600 bg-brand-600 text-white shadow-xs"
                              : "border-slate-200 bg-slate-50 text-slate-700 hover:border-brand-300 hover:bg-white"
                          }`}
                          onClick={() => setWorkbenchTab(tab.id)}
                          type="button"
                        >
                          {tab.icon}
                          <span className="truncate sm:hidden">{tab.shortLabel}</span>
                          <span className="hidden sm:inline">{tab.label}</span>
                          {tab.badge !== null && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                                active
                                  ? "bg-white/20 text-white"
                                  : "bg-white text-slate-700 shadow-2xs"
                              }`}
                            >
                              {tab.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </nav>
                </div>

                {/* ── TAB 1: Details & Access Vault ── */}
                {workbenchTab === "DETAILS" && (
                  <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    {/* Access Vault Panel */}
                    <section className={cardSurfaceClass}>
                      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="grid size-10 place-items-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700">
                            <Lock aria-hidden className="h-5 w-5" />
                          </span>
                          <div>
                            <h3 className="text-lg font-extrabold text-slate-950">Access Vault</h3>
                            <p className="text-xs text-slate-500">
                              Entry credentials and field arrival notes for dispatched crews.
                            </p>
                          </div>
                        </div>
                        <button
                          className="field-button secondary inline-flex min-h-[44px] items-center gap-1.5 px-3 text-xs"
                          onClick={() => void handleCopyAccessVault()}
                          type="button"
                        >
                          <Copy aria-hidden className="h-3.5 w-3.5" />
                          Copy Access
                        </button>
                      </div>

                      <div className="space-y-3.5">
                        <div>
                          <label className="block text-sm font-semibold text-slate-700">
                            Entry Method
                            <input
                              className="input mt-1"
                              onChange={(event) =>
                                setEditForm((current) => ({
                                  ...current,
                                  entryMethod: event.target.value,
                                }))
                              }
                              placeholder="Smart Lock, Lockbox, Key Fob..."
                              value={editForm.entryMethod}
                            />
                          </label>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {ENTRY_METHOD_PRESETS.map((preset) => (
                              <button
                                key={preset}
                                className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-bold transition ${
                                  editForm.entryMethod === preset
                                    ? "border-amber-400 bg-amber-50 text-amber-900"
                                    : "border-slate-200 bg-slate-50 text-slate-600 hover:border-amber-300"
                                }`}
                                onClick={() =>
                                  setEditForm((current) => ({
                                    ...current,
                                    entryMethod: preset,
                                  }))
                                }
                                type="button"
                              >
                                {preset}
                              </button>
                            ))}
                          </div>
                        </div>

                        <label className="block text-sm font-semibold text-slate-700">
                          <span className="inline-flex items-center gap-1.5">
                            <ShieldCheck aria-hidden className="h-4 w-4 text-amber-600" />
                            Access Instructions &amp; Codes
                          </span>
                          <textarea
                            className="input mt-1 min-h-28"
                            onChange={(event) =>
                              setEditForm((current) => ({
                                ...current,
                                accessInstructions: event.target.value,
                              }))
                            }
                            placeholder="Door code, lockbox location, alarm disarm steps..."
                            value={editForm.accessInstructions}
                          />
                        </label>

                        <label className="block text-sm font-semibold text-slate-700">
                          <span className="inline-flex items-center gap-1.5">
                            <FileText aria-hidden className="h-4 w-4 text-slate-500" />
                            Service Notes
                          </span>
                          <textarea
                            className="input mt-1 min-h-24"
                            onChange={(event) =>
                              setEditForm((current) => ({
                                ...current,
                                serviceNotes: event.target.value,
                              }))
                            }
                            placeholder="Special care items, pet alerts, parking rules..."
                            value={editForm.serviceNotes}
                          />
                        </label>

                        <div className="pt-1">
                          <button
                            className="field-button primary inline-flex min-h-[44px] items-center gap-2 px-5"
                            disabled={isSaving}
                            onClick={() => void handleSaveProperty()}
                            type="button"
                          >
                            <Check aria-hidden className="h-4 w-4" />
                            {isSaving ? "Saving..." : "Save Property Changes"}
                          </button>
                        </div>
                      </div>
                    </section>

                    {/* Property Profile & Cleaning Finance */}
                    <div className="space-y-4">
                      <section className={cardSurfaceClass}>
                        <div className="mb-3 flex items-center gap-2.5">
                          <span className="grid size-10 place-items-center rounded-xl border border-brand-200 bg-brand-50 text-brand-700">
                            <Building2 aria-hidden className="h-5 w-5" />
                          </span>
                          <div>
                            <h3 className="text-lg font-extrabold text-slate-950">
                              Property Specifications
                            </h3>
                            <p className="text-xs text-slate-500">
                              Geometry drives dynamic bedroom/bathroom checklists.
                            </p>
                          </div>
                        </div>

                        <div className="space-y-3">
                          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                            <label className="block text-sm font-semibold text-slate-700">
                              Name
                              <input
                                className="input mt-1"
                                onChange={(event) =>
                                  setEditForm((current) => ({
                                    ...current,
                                    name: event.target.value,
                                  }))
                                }
                                value={editForm.name}
                              />
                            </label>
                            <label className="block text-sm font-semibold text-slate-700">
                              Property Type
                              <select
                                className="input mt-1"
                                onChange={(event) =>
                                  setEditForm((current) => ({
                                    ...current,
                                    propertyType: event.target.value as
                                      | "RESIDENTIAL"
                                      | "COMMERCIAL",
                                  }))
                                }
                                value={editForm.propertyType}
                              >
                                {PROPERTY_TYPES.map((value) => (
                                  <option key={value} value={value}>
                                    {value}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>

                          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                            <label className="block text-sm font-semibold text-slate-700">
                              Bedrooms
                              <input
                                className="input mt-1"
                                min="1"
                                onChange={(event) =>
                                  setEditForm((current) => ({
                                    ...current,
                                    bedrooms: event.target.value,
                                  }))
                                }
                                placeholder="Optional"
                                type="number"
                                value={editForm.bedrooms}
                              />
                            </label>
                            <label className="block text-sm font-semibold text-slate-700">
                              Bathrooms
                              <input
                                className="input mt-1"
                                min="1"
                                onChange={(event) =>
                                  setEditForm((current) => ({
                                    ...current,
                                    bathrooms: event.target.value,
                                  }))
                                }
                                placeholder="Optional"
                                type="number"
                                value={editForm.bathrooms}
                              />
                            </label>
                          </div>

                          <label className="block text-sm font-semibold text-slate-700">
                            Address
                            <input
                              className="input mt-1"
                              onChange={(event) =>
                                setEditForm((current) => ({
                                  ...current,
                                  address: event.target.value,
                                }))
                              }
                              value={editForm.address}
                            />
                          </label>

                          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                            <label className="block text-sm font-semibold text-slate-700">
                              Client / Account
                              <input
                                className="input mt-1"
                                onChange={(event) =>
                                  setEditForm((current) => ({
                                    ...current,
                                    clientLabel: event.target.value,
                                  }))
                                }
                                placeholder="Optional"
                                value={editForm.clientLabel}
                              />
                            </label>
                            <label className="block text-sm font-semibold text-slate-700">
                              <span className="inline-flex items-center gap-1">
                                <Globe aria-hidden className="h-3.5 w-3.5 text-slate-400" />
                                Timezone
                              </span>
                              <input
                                className="input mt-1"
                                onChange={(event) =>
                                  setEditForm((current) => ({
                                    ...current,
                                    timezone: event.target.value,
                                  }))
                                }
                                value={editForm.timezone}
                              />
                            </label>
                          </div>

                          <label className="block text-sm font-semibold text-slate-700">
                            Client Billing Method
                            <select
                              className="input mt-1"
                              onChange={(event) =>
                                setEditForm((current) => ({
                                  ...current,
                                  billingMode: event.target.value as BillingMode,
                                }))
                              }
                              value={editForm.billingMode}
                            >
                              {BILLING_MODE_OPTIONS.map((option) => (
                                <option key={option.value} value={option.value}>
                                  {option.label} — {option.description}
                                </option>
                              ))}
                            </select>
                          </label>

                          <button
                            className="field-button primary inline-flex min-h-[44px] items-center gap-2 px-5"
                            disabled={isSaving}
                            onClick={() => void handleSaveProperty()}
                            type="button"
                          >
                            <Check aria-hidden className="h-4 w-4" />
                            {isSaving ? "Saving..." : "Save Property Changes"}
                          </button>
                        </div>
                      </section>

                      <section className={cardSurfaceClass}>
                        <div className="mb-3 flex items-center gap-2.5">
                          <span className="grid size-10 place-items-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
                            <DollarSign aria-hidden className="h-5 w-5" />
                          </span>
                          <div>
                            <h3 className="text-lg font-extrabold text-slate-950">
                              Cleaning Finance
                            </h3>
                            <p className="text-xs text-slate-500">
                              Revenue per clean and room combo units driving cleaner payroll.
                            </p>
                          </div>
                        </div>

                        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                          <label className="block text-sm font-semibold text-slate-700">
                            Cleaning revenue per job
                            <input
                              className="input mt-1"
                              onChange={(event) =>
                                setFinanceForm((current) => ({
                                  ...current,
                                  cleaningRevenuePerJob: event.target.value,
                                }))
                              }
                              step="0.01"
                              type="number"
                              value={financeForm.cleaningRevenuePerJob}
                            />
                          </label>
                          <label className="block text-sm font-semibold text-slate-700">
                            Room combo units
                            <input
                              className="input mt-1"
                              onChange={(event) =>
                                setFinanceForm((current) => ({
                                  ...current,
                                  roomComboUnits: event.target.value,
                                }))
                              }
                              step="0.5"
                              type="number"
                              value={financeForm.roomComboUnits}
                            />
                          </label>
                        </div>
                        <label className="mt-3 block text-sm font-semibold text-slate-700">
                          Finance notes
                          <textarea
                            className="input mt-1 min-h-20"
                            onChange={(event) =>
                              setFinanceForm((current) => ({
                                ...current,
                                notes: event.target.value,
                              }))
                            }
                            value={financeForm.notes}
                          />
                        </label>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button
                            className="field-button secondary inline-flex min-h-[44px] items-center gap-2 px-4"
                            disabled={isSaving}
                            onClick={() => void handleSavePropertyFinance()}
                            type="button"
                          >
                            <Check aria-hidden className="h-4 w-4" />
                            Save Finance Settings
                          </button>
                          {!selectedPropertyFinanceConfig && financeForm.roomComboUnits ? (
                            <span className="pill-badge">
                              Using property geometry default until saved
                            </span>
                          ) : null}
                        </div>
                      </section>
                    </div>
                  </div>
                )}

                {/* ── TAB 2: Crew Assignments ── */}
                {workbenchTab === "CREW" && (
                  <section className={cardSurfaceClass}>
                    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="grid size-10 place-items-center rounded-xl border border-brand-200 bg-brand-50 text-brand-700">
                          <Users aria-hidden className="h-5 w-5" />
                        </span>
                        <div>
                          <h3 className="text-lg font-extrabold text-slate-950">
                            Crew Assignments
                          </h3>
                          <p className="text-sm text-slate-600">
                            Active assignments control who is available for {selectedProperty.name}{" "}
                            in dispatch and service plan defaults.
                          </p>
                        </div>
                      </div>
                      <span className="pill-badge success">
                        {activeAssignments.length} assigned
                      </span>
                    </div>

                    <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                      <AssignmentRoleSection
                        assignments={cleanerAssignments}
                        availableUsers={availableCleaners}
                        buttonLabel="Assign Cleaner"
                        disabled={isSaving || selectedProperty.isArchived === true}
                        emptyLabel="No active cleaners assigned."
                        loading={assignments === undefined || cleanerUsers === undefined}
                        onAssign={() => void handleAssignUser("CLEANER", selectedCleanerId)}
                        onUnassign={(assignmentId) => void handleUnassignUser(assignmentId)}
                        roleLabel="Cleaners"
                        selectedUserId={selectedCleanerId}
                        setSelectedUserId={setSelectedCleanerId}
                        tone="brand"
                      />

                      <AssignmentRoleSection
                        assignments={inspectorAssignments}
                        availableUsers={availableInspectors}
                        buttonLabel="Assign Inspector"
                        disabled={isSaving || selectedProperty.isArchived === true}
                        emptyLabel="No active inspectors assigned."
                        loading={assignments === undefined || inspectorUsers === undefined}
                        onAssign={() =>
                          void handleAssignUser("INSPECTOR", selectedInspectorId)
                        }
                        onUnassign={(assignmentId) => void handleUnassignUser(assignmentId)}
                        roleLabel="Inspectors"
                        selectedUserId={selectedInspectorId}
                        setSelectedUserId={setSelectedInspectorId}
                        tone="cyan"
                      />
                    </div>
                  </section>
                )}

                {/* ── TAB 3: Service Plans & Schedule ── */}
                {workbenchTab === "PLANS" && (
                  <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
                    <section className={cardSurfaceClass}>
                      <div className="mb-4 flex items-center gap-2.5">
                        <span className="grid size-10 place-items-center rounded-xl border border-brand-200 bg-brand-50 text-brand-700">
                          <CalendarClock aria-hidden className="h-5 w-5" />
                        </span>
                        <div>
                          <h3 className="text-lg font-extrabold text-slate-950">
                            Recurring Service Plans
                          </h3>
                          <p className="text-xs text-slate-500">
                            Configure recurring schedules and default crew assignments.
                          </p>
                        </div>
                      </div>

                      <form
                        className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-4"
                        onSubmit={handleCreatePlan}
                      >
                        <h4 className="text-sm font-extrabold text-slate-900">
                          Add New Service Plan
                        </h4>
                        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                          <label className="block text-sm font-semibold text-slate-700">
                            Plan Type
                            <select
                              className="input mt-1"
                              onChange={(event) =>
                                setPlanForm((current) => ({
                                  ...current,
                                  planType: event.target.value as
                                    | "CLEANING"
                                    | "INSPECTION"
                                    | "DEEP_CLEAN"
                                    | "MAINTENANCE",
                                }))
                              }
                              value={planForm.planType}
                            >
                              <option value="CLEANING">CLEANING</option>
                              <option value="INSPECTION">INSPECTION</option>
                              <option value="DEEP_CLEAN">DEEP_CLEAN</option>
                              <option value="MAINTENANCE">MAINTENANCE</option>
                            </select>
                          </label>
                          <label className="block text-sm font-semibold text-slate-700">
                            Frequency
                            <select
                              className="input mt-1"
                              onChange={(event) =>
                                setPlanForm((current) => ({
                                  ...current,
                                  frequency: event.target.value as
                                    | "DAILY"
                                    | "WEEKLY"
                                    | "BIWEEKLY"
                                    | "MONTHLY"
                                    | "CUSTOM_RRULE",
                                }))
                              }
                              value={planForm.frequency}
                            >
                              <option value="DAILY">DAILY</option>
                              <option value="WEEKLY">WEEKLY</option>
                              <option value="BIWEEKLY">BIWEEKLY</option>
                              <option value="MONTHLY">MONTHLY</option>
                              <option value="CUSTOM_RRULE">CUSTOM_RRULE</option>
                            </select>
                          </label>
                        </div>

                        {(planForm.frequency === "WEEKLY" ||
                          planForm.frequency === "BIWEEKLY") && (
                          <div>
                            <p className="text-sm font-semibold text-slate-700">Days of week</p>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {weekdayLabels.map((day) => {
                                const chosen = planForm.daysOfWeek.includes(day.value);
                                return (
                                  <button
                                    key={day.value}
                                    aria-pressed={chosen}
                                    className={`focus-ring min-h-[44px] rounded-xl border px-3 text-xs font-extrabold transition ${
                                      chosen
                                        ? "border-brand-600 bg-brand-600 text-white shadow-2xs"
                                        : "border-slate-200 bg-white text-slate-700 hover:border-brand-300"
                                    }`}
                                    onClick={() => toggleDayOfWeek(day.value)}
                                    type="button"
                                  >
                                    {day.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                          <label className="block text-sm font-semibold text-slate-700">
                            Window Start
                            <input
                              className="input mt-1"
                              onChange={(event) =>
                                setPlanForm((current) => ({
                                  ...current,
                                  timeWindowStart: event.target.value,
                                }))
                              }
                              value={planForm.timeWindowStart}
                            />
                          </label>
                          <label className="block text-sm font-semibold text-slate-700">
                            Window End
                            <input
                              className="input mt-1"
                              onChange={(event) =>
                                setPlanForm((current) => ({
                                  ...current,
                                  timeWindowEnd: event.target.value,
                                }))
                              }
                              value={planForm.timeWindowEnd}
                            />
                          </label>
                        </div>

                        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                          <label className="block text-sm font-semibold text-slate-700">
                            Duration (min)
                            <input
                              className="input mt-1"
                              onChange={(event) =>
                                setPlanForm((current) => ({
                                  ...current,
                                  defaultDurationMinutes: event.target.value,
                                }))
                              }
                              type="number"
                              value={planForm.defaultDurationMinutes}
                            />
                          </label>
                          <label className="block text-sm font-semibold text-slate-700">
                            Assignee Role
                            <select
                              className="input mt-1"
                              onChange={(event) =>
                                setPlanForm((current) => ({
                                  ...current,
                                  defaultAssigneeRole: event.target.value as
                                    | "CLEANER"
                                    | "INSPECTOR",
                                  defaultAssigneeId: "",
                                }))
                              }
                              value={planForm.defaultAssigneeRole}
                            >
                              <option value="CLEANER">CLEANER</option>
                              <option value="INSPECTOR">INSPECTOR</option>
                            </select>
                          </label>
                          <label className="block text-sm font-semibold text-slate-700">
                            Default Worker
                            <select
                              className="input mt-1"
                              onChange={(event) =>
                                setPlanForm((current) => ({
                                  ...current,
                                  defaultAssigneeId: event.target.value,
                                }))
                              }
                              value={planForm.defaultAssigneeId}
                            >
                              <option value="">Auto-assign from property roster</option>
                              {eligiblePlanAssignees.map((assignment) => (
                                <option key={assignment._id} value={assignment.userId}>
                                  {assignment.user?.name ?? "Unknown user"}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="block text-sm font-semibold text-slate-700">
                            Priority
                            <select
                              className="input mt-1"
                              onChange={(event) =>
                                setPlanForm((current) => ({
                                  ...current,
                                  priority: event.target.value as
                                    | "LOW"
                                    | "MEDIUM"
                                    | "HIGH"
                                    | "URGENT",
                                }))
                              }
                              value={planForm.priority}
                            >
                              <option value="LOW">LOW</option>
                              <option value="MEDIUM">MEDIUM</option>
                              <option value="HIGH">HIGH</option>
                              <option value="URGENT">URGENT</option>
                            </select>
                          </label>
                        </div>

                        <label className="block text-sm font-semibold text-slate-700">
                          Plan Notes
                          <textarea
                            className="input mt-1 min-h-16"
                            onChange={(event) =>
                              setPlanForm((current) => ({
                                ...current,
                                notes: event.target.value,
                              }))
                            }
                            value={planForm.notes}
                          />
                        </label>
                        <button
                          className="field-button primary inline-flex min-h-[44px] items-center gap-2 px-4"
                          disabled={isSaving}
                          type="submit"
                        >
                          <Plus aria-hidden className="h-4 w-4" />
                          Add Service Plan
                        </button>
                      </form>

                      <div className="mt-4 space-y-2.5">
                        {plans === undefined ? (
                          <div className="skeleton h-24 rounded-2xl" />
                        ) : plans.length === 0 ? (
                          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-sm text-slate-500">
                            No recurring plans configured yet.
                          </div>
                        ) : (
                          plans.map((plan) => (
                            <div
                              key={plan._id}
                              className={`rounded-2xl border p-3.5 transition ${
                                plan.isActive
                                  ? "border-emerald-200 bg-white shadow-2xs"
                                  : "border-slate-200 bg-slate-50 opacity-80"
                              }`}
                            >
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <p className="text-sm font-extrabold text-slate-950">
                                      {plan.planType} · {plan.frequency}
                                    </p>
                                    <span
                                      className={
                                        plan.isActive
                                          ? "pill-badge success"
                                          : "pill-badge neutral"
                                      }
                                    >
                                      {plan.isActive ? "ACTIVE" : "PAUSED"}
                                    </span>
                                  </div>
                                  <p className="flex items-center gap-1.5 text-sm text-slate-700">
                                    <Clock aria-hidden className="h-3.5 w-3.5 text-slate-400" />
                                    {plan.timeWindowStart} - {plan.timeWindowEnd} (
                                    {plan.defaultDurationMinutes}m)
                                  </p>
                                  <p className="text-xs font-semibold text-slate-500">
                                    Role: {plan.defaultAssigneeRole} · Priority:{" "}
                                    {plan.priority ?? "MEDIUM"}
                                  </p>
                                  <p className="text-xs text-slate-600">
                                    Default worker:{" "}
                                    {plan.defaultAssigneeId
                                      ? assignmentUserById.get(plan.defaultAssigneeId)?.name ??
                                        "Unavailable"
                                      : "Auto-assign from property roster"}
                                  </p>
                                  {plan.daysOfWeek && plan.daysOfWeek.length > 0 && (
                                    <p className="text-xs font-semibold text-brand-700">
                                      Days: {formatWeekdayList(plan.daysOfWeek)}
                                    </p>
                                  )}
                                </div>

                                <div className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-56">
                                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                                    Default worker
                                    <select
                                      className="input mt-1 font-normal normal-case tracking-normal"
                                      disabled={isSaving}
                                      onChange={(event) =>
                                        void handleSetPlanDefaultAssignee(
                                          plan._id,
                                          event.target.value
                                        )
                                      }
                                      value={plan.defaultAssigneeId ?? ""}
                                    >
                                      <option value="">Auto-assign from property roster</option>
                                      {getEligibleAssignmentsForRole(
                                        plan.defaultAssigneeRole
                                      ).map((assignment) => (
                                        <option key={assignment._id} value={assignment.userId}>
                                          {assignment.user?.name ?? "Unknown user"}
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                  <button
                                    className="field-button secondary inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 px-3"
                                    disabled={isSaving}
                                    onClick={() => void handleTogglePlan(plan)}
                                    type="button"
                                  >
                                    {plan.isActive ? (
                                      <>
                                        <Pause aria-hidden className="h-4 w-4" />
                                        Pause Plan
                                      </>
                                    ) : (
                                      <>
                                        <Play aria-hidden className="h-4 w-4" />
                                        Activate Plan
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </section>

                    {/* Upcoming Jobs (14 days) */}
                    <section className={cardSurfaceClass}>
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="grid size-10 place-items-center rounded-xl border border-cyan-200 bg-cyan-50 text-cyan-800">
                            <Sparkles aria-hidden className="h-5 w-5" />
                          </span>
                          <div>
                            <h3 className="text-lg font-extrabold text-slate-950">
                              Upcoming Jobs (14 days)
                            </h3>
                            <p className="text-xs text-slate-500">
                              Generated dispatch stops for {selectedProperty.name}.
                            </p>
                          </div>
                        </div>
                        <span className="pill-badge accent tabular-nums">
                          {jobs === undefined ? "…" : jobs.length}
                        </span>
                      </div>

                      {jobs === undefined ? (
                        <div className="space-y-2">
                          <div className="skeleton h-16 rounded-xl" />
                          <div className="skeleton h-16 rounded-xl" />
                        </div>
                      ) : jobs.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-sm text-slate-500">
                          No upcoming jobs yet. Use Generate 14-Day Jobs in the header after adding
                          a plan.
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {jobs.slice(0, 8).map((job) => (
                            <div
                              key={job._id}
                              className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <p className="text-sm font-extrabold text-slate-900">
                                    {job.jobType}
                                  </p>
                                  <p className="mt-0.5 text-xs text-slate-600">
                                    {new Date(job.scheduledStart).toLocaleString()}
                                  </p>
                                </div>
                                <span className={JOB_STATUS_BADGE[job.status]}>
                                  {job.status}
                                </span>
                              </div>
                              <p className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-slate-600">
                                <UserCheck aria-hidden className="h-3.5 w-3.5 text-slate-400" />
                                {job.assigneeName ? firstName(job.assigneeName) : "Unassigned"}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  </div>
                )}

                {/* ── TAB 4: Checklist Overrides ── */}
                {workbenchTab === "OVERRIDES" && (
                  <PropertyChecklistOverridesSection
                    bathrooms={previewBathrooms}
                    bedrooms={previewBedrooms}
                    bootstrapDisabled={isSaving}
                    isArchived={selectedProperty.isArchived === true}
                    onBootstrapTemplates={handleBootstrapTemplates}
                    propertyId={selectedProperty._id}
                    propertyName={selectedProperty.name}
                  />
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function AssignmentRoleSection(props: {
  roleLabel: string;
  assignments: PropertyAssignment[];
  availableUsers: AssignmentUser[];
  selectedUserId: string;
  setSelectedUserId: (value: string) => void;
  onAssign: () => void;
  onUnassign: (assignmentId: Id<"propertyAssignments">) => void;
  buttonLabel: string;
  emptyLabel: string;
  loading: boolean;
  disabled: boolean;
  tone: "brand" | "cyan";
}) {
  const {
    roleLabel,
    assignments,
    availableUsers,
    selectedUserId,
    setSelectedUserId,
    onAssign,
    onUnassign,
    buttonLabel,
    emptyLabel,
    loading,
    disabled,
    tone,
  } = props;

  const isBrand = tone === "brand";

  return (
    <div
      className={`min-w-0 rounded-2xl border p-3 sm:p-4 ${
        isBrand
          ? "border-brand-200/80 bg-brand-50/25"
          : "border-cyan-200/80 bg-cyan-50/25"
      }`}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h4 className="text-base font-extrabold text-slate-900">{roleLabel}</h4>
        <span className={isBrand ? "pill-badge" : "pill-badge accent"}>
          {assignments.length} active
        </span>
      </div>

      {loading ? (
        <div className="skeleton h-20 rounded-xl" />
      ) : assignments.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 bg-white/80 p-3 text-sm text-slate-500">
          {emptyLabel}
        </p>
      ) : (
        <div className="space-y-2">
          {assignments.map((assignment) => (
            <div
              key={assignment._id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-2.5 shadow-2xs"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-900">
                  {assignment.user?.name ?? "Unknown user"}
                </p>
                <p className="truncate text-xs text-slate-500">
                  {assignment.user?.email ?? "No email"}
                </p>
              </div>
              <button
                className="field-button secondary inline-flex min-h-[44px] items-center gap-1.5 px-3 text-xs"
                disabled={disabled}
                onClick={() => onUnassign(assignment._id)}
                type="button"
              >
                <UserMinus aria-hidden className="h-3.5 w-3.5" />
                Unassign
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="mt-3 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <select
          className="input min-h-[44px] w-full min-w-0 max-w-full truncate"
          disabled={disabled || loading || availableUsers.length === 0}
          onChange={(event) => setSelectedUserId(event.target.value)}
          value={selectedUserId}
        >
          <option value="">
            {availableUsers.length === 0 ? "No available users" : "Select a user..."}
          </option>
          {availableUsers.map((user) => (
            <option key={user._id} value={user._id}>
              {user.name} | {user.email}
            </option>
          ))}
        </select>
        <button
          className="field-button primary inline-flex min-h-[44px] items-center justify-center gap-1.5 px-4"
          disabled={disabled || loading || selectedUserId.length === 0}
          onClick={onAssign}
          type="button"
        >
          <UserPlus aria-hidden className="h-4 w-4" />
          {buttonLabel}
        </button>
      </div>
    </div>
  );
}
