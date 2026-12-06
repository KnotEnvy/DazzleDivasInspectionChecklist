import { createHmac } from 'node:crypto';
import { Duplex } from 'node:stream';
import { connect } from 'node:tls';
import { afterEach, describe, expect, it, vi } from 'vitest';
import http from '../http';
import { syncPrivateEmail } from '../privateEmailSync';
import { sendStaffScheduleBrief } from '../users';
import { buildPasswordSetupEmail, sendPasswordSetupEmail } from './onboardingEmail';
import { buildStaffScheduleBriefEmail, escapeHtml, getResendConfiguration, sendResendEmail, verifyResendWebhook } from './resendService';
import { decodeMimeHeader, imapDate, ImapResponseReader, parseFetchMessages, parseSearchUids, quoteImapString } from './privateEmailImap';

vi.mock('node:tls', () => ({ connect: vi.fn() }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function mockResend() {
  vi.stubEnv('RESEND_API_KEY', ' synthetic-api-key ');
  vi.stubEnv('RESEND_FROM_EMAIL', 'Dazzle Divas <mailer@example.test>');
  vi.stubEnv('RESEND_REPLY_TO_EMAIL', undefined);
  vi.stubEnv('PRIVATE_EMAIL_USER', ' dispatch@example.test ');
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ id: 'synthetic-email-id' }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('Resend email service', () => {
  it('sends idempotency, unique entity headers, app/category tags, and fallback reply-to', async () => {
    const fetchMock = mockResend();
    const email = { to: 'staff@example.test', subject: 'Test', text: 'Text', html: '<p>Text</p>', category: 'staff_schedule_brief' as const };
    await expect(sendResendEmail({ ...email, idempotencyKey: 'retry-key', entityRefId: 'new-entity' }))
      .resolves.toEqual({ emailId: 'synthetic-email-id' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init?.headers).toMatchObject({ 'Idempotency-Key': 'retry-key', Authorization: 'Bearer synthetic-api-key' });
    expect(JSON.parse(String(init?.body))).toMatchObject({
      from: 'Dazzle Divas <mailer@example.test>', to: ['staff@example.test'], reply_to: 'dispatch@example.test',
      headers: { 'X-Entity-Ref-ID': 'new-entity' },
      tags: [{ name: 'app', value: 'dazzle_divas_v3' }, { name: 'category', value: 'staff_schedule_brief' }],
    });
    vi.stubEnv('RESEND_REPLY_TO_EMAIL', ' explicit@example.test ');
    expect(getResendConfiguration().replyToEmail).toBe('explicit@example.test');
  });

  it('deduplicates invite retries without reusing a thread header for a fresh link or exposing the token', async () => {
    const fetchMock = mockResend();
    const invite = { recipientEmail: 'staff@example.test', inviteUrl: 'https://app.example.test/invite?token=secret-link-token', expires: new Date('2026-12-15T12:00:00Z') };
    await sendPasswordSetupEmail(invite);
    await sendPasswordSetupEmail(invite);
    await sendPasswordSetupEmail({ ...invite, inviteUrl: `${invite.inviteUrl}-fresh` });
    const keys = fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get('Idempotency-Key'));
    const entities = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).headers['X-Entity-Ref-ID']);
    expect(entities).toEqual(keys);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[0]).not.toBe(keys[2]);
    expect(keys[0]).not.toContain('secret-link-token');
  });

  it('sends identical manual staff schedule briefs with distinct delivery keys and entity headers', async () => {
    const fetchMock = mockResend();
    const handler = (sendStaffScheduleBrief as unknown as { _handler: (ctx: unknown, args: unknown) => Promise<unknown> })._handler;
    const ctx = {
      auth: { getUserIdentity: async () => ({ subject: 'admin-id|session-id' }) },
      runQuery: vi.fn().mockImplementation(async (_ref, args) => args.from === undefined
        ? { _id: 'admin-id', role: 'ADMIN', isActive: true }
        : { name: 'Synthetic Staff', email: 'staff@example.test', jobs: [] }),
    };
    await handler(ctx, { userId: 'staff-id' });
    await handler(ctx, { userId: 'staff-id' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const keys = fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get('Idempotency-Key'));
    const entities = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).headers['X-Entity-Ref-ID']);
    expect(keys).toEqual([expect.stringMatching(/^staff_schedule_brief-/), expect.stringMatching(/^staff_schedule_brief-/)]);
    expect(keys[0]).not.toBe(keys[1]);
    expect(entities).toEqual(keys);
  });

  it('escapes invite and schedule HTML and keeps a plain-text alternative', () => {
    expect(escapeHtml(`<staff & "guest's">`)).toBe('&lt;staff &amp; &quot;guest&#39;s&quot;&gt;');
    const inviteUrl = 'https://app.example.test/invite?token=abc&redirect="staff"';
    const invite = buildPasswordSetupEmail({ recipientName: '<Staff>', recipientEmail: 'staff@example.test', inviteUrl, expires: new Date() });
    expect(invite.html).toContain('Hi &lt;Staff&gt;');
    expect(invite.html).toContain('token=abc&amp;redirect=&quot;staff&quot;');
    expect(invite.text).toContain(inviteUrl);
    const brief = buildStaffScheduleBriefEmail({ recipientName: '<Staff>', jobs: [{ propertyName: 'Cottage <West>', jobType: 'DEEP_CLEAN', scheduledStart: 0, scheduledEnd: 3600000, timezone: 'UTC' }] });
    expect(brief.html).toContain('Cottage &lt;West&gt;');
    expect(brief.text).toContain('Cottage <West> — deep clean');
  });

  it('parses provider errors without exposing the raw response', async () => {
    const fetchMock = mockResend();
    fetchMock.mockResolvedValueOnce(Response.json({ name: 'validation_error', message: 'private user data' }, { status: 422 }));
    await expect(sendResendEmail({ to: 'staff@example.test', subject: 'Test', text: 'Test', html: '<p>Test</p>', category: 'diagnostic' }))
      .rejects.toThrow('Resend request failed (422: validation_error).');
  });
});

