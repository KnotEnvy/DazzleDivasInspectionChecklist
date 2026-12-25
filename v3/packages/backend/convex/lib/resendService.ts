const RESEND_API_URL = 'https://api.resend.com/emails';
const WEBHOOK_TOLERANCE_SECONDS = 300;

type EmailContent = { subject: string; text: string; html: string };
type EmailCategory = 'staff_invite' | 'staff_schedule_brief' | 'diagnostic';

export function getResendConfiguration() {
  const fromEmail = process.env.RESEND_FROM_EMAIL?.trim() || null;
  const replyToEmail = process.env.RESEND_REPLY_TO_EMAIL?.trim() || process.env.PRIVATE_EMAIL_USER?.trim() || null;
  return { configured: Boolean(process.env.RESEND_API_KEY?.trim() && fromEmail), fromEmail, replyToEmail };
}

export function escapeHtml(value: string): string {
  const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return value.replace(/[&<>"']/g, character => entities[character]);
}

function brandedCard(title: string, content: string): string {
  return `<div style="margin:0 auto;max-width:560px;padding:24px;border:1px solid #e2e8f0;border-top:4px solid #06b6d4;border-radius:14px;background:#ffffff;color:#0f172a;font:16px/1.6 Arial,sans-serif">
  <p style="margin:0 0 8px;color:#be185d;font-size:13px;font-weight:700;letter-spacing:2px;text-transform:uppercase">Dazzle Divas</p>
  <h1 style="margin:0 0 16px;font-size:28px;line-height:1.2">${escapeHtml(title)}</h1>${content}</div>`;
}

export function buildPasswordSetupEmail(params: { inviteUrl: string; recipientEmail: string; recipientName?: string; expires: Date }): EmailContent {
  const url = new URL(params.inviteUrl);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Password setup link must use HTTP or HTTPS.');
  const name = params.recipientName?.trim() || 'there';
  const expiration = params.expires.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC';
  const intro = 'Your Dazzle Divas Field Checklist account is ready. Use this link to set your password and finish signing in:';
  const footer = 'If you did not expect this invite, you can ignore this email.';
  const link = escapeHtml(params.inviteUrl);
  return {
    subject: 'Set your Dazzle Divas password',
    text: [`Hi ${name},`, '', intro, params.inviteUrl, '', `This link expires on ${expiration}.`, footer].join('\n'),
    html: brandedCard('Set your password', `<p>Hi ${escapeHtml(name)},</p><p>${intro}</p>
      <p><a href="${link}" style="display:inline-block;background:#be185d;border-radius:10px;color:#ffffff;font-weight:700;padding:12px 18px;text-decoration:none">Set Password</a></p>
      <p style="overflow-wrap:anywhere">If the button does not work, open: ${link}</p>
      <p>This link expires on ${escapeHtml(expiration)}.</p><p>${footer}</p>`),
  };
}

export type StaffScheduleBriefJob = {
  propertyName: string; jobType: string; scheduledStart: number; scheduledEnd: number; timezone?: string;
};

export function buildStaffScheduleBriefEmail(params: { recipientName: string; jobs: StaffScheduleBriefJob[] }): EmailContent {
  const lines = params.jobs.map(job => {
    const options = { dateStyle: 'medium', timeStyle: 'short' } as const;
    let timeZone = job.timezone ?? 'America/New_York';
    try { new Intl.DateTimeFormat('en-US', { timeZone }); } catch { timeZone = 'America/New_York'; }
    const format = new Intl.DateTimeFormat('en-US', { ...options, timeZone });
    const jobType = job.jobType.toLowerCase().replace(/_/g, ' ');
    return `${job.propertyName} — ${jobType} — ${format.formatRange(job.scheduledStart, job.scheduledEnd)} (${timeZone})`;
  });
  const intro = 'Here are your assigned Dazzle Divas jobs for the next 7 days.';
  const empty = 'You have no upcoming assignments in this window.';
  const footer = 'Check the Field Checklist for updates before heading to a job.';
  return {
    subject: 'Dazzle Divas · Your 7-day schedule',
    text: [`Hi ${params.recipientName},`, '', intro, '', ...(lines.length ? lines.map(line => `- ${line}`) : [empty]), '', footer].join('\n'),
    html: brandedCard('Your 7-day schedule', `<p>Hi ${escapeHtml(params.recipientName)},</p><p>${intro}</p>${lines.length
      ? `<ul>${lines.map(line => `<li>${escapeHtml(line)}</li>`).join('')}</ul>`
      : `<p>${empty}</p>`}<p>${footer}</p>`),
  };
}

export function buildResendTestEmail(): EmailContent {
  const text = 'If you received this message, Dazzle Divas V3 can send transactional email through Resend. This is a diagnostic, not a job alert or invoice.';
  return { subject: 'Dazzle Divas · Resend delivery test', text, html: brandedCard('Resend delivery test', `<p>${text}</p>`) };
}

export async function emailDeliveryKey(category: EmailCategory, input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return `${category}-${Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

function safeResendError(response: Response, payload: unknown): Error {
  const detail = payload && typeof payload === 'object' && 'name' in payload && typeof payload.name === 'string'
    && /^[a-z][a-z0-9_]{0,79}$/.test(payload.name) ? `: ${payload.name}` : '';
  return new Error(`Resend request failed (${response.status}${detail}).`);
}

export async function sendResendEmail(params: EmailContent & {
  to: string; category: EmailCategory; idempotencyKey?: string; entityRefId?: string;
}): Promise<{ emailId: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const { fromEmail, replyToEmail } = getResendConfiguration();
  if (!apiKey || !fromEmail) throw new Error('Resend is not configured (RESEND_API_KEY, RESEND_FROM_EMAIL).');
  const idempotencyKey = params.idempotencyKey ?? `${params.category}-${crypto.randomUUID()}`;
  const response = await fetch(RESEND_API_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({
      from: fromEmail, to: [params.to], subject: params.subject, text: params.text, html: params.html,
      ...(replyToEmail ? { reply_to: replyToEmail } : {}),
      headers: { 'X-Entity-Ref-ID': params.entityRefId ?? idempotencyKey },
      tags: [{ name: 'app', value: 'dazzle_divas_v3' }, { name: 'category', value: params.category }],
    }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw safeResendError(response, payload);
  if (typeof payload?.id !== 'string' || !payload.id) throw new Error('Resend did not return an email ID.');
  return { emailId: payload.id };
}

type ReceivedEmail = { subject?: string | null; text?: string | null; html?: string | null; message_id?: string | null; from?: string | null };

export async function retrieveResendEmail(emailId: string): Promise<ReceivedEmail> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) throw new Error('RESEND_API_KEY is not configured.');
  const response = await fetch(`${RESEND_API_URL}/receiving/${encodeURIComponent(emailId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw safeResendError(response, payload);
  if (!payload || typeof payload !== 'object') throw new Error('Resend returned an invalid received email.');
  return payload as ReceivedEmail;
}

export async function verifyResendWebhook(body: string, headers: Headers, secret: string, now = Date.now()): Promise<boolean> {
  const id = headers.get('svix-id');
  const timestamp = headers.get('svix-timestamp');
  const signatures = headers.get('svix-signature');
  if (!id || !timestamp || !/^\d+$/.test(timestamp) || !signatures || !secret.startsWith('whsec_')) return false;
  if (Math.abs(Math.floor(now / 1000) - Number(timestamp)) > WEBHOOK_TOLERANCE_SECONDS) return false;
  const fromBase64 = (value: string) => Uint8Array.from(atob(value), character => character.charCodeAt(0));
  try {
    const key = await crypto.subtle.importKey('raw', fromBase64(secret.slice(6)), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const signed = new TextEncoder().encode(`${id}.${timestamp}.${body}`);
    for (const signature of signatures.split(/\s+/)) {
      const [version, encoded] = signature.split(',');
      if (version !== 'v1' || !encoded || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) continue;
      if (await crypto.subtle.verify('HMAC', key, fromBase64(encoded), signed)) return true;
    }
    return false;
  } catch {
    return false;
  }
}
