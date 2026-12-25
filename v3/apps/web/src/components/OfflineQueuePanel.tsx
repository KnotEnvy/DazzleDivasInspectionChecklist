import { useState, type ReactNode } from "react";
import toast from "react-hot-toast";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Smartphone,
} from "lucide-react";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { useOfflineSync } from "@/app/OfflineSyncProvider";
import { EmptyState } from "@/components/EmptyState";
import {
  clearResolvedOutboxItems,
  discardOutboxItem,
  getDiscardedDependentOutboxItemCount,
  retryOutboxItem,
  type OutboxItem,
  type OutboxItemStatus,
} from "@/lib/offlineOutbox";
import {
  MAX_AUTO_RETRY_ATTEMPTS,
  getOutboxReviewHref,
  getReplayConflictPolicy,
} from "@/lib/offlineReplay";

type OfflineQueuePanelProps = {
  title: string;
  description: string;
  items: OutboxItem[];
  maxItems?: number;
};

/**
 * Crew-facing sync states. Cleaners only need three ideas: the work is safe on this phone,
 * it is being sent right now, or a person needs to look at it. FAILED is a retryable network
 * hiccup, so it reads as "saved on this phone" rather than as an error.
 */
type CrewSyncState = "saved" | "syncing" | "attention" | "sent";

function crewSyncState(status: OutboxItemStatus): CrewSyncState {
  switch (status) {
    case "QUEUED":
    case "FAILED":
      return "saved";
    case "PROCESSING":
      return "syncing";
    case "CONFLICT":
      return "attention";
    case "SYNCED":
      return "sent";
  }
}

const CREW_STATE_STYLE: Record<CrewSyncState, { label: string; tone: string; icon: ReactNode }> = {
  saved: {
    label: "Saved on this phone",
    tone: "border-sky-200 bg-sky-50 text-sky-800",
    icon: <Smartphone aria-hidden className="h-3.5 w-3.5" />,
  },
  syncing: {
    label: "Syncing now",
    tone: "border-brand-200 bg-brand-50 text-brand-800",
    icon: <RefreshCw aria-hidden className="h-3.5 w-3.5 motion-safe:animate-spin" />,
  },
  attention: {
    label: "Needs attention",
    tone: "border-rose-300 bg-rose-50 text-rose-800",
    icon: <AlertTriangle aria-hidden className="h-3.5 w-3.5" />,
  },
  sent: {
    label: "Sent",
    tone: "border-emerald-200 bg-emerald-50 text-emerald-800",
    icon: <CheckCircle2 aria-hidden className="h-3.5 w-3.5" />,
  },
};

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function formatStatusWord(status: string) {
  return status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, " ");
}

/** What the cleaner did, in their words (no "queued", "replay" or status codes). */
function describeWork(item: OutboxItem) {
  switch (item.type) {
    case "CREATE_INSPECTION":
      return "Started a checklist";
    case "SET_TASK_COMPLETED":
      return item.payload.completed ? "Checked off a task" : "Unchecked a task";
    case "SET_TASK_ISSUE":
      return item.payload.hasIssue ? "Flagged a problem on a task" : "Cleared a problem flag";
    case "UPDATE_ROOM_NOTES":
      return "Room notes";
    case "UPLOAD_PHOTO":
      return "Photo";
    case "REMOVE_PHOTO":
      return "Removed a photo";
    case "COMPLETE_ROOM":
      return "Finished a room";
    case "COMPLETE_INSPECTION":
      return "Finished the checklist";
    case "UPDATE_MY_JOB_STATUS":
      return `Changed job to ${formatStatusWord(item.payload.status)}`;
  }
}

function describeWaiting(item: OutboxItem, isOnline: boolean) {
  if (item.status === "FAILED") {
    if (!isOnline) {
      return "Couldn't send yet. It's safe here and will send by itself when you're back online.";
    }
    // Auto-sync never gives up on a retryable item; after the quick retries it
    // keeps trying about once a minute.
    return item.attempts > MAX_AUTO_RETRY_ATTEMPTS
      ? "Weak signal. It's safe here and keeps retrying about once a minute. Tap Send now to try right away."
      : "Couldn't send yet. It's safe here and will try again automatically.";
  }
  return isOnline
    ? "Waiting its turn to send."
    : "No signal right now. It will send by itself when you're back online.";
}

/** Plain-language help for a conflict; the technical policy text stays with the office/support view. */
function describeAttention(item: OutboxItem, summary: string) {
  if (item.type === "UPLOAD_PHOTO" && summary.includes("can no longer be read")) {
    return "This photo can't be read from this phone anymore. Retake it in the checklist, then remove this one.";
  }
  if (item.type === "UPLOAD_PHOTO" && summary.includes("different account")) {
    return "This photo was taken while someone else was signed in. Sign in as that person to send it, or ask the office.";
  }
  if (item.type === "CREATE_INSPECTION" || item.type === "UPDATE_MY_JOB_STATUS") {
    return "The job changed while you were offline. Open your schedule and check the job before doing this again.";
  }
  return "The checklist changed while you were offline. Open it, check the room, then tap Try again to keep your work.";
}

