import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from 'convex/react';
import { api } from 'convex/_generated/api';
import { ButterflyEmptyState } from '@/components/ButterflyEmptyState';

type Update = { id: string; state: 'pending' | 'approved' | 'stale' | 'review' | 'ignored'; summary: string; jobId?: string; unit?: string; workDate?: string; mailboxId: string; deliveryId: string; receivedAt: number; reviewedAt?: number; reviewer?: string; schedule: { property?: string; start: number; status: string; timezone: string; assignee?: string } | null };
type View = 'today' | 'inbox' | 'pending' | 'history';
const labels = { pending: 'Approval needed', approved: 'Cancellation approved', stale: 'Job changed', review: 'Match needs review', ignored: 'No schedule change' };
type Mailbox = 'great-ocean-gmail' | 'namecheap-mail';
const linkStyle = 'inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline';
function jobLink(row: Update) {
  // Schedule days are property-local, so derive the day in the property's timezone rather than the browser's.
  const day = row.schedule
    ? new Intl.DateTimeFormat('en-CA', { timeZone: row.schedule.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(row.schedule.start)
    : row.workDate;
  return `/schedule?jobId=${encodeURIComponent(row.jobId ?? '')}${day ? `&on=${day}` : ''}#dispatch-drawer`;
}
function RecordRequest() {
  const record = useMutation(api.workOrderUpdates.recordRequest);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const text = (name: string) => { const value = fields.get(name); return typeof value === 'string' ? value : ''; };
    // Send exactly the validator's keys; a blank provider ID stays '' (the backend treats it as unknown).
    const args: { mailboxId: Mailbox; deliveryId: string; providerJobId: string; message: string } = {
      mailboxId: text('mailboxId') === 'namecheap-mail' ? 'namecheap-mail' : 'great-ocean-gmail',
      deliveryId: text('deliveryId').trim(),
      providerJobId: text('providerJobId').trim(),
      message: text('message').trim(),
    };
    if (!args.deliveryId || !args.message) { setNotice('Enter a message reference and the work-order notice.'); return; }
    setBusy(true);
    try {
      await record(args);
      form.reset();
      setNotice('Request recorded or already in Inbox. No job was changed.');
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not record request.'); }
    finally { setBusy(false); }
  }
  return <details className="rounded-2xl border border-border bg-white p-4">
    <summary className="cursor-pointer py-2 font-semibold text-brand-700">Record an incoming request</summary>
    <form className="mt-4 grid gap-3 text-sm sm:grid-cols-2" onSubmit={submit}>
      <label>Source mailbox<select name="mailboxId" className="input mt-1"><option value="great-ocean-gmail">Great Ocean Gmail</option><option value="namecheap-mail">Namecheap</option></select></label>
      <label>Message reference<input name="deliveryId" className="input mt-1" required maxLength={100} /></label>
      <label>Provider work-order ID, if known<input name="providerJobId" className="input mt-1" maxLength={64} /></label>
      <label className="sm:col-span-2">Work-order notice<textarea name="message" className="input mt-1" rows={3} required maxLength={4000} placeholder="Include the requested action, unit and full work date. Omit guest details and access codes." /></label>
      <div><button type="submit" className="field-button secondary px-4" disabled={busy}>{busy ? 'Recording…' : 'Record request'}</button></div>
      <p className="self-center text-slate-600" role="status">{notice || 'Manual entry only. No mailbox is connected.'}</p>
    </form>
  </details>;
}

export function WorkOrderDesk({ view, jobId }: { view: View; jobId?: string }) {
  const rows = useQuery(api.workOrderUpdates.list, { view, ...(jobId ? { jobId } : {}) }) as Update[] | undefined;
  const approve = useMutation(api.workOrderUpdates.approve);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; row: Update } | null>(null);
  const compact = view === 'today';
  const visible = compact ? (rows ?? []).slice(0, 1) : rows ?? [];
  async function apply(row: Update) {
    setBusy(row.id);
    try {
      const result = await approve({ updateId: row.id });
      setFeedback({ row, message: result === 'approved' ? `Unit ${row.unit}: the ${row.workDate} work order is cancelled. Other visits are unchanged.` : 'The job changed since this request. Nothing was cancelled.' });
    } catch (error) { setFeedback({ row, message: error instanceof Error ? error.message : 'Approval failed. Refresh before trying again.' }); }
    finally { setBusy(null); }
  }
  return <section className="space-y-3" aria-label="Work-order updates">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Work orders</p>
        <h2 className="text-xl font-bold">{compact ? 'What changed?' : jobId ? 'Requests for this job' : view === 'history' ? 'Decision history' : view === 'pending' ? 'Review Changes' : 'Inbox'}</h2></div>
      <nav className="flex flex-wrap gap-4" aria-label="Work-order views">
        {!compact && <Link to="/" className={linkStyle}>Today</Link>}
        {(view !== 'inbox' || jobId) && <Link to="/admin/inbox" className={linkStyle}>Inbox</Link>}
        {view !== 'pending' && <Link to="/admin/review-changes" className={linkStyle}>Review Changes</Link>}
        {view !== 'history' && <Link to="/admin/review-changes?show=history" className={linkStyle}>Decision history</Link>}
      </nav>
    </div>
    {view === 'inbox' && !jobId && <RecordRequest />}
    <div role="status" aria-live="polite">{feedback && <p className="rounded-xl border border-border bg-white p-3 text-sm">{feedback.message} {feedback.row.jobId && <Link className={linkStyle} to={jobLink(feedback.row)}>View job in schedule</Link>}</p>}</div>
    {!rows ? <p role="status">Loading updates…</p> : !visible.length ? compact ? <p className="rounded-2xl border border-border bg-white p-4 text-sm text-slate-600">No incoming work-order changes need attention.</p> : <ButterflyEmptyState heading={view === 'history' ? 'No decisions yet' : 'No requests yet'} description={view === 'history' ? 'Approved changes and stale requests will appear here.' : 'Requests appear here when they are recorded.'} /> : visible.map(row => <article key={row.id} className="space-y-3 rounded-2xl border border-border bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-semibold text-slate-500">{row.mailboxId === 'great-ocean-gmail' ? 'Great Ocean Gmail' : 'Namecheap'} · {new Date(row.receivedAt).toLocaleDateString()}</p>
        <h3 className="mt-1 text-lg font-bold">{row.jobId ? `Unit ${row.unit} · ${row.workDate}` : 'Incoming notice'}</h3></div>
        <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">{labels[row.state]}</span></div>
      {row.schedule && <p className="text-sm text-slate-600">{row.schedule.property} · {new Date(row.schedule.start).toLocaleString(undefined, { timeZone: row.schedule.timezone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })} · {row.schedule.assignee ?? 'Unassigned'}</p>}
      {row.state === 'pending' ? <><dl className="grid gap-2 sm:grid-cols-2"><div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-600">On the schedule</dt><dd className="font-semibold">{row.schedule?.status === 'SCHEDULED' ? 'Scheduled work order' : row.schedule?.status.toLowerCase().replace('_', ' ') ?? 'Job unavailable'}</dd></div><div className="rounded-xl bg-brand-50 p-3"><dt className="text-xs text-brand-700">Requested change</dt><dd className="font-semibold">Cancel this visit only</dd></div></dl>
        <p className="text-sm text-slate-600">Nothing changes until you approve. Approving cancels only this visit; other visits stay scheduled.</p>
        <button type="button" className="field-button primary px-4" disabled={busy !== null} aria-label={`Approve cancellation for unit ${row.unit ?? ''} on ${row.workDate ?? 'this date'}`} onClick={() => void apply(row)}>{busy === row.id ? 'Applying…' : 'Approve cancellation'}</button></> : <p className="text-sm text-slate-600">{row.state === 'stale' ? 'The schedule changed before approval. No cancellation was applied.' : row.state === 'review' ? `${row.summary} No job was changed. Check the schedule and update it there if needed.` : row.summary}</p>}
      {row.reviewer && <p className="text-sm text-slate-600">Reviewed by {row.reviewer}{row.reviewedAt ? ` · ${new Date(row.reviewedAt).toLocaleString()}` : ''}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2"><details className="min-w-0 text-xs text-slate-600"><summary className="cursor-pointer py-2">Source details</summary><p className="mt-1 break-all">Message: {row.deliveryId}</p><p>{row.summary}</p></details>
        {row.jobId && <Link to={jobLink(row)} className={linkStyle}>Open job timeline →</Link>}</div>
    </article>)}
    {compact && rows && rows.length > 1 && <Link className={linkStyle} to="/admin/inbox">See other incoming requests →</Link>}
  </section>;
}

export function WorkOrderPage({ view }: { view: 'inbox' | 'history' }) {
  const [params] = useSearchParams();
  return <div className="animate-fade-in"><WorkOrderDesk view={view === 'history' && params.get('show') !== 'history' ? 'pending' : view} jobId={params.get('job') ?? undefined} /></div>;
}
