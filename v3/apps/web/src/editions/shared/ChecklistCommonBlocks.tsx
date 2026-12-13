import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { PartyPopper, Sparkles } from "lucide-react";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { CompletedInspectionReview } from "@/components/CompletedInspectionReview";
import { InspectionFinancePanel } from "@/components/InspectionFinancePanel";
import { OfflineQueuePanel } from "@/components/OfflineQueuePanel";
import type { useInspectionController } from "@/editions/shared/useInspectionController";

type Controller = ReturnType<typeof useInspectionController>;

const CONFETTI_COLORS = ["#ec4899", "#06b6d4", "#10b981", "#fbbf24", "#f472b6", "#be185d"];
const CONFETTI_PIECES = Array.from({ length: 28 }, (_, index) => ({
  left: (index * 37 + 7) % 100,
  delay: (index % 8) * 0.065,
  duration: 1.15 + ((index * 13) % 7) * 0.09,
  drift: ((index * 29) % 80) - 40,
  spin: 240 + ((index * 53) % 360),
  color: CONFETTI_COLORS[index % CONFETTI_COLORS.length]!,
  round: index % 2 === 1,
}));

export function ChecklistCelebrationModal({ controller }: { controller: Controller }) {
  const focusRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!controller.showCompletionCelebration) return;
    window.scrollTo({ top: 0, behavior: "smooth" });
    requestAnimationFrame(() => focusRef.current?.focus());
  }, [controller.showCompletionCelebration]);

  if (!controller.showCompletionCelebration || !controller.inspectionView) {
    return null;
  }

  const firstName = controller.user?.name?.trim().split(/\s+/)[0];

  return (
    <div
      aria-labelledby="dz-checklist-complete-title"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-5 backdrop-blur-sm"
      role="dialog"
    >
      <div className="animate-slide-up relative w-full max-w-md overflow-hidden rounded-[28px] border border-brand-200 bg-white shadow-2xl">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 hidden overflow-hidden motion-safe:block"
        >
          {CONFETTI_PIECES.map((piece, idx) => (
            <span
              key={idx}
              className="absolute top-0 block"
              style={{
                left: `${piece.left}%`,
                width: 8,
                height: piece.round ? 8 : 12,
                borderRadius: piece.round ? 9999 : 3,
                background: piece.color,
                animation: `dz-bf-confetti ${piece.duration}s cubic-bezier(0.2,0.7,0.4,1) ${piece.delay}s both`,
                ["--dz-drift" as string]: `${piece.drift}px`,
                ["--dz-spin" as string]: `${piece.spin}deg`,
              }}
            />
          ))}
        </div>
        <style>{`@media (prefers-reduced-motion: no-preference) { @keyframes dz-bf-confetti { 0% { opacity: 0; transform: translate3d(0, -24px, 0) rotate(0deg); } 15% { opacity: 1; } 100% { opacity: 0; transform: translate3d(var(--dz-drift), 360px, 0) rotate(var(--dz-spin)); } } }`}</style>

        <div className="relative bg-[linear-gradient(135deg,#ec4899_0%,#be185d_52%,#0891b2_100%)] px-5 py-4 text-white">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.2em]">
              <PartyPopper className="h-4 w-4" />
              Dazzle Complete
            </span>
            <Sparkles className="h-4 w-4 text-cyan-200" />
          </div>
        </div>

        <div ref={focusRef} className="relative p-6 text-center outline-none" tabIndex={-1}>
          <div className="mx-auto flex justify-center">
            <DazzleButterfly
              celebrateKey={controller.celebration?.seq ?? 99}
              mood="celebrate"
              size="hero"
            />
          </div>
          <h2
            className="mt-3 font-display text-2xl font-extrabold tracking-tight text-slate-900"
            id="dz-checklist-complete-title"
          >
            {firstName ? `Sparkling work, ${firstName}!` : "Sparkling work!"}
          </h2>
          <p className="mt-1.5 text-sm font-medium text-slate-600">
            <span className="font-bold text-slate-900">{controller.inspectionView.propertyName}</span> is
            100% complete and ready for guests.
          </p>

          <div className="mt-5 grid grid-cols-3 gap-2 text-sm">
            <div className="rounded-2xl bg-brand-50/80 p-3 ring-1 ring-brand-100">
              <p className="text-[11px] font-bold uppercase tracking-wider text-brand-700">Rooms</p>
              <p className="mt-0.5 text-xl font-extrabold tabular-nums text-slate-900">
                {controller.totals.rooms}
              </p>
            </div>
            <div className="rounded-2xl bg-emerald-50/80 p-3 ring-1 ring-emerald-100">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Tasks</p>
              <p className="mt-0.5 text-xl font-extrabold tabular-nums text-slate-900">
                {controller.totals.totalTasks}
              </p>
            </div>
            <div className="rounded-2xl bg-cyan-50/80 p-3 ring-1 ring-cyan-100">
              <p className="text-[11px] font-bold uppercase tracking-wider text-cyan-700">Photos</p>
              <p className="mt-0.5 text-xl font-extrabold tabular-nums text-slate-900">
                {controller.totals.photos}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function CompletedAdminReviewView({ controller }: { controller: Controller }) {
  if (
    controller.completedReview === undefined ||
    controller.financeReview === undefined ||
    !controller.inspectionView
  ) {
    return (
      <div className="space-y-4">
        <div className="skeleton h-8 w-2/3 rounded-xl" />
        <div className="skeleton h-32 rounded-2xl" />
        <div className="skeleton h-48 rounded-2xl" />
      </div>
    );
  }

  if (!controller.completedReview) {
    return <p className="text-slate-600">Completed review not found.</p>;
  }

  return (
    <div className="animate-fade-in space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-brand-100 bg-[linear-gradient(135deg,#fdf2f8_0%,#ffffff_55%,#ecfeff_100%)] p-5">
        <div className="flex items-center gap-3.5">
          <DazzleButterfly interactive mood="idle" size="md" />
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.22em] text-brand-700">
              {controller.inspectionView.type} · Completed Review
            </p>
            <h1 className="font-display text-2xl font-extrabold text-slate-900">
              {controller.inspectionView.propertyName}
            </h1>
            <p className="text-sm text-slate-600">
              Read-only admin inspection review, photo export, and job financial approval.
            </p>
          </div>
        </div>
        <Link className="field-button secondary inline-flex items-center px-4" to="/history">
          Back to History
        </Link>
      </div>

      <InspectionFinancePanel
        approving={controller.approvingFinance}
        onApprove={controller.approveFinance}
        onChangeBillingMode={controller.updateJobBillingMode}
        onSave={controller.saveFinanceDraft}
        onUnlock={controller.unlockFinance}
        review={controller.financeReview}
        saving={controller.savingFinance}
        unlocking={controller.unlockingFinance}
        updatingBillingMode={controller.updatingBillingMode}
      />

      <CompletedInspectionReview review={controller.completedReview as any} />
    </div>
  );
}

