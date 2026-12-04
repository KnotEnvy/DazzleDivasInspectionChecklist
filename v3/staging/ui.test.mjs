// Acceptance tests for the staging HQ UI. Run: node --test v3/staging/ui.test.mjs
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createStageApp, SAMPLE_ID } from './ui.mjs';

// ---------------------------------------------------------------------------
// Fake stage server implementing the agreed interface (synthetic data only).

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function createFakeServer() {
  const personas = {
    owner: { id: 'synthetic-owner', role: 'owner' },
    admin: { id: 'synthetic-admin', role: 'admin' },
    agent: { id: 'synthetic-agent', role: 'agent' },
    worker: { id: 'synthetic-worker', role: 'worker' },
  };
  const s = {
    actor: null,
    calls: [],
    jobs: [
      { id: 'job-501', unit: 'Unit 501', workDate: '2026-12-04', status: 'scheduled', assignedTo: null, kind: 'clean', version: 1 },
      { id: 'job-507', unit: 'Unit 507', workDate: '2026-12-05', status: 'scheduled', assignedTo: 'worker-1', kind: 'clean', version: 3 },
      { id: 'job-612', unit: 'Unit 612', workDate: '2026-12-04', status: 'scheduled', assignedTo: 'worker-2', kind: 'inspection', version: 1 },
      { id: 'job-613', unit: 'Unit 613', workDate: '2026-12-06', status: 'scheduled', assignedTo: null, kind: 'inspection', version: 1 },
    ],
    inbox: [{ id: 'inbox-0', summary: 'Guest asks about towels (no job match)', disposition: 'unmatched' }],
    proposals: [],
    history: [],
    overrides: new Map(), // "METHOD path" -> () => Response (one-shot)
  };
  const isManager = () => s.actor && (s.actor.role === 'owner' || s.actor.role === 'admin');

  async function fetch(url, init = {}) {
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : undefined;
    s.calls.push({ url, method, body, init });
    const key = `${method} ${url}`;
    if (s.overrides.has(key)) {
      const fn = s.overrides.get(key);
      s.overrides.delete(key);
      return fn(body);
    }
    const path = new URL(url, 'http://stage.invalid').pathname;

    if (path === '/api/session' && method === 'GET') return json(200, { actor: s.actor });
    if (path === '/api/session' && method === 'POST') {
      if (!personas[body?.persona]) return json(400, { error: 'Unknown persona' });
      s.actor = personas[body.persona];
      return json(200, { actor: s.actor });
    }
    if (!s.actor) return json(401, { error: 'No session' });

    if (path === '/api/hq' && method === 'GET') {
      if (isManager()) {
        return json(200, {
          jobs: s.jobs.map(({ version, ...j }) => j),
          inbox: s.inbox,
          proposals: s.proposals,
          history: s.history,
        });
      }
      if (s.actor.role === 'agent') {
        return json(200, {
          jobs: [], // real stage server sends empty arrays to agents
          inbox: s.inbox.filter((i) => i.disposition !== 'unmatched').map(({ id, summary, disposition }) => ({ id, summary, disposition })),
          proposals: s.proposals,
          history: [],
        });
      }
      return json(403, { error: 'Workers cannot view HQ' });
    }
    if (path === '/api/intake' && method === 'POST') {
      if (!isManager()) return json(403, { error: 'Forbidden' });
      if (body?.sample !== 'cancel-507') return json(400, { error: 'Unknown sample' });
      const existing = s.inbox.find((i) => i.id === 'inbox-507');
      if (existing) return json(200, { inboxId: existing.id, duplicate: true });
      s.inbox.push({ id: 'inbox-507', summary: 'Owner cancels Unit 507 clean on Dec 5', disposition: 'matched', jobId: 'job-507' });
      return json(201, { inboxId: 'inbox-507', duplicate: false });
    }
    if (path === '/api/propose' && method === 'POST') {
      if (!s.actor || !['owner', 'admin', 'agent'].includes(s.actor.role)) return json(403, { error: 'Forbidden' });
      const item = s.inbox.find((i) => i.id === body?.inboxId);
      if (!item || item.disposition !== 'matched') return json(409, { error: 'Inbox item is not matched' });
      const job = s.jobs.find((j) => j.id === item.jobId);
      const id = `prop-${s.proposals.length + 1}`;
      s.proposals.push({ id, jobId: job.id, expectedVersion: job.version, workDate: job.workDate, status: 'pending' });
      item.disposition = 'proposed';
      s.history.push({ actorId: s.actor.id, action: 'proposed', jobId: job.id, at: '2026-12-04T15:00:00Z' });
      return json(201, { proposalId: id });
    }
    if (path === '/api/approve' && method === 'POST') {
      if (!isManager()) return json(403, { error: 'Forbidden' });
      const p = s.proposals.find((x) => x.id === body?.proposalId);
      if (!p || p.status !== 'pending') return json(409, { error: 'Proposal is not pending' });
      const job = s.jobs.find((j) => j.id === p.jobId);
      if (job.version !== p.expectedVersion) {
        p.status = 'stale';
        return json(409, { error: 'Job version changed' });
      }
      job.status = 'cancelled';
      job.version += 1;
      p.status = 'approved';
      s.history.push({ actorId: s.actor.id, action: 'approved', jobId: job.id, at: '2026-12-04T15:05:00Z' });
      return json(200, { ok: true });
    }
    return json(404, { error: 'Not found' });
  }
  return { s, fetch };
}

