import { ReactNode } from "react";
import { DazzleButterfly, DazzleButterflySvg } from "@/components/DazzleButterfly";

type ButterflyEmptyStateProps = {
  eyebrow?: string;
  heading: string;
  description: string;
  action?: ReactNode;
  animated?: boolean;
};

export function ButterflyEmptyState({
  eyebrow,
  heading,
  description,
  action,
  animated = false,
}: ButterflyEmptyStateProps) {
  return (
    <div className="relative overflow-hidden rounded-[28px] border border-brand-100/90 bg-[linear-gradient(180deg,#fffdf8_0%,#fff6eb_62%,#fdf2f8_100%)] p-6 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04),0_18px_40px_-28px_rgba(190,24,93,0.28)] sm:p-8">
      {/* Subtle warm radial glow behind the butterfly */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-[radial-gradient(60%_70%_at_50%_20%,rgba(244,114,182,0.16)_0%,rgba(34,211,238,0.10)_48%,transparent_80%)]"
      />

      <div className="relative mx-auto flex max-w-md flex-col items-center">
        <div
          className={`relative mb-3 flex min-h-[156px] w-full max-w-[230px] items-center justify-center ${
            animated ? "butterfly-scene-animated" : ""
          }`}
        >
          {/* Tasteful sparkle accents around the hero butterfly */}
          <div
            aria-hidden="true"
            className="butterfly-sparkle butterfly-sparkle-cyan butterfly-sparkle-left pointer-events-none opacity-80"
          />
          <div
            aria-hidden="true"
            className="butterfly-sparkle butterfly-sparkle-pink butterfly-sparkle-right pointer-events-none opacity-80"
          />
          <div
            aria-hidden="true"
            className="butterfly-sparkle butterfly-sparkle-navy butterfly-sparkle-top-left pointer-events-none opacity-65"
          />
          <div
            aria-hidden="true"
            className="butterfly-sparkle butterfly-sparkle-navy butterfly-sparkle-top-right pointer-events-none opacity-65"
          />
          <div
            aria-hidden="true"
            className="butterfly-gem pointer-events-none opacity-85"
          />

          <DazzleButterfly
            className="relative z-10 flex-col gap-2.5"
            interactive
            label={`${heading} — Dazzle Butterfly`}
            mood={animated ? "flutter" : "resting"}
            size="hero"
          />
        </div>

        {eyebrow ? (
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">{eyebrow}</p>
        ) : null}
        <h3 className="mt-2.5 text-2xl font-bold text-slate-900">{heading}</h3>
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-slate-600">{description}</p>
        {action ? <div className="mt-5">{action}</div> : null}
      </div>
    </div>
  );
}

export function ButterflyIcon({ className }: { className?: string } = {}) {
  return <DazzleButterflySvg className={className ? `butterfly-svg ${className}` : "butterfly-svg"} />;
}
