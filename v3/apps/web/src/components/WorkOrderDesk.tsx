import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAction, useMutation, useQuery } from 'convex/react';
import { api } from 'convex/_generated/api';
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CalendarPlus,
  CalendarX2,
  CheckCircle2,
  ChevronDown,
  FlaskConical,
  Inbox,
  Mail,
  MailCheck,
  RefreshCw,
  Send,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { ButterflyEmptyState } from '@/components/ButterflyEmptyState';
import { DazzleButterfly } from '@/components/DazzleButterfly';
import { useEdition } from '@/editions/EditionContext';

type UpdateState = 'pending' | 'approved' | 'stale' | 'review' | 'ignored';
type UpdateAction = 'schedule' | 'reschedule' | 'cancel';
type Update = {
  id: string;
  state: UpdateState;
  action?: UpdateAction;
  provider?: string;
  summary: string;
  jobId?: string;
  propertyId?: string;
  unit?: string;
  workDate?: string;
  previousWorkDate?: string;
  mailboxId: string;
  deliveryId: string;
  receivedAt: number;
  reviewedAt?: number;
  reviewer?: string;
  schedule: {
    property?: string;
    start: number;
    status: string;
    timezone: string;
    assignee?: string;
    assigneeId?: string;
  } | null;
};
type View = 'today' | 'inbox' | 'pending' | 'history';
type Mailbox = 'great-ocean-gmail' | 'private-email';
export type MailboxesStatus = {
  defaultAssigneeName: string;
  gmail: { configured: boolean; mailboxId: 'great-ocean-gmail'; label: string; detail: string };
  privateEmail: { configured: boolean; mailboxId: 'private-email'; label: string; imapHost: string; imapPort: number; encryption: 'SSL'; smtpHost: string; smtpPort: number; accountHint: string | null };
  resend: { configured: boolean; fromEmail: string | null; replyToEmail: string | null; webhookConfigured: boolean };
};
const decisionFilters = ['All', 'Pending Decisions', 'Needs Review', 'Applied', 'Ignored'] as const;
type DecisionFilter = typeof decisionFilters[number];
function matchesFilter(state: UpdateState, filter: DecisionFilter) {
  return filter === 'All' || (filter === 'Pending Decisions' && state === 'pending') || (filter === 'Needs Review' && (state === 'review' || state === 'stale')) || (filter === 'Applied' && state === 'approved') || (filter === 'Ignored' && state === 'ignored');
}
type StaffMember = { _id: string; name: string; role: 'CLEANER' | 'INSPECTOR'; isActive: boolean };
type Feedback = { tone: 'success' | 'info' | 'warning'; message: string; row?: Update };

const DEFAULT_HOLDER = 'Victoria';
const linkStyle = 'inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-700 hover:text-brand-800 hover:underline';
const stateLabels: Record<UpdateState, string> = {
  pending: 'Decision needed',
  approved: 'Applied',
  stale: 'Job changed first',
  review: 'Match needs review',
  ignored: 'No schedule change',
};
const stateTones: Record<UpdateState, string> = {
  pending: 'border-brand-200 bg-brand-50 text-brand-700',
  approved: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  stale: 'border-amber-200 bg-amber-50 text-amber-800',
  review: 'border-violet-200 bg-violet-50 text-violet-700',
  ignored: 'border-slate-200 bg-slate-100 text-slate-600',
};
const feedbackTones: Record<Feedback['tone'], string> = {
  success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  info: 'border-cyan-200 bg-cyan-50 text-cyan-900',
  warning: 'border-amber-200 bg-amber-50 text-amber-900',
};

function actionOf(row: Pick<Update, 'action'>): UpdateAction {
  return row.action ?? 'cancel';
}

function providerLabel(provider?: string) {
  if (!provider) return null;
  const key = provider.toLowerCase();
  if (key === 'breezeway') return 'Breezeway';
  if (key === 'track') return 'Track';
  return provider.charAt(0).toUpperCase() + provider.slice(1);
}

function mailboxLabel(mailboxId: string) {
  if (mailboxId === 'great-ocean-gmail') return 'Great Ocean Gmail';
  if (mailboxId === 'private-email' || mailboxId === 'namecheap-mail') return 'Business Private Email';
  return mailboxId;
}

/** Formats a property-local YYYY-MM-DD without shifting it through the browser timezone. */
function formatWorkDate(value?: string, style: 'short' | 'long' = 'short') {
  if (!value) return 'Date not set';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString(undefined, style === 'long'
    ? { weekday: 'long', month: 'long', day: 'numeric' }
    : { weekday: 'short', month: 'short', day: 'numeric' });
}

