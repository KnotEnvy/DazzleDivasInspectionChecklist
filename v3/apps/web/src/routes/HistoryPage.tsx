import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, usePaginatedQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import toast from "react-hot-toast";
import { AlertTriangle, Camera, Search, Trash2 } from "lucide-react";
import { ButterflyEmptyState } from "@/components/ButterflyEmptyState";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useEdition } from "@/editions/EditionContext";

type CompletedInspection = {
  _id: string;
  _creationTime: number;
  completedAt?: number;
  propertyName: string;
  type: string;
  assigneeName?: string;
  assigneeNames?: string[];
  issueCount?: number;
  financialApproved?: boolean;
};

type HistoryFilter = "ALL" | "TODAY" | "FLAGGED" | "APPROVED" | "NEEDS_APPROVAL";

const FILTER_OPTIONS: ReadonlyArray<{ value: HistoryFilter; label: string; adminOnly: boolean }> = [
  { value: "ALL", label: "All", adminOnly: false },
  { value: "TODAY", label: "Today", adminOnly: false },
  { value: "FLAGGED", label: "Flagged Issues", adminOnly: false },
  { value: "APPROVED", label: "Payroll Approved", adminOnly: true },
  { value: "NEEDS_APPROVAL", label: "Payroll Review", adminOnly: true },
];

function isSameLocalDay(timestamp: number, referenceDate: Date) {
  const value = new Date(timestamp);

  return (
    value.getFullYear() === referenceDate.getFullYear() &&
    value.getMonth() === referenceDate.getMonth() &&
    value.getDate() === referenceDate.getDate()
  );
}

function formatCompletionTime(timestamp: number, referenceDate: Date) {
  const completedAt = new Date(timestamp);

  if (isSameLocalDay(timestamp, referenceDate)) {
    return completedAt.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
  }

  return completedAt.toLocaleString();
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || name;
}

function formatCleanerLabel(item: CompletedInspection) {
  if (item.assigneeNames && item.assigneeNames.length > 0) {
    return item.assigneeNames.map(firstName).join(" + ");
  }

  return item.assigneeName ? firstName(item.assigneeName) : "Unassigned";
}

function matchesFilter(item: CompletedInspection, filter: HistoryFilter, referenceDate: Date) {
  switch (filter) {
    case "TODAY":
      return isSameLocalDay(item.completedAt ?? item._creationTime, referenceDate);
    case "FLAGGED":
      return (item.issueCount ?? 0) > 0;
    case "APPROVED":
      return item.financialApproved === true;
    case "NEEDS_APPROVAL":
      return item.financialApproved !== true;
    default:
      return true;
  }
}

function matchesSearch(item: CompletedInspection, normalizedQuery: string) {
  if (!normalizedQuery) {
    return true;
  }

  const names = [item.propertyName, item.assigneeName ?? "", ...(item.assigneeNames ?? [])];
  return names.some((name) => name.toLowerCase().includes(normalizedQuery));
}