// ---------------------------------------------------------------------------
// Virtual-tree query helpers (behavioral, via rendered structure + handlers)

const textOf = (v) => (typeof v === 'string' ? v : v.children.map(textOf).join(''));
function findAll(v, pred, out = []) {
  if (typeof v === 'string') return out;
  if (pred(v)) out.push(v);
  for (const c of v.children) findAll(c, pred, out);
  return out;
}
const find = (v, pred) => findAll(v, pred)[0] ?? null;
const byAttr = (k, val) => (n) => n.attrs[k] === val;
const button = (tree, label) =>
  find(tree, (n) => n.tag === 'button' && (textOf(n).includes(label) || (n.attrs['aria-label'] ?? '').includes(label)));
const mustButton = (tree, label) => {
  const b = button(tree, label);
  assert.ok(b, `expected a button labelled "${label}"`);
  return b;
};
const click = (node) => node.on.click({ preventDefault() {} });
const status = (tree) => textOf(find(tree, byAttr('role', 'status')));
const alertText = (tree) => textOf(find(tree, byAttr('role', 'alert')));
const panel = (tree) => find(tree, byAttr('role', 'tabpanel'));
const persona = (tree, id) => find(tree, byAttr('data-persona', id));

async function setup({ now = () => new Date('2026-12-04T12:00:00') } = {}) {
  const server = createFakeServer();
  const app = createStageApp({ fetch: server.fetch, now });
  await app.init();
  return { server, app, tree: () => app.view() };
}

async function asPersona(role) {
  const ctx = await setup();
  await click(persona(ctx.tree(), role));
  return ctx;
}

// ---------------------------------------------------------------------------

