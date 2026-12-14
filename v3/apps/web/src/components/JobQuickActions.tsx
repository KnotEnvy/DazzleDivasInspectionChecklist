import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound, Navigation } from "lucide-react";
import toast from "react-hot-toast";
import { copyTextToClipboard } from "@/lib/clipboard";
import { ENTRY_CODE_MASK, resolveEntryAccess, type EntryAccess } from "@/lib/entryAccess";
import { getNavigationHref } from "@/lib/mapsNavigation";
import { triggerHaptic } from "@/lib/nativeBridge";

/**
 * 1-tap job actions shared by both worker editions: "Navigate" (Apple Maps on
 * iOS, Google Maps elsewhere) and the quick entry chip (entry method + copy
 * code). Everything here works from cached schedule data — copying never
 * touches the network.
 */

export type QuickActionTone = "edition1" | "edition2";

const COPIED_FEEDBACK_MS = 2_000;
/** A revealed door code hides itself again so it is not left on screen. */
const REVEAL_AUTO_HIDE_MS = 30_000;

const BUTTON_BASE =
  "focus-ring press-tactile inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold transition";

const TONES: Record<
  QuickActionTone,
  { navigate: string; entry: string; copied: string; chip: string; toggle: string }
> = {
  edition1: {
    navigate: "bg-slate-900 px-3 text-white hover:bg-slate-800",
    entry: "bg-amber-50 px-2.5 text-amber-950 ring-1 ring-amber-200 hover:bg-amber-100",
    copied: "bg-emerald-50 px-2.5 text-emerald-800 ring-1 ring-emerald-300",
    chip: "bg-amber-50 px-2.5 text-amber-900 ring-1 ring-amber-200",
    toggle: "bg-amber-50 text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100",
  },
  edition2: {
    navigate: "border border-cyan-200 bg-white px-3 text-cyan-900 hover:bg-accent-100",
    entry: "border border-cyan-200 bg-accent-50 px-2.5 text-slate-950 hover:bg-accent-100",
    copied: "border border-emerald-300 bg-emerald-50 px-2.5 text-emerald-900",
    chip: "border border-cyan-200 bg-accent-50 px-2.5 text-cyan-950",
    toggle: "border border-cyan-200 bg-white text-cyan-900 hover:bg-accent-100",
  },
};

/* ───────────────────────────── Navigate ───────────────────────────── */

export function NavigateLink({
  address,
  propertyName,
  className,
  label = "Navigate",
  iconOnly = false,
  iconClassName = "size-4 shrink-0",
}: {
  address?: string | null;
  propertyName?: string | null;
  className: string;
  label?: string;
  iconOnly?: boolean;
  iconClassName?: string;
}) {
  const href = useMemo(() => getNavigationHref(address), [address]);
  if (!href) return null;
  const destination = propertyName?.trim() || "this stop";
  return (
    <a
      aria-label={iconOnly ? `${label} to ${destination} (opens your maps app)` : undefined}
      className={className}
      href={href}
      onClick={() => triggerHaptic("light")}
      rel="noopener noreferrer"
      target="_blank"
    >
      <Navigation aria-hidden className={iconClassName} />
      {iconOnly ? null : (
        <span>
          {label}
          <span className="sr-only"> to {destination} (opens your maps app)</span>
        </span>
      )}
    </a>
  );
}

/* ───────────────────────────── Entry code ───────────────────────────── */

export function useEntryAccess(entryMethod?: string | null, accessInstructions?: string | null) {
  return useMemo(
    () => resolveEntryAccess({ entryMethod, accessInstructions }),
    [entryMethod, accessInstructions]
  );
}

function useEntryCopy(access: EntryAccess | null) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const copyText = access?.copy?.text ?? null;
  const copyKind = access?.copy?.kind ?? null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  // A different job's details must never keep the previous "Copied" state.
  useEffect(() => {
    setCopied(false);
  }, [copyText]);

  const copy = useCallback(async () => {
    if (!copyText) return false;
    const ok = await copyTextToClipboard(copyText);
    if (!mountedRef.current) return ok;
    if (ok) {
      triggerHaptic("success");
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setCopied(false);
      }, COPIED_FEEDBACK_MS);
    } else {
      triggerHaptic("error");
      toast.error(
        copyKind === "code"
          ? "Couldn't copy — tap the eye to see the code"
          : "Couldn't copy the entry details"
      );
    }
    return ok;
  }, [copyKind, copyText]);

  return { copied, copy };
}

/** Reveal state that resets with the job and hides itself after a short while. */
export function useEntryReveal(resetKey?: string | null) {
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    setRevealed(false);
  }, [resetKey]);

  useEffect(() => {
    if (!revealed) return;
    const id = window.setTimeout(() => setRevealed(false), REVEAL_AUTO_HIDE_MS);
    return () => window.clearTimeout(id);
  }, [revealed]);

  return [revealed, setRevealed] as const;
}

function copyActionLabel(access: EntryAccess, propertyName?: string | null) {
  const what = access.copy?.kind === "code" ? "entry code" : "entry instructions";
  const where = propertyName?.trim() ? ` for ${propertyName.trim()}` : "";
  return `Copy ${what}${where}`;
}

