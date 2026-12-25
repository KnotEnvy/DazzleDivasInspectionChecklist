import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react";

/**
 * The two production layout modes. Jay picked these from the three first-principles
 * flow editions; "edition-3" (Butterfly Story) was retired and legacy values map to
 * Spatial Bento so old bookmarks and stored preferences keep working.
 */
export type EditionId = "edition-2" | "edition-1";

export interface EditionMeta {
  id: EditionId;
  number: 1 | 2;
  shortLabel: string;
  title: string;
  tagline: string;
  workerSummary: string;
  adminSummary: string;
  accentTone: string;
}

export const DEFAULT_EDITION: EditionId = "edition-2";

export const EDITIONS: readonly EditionMeta[] = [
  {
    id: "edition-2",
    number: 2,
    shortLabel: "Spatial Bento",
    title: "Spatial Bento",
    tagline: "See the whole board at once: runways, lanes, and a side-by-side cockpit",
    workerSummary:
      "Tactile room-tile floorgrid where rooms light up like jewels as tasks and proof photos complete, paired with a quick-launch runway.",
    adminSummary:
      "Split-pane live operations cockpit uniting the 7-day runway, crew lanes, intake radar, and running room progress.",
    accentTone: "from-cyan-600 to-brand-600",
  },
  {
    id: "edition-1",
    number: 1,
    shortLabel: "Focus Deck",
    title: "Focus Deck",
    tagline: "One clear decision at a time with giant thumb targets",
    workerSummary:
      "Full-card one-tap launch into a room-by-room guided deck with oversized check and shutter controls and instant auto-advance.",
    adminSummary:
      "Calm guided stream that surfaces intake, the Victoria holder queue, and B2B dispatch decisions one crisp card at a time.",
    accentTone: "from-brand-600 to-fuchsia-600",
  },
] as const;

export const EDITION_STORAGE_KEY = "dazzle_v3_ux_edition";

export function parseEditionParam(raw: string | null | undefined): EditionId | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  switch (normalized) {
    case "2":
    case "edition-2":
    case "bento":
    case "spatial":
      return "edition-2";
    case "1":
    case "edition-1":
    case "focus":
    case "deck":
      return "edition-1";
    // Retired Butterfly Story edition: keep old links and stored values working.
    case "3":
    case "edition-3":
    case "story":
      return "edition-2";
    default:
      return null;
  }
}

export interface RouteModeCopy {
  /** Short name of the screen the user is on, e.g. "Dispatch". */
  area: string;
  /** What each layout mode is called on this screen, plus a one-line description. */
  modes: Record<EditionId, { name: string; detail: string }>;
}

/**
 * Route-aware names for the two layout modes so the Workspace Experience Bar can say
 * what a switch will actually change on the current screen.
 */
