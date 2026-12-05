import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Sparkles } from "lucide-react";

export type ButterflyMood = "idle" | "flutter" | "celebrate" | "guiding" | "resting";
export type ButterflySize = "xs" | "sm" | "md" | "lg" | "hero";

export interface DazzleButterflyProps {
  mood?: ButterflyMood;
  size?: ButterflySize;
  /** Incrementing key — whenever it changes to a new truthy value, triggers a celebration burst */
  celebrateKey?: number | string | null;
  /** Optional short whisper/speech pill displayed beside or below the butterfly */
  whisper?: string | null;
  /** Allow tapping/clicking the butterfly to trigger a joyful flutter & smile quip */
  interactive?: boolean;
  className?: string;
  label?: string;
}

const SMILE_QUIPS = [
  "Sparkle mode on!",
  "Every room dazzling!",
  "You’ve got this!",
  "Pure Dazzle energy!",
  "Shine bright today!",
  "Spotless & smiling!",
];

const SIZE_MAP: Record<ButterflySize, string> = {
  xs: "h-7 w-7",
  sm: "h-10 w-10",
  md: "h-14 w-14",
  lg: "h-20 w-20",
  hero: "h-28 w-28 sm:h-32 sm:w-32",
};

const SPARKLES = [
  { x: "-34px", y: "-26px", delay: "0ms", color: "#ec4899", scale: 1 },
  { x: "36px", y: "-24px", delay: "70ms", color: "#06b6d4", scale: 0.95 },
  { x: "-40px", y: "12px", delay: "120ms", color: "#fbbf24", scale: 0.85 },
  { x: "40px", y: "14px", delay: "50ms", color: "#f472b6", scale: 0.9 },
  { x: "0px", y: "-42px", delay: "90ms", color: "#22d3ee", scale: 1.1 },
  { x: "0px", y: "34px", delay: "140ms", color: "#be185d", scale: 0.8 },
];

export function DazzleButterfly({
  mood = "idle",
  size = "md",
  celebrateKey,
  whisper,
  interactive = false,
  className = "",
  label = "Dazzle Divas butterfly mascot",
}: DazzleButterflyProps) {
  const [bursting, setBursting] = useState(false);
  const [tapQuip, setTapQuip] = useState<string | null>(null);
  const [whisperExpired, setWhisperExpired] = useState(false);
  const quipIndexRef = useRef(0);
  const burstTimerRef = useRef<number | undefined>(undefined);
  const quipTimerRef = useRef<number | undefined>(undefined);
  const prevCelebrateKeyRef = useRef(celebrateKey);

  const triggerBurst = useCallback((withQuip = false) => {
    window.clearTimeout(burstTimerRef.current);
    setBursting(false);
    requestAnimationFrame(() => {
      setBursting(true);
      burstTimerRef.current = window.setTimeout(() => {
        setBursting(false);
      }, 1350);
    });

    if (withQuip) {
      window.clearTimeout(quipTimerRef.current);
      const nextQuip = SMILE_QUIPS[quipIndexRef.current % SMILE_QUIPS.length]!;
      quipIndexRef.current += 1;
      setTapQuip(nextQuip);
      quipTimerRef.current = window.setTimeout(() => {
        setTapQuip(null);
      }, 2400);
    }
  }, []);

  useEffect(() => {
    if (
      celebrateKey !== undefined &&
      celebrateKey !== null &&
      celebrateKey !== 0 &&
      celebrateKey !== "" &&
      celebrateKey !== prevCelebrateKeyRef.current
    ) {
      prevCelebrateKeyRef.current = celebrateKey;
      triggerBurst(false);
    } else {
      prevCelebrateKeyRef.current = celebrateKey;
    }
  }, [celebrateKey, triggerBurst]);

  useEffect(() => {
    setWhisperExpired(false);
    if (celebrateKey == null) return;
    const timer = window.setTimeout(() => setWhisperExpired(true), 2600);
    return () => window.clearTimeout(timer);
  }, [celebrateKey]);

  useEffect(() => {
    return () => {
      window.clearTimeout(burstTimerRef.current);
      window.clearTimeout(quipTimerRef.current);
    };
  }, []);

  const effectiveMood: ButterflyMood = bursting ? "celebrate" : mood;
  const activeWhisper = tapQuip ?? (celebrateKey == null || !whisperExpired ? whisper : null);

  const core = (
    <span className={`dz-bf-stage relative inline-flex shrink-0 items-center justify-center select-none ${SIZE_MAP[size]}`}>
      {/* Soft ambient iridescent aura */}
      <span
        aria-hidden="true"
        className={`dz-bf-aura pointer-events-none absolute -inset-2 rounded-full transition-opacity duration-500 ${
          effectiveMood === "celebrate"
            ? "opacity-95"
            : effectiveMood === "resting"
              ? "opacity-35"
              : "opacity-65"
        }`}
      />

      {/* Celebration star-sparkle ring */}
      {effectiveMood === "celebrate" ? (
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
          {SPARKLES.map((spark, idx) => (
            <span
              key={idx}
              className="dz-bf-sparkle-burst absolute h-2.5 w-2.5"
              style={{
                color: spark.color,
                ["--dz-sx" as string]: spark.x,
                ["--dz-sy" as string]: spark.y,
                ["--dz-sscale" as string]: String(spark.scale),
                animationDelay: spark.delay,
              }}
            />
          ))}
        </span>
      ) : null}

      {/* Articulated 3D flight rig */}
      <span className={`dz-bf-rig dz-bf-mood-${effectiveMood} relative block h-full w-full`}>
        <DazzleButterflySvg />
      </span>
    </span>
  );

  const whisperPill = activeWhisper ? (
    <span
      aria-live="polite"
      className="animate-pop pointer-events-none inline-flex max-w-[14rem] items-center gap-1 rounded-full border border-brand-200/90 bg-white/95 px-2.5 py-1 text-[11px] font-extrabold text-brand-800 shadow-[0_6px_18px_-8px_rgba(190,24,93,0.45)] backdrop-blur-sm"
    >
      <Sparkles aria-hidden className="h-3 w-3 shrink-0 text-brand-500" />
      <span className="truncate">{activeWhisper}</span>
    </span>
  ) : null;

  if (interactive) {
    return (
      <span className={`inline-flex shrink-0 items-center gap-2 ${className}`}>
        <button
          aria-label={`${label} — tap for a sparkle`}
          className="focus-ring group relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 transition-transform duration-200 hover:scale-105 active:scale-95"
          onClick={() => triggerBurst(true)}
          title="Tap the Dazzle Butterfly!"
          type="button"
        >
          {core}
        </button>
        {whisperPill}
      </span>
    );
  }

  return (
    <span aria-hidden={!activeWhisper || undefined} className={`inline-flex shrink-0 items-center gap-2 ${className}`}>
      {core}
      {whisperPill}
    </span>
  );
}

