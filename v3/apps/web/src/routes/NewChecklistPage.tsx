import { FormEvent, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import type { Id } from "convex/_generated/dataModel";
import { api } from "convex/_generated/api";
import toast from "react-hot-toast";
import { Check, ClipboardCheck, Search, Sparkles, WifiOff, type LucideIcon } from "lucide-react";
import { CHECKLIST_TYPES } from "@dazzle/shared";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { queueCreateInspection } from "@/lib/offlineOutbox";
import { useOutboxCount } from "@/hooks/useOutboxCount";
import { ButterflyEmptyState } from "@/components/ButterflyEmptyState";
import { DazzleButterfly } from "@/components/DazzleButterfly";

type PropertyOption = {
  _id: string;
  name: string;
};

type ChecklistTypeValue = (typeof CHECKLIST_TYPES)[number];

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
  const { isAdmin, isLoading } = useCurrentUser();
  const isOnline = useNetworkStatus();
  const { refresh } = useOutboxCount();

  const properties = useQuery(api.properties.listForCurrentUser) as
    | PropertyOption[]
    | undefined;
  const sortedProperties = useMemo(
    () => sortPropertiesByName(properties ?? []),
    [properties]
  );
  const createInspection = useMutation(api.inspections.create);

  const [propertyId, setPropertyId] = useState("");
  const [propertySearch, setPropertySearch] = useState("");
  const [type, setType] = useState<ChecklistTypeValue>("CLEANING");
  const [pending, setPending] = useState(false);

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
        await queueCreateInspection({ propertyId, type });
        await refresh();
        toast.success("Queued for sync when connection is back");
        setPending(false);
        return;
      }

      const inspectionId = await createInspection({
        propertyId: propertyId as Id<"properties">,
        type,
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
    <div className="animate-fade-in mx-auto max-w-2xl space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Start New Checklist</h1>
          <p className="text-sm text-slate-600">
            Pick the property and checklist type. If you are offline, the checklist is queued and synced later.
          </p>
        </div>
        <DazzleButterfly interactive mood={pending ? "flutter" : "idle"} size="sm" />
      </div>

      {!isOnline ? (
        <div
          className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-sm font-semibold text-amber-900"
          role="status"
        >
          <WifiOff aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          <p>You are offline. This checklist stays on this device and syncs when the connection is back.</p>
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
          description="You need at least one assigned property before starting a checklist."
          heading="No properties available"
        />
      ) : (
        <form className="space-y-6" onSubmit={handleSubmit}>
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-700" id="checklist-property-label">
                Property
              </h2>
              <span className="text-xs font-semibold text-slate-500">{sortedProperties.length} assigned</span>
            </div>

            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400"
              />
              <input
                aria-label="Search properties"
                className="input min-h-[48px] pl-11"
                onChange={(event) => setPropertySearch(event.target.value)}
                placeholder="Search by property name"
                type="search"
                value={propertySearch}
              />
            </div>

            <div
              aria-labelledby="checklist-property-label"
              className="grid max-h-[320px] gap-2 overflow-y-auto pr-1"
              role="group"
            >
              {filteredProperties.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-border bg-white p-4 text-sm text-slate-500">
                  No property matches “{propertySearch.trim()}”.
                </p>
              ) : (
                filteredProperties.map((property) => {
                  const selected = property._id === propertyId;
                  return (
                    <button
                      aria-pressed={selected}
                      className={`focus-ring flex min-h-[52px] w-full items-center justify-between gap-3 rounded-2xl border-2 px-4 py-3 text-left text-[15px] font-semibold transition ${
                        selected
                          ? "border-brand-500 bg-brand-50 text-brand-800 shadow-sm"
                          : "border-border bg-white text-slate-800 hover:border-brand-300"
                      }`}
                      key={property._id}
                      onClick={() => setPropertyId(property._id)}
                      type="button"
                    >
                      <span className="min-w-0 truncate">{property.name}</span>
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
            <div aria-labelledby="checklist-type-label" className="grid gap-3 sm:grid-cols-2" role="radiogroup">
              {CHECKLIST_TYPES.map((item) => {
                const selected = type === item;
                const copy = CHECKLIST_TYPE_COPY[item];
                const Icon = copy.icon;
                return (
                  <label
                    className={`focus-within:ring-2 focus-within:ring-brand-300 flex min-h-[64px] cursor-pointer items-center gap-3.5 rounded-2xl border-2 p-4 transition ${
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
                      onChange={() => setType(item)}
                      type="radio"
                      value={item}
                    />
                    <span
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                        selected ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      <Icon aria-hidden className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-extrabold tracking-wide text-slate-900">{item}</span>
                      <span className="block text-xs font-medium text-slate-600">{copy.body}</span>
                    </span>
                    {selected ? <Check aria-hidden className="h-5 w-5 shrink-0 text-brand-600" /> : null}
                  </label>
                );
              })}
            </div>
          </section>

          <div className="space-y-2">
            <button
              className="field-button go flex min-h-[56px] w-full items-center justify-center gap-2 px-5 text-base"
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
