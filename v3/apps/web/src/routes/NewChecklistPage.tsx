import { FormEvent, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation } from "convex/react";
import type { Id } from "convex/_generated/dataModel";
import { api } from "convex/_generated/api";
import toast from "react-hot-toast";
import { Check, ClipboardCheck, Search, Sparkles, UserRound, WifiOff, type LucideIcon } from "lucide-react";
import { CHECKLIST_TYPES } from "@dazzle/shared";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useCachedQuery } from "@/hooks/useCachedQuery";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { useOutboxCount } from "@/hooks/useOutboxCount";
import { OFFLINE_CACHE_KEYS } from "@/lib/offlinePrewarmer";
import { startChecklistOffline } from "@/lib/offlineTemplateResolver";
import { triggerHaptic } from "@/lib/nativeBridge";
import { ButterflyEmptyState } from "@/components/ButterflyEmptyState";
import { DazzleButterfly } from "@/components/DazzleButterfly";

type PropertyOption = {
  _id: string;
  name: string;
};

type ChecklistTypeValue = (typeof CHECKLIST_TYPES)[number];

type StaffOption = {
  _id: string;
  name: string;
  role: "CLEANER" | "INSPECTOR";
};

const WORKER_ROLE_FOR_TYPE: Record<ChecklistTypeValue, StaffOption["role"]> = {
  CLEANING: "CLEANER",
  INSPECTION: "INSPECTOR",
};

const WORKER_ROLE_LABEL: Record<StaffOption["role"], string> = {
  CLEANER: "Cleaner",
  INSPECTOR: "Inspector",
};

const CHECKLIST_TYPE_COPY: Record<ChecklistTypeValue, { body: string; icon: LucideIcon }> = {
  CLEANING: { body: "Room-by-room clean with photo proof.", icon: Sparkles },
  INSPECTION: { body: "Walk the rooms and log any issues.", icon: ClipboardCheck },
};

function sortPropertiesByName<T extends { name: string }>(properties: T[]) {
  return properties.slice().sort((left, right) =>
    left.name.localeCompare(right.name, undefined, {
      numeric: true,
      sensitivity: "base",
    })
  );
}

