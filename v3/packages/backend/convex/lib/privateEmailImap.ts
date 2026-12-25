const MAX_LITERAL_BYTES = 12 * 1024 * 1024;
const MAX_LINE_BYTES = 32 * 1024;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function quoteImapString(value: string): string {
  if (/[\r\n\0]/.test(value)) throw new Error('Private Email credentials contain an invalid character.');
  return `"${value.replace(/[\\"]/g, '\\$&')}"`;
}

export function imapDate(date: Date): string {
  return `${String(date.getUTCDate()).padStart(2, '0')}-${MONTHS[date.getUTCMonth()]}-${date.getUTCFullYear()}`;
}

export type ImapFrame = { lines: string[]; literals: Buffer[] };

export class ImapResponseReader {
  private readonly iterator: AsyncIterator<Buffer>;
  private pending = Buffer.alloc(0) as Buffer;
  private totalBytes = 0;

  constructor(chunks: AsyncIterable<Buffer>) {
    this.iterator = chunks[Symbol.asyncIterator]();
  }

  private async readChunk(): Promise<Buffer> {
    const next = await this.iterator.next();
    if (next.done) throw new Error('Private Email IMAP connection closed unexpectedly.');
    this.totalBytes += next.value.length;
    if (this.totalBytes > 32 * 1024 * 1024) throw new Error('Private Email IMAP response exceeded the download limit.');
    return next.value;
  }

  private async readLine(): Promise<string> {
    for (;;) {
      const end = this.pending.indexOf('\r\n');
      if ((end === -1 ? this.pending.length : end) > MAX_LINE_BYTES) {
        throw new Error('Private Email IMAP response line exceeded the limit.');
      }
      if (end !== -1) {
        const line = this.pending.toString('ascii', 0, end);
        this.pending = this.pending.subarray(end + 2);
        return line;
      }
      this.pending = Buffer.concat([this.pending, await this.readChunk()]);
    }
  }

  private async readLiteral(size: number): Promise<Buffer> {
    if (!Number.isSafeInteger(size) || size > MAX_LITERAL_BYTES) {
      throw new Error('Private Email IMAP message exceeded the download limit.');
    }
    const literal = Buffer.allocUnsafe(size);
    let offset = 0;
    while (offset < size) {
      if (!this.pending.length) this.pending = await this.readChunk();
      const count = Math.min(size - offset, this.pending.length);
      this.pending.copy(literal, offset, 0, count);
      this.pending = this.pending.subarray(count);
      offset += count;
    }
    return literal;
  }

