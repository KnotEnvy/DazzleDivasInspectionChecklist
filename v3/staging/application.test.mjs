import assert from 'node:assert/strict';
import test from 'node:test';
import { createApplication } from './server.mjs';
import { createStore, seedJobs } from './store.mjs';

const origin = 'http://127.0.0.1:4178';
function client(app) {
  let cookie = '';
  return async (path, data, extra = {}) => {
    const response = await app.handle(new Request(origin + path, {
      method: data ? 'POST' : 'GET',
      headers: { cookie, origin, 'content-type': 'application/json', ...extra },
      body: data ? JSON.stringify(data) : undefined,
    }));
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return response;
  };
}

test('V3 index resolves only the synthetic entry and same-origin assets, not the PWA or Convex bootstrap', async () => {
  const read = client(createApplication());
  const entry = await read('/');
  assert.equal(entry.status, 200);
  assert.match(entry.headers.get('content-security-policy'), /connect-src 'self'/);
  const html = await entry.text();
  assert.doesNotMatch(html, /main\.tsx|convex\.cloud|serviceWorker|https?:/i);
  const assets = Array.from(html.matchAll(/(?:src|href)="([^"]+)"/g), match => match[1]);
  assert.deepEqual(assets.sort(), ['/apple-touch-icon.png', '/favicon-32x32.png', '/icon-192.svg', '/stage/ui.css', '/stage/ui.mjs']);
  for (const path of assets) {
    const response = await read(path);
    assert.equal(response.status, 200, path);
    if (path.endsWith('.png')) assert.equal(response.headers.get('content-type'), 'image/png', path);
  }
  for (const path of ['/src/main.tsx', '/sw.js', '/.env.local', '/api/jobs/dispatch']) assert.equal((await read(path)).status, 404);
});

test('operator intake → agent proposes → authorized admin approves once; Dec 8, other client and inspection are untouched', async () => {
  const app = createApplication();
  const owner = client(app), agent = client(app), admin = client(app);
  await owner(app.launches.operator);
  await admin(app.launches.operator);
  await agent(app.launches.agent);
  await admin('/api/session', { persona: 'admin' });
  const snapshot = await (await owner('/api/hq')).json();
  const intake = () => owner('/api/intake', { sample: 'cancel-507' });
  const { inboxId, duplicate } = await (await intake()).json();
  assert.equal(duplicate, false);
  assert.deepEqual(await (await intake()).json(), { inboxId, duplicate: true });
  const agentView = await (await agent('/api/hq')).json();
  assert.deepEqual(agentView.jobs, []);
  assert.deepEqual(agentView.history, []);
  assert.ok(agentView.inbox.some(row => row.id === inboxId));
  for (const row of agentView.inbox) {
    assert.equal(row.disposition, 'matched');
    assert.deepEqual(Object.keys(row).sort(), ['disposition', 'id', 'summary']);
  }
  const propose = () => agent('/api/propose', { inboxId });
  const { proposalId } = await (await propose()).json();
  assert.ok(proposalId);
  assert.deepEqual(await (await propose()).json(), { proposalId, duplicate: true });
  assert.deepEqual((await (await owner('/api/hq')).json()).jobs, snapshot.jobs);
  assert.equal((await agent('/api/approve', { proposalId })).status, 403);
  const approvals = await Promise.all([admin('/api/approve', { proposalId }), admin('/api/approve', { proposalId })]);
  assert.deepEqual(approvals.map(response => response.status).sort(), [200, 409]);
  assert.equal((await (await intake()).json()).duplicate, true);
  const view = await (await owner('/api/hq')).json();
  assert.deepEqual(view.jobs, snapshot.jobs.map(job => job.id === 'job-6' ? { ...job, status: 'CANCELLED' } : job));
  assert.equal(view.proposals.find(row => row.id === proposalId).status, 'approved');
  const audit = view.history.filter(row => row.proposalId === proposalId);
  assert.deepEqual(audit.map(row => [row.action, row.actorId]), [['CHANGE_PROPOSED', 'fixture-agent'], ['JOB_STATUS_UPDATED', 'fixture-admin']]);
  assert.equal(audit[0].inboxId, inboxId);
  assert.ok(audit[0].mailboxId && audit[0].deliveryId);
  assert.deepEqual(audit[1].metadata, { previousStatus: 'SCHEDULED', nextStatus: 'CANCELLED' });
  assert.deepEqual([audit[1].previousVersion, audit[1].nextVersion], [1, 2]);
});

test('anonymous, worker, and restricted agent sessions cannot promote themselves; worker cannot read or mutate HQ', async () => {
  const app = createApplication();
  const request = client(app);
  assert.equal((await request('/api/hq')).status, 401);
  assert.equal((await request('/api/session', { persona: 'owner' })).status, 403);
  await request(app.launches.worker);
  for (const [path, payload] of [['/api/hq'], ['/api/intake', { sample: 'cancel-507' }], ['/api/propose', { inboxId: 'none' }], ['/api/approve', { proposalId: 'none' }]]) {
    assert.equal((await request(path, payload, { 'x-role': 'owner' })).status, 403);
  }
  for (const persona of ['owner', 'admin', 'agent']) assert.equal((await request('/api/session', { persona })).status, 403);
  await request(app.launches.agent);
  assert.equal((await request('/api/session', { persona: 'admin' })).status, 403);
  assert.equal((await request('/api/intake', { sample: 'cancel-507' })).status, 403);
});

test('host, origin, input shape and fixture selection fail closed', async () => {
  const app = createApplication(), request = client(app);
  assert.equal((await app.handle(new Request('http://example.invalid/'))).status, 403);
  await request(app.launches.operator);
  assert.equal((await request('/api/intake', { sample: 'cancel-507' }, { origin: 'null' })).status, 403);
  assert.equal((await request('/api/intake', { sample: 'real-mailbox' })).status, 400);
  assert.equal((await request('/api/approve', { proposalId: 'id', actorId: 'owner' })).status, 400);
  assert.equal((await request('/api/approve', { proposalId: 'missing' })).status, 404);
});

for (const [field, next] of Object.entries({ version: 2, providerJobVersion: 2, workDate: '2026-12-08', status: 'IN_PROGRESS', clientId: 'other', propertyId: 'other-507', providerJobId: 'different' })) {
  test(`approval verifies current ${field} on server and records a stale decision`, async () => {
    const jobs = structuredClone(seedJobs), app = createApplication(createStore(jobs)), request = client(app);
    await request(app.launches.operator);
    const { inboxId } = await (await request('/api/intake', { sample: 'cancel-507' })).json();
    const { proposalId } = await (await request('/api/propose', { inboxId })).json();
    jobs[0][field] = next;
    const before = structuredClone(jobs);
    assert.equal((await request('/api/approve', { proposalId })).status, 409);
    assert.deepEqual(jobs, before);
    const state = await (await request('/api/hq')).json();
    assert.equal(state.proposals.find(row => row.id === proposalId).status, 'stale');
    assert.equal(state.history.at(-1).action, 'STALE_APPROVAL_REJECTED');
    assert.equal(state.history.at(-1).actorId, 'fixture-owner');
  });
}
