import { createHash } from 'node:crypto';
import { simpleParser } from 'mailparser';
import { ApplicationError } from '../domain/errors.js';

const invalid = (): never => {
  throw new ApplicationError('INVALID_INPUT');
};
const charsets = new Set(['utf-8', 'utf8', 'us-ascii', 'ascii']);
const forbidden = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffd]/u;
const canonicalText = (text: string) => text.replace(/\r\n/g, '\n').trim();
export const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');

function bytes(value: string, encoding: string, header = false): Buffer {
  if (encoding === 'base64') {
    const compact = value.replace(/[\t\r\n ]/g, '');
    if (
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
        compact,
      )
    )
      invalid();
    const decoded = Buffer.from(compact, 'base64');
    if (decoded.toString('base64') !== compact) invalid();
    return decoded;
  }
  if (encoding === 'quoted-printable') {
    const input = header ? value.replace(/_/g, ' ') : value.replace(/=\n/g, '');
    if (/[^\x09\x0a\x20-\x7e]/.test(input) || /=(?![a-f0-9]{2})/i.test(input))
      invalid();
    return Buffer.from(
      input.replace(/=([a-f0-9]{2})/gi, (_match, hex: string) =>
        String.fromCharCode(parseInt(hex, 16)),
      ),
      'latin1',
    );
  }
  if (!['7bit', '8bit'].includes(encoding)) invalid();
  if (encoding === '7bit' && /[^\x00-\x7f]/.test(value)) invalid();
  return Buffer.from(value, 'utf8');
}
function validateDecoded(buffer: Buffer, charset: string, header = false) {
  if (!charsets.has(charset)) invalid();
  if (
    ['ascii', 'us-ascii'].includes(charset) &&
    buffer.some((byte) => byte > 127)
  )
    invalid();
  try {
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    if (
      forbidden.test(decoded) ||
      /\r(?!\n)/.test(decoded) ||
      (header && /[\r\n]/.test(decoded))
    )
      invalid();
  } catch {
    invalid();
  }
}
function validateEncodedHeaders(value: string) {
  let remaining = value;
  for (const word of value.matchAll(/=\?([^?\s]+)\?([bq])\?([^?\s]*)\?=/gi)) {
    validateDecoded(
      bytes(
        word[3]!,
        word[2]!.toLowerCase() === 'b' ? 'base64' : 'quoted-printable',
        true,
      ),
      word[1]!.toLowerCase(),
      true,
    );
    remaining = remaining.replace(word[0], '');
  }
  if (remaining.includes('=?') || remaining.includes('?=')) invalid();
}
function envelope(raw: string) {
  const separator = raw.indexOf('\n\n');
  if (separator < 1 || separator > 16384) invalid();
  const lines = raw.slice(0, separator).split('\n');
  if (lines.length > 100 || lines.some((line) => Buffer.byteLength(line) > 998))
    invalid();
  const headers = new Map<string, string>();
  let key: string | undefined;
  for (const line of lines) {
    if (/^[\t ]/.test(line)) {
      if (!key) invalid();
      headers.set(key!, headers.get(key!)! + ' ' + line.trim());
      continue;
    }
    const match = /^([!#$%&'*+\-.^_`|~0-9a-z]+):[\t ]*(.*)$/i.exec(line);
    if (!match) invalid();
    key = match![1]!.toLowerCase();
    if (headers.has(key) && key !== 'received') invalid();
    headers.set(key, match![2]!);
  }
  for (const value of headers.values()) validateEncodedHeaders(value);
  return { headers, body: raw.slice(separator + 2) };
}
function contentType(value: string) {
  const type = /^([a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+)/i.exec(value);
  if (!type) invalid();
  const params = new Map<string, string>();
  let rest = value.slice(type![0].length);
  while (rest.trim()) {
    const match =
      /^\s*;\s*([a-z0-9-]+)\s*=\s*(?:"([^"\\\r\n]*)"|([a-z0-9!#$&^_.+:'()-]+))\s*/i.exec(
        rest,
      );
    if (!match || params.has(match[1]!.toLowerCase())) invalid();
    params.set(match![1]!.toLowerCase(), match![2] ?? match![3]!);
    rest = rest.slice(match![0].length);
  }
  return { type: type![1]!.toLowerCase(), params };
}

/** A deliberately narrow import profile. MailParser handles MIME decoding after strict validation. */
export async function parseEml(eml: string, signal: AbortSignal) {
  signal.throwIfAborted();
  if (
    Buffer.byteLength(eml, 'utf8') > 256_000 ||
    forbidden.test(eml) ||
    /\r(?!\n)/.test(eml)
  )
    invalid();
  const raw = eml.replace(/\r\n/g, '\n');
  const top = envelope(raw);
  if (!top.headers.has('from') || !top.headers.has('subject')) invalid();
  if (
    top.headers.has('mime-version') &&
    top.headers.get('mime-version') !== '1.0'
  )
    invalid();
  const validatePart = (
    part: ReturnType<typeof envelope>,
    allowed: readonly string[],
  ) => {
    const mime = contentType(
      part.headers.get('content-type') ?? 'text/plain; charset=us-ascii',
    );
    if (
      !allowed.includes(mime.type) ||
      part.headers.has('content-disposition') ||
      part.headers.has('content-id') ||
      mime.params.has('name')
    )
      invalid();
    if (mime.type.startsWith('text/')) {
      const charset = (mime.params.get('charset') ?? 'us-ascii').toLowerCase();
      validateDecoded(
        bytes(
          part.body,
          (
            part.headers.get('content-transfer-encoding') ?? '7bit'
          ).toLowerCase(),
        ),
        charset,
      );
    }
    return mime;
  };
  const mime = validatePart(top, ['text/plain', 'multipart/alternative']);
  if (mime.type === 'multipart/alternative') {
    if (
      !['7bit', '8bit'].includes(
        (top.headers.get('content-transfer-encoding') ?? '7bit').toLowerCase(),
      )
    )
      invalid();
    const boundary = mime.params.get('boundary');
    if (!boundary || !/^[a-z0-9'()+_,.\/:=?-]{1,70}$/i.test(boundary))
      invalid();
    const parts: string[] = [];
    let current: string[] | undefined;
    let closed = false;
    for (const line of top.body.split('\n')) {
      if (
        line.trimEnd() === '--' + boundary ||
        line.trimEnd() === '--' + boundary + '--'
      ) {
        if (closed) invalid();
        if (current) parts.push(current.join('\n'));
        closed = line.trimEnd() === '--' + boundary + '--';
        current = closed ? undefined : [];
      } else if (current) current.push(line);
      else if (line.trim()) invalid();
    }
    if (!closed || parts.length < 1 || parts.length > 2) invalid();
    const types = parts.map(
      (part) => validatePart(envelope(part), ['text/plain', 'text/html']).type,
    );
    if (
      types.filter((type) => type === 'text/plain').length !== 1 ||
      new Set(types).size !== types.length
    )
      invalid();
  }
  let mail;
  try {
    mail = await simpleParser(Buffer.from(eml, 'utf8'), {
      skipHtmlToText: true,
      skipTextToHtml: true,
      skipTextLinks: true,
      skipImageLinks: true,
      keepDeliveryStatus: true,
    });
  } catch {
    invalid();
  }
  signal.throwIfAborted();
  if (
    !mail ||
    mail.attachments.length ||
    mail.from?.value.length !== 1 ||
    !mail.from.value[0]?.address
  )
    invalid();
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(mail!.from!.value[0]!.address!))
    invalid();
  const subject = canonicalText(mail!.subject ?? '');
  const body = canonicalText(mail!.text ?? '');
  if (
    !subject ||
    !body ||
    subject.length > 4096 ||
    body.length > 100_000 ||
    forbidden.test(subject + body)
  )
    invalid();
  const messageId = mail!.messageId;
  if (
    top.headers.has('date') &&
    (!Number.isFinite(Date.parse(top.headers.get('date')!)) ||
      !mail!.date ||
      !Number.isFinite(mail!.date.getTime()))
  )
    invalid();
  if (
    top.headers.has('message-id') &&
    !/^<[^\s<>@]+@[^\s<>@]+>$/.test(top.headers.get('message-id')!)
  )
    invalid();
  if (messageId && !/^<[^\s<>@]+@[^\s<>@]+>$/.test(messageId)) invalid();
  const contentHash = hash(JSON.stringify([subject, body]));
  const address = mail!.from!.value[0]!.address!;
  const at = address.lastIndexOf('@');
  const sender = address.slice(0, at) + address.slice(at).toLowerCase();
  // Keep sender/message identity in a digest only; altered content never collides on Message-ID alone.
  const identityHash = hash(
    JSON.stringify([sender, messageId ?? null, contentHash]),
  );
  const priority = mail!.headers.get('priority');
  return {
    subject,
    body,
    contentHash,
    identityHash,
    declaredPriority:
      priority === 'high' || priority === 'low' ? priority : 'normal',
  };
}