/** Standalone copy button ("Copy code" → "Copied"), for cards that render their own entry layout. */
export function EntryCopyButton({
  access,
  propertyName,
  className,
  copiedClassName,
}: {
  access: EntryAccess | null;
  propertyName?: string | null;
  className: string;
  copiedClassName?: string;
}) {
  const { copied, copy } = useEntryCopy(access);
  if (!access?.copy) return null;
  const label = access.copy.kind === "code" ? "Copy code" : "Copy";
  return (
    <>
      <button
        aria-label={`${label}: ${copyActionLabel(access, propertyName)}`}
        className={copied && copiedClassName ? copiedClassName : className}
        onClick={() => void copy()}
        type="button"
      >
        {copied ? (
          <Check aria-hidden className="size-4 shrink-0" strokeWidth={3} />
        ) : (
          <Copy aria-hidden className="size-4 shrink-0" />
        )}
        <span>{copied ? "Copied" : label}</span>
      </button>
      <span aria-live="polite" className="sr-only" role="status">
        {copied ? (access.copy.kind === "code" ? "Entry code copied" : "Entry instructions copied") : ""}
      </span>
    </>
  );
}

/**
 * Compact entry chip: entry method + masked code, tap to copy, eye to show.
 * `revealed` / `onRevealedChange` let a parent mirror the reveal state (for
 * example to unmask the same code inside the full instructions).
 */
export function EntryCodeControl({
  access,
  propertyName,
  tone,
  className = "",
  resetKey,
  revealed: revealedProp,
  onRevealedChange,
}: {
  access: EntryAccess | null;
  propertyName?: string | null;
  tone: QuickActionTone;
  className?: string;
  resetKey?: string | null;
  revealed?: boolean;
  onRevealedChange?: (revealed: boolean) => void;
}) {
  const [ownRevealed, setOwnRevealed] = useEntryReveal(resetKey);
  const { copied, copy } = useEntryCopy(access);
  if (!access) return null;

  const styles = TONES[tone];
  const controlled = revealedProp !== undefined;
  const revealed = controlled ? revealedProp : ownRevealed;
  const setRevealed = (next: boolean) => {
    if (!controlled) setOwnRevealed(next);
    onRevealedChange?.(next);
  };
  const methodLabel = access.method ?? (access.code ? "Entry code" : "Entry info");

  if (!access.copy) {
    return (
      <span
        className={`inline-flex min-h-11 min-w-0 items-center gap-1.5 rounded-xl text-xs font-extrabold ${styles.chip} ${className}`}
      >
        <KeyRound aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 truncate">
          <span className="sr-only">Entry method: </span>
          {methodLabel}
        </span>
      </span>
    );
  }

  const showToggle = access.code !== null || (controlled && access.codes.length > 0);

  return (
    <div className={`flex min-w-0 items-stretch gap-1.5 ${className}`}>
      <button
        aria-label={`${methodLabel}: ${copyActionLabel(access, propertyName)}`}
        className={`${BUTTON_BASE} flex-1 justify-start ${copied ? styles.copied : styles.entry}`}
        onClick={() => void copy()}
        type="button"
      >
        {copied ? (
          <Check aria-hidden className="size-4 shrink-0" strokeWidth={3} />
        ) : (
          <KeyRound aria-hidden className="size-4 shrink-0" />
        )}
        <span className="min-w-0 flex-1 truncate text-left">{copied ? "Copied" : methodLabel}</span>
        {!copied && access.code ? (
          <span className="shrink-0 font-mono text-[13px] tabular-nums tracking-[0.14em]">
            {revealed ? access.code : ENTRY_CODE_MASK}
          </span>
        ) : null}
        {!copied ? (
          <span className="inline-flex shrink-0 items-center gap-1 opacity-80">
            <Copy aria-hidden className="size-3.5 shrink-0" />
            {access.code ? null : <span>Copy info</span>}
          </span>
        ) : null}
      </button>
      {showToggle ? (
        <button
          aria-label={revealed ? "Hide entry code" : "Show entry code"}
          aria-pressed={revealed}
          className={`focus-ring press-tactile inline-flex size-11 shrink-0 items-center justify-center rounded-xl transition ${styles.toggle}`}
          onClick={() => setRevealed(!revealed)}
          type="button"
        >
          {revealed ? <EyeOff aria-hidden className="size-4" /> : <Eye aria-hidden className="size-4" />}
        </button>
      ) : null}
      <span aria-live="polite" className="sr-only" role="status">
        {copied ? (access.copy.kind === "code" ? "Entry code copied" : "Entry instructions copied") : ""}
      </span>
    </div>
  );
}

/* ───────────────────────────── Row for job cards ───────────────────────────── */

export function JobQuickActions({
  address,
  propertyName,
  entryMethod,
  accessInstructions,
  tone,
  className = "",
  resetKey,
}: {
  address?: string | null;
  propertyName?: string | null;
  entryMethod?: string | null;
  accessInstructions?: string | null;
  tone: QuickActionTone;
  className?: string;
  /** Usually the job id: re-masks the code when the card shows a different job. */
  resetKey?: string | null;
}) {
  const access = useEntryAccess(entryMethod, accessInstructions);
  const hasAddress = useMemo(() => getNavigationHref(address) !== null, [address]);
  if (!hasAddress && !access) return null;

  return (
    <div className={`flex min-w-0 flex-wrap items-stretch gap-1.5 ${className}`}>
      <NavigateLink
        address={address}
        className={`${BUTTON_BASE} flex-1 basis-24 ${TONES[tone].navigate}`}
        propertyName={propertyName}
      />
      <EntryCodeControl
        access={access}
        className="flex-[3] basis-[11.5rem]"
        propertyName={propertyName}
        resetKey={resetKey}
        tone={tone}
      />
    </div>
  );
}