export function NewChecklistPage() {
  const navigate = useNavigate();
  const { user, isAdmin, isLoading } = useCurrentUser();
  const isOnline = useNetworkStatus();
  const { refresh } = useOutboxCount();

  const { data: properties } = useCachedQuery(
    api.properties.listForCurrentUser,
    {},
    {
      cacheKey: OFFLINE_CACHE_KEYS.userProperties,
      category: "properties",
      userId: user?._id ?? null,
    }
  ) as { data: PropertyOption[] | undefined };
  const sortedProperties = useMemo(
    () => sortPropertiesByName(properties ?? []),
    [properties]
  );
  const createInspection = useMutation(api.inspections.create);
  const { data: staff } = useCachedQuery(
    api.users.listActiveStaff,
    isAdmin ? {} : "skip",
    {
      cacheKey: isAdmin ? OFFLINE_CACHE_KEYS.activeStaff : null,
      category: "admin",
      userId: user?._id ?? null,
    }
  ) as { data: StaffOption[] | undefined };

  const [propertyId, setPropertyId] = useState("");
  const [propertySearch, setPropertySearch] = useState("");
  const [type, setType] = useState<ChecklistTypeValue>("CLEANING");
  // "" = run the checklist as the signed-in admin (the 1-tap default).
  const [assigneeId, setAssigneeId] = useState("");
  const [pending, setPending] = useState(false);

  const eligibleWorkers = useMemo(() => {
    const role = WORKER_ROLE_FOR_TYPE[type];
    return (staff ?? []).filter((member) => member.role === role);
  }, [staff, type]);

  function handleTypeChange(nextType: ChecklistTypeValue) {
    setType(nextType);
    // Worker roles are type-specific, so never carry a pick across types.
    setAssigneeId("");
  }

  const filteredProperties = useMemo(() => {
    const query = propertySearch.trim().toLowerCase();
    if (!query) {
      return sortedProperties;
    }
    return sortedProperties.filter((property) => property.name.toLowerCase().includes(query));
  }, [propertySearch, sortedProperties]);

  if (!isLoading && !isAdmin) {
    return (
      <div className="animate-fade-in mx-auto max-w-2xl">
        <h1 className="sr-only">Start New Checklist</h1>
        <ButterflyEmptyState
          action={
            <button
              className="field-button primary inline-flex min-h-[44px] items-center px-5"
              onClick={() => navigate("/my-schedule")}
              type="button"
            >
              Open My Schedule
            </button>
          }
          animated
          description="Cleaners and inspectors start checklists from My Schedule so each one stays tied to its assigned job. One tap gets you there."
          eyebrow="Start from your job"
          heading="Start checklists from My Schedule"
        />
      </div>
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!propertyId) {
      toast.error("Choose a property first");
      return;
    }

    setPending(true);

    try {
      if (!isOnline) {
        const selectedProperty = sortedProperties.find((p) => p._id === propertyId);
        const selectedAssignee = eligibleWorkers.find((w) => w._id === assigneeId);
        const offlineResult = await startChecklistOffline({
          ownerId: user?._id ?? "admin",
          propertyId,
          propertyName: selectedProperty?.name ?? "Property Checklist",
          type,
          ...(assigneeId ? { assigneeId } : {}),
          assigneeName: selectedAssignee?.name ?? user?.name ?? "Admin",
        });
        await refresh();
        triggerHaptic("success");
        if (offlineResult.localInspectionId) {
          toast.success("Started offline! Work & photos will sync when back online.");
          navigate(`/checklists/${offlineResult.localInspectionId}`);
        } else {
          toast.success("Queued for sync when connection is back");
        }
        setPending(false);
        return;
      }

      const inspectionId = await createInspection({
        propertyId: propertyId as Id<"properties">,
        type,
        ...(assigneeId ? { assigneeId: assigneeId as Id<"users"> } : {}),
      });

      toast.success("Checklist started");
      navigate(`/checklists/${inspectionId}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to start checklist");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="animate-fade-in mx-auto max-w-2xl space-y-4 sm:space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold sm:text-2xl">Start New Checklist</h1>
          <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">
            Pick the property and checklist type. If you are offline, the checklist is queued and synced later.
          </p>
        </div>
        <DazzleButterfly className="shrink-0" interactive mood={pending ? "flutter" : "idle"} size="sm" />
      </div>

      {!isOnline ? (
        <div
          className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900 sm:p-3.5 sm:text-sm"
          role="status"
        >
          <WifiOff aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="min-w-0">You are offline. This checklist stays on this device and syncs when the connection is back.</p>
        </div>
      ) : null}

      {properties === undefined ? (
        <div className="space-y-3">
          <div className="skeleton h-12 rounded-2xl" />
          <div className="skeleton h-16 rounded-2xl" />
          <div className="skeleton h-16 rounded-2xl" />
        </div>
      ) : sortedProperties.length === 0 ? (
        <ButterflyEmptyState
          description="You need at least one active property before starting a checklist."
          heading="No properties available"
        />
      ) : (
        <form className="space-y-4 rounded-2xl border border-border bg-white p-4 shadow-2xs sm:space-y-6 sm:p-6" onSubmit={handleSubmit}>
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-700" id="checklist-property-label">
                Property
              </h2>
              <span className="shrink-0 text-xs font-semibold text-slate-500">{sortedProperties.length} active</span>
            </div>

            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400"
              />
              <input
                aria-label="Search properties"
                className="input min-h-[48px] min-w-0 max-w-full pl-11"
                onChange={(event) => setPropertySearch(event.target.value)}
                placeholder="Search by property name"
                type="search"
                value={propertySearch}
              />
            </div>

            <div
              aria-labelledby="checklist-property-label"
              className="grid max-h-[250px] gap-2 overflow-y-auto pr-1 sm:max-h-[320px]"
              role="group"
            >
              {filteredProperties.length === 0 ? (
                <p className="break-words rounded-2xl border border-dashed border-border bg-white p-4 text-sm text-slate-500">
                  No property matches “{propertySearch.trim()}”.
                </p>
              ) : (
                filteredProperties.map((property) => {
                  const selected = property._id === propertyId;
                  return (
                    <button
                      aria-pressed={selected}
                      className={`focus-ring flex min-h-[48px] w-full min-w-0 items-center justify-between gap-3 rounded-2xl border-2 px-3.5 py-2.5 text-left text-sm font-semibold transition sm:min-h-[52px] sm:px-4 sm:py-3 sm:text-[15px] ${
                        selected
                          ? "border-brand-500 bg-brand-50 text-brand-800 shadow-sm"
                          : "border-border bg-white text-slate-800 hover:border-brand-300"
                      }`}
                      key={property._id}
                      onClick={() => setPropertyId(property._id)}
                      type="button"
                    >
                      <span className="min-w-0 break-words leading-snug">{property.name}</span>
                      {selected ? <Check aria-hidden className="h-5 w-5 shrink-0 text-brand-600" /> : null}
                    </button>
                  );
                })
              )}
            </div>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-sm font-bold text-slate-700" id="checklist-type-label">
              Checklist type
            </h2>
            <div aria-labelledby="checklist-type-label" className="grid gap-2.5 sm:grid-cols-2 sm:gap-3" role="radiogroup">
              {CHECKLIST_TYPES.map((item) => {
                const selected = type === item;
                const copy = CHECKLIST_TYPE_COPY[item];
                const Icon = copy.icon;
                return (
                  <label
                    className={`focus-within:ring-2 focus-within:ring-brand-300 flex min-h-[60px] min-w-0 cursor-pointer items-center gap-3 rounded-2xl border-2 p-3.5 transition sm:min-h-[64px] sm:gap-3.5 sm:p-4 ${
                      selected
                        ? "border-brand-500 bg-brand-50 shadow-sm"
                        : "border-border bg-white hover:border-brand-300"
                    }`}
                    key={item}
                  >
                    <input
                      checked={selected}
                      className="sr-only"
                      name="checklist-type"
                      onChange={() => handleTypeChange(item)}
                      type="radio"
                      value={item}
                    />
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:h-11 sm:w-11 ${
                        selected ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      <Icon aria-hidden className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-extrabold tracking-wide text-slate-900 sm:text-base">{item}</span>
                      <span className="block break-words text-xs font-medium text-slate-600">{copy.body}</span>
                    </span>
                    {selected ? <Check aria-hidden className="h-5 w-5 shrink-0 text-brand-600" /> : null}
                  </label>
                );
              })}
            </div>
          </section>

          <section className="space-y-2.5">
            <label className="block text-sm font-bold text-slate-700" htmlFor="checklist-assignee">
              Run checklist as
            </label>
            <div className="relative">
              <UserRound
                aria-hidden
                className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400"
              />
              <select
                aria-describedby="checklist-assignee-help"
                className="input min-h-[48px] min-w-0 max-w-full pl-11 text-base"
                id="checklist-assignee"
                onChange={(event) => setAssigneeId(event.target.value)}
                value={assigneeId}
              >
                <option value="">{`Myself (${user?.name ?? "Admin"} · Admin)`}</option>
                {eligibleWorkers.map((member) => (
                  <option key={member._id} value={member._id}>
                    {`${member.name} · ${WORKER_ROLE_LABEL[member.role]}`}
                  </option>
                ))}
              </select>
            </div>
            <p className="break-words text-xs font-medium text-slate-500" id="checklist-assignee-help">
              {assigneeId
                ? `Starts on their behalf. They must be assigned to this property and under their active checklist limit.`
                : staff === undefined
                  ? "You'll run this checklist yourself. Loading staff…"
                  : eligibleWorkers.length === 0
                    ? `You'll run this checklist yourself. No active ${WORKER_ROLE_LABEL[WORKER_ROLE_FOR_TYPE[type]].toLowerCase()}s to pick.`
                    : `You'll run this checklist yourself, or pick an active ${WORKER_ROLE_LABEL[WORKER_ROLE_FOR_TYPE[type]].toLowerCase()}.`}
            </p>
          </section>

          <div className="space-y-2">
            <button
              className="field-button go flex min-h-[52px] w-full items-center justify-center gap-2 px-5 text-base sm:min-h-[56px]"
              disabled={pending}
              type="submit"
            >
              {pending
                ? isOnline
                  ? "Starting..."
                  : "Queuing..."
                : isOnline
                  ? "Start Checklist"
                  : "Queue For Sync"}
            </button>
            {!propertyId ? (
              <p className="text-center text-xs font-medium text-slate-500">Choose a property to continue.</p>
            ) : null}
          </div>
        </form>
      )}
    </div>
  );
}
