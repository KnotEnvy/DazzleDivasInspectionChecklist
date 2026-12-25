import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { Copy, ExternalLink, Link2, Share2, TriangleAlert } from "lucide-react";
import toast from "react-hot-toast";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { isNativeApp, shareLink, triggerHaptic } from "@/lib/nativeBridge";
import {
  buildProofReportUrl,
  copyLinkToClipboard,
  resolveProofReportOrigin,
} from "@/lib/proofReportLink";

type ExpiryOption = "7d" | "30d" | "never";

type ShareState = {
  share: { token: string; createdAt: number; expiresAt: number | null } | null;
  publicWebOrigin: string | null;
};

const EXPIRY_OPTIONS: Array<{ value: ExpiryOption; label: string }> = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "never", label: "No expiry" },
];

function formatExpiry(expiresAt: number | null) {
  if (expiresAt === null) {
    return "Never expires";
  }
  return `Expires ${new Date(expiresAt).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  })}`;
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * Admin control for the public "Completion & Photo Report" link of one completed
 * checklist: create on first Copy or Share, change expiry, and turn the link off.
 */
export function ProofReportSharePanel({
  inspectionId,
  propertyName,
}: {
  inspectionId: Id<"inspections">;
  propertyName: string;
}) {
  const isOnline = useNetworkStatus();
  const shareState = useQuery(api.proofReports.getShareState, { inspectionId }) as
    | ShareState
    | undefined;
  const createShare = useMutation(api.proofReports.createShare);
  const setShareExpiry = useMutation(api.proofReports.setShareExpiry);
  const revokeShare = useMutation(api.proofReports.revokeShare);

  const [newLinkExpiry, setNewLinkExpiry] = useState<ExpiryOption>("30d");
  const [busy, setBusy] = useState<"copy" | "share" | "expiry" | "revoke" | null>(null);
  const [confirmingRevoke, setConfirmingRevoke] = useState(false);

  const origin = resolveProofReportOrigin({
    locationOrigin: typeof window === "undefined" ? null : window.location.origin,
    isNative: isNativeApp(),
    configuredWebUrl: import.meta.env.VITE_PUBLIC_WEB_URL as string | undefined,
    serverWebOrigin: shareState?.publicWebOrigin,
  });
  const share = shareState?.share ?? null;
  const shareUrl = share && origin ? buildProofReportUrl(origin, share.token) : null;
  const disabled = busy !== null || shareState === undefined || !origin;

  /** Returns the live link, creating it first when this checklist has none. */
  async function ensureShareUrl() {
    if (!origin) {
      throw new Error("The public web address is not configured");
    }
    if (share) {
      return buildProofReportUrl(origin, share.token);
    }

    const created = (await createShare({ inspectionId, expiry: newLinkExpiry })) as ShareState;
    if (!created.share) {
      throw new Error("Could not create the share link");
    }
    return buildProofReportUrl(origin, created.share.token);
  }

  async function handleCopy() {
    setBusy("copy");
    // Start the copy inside the tap: the link may still be on its way.
    const pendingUrl = ensureShareUrl();
    const copied = await copyLinkToClipboard(pendingUrl);

    try {
      await pendingUrl;
      if (copied) {
        triggerHaptic("success");
        toast.success("Report link copied");
      } else {
        toast.error("Couldn't copy. Press and hold the link to copy it.");
      }
    } catch (error) {
      triggerHaptic("error");
      toast.error(errorMessage(error, "Could not create the share link"));
    } finally {
      setBusy(null);
    }
  }

  async function handleShare() {
    setBusy("share");

    try {
      const url = await ensureShareUrl();
      const result = await shareLink({
        url,
        title: `${propertyName} completion report`,
        text: `Completion & photo report for ${propertyName}`,
      });

      if (result === "shared") {
        triggerHaptic("success");
      } else if (result === "unavailable") {
        if (await copyLinkToClipboard(url)) {
          triggerHaptic("success");
          toast.success("Sharing isn't available here, so the link was copied");
        } else {
          toast.error("Couldn't open sharing. Press and hold the link to copy it.");
        }
      }
    } catch (error) {
      triggerHaptic("error");
      toast.error(errorMessage(error, "Could not share the report link"));
    } finally {
      setBusy(null);
    }
  }

  async function handleChangeExpiry(expiry: ExpiryOption) {
    setBusy("expiry");

    try {
      await setShareExpiry({ inspectionId, expiry });
      triggerHaptic("selection");
      toast.success(expiry === "never" ? "Link no longer expires" : "Link expiry updated");
    } catch (error) {
      toast.error(errorMessage(error, "Could not update the link expiry"));
    } finally {
      setBusy(null);
    }
  }

  async function handleRevoke() {
    setBusy("revoke");

    try {
      await revokeShare({ inspectionId });
      triggerHaptic("warning");
      toast.success("Report link turned off");
      setConfirmingRevoke(false);
    } catch (error) {
      toast.error(errorMessage(error, "Could not turn off the link"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-3 rounded-2xl border border-cyan-100 bg-cyan-50/45 p-3.5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1">
          <p className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-cyan-800">
            <Link2 className="h-3.5 w-3.5 shrink-0" />
            Client Proof Report
          </p>
          <p className="mt-0.5 text-xs text-slate-600">
            A read-only page for the client with the completion time, room photos, and flagged
            issues as the cleaner wrote them. Pay, pricing, staff names, notes, and access details
            are never included.
          </p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center lg:shrink-0">
          <button
            className="field-button primary inline-flex items-center justify-center gap-2 px-4 text-xs sm:text-sm"
            disabled={disabled}
            onClick={() => void handleCopy()}
            type="button"
          >
            <Copy className="h-4 w-4 shrink-0" />
            {busy === "copy" ? "Copying..." : "Copy Link"}
          </button>
          <button
            className="field-button secondary inline-flex items-center justify-center gap-2 px-4 text-xs sm:text-sm"
            disabled={disabled}
            onClick={() => void handleShare()}
            type="button"
          >
            <Share2 className="h-4 w-4 shrink-0" />
            {busy === "share" ? "Opening..." : "Share"}
          </button>
        </div>
      </div>

      {shareState === undefined ? (
        isOnline ? (
          <div className="skeleton mt-3 h-11 rounded-xl" />
        ) : (
          <p className="mt-3 text-xs font-semibold text-slate-600">
            Connect to the internet to create or manage the client link.
          </p>
        )
      ) : !origin ? (
        <p className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          The app doesn&apos;t know its public web address yet, so it can&apos;t build a link.
          Create the link from the website instead.
        </p>
      ) : share && shareUrl ? (
        <div className="mt-3 space-y-2.5">
          <div className="flex items-stretch gap-2">
            <input
              aria-label="Client proof report link"
              className="input min-w-0 flex-1 font-mono text-xs"
              onFocus={(event) => event.currentTarget.select()}
              readOnly
              value={shareUrl}
            />
            <a
              aria-label="Open the client report in a new tab"
              className="field-button secondary inline-flex shrink-0 items-center justify-center gap-1.5 px-3 text-xs"
              href={shareUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              <ExternalLink className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">Preview</span>
            </a>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700">
              <span>{formatExpiry(share.expiresAt)}</span>
              <select
                aria-label="Change when the link expires"
                className="input w-auto py-1.5 text-xs"
                disabled={busy !== null}
                onChange={(event) => {
                  if (event.target.value) {
                    void handleChangeExpiry(event.target.value as ExpiryOption);
                  }
                }}
                value=""
              >
                <option value="">Change...</option>
                <option value="7d">7 days from today</option>
                <option value="30d">30 days from today</option>
                <option value="never">Never expire</option>
              </select>
            </label>

            {confirmingRevoke ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-rose-900">
                  Anyone with this link loses access.
                </span>
                <button
                  className="field-button danger px-3.5 text-xs"
                  disabled={busy !== null}
                  onClick={() => void handleRevoke()}
                  type="button"
                >
                  {busy === "revoke" ? "Turning Off..." : "Turn Off Link"}
                </button>
                <button
                  className="field-button secondary px-3.5 text-xs"
                  disabled={busy !== null}
                  onClick={() => setConfirmingRevoke(false)}
                  type="button"
                >
                  Keep
                </button>
              </div>
            ) : (
              <button
                className="field-button ghost px-3.5 text-xs text-rose-700"
                disabled={busy !== null}
                onClick={() => setConfirmingRevoke(true)}
                type="button"
              >
                Turn Off Link
              </button>
            )}
          </div>
        </div>
      ) : (
        <label className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700">
          <span>No link yet. Copy or share to create one. Expires after</span>
          <select
            aria-label="When the new link expires"
            className="input w-auto py-1.5 text-xs"
            disabled={busy !== null}
            onChange={(event) => setNewLinkExpiry(event.target.value as ExpiryOption)}
            value={newLinkExpiry}
          >
            {EXPIRY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
