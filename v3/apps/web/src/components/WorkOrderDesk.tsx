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
type Mailbox = 'great-ocean-gmail' | 'namecheap-mail';
type GmailStatus = { configured: boolean; mailboxLabel: string; defaultAssigneeName: string | null };
type GmailSyncResult = { ok: boolean; configured: boolean; imported: number; message: string };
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
  return mailboxId === 'great-ocean-gmail' ? 'Great Ocean Gmail' : mailboxId === 'namecheap-mail' ? 'Namecheap' : mailboxId;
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
    return <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-emerald-500 to-cyan-500 px-3 py-1 text-xs font-bold text-white shadow-sm">
      <CalendarPlus className="h-3.5 w-3.5" aria-hidden />Scheduled to {holder} · Assign Cleaner
    </span>;
  }
  if (action === 'reschedule') {
    return <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-amber-500 to-violet-500 px-3 py-1 text-xs font-bold text-white shadow-sm">
      <CalendarClock className="h-3.5 w-3.5" aria-hidden />Date move requested
    </span>;
  }
  return <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-rose-500 to-pink-500 px-3 py-1 text-xs font-bold text-white shadow-sm">
    <CalendarX2 className="h-3.5 w-3.5" aria-hidden />Cancellation requested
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

  return <article className={`animate-slide-up relative overflow-hidden rounded-2xl border bg-white p-4 shadow-sm transition-shadow motion-reduce:transition-none hover:shadow-md before:absolute before:inset-y-0 before:left-0 before:w-1.5 before:bg-gradient-to-b before:content-[''] sm:p-5 ${actionAccent[action]}`}>
    <div className="flex flex-wrap items-start justify-between gap-2 pl-1">
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <ActionBadge action={action} holder={holder} />
          <ProviderPill provider={row.provider} />
        </div>
        <h3 className="text-lg font-bold leading-tight text-slate-900">{place}</h3>
        <p className="text-xs font-medium text-slate-500">{mailboxLabel(row.mailboxId)} · received {formatReceived(row.receivedAt)}</p>
      </div>
      {row.jobId && !compact && <Link to={jobLink(row)} className={linkStyle}>Open job <ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>}
    </div>

    {action === 'schedule' && <div className="mt-3 space-y-3 pl-1">
      <dl className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-xl bg-emerald-50/70 p-3"><dt className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Clean date</dt><dd className="mt-0.5 font-bold text-slate-900">{formatWorkDate(row.workDate)}</dd></div>
        <div className="rounded-xl bg-cyan-50/70 p-3"><dt className="text-[11px] font-semibold uppercase tracking-wide text-cyan-700">Held by</dt><dd className="mt-0.5 font-bold text-slate-900">{assignee}</dd></div>
        <div className="rounded-xl bg-slate-50 p-3"><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Unit</dt><dd className="mt-0.5 font-bold text-slate-900">{row.unit ?? '—'}</dd></div>
      </dl>
      <p className="text-sm text-slate-600">Auto-scheduled on calendar under {holder} so this turnover is reserved. Pick a cleaner below to reassign, or confirm {holder}.</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="min-w-0 flex-1 text-xs font-semibold text-slate-600">
          Cleaner
          <select className="input mt-1" value={cleanerId} onChange={event => setCleanerId(event.target.value)} disabled={disabled || cleaners === undefined} aria-label={`Cleaner for ${place} on ${formatWorkDate(row.workDate)}`}>
            <option value="">{cleaners === undefined ? 'Loading cleaners…' : cleanerOptions.length ? 'Choose a cleaner…' : 'No active cleaners'}</option>
            {cleanerOptions.map(member => <option key={member._id} value={member._id}>{member.name}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="field-button primary inline-flex items-center justify-center gap-2 px-4" disabled={disabled || !cleanerId}
            onClick={() => onApprove(row, { mode: 'assign', assigneeId: cleanerId, assigneeName: chosen?.name })}>
            {working ? <Spinner /> : <UserCheck className="h-4 w-4" aria-hidden />}{working ? 'Assigning…' : 'Assign Cleaner'}
          </button>
          <button type="button" className="field-button secondary px-4" disabled={disabled} onClick={() => onApprove(row, { mode: 'keep' })}>
            Keep {holder}
          </button>
        </div>
      </div>
    </div>}

    {action === 'reschedule' && <div className="mt-3 space-y-3 pl-1">
      <div className="grid items-stretch gap-2 sm:grid-cols-[1fr_auto_1fr]">
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">From</p><p className="mt-0.5 font-bold text-slate-500 line-through decoration-amber-400/70">{formatWorkDate(row.previousWorkDate)}</p></div>
        <div className="flex items-center justify-center text-violet-500" aria-hidden><ArrowRight className="h-5 w-5 rotate-90 sm:rotate-0" /></div>
        <div className="rounded-xl border border-violet-200 bg-violet-50/70 p-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-violet-700">To</p><p className="mt-0.5 font-bold text-slate-900">{formatWorkDate(row.workDate)}</p></div>
      </div>
      <p className="text-sm text-slate-600">Assigned to <span className="font-semibold text-slate-800">{assignee}</span>. Approving moves only this clean; the assignee stays the same.</p>
      <button type="button" className="field-button primary inline-flex items-center justify-center gap-2 px-4" disabled={disabled} onClick={() => onApprove(row, { mode: 'approve' })}
        aria-label={`Approve date move for ${place} from ${formatWorkDate(row.previousWorkDate)} to ${formatWorkDate(row.workDate)}`}>
        {working ? <Spinner /> : <CalendarClock className="h-4 w-4" aria-hidden />}{working ? 'Moving…' : 'Approve Date Move'}
      </button>
    </div>}

    {action === 'cancel' && <div className="mt-3 space-y-3 pl-1">
      <dl className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl bg-slate-50 p-3"><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">On the schedule</dt><dd className="mt-0.5 font-bold text-slate-900">{formatWorkDate(row.workDate)} · {assignee}</dd></div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-3"><dt className="text-[11px] font-semibold uppercase tracking-wide text-rose-700">Requested change</dt><dd className="mt-0.5 font-bold text-rose-900">Cancel &amp; remove from schedule</dd></div>
      </dl>
      <p className="text-sm text-slate-600">Nothing changes until you approve. Only this date is cancelled; other dates remain untouched.</p>
      <button type="button" className="field-button inline-flex items-center justify-center gap-2 bg-rose-600 px-4 text-white hover:bg-rose-700" disabled={disabled} onClick={() => onApprove(row, { mode: 'approve' })}
        aria-label={`Approve cancellation for ${place} on ${formatWorkDate(row.workDate)}`}>
        {working ? <Spinner /> : <CalendarX2 className="h-4 w-4" aria-hidden />}{working ? 'Cancelling…' : 'Approve Cancellation'}
      </button>
    </div>}

    {!compact && <details className="mt-3 pl-1 text-xs text-slate-500"><summary className="cursor-pointer py-1 font-semibold">Source details</summary><p className="mt-1 break-all">Message: {row.deliveryId}</p><p className="mt-1">{row.summary}</p></details>}
  </article>;
}

/* ───────────────────────── Non-actionable record ───────────────────────── */

function RecordCard({ row }: { row: Update }) {
  const action = actionOf(row);
  const body = row.state === 'stale'
    ? 'The job changed before approval, so nothing was applied. Check the schedule and adjust it there if needed.'
    : row.state === 'review'
      ? `${row.summary} No job was changed — match it on the schedule if it needs action.`
      : row.state === 'approved'
        ? action === 'schedule' ? `Clean confirmed for ${formatWorkDate(row.workDate)}${row.schedule?.assignee ? ` with ${row.schedule.assignee}` : ''}.`
          : action === 'reschedule' ? `Moved from ${formatWorkDate(row.previousWorkDate)} to ${formatWorkDate(row.workDate)}.`
            : `Cancelled and removed from the active schedule. Other dates remain untouched.`
        : row.summary;
  return <article className="animate-fade-in rounded-2xl border border-border bg-white p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5"><ProviderPill provider={row.provider} /><p className="text-xs font-medium text-slate-500">{mailboxLabel(row.mailboxId)} · {formatReceived(row.receivedAt)}</p></div>
        <h3 className="mt-1 font-bold text-slate-900">{row.jobId || row.unit ? `${placeLabel(row)} · ${formatWorkDate(row.workDate)}` : 'Incoming notice'}</h3>
      </div>
      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${stateTones[row.state]}`}>{stateLabels[row.state]}</span>
    </div>
    <p className="mt-2 text-sm text-slate-600">{body}</p>
    {row.reviewer && <p className="mt-1 text-xs text-slate-500">Reviewed by {row.reviewer}{row.reviewedAt ? ` · ${new Date(row.reviewedAt).toLocaleString()}` : ''}</p>}
    <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
      <details className="min-w-0 text-xs text-slate-500"><summary className="cursor-pointer py-2">Source details</summary><p className="mt-1 break-all">Message: {row.deliveryId}</p><p>{row.summary}</p></details>
      {row.jobId && <Link to={jobLink(row)} className={linkStyle}>Open job timeline <ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>}
    </div>
  </article>;
}

/* ───────────────────────── Gmail connector ───────────────────────── */

function GmailConnectorBar({ status, holder }: { status: GmailStatus | undefined; holder: string }) {
  const syncGmail = useAction(api.workOrderUpdates.syncGmail);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<(Feedback & { detail?: string }) | null>(null);
  async function check() {
    setChecking(true);
    setResult(null);
    try {
      const outcome = await syncGmail({}) as GmailSyncResult;
      if (!outcome.configured) {
        setResult({ tone: 'info', message: 'Gmail isn’t connected on this deployment yet. Use the Quick Test buttons or paste an email below — approvals work exactly the same.', detail: outcome.message });
      } else if (!outcome.ok) {
        setResult({ tone: 'warning', message: 'Gmail couldn’t be reached just now. Nothing was changed — try again in a minute, or paste the email below.', detail: outcome.message });
      } else {
        setResult({ tone: 'success', message: outcome.message || (outcome.imported > 0 ? `Imported ${outcome.imported} new message${outcome.imported === 1 ? '' : 's'}.` : 'Gmail is up to date — no new work orders.') });
      }
    } catch {
      setResult({ tone: 'warning', message: 'Gmail didn’t answer this time. Nothing was changed — try again in a minute, or paste the email below.' });
    } finally { setChecking(false); }
  }
  const configured = status?.configured;
  return <section aria-label="Great Ocean Gmail connector" className="overflow-hidden rounded-2xl border border-cyan-200 bg-gradient-to-br from-cyan-50 via-white to-brand-50 p-4 shadow-sm sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-cyan-600 shadow-sm ring-1 ring-cyan-100">{configured ? <MailCheck className="h-5 w-5" aria-hidden /> : <Mail className="h-5 w-5" aria-hidden />}</span>
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-cyan-700">Email intake · auto-detects Breezeway &amp; Track</p>
          <p className="truncate font-bold text-slate-900">{status?.mailboxLabel ?? 'Great Ocean Gmail'}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-600">
            <span className={`inline-block h-2 w-2 rounded-full ${status === undefined ? 'bg-slate-300' : configured ? 'bg-emerald-500' : 'bg-amber-400'}`} aria-hidden />
            {status === undefined ? 'Checking connection…' : configured ? 'Connected — ready to check for new emails' : 'Not connected yet — paste or record emails below'}
          </p>
        </div>
      </div>
      <button type="button" className="field-button primary inline-flex items-center justify-center gap-2 px-5" onClick={() => void check()} disabled={checking}>
        {checking ? <Spinner /> : <RefreshCw className="h-4 w-4" aria-hidden />}{checking ? 'Checking Gmail…' : 'Check Gmail'}
      </button>
    </div>
    <p className="mt-3 flex items-start gap-2 rounded-xl bg-white/70 px-3 py-2 text-xs text-slate-600 ring-1 ring-cyan-100">
      <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-500" aria-hidden />
      <span>New cleans auto-schedule to <span className="font-semibold text-slate-800">{holder}</span> so the turnover is reserved. Date moves and cancellations wait here for your one-tap approval.</span>
    </p>
    <div role="status" aria-live="polite">{result && <div className={`animate-fade-in mt-3 rounded-xl border px-3 py-2 text-sm font-medium ${feedbackTones[result.tone]}`}><p>{result.message}</p>{result.detail && <details className="mt-1 text-xs font-normal opacity-80"><summary className="cursor-pointer">Setup details</summary><p className="mt-1 break-words">{result.detail}</p></details>}</div>}</div>
  </section>;
}

/* ───────────────────────── Intake: quick test + manual record ───────────────────────── */

type DraftEmail = { mailboxId: Mailbox; deliveryId: string; providerJobId: string; message: string };
const emptyDraft: DraftEmail = { mailboxId: 'great-ocean-gmail', deliveryId: '', providerJobId: '', message: '' };

function newRunSuffix() {
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

function lifecycleEmails(suffix: string): { key: string; label: string; icon: ReactNode; tone: string; draft: DraftEmail }[] {
  const ref = suffix.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
  const task = ref ? `BW-101-DEC12-${ref}` : 'BW-101-DEC12';
  const header = (subject: string) => `From: Breezeway <notifications@breezeway.io>\nTo: Great Ocean Operations\nSubject: ${subject}\n\n`;
  return [
    {
      key: 'schedule', label: '1. Email: Schedule Clean (→ Victoria)', tone: 'from-emerald-500 to-cyan-500', icon: <CalendarPlus className="h-4 w-4" aria-hidden />,
      draft: { ...emptyDraft, providerJobId: task, message: `${header(`New task scheduled: Departure Clean – Atlantic Villa 101 (${task})`)}A new Departure Clean has been scheduled.\n\nTask ID: ${task}\nProperty: Atlantic Villa 101\nUnit: 101\nTask type: Departure Clean\nScheduled date: 2026-12-12\nProvider: Breezeway\n\nPlease schedule a cleaner for this turnover.` },
    },
    {
      key: 'reschedule', label: '2. Email: Move Clean Date (Dec 12 → Dec 15)', tone: 'from-amber-500 to-violet-500', icon: <CalendarClock className="h-4 w-4" aria-hidden />,
      draft: { ...emptyDraft, providerJobId: task, message: `${header(`Task rescheduled: Departure Clean – Atlantic Villa 101 (${task})`)}This task has been rescheduled to a new date.\n\nTask ID: ${task}\nProperty: Atlantic Villa 101\nUnit: 101\nTask type: Departure Clean\nPrevious date: 2026-12-12\nNew date: 2026-12-15\nProvider: Breezeway\n\nPlease move the clean from 2026-12-12 to 2026-12-15.` },
    },
    {
      key: 'cancel', label: '3. Email: Cancel Clean', tone: 'from-rose-500 to-pink-500', icon: <CalendarX2 className="h-4 w-4" aria-hidden />,
      draft: { ...emptyDraft, providerJobId: task, message: `${header(`Task cancelled: Departure Clean – Atlantic Villa 101 (${task})`)}This task has been cancelled.\n\nTask ID: ${task}\nProperty: Atlantic Villa 101\nUnit: 101\nTask type: Departure Clean\nScheduled date: 2026-12-15\nProvider: Breezeway\n\nPlease cancel the clean on 2026-12-15.` },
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

function IntakeStudio() {
  const submitRequest = useRecordRequest();
  const [draft, setDraft] = useState<DraftEmail>(emptyDraft);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Feedback | null>(null);
  const [suffix, setSuffix] = useState(newRunSuffix);
  const steps = useMemo(() => lifecycleEmails(suffix), [suffix]);

  async function send(key: string, payload: DraftEmail, after?: () => void) {
    if (!payload.message.trim()) { setNotice({ tone: 'warning', message: 'Paste the email text first — the rest is optional.' }); return; }
    setBusy(key);
    setNotice(null);
    try {
      await submitRequest(payload);
      after?.();
      setNotice({ tone: 'success', message: 'Email recorded. If it matches a Great Ocean clean, the decision card appears below in a moment.' });
    } catch (error) {
      setNotice({ tone: 'warning', message: friendlyError(error, 'That email couldn’t be recorded. Nothing was changed — check the text and try again.') });
    } finally { setBusy(null); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send('form', draft, () => setDraft(emptyDraft));
  }

  return <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
    <section aria-label="Quick test lifecycle" className="rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50/80 via-white to-white p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-700"><FlaskConical className="h-5 w-5" aria-hidden /></span>
        <div className="min-w-0">
          <h3 className="font-bold text-slate-900">Quick Test Lifecycle (Great Ocean Breezeway)</h3>
          <p className="text-xs text-slate-600">Send realistic Breezeway emails for Atlantic Villa 101, then approve each card below. Run them in order.</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-xs font-semibold text-slate-600">Test run reference
          <input className="input mt-1 w-32 font-mono uppercase" value={suffix} maxLength={12} onChange={event => setSuffix(event.target.value)} aria-describedby="lifecycle-ref-hint" />
        </label>
        <button type="button" className="field-button ghost px-3 text-sm" onClick={() => setSuffix(newRunSuffix())}>New run</button>
      </div>
      <p id="lifecycle-ref-hint" className="mt-1 text-[11px] text-slate-500">Task <span className="font-mono">{steps[0]?.draft.providerJobId}</span> · change the reference to start a fresh 3-step test.</p>
      <ol className="mt-3 space-y-2">
        {steps.map(step => <li key={step.key} className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy !== null} onClick={() => void send(step.key, step.draft)}
            className={`inline-flex min-h-11 flex-1 items-center gap-2 rounded-xl bg-gradient-to-r ${step.tone} px-4 py-2 text-left text-sm font-bold text-white shadow-sm transition-transform motion-reduce:transition-none hover:-translate-y-0.5 disabled:opacity-60 disabled:hover:translate-y-0`}>
            {busy === step.key ? <Spinner /> : step.icon}{step.label}
          </button>
          <button type="button" className="min-h-11 px-2 text-xs font-semibold text-violet-700 hover:underline" onClick={() => { setDraft(step.draft); setNotice({ tone: 'info', message: 'Loaded into the form — edit anything, then press Record email.' }); }}>Edit first</button>
        </li>)}
      </ol>
    </section>

    <section aria-label="Paste or record incoming email" className="rounded-2xl border border-border bg-white p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><Send className="h-5 w-5" aria-hidden /></span>
        <div><h3 className="font-bold text-slate-900">Paste or Record Incoming Email</h3><p className="text-xs text-slate-600">Paste the email as-is. We detect the action, unit and date — nothing changes until you approve.</p></div>
      </div>
      <form className="mt-3 grid gap-3 text-sm sm:grid-cols-2" onSubmit={submit}>
        <label className="text-xs font-semibold text-slate-600">Source mailbox
          <select className="input mt-1" value={draft.mailboxId} onChange={event => setDraft(current => ({ ...current, mailboxId: event.target.value === 'namecheap-mail' ? 'namecheap-mail' : 'great-ocean-gmail' }))}>
            <option value="great-ocean-gmail">Great Ocean Gmail</option><option value="namecheap-mail">Namecheap</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600">Message reference <span className="font-normal text-slate-400">(optional — auto-detected)</span>
          <input className="input mt-1" maxLength={300} placeholder="e.g. <CAF…@mail.gmail.com>" value={draft.deliveryId} onChange={event => setDraft(current => ({ ...current, deliveryId: event.target.value }))} />
        </label>
        <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Breezeway / Track ID <span className="font-normal text-slate-400">(optional)</span>
          <input className="input mt-1" maxLength={100} placeholder="e.g. #BW-123" value={draft.providerJobId} onChange={event => setDraft(current => ({ ...current, providerJobId: event.target.value }))} />
        </label>
        <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Email text
          <textarea className="input mt-1 font-normal" rows={5} maxLength={32000} value={draft.message} onChange={event => setDraft(current => ({ ...current, message: event.target.value }))}
            placeholder="Paste the Breezeway or Track email. Include the action, unit and date; leave out guest details and access codes." />
        </label>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <button type="submit" className="field-button primary inline-flex items-center justify-center gap-2 px-5" disabled={busy !== null || !draft.message.trim()}>{busy === 'form' ? <Spinner /> : <Send className="h-4 w-4" aria-hidden />}{busy === 'form' ? 'Recording…' : 'Record email'}</button>
          {(draft.message || draft.deliveryId || draft.providerJobId) && <button type="button" className="field-button ghost px-3" onClick={() => setDraft(emptyDraft)}>Clear</button>}
        </div>
      </form>
    </section>

    <div role="status" aria-live="polite" className="lg:col-span-2">{notice && <p className={`animate-fade-in rounded-xl border px-3 py-2 text-sm font-medium ${feedbackTones[notice.tone]}`}>{notice.message}</p>}</div>
  </div>;
}

/* ───────────────────────── Desk ───────────────────────── */

export function WorkOrderDesk({ view, jobId }: { view: View; jobId?: string }) {
  const rows = useQuery(api.workOrderUpdates.list, { view, ...(jobId ? { jobId } : {}) }) as Update[] | undefined;
  const gmailStatus = useQuery(api.workOrderUpdates.gmailStatus, {}) as GmailStatus | undefined;
  const staff = useQuery(api.users.listActiveStaff) as StaffMember[] | undefined;
  const approve = useMutation(api.workOrderUpdates.approve);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const compact = view === 'today';
  const holder = gmailStatus?.defaultAssigneeName?.trim() || DEFAULT_HOLDER;
  const holderFirst = holder.split(/\s+/)[0] || holder;

  const ordered = useMemo(() => {
    const list = rows ?? [];
    if (!compact) return list;
    const rank = (row: Update) => (row.state === 'pending' ? 0 : row.state === 'review' ? 1 : 2);
    return [...list].sort((left, right) => rank(left) - rank(right) || right.receivedAt - left.receivedAt);
  }, [rows, compact]);
  const pendingCount = ordered.filter(row => row.state === 'pending').length;
  const reviewCount = ordered.filter(row => row.state === 'review').length;
  const visible = compact ? ordered.slice(0, 3) : ordered;
  const hidden = compact ? Math.max(0, ordered.length - visible.length) : 0;

  async function apply(row: Update, options: { assigneeId?: string; assigneeName?: string; mode: 'assign' | 'keep' | 'approve' }) {
    setBusy(row.id);
    setFeedback(null);
    const place = placeLabel(row);
    const day = formatWorkDate(row.workDate);
    try {
      const result = await approve(options.assigneeId ? { updateId: row.id, assigneeId: options.assigneeId } : { updateId: row.id });
      if (result === 'stale') {
        setFeedback({ tone: 'warning', row, message: `${place}: the job changed since this email arrived, so nothing was applied. Check it on the schedule.` });
        return;
      }
      const action = actionOf(row);
      const message = action === 'schedule'
        ? options.mode === 'assign' ? `${place} on ${day} is now assigned to ${options.assigneeName ?? 'the selected cleaner'}.` : `Confirmed — ${holderFirst} keeps ${place} on ${day}.`
        : action === 'reschedule' ? `${place} moved from ${formatWorkDate(row.previousWorkDate)} to ${day}. Assignee unchanged.`
          : `${place} on ${day}: cancelled and removed from the active schedule. Other dates remain untouched.`;
      setFeedback({ tone: 'success', row, message });
    } catch (error) {
      setFeedback({ tone: 'warning', row, message: friendlyError(error, 'That approval didn’t go through. Nothing was changed — refresh and try again.') });
    } finally { setBusy(null); }
  }

  const heading = compact ? 'Actionable Steps' : jobId ? 'Requests for this job' : view === 'history' ? 'Decision history' : view === 'pending' ? 'Review Changes' : 'Work Order Inbox';

  return <section className="space-y-4" aria-label="Work-order updates">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-700">{compact ? '1st priority · Work orders' : 'Great Ocean · Work orders'}</p>
        <h2 className="mt-0.5 flex items-center gap-2 text-xl font-bold text-slate-900">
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

    {view === 'inbox' && !jobId && <><GmailConnectorBar status={gmailStatus} holder={holderFirst} /><IntakeStudio /></>}

    <div role="status" aria-live="polite">{feedback && <div className={`animate-fade-in flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm font-medium ${feedbackTones[feedback.tone]}`}>
      <span className="flex items-start gap-2">{feedback.tone === 'success' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}{feedback.message}</span>
      {feedback.row?.jobId && <Link className={linkStyle} to={jobLink(feedback.row)}>View in schedule <ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>}
    </div>}</div>

    {!rows ? <div className="space-y-2" role="status" aria-label="Loading work-order updates"><div className="skeleton h-28 rounded-2xl" />{!compact && <div className="skeleton h-28 rounded-2xl" />}</div>
      : !visible.length ? compact
        ? <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-cyan-50 p-4"><CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" aria-hidden /><div><p className="font-bold text-emerald-900">All clear</p><p className="text-sm text-emerald-800/80">No incoming work-order changes need a decision.</p></div></div>
        : <ButterflyEmptyState heading={view === 'history' ? 'No decisions yet' : 'No requests yet'} description={view === 'history' ? 'Approved changes and stale requests will appear here.' : 'Emails appear here as soon as they are checked or recorded.'} />
        : <div className={compact ? 'grid gap-3' : 'space-y-3'}>
          {visible.map(row => row.state === 'pending'
            ? <DecisionCard key={row.id} row={row} holder={holderFirst} cleaners={staff} busy={busy} onApprove={(target, options) => void apply(target, options)} compact={compact} />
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