/**
 * Pure SVG Dazzle Butterfly with unique per-instance gradient IDs and separate
 * `.dz-bf-wing-left` / `.dz-bf-wing-right` / `.dz-bf-body` groups for 3D wingbeat animation.
 */
export function DazzleButterflySvg({ className = "h-full w-full" }: { className?: string }) {
  const uid = useId().replace(/:/g, "");
  const gOuter = `bfOuter-${uid}`;
  const gCyan = `bfCyan-${uid}`;
  const gGold = `bfGold-${uid}`;
  const gBody = `bfBody-${uid}`;
  const gSheen = `bfSheen-${uid}`;
  const gPearl = `bfPearl-${uid}`;

  return (
    <svg
      viewBox="0 0 160 148"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`dz-bf-svg ${className}`}
    >
      <defs>
        <linearGradient id={gOuter} x1="0.08" y1="0" x2="0.92" y2="1">
          <stop offset="0%" stopColor="#fbcfe8" />
          <stop offset="28%" stopColor="#f472b6" />
          <stop offset="65%" stopColor="#ec4899" />
          <stop offset="100%" stopColor="#be185d" />
        </linearGradient>
        <linearGradient id={gCyan} x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0%" stopColor="#cffafe" />
          <stop offset="42%" stopColor="#22d3ee" />
          <stop offset="100%" stopColor="#0891b2" />
        </linearGradient>
        <linearGradient id={gGold} x1="0.25" y1="0" x2="0.75" y2="1">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="55%" stopColor="#fbbf24" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
        <linearGradient id={gBody} x1="0.5" y1="0" x2="0.5" y2="1">
          <stop offset="0%" stopColor="#1e3a5f" />
          <stop offset="100%" stopColor="#091526" />
        </linearGradient>
        <linearGradient id={gSheen} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.65" />
          <stop offset="55%" stopColor="#ffffff" stopOpacity="0.15" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={gPearl} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#f9a8d4" stopOpacity="0.2" />
        </radialGradient>
      </defs>

      {/* ── Left Wing Assembly (hinged at thorax x=78, y=74) ── */}
      <g className="dz-bf-wing-left">
        {/* Forewing outer magenta */}
        <path
          d="M77,60 C62,20 20,-6 5,19 C-6,39 15,72 77,76 Z"
          fill={`url(#${gOuter})`}
          stroke="#0f2b47"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        {/* Forewing cyan lagoon */}
        <path
          d="M74,62 C61,31 31,10 19,26 C11,38 27,65 74,72 Z"
          fill={`url(#${gCyan})`}
        />
        {/* Forewing delicate vein & specular sheen */}
        <path
          d="M72,63 C61,38 35,18 24,30 C18,38 32,58 72,68 Z"
          fill={`url(#${gSheen})`}
        />
        <path
          d="M73,67 C54,53 36,39 23,29"
          stroke="#ffffff"
          strokeOpacity="0.45"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
        {/* Forewing apex pearl dots */}
        <circle cx="16" cy="24" r="2.6" fill={`url(#${gPearl})`} />
        <circle cx="13" cy="33" r="1.8" fill="#ffffff" fillOpacity="0.8" />

        {/* Hindwing outer magenta */}
        <path
          d="M77,76 C56,80 17,92 21,115 C25,132 58,124 77,92 Z"
          fill={`url(#${gOuter})`}
          stroke="#0f2b47"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        {/* Hindwing warm golden teardrop */}
        <path
          d="M74,80 C58,84 29,94 31,109 C33,119 54,115 74,90 Z"
          fill={`url(#${gGold})`}
        />
        <circle cx="33" cy="111" r="2.2" fill="#ffffff" fillOpacity="0.75" />
      </g>

      {/* ── Right Wing Assembly (mirrored, hinged at thorax x=82, y=74) ── */}
      <g className="dz-bf-wing-right">
        {/* Forewing outer magenta */}
        <path
          d="M83,60 C98,20 140,-6 155,19 C166,39 145,72 83,76 Z"
          fill={`url(#${gOuter})`}
          stroke="#0f2b47"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        {/* Forewing cyan lagoon */}
        <path
          d="M86,62 C99,31 129,10 141,26 C149,38 133,65 86,72 Z"
          fill={`url(#${gCyan})`}
        />
        {/* Forewing sheen */}
        <path
          d="M88,63 C99,38 125,18 136,30 C142,38 128,58 88,68 Z"
          fill={`url(#${gSheen})`}
        />
        <path
          d="M87,67 C106,53 124,39 137,29"
          stroke="#ffffff"
          strokeOpacity="0.45"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
        {/* Forewing apex pearl dots */}
        <circle cx="144" cy="24" r="2.6" fill={`url(#${gPearl})`} />
        <circle cx="147" cy="33" r="1.8" fill="#ffffff" fillOpacity="0.8" />

        {/* Hindwing outer magenta */}
        <path
          d="M83,76 C104,80 143,92 139,115 C135,132 102,124 83,92 Z"
          fill={`url(#${gOuter})`}
          stroke="#0f2b47"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        {/* Hindwing warm golden teardrop */}
        <path
          d="M86,80 C102,84 131,94 129,109 C127,119 106,115 86,90 Z"
          fill={`url(#${gGold})`}
        />
        <circle cx="127" cy="111" r="2.2" fill="#ffffff" fillOpacity="0.75" />
      </g>

      {/* ── Velvet Body & Expressive Antennae ── */}
      <g className="dz-bf-body">
        <path
          d="M77,52 C71,35 56,18 46,10"
          fill="none"
          stroke="#0f2b47"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <circle cx="46" cy="10" r="3.4" fill="#22d3ee" stroke="#0f2b47" strokeWidth="1.8" />

        <path
          d="M83,52 C89,35 104,18 114,10"
          fill="none"
          stroke="#0f2b47"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <circle cx="114" cy="10" r="3.4" fill="#f472b6" stroke="#0f2b47" strokeWidth="1.8" />

        {/* Head */}
        <circle cx="80" cy="50" r="5" fill={`url(#${gBody})`} stroke="#0a2240" strokeWidth="1.4" />
        {/* Thorax & Abdomen */}
        <ellipse
          cx="80"
          cy="75"
          rx="4.6"
          ry="21"
          fill={`url(#${gBody})`}
          stroke="#0a2240"
          strokeWidth="1.5"
        />
        {/* Subtle body highlight */}
        <ellipse cx="78.8" cy="68" rx="1.3" ry="9" fill="#ffffff" fillOpacity="0.24" />
      </g>
    </svg>
  );
}
