import { type ReactNode, useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "convex/_generated/api";
import { useCachedQuery } from "@/hooks/useCachedQuery";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { OFFLINE_CACHE_KEYS } from "@/lib/offlinePrewarmer";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileDown,
  Gauge,
  Layers3,
  Printer,
  Sparkles,
  WalletCards,
} from "lucide-react";
import { ButterflyEmptyState } from "@/components/ButterflyEmptyState";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { useEdition } from "@/editions/EditionContext";
import {
  filterCalendarYear,
  getPayHistoryQueryRange,
  groupPayByMonth,
  groupPayByWeek,
  summarizePay,
  type PayPeriod,
  type PaySummary,
  type WorkerPayHistory,
} from "@/lib/payHistory";

type PayView = "WEEKLY" | "MONTHLY" | "YTD";

const PAY_VIEWS: ReadonlyArray<{ value: PayView; label: string }> = [
  { value: "WEEKLY", label: "Weekly" },
  { value: "MONTHLY", label: "Monthly" },
  { value: "YTD", label: "Year-to-Date" },
];

function formatCurrency(value: number) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(value);
}

function formatNumber(value: number) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
}

function formatHours(value: number) {
  return `${formatNumber(value)} hrs`;
}

function formatActualHours(summary: PaySummary) {
  return summary.actualHoursJobCount > 0 ? formatHours(summary.totalActualHoursWorked) : "Not recorded";
}

function formatActualHourlyWage(summary: PaySummary) {
  return summary.actualHoursJobCount > 0 ? formatCurrency(summary.actualHourlyWage) : "Not available";
}