describe('session and persona', () => {
  test('starts with no actor: banner, persona picker, prompt, no HQ fetch', async () => {
    const { tree, server } = await setup();
    const t = tree();
    const banner = find(t, byAttr('role', 'note'));
    assert.match(textOf(banner), /synthetic/i);
    assert.match(textOf(banner), /local/i);
    assert.equal(findAll(t, (n) => n.attrs['data-persona']).length, 4);
    for (const id of ['owner', 'admin', 'agent', 'worker']) assert.equal(persona(t, id).attrs['aria-pressed'], 'false');
    assert.ok(find(t, byAttr('data-state', 'no-actor')));
    assert.equal(find(t, byAttr('role', 'tablist')), null);
    assert.deepEqual(server.s.calls.map((c) => `${c.method} ${c.url}`), ['GET /api/session']);
  });

  test('selecting owner posts persona, re-reads session, loads HQ', async () => {
    const { tree, server, app } = await asPersona('owner');
    const calls = server.s.calls.map((c) => `${c.method} ${c.url}`);
    assert.deepEqual(calls.slice(1), ['POST /api/session', 'GET /api/session', 'GET /api/hq']);
    const post = server.s.calls[1];
    assert.deepEqual(post.body, { persona: 'owner' });
    assert.equal(post.init.headers['content-type'], 'application/json');
    assert.equal(post.init.credentials, 'same-origin');
    assert.equal(app.state.actor.role, 'owner');
    const t = tree();
    assert.equal(persona(t, 'owner').attrs['aria-pressed'], 'true');
    assert.equal(persona(t, 'admin').attrs['aria-pressed'], 'false');
    assert.match(textOf(find(t, byAttr('data-testid', 'current-actor'))), /owner/);
    assert.match(status(t), /synthetic owner/);
    assert.equal(panel(t).attrs['data-panel'], 'today');
  });

  test('worker persona is denied without requesting HQ data', async () => {
    const { tree, server, app } = await asPersona('worker');
    assert.ok(!server.s.calls.some((c) => c.url === '/api/hq'));
    assert.equal(app.state.hqStatus, 'denied');
    const t = tree();
    const denied = find(t, byAttr('data-state', 'denied'));
    assert.ok(denied);
    assert.match(textOf(denied), /access denied/i);
    assert.equal(find(t, byAttr('role', 'tablist')), null);
    assert.equal(find(t, byAttr('data-job', 'job-501')), null);
    assert.match(status(t), /denied/i);
    // can switch back out of the denial
    await click(persona(t, 'admin'));
    assert.ok(find(tree(), byAttr('role', 'tablist')));
  });

  test('server-side 403 on HQ renders denial with the server error', async () => {
    const { server, app, tree } = await setup();
    server.s.overrides.set('GET /api/hq', () => json(403, { error: 'Session expired for synthetic admin' }));
    await app.selectPersona('admin');
    const denied = find(tree(), byAttr('data-state', 'denied'));
    assert.ok(denied);
    assert.match(textOf(denied), /Session expired for synthetic admin/);
  });

  test('rejected persona switch shows an alert and keeps current actor', async () => {
    const { server, app, tree } = await asPersona('owner');
    server.s.overrides.set('POST /api/session', () => json(400, { error: 'Persona disabled' }));
    await click(persona(tree(), 'admin'));
    assert.equal(app.state.actor.role, 'owner');
    assert.match(alertText(tree()), /Persona switch failed: Persona disabled/);
  });

  test('unreachable server surfaces an error instead of hanging', async () => {
    const app = createStageApp({ fetch: async () => { throw new TypeError('fetch failed'); } });
    await app.init();
    const t = app.view();
    assert.match(alertText(t), /unreachable/i);
    assert.ok(find(t, byAttr('data-state', 'no-actor')));
  });
});

describe('Today view', () => {
  test('owner sees unassigned jobs, pending changes, and inspections', async () => {
    const { tree, app } = await asPersona('owner');
    let t = tree();
    const stat = (id) => textOf(find(find(t, byAttr('data-stat', id)), (n) => n.attrs.class === 'stage-stat-n'));
    assert.equal(stat('unassigned'), '2');
    assert.equal(stat('changes'), '0');
    assert.equal(stat('inspections'), '2');
    const p = panel(t);
    const unassigned = find(p, byAttr('aria-labelledby', 'stage-today-unassigned'));
    assert.deepEqual(findAll(unassigned, (n) => n.attrs['data-job']).map((n) => n.attrs['data-job']), ['job-501', 'job-613']);
    assert.match(textOf(find(unassigned, byAttr('data-job', 'job-501'))), /Today/);
    const inspections = find(p, byAttr('aria-labelledby', 'stage-today-inspections'));
    assert.deepEqual(findAll(inspections, (n) => n.attrs['data-job']).map((n) => n.attrs['data-job']), ['job-612', 'job-613']);

    await app.intake();
    await app.propose('inbox-507');
    t = tree();
    assert.equal(stat('changes'), '1');
    const changes = find(panel(t), byAttr('aria-labelledby', 'stage-today-changes'));
    assert.ok(find(changes, byAttr('data-proposal', 'prop-1')));
    await click(mustButton(t, 'Open Review Changes'));
    assert.equal(app.state.tab, 'review');
    assert.equal(app.takeFocus(), 'stage-tab-review');
  });
});

