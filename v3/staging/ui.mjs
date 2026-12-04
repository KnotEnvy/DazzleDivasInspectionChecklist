// Dazzle HQ staging UI — synthetic, local-only preview.
//
// Vanilla ES module, no dependencies. Auto-mounts into the V3 web index's
// root div (`[data-stage-root]` or `#root`) when loaded in a browser.
// Talks only to same-origin endpoints of the local stage server:
//   GET/POST /api/session, GET /api/hq, POST /api/intake,
//   POST /api/propose, POST /api/approve
// All data shown is synthetic. Nothing here dispatches crews, sends
// messages, or touches billing/finance.

export const PERSONAS = Object.freeze([
  { id: 'owner', label: 'Owner', hint: 'Full HQ view · intake · approve' },
  { id: 'admin', label: 'Admin', hint: 'Full HQ view · intake · approve' },
  { id: 'agent', label: 'Agent', hint: 'Matched inbox facts · propose only' },
  { id: 'worker', label: 'Worker', hint: 'No HQ access — expect denial' },
]);

export const TABS = Object.freeze([
  { id: 'today', label: 'Today' },
  { id: 'inbox', label: 'Inbox' },
  { id: 'review', label: 'Review Changes' },
]);

export const SAMPLE_ID = 'cancel-507';

const PERSONA_IDS = new Set(PERSONAS.map((p) => p.id));
const MANAGER_ROLES = new Set(['owner', 'admin']);
const HQ_ROLES = new Set(['owner', 'admin', 'agent']);
const TAB_IDS = TABS.map((t) => t.id);
const STATUS_LABELS = { pending: 'Needs review', approved: 'Approved', stale: 'Stale' };
const PANEL_HEADING_ID = 'stage-panel-heading';

export const isManager = (actor) => !!actor && MANAGER_ROLES.has(actor.role);
export const hasHqAccess = (actor) => !!actor && HQ_ROLES.has(actor.role);
export const canProposeRole = (actor) => hasHqAccess(actor);
export const isProposable = (item) =>
  !!item && typeof item.disposition === 'string' && /^matched\b/i.test(item.disposition.trim());

// ---------------------------------------------------------------------------
// Tiny virtual DOM

export function h(tag, attrs, ...children) {
  const out = { tag, attrs: {}, on: {}, children: flatten(children, []) };
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'on') out.on = v || {};
    else out.attrs[k] = v;
  }
  return out;
}

function flatten(list, out) {
  for (const c of list) {
    if (c == null || c === false || c === true) continue;
    if (Array.isArray(c)) flatten(c, out);
    else out.push(typeof c === 'object' ? c : String(c));
  }
  return out;
}

const isText = (v) => typeof v === 'string';

function setAttr(el, k, v) {
  if (v == null || v === false) el.removeAttribute(k);
  else el.setAttribute(k, v === true ? '' : String(v));
}

function bindEvents(el, on) {
  el.__stageOn = on || {};
  el.__stageBound ||= new Set();
  for (const type of Object.keys(el.__stageOn)) {
    if (el.__stageBound.has(type)) continue;
    el.__stageBound.add(type);
    el.addEventListener(type, (ev) => el.__stageOn[type]?.(ev));
  }
}

export function createDom(v, doc) {
  if (isText(v)) return doc.createTextNode(v);
  const el = doc.createElement(v.tag);
  for (const [k, val] of Object.entries(v.attrs)) setAttr(el, k, val);
  bindEvents(el, v.on);
  for (const c of v.children) el.appendChild(createDom(c, doc));
  return el;
}

// Index-based patch: keeps element identity (focus, live regions) stable.
export function patchDom(parent, dom, oldV, newV, doc) {
  if (isText(oldV) && isText(newV)) {
    if (oldV !== newV) dom.nodeValue = newV;
    return dom;
  }
  if (isText(oldV) || isText(newV) || oldV.tag !== newV.tag) {
    const fresh = createDom(newV, doc);
    parent.replaceChild(fresh, dom);
    return fresh;
  }
  for (const k of Object.keys(oldV.attrs)) if (!(k in newV.attrs)) dom.removeAttribute(k);
  for (const [k, val] of Object.entries(newV.attrs)) if (oldV.attrs[k] !== val) setAttr(dom, k, val);
  bindEvents(dom, newV.on);
  const oldC = oldV.children;
  const newC = newV.children;
  const kids = Array.from(dom.childNodes);
  const common = Math.min(oldC.length, newC.length);
  for (let i = 0; i < common; i++) patchDom(dom, kids[i], oldC[i], newC[i], doc);
  for (let i = common; i < newC.length; i++) dom.appendChild(createDom(newC[i], doc));
  for (let i = kids.length - 1; i >= newC.length; i--) dom.removeChild(kids[i]);
  return dom;
}

