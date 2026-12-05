import { useCallback, useEffect, useRef, useState } from "react";
import { Layers, Sparkles, X } from "lucide-react";
import { EDITIONS, useEdition, type EditionId } from "@/editions/EditionContext";
import { useClickOutside } from "@/hooks/useClickOutside";
import { DazzleButterfly } from "@/components/DazzleButterfly";

export function EditionSwitcher({ isAdmin = false }: { isAdmin?: boolean }) {
  const { edition, editionMeta, setEdition } = useEdition();
  const [infoOpen, setInfoOpen] = useState(false);
  const [switchPulse, setSwitchPulse] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const closeInfo = useCallback(() => setInfoOpen(false), []);
  useClickOutside(containerRef, closeInfo);

  useEffect(() => {
    if (!infoOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setInfoOpen(false);
    }
    document.addEventListener("keydown", onKey);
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
        aria-label="UX Flow Edition Switcher"
        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-brand-200/80 bg-[linear-gradient(135deg,rgba(253,242,248,0.92)_0%,rgba(255,255,255,0.94)_52%,rgba(236,254,255,0.92)_100%)] px-2.5 py-1.5 shadow-[0_6px_20px_-12px_rgba(190,24,93,0.35)]"
        role="region"
      >
        <div className="flex min-w-0 items-center gap-2">
          <DazzleButterfly
            celebrateKey={switchPulse}
            interactive
            label="Dazzle Butterfly"
            mood="idle"
            size="xs"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-brand-700">
                Flow Lab
              </span>
              <span className="hidden truncate text-xs font-bold text-slate-800 sm:inline">
                · {editionMeta.title}
              </span>
            </div>
            <p className="hidden truncate text-[11px] font-medium text-slate-500 lg:block">
              {editionMeta.tagline}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <div
            aria-label="Choose app flow edition"
            className="inline-flex items-center gap-0.5 rounded-xl bg-white/90 p-0.5 ring-1 ring-brand-200/80"
            role="radiogroup"
          >
            {EDITIONS.map((item) => {
              const active = item.id === edition;
              return (
                <button
                  key={item.id}
                  aria-checked={active}
                  aria-label={`Edition ${item.number}: ${item.title}`}
                  className={`press-tactile focus-ring inline-flex min-h-[34px] items-center gap-1.5 rounded-[10px] px-2.5 py-1 text-xs font-extrabold transition-all ${
                    active
                      ? "bg-[linear-gradient(135deg,#ec4899_0%,#be185d_68%,#0891b2_135%)] text-white shadow-[0_4px_12px_-4px_rgba(190,24,93,0.65)]"
                      : "text-slate-600 hover:bg-brand-50 hover:text-brand-800"
                  }`}
                  onClick={() => handleSelect(item.id)}
                  role="radio"
                  type="button"
                >
                  <span
                    className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-black tabular-nums ${
                      active ? "bg-white/25 text-white" : "bg-brand-100 text-brand-800"
                    }`}
                  >
                    {item.number}
                  </span>
                  <span className="hidden sm:inline">{item.shortLabel}</span>
                  <span className="sm:hidden">Ed {item.number}</span>
                </button>
              );
            })}
          </div>

          <button
            aria-expanded={infoOpen}
            aria-label="Compare the 3 UX editions"
            className={`icon-button h-[34px] w-[34px] shrink-0 ${
              infoOpen ? "border-brand-300 bg-brand-50 text-brand-700" : ""
            }`}
            onClick={() => setInfoOpen((open) => !open)}
            title="Compare all 3 UX flow editions"
            type="button"
          >
            <Layers aria-hidden className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {infoOpen ? (
        <div
          aria-label="Edition comparison guide"
          className="animate-dropdown-in absolute right-0 top-[calc(100%+0.5rem)] z-50 w-full max-w-xl rounded-3xl border border-brand-200 bg-white p-4 shadow-[0_24px_60px_-20px_rgba(131,24,67,0.38)]"
          role="dialog"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <DazzleButterfly celebrateKey={switchPulse} mood="guiding" size="sm" />
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-brand-700">
                  First-Principles Flow Explorer
                </p>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Switch live between 3 complete UX rethinkings
                </h2>
              </div>
            </div>
            <button
              aria-label="Close edition guide"
              className="icon-button h-8 w-8 shrink-0"
              onClick={closeInfo}
              type="button"
            >
              <X aria-hidden className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 grid gap-2.5">
            {EDITIONS.map((item) => {
              const active = item.id === edition;
              return (
                <button
                  key={item.id}
                  className={`press-tactile focus-ring flex w-full flex-col gap-1 rounded-2xl border p-3 text-left transition-all ${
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
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 font-display text-sm font-bold text-slate-900">
                      <span
                        className={`inline-flex h-5 w-5 items-center justify-center rounded-full bg-gradient-to-br ${item.accentTone} text-[11px] font-black text-white`}
                      >
                        {item.number}
                      </span>
                      {item.title}
                    </span>
                    {active ? (
                      <span className="pill-badge solid">
                        <Sparkles aria-hidden className="h-3 w-3" /> Active
                      </span>
                    ) : (
                      <span className="text-xs font-bold text-brand-700">Try live &rarr;</span>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600">
                    {isAdmin ? item.adminSummary : item.workerSummary}
                  </p>
                </button>
              );
            })}
          </div>
          <p className="mt-2.5 text-[11px] font-medium text-slate-500">
            Tip: All 3 editions share live Convex data and offline sync — you can also press{" "}
            <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-bold text-slate-700">Alt+1</kbd>,{" "}
            <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-bold text-slate-700">Alt+2</kbd>, or{" "}
            <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-bold text-slate-700">Alt+3</kbd>.
          </p>
        </div>
      ) : null}
    </div>
  );
}
