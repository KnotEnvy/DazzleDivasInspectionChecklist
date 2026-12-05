import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react";

export type EditionId = "edition-1" | "edition-2" | "edition-3";

export interface EditionMeta {
  id: EditionId;
  number: 1 | 2 | 3;
  shortLabel: string;
  title: string;
  tagline: string;
  workerSummary: string;
  adminSummary: string;
  accentTone: string;
}

export const EDITIONS: readonly EditionMeta[] = [
  {
    id: "edition-1",
    number: 1,
    shortLabel: "Focus Deck",
    title: "Guided One-Thumb Deck",
    tagline: "Zero clutter, giant thumb targets & card-by-card momentum",
    workerSummary:
      "Full-card one-tap launch into a room-by-room guided focus deck with oversized check & shutter controls and instant auto-advance.",
    adminSummary:
      "Inbox-Zero decision stream that surfaces email intake, Victoria holder queue, and B2B dispatch decisions one crisp card at a time.",
    accentTone: "from-brand-600 to-fuchsia-600",
  },
  {
    id: "edition-2",
    number: 2,
    shortLabel: "Spatial Bento",
    title: "Spatial Runway & Jewel Bento",
    tagline: "Visual room-jewel floorgrid & split-pane live dispatch cockpit",
    workerSummary:
      "Tactile room-tile floorgrid where rooms light up like emerald jewels as tasks & proof photos complete, paired with a quick-launch runway.",
    adminSummary:
      "High-clarity split-pane live operations cockpit uniting the 7-day runway, crew lanes, intake radar, and running room progress.",
    accentTone: "from-cyan-600 to-brand-600",
  },
  {
    id: "edition-3",
    number: 3,
    shortLabel: "Butterfly Story",
    title: "Joyful Butterfly Companion",
    tagline: "Warm conversational day ribbon & chronological operations river",
    workerSummary:
      "Butterfly-guided day briefing and flowing room story with celebratory milestone moments, inline camera studio, and effortless flow.",
    adminSummary:
      "Editorial morning briefing led by the Dazzle Butterfly with a chronological live operations river from morning intake to sign-off.",
    accentTone: "from-amber-500 via-brand-500 to-cyan-500",
  },
] as const;

export const EDITION_STORAGE_KEY = "dazzle_v3_ux_edition";

export function parseEditionParam(raw: string | null | undefined): EditionId | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "1" || normalized === "edition-1" || normalized === "focus") {
    return "edition-1";
  }
  if (normalized === "2" || normalized === "edition-2" || normalized === "bento") {
    return "edition-2";
  }
  if (normalized === "3" || normalized === "edition-3" || normalized === "story") {
    return "edition-3";
  }
  return null;
}

export function readInitialEdition(): EditionId {
  if (typeof window === "undefined") {
    return "edition-1";
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = parseEditionParam(params.get("edition"));
    if (fromUrl) {
      window.localStorage?.setItem(EDITION_STORAGE_KEY, fromUrl);
      return fromUrl;
    }
    const stored = parseEditionParam(window.localStorage?.getItem(EDITION_STORAGE_KEY));
    if (stored) {
      return stored;
    }
  } catch {
    // Ignore storage/security errors in restricted webviews.
  }
  return "edition-1";
}

interface EditionContextValue {
  edition: EditionId;
  editionMeta: EditionMeta;
  setEdition: (next: EditionId) => void;
  cycleEdition: () => void;
}

const EditionContext = createContext<EditionContextValue | null>(null);

export function EditionProvider({ children }: PropsWithChildren) {
  const [edition, setEditionState] = useState<EditionId>(readInitialEdition);

  const setEdition = useCallback((next: EditionId) => {
    setEditionState(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage?.setItem(EDITION_STORAGE_KEY, next);
      } catch {
        // Ignore restricted storage.
      }
    }
  }, []);

  const cycleEdition = useCallback(() => {
    setEditionState((current) => {
      const next: EditionId =
        current === "edition-1"
          ? "edition-2"
          : current === "edition-2"
            ? "edition-3"
            : "edition-1";
      if (typeof window !== "undefined") {
        try {
          window.localStorage?.setItem(EDITION_STORAGE_KEY, next);
        } catch {
          // Ignore restricted storage.
        }
      }
      return next;
    });
  }, []);

  // Support ?edition=1|2|3 on URL changes and Alt+1 / Alt+2 / Alt+3 quick switching.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "1") {
        event.preventDefault();
        setEdition("edition-1");
      } else if (event.key === "2") {
        event.preventDefault();
        setEdition("edition-2");
      } else if (event.key === "3") {
        event.preventDefault();
        setEdition("edition-3");
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setEdition]);

  const editionMeta = useMemo(
    () => EDITIONS.find((item) => item.id === edition) ?? EDITIONS[0]!,
    [edition]
  );

  const value = useMemo(
    () => ({ edition, editionMeta, setEdition, cycleEdition }),
    [cycleEdition, edition, editionMeta, setEdition]
  );

  return <EditionContext.Provider value={value}>{children}</EditionContext.Provider>;
}

export function useEdition(): EditionContextValue {
  const ctx = useContext(EditionContext);
  if (!ctx) {
    return {
      edition: "edition-1",
      editionMeta: EDITIONS[0]!,
      setEdition: () => {},
      cycleEdition: () => {},
    };
  }
  return ctx;
}
