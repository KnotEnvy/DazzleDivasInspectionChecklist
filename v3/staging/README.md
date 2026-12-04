# Dazzle HQ — synthetic local preview

This is an in-memory staging adapter, not a Convex deployment. It serves the V3 web index at `/` with the HQ module **instead of** the normal React/Convex/PWA bootstrap. Nothing in the normal web build imports the staging server. Do not use `bun run dev`, env sync, codegen, deployment, mailbox credentials, or an existing backend URL for this preview.

**Run from `v3/` on a machine that permits loopback sockets, using Node 24:**

```sh
node staging/server.mjs
```

Open the printed **operator** link on the same machine. The server binds only to `127.0.0.1:4178`; don't expose or forward it. The launch links are local capabilities: operator can simulate all four roles; separate agent and worker links cannot select a more privileged role. Use separate browser profiles if demonstrating two actors at once. The bare root is not an admin login. Stop with Ctrl-C; restarting clears every session, job change, and audit event.

1. In **Today**, note unit 507 has distinct December 6 and December 8 work orders. There is also a different client's unit 507.
2. As owner, open **Inbox** and receive `cancel-507` twice. The second receipt is a duplicate. Namecheap notices, conflicting dates and arrival cancellations never become actionable work orders.
3. Switch to agent. Only matched sanitized facts are visible. Propose the December 6 cancellation; the job is still scheduled.
4. Switch to admin and open **Review Changes**. Approve the cancellation. Only `job-6` becomes `CANCELLED`; `job-8` remains `SCHEDULED`. The reviewer history includes the proposing and approving actors. There is no dispatch, deletion, email, payroll change, or background work.
5. Open the worker link in a separate profile. Verify HQ is denied. To check layout, repeat at 390px and 1280px viewport widths and check keyboard navigation. In the browser network panel all requests must stay on the preview origin; no Convex socket, service worker, Gmail, IMAP, Track or Breezeway traffic is expected.

**Repeatable tests** (no installation, port, browser, or network required):

```sh
node --test --test-isolation=none staging/*.test.mjs
```

The suite covers pure intake/matching, the same Fetch handler used by the HTTP server, UI events and role transitions, and five existing V3 helper regressions. The provider's revision, when supplied, must agree with the synthetic provider job; approval independently rechecks that revision, local row version, identity, date and status. A successful approval reuses the V3 status patch and `JOB_STATUS_UPDATED` event definition. The synthetic event log is in memory, not the live `jobEvents` table.

**NitroBliss verification limits:** 43 tests passed (10 intake, 11 application, 17 UI, 5 regression). The rendered layouts, HTTP socket path, actual Convex auth/login, IndexedDB photo persistence/replay, and full Bun/Vitest suite were not verified. This sandbox denied loopback binding and browser startup; no privileges were requested. The original Bun manifest declares `bun@1.2.0`, and the unchanged lock resolves Convex to `1.32.0`.