function HistorySection({
  heading,
  description,
  items,
  referenceDate,
  deletingInspectionId,
  isAdmin,
  isBento,
  onRequestDelete,
}: {
  heading: string;
  description: string;
  items: CompletedInspection[];
  referenceDate: Date;
  deletingInspectionId: string | null;
  isAdmin: boolean;
  isBento: boolean;
  onRequestDelete: (item: CompletedInspection) => void;
}) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-bold">{heading}</h2>
        <p className="text-sm text-slate-600">{description}</p>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-white p-4 text-sm text-slate-500">
          No completed checklists in this section yet.
        </div>
      ) : (
        <div className={isBento ? "grid gap-3 md:grid-cols-2" : "space-y-3"}>
          {items.map((item) => {
            const completedAt = item.completedAt ?? item._creationTime;
            const isDeleting = deletingInspectionId === item._id;

            return (
              <article
                key={item._id}
                className={
                  isBento
                    ? "min-w-0 rounded-3xl border border-brand-100 bg-white p-4 shadow-sm ring-1 ring-brand-50 transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md"
                    : "min-w-0 rounded-2xl border-2 border-border bg-white p-4 shadow-2xs transition hover:border-brand-400 sm:p-5"
                }
              >
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-start gap-2 text-[15px] font-bold leading-snug text-slate-900">
                      {item.financialApproved ? (
                        <span
                          aria-label="Financials approved"
                          className="mt-1.5 inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500"
                          title="Financials approved"
                        />
                      ) : null}
                      <span className="min-w-0 break-words">{item.propertyName}</span>
                    </p>
                    <p className="mt-1 break-words text-sm text-slate-600">
                      {item.type} | Finished {formatCompletionTime(completedAt, referenceDate)}
                    </p>
                    <p className="mt-0.5 break-words text-sm text-slate-500">Cleaner: {formatCleanerLabel(item)}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:justify-end sm:gap-2">
                    {(item.issueCount ?? 0) > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
                        <AlertTriangle aria-hidden className="h-3 w-3 shrink-0" />
                        {item.issueCount} issue{item.issueCount === 1 ? "" : "s"}
                      </span>
                    ) : (
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                        No issues
                      </span>
                    )}
                    {isAdmin ? (
                      item.financialApproved ? (
                        <span
                          className="rounded-full border border-emerald-200 bg-white px-3 py-1 text-xs font-semibold text-emerald-700"
                          title="Revenue & payroll approved"
                        >
                          Payroll approved
                        </span>
                      ) : (
                        <span
                          className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800"
                          title="Needs revenue & payroll review (not an invoice prompt)"
                        >
                          Payroll review
                        </span>
                      )
                    ) : null}
                  </div>
                </div>

                <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                  <Link
                    aria-label={`Open review and photos for ${item.propertyName}`}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-brand-800 sm:w-auto"
                    to={`/checklists/${item._id}`}
                  >
                    <Camera aria-hidden className="h-4 w-4 shrink-0" />
                    Open Review &amp; Photos
                  </Link>
                  {isAdmin ? (
                    <button
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 text-sm font-semibold text-rose-700 transition hover:border-rose-300 hover:bg-rose-100 disabled:opacity-60 sm:w-auto"
                      disabled={isDeleting}
                      onClick={() => onRequestDelete(item)}
                      type="button"
                    >
                      <Trash2 aria-hidden className="h-4 w-4 shrink-0" />
                      {isDeleting ? "Deleting" : "Delete"}
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function HistoryPage() {
  const { isAdmin } = useCurrentUser();
  const { edition } = useEdition();
  const isBento = edition === "edition-2";
  const deleteCompletedFromHistory = useMutation(api.inspections.deleteCompletedFromHistory);
  const [deleteTarget, setDeleteTarget] = useState<CompletedInspection | null>(null);
  const [deleteReason, setDeleteReason] = useState("");
  const [deletingInspectionId, setDeletingInspectionId] = useState<string | null>(null);
  const [searchText, setSearchText] = useState("");
  const [activeFilter, setActiveFilter] = useState<HistoryFilter>("ALL");
  const { results: items, status, loadMore } = usePaginatedQuery(
    api.inspections.listCompletedPaginated,
    {},
    { initialNumItems: 30 }
  ) as {
    results: CompletedInspection[];
    status: "LoadingFirstPage" | "CanLoadMore" | "LoadingMore" | "Exhausted";
    loadMore: (numItems: number) => void;
  };
  const referenceDate = new Date();
  const todayLabel = referenceDate.toLocaleDateString([], {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  // Admin-only filters fall back to All if the viewer is not an admin.
  const effectiveFilter: HistoryFilter =
    !isAdmin && (activeFilter === "APPROVED" || activeFilter === "NEEDS_APPROVAL") ? "ALL" : activeFilter;
  const normalizedQuery = searchText.trim().toLowerCase();
  const isFiltered = effectiveFilter !== "ALL" || normalizedQuery.length > 0;

  const todayCount = items.filter((item) =>
    isSameLocalDay(item.completedAt ?? item._creationTime, referenceDate)
  ).length;
  const visibleItems = items.filter(
    (item) => matchesFilter(item, effectiveFilter, referenceDate) && matchesSearch(item, normalizedQuery)
  );
  const todayItems = visibleItems.filter((item) =>
    isSameLocalDay(item.completedAt ?? item._creationTime, referenceDate)
  );
  const earlierItems = visibleItems.filter(
    (item) => !isSameLocalDay(item.completedAt ?? item._creationTime, referenceDate)
  );

  async function handleDeleteFromHistory() {
    if (!deleteTarget) {
      return;
    }

    const reason = deleteReason.trim();
    if (reason.length < 10) {
      toast.error("Enter a deletion reason with at least 10 characters");
      return;
    }

    setDeletingInspectionId(deleteTarget._id);
    try {
      await deleteCompletedFromHistory({
        inspectionId: deleteTarget._id as Id<"inspections">,
        reason,
      });
      toast.success("Completed job removed from history");
      setDeleteTarget(null);
      setDeleteReason("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete completed job");
    } finally {
      setDeletingInspectionId(null);
    }
  }

  function requestDelete(item: CompletedInspection) {
    setDeleteTarget(item);
    setDeleteReason("");
  }

  function resetFilters() {
    setSearchText("");
    setActiveFilter("ALL");
  }

  return (
    <div className="animate-fade-in space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <DazzleButterfly interactive mood="idle" size="sm" />
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold sm:text-2xl">Completed Checklists</h1>
            <p className="text-sm text-slate-600">
              Start with today&apos;s finished jobs so admin can review photos quickly.
            </p>
          </div>
        </div>
        {status !== "LoadingFirstPage" ? (
          <div className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border bg-white px-4 py-2.5 text-sm text-slate-600 shadow-2xs sm:block sm:w-auto sm:py-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Today</p>
              <p className="truncate text-xs sm:hidden">Finished on {todayLabel}</p>
            </div>
            <p className="text-2xl font-bold tabular-nums text-slate-900 sm:mt-1">{todayCount}</p>
            <p className="hidden sm:block">Finished on {todayLabel}</p>
          </div>
        ) : null}
      </div>

      {status === "LoadingFirstPage" ? (
        <div className="space-y-3">
          <div className="skeleton h-12 rounded-2xl" />
          <div className="skeleton h-24 rounded-2xl" />
          <div className="skeleton h-24 rounded-2xl" />
        </div>
      ) : items.length === 0 ? (
        <ButterflyEmptyState
          description="Checklists you finish will appear here for review."
          heading="No completed checklists yet"
        />
      ) : (
        <>
          <div className="space-y-3 rounded-2xl border border-border bg-white p-3 shadow-2xs sm:p-4">
            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400"
              />
              <input
                aria-label="Search completed checklists"
                className="input min-h-[48px] min-w-0 max-w-full pl-11"
                onChange={(event) => setSearchText(event.target.value)}
                placeholder="Property or cleaner name"
                type="search"
                value={searchText}
              />
            </div>
            <div
              aria-label="Filter completed checklists"
              className="-mx-1 flex items-center gap-1.5 overflow-x-auto whitespace-nowrap px-1 pb-1 scrollbar-none sm:flex-wrap sm:overflow-visible sm:pb-0"
              role="group"
            >
              {FILTER_OPTIONS.filter((option) => !option.adminOnly || isAdmin).map((option) => {
                const selected = effectiveFilter === option.value;
                return (
                  <button
                    aria-pressed={selected}
                    className={`min-h-[44px] shrink-0 rounded-full border px-3.5 text-xs font-bold transition sm:px-4 sm:text-sm ${
                      selected
                        ? "border-brand-600 bg-brand-700 text-white shadow-sm"
                        : "border-slate-200 bg-white text-slate-700 hover:border-brand-300 hover:text-brand-700"
                    }`}
                    key={option.value}
                    onClick={() => setActiveFilter(option.value)}
                    type="button"
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {visibleItems.length === 0 ? (
            <ButterflyEmptyState
              action={
                <button
                  className="field-button secondary inline-flex min-h-[44px] items-center px-5"
                  onClick={resetFilters}
                  type="button"
                >
                  Clear search and filters
                </button>
              }
              description="Try another property, cleaner name or filter to find the job you need."
              heading="No jobs match this view"
            />
          ) : (
            <>
              {isFiltered ? (
                <p className="text-sm font-semibold text-slate-500">
                  Showing {visibleItems.length} of {items.length} loaded jobs
                </p>
              ) : null}
              <HistorySection
                description="Open any job here to review notes and save the completed photos."
                deletingInspectionId={deletingInspectionId}
                heading="Finished Today"
                isAdmin={isAdmin}
                isBento={isBento}
                items={todayItems}
                onRequestDelete={requestDelete}
                referenceDate={referenceDate}
              />
              <HistorySection
                description="Older completed jobs stay here for follow-up review."
                deletingInspectionId={deletingInspectionId}
                heading="Earlier Jobs"
                isAdmin={isAdmin}
                isBento={isBento}
                items={earlierItems}
                onRequestDelete={requestDelete}
                referenceDate={referenceDate}
              />
            </>
          )}

          {status !== "Exhausted" ? (
            <div className="flex justify-center pt-2">
              <button
                className="field-button secondary min-h-[44px] px-5"
                disabled={status !== "CanLoadMore"}
                onClick={() => loadMore(30)}
                type="button"
              >
                {status === "LoadingMore" ? "Loading More..." : "Load More"}
              </button>
            </div>
          ) : null}
        </>
      )}

      {deleteTarget ? (
        <div
          aria-labelledby="delete-completed-title"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
        >
          <div className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-rose-200 bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl sm:p-5">
            <div className="flex items-start gap-3">
              <div className="shrink-0 rounded-full bg-rose-100 p-2 text-rose-700">
                <AlertTriangle aria-hidden className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-lg font-bold" id="delete-completed-title">
                  Delete Completed Job
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  This removes the completed checklist, linked job, photos, finance record, and cleaner history entry. An admin audit note will remain.
                </p>
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-border bg-slate-50 p-3 text-sm">
              <p className="break-words font-semibold text-slate-900">{deleteTarget.propertyName}</p>
              <p className="break-words text-slate-600">
                {deleteTarget.type} | Cleaner: {formatCleanerLabel(deleteTarget)}
              </p>
            </div>

            <label className="mt-4 block text-sm font-medium text-slate-700">
              Deletion Reason
              <textarea
                className="input mt-1 min-h-28 min-w-0 max-w-full"
                onChange={(event) => setDeleteReason(event.target.value)}
                placeholder="Example: Cancelled due to guest extension"
                value={deleteReason}
              />
            </label>

            <div className="mt-4 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:justify-end">
              <button
                className="field-button ghost min-h-[44px] w-full px-4 sm:w-auto"
                disabled={deletingInspectionId === deleteTarget._id}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteReason("");
                }}
                type="button"
              >
                Keep Job
              </button>
              <button
                className="field-button danger min-h-[44px] w-full px-4 sm:w-auto"
                disabled={deletingInspectionId === deleteTarget._id}
                onClick={() => void handleDeleteFromHistory()}
                type="button"
              >
                {deletingInspectionId === deleteTarget._id ? "Deleting..." : "Delete From History"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
