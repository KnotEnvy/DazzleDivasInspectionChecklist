"use node";

import { connect } from 'node:tls';
import { v } from 'convex/values';
import { internal } from './_generated/api';
import { action, internalAction, type ActionCtx } from './_generated/server';
import type { Id } from './_generated/dataModel';
import { activeAdminId } from './lib/dazzleAccess';
import {
  imapDate, ImapResponseReader, parseFetchMessages, parseSearchUids, quoteImapString,
  type ImapFrame,
} from './lib/privateEmailImap';
import { extractPrivateEmailSender, preparePrivateEmailWorkOrder } from './workOrderUpdates';

type MailboxResult = { ok: boolean; configured: boolean; imported: number; message: string };
type PrivateEmailResult = MailboxResult & { scanned: number; host: string; port: number };
type AllMailboxesResult = { ok: boolean; imported: number; gmail: MailboxResult; privateEmail: MailboxResult; message: string };

async function readPrivateEmail(config: { host: string; port: number; user: string; password: string }) {
  const { host, port, user, password } = config;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Private Email IMAP port is invalid.');
  const login = `LOGIN ${quoteImapString(user)} ${quoteImapString(password)}`;
  const socket = connect({ host, port, servername: host, rejectUnauthorized: true });
  const deadline = setTimeout(() => socket.destroy(new Error('Private Email IMAP connection timed out.')), 15_000);
  const reader = new ImapResponseReader(socket);
  let commandNumber = 0;
  let greeted = false;

  async function command(verb: string, instruction = verb): Promise<ImapFrame[]> {
    const tag = `A${String(++commandNumber).padStart(4, '0')}`;
    socket.write(`${tag} ${instruction}\r\n`);
    const frames: ImapFrame[] = [];
    for (;;) {
      const frame = await reader.readFrame();
      const line = frame.lines[0];
      if (line.startsWith(`${tag} `)) {
        if (!/^OK(?:\s|$)/i.test(line.slice(tag.length + 1))) {
          throw new Error(`Private Email IMAP ${verb} failed.`);
        }
        return frames;
      }
      if (/^\* BYE\b/i.test(line) && verb !== 'LOGOUT') throw new Error('Private Email IMAP server closed the session.');
      frames.push(frame);
    }
  }

  try {
    const greeting = (await reader.readFrame()).lines[0];
    if (!/^\* (?:OK|PREAUTH)\b/i.test(greeting)) throw new Error('Private Email IMAP server rejected the connection.');
    greeted = true;
    if (!/^\* PREAUTH\b/i.test(greeting)) await command('LOGIN', login);
    await command('EXAMINE', 'EXAMINE "INBOX"');
    const since = imapDate(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));
    const uids = parseSearchUids(await command('SEARCH', `UID SEARCH SINCE ${since}`));
    if (uids.length === 0) return [];
    const frames = await command('FETCH', `UID FETCH ${uids.join(',')} (UID BODY.PEEK[HEADER.FIELDS (MESSAGE-ID SUBJECT FROM DATE)] BODY.PEEK[TEXT] BODY.PEEK[HEADER.FIELDS (CONTENT-TYPE CONTENT-TRANSFER-ENCODING CONTENT-DISPOSITION)])`);
    const seen = new Set<number>();
    return parseFetchMessages(frames).filter(({ uid, body, subject, messageId }) => {
      if (!(body || subject || messageId) || !uids.includes(uid) || seen.has(uid)) return false;
      seen.add(uid);
      return true;
    }).sort((left, right) => left.uid - right.uid);
  } finally {
    if (greeted && !socket.destroyed) {
      await command('LOGOUT').catch(() => undefined);
    }
    clearTimeout(deadline);
    socket.destroy();
  }
}

export const syncPrivateEmail = action({
  args: {},
  handler: async (ctx): Promise<PrivateEmailResult> => syncPrivateEmailForActor(ctx, await activeAdminId(ctx)),
});

export const syncPrivateEmailInternal = internalAction({
  args: { actorId: v.id('users') },
  handler: async (ctx, { actorId }): Promise<PrivateEmailResult> => {
    await ctx.runQuery(internal.dazzleTools.checkActor, { actorId });
    return syncPrivateEmailForActor(ctx, actorId);
  },
});