describe('Svix signature verification', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  const signingKey = Buffer.from('synthetic webhook key for testing');
  const secret = `whsec_${signingKey.toString('base64')}`;
  const body = '{"type":"email.received","data":{"subject":"clean scheduled"}}';

  function signedHeaders(timestamp = Math.floor(now / 1000)) {
    const id = 'msg_synthetic';
    const digest = createHmac('sha256', signingKey).update(`${id}.${timestamp}.${body}`).digest('base64');
    return new Headers({ 'svix-id': id, 'svix-timestamp': String(timestamp), 'svix-signature': `v2,skip v1,${digest}` });
  }

  it('accepts a valid signature and rejects a modified body, invalid version, or invalid secret', async () => {
    const headers = signedHeaders();
    await expect(verifyResendWebhook(body, headers, secret, now)).resolves.toBe(true);
    await expect(verifyResendWebhook(`${body} `, headers, secret, now)).resolves.toBe(false);
    await expect(verifyResendWebhook(body, headers, 'whsec_not*base64', now)).resolves.toBe(false);
    headers.set('svix-signature', 'v2,skip');
    await expect(verifyResendWebhook(body, headers, secret, now)).resolves.toBe(false);
  });

  it('rejects an expired or future-dated timestamp, even with a valid HMAC', async () => {
    await expect(verifyResendWebhook(body, signedHeaders(), secret, now + 301_000)).resolves.toBe(false);
    await expect(verifyResendWebhook(body, signedHeaders(), secret, now - 301_000)).resolves.toBe(false);
  });
});

