import { lazy, Suspense } from "react";
import { LoadingQuip } from "@/components/LoadingQuip";
import { useEdition } from "@/editions/EditionContext";

const scheduleViews = {
  "edition-1": lazy(() =>
    import("@/editions/edition1/WorkerViews").then((module) => ({ default: module.Edition1WorkerSchedule }))
  ),
  "edition-2": lazy(() =>
    import("@/editions/edition2/WorkerViews").then((module) => ({ default: module.Edition2WorkerSchedule }))
  ),
  "edition-3": lazy(() =>
    import("@/editions/edition3/WorkerViews").then((module) => ({ default: module.Edition3WorkerSchedule }))
  ),
};

export function MySchedulePage() {
  const { edition } = useEdition();
  const View = scheduleViews[edition];

  return (
    <Suspense fallback={<LoadingQuip />}>
      <View />
    </Suspense>
  );
}