// ---------------------------------------------------------------------------
// Data helpers

const arr = (v) => (Array.isArray(v) ? v : []);

export function normalizeActor(a) {
  if (!a || typeof a !== 'object' || typeof a.role !== 'string') return null;
  return { id: String(a.id ?? ''), role: a.role };
}

export function normalizeHq(d, actor = null) {
  const data = d && typeof d === 'object' ? d : {};
  // Only owner/admin get the job schedule and audit history. The server sends
  // agents empty arrays; render those as "not shared", never as "nothing to do".
  const full = actor ? isManager(actor) : true;
  return {
    jobs: full && Array.isArray(data.jobs) ? data.jobs : null, // null => not shared with this persona
    inbox: arr(data.inbox),
    proposals: arr(data.proposals),
    history: full && Array.isArray(data.history) ? data.history : null,
  };
}

// Trim trailing punctuation so server messages embed cleanly in a sentence.
const clause = (text) => String(text ?? '').trim().replace(/[.!\s]+$/, '');

export function humanizeAction(action) {
  const a = String(action ?? '').trim();
  if (!a) return 'did something';
  return a.replace(/[_-]+/g, ' ').toLowerCase();
}

export function formatStatus(status) {
  const s = String(status ?? '').trim();
  if (!s) return 'unknown';
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase().replace(/[_-]+/g, ' ');
}

