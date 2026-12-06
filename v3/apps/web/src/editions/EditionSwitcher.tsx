import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Check, Info, Keyboard, LayoutGrid, Rows3, X, type LucideIcon } from "lucide-react";
import {
  EDITIONS,
  getRouteModeCopy,
  useEdition,
  type EditionId,
} from "@/editions/EditionContext";
import { useClickOutside } from "@/hooks/useClickOutside";
import { DazzleButterfly } from "@/components/DazzleButterfly";

const MODE_ICONS: Record<EditionId, LucideIcon> = {
  "edition-2": LayoutGrid,
  "edition-1": Rows3,
};

const MODE_SHORTCUTS: Record<EditionId, string> = {
  "edition-2": "Alt+2",
  "edition-1": "Alt+1",
};

/** Mini schematic so each compare card shows the shape of the layout, not just words. */
function ModeSchematic({ id, active }: { id: EditionId; active: boolean }) {
  const tile = active ? "bg-brand-300/80" : "bg-slate-200";
  const strong = active ? "bg-brand-500" : "bg-slate-300";
  if (id === "edition-2") {
    return (
      <div aria-hidden className="grid h-14 w-full grid-cols-[1.4fr_1fr] gap-1 rounded-xl bg-white p-1.5 ring-1 ring-slate-200">
        <div className="grid grid-cols-3 gap-1">
          <span className={`rounded-sm ${strong}`} />
          <span className={`rounded-sm ${tile}`} />
          <span className={`rounded-sm ${tile}`} />
          <span className={`rounded-sm ${tile}`} />
          <span className={`rounded-sm ${strong}`} />
          <span className={`rounded-sm ${tile}`} />
        </div>
        <span className={`rounded-md ${tile}`} />
      </div>
    );
  }
  return (
    <div aria-hidden className="flex h-14 w-full flex-col gap-1 rounded-xl bg-white p-1.5 ring-1 ring-slate-200">
      <span className={`h-5 rounded-md ${strong}`} />
      <span className={`h-2 rounded-sm ${tile}`} />
      <span className={`h-2 w-2/3 rounded-sm ${tile}`} />
    </div>
  );
}

