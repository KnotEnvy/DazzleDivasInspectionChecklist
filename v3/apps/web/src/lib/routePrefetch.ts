/**
 * Zero-wait route chunk prefetcher.
 * Warms lazy JS modules on pointer hover / touch start / focus and during idle
 * moments right after boot so switching tabs or opening checklists is instant.
 */

const prefetched = new Set<string>();

type Prefetcher = () => Promise<unknown>;

const ROUTE_LOADERS: Array<{ match: (path: string) => boolean; key: string; load: Prefetcher }> = [
  {
    key: "dashboard",
    match: (p) => p === "/",
    load: () =>
      Promise.all([
        import("@/routes/DashboardPage"),
        import("@/editions/edition2/WorkerViews"),
        import("@/editions/edition2/AdminTodayView"),
      ]),
  },
  {
    key: "my-schedule",
    match: (p) => p === "/my-schedule" || p.startsWith("/my-schedule/"),
    load: () =>
      Promise.all([
        import("@/routes/MySchedulePage"),
        import("@/editions/edition2/WorkerViews"),
      ]),
  },
  {
    key: "active-checklists",
    match: (p) => p === "/checklists/active",
    load: () =>
      Promise.all([
        import("@/routes/ActiveInspectionsPage"),
        import("@/editions/edition2/WorkerViews"),
      ]),
  },
  {
    key: "new-checklist",
    match: (p) => p === "/checklists/new",
    load: () => import("@/routes/NewChecklistPage"),
  },
  {
    key: "inspection",
    match: (p) => p.startsWith("/checklists/") && p !== "/checklists/active" && p !== "/checklists/new",
    load: () =>
      Promise.all([
        import("@/routes/InspectionPage"),
        import("@/editions/edition2/ChecklistView"),
      ]),
  },
  {
    key: "history",
    match: (p) => p === "/history",
    load: () => import("@/routes/HistoryPage"),
  },
  {
    key: "pay",
    match: (p) => p === "/pay",
    load: () => import("@/routes/PayPage"),
  },
  {
    key: "schedule",
    match: (p) => p === "/schedule",
    load: () => import("@/routes/AdminSchedulePage"),
  },
  {
    key: "admin-inbox",
    match: (p) => p === "/admin/inbox" || p === "/admin/review-changes",
    load: () => import("@/components/WorkOrderDesk"),
  },
  {
    key: "admin-copilot",
    match: (p) => p === "/admin/copilot",
    load: () => import("@/routes/AdminCopilotPage"),
  },
  {
    key: "admin-properties",
    match: (p) => p === "/admin/properties",
    load: () => import("@/routes/AdminPropertiesPage"),
  },
  {
    key: "admin-templates",
    match: (p) => p === "/admin/templates",
    load: () => import("@/routes/AdminTemplatesPage"),
  },
  {
    key: "admin",
    match: (p) => p === "/admin",
    load: () => import("@/routes/AdminPage"),
  },
  {
    key: "invoices",
    match: (p) => p === "/invoices" || p.startsWith("/invoices/"),
    load: () => import("@/routes/InvoicesPage"),
  },
  {
    key: "finance",
    match: (p) => p === "/finance",
    load: () => import("@/routes/FinancePage"),
  },
];

export function prefetchRoute(pathname: string) {
  const entry = ROUTE_LOADERS.find((candidate) => candidate.match(pathname));
  if (!entry || prefetched.has(entry.key)) return;
  prefetched.add(entry.key);
  void entry.load().catch(() => {
    // Allow retry if offline during first prefetch attempt.
    prefetched.delete(entry.key);
  });
}

export function prefetchCoreRoutesIdle(isAdmin: boolean) {
  if (typeof window === "undefined") return;
  const paths = isAdmin
    ? ["/my-schedule", "/schedule", "/admin/properties", "/checklists/sample"]
    : ["/my-schedule", "/checklists/active", "/checklists/sample", "/pay", "/history"];

  const run = () => {
    for (const path of paths) {
      prefetchRoute(path);
    }
  };

  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof w.requestIdleCallback === "function") {
    w.requestIdleCallback(run, { timeout: 2000 });
  } else {
    window.setTimeout(run, 800);
  }
}