async function syncPrivateEmailForActor(ctx: ActionCtx, actorId: Id<'users'>): Promise<PrivateEmailResult> {
    const host = process.env.PRIVATE_EMAIL_IMAP_HOST?.trim() || 'mail.privateemail.com';
    const port = Number(process.env.PRIVATE_EMAIL_IMAP_PORT?.trim() || '993');
    const user = process.env.PRIVATE_EMAIL_USER?.trim();
    const password = process.env.PRIVATE_EMAIL_PASSWORD;
    if (!user || !password) {
      return { ok: false, configured: false, imported: 0, scanned: 0, host, port,
        message: 'Private Email credentials (PRIVATE_EMAIL_USER, PRIVATE_EMAIL_PASSWORD) are not set on this deployment yet. Server mail.privateemail.com:993 (SSL) is pre-configured.' };
    }

    let imported = 0;
    let scanned = 0;
    try {
      const messages = await readPrivateEmail({ host, port, user, password });
      scanned = messages.length;
      for (const { subject, body, from, messageId, uid } of messages) {
        const message = preparePrivateEmailWorkOrder(subject, body);
        if (!message) continue;
        const result = await ctx.runMutation(internal.workOrderUpdates.recordRequestInternal, {
          actorId, mailboxId: 'private-email', deliveryId: messageId || `private-email-uid-${uid}`, message,
          senderEmail: extractPrivateEmailSender(from),
        });
        if (result.imported) imported += 1;
      }
      return { ok: true, configured: true, imported, scanned, host, port,
        message: `Scanned ${scanned} Business Private Email message${scanned === 1 ? '' : 's'}; imported ${imported} new work-order candidate${imported === 1 ? '' : 's'}.` };
    } catch (error) {
      const detail = error instanceof Error && /^Private Email (?:IMAP |credentials )/.test(error.message)
        ? error.message : 'Business Private Email sync failed. Check the mailbox settings and try again.';
      return { ok: false, configured: true, imported, scanned, host, port, message: detail };
    }
}

export const syncAllMailboxes = action({
  args: {},
  handler: async (ctx): Promise<AllMailboxesResult> => syncAllMailboxesForActor(ctx, await activeAdminId(ctx)),
});

export const syncAllMailboxesInternal = internalAction({
  args: { actorId: v.id('users') },
  handler: async (ctx, { actorId }): Promise<AllMailboxesResult> => {
    await ctx.runQuery(internal.dazzleTools.checkActor, { actorId });
    return syncAllMailboxesForActor(ctx, actorId);
  },
});

async function syncAllMailboxesForActor(ctx: ActionCtx, actorId: Id<'users'>): Promise<AllMailboxesResult> {
    const [gmailResult, privateResult] = await Promise.allSettled([
      ctx.runAction(internal.workOrderUpdates.syncGmailInternal, { actorId }),
      syncPrivateEmailForActor(ctx, actorId),
    ]);
    const gmail: MailboxResult = gmailResult.status === 'fulfilled' ? gmailResult.value : {
      ok: false, configured: Boolean(process.env.GMAIL_CLIENT_ID?.trim() && process.env.GMAIL_CLIENT_SECRET?.trim() && process.env.GMAIL_REFRESH_TOKEN?.trim()),
      imported: 0, message: 'Great Ocean Gmail sync failed. Try again or check the mailbox settings.',
    };
    const privateEmail: MailboxResult = privateResult.status === 'fulfilled' ? {
      ok: privateResult.value.ok, configured: privateResult.value.configured, imported: privateResult.value.imported, message: privateResult.value.message,
    } : {
      ok: false, configured: Boolean(process.env.PRIVATE_EMAIL_USER?.trim() && process.env.PRIVATE_EMAIL_PASSWORD),
      imported: 0, message: 'Business Private Email sync failed. Try again or check the mailbox settings.',
    };
    return { ok: gmail.ok && privateEmail.ok, imported: gmail.imported + privateEmail.imported, gmail, privateEmail,
      message: `${gmail.message} ${privateEmail.message}` };
}