export function UnstartedStopBanner({ controller }: { controller: Controller }) {
  const [confirming, setConfirming] = useState(false);

  if (!controller.inspectionView?.canStop) return null;

  return (
    <section className="rounded-2xl border border-slate-200 bg-slate-50/90 px-3.5 py-2.5">
      {confirming ? (
        <div className="animate-fade-in flex flex-wrap items-center justify-between gap-2.5">
          <p className="text-xs font-semibold text-slate-700">
            Return this untouched checklist back to scheduled status?
          </p>
          <div className="flex gap-2">
            <button
              className="field-button danger px-3.5 text-xs"
              disabled={controller.stoppingInspection}
              onClick={() => {
                setConfirming(false);
                void controller.stopInspection();
              }}
              type="button"
            >
              {controller.stoppingInspection ? "Stopping..." : "Yes, Stop Checklist"}
            </button>
            <button
              className="field-button ghost px-3 text-xs"
              disabled={controller.stoppingInspection}
              onClick={() => setConfirming(false)}
              type="button"
            >
              Keep Open
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-600">
            Opened by mistake? You can return it to scheduled before marking any task or photo.
          </p>
          <button
            className="field-button secondary min-h-[36px] px-3 text-xs"
            disabled={controller.stopDisabled}
            onClick={() => setConfirming(true)}
            type="button"
          >
            Stop Checklist
          </button>
        </div>
      )}
    </section>
  );
}

export function ChecklistSyncFooter({ controller }: { controller: Controller }) {
  if (!controller.showChecklistSyncStatus) return null;
  return (
    <OfflineQueuePanel
      description="Your photos, tasks, notes, and room finishes save on this phone first and send automatically when signal returns."
      items={controller.inspectionQueueItems}
      maxItems={4}
      title="Checklist Sync Status"
    />
  );
}