describe('Inbox, propose, approve flow', () => {
  test('intake sample, repeat is reported as duplicate without a second item', async () => {
    const { tree, server } = await asPersona('owner');
    await click(mustButton(tree(), 'Inbox'));
    let t = tree();
    assert.equal(panel(t).attrs['data-panel'], 'inbox');
    await click(mustButton(t, `Receive sample message (${SAMPLE_ID})`));
    const intakeCall = server.s.calls.find((c) => c.url === '/api/intake');
    assert.deepEqual(intakeCall.body, { sample: 'cancel-507' });
    t = tree();
    assert.ok(find(t, byAttr('data-inbox', 'inbox-507')));
    assert.match(status(t), /received/i);

    await click(mustButton(t, `Receive sample message (${SAMPLE_ID})`));
    t = tree();
    assert.equal(findAll(t, byAttr('data-inbox', 'inbox-507')).length, 1);
    assert.match(status(t), /duplicate/i);
    assert.equal(alertText(t), '');
  });

  test('only matched inbox items offer Propose; propose then approve updates job and history', async () => {
    const { tree, server, app } = await asPersona('admin');
    await app.intake();
    app.setTab('inbox');
    let t = tree();
    assert.equal(find(find(t, byAttr('data-inbox', 'inbox-0')), byAttr('data-action', 'propose')), null);
    const proposeBtn = find(find(t, byAttr('data-inbox', 'inbox-507')), byAttr('data-action', 'propose'));
    assert.ok(proposeBtn);
    await click(proposeBtn);
    assert.deepEqual(server.s.calls.find((c) => c.url === '/api/propose').body, { inboxId: 'inbox-507' });
    assert.match(status(tree()), /Review Changes/);

    app.setTab('review');
    t = tree();
    const card = find(panel(t), byAttr('data-proposal', 'prop-1'));
    assert.equal(card.attrs['data-status'], 'pending');
    assert.match(textOf(card), /Unit 507/);
    assert.match(textOf(card), /version 3/);
    const tabBadge = textOf(find(t, byAttr('id', 'stage-tab-review')));
    assert.match(tabBadge, /1 pending/);

    await click(find(card, byAttr('data-action', 'approve')));
    assert.deepEqual(server.s.calls.find((c) => c.url === '/api/approve').body, { proposalId: 'prop-1' });
    t = tree();
    const approved = find(panel(t), byAttr('data-proposal', 'prop-1'));
    assert.equal(approved.attrs['data-status'], 'approved');
    assert.equal(find(approved, byAttr('data-action', 'approve')), null);
    const entry = find(t, byAttr('data-history', 'approved'));
    assert.equal(entry.attrs['data-history-job'], 'job-507');
    assert.match(textOf(entry), /synthetic-admin approved · job job-507/);
    assert.match(status(t), /approved/i);
  });

  test('approving a stale proposal shows the conflict and marks it stale', async () => {
    const { tree, server, app } = await asPersona('owner');
    await app.intake();
    await app.propose('inbox-507');
    server.s.jobs.find((j) => j.id === 'job-507').version = 4; // concurrent change
    app.setTab('review');
    await click(find(tree(), byAttr('data-action', 'approve')));
    const t = tree();
    const card = find(panel(t), byAttr('data-proposal', 'prop-1'));
    assert.equal(card.attrs['data-status'], 'stale');
    assert.equal(find(card, byAttr('data-action', 'approve')), null);
    assert.match(textOf(card), /newly matched delivery is required/i);
    assert.match(alertText(t), /Not approved: Job version changed/);
    assert.match(alertText(t), /stale/);
  });

  test('controls are aria-disabled while a request is in flight and double clicks are ignored', async () => {
    const server = createFakeServer();
    let release;
    const gate = new Promise((r) => (release = r));
    const app = createStageApp({
      fetch: async (url, init) => {
        if (url === '/api/intake') await gate;
        return server.fetch(url, init);
      },
    });
    await app.init();
    await app.selectPersona('owner');
    app.setTab('inbox');
    const first = app.intake();
    const t = app.view();
    const btn = find(t, byAttr('data-action', 'intake'));
    assert.equal(btn.attrs['aria-disabled'], 'true');
    assert.match(textOf(btn), /Receiving/);
    assert.equal(persona(t, 'admin').attrs['aria-disabled'], 'true');
    assert.equal(t.attrs['aria-busy'], 'true');
    assert.equal(await app.intake(), false, 'second intake ignored while busy');
    assert.equal(await app.selectPersona('worker'), false, 'persona switch ignored while busy');
    release();
    await first;
    assert.equal(server.s.calls.filter((c) => c.url === '/api/intake').length, 1);
    assert.equal(app.state.actor.role, 'owner');
    const after = app.view();
    assert.equal(find(after, byAttr('data-action', 'intake')).attrs['aria-disabled'], null);
    assert.equal(after.attrs['aria-busy'], 'false');
  });
});