function formatReceived(timestamp: number) {
  const minutes = Math.round((Date.now() - timestamp) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function jobLink(row: Update) {
  // Schedule days are property-local, so derive the day in the property's timezone rather than the browser's.
  const day = row.schedule
    ? new Intl.DateTimeFormat('en-CA', { timeZone: row.schedule.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(row.schedule.start)
    : row.workDate;
  return `/schedule?jobId=${encodeURIComponent(row.jobId ?? '')}${day ? `&on=${day}` : ''}#dispatch-drawer`;
}

function placeLabel(row: Update) {
  const property = row.schedule?.property;
  if (property && row.unit && !property.includes(row.unit)) return `${property} · Unit ${row.unit}`;
  if (property) return property;
  if (row.unit) return `Unit ${row.unit}`;
  return 'Incoming notice';
}

function friendlyError(error: unknown, fallback: string) {
  const raw = error instanceof Error ? error.message : '';
  // Convex wraps server errors as "[CONVEX M(...)] Uncaught Error: <message> at handler ...". Keep only the human part.
  const cleaned = raw.replace(/^\[CONVEX[^\]]*\]\s*/i, '').replace(/^(\[Request ID:[^\]]*\]\s*)?(Server Error\s*)?/i, '')
    .replace(/^Uncaught Error:\s*/i, '').split(/\s+at\s+\w+\s*\(|\n/)[0]?.trim();
  return cleaned && cleaned.length < 220 ? cleaned : fallback;
}

/* ───────────────────────── Visual atoms ───────────────────────── */

function ProviderPill({ provider }: { provider?: string }) {
  const label = providerLabel(provider);
  if (!label) return null;
  const tone = label === 'Breezeway' ? 'border-cyan-200 bg-cyan-50 text-cyan-800' : label === 'Track' ? 'border-indigo-200 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-slate-50 text-slate-700';
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold tracking-wide ${tone}`}>{label}</span>;
}

function ActionBadge({ action, holder }: { action: UpdateAction; holder: string }) {
  if (action === 'schedule') {
    return <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-gradient-to-r from-emerald-500 to-cyan-500 px-3 py-1 text-left text-xs font-bold leading-snug text-white shadow-sm">
      <CalendarPlus className="h-3.5 w-3.5 shrink-0" aria-hidden />Scheduled to {holder} · Assign Cleaner
    </span>;
  }
  if (action === 'reschedule') {
    return <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-gradient-to-r from-amber-500 to-violet-500 px-3 py-1 text-left text-xs font-bold leading-snug text-white shadow-sm">
      <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden />Date move requested
    </span>;
  }
  return <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-gradient-to-r from-rose-500 to-pink-500 px-3 py-1 text-left text-xs font-bold leading-snug text-white shadow-sm">
    <CalendarX2 className="h-3.5 w-3.5 shrink-0" aria-hidden />Cancellation requested
  </span>;
}

const actionAccent: Record<UpdateAction, string> = {
  schedule: 'border-emerald-200 before:from-emerald-400 before:to-cyan-400',
  reschedule: 'border-amber-200 before:from-amber-400 before:to-violet-400',
  cancel: 'border-rose-200 before:from-rose-400 before:to-pink-400',
};

function Spinner() {
  return <RefreshCw className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />;
}

/* ───────────────────────── Decision card ───────────────────────── */

function DecisionCard({ row, holder, cleaners, busy, onApprove, compact }: {
  row: Update;
  holder: string;
  cleaners: StaffMember[] | undefined;
  busy: string | null;
  compact: boolean;
  onApprove: (row: Update, options: { assigneeId?: string; assigneeName?: string; mode: 'assign' | 'keep' | 'approve' }) => void;
}) {
  const action = actionOf(row);
  const [cleanerId, setCleanerId] = useState('');
  const disabled = busy !== null;
  const working = busy === row.id;
  const place = placeLabel(row);
  const assignee = row.schedule?.assignee ?? (action === 'schedule' ? holder : 'Unassigned');
  const cleanerOptions = (cleaners ?? []).filter(member => member.isActive && member.role === 'CLEANER');
  const chosen = cleanerOptions.find(member => member._id === cleanerId);

  return <article className={`animate-slide-up relative min-w-0 overflow-hidden rounded-2xl border bg-white p-4 shadow-sm transition-shadow motion-reduce:transition-none hover:shadow-md before:absolute before:inset-y-0 before:left-0 before:w-1.5 before:bg-gradient-to-b before:content-[''] sm:p-5 ${actionAccent[action]}`}>
    <div className="flex flex-wrap items-start justify-between gap-2 pl-1">
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <ActionBadge action={action} holder={holder} />
          <ProviderPill provider={row.provider} />
        </div>
        <h3 className="break-words text-lg font-bold leading-tight text-slate-900">{place}</h3>
        <p className="break-words text-xs font-medium text-slate-500">{mailboxLabel(row.mailboxId)} · received {formatReceived(row.receivedAt)}</p>
      </div>
      {row.jobId && !compact && <Link to={jobLink(row)} className={`${linkStyle} shrink-0`}>Open job <ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>}
    </div>

    {action === 'schedule' && <div className="mt-3 space-y-3 pl-1">
      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="min-w-0 rounded-xl bg-emerald-50/70 p-3"><dt className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Clean date</dt><dd className="mt-0.5 break-words font-bold text-slate-900">{formatWorkDate(row.workDate)}</dd></div>
        <div className="min-w-0 rounded-xl bg-cyan-50/70 p-3"><dt className="text-[11px] font-semibold uppercase tracking-wide text-cyan-700">Held by</dt><dd className="mt-0.5 break-words font-bold text-slate-900">{assignee}</dd></div>
        <div className="min-w-0 rounded-xl bg-slate-50 p-3"><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Unit</dt><dd className="mt-0.5 break-words font-bold text-slate-900">{row.unit ?? '—'}</dd></div>
      </dl>
      <p className="text-sm text-slate-600">Auto-scheduled on calendar under {holder} so this turnover is reserved. Pick a cleaner below to reassign, or confirm {holder}.</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="min-w-0 flex-1 text-xs font-semibold text-slate-600">
          Cleaner
          <select className="input mt-1 min-w-0 max-w-full" value={cleanerId} onChange={event => setCleanerId(event.target.value)} disabled={disabled || cleaners === undefined} aria-label={`Cleaner for ${place} on ${formatWorkDate(row.workDate)}`}>
            <option value="">{cleaners === undefined ? 'Loading cleaners…' : cleanerOptions.length ? 'Choose a cleaner…' : 'No active cleaners'}</option>
            {cleanerOptions.map(member => <option key={member._id} value={member._id}>{member.name}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
          <button type="button" className="field-button !min-h-[48px] primary inline-flex w-full items-center justify-center gap-2 px-4 sm:w-auto" disabled={disabled || !cleanerId}
            onClick={() => onApprove(row, { mode: 'assign', assigneeId: cleanerId, assigneeName: chosen?.name })}>
            {working ? <Spinner /> : <UserCheck className="h-4 w-4 shrink-0" aria-hidden />}{working ? 'Assigning…' : 'Assign Cleaner'}
          </button>
          <button type="button" className="field-button !min-h-[48px] secondary w-full px-4 sm:w-auto" disabled={disabled} onClick={() => onApprove(row, { mode: 'keep' })}>
            Keep {holder}
          </button>
        </div>
      </div>
    </div>}

    {action === 'reschedule' && <div className="mt-3 space-y-3 pl-1">
      <div className="grid items-stretch gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <div className="min-w-0 rounded-xl border border-amber-200 bg-amber-50/70 p-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">From</p><p className="mt-0.5 break-words font-bold text-slate-500 line-through decoration-amber-400/70">{formatWorkDate(row.previousWorkDate)}</p></div>
        <div className="flex items-center justify-center text-violet-500" aria-hidden><ArrowRight className="h-5 w-5 rotate-90 sm:rotate-0" /></div>
        <div className="min-w-0 rounded-xl border border-violet-200 bg-violet-50/70 p-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-violet-700">To</p><p className="mt-0.5 break-words font-bold text-slate-900">{formatWorkDate(row.workDate)}</p></div>
      </div>
      <p className="text-sm text-slate-600">Assigned to <span className="font-semibold text-slate-800">{assignee}</span>. Approving moves only this clean; the assignee stays the same.</p>
      <button type="button" className="field-button !min-h-[48px] primary inline-flex w-full items-center justify-center gap-2 px-4 sm:w-auto" disabled={disabled} onClick={() => onApprove(row, { mode: 'approve' })}
        aria-label={`Approve date move for ${place} from ${formatWorkDate(row.previousWorkDate)} to ${formatWorkDate(row.workDate)}`}>
        {working ? <Spinner /> : <CalendarClock className="h-4 w-4 shrink-0" aria-hidden />}{working ? 'Moving…' : 'Approve Date Move'}
      </button>
    </div>}

    {action === 'cancel' && <div className="mt-3 space-y-3 pl-1">
      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="min-w-0 rounded-xl bg-slate-50 p-3"><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">On the schedule</dt><dd className="mt-0.5 break-words font-bold text-slate-900">{formatWorkDate(row.workDate)} · {assignee}</dd></div>
        <div className="min-w-0 rounded-xl border border-rose-200 bg-rose-50/80 p-3"><dt className="text-[11px] font-semibold uppercase tracking-wide text-rose-700">Requested change</dt><dd className="mt-0.5 break-words font-bold text-rose-900">Cancel &amp; remove from schedule</dd></div>
      </dl>
      <p className="text-sm text-slate-600">Nothing changes until you approve. Only this date is cancelled; other dates remain untouched.</p>
      <button type="button" className="field-button !min-h-[48px] inline-flex w-full items-center justify-center gap-2 bg-rose-600 px-4 text-white hover:bg-rose-700 sm:w-auto" disabled={disabled} onClick={() => onApprove(row, { mode: 'approve' })}
        aria-label={`Approve cancellation for ${place} on ${formatWorkDate(row.workDate)}`}>
        {working ? <Spinner /> : <CalendarX2 className="h-4 w-4 shrink-0" aria-hidden />}{working ? 'Cancelling…' : 'Approve Cancellation'}
      </button>
    </div>}

    {!compact && <details className="mt-3 min-w-0 pl-1 text-xs text-slate-500"><summary className="cursor-pointer py-1 font-semibold">Source details</summary><p className="mt-1 break-all">Message: {row.deliveryId}</p><p className="mt-1 break-words">{row.summary}</p></details>}
  </article>;
}

/* ───────────────────────── Non-actionable record ───────────────────────── */

const neutralAccent = 'border-slate-200 before:from-slate-300 before:to-slate-400';

function RecordCard({ row }: { row: Update }) {
  const action = actionOf(row);
  const dismissed = row.state === 'ignored' && !!row.reviewer;
  const body = row.state === 'stale'
    ? 'The job changed before approval, so nothing was applied. Check the schedule and adjust it there if needed.'
    : row.state === 'review'
      ? `${row.summary} No job was changed — match it on the schedule if it needs action.`
      : row.state === 'approved'
        ? action === 'schedule' ? `Clean confirmed for ${formatWorkDate(row.workDate)}${row.schedule?.assignee ? ` with ${row.schedule.assignee}` : ''}.`
          : action === 'reschedule' ? `Moved from ${formatWorkDate(row.previousWorkDate)} to ${formatWorkDate(row.workDate)}.`
            : `Cancelled and removed from the active schedule. Other dates remain untouched.`
        : dismissed ? `Dismissed / marked handled — no schedule change. Original notice: ${row.summary}` : row.summary;
  return <article className={`animate-fade-in relative min-w-0 overflow-hidden rounded-2xl border bg-white p-4 pl-5 shadow-sm before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-gradient-to-b ${row.action ? actionAccent[action] : neutralAccent}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5"><ProviderPill provider={row.provider} /><p className="break-words text-xs font-medium text-slate-500">{mailboxLabel(row.mailboxId)} · {formatReceived(row.receivedAt)}</p></div>
        <h3 className="mt-1 break-words font-bold text-slate-900">{row.jobId || row.unit ? `${placeLabel(row)} · ${formatWorkDate(row.workDate)}` : 'Incoming notice'}</h3>
      </div>
      <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${stateTones[row.state]}`}>{dismissed ? 'Marked handled' : stateLabels[row.state]}</span>
    </div>
    <p className="mt-2 break-words text-sm text-slate-600">{body}</p>
    {row.reviewer && <p className="mt-1 break-words text-xs text-slate-500">Reviewed by {row.reviewer}{row.reviewedAt ? ` · ${new Date(row.reviewedAt).toLocaleString()}` : ''}</p>}
    <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
      <details className="min-w-0 text-xs text-slate-500"><summary className="cursor-pointer py-2">Source details</summary><p className="mt-1 break-all">Message: {row.deliveryId}</p><p className="break-words">{row.summary}</p></details>
      {row.jobId && <Link to={jobLink(row)} className={`${linkStyle} shrink-0`}>Open job timeline <ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>}
    </div>
  </article>;
}

/* ───────────────────────── Review / stale: resolve or dismiss ───────────────────────── */

type ResolveMode = UpdateAction;
type ResolveArgs = { mode: ResolveMode; propertyId?: string; jobId?: string; workDate?: string; assigneeId?: string; isBackToBack?: boolean };
type ResolveRequest = { args: ResolveArgs; message: string; day?: string };
type ResolvableJob = { _id: string; scheduledStart: number; workDate: string; timezone: string; jobType: string; assigneeName?: string; additionalAssigneeNames: string[]; isBackToBack: boolean; providerJobId?: string };
type PropertyName = { _id: string; name: string };

const resolveModes: { mode: ResolveMode; label: string; icon: ReactNode }[] = [
  { mode: 'schedule', label: 'Schedule Clean', icon: <CalendarPlus className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden /> },
  { mode: 'reschedule', label: 'Move Job', icon: <CalendarClock className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden /> },
  { mode: 'cancel', label: 'Cancel Job', icon: <CalendarX2 className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden /> },
];
const actionButton = 'field-button !min-h-[48px] inline-flex w-full items-center justify-center gap-2 px-4 sm:w-auto';
const fieldLabel = 'block min-w-0 text-xs font-semibold text-slate-600';

function summaryDates(summary: string) {
  return summary.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [];
}

function todayLocal() {
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(Date.now());
}

function inferMode(row: Update): ResolveMode {
  if (row.action) return row.action;
  if (/\bcancel/i.test(row.summary)) return 'cancel';
  if (/\b(?:reschedul|move[sd]?\b|moving\b|date change)/i.test(row.summary)) return 'reschedule';
  return 'schedule';
}

function jobOptionLabel(job: ResolvableJob) {
  const crew = [job.assigneeName, ...job.additionalAssigneeNames].filter(Boolean).join(' + ') || 'Unassigned';
  const time = new Date(job.scheduledStart).toLocaleTimeString(undefined, { timeZone: job.timezone, hour: 'numeric', minute: '2-digit' });
  const type = job.jobType.charAt(0) + job.jobType.slice(1).toLowerCase().replace('_', ' ');
  return `${formatWorkDate(job.workDate)} ${time} · ${type} · ${crew}${job.isBackToBack ? ' · B2B' : ''}${job.providerJobId ? ` · ${job.providerJobId}` : ''}`;
}

function ResolvePanel({ id, row, holder, cleaners, disabled, working, onSubmit }: {
  id: string;
  row: Update;
  holder: string;
  cleaners: StaffMember[] | undefined;
  disabled: boolean;
  working: boolean;
  onSubmit: (request: ResolveRequest) => void;
}) {
  const dates = summaryDates(row.summary);
  const [mode, setMode] = useState<ResolveMode>(() => inferMode(row));
  const [propertyId, setPropertyId] = useState(row.propertyId ?? '');
  const [search, setSearch] = useState('');
  const [workDate, setWorkDate] = useState(() => row.workDate ?? dates[dates.length - 1] ?? todayLocal());
  const [assigneeId, setAssigneeId] = useState('');
  const [backToBack, setBackToBack] = useState(false);
  const [jobId, setJobId] = useState('');
  // Mounted only while the card is expanded, so neither subscription runs for collapsed cards.
  const properties = useQuery(api.properties.listAdminNames, { includeArchived: false }) as PropertyName[] | undefined;
  const needsJob = mode !== 'schedule';
  const jobs = useQuery(api.workOrderUpdates.listResolvableJobs, needsJob && propertyId ? { propertyId } : 'skip') as ResolvableJob[] | undefined;

  const term = search.trim().toLowerCase();
  const shownProperties = (properties ?? []).filter(property => !term || property._id === propertyId || property.name.toLowerCase().includes(term));
  const place = properties?.find(property => property._id === propertyId)?.name ?? placeLabel(row);
  const anchor = mode === 'cancel' ? row.workDate ?? dates[dates.length - 1] : row.previousWorkDate ?? (dates.length > 1 ? dates[0] : undefined);
  const selectedJob = jobs?.find(job => job._id === jobId) ?? jobs?.find(job => job.workDate === anchor) ?? jobs?.[0];
  const cleanerOptions = (cleaners ?? []).filter(member => member.isActive && member.role === 'CLEANER');
  const cleanerName = cleanerOptions.find(member => member._id === assigneeId)?.name ?? holder;
  const ready = !!propertyId && (mode === 'schedule' ? !!workDate : !!selectedJob && (mode === 'cancel' || !!workDate));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready) return;
    if (mode === 'schedule') {
      onSubmit({
        args: { mode, propertyId, workDate, ...(assigneeId ? { assigneeId } : {}), ...(backToBack ? { isBackToBack: true } : {}) },
        message: `${place}: clean scheduled for ${formatWorkDate(workDate)} with ${cleanerName}${backToBack ? ' · back-to-back, arrive by 4:00 PM' : ''}. Email resolved.`,
        day: workDate,
      });
    } else if (selectedJob && mode === 'reschedule') {
      onSubmit({ args: { mode, jobId: selectedJob._id, workDate }, message: `${place}: moved from ${formatWorkDate(selectedJob.workDate)} to ${formatWorkDate(workDate)}. Crew unchanged. Email resolved.`, day: workDate });
    } else if (selectedJob) {
      onSubmit({ args: { mode, jobId: selectedJob._id }, message: `${place}: ${formatWorkDate(selectedJob.workDate)} clean cancelled. Other dates remain untouched. Email resolved.`, day: selectedJob.workDate });
    }
  }

  const jobSelect = <label className={fieldLabel}>Open scheduled job
    <select className="input mt-1" value={selectedJob?._id ?? ''} onChange={event => setJobId(event.target.value)} disabled={disabled || !jobs?.length}>
      {!propertyId ? <option value="">Choose a property first</option> : jobs === undefined ? <option value="">Loading jobs…</option> : !jobs.length && <option value="">No open scheduled jobs</option>}
      {jobs?.map(job => <option key={job._id} value={job._id}>{jobOptionLabel(job)}</option>)}
    </select>
  </label>;
  const dateInput = (label: string) => <label className={fieldLabel}>{label}
    <input type="date" className="input mt-1" value={workDate} required onChange={event => setWorkDate(event.target.value)} disabled={disabled} />
  </label>;

  return <form id={id} onSubmit={submit} className="animate-fade-in mt-3 min-w-0 space-y-3 rounded-xl border border-violet-100 bg-violet-50/40 p-3 sm:p-4">
    <div role="group" aria-label="Resolution" className="grid grid-cols-3 gap-1.5">
      {resolveModes.map(item => <button key={item.mode} type="button" aria-pressed={item.mode === mode} disabled={disabled} onClick={() => setMode(item.mode)}
        className={`inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 text-center text-xs font-bold leading-tight sm:text-sm ${item.mode === mode ? 'bg-violet-700 text-white shadow-sm' : 'border border-violet-200 bg-white text-violet-800 hover:border-violet-400'}`}>
        {item.icon}<span className="min-w-0">{item.label}</span>
      </button>)}
    </div>

    <div className="grid gap-3 sm:grid-cols-2">
      <label className={fieldLabel}>Find property
        <input type="search" className="input mt-1" placeholder="Type to filter…" value={search} onChange={event => setSearch(event.target.value)} disabled={disabled} />
      </label>
      <label className={fieldLabel}>Property
        <select className="input mt-1" value={propertyId} onChange={event => { setPropertyId(event.target.value); setJobId(''); }} disabled={disabled || properties === undefined} required>
          <option value="">{properties === undefined ? 'Loading properties…' : shownProperties.length ? 'Choose a property…' : 'No matching properties'}</option>
          {shownProperties.map(property => <option key={property._id} value={property._id}>{property.name}</option>)}
        </select>
      </label>
    </div>

    {mode === 'schedule' && <>
      <div className="grid gap-3 sm:grid-cols-2">
        {dateInput('Clean date')}
        <label className={fieldLabel}>Cleaner
          <select className="input mt-1" value={assigneeId} onChange={event => setAssigneeId(event.target.value)} disabled={disabled || cleaners === undefined}>
            <option value="">Default: {holder}</option>
            {cleanerOptions.map(member => <option key={member._id} value={member._id}>{member.name}</option>)}
          </select>
        </label>
      </div>
      <label className="flex min-h-[44px] items-center gap-3 text-sm font-semibold text-slate-700">
        <input type="checkbox" checked={backToBack} onChange={event => setBackToBack(event.target.checked)} disabled={disabled} />
        <span className="min-w-0">Back-to-back turnover · 4:00 PM arrival deadline</span>
      </label>
      <button type="submit" className={`${actionButton} primary`} disabled={disabled || !ready}>
        {working ? <Spinner /> : <CalendarPlus className="h-4 w-4 shrink-0" aria-hidden />}{working ? 'Scheduling…' : 'Schedule Clean & Resolve'}
      </button>
    </>}

    {mode === 'reschedule' && <>
      <div className="grid gap-3 sm:grid-cols-2">{jobSelect}{dateInput('New date')}</div>
      {propertyId && jobs?.length === 0 && <p className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between">
        <span className="min-w-0">This property has no open scheduled jobs to move.</span>
        <button type="button" className="field-button secondary !min-h-[44px] w-full px-3 text-sm sm:w-auto" onClick={() => setMode('schedule')}>Schedule a new clean instead</button>
      </p>}
      <button type="submit" className={`${actionButton} primary`} disabled={disabled || !ready}>
        {working ? <Spinner /> : <CalendarClock className="h-4 w-4 shrink-0" aria-hidden />}{working ? 'Moving…' : 'Move Job & Resolve'}
      </button>
    </>}

    {mode === 'cancel' && <>
      {jobSelect}
      <p className="text-sm text-slate-600">Cancels only this clean; other dates remain untouched.</p>
      <button type="submit" className={`${actionButton} bg-rose-600 text-white hover:bg-rose-700`} disabled={disabled || !ready}>
        {working ? <Spinner /> : <CalendarX2 className="h-4 w-4 shrink-0" aria-hidden />}{working ? 'Cancelling…' : 'Cancel Job & Resolve'}
      </button>
    </>}
  </form>;
}

function ReviewCard({ row, holder, cleaners, busy, compact, onDismiss, onResolve }: {
  row: Update;
  holder: string;
  cleaners: StaffMember[] | undefined;
  busy: string | null;
  compact: boolean;
  onDismiss: (row: Update) => Promise<string | null>;
  onResolve: (row: Update, request: ResolveRequest) => Promise<string | null>;
}) {
  const [open, setOpen] = useState(false);
  const [running, setRunning] = useState<'dismiss' | 'resolve' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const panelId = `resolve-${row.id}`;
  const disabled = busy !== null;
  const stale = row.state === 'stale';
  const heading = row.jobId || row.unit ? `${placeLabel(row)} · ${formatWorkDate(row.workDate)}` : 'Incoming notice';

  async function run(kind: 'dismiss' | 'resolve', task: () => Promise<string | null>) {
    setRunning(kind);
    setError(null);
    try { setError(await task()); } finally { setRunning(null); }
  }

  return <article aria-labelledby={`${panelId}-title`} className={`animate-slide-up relative min-w-0 overflow-hidden rounded-2xl border bg-white p-4 pl-5 shadow-sm before:absolute before:inset-y-0 before:left-0 before:w-1.5 before:bg-gradient-to-b before:content-[''] sm:p-5 sm:pl-6 ${stale ? 'border-amber-200 before:from-amber-400 before:to-orange-400' : 'border-violet-200 before:from-violet-400 before:to-fuchsia-400'}`}>
    <div className="flex flex-wrap items-center gap-1.5">
      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${stateTones[row.state]}`}>{stateLabels[row.state]}</span>
      <ProviderPill provider={row.provider} />
      <p className="min-w-0 break-words text-xs font-medium text-slate-500">{mailboxLabel(row.mailboxId)} · {formatReceived(row.receivedAt)}</p>
    </div>
    <h3 id={`${panelId}-title`} className="mt-1.5 break-words text-lg font-bold leading-tight text-slate-900">{heading}</h3>
    <p className="mt-1.5 break-words text-sm font-medium text-slate-800">{row.summary}</p>
    <p className="mt-1 break-words text-sm text-slate-600">{stale
      ? 'The job changed before this was applied, so nothing changed. Match it to the right job, or mark it handled.'
      : 'No job was changed yet. Match it to a property and job, or mark it handled if nothing needs to happen.'}</p>

    <div className="mt-3 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
      <button type="button" className={`${actionButton} primary`} aria-expanded={open} aria-controls={panelId} disabled={running === 'dismiss'} onClick={() => setOpen(value => !value)}>
        <Sparkles className="h-4 w-4 shrink-0" aria-hidden />Resolve &amp; Match…<ChevronDown className={`h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      <button type="button" className={`${actionButton} secondary`} disabled={disabled} onClick={() => void run('dismiss', () => onDismiss(row))}>
        {running === 'dismiss' ? <Spinner /> : <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />}{running === 'dismiss' ? 'Marking handled…' : 'Dismiss / Mark Handled'}
      </button>
    </div>

    {open && <ResolvePanel id={panelId} row={row} holder={holder} cleaners={cleaners} disabled={disabled} working={running === 'resolve'}
      onSubmit={request => void run('resolve', () => onResolve(row, request))} />}
    {error && <p role="alert" className="mt-3 flex items-start gap-2 break-words rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span className="min-w-0">{error}</span></p>}

    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3">
      {!compact ? <details className="min-w-0 text-xs text-slate-500"><summary className="cursor-pointer py-2">Source details</summary><p className="mt-1 break-all">Message: {row.deliveryId}</p></details> : <span />}
      <Link to="/schedule" className={`${linkStyle} shrink-0`}>Open Schedule <ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>
    </div>
  </article>;
}

function MailboxCommandBar({ status, holder, celebration, onImport }: { status?: MailboxesStatus; holder: string; celebration: number; onImport: () => void }) {
  const { edition } = useEdition();
  const spatial = edition === 'edition-2';
  const syncGmail = useAction(api.workOrderUpdates.syncGmail);
  const syncPrivate = useAction(api.privateEmailSync.syncPrivateEmail);
  const syncBoth = useAction(api.privateEmailSync.syncAllMailboxes);
  const [checking, setChecking] = useState<Mailbox | 'both' | null>(null);
  const [result, setResult] = useState<Feedback | null>(null);
  async function check(channel: Mailbox | 'both') {
    setChecking(channel);
    setResult(null);
    try {
      const sync = channel === 'both' ? syncBoth : channel === 'private-email' ? syncPrivate : syncGmail;
      const outcome = await sync({}) as { ok: boolean; imported: number; message: string };
      if (outcome.imported > 0) onImport();
      setResult({ tone: outcome.ok ? 'success' : 'warning', message: outcome.message });
    } catch (error) {
      setResult({ tone: 'warning', message: friendlyError(error, 'Mailbox check failed. Try again or record an email below.') });
    } finally { setChecking(null); }
  }
  const privateEmail = status?.privateEmail;
  return <section aria-label="Mailbox intake" className={spatial ? 'min-w-0 rounded-3xl border border-cyan-200 bg-gradient-to-br from-cyan-50 via-white to-brand-50 p-4 shadow-sm sm:p-5' : 'min-w-0 rounded-2xl border border-brand-200 bg-white p-4 shadow-sm'}>
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <DazzleButterfly className="shrink-0" interactive size={spatial ? 'lg' : 'md'} celebrateKey={celebration} />
        <div className="min-w-0"><p className="text-[11px] font-bold uppercase tracking-[0.18em] text-cyan-700">Email operations</p><h3 className="text-xl font-bold text-slate-900">Mailbox intake</h3></div>
      </div>
      <button type="button" className="field-button primary inline-flex w-full items-center justify-center gap-2 px-5 sm:w-auto" disabled={!!checking || !status} onClick={() => void check('both')}>
        {checking === 'both' ? <Spinner /> : <RefreshCw className="h-4 w-4 shrink-0" aria-hidden />}{checking === 'both' ? 'Syncing mailboxes…' : 'Sync Both Mailboxes'}
      </button>
    </div>
    <div className="mt-4 grid gap-3 md:grid-cols-2">
      {(['great-ocean-gmail', 'private-email'] as const).map(channel => {
        const gmail = channel === 'great-ocean-gmail';
        const connector = gmail ? status?.gmail : privateEmail;
        return <article key={channel} className={spatial ? 'flex min-w-0 flex-col items-start rounded-2xl border border-white bg-white/85 p-4 shadow-sm ring-1 ring-cyan-100' : 'flex min-w-0 flex-col items-start rounded-xl border border-slate-200 bg-slate-50 p-3.5'}>
          <p className="flex items-center gap-2 text-xs font-semibold text-slate-600"><span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${!connector ? 'bg-slate-300' : connector.configured ? 'bg-emerald-500' : 'bg-amber-400'}`} />{!connector ? 'Checking configuration…' : connector.configured ? 'Configured' : 'Setup needed'}</p>
          <h4 className="mt-2 flex items-center gap-2 break-words font-bold text-slate-900">{gmail ? <MailCheck className="h-5 w-5 shrink-0 text-cyan-700" aria-hidden /> : <Mail className="h-5 w-5 shrink-0 text-brand-700" aria-hidden />}{connector?.label ?? mailboxLabel(channel)}</h4>
          <div className="mb-3 mt-1 w-full min-w-0 flex-1 break-words text-sm text-slate-600">{gmail ? status?.gmail.detail ?? 'OAuth 2.0 · Breezeway & Track' : <><p>IMAP: {privateEmail?.imapHost ?? 'mail.privateemail.com'} · Port {privateEmail?.imapPort ?? 993} · {privateEmail?.encryption ?? 'SSL'}</p><p>SMTP: {privateEmail?.smtpHost ?? 'mail.privateemail.com'}</p>{privateEmail?.accountHint && <p className="break-all">{privateEmail.accountHint}</p>}</>}</div>
          <button className="field-button secondary inline-flex w-full items-center justify-center px-4 text-sm sm:w-auto" type="button" disabled={!!checking || !connector} onClick={() => void check(channel)}>{checking === channel ? 'Checking…' : gmail ? 'Check Gmail' : 'Check Private Email'}</button>
        </article>;
      })}
    </div>
    <p className="mt-3 flex items-start gap-2 text-sm text-slate-600"><Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden /><span className="min-w-0">New cleans are held by <strong>{holder}</strong>. Date moves and cancellations wait for your approval.</span></p>
    <div role="status">{result && <p className={`mt-3 break-words rounded-xl border p-3 text-sm ${feedbackTones[result.tone]}`}>{result.message}</p>}</div>
  </section>;
}