describe('Resend webhook route', () => {
  function signedRequest(body: string, valid = true) {
    const id = 'msg_synthetic';
    const timestamp = Math.floor(Date.now() / 1000);
    const key = Buffer.from('synthetic webhook key for route testing');
    vi.stubEnv('RESEND_WEBHOOK_SECRET', `whsec_${key.toString('base64')}`);
    const digest = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');
    return new Request('https://api.example.test/webhooks/resend', { method: 'POST', body: valid ? body : `${body} `,
      headers: { 'svix-id': id, 'svix-timestamp': String(timestamp), 'svix-signature': `v1,${digest}` } });
  }

  function webhookHandler() {
    const endpoint = http.lookup('/webhooks/resend', 'POST')?.[0];
    return (endpoint as unknown as { _handler: (ctx: unknown, request: Request) => Promise<Response> })._handler;
  }

  it.each(['event', 'received email'])('uses the sender from the %s and the original Message-ID to deduplicate against IMAP', async (senderSource) => {
    const fetchMock = mockResend();
    fetchMock.mockResolvedValueOnce(Response.json({ text: 'Please clean Ocean House on 2026-12-15.',
      ...(senderSource === 'received email' ? { from: 'Dispatch <Notices@TrackHS.com>' } : {}) }));
    const runQuery = vi.fn().mockResolvedValue('admin-id');
    const runMutation = vi.fn().mockResolvedValue({ id: 'update-id', imported: true });
    const body = JSON.stringify({ type: 'email.received', data: { email_id: 'inbound-id', message_id: '<mail@example.test>', subject: 'Cleaning request',
      ...(senderSource === 'event' ? { from: 'Dispatch <Notices@TrackHS.com>' } : {}) } });
    const response = await webhookHandler()({ runQuery, runMutation }, signedRequest(body));
    expect(await response.json()).toEqual({ ok: true });
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.resend.com/emails/receiving/inbound-id');
    expect(runMutation).toHaveBeenCalledWith(expect.anything(), { actorId: 'admin-id', mailboxId: 'private-email',
      deliveryId: '<mail@example.test>', message: 'Cleaning request\nPlease clean Ocean House on 2026-12-15.', senderEmail: 'notices@trackhs.com' });
  });

  it('acknowledges delivery events and rejects tampered payloads without reading or writing Convex data', async () => {
    const runQuery = vi.fn();
    const runMutation = vi.fn();
    const handler = webhookHandler();
    const body = JSON.stringify({ type: 'email.delivered', data: {} });
    await expect((await handler({ runQuery, runMutation }, signedRequest(body))).json()).resolves.toEqual({ ok: true });
    expect((await handler({ runQuery, runMutation }, signedRequest(body, false))).status).toBe(401);
    expect(runQuery).not.toHaveBeenCalled();
    expect(runMutation).not.toHaveBeenCalled();
  });
});