function formatDate(value: number) {
  return new Date(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatWeek(period: PayPeriod) {
  return `${formatDate(period.periodStart)} - ${formatDate(period.periodEnd - 1)}`;
}

function formatMonthLong(periodStart: number) {
  return new Date(periodStart).toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

function formatMonthName(periodStart: number) {
  return new Date(periodStart).toLocaleDateString(undefined, { month: "long" });
}

export function PayPage() {
  const currentYear = new Date().getFullYear();
  const { user } = useCurrentUser();
  const { edition } = useEdition();
  const isBento = edition === "edition-2";
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [activeView, setActiveView] = useState<PayView>("WEEKLY");
  const range = useMemo(() => getPayHistoryQueryRange(selectedYear), [selectedYear]);
  const { data: history } = useCachedQuery(
    api.finance.getMyPayHistory,
    {
      from: range.queryFrom,
      to: range.queryTo,
    },
    {
      cacheKey: OFFLINE_CACHE_KEYS.payHistoryYear(selectedYear),
      category: "pay",
      userId: user?._id ?? null,
    }
  ) as { data: WorkerPayHistory | undefined };

  const calendarYearEntries = useMemo(
    () => filterCalendarYear(history?.entries ?? [], range.yearStart, range.nextYearStart),
    [history, range.nextYearStart, range.yearStart]
  );
  const weeklyPeriods = useMemo(
    () =>
      groupPayByWeek(history?.entries ?? [])
        .filter((period) => period.periodStart < range.nextYearStart && period.periodEnd > range.yearStart)
        .sort((left, right) => right.periodStart - left.periodStart),
    [history, range.nextYearStart, range.yearStart]
  );
  const monthlyPeriods = useMemo(
    () => groupPayByMonth(calendarYearEntries).sort((left, right) => right.periodStart - left.periodStart),
    [calendarYearEntries]
  );
  const yearSummary = useMemo(() => summarizePay(calendarYearEntries), [calendarYearEntries]);
  const workerFirstName = history?.workerName?.trim().split(/\s+/)[0];
  const yearlyStatementPath = `/pay/year/${new Date(selectedYear, 0, 1).getTime()}`;
  const hasEntries = calendarYearEntries.length > 0;

  return (
    <div className="animate-fade-in space-y-5">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-700 via-brand-600 to-cyan-600 p-4 text-white shadow-lg sm:p-7">
        <div aria-hidden className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-white/10 blur-2xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-16 left-1/3 h-40 w-40 rounded-full bg-cyan-300/20 blur-2xl" />

        <div className="relative flex flex-wrap items-start justify-between gap-4 sm:gap-5">
          <div className="flex min-w-0 max-w-2xl items-start gap-3 sm:gap-3.5">
            <DazzleButterfly interactive mood="guiding" size="sm" />
            <div className="min-w-0 flex-1">
              <div className="inline-flex max-w-full items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold uppercase tracking-[0.18em] text-white backdrop-blur-xs">
                <Sparkles aria-hidden className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">My Pay{workerFirstName ? ` · ${workerFirstName}` : ""}</span>
              </div>
              <h1 className="mt-2.5 text-xl font-black tracking-tight sm:mt-3 sm:text-3xl">
                {yearSummary.jobCount > 0
                  ? `${yearSummary.jobCount} approved job${yearSummary.jobCount === 1 ? "" : "s"} sparkling in ${selectedYear}!`
                  : "See what your great work added up to."}
              </h1>
              <p className="mt-1.5 text-sm leading-6 text-white/90 sm:mt-2">
                Earnings approved for payroll, combo rooms, and units are saved here for your records.
                New work appears right after an administrator approves payroll.
              </p>
              {hasEntries ? (
                <div className="mt-3.5 sm:mt-4">
                  <Link
                    aria-label={`Print or save PDF yearly pay statement for ${selectedYear}`}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-extrabold text-brand-700 shadow-sm transition hover:bg-brand-50 sm:w-auto"
                    rel="noreferrer"
                    target="_blank"
                    to={yearlyStatementPath}
                  >
                    <FileDown aria-hidden className="h-4 w-4 shrink-0" />
                    Yearly Statement
                  </Link>
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex w-full min-w-0 flex-col items-stretch gap-2.5 sm:w-auto sm:items-end sm:gap-3">
            <div className="flex w-full items-center justify-between gap-2 rounded-2xl border border-white/20 bg-white/15 p-1.5 backdrop-blur-sm sm:inline-flex sm:w-auto sm:self-end">
              <button
                aria-label="Previous year"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white transition hover:bg-white/25"
                onClick={() => setSelectedYear((year) => year - 1)}
                type="button"
              >
                <ChevronLeft aria-hidden className="h-5 w-5" />
              </button>
              <span aria-live="polite" className="min-w-[5rem] text-center text-xl font-black tabular-nums">
                {selectedYear}
              </span>
              <button
                aria-label="Next year"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white transition hover:bg-white/25 disabled:opacity-40"
                disabled={selectedYear >= currentYear}
                onClick={() => setSelectedYear((year) => year + 1)}
                type="button"
              >
                <ChevronRight aria-hidden className="h-5 w-5" />
              </button>
            </div>

            <div className="min-w-0 rounded-2xl border border-white/20 bg-white/15 px-4 py-3.5 text-left shadow-inner backdrop-blur-sm sm:px-5 sm:py-4 sm:text-right">
              <p className="text-xs font-bold uppercase tracking-wider text-white/80">{selectedYear} Approved Earnings</p>
              <p className="mt-1 break-words text-3xl font-black tabular-nums sm:text-4xl">{formatCurrency(yearSummary.totalPay)}</p>
              <p className="mt-1 text-xs font-medium text-white/80">Approved for payroll</p>
            </div>
          </div>
        </div>
      </section>

      {history === undefined ? (
        <PayLoading />
      ) : !hasEntries ? (
        <ButterflyEmptyState
          description="Completed work appears here after payroll approval. If you expected to see an amount approved for payroll, ask an administrator to review the completed job."
          eyebrow="Nothing approved yet"
          heading={`No approved pay for ${selectedYear} yet`}
        />
      ) : (
        <>
          <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 sm:gap-3">
            <KpiTile
              className={isBento ? "rounded-3xl" : undefined}
              detail="Approved for payroll"
              icon={<WalletCards aria-hidden className="h-4 w-4 sm:h-5 sm:w-5" />}
              label="Approved Earnings"
              tone="emerald"
              value={formatCurrency(yearSummary.totalPay)}
            />
            <KpiTile
              className={isBento ? "rounded-3xl" : undefined}
              detail="Jobs approved for payroll"
              icon={<Sparkles aria-hidden className="h-4 w-4 sm:h-5 sm:w-5" />}
              label="Approved Jobs"
              tone="brand"
              value={formatNumber(yearSummary.jobCount)}
            />
            <KpiTile
              className={isBento ? "rounded-3xl" : undefined}
              detail={`${formatNumber(yearSummary.totalUnits)} units approved`}
              icon={<Layers3 aria-hidden className="h-4 w-4 sm:h-5 sm:w-5" />}
              label="Combo Rooms"
              tone="cyan"
              value={formatNumber(yearSummary.totalComboRooms)}
            />
            <KpiTile
              className={isBento ? "rounded-3xl" : undefined}
              detail={
                yearSummary.actualHoursJobCount > 0
                  ? `True wage ${formatActualHourlyWage(yearSummary)}`
                  : "Approved pay / paid hours"
              }
              icon={<Gauge aria-hidden className="h-4 w-4 sm:h-5 sm:w-5" />}
              label="Effective Hourly"
              tone="brand"
              value={formatCurrency(yearSummary.paidHourlyRate)}
            />
          </section>

          <div className="space-y-2.5 rounded-2xl border border-border bg-white p-2 shadow-2xs sm:space-y-3 sm:p-2.5">
            <div aria-label="Pay history view" className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 sm:gap-1.5 sm:p-1.5" role="group">
              {PAY_VIEWS.map((view) => {
                const selected = activeView === view.value;
                return (
                  <button
                    aria-pressed={selected}
                    className={`inline-flex min-h-[44px] min-w-0 items-center justify-center rounded-lg px-1.5 text-center text-xs font-bold leading-tight whitespace-nowrap transition sm:px-4 sm:text-sm ${
                      selected ? "bg-brand-700 text-white shadow-sm" : "text-slate-600 hover:bg-white hover:text-brand-700"
                    }`}
                    key={view.value}
                    onClick={() => setActiveView(view.value)}
                    type="button"
                  >
                    {view.label}
                  </button>
                );
              })}
            </div>
            <p className="px-1 text-xs font-medium text-slate-500">
              Earnings here are jobs approved for payroll. Open any period to see its hours and rates.
            </p>
          </div>

          {activeView === "WEEKLY" ? <WeeklyHistory isBento={isBento} periods={weeklyPeriods} /> : null}
          {activeView === "MONTHLY" ? <MonthlyHistory isBento={isBento} periods={monthlyPeriods} /> : null}
          {activeView === "YTD" ? (
            <YearToDateHistory isBento={isBento} periods={monthlyPeriods} selectedYear={selectedYear} />
          ) : null}
        </>
      )}

      <section className="rounded-2xl border border-cyan-200 bg-cyan-50 p-4 text-sm text-cyan-950">
        <p className="font-bold">How your hourly numbers work</p>
        <p className="mt-1 leading-6">
          Hours Paid are the property&apos;s approved combo rooms plus one unit per job, using the same locked values
          as Admin Payroll. Effective Hourly divides approved pay by those hours. Actual Hours Worked run from
          checklist start through checklist completion, and True Hourly Wage divides pay by that recorded time.
          Team jobs split paid hours and pay evenly; each teammate receives the shared checklist&apos;s full elapsed
          time because the app does not record individual arrival or departure times.
        </p>
      </section>
    </div>
  );
}

function WeeklyHistory({ periods, isBento }: { periods: PayPeriod[]; isBento: boolean }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-xl font-bold">Weekly Pay History</h2>
        <p className="text-sm text-slate-600">Payroll weeks run Thursday through Wednesday.</p>
      </div>
      <div className={isBento ? "grid gap-3 md:grid-cols-2" : "space-y-3"}>
        {periods.map((period, index) => (
          <PeriodCard
            defaultOpen={index === 0}
            key={period.periodStart}
            isBento={isBento}
            detailNote={
              period.missingActualHoursJobCount > 0
                ? `Actual time is available for ${period.actualHoursJobCount} of ${period.jobCount} approved jobs; the true wage uses only those timed jobs.`
                : null
            }
            metrics={[
              { label: "Hours Paid", value: formatHours(period.totalPaidHours) },
              { label: "Paid-Hour Rate", value: formatCurrency(period.paidHourlyRate) },
              { label: "Actual Hours", value: formatActualHours(period) },
              { label: "True Hourly Wage", value: formatActualHourlyWage(period) },
            ]}
            period={period}
            printAriaLabel={`Print pay stub for ${formatWeek(period)}`}
            printHref={`/pay/week/${period.periodStart}`}
            printLabel="Pay Stub"
            subtitle={`${period.jobCount} approved job${period.jobCount === 1 ? "" : "s"} · ${formatNumber(period.totalComboRooms)} combo rooms · ${formatNumber(period.totalUnits)} units`}
            title={formatWeek(period)}
          />
        ))}
      </div>
    </section>
  );
}

function MonthlyHistory({ periods, isBento }: { periods: PayPeriod[]; isBento: boolean }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-xl font-bold">Monthly Pay History</h2>
        <p className="text-sm text-slate-600">Calendar-month totals built from approved work.</p>
      </div>
      <div className={isBento ? "grid gap-3 md:grid-cols-2" : "space-y-3"}>
        {periods.map((period, index) => {
          const monthLabel = formatMonthLong(period.periodStart);
          return (
            <PeriodCard
              defaultOpen={index === 0}
              key={period.periodStart}
              isBento={isBento}
              detailNote={
                period.missingActualHoursJobCount > 0
                  ? `True wage uses ${period.actualHoursJobCount} of ${period.jobCount} jobs with recorded time.`
                  : null
              }
              metrics={[
                { label: "Combo Rooms", value: formatNumber(period.totalComboRooms) },
                { label: "Units", value: formatNumber(period.totalUnits) },
                { label: "Hours Paid", value: formatHours(period.totalPaidHours) },
                { label: "Paid-Hour Rate", value: formatCurrency(period.paidHourlyRate) },
                { label: "Actual Hours", value: formatActualHours(period) },
                { label: "True Hourly Wage", value: formatActualHourlyWage(period) },
              ]}
              period={period}
              printAriaLabel={`Print statement for ${monthLabel}`}
              printHref={`/pay/month/${period.periodStart}`}
              printLabel="Print Statement"
              subtitle={`${period.jobCount} approved job${period.jobCount === 1 ? "" : "s"}`}
              title={monthLabel}
            />
          );
        })}
      </div>
    </section>
  );
}

function YearToDateHistory({
  periods,
  selectedYear,
  isBento,
}: {
  periods: PayPeriod[];
  selectedYear: number;
  isBento: boolean;
}) {
  // Year-to-date reads oldest to newest so the running total builds the way the year did.
  const timeline = useMemo(() => {
    const ascending = [...periods].sort((left, right) => left.periodStart - right.periodStart);
    let running = 0;
    return ascending.map((period) => {
      running += period.totalPay;
      return { period, runningTotal: running };
    });
  }, [periods]);
  const yearTotal = timeline.length > 0 ? timeline[timeline.length - 1]!.runningTotal : 0;

  return (
    <section className="space-y-3">
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-white p-4 shadow-2xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg font-bold sm:text-xl">{selectedYear} Year-to-Date Record</h2>
          <p className="text-sm text-slate-600">
            Running approved earnings: <span className="font-bold tabular-nums text-emerald-700">{formatCurrency(yearTotal)}</span>
          </p>
        </div>
        <Link
          aria-label={`Print yearly pay statement for ${selectedYear}`}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-brand-800 sm:w-auto sm:shrink-0"
          rel="noreferrer"
          target="_blank"
          to={`/pay/year/${new Date(selectedYear, 0, 1).getTime()}`}
        >
          <Printer aria-hidden className="h-4 w-4 shrink-0" />
          Yearly Statement
        </Link>
      </div>

      <div className={isBento ? "grid gap-3 md:grid-cols-2" : "space-y-3"}>
        {timeline.map(({ period, runningTotal }, index) => {
          const monthName = formatMonthName(period.periodStart);
          return (
            <PeriodCard
              defaultOpen={index === timeline.length - 1}
              key={period.periodStart}
              isBento={isBento}
              detailNote={
                period.missingActualHoursJobCount > 0
                  ? "Months with missing checklist timing calculate true wage from timed approved jobs only."
                  : null
              }
              metrics={[
                { label: "Combo Rooms", value: formatNumber(period.totalComboRooms) },
                { label: "Units", value: formatNumber(period.totalUnits) },
                { label: "Hours Paid", value: formatHours(period.totalPaidHours) },
                { label: "Paid-Hour Rate", value: formatCurrency(period.paidHourlyRate) },
                { label: "Actual Hours", value: formatActualHours(period) },
                { label: "True Hourly Wage", value: formatActualHourlyWage(period) },
              ]}
              period={period}
              printAriaLabel={`Print statement for ${monthName} ${selectedYear}`}
              printHref={`/pay/month/${period.periodStart}`}
              printLabel="Print Statement"
              subtitle={`${period.jobCount} approved job${period.jobCount === 1 ? "" : "s"} · running total ${formatCurrency(runningTotal)}`}
              title={monthName}
            />
          );
        })}
      </div>
    </section>
  );
}

function PeriodCard({
  title,
  subtitle,
  period,
  metrics,
  detailNote,
  printHref,
  printLabel,
  printAriaLabel,
  defaultOpen,
  isBento,
}: {
  title: string;
  subtitle: string;
  period: PayPeriod;
  metrics: Array<{ label: string; value: string }>;
  detailNote: string | null;
  printHref: string;
  printLabel: string;
  printAriaLabel: string;
  defaultOpen: boolean;
  isBento: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const detailId = useId();

  return (
    <article
      className={`min-w-0 border bg-white shadow-2xs transition ${isBento ? "rounded-3xl" : "rounded-2xl"} ${
        open ? "border-brand-200 shadow-sm" : "border-border hover:border-brand-200"
      }`}
    >
      <div className="flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:gap-3 sm:p-4">
        <button
          aria-controls={detailId}
          aria-expanded={open}
          className="focus-ring flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2.5 rounded-xl text-left"
          onClick={() => setOpen((current) => !current)}
          type="button"
        >
          <span className="min-w-0 flex-1">
            <span className="block break-words font-bold leading-snug text-slate-900">{title}</span>
            <span className="mt-0.5 block break-words text-xs leading-snug text-slate-600 sm:text-sm">{subtitle}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <span className="text-lg font-black tabular-nums text-emerald-700 sm:text-xl">{formatCurrency(period.totalPay)}</span>
            {open ? (
              <ChevronUp aria-hidden className="h-4 w-4 text-slate-500" />
            ) : (
              <ChevronDown aria-hidden className="h-4 w-4 text-slate-500" />
            )}
          </span>
        </button>
        <Link
          aria-label={printAriaLabel}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-brand-200 bg-brand-50/70 px-3.5 text-xs font-bold text-brand-700 transition hover:border-brand-400 hover:bg-brand-100 sm:w-auto sm:shrink-0"
          rel="noreferrer"
          target="_blank"
          to={printHref}
        >
          <Printer aria-hidden className="h-4 w-4 shrink-0" />
          <span>{printLabel}</span>
        </Link>
      </div>

      <div className="border-t border-slate-100 px-3.5 pb-3.5 pt-3.5 sm:px-4 sm:pb-4 sm:pt-4" hidden={!open} id={detailId}>
        <dl className={`grid gap-2 text-center ${metrics.length > 4 ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2 sm:grid-cols-4"}`}>
          {metrics.map((metric) => (
            <SmallMetric key={metric.label} label={metric.label} value={metric.value} />
          ))}
        </dl>
        {detailNote ? <p className="mt-3 text-xs font-semibold text-amber-700">{detailNote}</p> : null}
      </div>
    </article>
  );
}

function KpiTile({
  icon,
  label,
  value,
  detail,
  tone = "brand",
  className,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  detail?: string;
  tone?: "brand" | "cyan" | "emerald";
  className?: string;
}) {
  const badgeTone =
    tone === "emerald"
      ? "bg-emerald-50 text-emerald-700"
      : tone === "cyan"
        ? "bg-cyan-50 text-cyan-700"
        : "bg-brand-50 text-brand-700";
  const borderTone =
    tone === "emerald"
      ? "border-emerald-200/80"
      : tone === "cyan"
        ? "border-cyan-200/80"
        : "border-brand-200/80";

  return (
    <article className={`min-w-0 rounded-2xl border bg-white p-3.5 shadow-2xs transition hover:shadow-sm sm:p-4 ${borderTone} ${className ?? ""}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 text-[11px] font-bold uppercase leading-tight tracking-wider text-slate-500 sm:text-xs">{label}</p>
        <div className={`inline-flex shrink-0 rounded-xl p-1.5 sm:p-2 ${badgeTone}`}>{icon}</div>
      </div>
      <p className="mt-2 break-words text-xl font-black tabular-nums text-slate-900 sm:mt-2.5 sm:text-2xl">{value}</p>
      {detail ? <p className="mt-1 break-words text-[11px] leading-snug text-slate-500 sm:text-xs">{detail}</p> : null}
    </article>
  );
}

function SmallMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50 p-2.5">
      <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 break-words text-sm font-bold tabular-nums text-slate-900 sm:text-base">{value}</dd>
    </div>
  );
}

function PayLoading() {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 sm:gap-3">
        {Array.from({ length: 4 }, (_, index) => <div className="skeleton h-24 rounded-2xl" key={index} />)}
      </div>
      <div className="skeleton h-12 rounded-2xl" />
      <div className="skeleton h-40 rounded-2xl" />
      <div className="skeleton h-40 rounded-2xl" />
    </div>
  );
}