describe('agent persona', () => {
  test('agent sees matched facts only, can propose, cannot intake or approve', async () => {
    const { server, app, tree } = await setup();
    await app.selectPersona('owner');
    await app.intake();
    await app.selectPersona('agent');
    let t = tree();
    assert.equal(app.state.tab, 'inbox');
    assert.equal(find(t, byAttr('data-action', 'intake')), null);
    assert.equal(find(t, byAttr('data-inbox', 'inbox-0')), null); // unmatched hidden by server
    await click(find(find(t, byAttr('data-inbox', 'inbox-507')), byAttr('data-action', 'propose')));
    assert.equal(server.s.proposals.length, 1);

    app.setTab('review');
    t = tree();
    const card = find(panel(t), byAttr('data-proposal', 'prop-1'));
    assert.ok(card);
    assert.equal(find(card, byAttr('data-action', 'approve')), null);
    assert.match(textOf(card), /Awaiting owner or admin approval/);
    assert.equal(find(t, byAttr('aria-labelledby', 'stage-history')), null);

    app.setTab('today');
    t = tree();
    assert.match(textOf(panel(t)), /not shared with the agent persona/);
    assert.equal(findAll(t, (n) => n.attrs['data-job']).length, 0);
  });
});

describe('navigation and safety', () => {
  test('tablist supports arrow/Home/End keys with roving tabindex and focus requests', async () => {
    const { app, tree } = await asPersona('owner');
    const tab = (id) => find(tree(), byAttr('id', `stage-tab-${id}`));
    assert.equal(tab('today').attrs.tabindex, '0');
    assert.equal(tab('inbox').attrs.tabindex, '-1');
    let prevented = false;
    tab('today').on.keydown({ key: 'ArrowRight', preventDefault: () => (prevented = true) });
    assert.ok(prevented);
    assert.equal(app.state.tab, 'inbox');
    assert.equal(tab('inbox').attrs['aria-selected'], 'true');
    assert.equal(tab('inbox').attrs.tabindex, '0');
    assert.equal(app.takeFocus(), 'stage-tab-inbox');
    tab('inbox').on.keydown({ key: 'End' });
    assert.equal(app.state.tab, 'review');
    tab('review').on.keydown({ key: 'ArrowRight' });
    assert.equal(app.state.tab, 'today');
    tab('today').on.keydown({ key: 'ArrowLeft' });
    assert.equal(app.state.tab, 'review');
    tab('review').on.keydown({ key: 'Home' });
    assert.equal(app.state.tab, 'today');
    const p = panel(tree());
    assert.equal(p.attrs['aria-labelledby'], 'stage-tab-today');
    assert.equal(tab('today').attrs['aria-controls'], p.attrs.id);
  });

  test('no links, dispatch, or finance affordances in any state; only same-origin API calls', async () => {
    const { app, tree, server } = await setup();
    const trees = [tree()];
    for (const role of ['worker', 'agent', 'admin', 'owner']) {
      await app.selectPersona(role);
      if (role === 'owner') {
        await app.intake();
        await app.propose('inbox-507');
      }
      for (const tab of ['today', 'inbox', 'review']) {
        app.setTab(tab);
        trees.push(tree());
      }
    }
    for (const t of trees) {
      assert.equal(findAll(t, (n) => n.tag === 'a' || 'href' in n.attrs || n.tag === 'form' || n.tag === 'iframe').length, 0);
      const actions = findAll(t, (n) => n.tag === 'button').map((b) => textOf(b) + ' ' + (b.attrs['aria-label'] ?? ''));
      for (const label of actions) assert.doesNotMatch(label, /dispatch|invoice|payroll|finance|billing|pay\b/i);
    }
    for (const c of server.s.calls) assert.match(c.url, /^\/api\/(session|hq|intake|propose|approve)$/);
  });
});