  async readFrame(): Promise<ImapFrame> {
    const lines: string[] = [];
    const literals: Buffer[] = [];
    for (;;) {
      const line = await this.readLine();
      lines.push(line);
      if (!/^\* \d+ FETCH \(/i.test(lines[0])) return { lines, literals };
      const length = /\{(\d+)\+?\}$/.exec(line);
      if (!length) return { lines, literals };
      if (literals.length >= 10) throw new Error('Private Email IMAP frame contained too many literals.');
      literals.push(await this.readLiteral(Number(length[1])));
    }
  }
}

export function parseSearchUids(frames: ImapFrame[]): number[] {
  const uids = frames.flatMap(({ lines }) => lines[0]?.match(/^\* SEARCH(?: (.*))?$/i)?.[1]?.trim().split(/\s+/) ?? []);
  return [...new Set(uids.filter(uid => /^\d+$/.test(uid)).map(Number))]
    .filter(uid => uid > 0 && uid <= 0xffffffff)
    .sort((left, right) => right - left)
    .slice(0, 25);
}

function readHeaders(raw: string): Map<string, string> {
  const headers = new Map<string, string>();
  for (const line of raw.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    if (!line) break;
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    const key = line.slice(0, colon).toLowerCase();
    if (!headers.has(key)) headers.set(key, line.slice(colon + 1).trim());
    else if (key === 'from') headers.set(key, '');
  }
  return headers;
}

function decodeCharset(bytes: Uint8Array, charset = 'utf-8'): string {
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

function decodeQuotedPrintable(value: string): Buffer {
  return Buffer.from(value.replace(/=\r?\n/g, '').replace(/=([\da-f]{2})/gi,
    (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16))), 'latin1');
}

export function decodeMimeHeader(value: string): string {
  return value.replace(/(=\?[^?\s]+\?[bq]\?[^?]*\?=)[\t ]+(?==\?[^?\s]+\?[bq]\?)/gi, '$1')
    .replace(/=\?([^?\s]+)\?([bq])\?([^?]*)\?=/gi, (_, charset: string, encoding: string, text: string) =>
      decodeCharset(encoding.toLowerCase() === 'b'
        ? Buffer.from(text, 'base64') : decodeQuotedPrintable(text.replace(/_/g, ' ')), charset));
}

export function htmlToText(html: string): string {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—' };
  return html.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(head|script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?(?:address|br|div|h[1-6]|hr|li|p|section|tr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#(?:x[\da-f]+|\d+)|[a-z]+);/gi, (entity, name: string) => {
      if (!name.startsWith('#')) return entities[name.toLowerCase()] ?? entity;
      const hex = name[1]?.toLowerCase() === 'x';
      const point = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
    })
    .replace(/[^\S\n]+/g, ' ').replace(/\n\s*\n/g, '\n').trim();
}

function mimeParam(header: string, param: 'boundary' | 'charset'): string | undefined {
  const match = new RegExp(`(?:^|;)\\s*${param}\\s*=\\s*(?:"((?:\\\\.|[^"\\\\])*)"|([^;\\s]+))`, 'i').exec(header);
  return match?.[1]?.replace(/\\(.)/g, '$1') ?? match?.[2];
}

function multipartBodies(raw: string, boundary: string): string[] {
  const escaped = boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const mark = new RegExp(`^--${escaped}(--)?[\\t ]*\\r?$`, 'gm');
  const parts: string[] = [];
  let start: number | undefined;
  for (const match of raw.matchAll(mark)) {
    if (start !== undefined) parts.push(raw.slice(start, match.index).replace(/\r?\n$/, ''));
    if (match[1] || parts.length >= 100) break;
    start = match.index + match[0].length + 1;
  }
  return parts;
}

function readMimePart(raw: string, headers: Map<string, string>, depth: number): { plain: string; html: string } {
  const empty = { plain: '', html: '' };
  if (depth > 10 || /^(?:attachment\b|[^;]+;.*\bfilename\*?\s*=)/i.test(headers.get('content-disposition') ?? '')) return empty;
  const contentType = headers.get('content-type') ?? 'text/plain';
  const type = contentType.split(';', 1)[0].trim().toLowerCase();
  if (type.startsWith('multipart/')) {
    const boundary = mimeParam(contentType, 'boundary');
    if (!boundary || boundary.length > 200) return empty;
    const parts = multipartBodies(raw, boundary);
    let fallback = '';
    for (const part of parts) {
      const separator = /\r?\n\r?\n|^\r?\n/.exec(part);
      if (!separator) continue;
      const partHeaders = readHeaders(part.slice(0, separator.index));
      const text = readMimePart(part.slice(separator.index + separator[0].length), partHeaders, depth + 1);
      if (text.plain) return text;
      fallback ||= text.html;
    }
    return { plain: '', html: fallback };
  }
  if (type !== 'text/plain' && type !== 'text/html') return empty;
  const encoding = headers.get('content-transfer-encoding')?.toLowerCase();
  const bytes = encoding === 'quoted-printable' ? decodeQuotedPrintable(raw)
    : encoding === 'base64' ? Buffer.from(raw, 'base64') : Buffer.from(raw, 'latin1');
  const decoded = decodeCharset(bytes, mimeParam(contentType, 'charset')).trim();
  return type === 'text/html' ? { plain: '', html: htmlToText(decoded) } : { plain: decoded, html: '' };
}

export type PrivateEmailMessage = { uid: number; messageId: string; subject: string; body: string; from: string };

export function parseFetchMessages(frames: ImapFrame[]): PrivateEmailMessage[] {
  const messages: PrivateEmailMessage[] = [];
  for (const { lines, literals } of frames) {
    if (!/^\* \d+ FETCH \(/i.test(lines[0] ?? '')) continue;
    const syntax = lines.join(' ').replace(/BODY\[[^\]]*\]/gi, 'BODY[]');
    const uid = Number(/\bUID (\d+)\b/i.exec(syntax)?.[1]);
    if (!Number.isInteger(uid) || uid < 1 || uid > 0xffffffff) continue;
    const headers = new Map<string, string>();
    let rawBody = '';
    for (const [index, literal] of literals.entries()) {
      if (/\bBODY\[HEADER\.FIELDS\b[^\]]*\]\s+\{\d+\+?\}$/i.test(lines[index])) {
        for (const [key, value] of readHeaders(literal.toString('utf8'))) headers.set(key, value);
      } else if (/\bBODY\[TEXT\]\s+\{\d+\+?\}$/i.test(lines[index])) {
        rawBody = literal.toString('latin1');
      }
    }
    const body = readMimePart(rawBody, headers, 0);
    messages.push({
      uid,
      messageId: headers.get('message-id') ?? '',
      subject: decodeMimeHeader(headers.get('subject') ?? ''),
      body: body.plain || body.html,
      from: headers.get('from') ?? '',
    });
  }
  return messages;
}
