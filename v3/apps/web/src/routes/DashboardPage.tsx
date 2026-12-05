import { lazy, Suspense } from "react";
import { LoadingQuip } from "@/components/LoadingQuip";
import { useEdition } from "@/editions/EditionContext";
import { useCurrentUser } from "@/hooks/useCurrentUser";

const adminViews = {
  "edition-1": lazy(() =>
    import("@/editions/edition1/AdminTodayView").then((module) => ({ default: module.Edition1AdminTodayView }))
  ),
  "edition-2": lazy(() =>
    import("@/editions/edition2/AdminTodayView").then((module) => ({ default: module.Edition2AdminTodayView }))
  ),
  "edition-3": lazy(() =>
    import("@/editions/edition3/AdminTodayView").then((module) => ({ default: module.Edition3AdminTodayView }))
  ),
};

const workerViews = {
  "edition-1": lazy(() =>
    import("@/editions/edition1/WorkerViews").then((module) => ({ default: module.Edition1WorkerDashboard }))
  ),
  "edition-2": lazy(() =>
    import("@/editions/edition2/WorkerViews").then((module) => ({ default: module.Edition2WorkerDashboard }))
  ),
  "edition-3": lazy(() =>
    import("@/editions/edition3/WorkerViews").then((module) => ({ default: module.Edition3WorkerDashboard }))
  ),
};

function RouteSkeleton() {
  return (
    <div className="space-y-4" role="status">
      <LoadingQuip />
      <div className="skeleton h-20 rounded-2xl" />
      <div className="skeleton h-40 rounded-2xl" />
    </div>
  );
}

export function DashboardPage() {
  const { edition } = useEdition();
  const { user, isAdmin } = useCurrentUser();
  const AdminView = adminViews[edition];
  const WorkerView = workerViews[edition];

  return (
    <Suspense fallback={<RouteSkeleton />}>
      {isAdmin ? <AdminView userName={user?.name} /> : <WorkerView />}
    </Suspense>
  );
}