export function EditionSwitcher({ isAdmin = false }: { isAdmin?: boolean }) {
  const { edition, setEdition } = useEdition();
  const location = useLocation();
  const routeCopy = getRouteModeCopy(location.pathname, isAdmin);
  const activeRouteMode = routeCopy.modes[edition];
  const [infoOpen, setInfoOpen] = useState(false);
  const [switchPulse, setSwitchPulse] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const closeInfo = useCallback(() => setInfoOpen(false), []);
  useClickOutside(containerRef, closeInfo);

  useEffect(() => {
    if (!infoOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setInfoOpen(false);
    }
    document.addEventListener("keydown", onKey);
    closeButtonRef.current?.focus({ preventScroll: true });
    return () => document.removeEventListener("keydown", onKey);
  }, [infoOpen]);

  function handleSelect(next: EditionId) {
    if (next !== edition) {
      setSwitchPulse((count) => count + 1);
    }
    setEdition(next);
  }

  return (
    <div ref={containerRef} className="relative">
      <div
        aria-label="Workspace experience"
        className="flex min-w-0 flex-nowrap items-center justify-between gap-2 rounded-2xl border border-slate-200/90 bg-white/90 py-1 pl-2 pr-1 shadow-[0_6px_20px_-14px_rgba(15,23,42,0.35)] backdrop-blur sm:px-2.5 sm:py-1.5"
        role="region"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
          <DazzleButterfly
            celebrateKey={switchPulse}
            interactive
            label="Dazzle Butterfly"
            mood="idle"
            size="xs"
          />
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-500 sm:tracking-[0.18em]">
                <span className="hidden min-[380px]:inline">Layout </span>Mode
              </span>
              <span className="hidden truncate text-xs font-bold text-slate-900 sm:inline">
                · {routeCopy.area}: {activeRouteMode.name}
              </span>
            </div>
            <p className="hidden truncate text-[11px] font-medium text-slate-500 lg:block">
              {activeRouteMode.detail}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <div
            aria-label="Choose layout mode"
            className="inline-flex items-center gap-0.5 rounded-xl bg-slate-100/90 p-0.5 ring-1 ring-slate-200"
            role="radiogroup"
          >
            {EDITIONS.map((item) => {
              const active = item.id === edition;
              const Icon = MODE_ICONS[item.id];
              return (
                <button
                  key={item.id}
                  aria-checked={active}
                  aria-label={`${item.shortLabel}: ${routeCopy.modes[item.id].name}`}
                  className={`press-tactile focus-ring inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] px-3 py-1 text-xs font-extrabold sm:min-h-[36px] sm:px-2.5 transition-all ${
                    active
                      ? "bg-white text-brand-800 shadow-[0_2px_8px_-2px_rgba(190,24,93,0.35)] ring-1 ring-brand-200"
                      : "text-slate-600 hover:bg-white/70 hover:text-slate-900"
                  }`}
                  onClick={() => handleSelect(item.id)}
                  role="radio"
                  title={`${item.shortLabel} (${MODE_SHORTCUTS[item.id]})`}
                  type="button"
                >
                  <Icon aria-hidden className={`h-3.5 w-3.5 ${active ? "text-brand-600" : ""}`} />
                  <span className="hidden sm:inline">{item.shortLabel}</span>
                  <span className="sm:hidden">{item.id === "edition-2" ? "Bento" : "Focus"}</span>
                </button>
              );
            })}
          </div>

          <button
            aria-expanded={infoOpen}
            aria-label="Compare layout modes"
            className={`icon-button h-11 w-11 shrink-0 sm:h-[36px] sm:w-[36px] ${
              infoOpen ? "border-brand-300 bg-brand-50 text-brand-700" : ""
            }`}
            onClick={() => setInfoOpen((open) => !open)}
            title="Compare layout modes"
            type="button"
          >
            <Info aria-hidden className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {infoOpen ? (
        <>
        {/* Phones: dim the page behind the sheet; tapping it closes the comparison. */}
        <div
          aria-hidden
          className="scrim animate-fade-in fixed inset-0 z-50 sm:hidden"
          onClick={closeInfo}
        />
        <div
          aria-label="Layout mode comparison"
          className="animate-dropdown-in fixed inset-x-3 top-24 z-50 max-h-[min(80dvh,calc(100dvh-7rem))] overflow-y-auto overscroll-contain rounded-3xl border border-slate-200 bg-white p-4 shadow-[0_24px_60px_-20px_rgba(15,23,42,0.35)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+0.5rem)] sm:max-h-[80dvh] sm:w-[34rem] sm:max-w-full"
          role="dialog"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <DazzleButterfly celebrateKey={switchPulse} mood="guiding" size="sm" />
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-brand-700">
                  {routeCopy.area} · Layout Mode
                </p>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Same live data, two ways to work
                </h2>
              </div>
            </div>
            <button
              ref={closeButtonRef}
              aria-label="Close layout comparison"
              className="icon-button h-11 w-11 shrink-0 sm:h-9 sm:w-9"
              onClick={closeInfo}
              type="button"
            >
              <X aria-hidden className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {EDITIONS.map((item) => {
              const active = item.id === edition;
              const Icon = MODE_ICONS[item.id];
              const routeMode = routeCopy.modes[item.id];
              return (
                <button
                  key={item.id}
                  aria-pressed={active}
                  className={`press-tactile focus-ring flex w-full flex-col gap-2 rounded-2xl border p-3 text-left transition-all ${
                    active
                      ? "border-brand-400 bg-brand-50/70 ring-2 ring-brand-200"
                      : "border-slate-200 bg-slate-50/60 hover:border-brand-300 hover:bg-white"
                  }`}
                  onClick={() => {
                    handleSelect(item.id);
                    setInfoOpen(false);
                  }}
                  type="button"
                >
                  <ModeSchematic active={active} id={item.id} />
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-display text-sm font-bold text-slate-900">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br ${item.accentTone} text-white`}
                      >
                        <Icon aria-hidden className="h-3.5 w-3.5" />
                      </span>
                      {item.shortLabel}
                    </span>
                    {active ? (
                      <span className="pill-badge solid">
                        <Check aria-hidden className="h-3 w-3" /> Active
                      </span>
                    ) : (
                      <span className="pill-badge neutral">{MODE_SHORTCUTS[item.id]}</span>
                    )}
                  </div>
                  <p className="text-xs font-bold text-brand-800">
                    Here: {routeMode.name}
                  </p>
                  <p className="text-xs leading-relaxed text-slate-600">{routeMode.detail}.</p>
                  <p className="text-[11px] leading-relaxed text-slate-500">
                    {isAdmin ? item.adminSummary : item.workerSummary}
                  </p>
                </button>
              );
            })}
          </div>
          <p className="mt-3 flex items-start gap-1.5 text-[11px] font-medium leading-relaxed text-slate-500">
            <Keyboard aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Both modes share live data and offline sync.
              <span className="hidden sm:inline">
                {" "}Switch anytime with{" "}
                <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-bold text-slate-700">Alt+2</kbd>
                {" "}or{" "}
                <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-bold text-slate-700">Alt+1</kbd>
              </span>
            </span>
          </p>
        </div>
        </>
      ) : null}
    </div>
  );
}