/* ───────────────────────── Intake: quick test + manual record ───────────────────────── */

type DraftEmail = { mailboxId: Mailbox; deliveryId: string; providerJobId: string; message: string };
const emptyDraft: DraftEmail = { mailboxId: 'great-ocean-gmail', deliveryId: '', providerJobId: '', message: '' };

function newRunSuffix() {
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

function lifecycleEmails(suffix: string, mailboxId: Mailbox): { key: string; label: string; icon: ReactNode; tone: string; draft: DraftEmail }[] {
  const ref = suffix.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
  const task = `BW-101-DEC12${mailboxId === 'private-email' ? '-PE' : ''}${ref ? `-${ref}` : ''}`;
  const header = (subject: string) => `From: Breezeway <notifications@breezeway.io>\nTo: ${mailboxLabel(mailboxId)}\nSubject: ${subject}\n\n`;
  const sampleDraft = { ...emptyDraft, mailboxId, providerJobId: task };
  return [
    {
      key: 'schedule', label: '1. Email: Schedule Clean (to Victoria)', tone: 'from-emerald-500 to-cyan-500', icon: <CalendarPlus className="h-4 w-4" aria-hidden />,
      draft: { ...sampleDraft, message: `${header(`New task scheduled: Departure Clean – Atlantic Villa 101 (${task})`)}A new Departure Clean has been scheduled.\n\nTask ID: ${task}\nProperty: Atlantic Villa 101\nUnit: 101\nTask type: Departure Clean\nScheduled date: 2026-12-12\nProvider: Breezeway\n\nPlease schedule a cleaner for this turnover.` },
    },
    {
      key: 'reschedule', label: '2. Email: Move Clean Date (Dec 12 to Dec 15)', tone: 'from-amber-500 to-violet-500', icon: <CalendarClock className="h-4 w-4" aria-hidden />,
      draft: { ...sampleDraft, message: `${header(`Task rescheduled: Departure Clean – Atlantic Villa 101 (${task})`)}This task has been rescheduled to a new date.\n\nTask ID: ${task}\nProperty: Atlantic Villa 101\nUnit: 101\nTask type: Departure Clean\nPrevious date: 2026-12-12\nNew date: 2026-12-15\nProvider: Breezeway\n\nPlease move the clean from 2026-12-12 to 2026-12-15.` },
    },
    {
      key: 'cancel', label: '3. Email: Cancel Clean', tone: 'from-rose-500 to-pink-500', icon: <CalendarX2 className="h-4 w-4" aria-hidden />,
      draft: { ...sampleDraft, message: `${header(`Task cancelled: Departure Clean – Atlantic Villa 101 (${task})`)}This task has been cancelled.\n\nTask ID: ${task}\nProperty: Atlantic Villa 101\nUnit: 101\nTask type: Departure Clean\nScheduled date: 2026-12-15\nProvider: Breezeway\n\nPlease cancel the clean on 2026-12-15.` },
    },
  ];
}

function useRecordRequest() {
  const record = useMutation(api.workOrderUpdates.recordRequest);
  return async (draft: DraftEmail) => {
    const deliveryId = draft.deliveryId.trim();
    const providerJobId = draft.providerJobId.trim();
    // Only send optional keys when filled; the backend auto-generates a stable reference otherwise.
    const args: { mailboxId: Mailbox; message: string; deliveryId?: string; providerJobId?: string } = {
      mailboxId: draft.mailboxId,
      message: draft.message.trim(),
      ...(deliveryId ? { deliveryId } : {}),
      ...(providerJobId ? { providerJobId } : {}),
    };
    return record(args);
  };
}

type GuidedRun = { waitingFor: string; remaining: DraftEmail[] };

function IntakeStudio({ guided, onGuide, onImport }: { guided: GuidedRun | null; onGuide: (run: GuidedRun | null) => void; onImport: () => void }) {
  const submitRequest = useRecordRequest();
  const [draft, setDraft] = useState<DraftEmail>(emptyDraft);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Feedback | null>(null);
  const [suffix, setSuffix] = useState(newRunSuffix);
  const [testMailbox, setTestMailbox] = useState<Mailbox>('great-ocean-gmail');
  const steps = useMemo(() => lifecycleEmails(suffix, testMailbox), [suffix, testMailbox]);

  async function send(key: string, payload: DraftEmail, after?: (id: string) => void) {
    if (!payload.message.trim()) { setNotice({ tone: 'warning', message: 'Paste the email text first — the rest is optional.' }); return; }
    setBusy(key);
    setNotice(null);
    try {
      const id = await submitRequest(payload);
      after?.(id);
      onImport();
      setNotice({ tone: 'success', message: `Email recorded from ${mailboxLabel(payload.mailboxId)}. Check the decision or review card below.` });
    } catch (error) {
      setNotice({ tone: 'warning', message: friendlyError(error, 'That email couldn’t be recorded. Nothing was changed — check the text and try again.') });
    } finally { setBusy(null); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send('form', draft, () => setDraft(emptyDraft));
  }

  return <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
    <section aria-label="Quick test lifecycle" className="min-w-0 rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50/80 via-white to-white p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-700"><FlaskConical className="h-5 w-5" aria-hidden /></span>
        <div className="min-w-0">
          <h3 className="font-bold text-slate-900">Quick Test Lifecycle</h3>
          <p className="text-xs text-slate-600">Send realistic Breezeway emails for Atlantic Villa 101, then approve each card below. Run them in order.</p>
        </div>
      </div>
      <fieldset className="mt-3 min-w-0" disabled={busy !== null || !!guided}>
        <legend className="text-xs font-semibold text-slate-600">Test mailbox</legend>
        <div className="mt-1.5 flex flex-wrap gap-1.5">{(['great-ocean-gmail', 'private-email'] as const).map(channel => <button type="button" key={channel} aria-pressed={channel === testMailbox} onClick={() => setTestMailbox(channel)} className={channel === testMailbox ? 'min-h-[44px] rounded-full bg-violet-700 px-3.5 text-xs font-bold text-white' : 'min-h-[44px] rounded-full border border-violet-200 bg-white px-3.5 text-xs font-bold text-violet-700'}>{mailboxLabel(channel)}</button>)}</div>
      </fieldset>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 text-xs font-semibold text-slate-600 sm:flex-none">Test run reference
          <input className="input mt-1 w-full min-w-0 font-mono uppercase sm:w-36" value={suffix} maxLength={12} onChange={event => setSuffix(event.target.value)} aria-describedby="lifecycle-ref-hint" />
        </label>
        <button type="button" className="field-button ghost shrink-0 px-3 text-sm" onClick={() => setSuffix(newRunSuffix())}>New run</button>
      </div>
      <p id="lifecycle-ref-hint" className="mt-1.5 break-words text-[11px] text-slate-500">Task <span className="break-all font-mono">{steps[0]?.draft.providerJobId}</span> · change the reference to start a fresh 3-step test.</p>
      <div className="mt-3 rounded-xl border border-violet-100 bg-white p-3">
        <p className="mb-2 text-xs text-slate-600">{guided ? 'Run started. Approve the current test card to receive the next email.' : 'Start all three steps with a fresh reference. The next test email arrives only after you approve the previous decision.'}</p>
        {guided ? <button type="button" className="field-button secondary w-full px-4 text-sm sm:w-auto" onClick={() => onGuide(null)}>Stop guided run</button> : <button type="button" className="field-button primary w-full px-4 text-sm sm:w-auto" disabled={!!busy} onClick={() => {
          const reference = newRunSuffix();
          setSuffix(reference);
          const [first, ...rest] = lifecycleEmails(reference, testMailbox);
          if (first) void send('guided', first.draft, id => onGuide({ waitingFor: id, remaining: rest.map(step => step.draft) }));
        }}>Start 3-step lifecycle</button>}
      </div>
      <ol className="mt-3 space-y-2">
        {steps.map(step => <li key={step.key} className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
          <button type="button" disabled={busy !== null || !!guided} onClick={() => void send(step.key, step.draft)}
            className={`inline-flex min-h-[44px] w-full min-w-0 items-center gap-2 rounded-xl bg-gradient-to-r ${step.tone} px-3.5 py-2 text-left text-xs font-bold leading-snug text-white shadow-sm transition-transform motion-reduce:transition-none hover:-translate-y-0.5 disabled:opacity-60 disabled:hover:translate-y-0 sm:flex-1 sm:px-4 sm:text-sm`}>
            <span className="shrink-0">{busy === step.key ? <Spinner /> : step.icon}</span><span className="min-w-0 break-words">{step.label}</span>
          </button>
          <button type="button" className="min-h-[44px] shrink-0 self-end px-2.5 text-xs font-semibold text-violet-700 hover:underline sm:self-auto" onClick={() => { setDraft(step.draft); setNotice({ tone: 'info', message: 'Loaded into the form — edit anything, then press Record email.' }); }}>Edit first</button>
        </li>)}
      </ol>
    </section>

    <section aria-label="Paste or record incoming email" className="min-w-0 rounded-2xl border border-border bg-white p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><Send className="h-5 w-5" aria-hidden /></span>
        <div className="min-w-0"><h3 className="font-bold text-slate-900">Paste or Record Incoming Email</h3><p className="text-xs text-slate-600">Paste the email as-is. New cleans reserve a slot; date moves and cancellations wait for approval.</p></div>
      </div>
      <form className="mt-3 grid gap-3 text-sm sm:grid-cols-2" onSubmit={submit}>
        <label className="min-w-0 text-xs font-semibold text-slate-600">Source mailbox
          <select className="input mt-1 min-w-0 max-w-full" value={draft.mailboxId} onChange={event => setDraft(current => ({ ...current, mailboxId: event.target.value === 'private-email' ? 'private-email' : 'great-ocean-gmail' }))}>
            <option value="great-ocean-gmail">Great Ocean Gmail</option><option value="private-email">Business Private Email (mail.privateemail.com)</option>
          </select>
        </label>
        <label className="min-w-0 text-xs font-semibold text-slate-600">Message reference <span className="font-normal text-slate-400">(optional — auto-detected)</span>
          <input className="input mt-1 min-w-0 max-w-full" maxLength={300} placeholder="e.g. <CAF…@mail.gmail.com>" value={draft.deliveryId} onChange={event => setDraft(current => ({ ...current, deliveryId: event.target.value }))} />
        </label>
        <label className="min-w-0 text-xs font-semibold text-slate-600 sm:col-span-2">Breezeway / Track ID <span className="font-normal text-slate-400">(optional)</span>
          <input className="input mt-1 min-w-0 max-w-full" maxLength={100} placeholder="e.g. #BW-123" value={draft.providerJobId} onChange={event => setDraft(current => ({ ...current, providerJobId: event.target.value }))} />
        </label>
        <label className="min-w-0 text-xs font-semibold text-slate-600 sm:col-span-2">Email text
          <textarea className="input mt-1 min-w-0 max-w-full font-normal" rows={5} maxLength={32000} value={draft.message} onChange={event => setDraft(current => ({ ...current, message: event.target.value }))}
            placeholder="Paste the Breezeway or Track email. Include the action, unit and date; leave out guest details and access codes." />
        </label>
        <div className="flex flex-col gap-2 sm:col-span-2 sm:flex-row sm:flex-wrap sm:items-center">
          <button type="submit" className="field-button primary inline-flex w-full items-center justify-center gap-2 px-5 sm:w-auto" disabled={busy !== null || !draft.message.trim()}>{busy === 'form' ? <Spinner /> : <Send className="h-4 w-4 shrink-0" aria-hidden />}{busy === 'form' ? 'Recording…' : 'Record email'}</button>
          {(draft.message || draft.deliveryId || draft.providerJobId) && <button type="button" className="field-button ghost w-full px-3 sm:w-auto" onClick={() => setDraft(emptyDraft)}>Clear</button>}
        </div>
      </form>
    </section>

    <div role="status" aria-live="polite" className="min-w-0 lg:col-span-2">{notice && <p className={`animate-fade-in break-words rounded-xl border px-3 py-2 text-sm font-medium ${feedbackTones[notice.tone]}`}>{notice.message}</p>}</div>
  </div>;
}

/* ───────────────────────── Desk ───────────────────────── */

export function WorkOrderDesk({ view, jobId }: { view: View; jobId?: string }) {
  const [filter, setFilter] = useState<DecisionFilter>('All');
  const filterable = view === 'inbox' || view === 'history';
  const queryView = view === 'history' && filter !== 'All' ? (filter === 'Pending Decisions' ? 'pending' : filter === 'Applied' ? 'history' : 'inbox') : view;
  const rows = useQuery(api.workOrderUpdates.list, { view: queryView, ...(jobId ? { jobId } : {}) }) as Update[] | undefined;
  const status = useQuery(api.workOrderUpdates.mailboxesStatus, {}) as MailboxesStatus | undefined;
  const staff = useQuery(api.users.listActiveStaff) as StaffMember[] | undefined;
  const approve = useMutation(api.workOrderUpdates.approve);
  const dismissUpdate = useMutation(api.workOrderUpdates.dismiss);
  const resolveUpdate = useMutation(api.workOrderUpdates.resolveReview);
  const record = useRecordRequest();
  const [guided, setGuided] = useState<GuidedRun | null>(null);
  const [celebration, setCelebration] = useState(0);
  const celebrate = () => setCelebration(count => count + 1);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const compact = view === 'today';
  const holder = status?.defaultAssigneeName?.trim() || DEFAULT_HOLDER;
  const holderFirst = holder.split(/\s+/)[0] || holder;

  const ordered = useMemo(() => {
    const list = rows ?? [];
    if (!compact) return list;
    const rank = (row: Update) => (row.state === 'pending' ? 0 : row.state === 'review' ? 1 : 2);
    return [...list].sort((left, right) => rank(left) - rank(right) || right.receivedAt - left.receivedAt);
  }, [rows, compact]);
  const pendingCount = ordered.filter(row => row.state === 'pending').length;
  const reviewCount = ordered.filter(row => row.state === 'review').length;
  const visible = compact ? ordered.slice(0, 3) : filterable ? ordered.filter(row => matchesFilter(row.state, filter)) : ordered;
  const hidden = compact ? Math.max(0, ordered.length - visible.length) : 0;

  async function apply(row: Update, options: { assigneeId?: string; assigneeName?: string; mode: 'assign' | 'keep' | 'approve' }) {
    setBusy(row.id);
    setFeedback(null);
    const place = placeLabel(row);
    const day = formatWorkDate(row.workDate);
    try {
      const result = await approve(options.assigneeId ? { updateId: row.id, assigneeId: options.assigneeId } : { updateId: row.id });
      if (result === 'stale') {
        if (guided?.waitingFor === row.id) setGuided(null);
        setFeedback({ tone: 'warning', row, message: `${place}: the job changed since this email arrived, so nothing was applied. Check it on the schedule.` });
        return;
      }
      const action = actionOf(row);
      const message = action === 'schedule'
        ? options.mode === 'assign' ? `${place} on ${day} is now assigned to ${options.assigneeName ?? 'the selected cleaner'}.` : `Confirmed — ${holderFirst} keeps ${place} on ${day}.`
        : action === 'reschedule' ? `${place} moved from ${formatWorkDate(row.previousWorkDate)} to ${day}. Assignee unchanged.`
          : `${place} on ${day}: cancelled and removed from the active schedule. Other dates remain untouched.`;
      setFeedback({ tone: 'success', row, message });
      celebrate();
      if (guided?.waitingFor === row.id) {
        const [next, ...remaining] = guided.remaining;
        setGuided(null);
        if (next) {
          try {
            const waitingFor = await record(next);
            setGuided({ waitingFor, remaining });
            setFeedback({ tone: 'success', row, message: `${message} Next test email recorded.` });
          } catch {
            setFeedback({ tone: 'warning', row, message: `${message} The next test email could not be recorded. Continue using the individual test steps.` });
          }
        }
      }
    } catch (error) {
      setFeedback({ tone: 'warning', row, message: friendlyError(error, 'That approval didn’t go through. Nothing was changed — refresh and try again.') });
    } finally { setBusy(null); }
  }

  async function markHandled(row: Update): Promise<string | null> {
    setBusy(row.id);
    setFeedback(null);
    try {
      await dismissUpdate({ updateId: row.id });
      setFeedback({ tone: 'success', message: `${placeLabel(row)}: marked handled — no schedule change. It stays in Decision history.` });
      celebrate();
      return null;
    } catch (error) {
      return friendlyError(error, 'Couldn’t mark that email handled. Nothing changed — refresh and try again.');
    } finally { setBusy(null); }
  }

  async function resolveReview(row: Update, { args, message, day }: ResolveRequest): Promise<string | null> {
    setBusy(row.id);
    setFeedback(null);
    try {
      const result = await resolveUpdate({ updateId: row.id, ...args }) as { jobId: string };
      setFeedback({ tone: 'success', message, row: { ...row, jobId: result.jobId, workDate: day, schedule: null } });
      celebrate();
      return null;
    } catch (error) {
      return friendlyError(error, 'That didn’t go through. Nothing was changed — refresh and try again.');
    } finally { setBusy(null); }
  }

  const heading = compact ? 'Actionable Steps' : jobId ? 'Requests for this job' : view === 'history' ? 'Decision history' : view === 'pending' ? 'Review Changes' : 'Work Order Inbox';

  return <section className="space-y-4" aria-label="Work-order updates">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-700">{compact ? '1st priority · Work orders' : 'Email operations · Work orders'}</p>
        <h2 className="mt-0.5 flex items-center gap-2 text-xl font-bold text-slate-900">
          {(view !== 'inbox' || jobId) && <DazzleButterfly interactive size="sm" celebrateKey={celebration} />}
          {heading}
          {compact && rows !== undefined && pendingCount + reviewCount > 0 && <span className="rounded-full bg-brand-600 px-2.5 py-0.5 text-xs font-bold text-white" aria-label={`${pendingCount} decisions, ${reviewCount} to review`}>{pendingCount + reviewCount}</span>}
        </h2>
      </div>
      <nav className="flex flex-wrap gap-x-4" aria-label="Work-order views">
        {!compact && <Link to="/" className={linkStyle}>Today</Link>}
        {(view !== 'inbox' || jobId) && <Link to="/admin/inbox" className={linkStyle}><Inbox className="h-4 w-4" aria-hidden />Inbox</Link>}
        {view !== 'pending' && <Link to="/admin/review-changes" className={linkStyle}>Review Changes</Link>}
        {view !== 'history' && <Link to="/admin/review-changes?show=history" className={linkStyle}>Decision history</Link>}
      </nav>
    </div>

    {view === 'inbox' && !jobId && <><MailboxCommandBar status={status} holder={holderFirst} celebration={celebration} onImport={celebrate} /><IntakeStudio guided={guided} onGuide={setGuided} onImport={() => { setFilter('All'); celebrate(); }} /></>}

    {filterable && <div role="group" aria-label="Filter work orders" className="-mx-1 flex items-center gap-1.5 overflow-x-auto whitespace-nowrap px-1 pb-1 scrollbar-none sm:flex-wrap sm:overflow-visible sm:pb-0">{decisionFilters.map(item => <button key={item} type="button" aria-pressed={item === filter} onClick={() => setFilter(item)} className={item === filter ? 'min-h-[44px] shrink-0 rounded-full bg-brand-700 px-3.5 text-xs font-bold text-white sm:px-4' : 'min-h-[44px] shrink-0 rounded-full border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:border-brand-300 sm:px-4'}>{item}</button>)}</div>}

    <div role="status" aria-live="polite">{feedback && <div className={`animate-fade-in flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm font-medium ${feedbackTones[feedback.tone]}`}>
      <span className="flex min-w-0 items-start gap-2 break-words">{feedback.tone === 'success' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}<span className="min-w-0">{feedback.message}</span></span>
      {feedback.row?.jobId && <Link className={`${linkStyle} shrink-0`} to={jobLink(feedback.row)}>View in schedule <ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>}
    </div>}</div>

    {!rows ? <div className="space-y-2" role="status" aria-label="Loading work-order updates"><div className="skeleton h-28 rounded-2xl" />{!compact && <div className="skeleton h-28 rounded-2xl" />}</div>
      : !visible.length ? compact
        ? <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-cyan-50 p-4"><CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" aria-hidden /><div><p className="font-bold text-emerald-900">All clear</p><p className="text-sm text-emerald-800/80">No incoming work-order changes need a decision.</p></div></div>
        : <ButterflyEmptyState heading={filterable && filter !== 'All' ? `No matches: ${filter}` : view === 'history' ? 'No decisions yet' : 'No requests yet'} description={filterable && filter !== 'All' ? 'Choose another filter to see other work orders.' : view === 'history' ? 'Approved changes and stale requests will appear here.' : 'Emails appear here as soon as they are checked or recorded.'} />
        : <div className={compact ? 'grid gap-3' : 'space-y-3'}>
          {visible.map(row => row.state === 'pending'
            ? <DecisionCard key={row.id} row={row} holder={holderFirst} cleaners={staff} busy={busy} onApprove={(target, options) => void apply(target, options)} compact={compact} />
            : row.state === 'review' || row.state === 'stale'
              ? <ReviewCard key={row.id} row={row} holder={holderFirst} cleaners={staff} busy={busy} compact={compact} onDismiss={markHandled} onResolve={resolveReview} />
              : <RecordCard key={row.id} row={row} />)}
        </div>}

    {compact && hidden > 0 && <Link className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-dashed border-brand-300 bg-brand-50/50 px-4 text-sm font-bold text-brand-700 transition-colors motion-reduce:transition-none hover:bg-brand-50" to="/admin/inbox">
      <span className="rounded-full bg-brand-600 px-2 py-0.5 text-xs text-white">+{hidden}</span>more in the Work Order Inbox <ArrowRight className="h-4 w-4" aria-hidden />
    </Link>}
  </section>;
}

export function WorkOrderPage({ view }: { view: 'inbox' | 'history' }) {
  const [params] = useSearchParams();
  return <div className="animate-fade-in"><WorkOrderDesk view={view === 'history' && params.get('show') !== 'history' ? 'pending' : view} jobId={params.get('job') ?? undefined} /></div>;
}