// ---------------------------------------------------------------------------
// DOM mounting with a minimal fake document (no dependencies)

class FakeText {
  constructor(v) { this.nodeType = 3; this.nodeValue = v; this.parentNode = null; }
  get textContent() { return this.nodeValue; }
}
class FakeEl {
  constructor(doc, tag) {
    Object.assign(this, { ownerDocument: doc, nodeType: 1, tagName: tag.toUpperCase(), childNodes: [], parentNode: null, attrs: new Map(), listeners: {} });
  }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  removeAttribute(k) { this.attrs.delete(k); }
  appendChild(c) { c.parentNode?.removeChild(c); c.parentNode = this; this.childNodes.push(c); return c; }
  removeChild(c) { this.childNodes.splice(this.childNodes.indexOf(c), 1); c.parentNode = null; return c; }
  replaceChild(n, o) { const i = this.childNodes.indexOf(o); n.parentNode?.removeChild(n); this.childNodes[i] = n; n.parentNode = this; o.parentNode = null; return o; }
  replaceChildren(...nodes) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; nodes.forEach((n) => this.appendChild(n)); }
  addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); }
  dispatch(t, ev = {}) { return Promise.all((this.listeners[t] || []).map((fn) => fn({ preventDefault() {}, ...ev }))); }
  focus() { this.ownerDocument.activeElement = this; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === this.ownerDocument.documentElement; }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
  *walk() { yield this; for (const c of this.childNodes) if (c.nodeType === 1) yield* c.walk(); }
}
function createFakeDocument() {
  const doc = { readyState: 'complete', activeElement: null, title: '', listeners: {} };
  doc.createElement = (t) => new FakeEl(doc, t);
  doc.createTextNode = (v) => new FakeText(v);
  doc.documentElement = doc.createElement('html');
  doc.body = doc.documentElement.appendChild(doc.createElement('body'));
  const all = () => [...doc.documentElement.walk()];
  doc.getElementById = (id) => all().find((e) => e.getAttribute('id') === id) ?? null;
  doc.querySelector = (sel) => {
    const m = /^\[([\w-]+)\]$/.exec(sel);
    return m ? all().find((e) => e.attrs.has(m[1])) ?? null : null;
  };
  doc.addEventListener = (t, fn) => (doc.listeners[t] ||= []).push(fn);
  const root = doc.createElement('div');
  root.setAttribute('id', 'root');
  doc.body.appendChild(root);
  return doc;
}
const q = (doc, pred) => [...doc.documentElement.walk()].find(pred) ?? null;