describe('Private Email IMAP and MIME parsing', () => {
  const literal = (prefix: string, text: string) => Buffer.from(`${prefix} {${Buffer.byteLength(text)}}\r\n${text}`);

  it('imports the fetched message even when a flags-only frame for the same UID arrives first', async () => {
    vi.stubEnv('PRIVATE_EMAIL_USER', 'dispatch@example.test');
    vi.stubEnv('PRIVATE_EMAIL_PASSWORD', 'synthetic-password');
    const wire = Buffer.concat([
      Buffer.from('* OK ready\r\nA0001 OK logged in\r\nA0002 OK read-only\r\n* SEARCH 41\r\nA0003 OK search complete\r\n'),
      Buffer.from('* 1 FETCH (UID 41 FLAGS (\\Seen))\r\n'),
      literal('* 1 FETCH (UID 41 BODY[HEADER.FIELDS (MESSAGE-ID SUBJECT FROM DATE)]', 'Message-ID: <mail@example.test>\r\nSubject: Cleaning request\r\nFrom: Breezeway <Notice@Breezeway.io>\r\n\r\n'),
      literal(' BODY[TEXT]', 'Please clean Ocean House on 2026-12-15.'),
      Buffer.from(')\r\nA0004 OK fetch complete\r\n* BYE logout\r\nA0005 OK logout complete\r\n'),
    ]);
    const socket = new Duplex({ read() {}, write(_chunk, _encoding, done) { done(); } });
    socket.push(wire);
    vi.mocked(connect).mockReturnValueOnce(socket as ReturnType<typeof connect>);
    const handler = (syncPrivateEmail as unknown as { _handler: (ctx: unknown, args: unknown) => Promise<unknown> })._handler;
    const runMutation = vi.fn().mockResolvedValue({ imported: true });
    await expect(handler({
      auth: { getUserIdentity: async () => ({ subject: 'admin-id|session-id' }) },
      runQuery: vi.fn().mockResolvedValue({ _id: 'admin-id', role: 'ADMIN', isActive: true }),
      runMutation,
    }, {})).resolves.toMatchObject({ ok: true, scanned: 1, imported: 1 });
    expect(runMutation).toHaveBeenCalledExactlyOnceWith(expect.anything(), { actorId: 'admin-id', mailboxId: 'private-email',
      deliveryId: '<mail@example.test>', message: 'Cleaning request\nPlease clean Ocean House on 2026-12-15.', senderEmail: 'notice@breezeway.io' });
  });

  it('consumes byte-split UTF-8 literals without interpreting fake tags inside the body', async () => {
    const wire = Buffer.concat([
      literal('* 1 FETCH (UID 41 BODY[HEADER.FIELDS (MESSAGE-ID SUBJECT FROM DATE)]', 'Message-ID: <synthetic@example.test>\r\nSubject: =?UTF-8?Q?Caf=C3=A9?=\r\n =?UTF-8?B?IGNsZWFu?=\r\n\r\n'),
      literal(' BODY[TEXT]', 'Please clean Café.\r\nA0004 OK not a tagged response'),
      Buffer.from(')\r\nA0004 OK FETCH completed\r\n'),
    ]);
    const reader = new ImapResponseReader((async function* () {
      for (let offset = 0; offset < wire.length; offset += 3) yield wire.subarray(offset, offset + 3);
    })());
    expect(parseFetchMessages([await reader.readFrame()])).toEqual([{
      uid: 41, messageId: '<synthetic@example.test>', subject: 'Café clean', body: 'Please clean Café.\r\nA0004 OK not a tagged response', from: '',
    }]);
    expect((await reader.readFrame()).lines[0]).toBe('A0004 OK FETCH completed');
    expect(decodeMimeHeader('=?ISO-8859-1?Q?Caf=E9_Div=E1s?=')).toBe('Café Divás');
  });

  it('prefers quoted-printable plain text over a base64 HTML alternative and ignores attachments', () => {
    const body = ['--sample', 'Content-Type: text/plain', 'Content-Disposition: attachment', '', 'Not a job',
      '--sample', 'Content-Type: text/html', 'Content-Transfer-Encoding: base64', '', 'PHA+SFRNTDwvcD4=',
      '--sample', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: quoted-printable', '',
      'Please clean Caf=C3=A9.\r\nLine =\r\nwrapped.', '--sample--'].join('\r\n');
    const syntax = ['* 2 FETCH (BODY[TEXT] {100}', ' UID 55 BODY[HEADER.FIELDS (CONTENT-TYPE CONTENT-TRANSFER-ENCODING)] {60}', ')'];
    expect(parseFetchMessages([{ lines: syntax, literals: [Buffer.from(body), Buffer.from('Content-Type: multipart/mixed; boundary="sample"\r\n\r\n')] }])[0]?.body)
      .toBe('Please clean Café.\r\nLine wrapped.');
    const html = '<style>work order</style><p>Clean &amp; inspect</p><p>Second line</p>';
    expect(parseFetchMessages([{ lines: syntax, literals: [Buffer.from(Buffer.from(html).toString('base64')), Buffer.from('Content-Type: text/html\r\nContent-Transfer-Encoding: base64\r\n\r\n')] }])[0]?.body)
      .toBe('Clean & inspect\nSecond line');
  });

  it('quotes credentials safely and selects only the newest 25 valid UIDs', () => {
    expect(quoteImapString('staff"name\\domain')).toBe('"staff\\"name\\\\domain"');
    expect(() => quoteImapString('abc\r\nEXAMINE INBOX')).toThrow('invalid character');
    expect(imapDate(new Date('2026-12-01T00:00:00Z'))).toBe('01-Dec-2026');
    const uids = Array.from({ length: 30 }, (_, index) => index + 1);
    expect(parseSearchUids([{ lines: [`* SEARCH 0 ${uids.join(' ')} 30 4294967296 invalid`], literals: [] }]))
      .toEqual(uids.reverse().slice(0, 25));
  });
});