export function localDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatWorkDate(workDate, todayKey) {
  if (typeof workDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(workDate)) return String(workDate ?? '—');
  if (workDate === todayKey) return 'Today';
  const d = new Date(`${workDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return workDate;
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function formatAt(at) {
  const d = new Date(at);
  if (at == null || Number.isNaN(d.getTime())) return String(at ?? '');
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

const byDate = (a, b) => String(a.workDate ?? '').localeCompare(String(b.workDate ?? ''));

export function todaySummary(hq) {
  const jobs = hq?.jobs?.filter(job => !['CANCELLED', 'COMPLETED'].includes(String(job.status).toUpperCase()));
  const proposals = arr(hq?.proposals);
  return {
    unassigned: jobs ? jobs.filter((j) => !j.assignedTo).sort(byDate) : null,
    inspections: jobs ? jobs.filter((j) => String(j.kind).toLowerCase() === 'inspection').sort(byDate) : null,
    pending: proposals.filter((p) => p.status === 'pending'),
    stale: proposals.filter((p) => p.status === 'stale'),
  };
}

function isDuplicateResponse(r) {
  if (r.status === 409 && /duplicate/i.test(r.error || '')) return true;
  const d = r.data;
  if (!d || typeof d !== 'object') return false;
  if (d.duplicate === true) return true;
  const fields = [d.status, d.disposition, d.result, d.item?.disposition, d.inbox?.disposition];
  return fields.some((f) => typeof f === 'string' && /duplicate/i.test(f));
}

// ---------------------------------------------------------------------------
// App state + actions

export function createStageApp({ fetch: fetchImpl = globalThis.fetch?.bind(globalThis), now = () => new Date() } = {}) {
  const listeners = new Set();
  let seq = 0;
  let state = {
    phase: 'loading', // 'loading' | 'ready'
    actor: null,
    hq: null,
    hqStatus: 'idle', // 'idle' | 'loading' | 'ready' | 'denied' | 'error'
    hqError: null,
    tab: 'today',
    busy: null,
    notice: null, // { kind: 'ok'|'info'|'error', text }
    focusId: null,
  };

  const set = (patch) => {
    state = { ...state, ...patch };
    for (const l of listeners) l(state);
  };

  async function request(method, path, body) {
    const headers = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    let res;
    try {
      res = await fetchImpl(path, {
        method,
        credentials: 'same-origin',
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      return { ok: false, status: 0, data: null, error: 'Local stage server is unreachable.' };
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    const error = res.ok ? null : (data && typeof data.error === 'string' && data.error) || `Request failed (${res.status})`;
    return { ok: res.ok, status: res.status, data, error };
  }

  async function loadSession() {
    const r = await request('GET', '/api/session');
    if (!r.ok) return { ok: false, actor: null, error: r.error };
    return { ok: true, actor: normalizeActor(r.data?.actor) };
  }

  async function loadHq(actor = state.actor) {
    const gen = ++seq;
    if (!actor) return set({ hq: null, hqStatus: 'idle', hqError: null });
    if (!hasHqAccess(actor)) {
      return set({ hq: null, hqStatus: 'denied', hqError: `The ${actor.role} persona has no HQ access.` });
    }
    if (!state.hq) set({ hqStatus: 'loading', hqError: null });
    const r = await request('GET', '/api/hq');
    if (gen !== seq) return;
    if (r.status === 401 || r.status === 403) set({ hq: null, hqStatus: 'denied', hqError: r.error });
    else if (!r.ok) set({ hq: null, hqStatus: 'error', hqError: r.error });
    else set({ hq: normalizeHq(r.data, actor), hqStatus: 'ready', hqError: null });
  }

  const defaultTab = (actor) => (actor?.role === 'agent' ? 'inbox' : 'today');

  async function run(key, fn) {
    if (state.busy) return false;
    set({ busy: key, notice: null });
    try {
      await fn();
    } catch (err) {
      set({ notice: { kind: 'error', text: `Unexpected error: ${err?.message || err}` } });
    } finally {
      set({ busy: null });
    }
    return true;
  }

  const app = {
    get state() {
      return state;
    },
    todayKey: () => localDateKey(now()),
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    view() {
      return view(state, app);
    },
    takeFocus() {
      const id = state.focusId;
      if (id) state = { ...state, focusId: null };
      return id;
    },

    async init() {
      return run('init', async () => {
        const s = await loadSession();
        set({ phase: 'ready', actor: s.actor, tab: defaultTab(s.actor) });
        if (!s.ok) return set({ notice: { kind: 'error', text: `Could not read session: ${clause(s.error)}.` } });
        await loadHq(s.actor);
      });
    },

    async selectPersona(persona) {
      return run(`persona:${persona}`, async () => {
        if (!PERSONA_IDS.has(persona)) {
          return set({ notice: { kind: 'error', text: `Unknown persona "${persona}".` } });
        }
        const r = await request('POST', '/api/session', { persona });
        if (!r.ok) return set({ notice: { kind: 'error', text: `Persona switch failed: ${clause(r.error)}.` } });
        const s = await loadSession();
        if (!s.ok) return set({ notice: { kind: 'error', text: `Could not read session: ${clause(s.error)}.` } });
        set({ actor: s.actor, hq: null, hqStatus: 'idle', hqError: null, tab: defaultTab(s.actor) });
        await loadHq(s.actor);
        if (!s.actor) return set({ notice: { kind: 'info', text: 'No persona is active.' } });
        const denied = state.hqStatus === 'denied';
        set({
          notice: {
            kind: denied ? 'info' : 'ok',
            text: denied
              ? `Switched to synthetic ${s.actor.role}. HQ access denied, as expected for this persona.`
              : `Switched to synthetic ${s.actor.role} (${s.actor.id}).`,
          },
        });
      });
    },

    setTab(tab, { focus = false } = {}) {
      if (!TAB_IDS.includes(tab)) return;
      set({ tab, focusId: focus ? `stage-tab-${tab}` : state.focusId });
    },

    onTabKeydown(ev) {
      const i = TAB_IDS.indexOf(state.tab);
      const map = {
        ArrowRight: (i + 1) % TAB_IDS.length,
        ArrowDown: (i + 1) % TAB_IDS.length,
        ArrowLeft: (i - 1 + TAB_IDS.length) % TAB_IDS.length,
        ArrowUp: (i - 1 + TAB_IDS.length) % TAB_IDS.length,
        Home: 0,
        End: TAB_IDS.length - 1,
      };
      if (!(ev.key in map)) return;
      ev.preventDefault?.();
      app.setTab(TAB_IDS[map[ev.key]], { focus: true });
    },

    async refresh() {
      return run('refresh', () => loadHq());
    },

    async intake() {
      return run('intake', async () => {
        const r = await request('POST', '/api/intake', { sample: SAMPLE_ID });
        await loadHq();
        if (isDuplicateResponse(r)) {
          return set({
            notice: { kind: 'info', text: `Sample ${SAMPLE_ID} was already received — handled as a duplicate.` },
          });
        }
        if (!r.ok) return set({ notice: { kind: 'error', text: `Intake failed: ${clause(r.error)}.` } });
        set({ notice: { kind: 'ok', text: `Sample message ${SAMPLE_ID} received into the Inbox.` } });
      });
    },

    async propose(inboxId) {
      return run(`propose:${inboxId}`, async () => {
        const r = await request('POST', '/api/propose', { inboxId });
        await loadHq();
        if (!r.ok) return set({ notice: { kind: 'error', text: `Could not propose a change: ${clause(r.error)}.` } });
        if (r.data?.duplicate === true) {
          return set({ notice: { kind: 'info', text: 'This change was already proposed. It is in Review Changes.' } });
        }
        set({ notice: { kind: 'ok', text: 'Change proposed. It is waiting in Review Changes.' } });
      });
    },

    async approve(proposalId) {
      return run(`approve:${proposalId}`, async () => {
        const r = await request('POST', '/api/approve', { proposalId });
        await loadHq();
        if (!r.ok) {
          const p = state.hq?.proposals.find((x) => x.id === proposalId);
          const stale = p?.status === 'stale' ? ' The job changed after this proposal, so it is now stale.' : '';
          return set({ notice: { kind: 'error', text: `Not approved: ${clause(r.error)}.${stale}` } });
        }
        set({ notice: { kind: 'ok', text: 'Change approved and applied to the synthetic job.' } });
      });
    },

    dismissNotice() {
      set({ notice: null });
    },
  };
  return app;
}

// ---------------------------------------------------------------------------
// Views

const sr = (text) => h('span', { class: 'stage-sr' }, text);

function banner() {
  return h(
    'div',
    { class: 'stage-banner', role: 'note', 'aria-label': 'Synthetic local preview' },
    h('strong', { class: 'stage-banner-title' }, 'Synthetic data · Local preview'),
    h(
      'span',
      { class: 'stage-banner-text' },
      'Fake jobs and personas on this machine only. Nothing here dispatches crews, sends messages, or touches billing.',
    ),
  );
}

function personaControl(state, app) {
  const actor = state.actor;
  return h(
    'section',
    { class: 'stage-persona', 'aria-labelledby': 'stage-persona-title' },
    h(
      'div',
      { class: 'stage-persona-head' },
      h('h2', { id: 'stage-persona-title', class: 'stage-h2' }, 'Persona'),
      h(
        'p',
        { class: 'stage-current', 'data-testid': 'current-actor' },
        actor
          ? ['Viewing as ', h('strong', {}, actor.role), actor.id ? ` · ${actor.id}` : '']
          : state.phase === 'loading'
            ? 'Checking session…'
            : 'No persona selected',
      ),
    ),
    h(
      'div',
      { class: 'stage-persona-options', role: 'group', 'aria-labelledby': 'stage-persona-title' },
      PERSONAS.map((p) =>
        h(
          'button',
          {
            type: 'button',
            class: 'stage-persona-btn',
            'data-persona': p.id,
            'aria-pressed': String(actor?.role === p.id),
            'aria-disabled': state.busy ? 'true' : null,
            'aria-describedby': `stage-persona-hint-${p.id}`,
            on: { click: () => app.selectPersona(p.id) },
          },
          h('span', { class: 'stage-persona-name' }, p.label),
          h('span', { class: 'stage-persona-hint', id: `stage-persona-hint-${p.id}` }, p.hint),
        ),
      ),
    ),
  );
}

function noticeRegions(state, app) {
  const n = state.notice;
  const isErr = n?.kind === 'error';
  return h(
    'div',
    { class: 'stage-notices' },
    h(
      'div',
      { class: 'stage-live', role: 'status', 'aria-live': 'polite', 'data-kind': !isErr && n ? n.kind : null },
      !isErr && n ? n.text : '',
    ),
    h('div', { class: 'stage-alert', role: 'alert', 'data-kind': isErr ? 'error' : null }, isErr ? n.text : ''),
    n
      ? h(
          'button',
          { type: 'button', class: 'stage-link-btn stage-dismiss', on: { click: () => app.dismissNotice() } },
          'Dismiss message',
        )
      : null,
  );
}

function card(attrs, ...children) {
  return h('li', { class: 'stage-card', ...attrs }, ...children);
}

function meta(...parts) {
  return h('p', { class: 'stage-meta' }, parts.filter(Boolean).join(' · '));
}

function chip(text, kind) {
  return h('span', { class: 'stage-chip', 'data-kind': kind }, text);
}

function emptyState(text) {
  return h('p', { class: 'stage-empty' }, text);
}

function jobCard(job, todayKey) {
  return card(
    { 'data-job': job.id },
    h('div', { class: 'stage-card-row' }, h('strong', { class: 'stage-card-title' }, job.unit ?? job.id), chip(formatStatus(job.status), 'status')),
    meta(formatWorkDate(job.workDate, todayKey), job.kind, job.assignedTo ? `Assigned: ${job.assignedTo}` : 'Unassigned'),
  );
}

function panelHeading(text, sub) {
  return [
    h('h2', { id: PANEL_HEADING_ID, class: 'stage-h2 stage-panel-title', tabindex: '-1' }, text),
    sub ? h('p', { class: 'stage-sub' }, sub) : null,
  ];
}

function todayPanel(state, app) {
  const hq = state.hq;
  const todayKey = app.todayKey();
  const s = todaySummary(hq);
  const hidden = 'The job schedule is not shared with the agent persona.';
  const stat = (label, n, id) =>
    h('div', { class: 'stage-stat', 'data-stat': id }, h('span', { class: 'stage-stat-n' }, n == null ? '—' : String(n)), h('span', { class: 'stage-stat-label' }, label));
  return [
    panelHeading('Today', 'What needs attention on the synthetic board.'),
    h(
      'div',
      { class: 'stage-stats' },
      stat('Unassigned', s.unassigned?.length, 'unassigned'),
      stat('Changes to review', s.pending.length, 'changes'),
      stat('Inspections', s.inspections?.length, 'inspections'),
    ),
    h(
      'section',
      { class: 'stage-section', 'aria-labelledby': 'stage-today-unassigned' },
      h('h3', { id: 'stage-today-unassigned', class: 'stage-h3' }, 'Unassigned jobs'),
      s.unassigned === null
        ? emptyState(hidden)
        : s.unassigned.length
          ? h('ul', { class: 'stage-list' }, s.unassigned.map((j) => jobCard(j, todayKey)))
          : emptyState('Every job has someone assigned.'),
    ),
    h(
      'section',
      { class: 'stage-section', 'aria-labelledby': 'stage-today-changes' },
      h('h3', { id: 'stage-today-changes', class: 'stage-h3' }, 'Changes'),
      s.pending.length
        ? h(
            'ul',
            { class: 'stage-list' },
            s.pending.map((p) =>
              card(
                { 'data-proposal': p.id },
                h('div', { class: 'stage-card-row' }, h('strong', { class: 'stage-card-title' }, `Job ${p.jobId}`), chip(STATUS_LABELS.pending, 'pending')),
                meta(`Proposed date: ${formatWorkDate(p.workDate, todayKey)}`),
              ),
            ),
          )
        : emptyState('No changes waiting for review.'),
      s.stale.length ? h('p', { class: 'stage-meta' }, `${s.stale.length} stale proposal${s.stale.length === 1 ? '' : 's'} need re-proposing.`) : null,
      h('button', { type: 'button', class: 'stage-btn stage-btn-quiet', on: { click: () => app.setTab('review', { focus: true }) } }, 'Open Review Changes'),
    ),
    h(
      'section',
      { class: 'stage-section', 'aria-labelledby': 'stage-today-inspections' },
      h('h3', { id: 'stage-today-inspections', class: 'stage-h3' }, 'Inspections'),
      s.inspections === null
        ? emptyState(hidden)
        : s.inspections.length
          ? h('ul', { class: 'stage-list' }, s.inspections.map((j) => jobCard(j, todayKey)))
          : emptyState('No inspections on the board.'),
    ),
  ];
}

function inboxPanel(state, app) {
  const hq = state.hq;
  const manager = isManager(state.actor);
  const canPropose = canProposeRole(state.actor);
  return [
    panelHeading(
      'Inbox',
      manager ? 'Inbound messages matched against synthetic jobs.' : 'Matched messages you can turn into proposed changes.',
    ),
    manager
      ? h(
          'div',
          { class: 'stage-toolbar' },
          h(
            'button',
            {
              type: 'button',
              class: 'stage-btn stage-btn-primary',
              'data-action': 'intake',
              'aria-disabled': state.busy ? 'true' : null,
              'aria-describedby': 'stage-intake-hint',
              on: { click: () => app.intake() },
            },
            state.busy === 'intake' ? 'Receiving…' : `Receive sample message (${SAMPLE_ID})`,
          ),
          h(
            'p',
            { id: 'stage-intake-hint', class: 'stage-meta' },
            'Simulates an inbound cancellation for unit 507. Sending it again shows duplicate handling.',
          ),
        )
      : null,
    hq.inbox.length
      ? h(
          'ul',
          { class: 'stage-list' },
          hq.inbox.map((item) => {
            const proposable = canPropose && isProposable(item);
            const busyKey = `propose:${item.id}`;
            return card(
              { 'data-inbox': item.id },
              h('p', { class: 'stage-card-title' }, item.summary ?? item.id),
              h('div', { class: 'stage-card-row' }, chip(item.disposition ?? 'unknown', 'disposition'),
                proposable
                  ? h(
                      'button',
                      {
                        type: 'button',
                        class: 'stage-btn',
                        'data-action': 'propose',
                        'aria-label': `Propose change: ${item.summary ?? item.id}`,
                        'aria-disabled': state.busy ? 'true' : null,
                        on: { click: () => app.propose(item.id) },
                      },
                      state.busy === busyKey ? 'Proposing…' : 'Propose change',
                    )
                  : null,
              ),
            );
          }),
        )
      : emptyState(manager ? 'Inbox is empty. Receive the sample message to start.' : 'No matched messages right now.'),
  ];
}

function reviewPanel(state, app) {
  const hq = state.hq;
  const manager = isManager(state.actor);
  const todayKey = app.todayKey();
  const jobsById = new Map((hq.jobs ?? []).map((j) => [j.id, j]));
  const groups = [
    ['pending', 'Waiting for approval'],
    ['stale', 'Stale'],
    ['approved', 'Approved'],
  ];
  const known = new Set(groups.map((g) => g[0]));
  const other = hq.proposals.filter((p) => !known.has(p.status));

  const proposalCard = (p) => {
    const job = jobsById.get(p.jobId);
    const busyKey = `approve:${p.id}`;
    return card(
      { 'data-proposal': p.id, 'data-status': p.status },
      h(
        'div',
        { class: 'stage-card-row' },
        h('strong', { class: 'stage-card-title' }, job ? `${job.unit} · Job ${p.jobId}` : `Job ${p.jobId}`),
        chip(STATUS_LABELS[p.status] ?? String(p.status), p.status),
      ),
      meta(
        `Requested action: cancel work order on ${formatWorkDate(p.workDate, todayKey)}`,
        job ? `Currently: ${formatWorkDate(job.workDate, todayKey)}` : null,
        `Expects job version ${p.expectedVersion}`,
      ),
      p.status === 'stale'
        ? h('p', { class: 'stage-meta stage-warn' }, 'The job changed after this was proposed. No cancellation was applied. A newly matched delivery is required.')
        : null,
      p.status === 'pending'
        ? manager
          ? h(
              'button',
              {
                type: 'button',
                class: 'stage-btn stage-btn-primary',
                'data-action': 'approve',
                'aria-label': `Approve change for job ${p.jobId}`,
                'aria-disabled': state.busy ? 'true' : null,
                on: { click: () => app.approve(p.id) },
              },
              state.busy === busyKey ? 'Approving…' : 'Approve',
            )
          : h('p', { class: 'stage-meta' }, 'Awaiting owner or admin approval.')
        : null,
    );
  };

  return [
    panelHeading('Review Changes', manager ? 'Approve proposed changes before they touch a job.' : 'Changes you proposed and their status.'),
    hq.proposals.length
      ? [
          ...groups.map(([status, title]) => {
            const items = hq.proposals.filter((p) => p.status === status);
            if (!items.length) return null;
            return h(
              'section',
              { class: 'stage-section', 'aria-labelledby': `stage-review-${status}` },
              h('h3', { id: `stage-review-${status}`, class: 'stage-h3' }, `${title} (${items.length})`),
              h('ul', { class: 'stage-list' }, items.map(proposalCard)),
            );
          }),
          other.length
            ? h(
                'section',
                { class: 'stage-section', 'aria-labelledby': 'stage-review-other' },
                h('h3', { id: 'stage-review-other', class: 'stage-h3' }, 'Other'),
                h('ul', { class: 'stage-list' }, other.map(proposalCard)),
              )
            : null,
        ]
      : emptyState('No proposed changes yet.'),
    hq.history
      ? h(
          'section',
          { class: 'stage-section', 'aria-labelledby': 'stage-history' },
          h('h3', { id: 'stage-history', class: 'stage-h3' }, 'Activity'),
          hq.history.length
            ? h(
                'ol',
                { class: 'stage-history' },
                [...hq.history].reverse().map((e) =>
                  h(
                    'li',
                    { 'data-history': e.action ?? '', 'data-history-job': e.jobId ?? null },
                    h('strong', {}, e.actorId ?? 'unknown'),
                    ` ${humanizeAction(e.action)}${e.jobId ? ` · job ${e.jobId}` : ''} `,
                    h('time', { datetime: String(e.at ?? '') }, formatAt(e.at)),
                  ),
                ),
              )
            : emptyState('No activity yet.'),
        )
      : null,
  ];
}

function tabs(state, app) {
  const s = todaySummary(state.hq);
  const counts = {
    today: s.unassigned?.length ?? null,
    inbox: state.hq.inbox.length,
    review: s.pending.length,
  };
  const srLabel = { today: ' unassigned', inbox: ' messages', review: ' pending' };
  return h(
    'div',
    { class: 'stage-tabs', role: 'tablist', 'aria-label': 'HQ sections' },
    TABS.map((t) => {
      const selected = state.tab === t.id;
      const n = counts[t.id];
      return h(
        'button',
        {
          type: 'button',
          role: 'tab',
          id: `stage-tab-${t.id}`,
          class: 'stage-tab',
          'aria-selected': String(selected),
          'aria-controls': `stage-panel-${t.id}`,
          tabindex: selected ? '0' : '-1',
          on: { click: () => app.setTab(t.id), keydown: (ev) => app.onTabKeydown(ev) },
        },
        h('span', { class: 'stage-tab-label' }, t.label),
        n ? h('span', { class: 'stage-badge' }, String(n), sr(srLabel[t.id])) : null,
      );
    }),
  );
}

function mainContent(state, app) {
  if (state.phase === 'loading') return h('p', { class: 'stage-empty', 'data-state': 'loading' }, 'Checking synthetic session…');
  if (!state.actor) {
    return h(
      'section',
      { class: 'stage-panel stage-panel-solo', 'data-state': 'no-actor', 'aria-labelledby': PANEL_HEADING_ID },
      panelHeading('Choose a persona', 'Pick a synthetic persona above to load the HQ board. Personas are fake and local.'),
      h(
        'p',
        { class: 'stage-meta' },
        'Owner, admin, and agent need the local launch link printed by the stage server. Worker can be tried directly to see the denial.',
      ),
    );
  }
  if (state.hqStatus === 'denied') {
    return h(
      'section',
      { class: 'stage-panel stage-panel-solo stage-denied', 'data-state': 'denied', 'aria-labelledby': PANEL_HEADING_ID },
      panelHeading('Access denied'),
      h('p', { class: 'stage-denied-reason' }, state.hqError || 'This persona cannot view HQ.'),
      h('p', { class: 'stage-meta' }, 'HQ triage is limited to owner, admin, and agent personas. Switch persona above to continue.'),
    );
  }
  if (state.hqStatus === 'error') {
    return h(
      'section',
      { class: 'stage-panel stage-panel-solo', 'data-state': 'error', 'aria-labelledby': PANEL_HEADING_ID },
      panelHeading('Could not load HQ'),
      h('p', {}, state.hqError || 'Unknown error.'),
      h('button', { type: 'button', class: 'stage-btn', 'data-action': 'retry', on: { click: () => app.refresh() } }, 'Try again'),
    );
  }
  if (!state.hq) return h('p', { class: 'stage-empty', 'data-state': 'loading' }, 'Loading synthetic HQ…');

  const panels = { today: todayPanel, inbox: inboxPanel, review: reviewPanel };
  return h(
    'div',
    { class: 'stage-workspace', 'data-state': 'ready' },
    tabs(state, app),
    h(
      'section',
      { class: 'stage-panel', role: 'tabpanel', id: `stage-panel-${state.tab}`, 'aria-labelledby': `stage-tab-${state.tab}`, 'data-panel': state.tab },
      panels[state.tab](state, app),
      h(
        'div',
        { class: 'stage-panel-foot' },
        h(
          'button',
          { type: 'button', class: 'stage-link-btn', 'data-action': 'refresh', 'aria-disabled': state.busy ? 'true' : null, on: { click: () => app.refresh() } },
          state.busy === 'refresh' ? 'Refreshing…' : 'Refresh synthetic data',
        ),
      ),
    ),
  );
}

export function view(state, app) {
  return h(
    'div',
    {
      class: 'stage-app',
      'data-role': state.actor?.role ?? 'none',
      'aria-busy': state.busy || state.phase === 'loading' ? 'true' : 'false',
    },
    banner(),
    h(
      'header',
      { class: 'stage-header' },
      h('h1', { class: 'stage-h1' }, 'Dazzle HQ ', h('span', { class: 'stage-h1-tag' }, 'stage')),
      personaControl(state, app),
    ),
    noticeRegions(state, app),
    h('main', { class: 'stage-main' }, mainContent(state, app)),
  );
}

// ---------------------------------------------------------------------------
// Mounting

export function mount(container, { fetch, now, document: doc = container.ownerDocument } = {}) {
  const app = createStageApp({ fetch, now });
  let vtree = null;
  let dom = null;
  const render = () => {
    const next = app.view();
    const active = doc.activeElement;
    if (!dom) {
      dom = createDom(next, doc);
      container.replaceChildren(dom);
    } else {
      dom = patchDom(container, dom, vtree, next, doc);
    }
    vtree = next;
    const focusId = app.takeFocus();
    if (focusId) doc.getElementById(focusId)?.focus?.();
    else if (active && active.isConnected === false) doc.getElementById(PANEL_HEADING_ID)?.focus?.();
  };
  const unsubscribe = app.subscribe(render);
  render();
  const ready = app.init();
  return {
    app,
    ready,
    render,
    get root() {
      return dom;
    },
    unmount() {
      unsubscribe();
      container.replaceChildren();
    },
  };
}

export function autoMount(doc = globalThis.document) {
  if (!doc) return null;
  let container = doc.querySelector?.('[data-stage-root]') ?? doc.getElementById('root');
  if (!container) {
    container = doc.createElement('div');
    container.setAttribute('id', 'root');
    doc.body.appendChild(container);
  }
  if (container.__stageMount) return container.__stageMount;
  try {
    doc.title = 'Dazzle HQ · Synthetic stage';
  } catch {
    /* ignore */
  }
  container.__stageMount = mount(container, { document: doc });
  return container.__stageMount;
}

if (typeof globalThis.document !== 'undefined' && globalThis.document && !globalThis.__STAGE_UI_MANUAL_MOUNT__) {
  const doc = globalThis.document;
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', () => autoMount(doc), { once: true });
  else autoMount(doc);
}