export function getRouteModeCopy(pathname: string, isAdmin = false): RouteModeCopy {
  const path = pathname.toLowerCase().replace(/\/+$/, "") || "/";

  if (path === "/schedule" || path.startsWith("/schedule/")) {
    return {
      area: "Dispatch",
      modes: {
        "edition-2": {
          name: "Dispatch Cockpit",
          detail: "Multi-day runway beside a sticky job inspector",
        },
        "edition-1": {
          name: "Guided List",
          detail: "Clean day-by-day cards with a step-by-step inspector",
        },
      },
    };
  }
  if (path === "/finance" || path.startsWith("/finance/") || path.startsWith("/invoices")) {
    return {
      area: "Finance",
      modes: {
        "edition-2": { name: "Executive Bento", detail: "Revenue, payroll, and invoices side by side" },
        "edition-1": { name: "Guided Ledger", detail: "One money decision at a time, top to bottom" },
      },
    };
  }
  if (path === "/checklists/active" || path === "/checklists/new") {
    return {
      area: "Checklists",
      modes: {
        "edition-2": { name: "Checklist Board", detail: "Every open checklist as a scannable tile" },
        "edition-1": { name: "Next-Up Deck", detail: "Your next checklist front and center" },
      },
    };
  }
  if (path.startsWith("/checklists/")) {
    return {
      area: "Checklist",
      modes: {
        "edition-2": { name: "House Map", detail: "Rooms as a floorgrid that lights up as you finish" },
        "edition-1": { name: "One-Thumb Deck", detail: "Room by room with giant check and camera buttons" },
      },
    };
  }
  if (path === "/my-schedule") {
    return {
      area: "My Schedule",
      modes: {
        "edition-2": { name: "Week Runway", detail: "Your week laid out as a visual runway" },
        "edition-1": { name: "Next-Up Deck", detail: "Today's next job as one big card" },
      },
    };
  }
  if (path === "/pay" || path.startsWith("/pay/")) {
    return {
      area: "Pay",
      modes: {
        "edition-2": { name: "Earnings Bento", detail: "Period totals, jobs, and bonuses at a glance" },
        "edition-1": { name: "Pay Stub Deck", detail: "One pay period at a time, line by line" },
      },
    };
  }
  if (path.startsWith("/admin/inbox") || path.startsWith("/admin/review-changes")) {
    return {
      area: "Work Orders",
      modes: {
        "edition-2": { name: "Intake Radar", detail: "Inbox, preview, and actions in one split view" },
        "edition-1": { name: "Inbox Zero", detail: "Clear requests one card at a time" },
      },
    };
  }
  if (path.startsWith("/admin/copilot")) {
    return {
      area: "Copilot",
      modes: {
        "edition-2": { name: "Copilot Studio", detail: "Threads beside a live chat studio and action cards" },
        "edition-1": { name: "Guided Copilot", detail: "One conversation stream with tap-to-approve actions" },
      },
    };
  }
  if (path.startsWith("/admin/properties")) {
    return {
      area: "Properties",
      modes: {
        "edition-2": { name: "Property Grid", detail: "Every home as a tile with live status" },
        "edition-1": { name: "Property Cards", detail: "One home's details at a time" },
      },
    };
  }
  if (path === "/admin" || path.startsWith("/admin/")) {
    return {
      area: "Admin",
      modes: {
        "edition-2": { name: "Control Bento", detail: "Team, templates, and settings side by side" },
        "edition-1": { name: "Settings Deck", detail: "One admin task at a time" },
      },
    };
  }
  if (path === "/") {
    return isAdmin
      ? {
          area: "Today",
          modes: {
            "edition-2": { name: "Live Ops Cockpit", detail: "Runway, crew lanes, and intake radar together" },
            "edition-1": { name: "Decision Stream", detail: "Today's decisions one crisp card at a time" },
          },
        }
      : {
          area: "Today",
          modes: {
            "edition-2": { name: "Jewel Runway", detail: "Your day as a tappable runway of homes" },
            "edition-1": { name: "Focus Card", detail: "Just the next home, with one big start button" },
          },
        };
  }
  return {
    area: "Workspace",
    modes: {
      "edition-2": { name: "Spatial Bento", detail: "See more at once in side-by-side panels" },
      "edition-1": { name: "Focus Deck", detail: "One clear step at a time" },
    },
  };
}

export function getEditionMeta(id: EditionId): EditionMeta {
  return EDITIONS.find((item) => item.id === id) ?? EDITIONS[0]!;
}

/** Toggles between the two layout modes. */
export function nextEdition(current: EditionId): EditionId {
  return current === "edition-2" ? "edition-1" : "edition-2";
}

function persistEdition(next: EditionId) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage?.setItem(EDITION_STORAGE_KEY, next);
  } catch {
    // Ignore restricted storage.
  }
}

export function readInitialEdition(): EditionId {
  if (typeof window === "undefined") {
    return DEFAULT_EDITION;
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = parseEditionParam(params.get("edition"));
    if (fromUrl) {
      window.localStorage?.setItem(EDITION_STORAGE_KEY, fromUrl);
      return fromUrl;
    }
    const rawStored = window.localStorage?.getItem(EDITION_STORAGE_KEY);
    const stored = parseEditionParam(rawStored);
    if (stored) {
      // Rewrite legacy values (e.g. "edition-3") to the canonical id.
      if (rawStored !== stored) {
        window.localStorage?.setItem(EDITION_STORAGE_KEY, stored);
      }
      return stored;
    }
  } catch {
    // Ignore storage/security errors in restricted webviews.
  }
  return DEFAULT_EDITION;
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
    persistEdition(next);
  }, []);

  const cycleEdition = useCallback(() => {
    setEditionState((current) => {
      const next = nextEdition(current);
      persistEdition(next);
      return next;
    });
  }, []);

  // Alt+1 (Focus Deck) / Alt+2 (Spatial Bento) quick switching.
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
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setEdition]);

  const editionMeta = useMemo(() => getEditionMeta(edition), [edition]);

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
      edition: DEFAULT_EDITION,
      editionMeta: getEditionMeta(DEFAULT_EDITION),
      setEdition: () => {},
      cycleEdition: () => {},
    };
  }
  return ctx;
}
