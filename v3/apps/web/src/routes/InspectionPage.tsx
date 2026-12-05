import { lazy, Suspense } from "react";
import { useParams } from "react-router-dom";
import type { Id } from "convex/_generated/dataModel";
import { LoadingQuip } from "@/components/LoadingQuip";
import { useEdition } from "@/editions/EditionContext";

const inspectionViews = {
  "edition-1": lazy(() =>
    import("@/editions/edition1/ChecklistView").then((module) => ({ default: module.Edition1ChecklistView }))
  ),
  "edition-2": lazy(() =>
    import("@/editions/edition2/ChecklistView").then((module) => ({ default: module.Edition2ChecklistView }))
  ),
  "edition-3": lazy(() =>
    import("@/editions/edition3/ChecklistView").then((module) => ({ default: module.Edition3ChecklistView }))
  ),
};

export function InspectionPage() {
  const { edition } = useEdition();
  const { inspectionId } = useParams<{ inspectionId: Id<"inspections"> }>();
  if (!inspectionId) return <p className="text-slate-600">Missing inspection id.</p>;
  const View = inspectionViews[edition];

  return (
    <Suspense fallback={<LoadingQuip />}>
      <View inspectionId={inspectionId} />
    </Suspense>
  );
}