export function OfflineQueuePanel({
  title,
  description,
  items,
  maxItems = 5,
}: OfflineQueuePanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [confirmDiscardId, setConfirmDiscardId] = useState<string | null>(null);
  const isOnline = useNetworkStatus();
  const { syncing, flushNow } = useOfflineSync();
  // Items that need a person float to the top so they are never hidden below `maxItems`.
  const visibleItems = items
    .slice()
    .sort(
      (left, right) =>
        Number(right.status === "CONFLICT") - Number(left.status === "CONFLICT") ||
        right.createdAt - left.createdAt
    )
    .slice(0, maxItems);
  const savedCount = items.filter((item) => crewSyncState(item.status) === "saved").length;
  const syncingCount = items.filter((item) => item.status === "PROCESSING").length;
  const attentionCount = items.filter((item) => item.status === "CONFLICT").length;
  const sentCount = items.filter((item) => item.status === "SYNCED").length;
  const unsentCount = savedCount + syncingCount;
  const isSending = syncing || syncingCount > 0;

  const headline: { state: CrewSyncState; text: string } | null =
    attentionCount > 0
      ? {
          state: "attention",
          text: `${plural(attentionCount, "item")} ${attentionCount === 1 ? "needs" : "need"} you. Your other work is safe.`,
        }
      : isSending
        ? { state: "syncing", text: "Sending your work now. Keep the app open if you can." }
        : savedCount > 0
          ? {
              state: "saved",
              text: isOnline
                ? `${plural(savedCount, "item")} saved on this phone, waiting to send.`
                : `No signal. ${plural(savedCount, "item")} saved on this phone. ${savedCount === 1 ? "It" : "They"} will send when you're back online.`,
            }
          : sentCount > 0
            ? { state: "sent", text: "Everything is sent." }
            : null;

  async function handleSyncNow() {
    if (!isOnline) {
      toast.error("No signal yet. Your work is saved on this phone.");
      return;
    }

    const toastId = toast.loading(`Sending ${plural(unsentCount || savedCount, "item")}…`);
    try {
      const result = await flushNow();

      if (result.conflicts > 0) {
        toast.error(
          `${result.synced > 0 ? `Sent ${plural(result.synced, "item")}. ` : ""}${plural(result.conflicts, "item")} ${result.conflicts === 1 ? "needs" : "need"} your attention`,
          { id: toastId }
        );
      } else if (result.failed > 0) {
        toast.error(
          result.synced > 0
            ? `Sent ${plural(result.synced, "item")}. Weak signal — the rest is saved and will keep retrying.`
            : "Signal dropped. Your work is still saved on this phone and will keep retrying.",
          { id: toastId }
        );
      } else if (result.synced > 0) {
        toast.success(`Sent ${plural(result.synced, "item")}`, { id: toastId });
      } else if (result.heldCompletions > 0) {
        toast("Rooms will finish as soon as their photos are sent", { id: toastId });
      } else {
        toast("Nothing waiting to send", { id: toastId });
      }
    } catch {
      toast.error("Couldn't send right now. Your work is still saved on this phone.", { id: toastId });
    }
  }

  async function handleClearResolved() {
    await clearResolvedOutboxItems();
    toast.success("Cleared sent items from this list");
  }

  async function handleRetryConflict(item: OutboxItem) {
    const policy = getReplayConflictPolicy(item);

    if (!policy.canRetry) {
      toast.error("Open your schedule and check the job first");
      return;
    }

    if (!isOnline) {
      toast.error("Reconnect to try again. Your work is still saved on this phone.");
      return;
    }

    await retryOutboxItem(item.id);
    const result = await flushNow();

    if (result.synced > 0) {
      toast.success("Sent");
      return;
    }

    if (result.conflicts > 0) {
      toast.error("Still needs attention. Ask the office if you're not sure.");
      return;
    }

    if (result.failed > 0) {
      toast.error("Signal dropped. It's saved and will try again.");
      return;
    }

    toast("Saved. It will send on the next try.");
  }

  async function handleDiscardConflict(item: OutboxItem) {
    // Removing a capture deletes the only copy, so it takes a second, deliberate tap.
    if (confirmDiscardId !== item.id) {
      setConfirmDiscardId(item.id);
      return;
    }
    setConfirmDiscardId(null);
    const dependentDiscardCount = getDiscardedDependentOutboxItemCount(items, item.id);
    await discardOutboxItem(item.id);
    toast.success(
      dependentDiscardCount > 0
        ? `Removed from this phone, along with ${plural(dependentDiscardCount, "step")} that depended on it`
        : "Removed from this phone"
    );
  }

  return (
    <section className="rounded-2xl border border-border bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold">{title}</h2>
          <p className="text-sm text-slate-600">{description}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className="field-button secondary px-4"
            disabled={!isOnline || isSending || savedCount === 0}
            onClick={() => void handleSyncNow()}
            type="button"
          >
            {isSending ? "Sending..." : "Send now"}
          </button>
          {sentCount > 0 ? (
            <button
              className="field-button secondary px-4"
              onClick={() => void handleClearResolved()}
              type="button"
            >
              Clear sent
            </button>
          ) : null}
          <button
            className="field-button ghost px-2"
            onClick={() => setCollapsed(!collapsed)}
            type="button"
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Show sync details" : "Hide sync details"}
          >
            {collapsed ? <ChevronDown className="h-5 w-5" /> : <ChevronUp className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {headline ? (
        <p
          aria-live="polite"
          className={`mt-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-sm font-semibold ${CREW_STATE_STYLE[headline.state].tone}`}
          role="status"
        >
          <span className="mt-0.5 shrink-0">{CREW_STATE_STYLE[headline.state].icon}</span>
          <span>{headline.text}</span>
        </p>
      ) : null}

      {!collapsed && (
        <>
          <ul aria-label="Sync summary" className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
            {(
              [
                ["saved", savedCount],
                ["syncing", syncingCount],
                ["attention", attentionCount],
                ["sent", sentCount],
              ] as const
            ).map(([state, count]) => (
              <li
                key={state}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 ${CREW_STATE_STYLE[state].tone} ${
                  count === 0 ? "opacity-60" : ""
                }`}
              >
                {CREW_STATE_STYLE[state].icon}
                {CREW_STATE_STYLE[state].label}: {count}
              </li>
            ))}
          </ul>

          {visibleItems.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                icon={<CheckCircle2 className="h-7 w-7" />}
                heading="Nothing waiting"
                description="If you lose signal, your work is saved on this phone and shows up here until it's sent."
              />
            </div>
          ) : (
            <ul className="mt-4 space-y-3">
              {visibleItems.map((item) => {
                const state = crewSyncState(item.status);
                const style = CREW_STATE_STYLE[state];
                const conflictPolicy =
                  item.status === "CONFLICT" ? getReplayConflictPolicy(item) : null;
                const dependentDiscardCount =
                  item.status === "CONFLICT"
                    ? getDiscardedDependentOutboxItemCount(items, item.id)
                    : 0;
                const isConfirmingDiscard = confirmDiscardId === item.id;

                return (
                  <li
                    key={item.id}
                    className={`rounded-2xl border p-3 ${
                      state === "attention" ? "border-rose-200 bg-rose-50/40" : "border-border bg-slate-50"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="break-words font-semibold">
                          {describeWork(item)}
                          {item.type === "UPLOAD_PHOTO" ? (
                            <span className="font-normal text-slate-500"> · {item.payload.fileName}</span>
                          ) : null}
                        </p>
                        <p className="text-xs text-slate-500">
                          {new Date(item.createdAt).toLocaleString([], {
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </p>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${style.tone}`}
                      >
                        {style.icon}
                        {style.label}
                      </span>
                    </div>

                    {state === "saved" ? (
                      <p className="mt-2 text-sm text-slate-600">{describeWaiting(item, isOnline)}</p>
                    ) : null}

                    {conflictPolicy ? (
                      <div className="mt-2 space-y-2">
                        <p className="text-sm text-rose-900">
                          {describeAttention(item, conflictPolicy.summary)}
                        </p>
                        {dependentDiscardCount > 0 ? (
                          <p className="text-sm text-amber-800">
                            Removing this also removes {plural(dependentDiscardCount, "later step")} that
                            depended on it.
                          </p>
                        ) : null}
                        {item.lastError ? (
                          <details className="text-xs text-slate-500">
                            <summary className="cursor-pointer select-none">Details for the office</summary>
                            <p className="mt-1 break-words">{item.lastError}</p>
                          </details>
                        ) : null}
                        <div className="flex flex-wrap gap-2 pt-1">
                          <Link className="field-button secondary px-3" to={getOutboxReviewHref(item)}>
                            {item.type === "CREATE_INSPECTION" || item.type === "UPDATE_MY_JOB_STATUS"
                              ? "Open my schedule"
                              : "Open checklist"}
                          </Link>
                          {conflictPolicy.canRetry ? (
                            <button
                              className="field-button secondary px-3"
                              disabled={!isOnline || syncing}
                              onClick={() => void handleRetryConflict(item)}
                              type="button"
                            >
                              Try again
                            </button>
                          ) : null}
                          <button
                            className="field-button danger px-3"
                            onClick={() => void handleDiscardConflict(item)}
                            onBlur={() => {
                              if (isConfirmingDiscard) {
                                setConfirmDiscardId(null);
                              }
                            }}
                            type="button"
                          >
                            {isConfirmingDiscard ? "Tap again to remove" : "Remove from phone"}
                          </button>
                        </div>
                        {isConfirmingDiscard ? (
                          <p className="text-xs font-semibold text-rose-800" role="alert">
                            {item.type === "UPLOAD_PHOTO"
                              ? "This deletes the only copy of this photo. It can't be undone."
                              : "This can't be undone."}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {items.length > visibleItems.length ? (
            <p className="mt-3 text-xs text-slate-500">
              Showing the latest {visibleItems.length} of {items.length}.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