describe('DOM mount', () => {
  test('auto-mounts into #root, handles real click/keydown events, keeps live region identity', async () => {
    const doc = createFakeDocument();
    const server = createFakeServer();
    const prev = { document: globalThis.document, fetch: globalThis.fetch };
    globalThis.document = doc;
    globalThis.fetch = server.fetch;
    let mod;
    try {
      mod = await import(`./ui.mjs?automount=${Date.now()}`);
    } finally {
      globalThis.document = prev.document;
      if (prev.fetch) globalThis.fetch = prev.fetch;
      else delete globalThis.fetch;
    }
    const root = doc.getElementById('root');
    const handle = root.__stageMount;
    assert.ok(handle, 'module auto-mounted');
    assert.equal(mod.autoMount(doc), handle, 'auto-mount is idempotent');
    await handle.ready;
    assert.match(doc.title, /synthetic/i);
    assert.match(root.textContent, /Synthetic data · Local preview/);

    const live = q(doc, (e) => e.getAttribute('role') === 'status');
    const ownerBtn = q(doc, (e) => e.getAttribute('data-persona') === 'owner');
    await ownerBtn.dispatch('click');
    assert.equal(ownerBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(q(doc, (e) => e.getAttribute('role') === 'status'), live, 'live region element is reused');
    assert.match(live.textContent, /synthetic owner/);
    assert.match(root.textContent, /Unit 501/);

    const todayTab = doc.getElementById('stage-tab-today');
    await todayTab.dispatch('keydown', { key: 'ArrowRight' });
    assert.equal(doc.activeElement, doc.getElementById('stage-tab-inbox'), 'focus follows keyboard tab change');
    assert.equal(doc.getElementById('stage-panel-inbox').getAttribute('role'), 'tabpanel');

    const intakeBtn = q(doc, (e) => e.getAttribute('data-action') === 'intake');
    await intakeBtn.dispatch('click');
    const proposeBtn = q(doc, (e) => e.getAttribute('data-action') === 'propose');
    assert.ok(proposeBtn);
    proposeBtn.focus();
    await proposeBtn.dispatch('click');
    assert.equal(q(doc, (e) => e.getAttribute('data-action') === 'propose'), null);
    assert.equal(doc.activeElement, doc.getElementById('stage-panel-heading'), 'focus recovers when control disappears');

    await doc.getElementById('stage-tab-review').dispatch('click');
    const approveBtn = q(doc, (e) => e.getAttribute('data-action') === 'approve');
    await approveBtn.dispatch('click');
    assert.equal(q(doc, (e) => e.getAttribute('data-proposal') === 'prop-1').getAttribute('data-status'), 'approved');

    await q(doc, (e) => e.getAttribute('data-persona') === 'worker').dispatch('click');
    assert.match(root.textContent, /Access denied/);
    assert.equal(doc.getElementById('stage-tab-today'), null);
    assert.equal(q(doc, (e) => e.tagName === 'A'), null);
    handle.unmount();
    assert.equal(root.childNodes.length, 0);
  });
});

// ---------------------------------------------------------------------------
// Against the real in-process stage application (no sockets, no network).

describe('real stage application (server.mjs)', () => {
  const ORIGIN = 'http://127.0.0.1:4178';
  // Browser-like same-origin fetch: relative URLs, Origin header on POST, cookie jar.
  function browserFetch(application) {
    let cookie = '';
    const fetch = async (url, init = {}) => {
      assert.ok(url.startsWith('/'), 'UI must only use same-origin relative URLs');
      const headers = { ...(init.headers || {}), cookie };
      if ((init.method || 'GET') !== 'GET') headers.origin = ORIGIN;
      const res = await application.handle(new Request(ORIGIN + url, { method: init.method || 'GET', headers, body: init.body }));
      if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
      return res;
    };
    return fetch;
  }
  const load = async () => (await import('./server.mjs')).createApplication;

  test('operator launch: owner intake (+duplicate), propose (+duplicate), approve cancels the job', async () => {
    const application = (await load())();
    const fetch = browserFetch(application);
    await fetch(application.launches.operator);
    const app = createStageApp({ fetch });
    await app.init();
    assert.equal(app.state.actor.role, 'owner');
    let t = app.view();
    assert.equal(panel(t).attrs['data-panel'], 'today');
    const inspections = find(panel(t), byAttr('aria-labelledby', 'stage-today-inspections'));
    assert.ok(find(inspections, byAttr('data-job', 'inspection-6')));
    const unassigned = find(panel(t), byAttr('aria-labelledby', 'stage-today-unassigned'));
    assert.ok(find(unassigned, byAttr('data-job', 'job-6')));

    app.setTab('inbox');
    await click(mustButton(app.view(), `Receive sample message (${SAMPLE_ID})`));
    assert.match(status(app.view()), /received/i);
    const before = app.state.hq.inbox.length;
    await click(mustButton(app.view(), `Receive sample message (${SAMPLE_ID})`));
    assert.match(status(app.view()), /duplicate/i);
    assert.equal(app.state.hq.inbox.length, before);

    const matched = app.state.hq.inbox.filter((i) => i.disposition === 'matched');
    assert.ok(matched.length >= 1);
    t = app.view();
    for (const item of app.state.hq.inbox) {
      const hasBtn = !!find(find(t, byAttr('data-inbox', item.id)), byAttr('data-action', 'propose'));
      assert.equal(hasBtn, item.disposition === 'matched', `propose offered only for matched (${item.disposition})`);
    }
    const target = matched.find((i) => /507/.test(i.summary)) ?? matched[0];
    await app.propose(target.id);
    assert.match(status(app.view()), /Review Changes/);
    await app.propose(target.id);
    assert.match(status(app.view()), /already proposed/i);
    assert.equal(app.state.hq.proposals.length, 1);

    app.setTab('review');
    t = app.view();
    const [proposal] = app.state.hq.proposals;
    await click(find(find(t, byAttr('data-proposal', proposal.id)), byAttr('data-action', 'approve')));
    t = app.view();
    assert.equal(find(panel(t), byAttr('data-proposal', proposal.id)).attrs['data-status'], 'approved');
    assert.equal(alertText(t), '');
    const job = app.state.hq.jobs.find((j) => j.id === proposal.jobId);
    assert.match(job.status, /cancel/i);
    assert.ok(findAll(t, (n) => n.attrs['data-history'] !== undefined).length >= 3);
  });

  test('agent launch hides schedule/history; worker without launch is denied; scope blocks escalation', async () => {
    const createApplication = await load();
    const application = createApplication();
    const agentFetch = browserFetch(application);
    await agentFetch(application.launches.agent);
    const agent = createStageApp({ fetch: agentFetch });
    await agent.init();
    assert.equal(agent.state.actor.role, 'agent');
    assert.equal(agent.state.tab, 'inbox');
    let t = agent.view();
    assert.equal(find(t, byAttr('data-action', 'intake')), null);
    assert.equal(find(t, byAttr('aria-labelledby', 'stage-history')), null);
    agent.setTab('today');
    t = agent.view();
    assert.match(textOf(panel(t)), /not shared with the agent persona/);
    assert.equal(findAll(t, (n) => n.attrs['data-job']).length, 0);
    await agent.selectPersona('owner');
    assert.equal(agent.state.actor.role, 'agent');
    assert.match(alertText(agent.view()), /Persona switch failed: .*launch link/);

    const worker = createStageApp({ fetch: browserFetch(application) });
    await worker.init();
    assert.equal(worker.state.actor, null);
    await worker.selectPersona('worker');
    assert.equal(worker.state.actor.role, 'worker');
    t = worker.view();
    assert.ok(find(t, byAttr('data-state', 'denied')));
    assert.equal(find(t, byAttr('role', 'tablist')), null);
  });
});
