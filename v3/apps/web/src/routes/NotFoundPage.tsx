import { Link } from "react-router-dom";
import { ButterflyEmptyState } from "@/components/ButterflyEmptyState";

export function NotFoundPage() {
  return (
    <div className="mx-auto mt-16 max-w-md px-4 sm:mt-24">
      <h1 className="sr-only">Page not found</h1>
      <ButterflyEmptyState
        action={
          <Link
            className="field-button primary inline-flex min-h-[44px] items-center px-5"
            to="/"
          >
            Back to Dashboard
          </Link>
        }
        animated
        description="Let's flutter back to your home base."
        eyebrow="404 · Off the Map"
        heading="This room isn't on the checklist"
      />
    </div>
  );
}
