import { useCallback, useMemo, useRef, useState } from "react";
import { Flame, Heart, Shuffle, Sparkles, Star, Users } from "lucide-react";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import {
  getDailyMessage,
  getTimeGreeting,
  MESSAGE_COUNT,
  type MessageCategory,
  type MotivationMessage,
} from "@/lib/motivation";

const DAY_MS = 86_400_000;

const CATEGORY_ICON: Record<MessageCategory, typeof Sparkles> = {
  hype: Flame,
  appreciation: Heart,
  teamwork: Users,
  purpose: Star,
  lighthearted: Sparkles,
};

const CATEGORY_LABEL: Record<MessageCategory, string> = {
  hype: "Hype",
  appreciation: "Appreciation",
  teamwork: "Teamwork",
  purpose: "Purpose",
  lighthearted: "Just for fun",
};

// Inline gradient styles — Tailwind v4 can't detect dynamically assembled
// utility class names, so we use CSS custom properties directly.
const CATEGORY_GRADIENT: Record<MessageCategory, React.CSSProperties> = {
  hype: {
    background:
      "radial-gradient(120% 90% at 100% 0%, rgba(245,158,11,0.20) 0%, rgba(245,158,11,0) 55%), linear-gradient(135deg, rgba(253,242,248,0.9) 0%, rgba(255,255,255,0) 60%)",
  },
  appreciation: {
    background:
      "radial-gradient(120% 90% at 100% 0%, rgba(244,63,94,0.18) 0%, rgba(244,63,94,0) 55%), linear-gradient(135deg, rgba(253,242,248,0.95) 0%, rgba(255,255,255,0) 60%)",
  },
  teamwork: {
    background:
      "radial-gradient(120% 90% at 100% 0%, rgba(236,72,153,0.20) 0%, rgba(236,72,153,0) 55%), linear-gradient(135deg, rgba(236,254,255,0.9) 0%, rgba(255,255,255,0) 60%)",
  },
  purpose: {
    background:
      "radial-gradient(120% 90% at 100% 0%, rgba(6,182,212,0.20) 0%, rgba(6,182,212,0) 55%), linear-gradient(135deg, rgba(253,242,248,0.9) 0%, rgba(255,255,255,0) 60%)",
  },
  lighthearted: {
    background:
      "radial-gradient(120% 90% at 100% 0%, rgba(139,92,246,0.18) 0%, rgba(139,92,246,0) 55%), linear-gradient(135deg, rgba(253,242,248,0.9) 0%, rgba(255,255,255,0) 60%)",
  },
};

const CATEGORY_ICON_COLOR: Record<MessageCategory, string> = {
  hype: "#d97706",
  appreciation: "#e11d48",
  teamwork: "#be185d",
  purpose: "#0284c7",
  lighthearted: "#7c3aed",
};

interface MotivationBannerProps {
  userName?: string;
}

/** Find the next message (stepping forward a day at a time) that hasn't been shown this visit. */
function nextUnseen(fromOffset: number, seen: Set<string>, base: number) {
  for (let step = 1; step <= MESSAGE_COUNT * 3; step += 1) {
    const offset = fromOffset + step;
    const candidate = getDailyMessage(new Date(base + offset * DAY_MS));
    if (!seen.has(candidate.text)) return { offset, message: candidate };
  }
  const offset = fromOffset + 1;
  return { offset, message: getDailyMessage(new Date(base + offset * DAY_MS)) };
}

