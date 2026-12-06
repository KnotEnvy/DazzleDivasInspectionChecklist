import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createStore, StageError } from './store.mjs';

const token = () => randomBytes(24).toString('hex');
const origin = 'http://127.0.0.1:4178';
const headers = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; worker-src 'none'",
};
const assets = new Map([
  ['/stage/ui.mjs', ['./ui.mjs', 'text/javascript']],
  ['/stage/ui.css', ['./ui.css', 'text/css']],
  ['/apple-touch-icon.png', ['../apps/web/public/apple-touch-icon.png', 'image/png']],
  ['/favicon-32x32.png', ['../apps/web/public/favicon-32x32.png', 'image/png']],
  ['/icon-192.svg', ['../apps/web/public/icon-192.svg', 'image/svg+xml']],
]);
const personas = new Map(['owner', 'admin', 'agent', 'worker'].map(role => [role, { id: `fixture-${role}`, role }]));
const json = (value, status = 200, extra = {}) => Response.json(value, { status, headers: { ...headers, ...extra } });

export function createApplication(store = createStore()) {
  const launches = Object.fromEntries(['operator', 'agent', 'worker'].map(role => [role, `/launch/${token()}`]));
  const sessions = new Map();
  const cookieName = 'dazzle_synthetic_hq';
  function startSession(scope, role, oldId) {
    sessions.delete(oldId);
    const id = token();
    sessions.set(id, { scope, actor: personas.get(role) });
    return `${cookieName}=${id}; Path=/; HttpOnly; SameSite=Strict`;
  }
  async function handle(request) {
    try {
      const url = new URL(request.url);
      if (url.origin !== origin) throw new StageError(403, 'Loopback preview only.');
      const cookie = (request.headers.get('cookie') ?? '').split(/;\s*/).find(value => value.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
      const session = sessions.get(cookie);
      const actor = session?.actor ?? null;
      const path = url.pathname;
      if (request.method === 'GET') {
        const launch = Object.entries(launches).find(([, route]) => route === path);
        if (launch) {
          const scope = launch[0];
          return new Response(null, { status: 303, headers: { ...headers, location: '/', 'set-cookie': startSession(scope, scope === 'operator' ? 'owner' : scope, cookie) } });
        }
        if (path === '/') {
          const index = await readFile(new URL('../apps/web/index.html', import.meta.url), 'utf8');
          const entry = '<script type="module" src="/src/main.tsx"></script>';
          if (!index.includes(entry)) throw new Error('V3 entry changed');
          const document = index.replace(entry, '<link rel="stylesheet" href="/stage/ui.css"><script type="module" src="/stage/ui.mjs"></script>').replace('Dazzle Divas Field Checklist', 'Dazzle HQ · Synthetic staging');
          return new Response(document, { headers: { ...headers, 'content-type': 'text/html; charset=utf-8' } });
        }
        if (assets.has(path)) {
          const [file, mime] = assets.get(path);
          return new Response(await readFile(new URL(file, import.meta.url)), { headers: { ...headers, 'content-type': mime } });
        }
        if (path === '/api/session') return json({ actor });
        if (path === '/api/hq') return json(store.view(actor));
      } else if (request.method === 'POST') {
        if (request.headers.get('origin') !== origin || request.headers.get('content-type')?.split(';')[0] !== 'application/json') throw new StageError(403, 'Same-origin JSON required.');
        let data;
        try { data = await request.json(); } catch { throw new StageError(400, 'Invalid JSON.'); }
        const field = { '/api/session': 'persona', '/api/intake': 'sample', '/api/propose': 'inboxId', '/api/approve': 'proposalId' }[path];
        if (!field) throw new StageError(404, 'Unknown stage operation.');
        if (!data || typeof data[field] !== 'string' || Object.keys(data).length !== 1) throw new StageError(400, `Expected only ${field}.`);
        if (path === '/api/session') {
          const scope = session?.scope ?? 'worker';
          if (!personas.has(data.persona) || (scope !== 'operator' && data.persona !== scope)) throw new StageError(403, 'Use the appropriate local launch link printed by the preview server.');
          return json({ actor: personas.get(data.persona) }, 200, { 'set-cookie': startSession(scope, data.persona, cookie) });
        }
        if (path === '/api/intake') return json(store.intake(actor, data.sample));
        if (path === '/api/propose') return json(store.propose(actor, data.inboxId));
        if (path === '/api/approve') return json(store.approve(actor, data.proposalId));
      }
      throw new StageError(404, 'Not part of this synthetic preview.');
    } catch (error) {
      return error instanceof StageError ? json({ error: error.message }, error.status) : json({ error: 'Staging request failed.' }, 500);
    }
  }
  return { handle, launches };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = createApplication();
  const server = createServer(async (incoming, outgoing) => {
    try {
      if (incoming.headers.host !== new URL(origin).host || !incoming.url.startsWith('/') || incoming.url.startsWith('//')) throw new StageError(403, 'Loopback only');
      const chunks = [];
      let size = 0;
      for await (const chunk of incoming) {
        size += chunk.length;
        if (size > 4096) throw new StageError(413, 'Request too large');
        chunks.push(chunk);
      }
      const request = new Request(origin + incoming.url, { method: incoming.method, headers: incoming.headers, body: size ? Buffer.concat(chunks) : undefined });
      const response = await app.handle(request);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      outgoing.writeHead(error instanceof StageError ? error.status : 400, headers);
      outgoing.end();
    }
  });
  server.listen(4178, '127.0.0.1', () => {
    console.log('Synthetic Dazzle HQ only. Nothing is saved, sent, or dispatched. Local preview links (do not share):');
    for (const [scope, path] of Object.entries(app.launches)) console.log(`${scope}: ${origin}${path}`);
  });
}
