import { lazy, Suspense } from "react";
import { LoadingQuip } from "@/components/LoadingQuip";
import { MotivationBanner } from "@/components/MotivationBanner";
import { useEdition } from "@/editions/EditionContext";
import { useCurrentUser } from "@/hooks/useCurrentUser";

const adminViews = {
  "edition-2": lazy(() =>
    import("@/editions/edition2/AdminTodayView").then((module) => ({ default: module.Edition2AdminTodayView }))
  ),
  "edition-1": lazy(() =>
    import("@/editions/edition1/AdminTodayView").then((module) => ({ default: module.Edition1AdminTodayView }))
  ),
};

const workerViews = {
  "edition-1": lazy(() =>
    import("@/editions/edition1/WorkerViews").then((module) => ({ default: module.Edition1WorkerDashboard }))
  ),
  "edition-2": lazy(() =>
    import("@/editions/edition2/WorkerViews").then((module) => ({ default: module.Edition2WorkerDashboard }))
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
    <div className={`mx-auto min-w-0 space-y-3 sm:space-y-4 ${edition === "edition-1" && !isAdmin ? "max-w-2xl" : "max-w-7xl"}`}>
      {/* Spark of the Day leads every role's home screen in both layout modes. */}
      <MotivationBanner userName={user?.name} />
      <Suspense fallback={<RouteSkeleton />}>
        {isAdmin ? <AdminView userName={user?.name} /> : <WorkerView />}
      </Suspense>
    </div>
  );
}