export function MotivationBanner({ userName }: MotivationBannerProps) {
  const base = useRef(Date.now()).current;
  const greeting = useMemo(() => getTimeGreeting(), []);
  const [spark, setSpark] = useState<{ offset: number; message: MotivationMessage; count: number }>(() => ({
    offset: 0,
    message: getDailyMessage(),
    count: 0,
  }));
  const seen = useRef(new Set<string>([spark.message.text]));

  const shuffle = useCallback(() => {
    // Once every message has had a turn, start a fresh lap.
    if (seen.current.size >= MESSAGE_COUNT) seen.current = new Set([spark.message.text]);
    const next = nextUnseen(spark.offset, seen.current, base);
    seen.current.add(next.message.text);
    setSpark({ ...next, count: spark.count + 1 });
  }, [base, spark]);

  const { message, count } = spark;
  const Icon = CATEGORY_ICON[message.category];
  const gradient = CATEGORY_GRADIENT[message.category];
  const iconColor = CATEGORY_ICON_COLOR[message.category];
  const firstName = userName?.split(" ")[0];
  const today = new Date(base).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });

  return (
    <section
      aria-label="Daily Spark"
      className="motivation-banner relative overflow-hidden rounded-[22px] border border-brand-100 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_18px_40px_-24px_rgba(190,24,93,0.35)] sm:p-6"
    >
      {/* Category glow */}
      <div aria-hidden className="pointer-events-none absolute inset-0 transition-[background] duration-700" style={gradient} />

      {/* One-shot light sweep across the card */}
      <div aria-hidden className="sheen-sweep pointer-events-none absolute inset-0 overflow-hidden" key={`sheen-${count}`} />

      {/* Oversized ghost icon */}
      <div aria-hidden className="motivation-icon-float pointer-events-none absolute -bottom-6 -right-4">
        <Icon className="h-32 w-32" style={{ color: iconColor, opacity: 0.06 }} strokeWidth={1} />
      </div>

      {/* Butterfly accent */}
      <div className="absolute right-3 top-3 z-10 sm:right-5 sm:top-4">
        <DazzleButterfly
          celebrateKey={count}
          className="flex-row-reverse"
          interactive
          label="Daily Spark butterfly"
          mood="idle"
          size="md"
        />
      </div>

      <div className="relative">
        {/* Eyebrow + category */}
        <div className="flex flex-wrap items-center gap-2 pr-16 sm:pr-20">
          <span className="motivation-icon-pulse flex h-8 w-8 items-center justify-center rounded-xl bg-white shadow-sm ring-1 ring-black/5">
            <Icon aria-hidden className="h-4 w-4" style={{ color: iconColor }} />
          </span>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.22em] text-brand-700">Daily Spark</p>
          <span
            className="pill-badge bg-white/80"
            style={{ color: iconColor, borderColor: `${iconColor}33` }}
          >
            {CATEGORY_LABEL[message.category]}
          </span>
        </div>

        {/* Greeting */}
        <h1 className="motivation-text-enter mt-3 pr-14 text-2xl font-bold text-slate-900 sm:text-[28px] sm:leading-tight">
          {greeting}
          {firstName ? (
            <>
              , <span className="text-brand-gradient">{firstName}</span>
            </>
          ) : null}
          !
        </h1>

        {/* Message */}
        <figure aria-live="polite" className="relative mt-3 pl-5" key={`spark-${count}`}>
          <span
            aria-hidden
            className="absolute -left-0.5 -top-2 font-display text-4xl font-bold leading-none text-brand-300"
          >
            &ldquo;
          </span>
          <blockquote
            className={`font-display text-[15px] font-semibold leading-relaxed text-slate-700 sm:text-base ${
              count === 0 ? "motivation-text-enter motivation-text-delay" : "animate-scale-in"
            }`}
          >
            {message.text}
          </blockquote>
        </figure>

        {/* Footer */}
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-brand-100/70 pt-3">
          <p className="min-w-0 truncate text-xs font-semibold text-slate-500">
            {count === 0 ? `Today's spark · ${today}` : `Bonus spark #${count}`}
          </p>
          <button
            className="group focus-ring press-tactile inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-brand-200 bg-white/90 px-3.5 text-xs font-bold text-brand-700 shadow-[0_1px_2px_rgba(15,23,42,0.05)] transition-colors hover:border-brand-300 hover:bg-brand-50"
            onClick={shuffle}
            type="button"
          >
            <Shuffle
              aria-hidden
              className="h-3.5 w-3.5 transition-transform duration-500 ease-spring group-hover:rotate-180"
            />
            Next spark
          </button>
        </div>
      </div>
    </section>
  );
}
