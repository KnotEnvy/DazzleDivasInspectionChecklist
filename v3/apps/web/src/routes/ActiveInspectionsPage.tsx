import { lazy, Suspense } from "react";
import { LoadingQuip } from "@/components/LoadingQuip";
import { useEdition } from "@/editions/EditionContext";

const checklistViews = {
  "edition-1": lazy(() =>
    import("@/editions/edition1/WorkerViews").then((module) => ({ default: module.Edition1ActiveChecklists }))
  ),
  "edition-2": lazy(() =>
    import("@/editions/edition2/WorkerViews").then((module) => ({ default: module.Edition2ActiveChecklists }))
  ),
  "edition-3": lazy(() =>
    import("@/editions/edition3/WorkerViews").then((module) => ({ default: module.Edition3ActiveChecklists }))
  ),
};

export function ActiveInspectionsPage() {
  const { edition } = useEdition();
  const View = checklistViews[edition];

  return (
    <Suspense fallback={<LoadingQuip />}>
      <View />
    </Suspense>
  );
}
