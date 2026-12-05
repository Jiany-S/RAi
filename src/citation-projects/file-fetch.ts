import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { request } from 'node:https';

export type FileFetchCode =
  | 'FILE_URL_INVALID'
  | 'FILE_HOST_DENIED'
  | 'FILE_HOST_NOT_PUBLIC'
  | 'FILE_ACCESS_UNAVAILABLE'
  | 'FILE_DOWNLOAD_FAILED'
  | 'FILE_TOO_LARGE'
  | 'FILE_TIMEOUT'
  | 'FILE_CANCELLED';
const hostnamePattern =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
// Observation-derived egress admission only. An Azure account name is not proof
// of OpenAI ownership, native file identity, or the authenticity of its content.
const nativeRegionalHostnamePattern =
  /^oaisdmntpr[a-z0-9]{1,14}\.blob\.core\.windows\.net$/;
// Exact additional delivery observed through the authorized Codex file adapter.
// This admits no sibling/prefix wildcard and remains behind the same trusted opt-in.
const observedNativeRegionalHostnames: ReadonlySet<string> = new Set([
  'sdmntprdenmarkeast.oaiusercontent.com',
  'sdmntprpolandcentral.oaiusercontent.com',
]);
export class FileFetchError extends Error {
  readonly hostname?: string;
  constructor(
    readonly code: FileFetchCode,
    context?: { hostname?: string },
  ) {
    super(code);
    if (
      code === 'FILE_HOST_DENIED' &&
      typeof context?.hostname === 'string' &&
      hostnamePattern.test(context.hostname) &&
      !isIP(context.hostname)
    )
      this.hostname = context.hostname;
  }
}
/** A denied DNS name is diagnostic data only; never retain a URL, path, query or file ID. */
export function fileFetchDiagnostic(
  error: unknown,
): { hostname: string } | undefined {
  return error instanceof FileFetchError &&
    error.code === 'FILE_HOST_DENIED' &&
    error.hostname
    ? { hostname: error.hostname }
    : undefined;
}
export type PublicAddress = { address: string; family: 4 | 6 };
export interface FileDownloadResponse {
  status: number;
  contentLength?: string;
  contentType?: string;
  body: AsyncIterable<Uint8Array>;
  close(): void;
}
export type SelectedFileFetcher = (
  downloadUrl: string,
  signal: AbortSignal,
  /** Trusted intake policy only; never accepted from tool input. */
  budget?: { maxBytes: number; allowEmpty?: boolean },
) => Promise<Buffer>;

/** Fail closed on local, reserved, documentation and transition addresses. */
export function isPublicFileAddress(address: string): boolean {
  if (address.includes('%')) return false;
  if (isIP(address) === 4) {
    const [a, b, c] = address.split('.').map(Number) as [
      number,
      number,
      number,
      number,
    ];
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 &&
        (b === 168 ||
          (b === 88 && c === 99) ||
          (b === 0 && (c === 0 || c === 2)))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  if (isIP(address) !== 6) return false;
  const [first, second] = address
    .toLowerCase()
    .split(':')
    .map((value) => parseInt(value || '0', 16));
  return (
    first !== undefined &&
    first >= 0x2000 &&
    first <= 0x3fff &&
    first !== 0x2002 &&
    first !== 0x3fff &&
    !(
      first === 0x2001 &&
      (second === undefined || second <= 0x1ff || second === 0xdb8)
    )
  );
}

async function stopped<T>(
  signal: AbortSignal,
  action: () => Promise<T>,
): Promise<T> {
  signal.throwIfAborted();
  let abort!: () => void;
  const cancellation = new Promise<never>((_, reject) => {
    abort = () => reject(new Error('FILE_FETCH_STOPPED'));
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([cancellation, Promise.resolve().then(action)]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

async function download(input: {
  url: URL;
  address: PublicAddress;
  signal: AbortSignal;
  accept?: 'text/html';
}): Promise<FileDownloadResponse> {
  return new Promise((resolve, reject) => {
    const connection = request(
      input.url,
      {
        method: 'GET',
        agent: false,
        signal: input.signal,
        servername: input.url.hostname,
        family: input.address.family,
        // Explicit family keeps Node on this single pinned lookup answer.
        lookup: (_host, _options, callback) =>
          callback(null, input.address.address, input.address.family),
        headers: {
          accept:
            input.accept ??
            'application/pdf, application/zip, application/octet-stream',
        },
      },
      (response) =>
        resolve({
          status: response.statusCode ?? 0,
          ...(response.headers['content-length'] === undefined
            ? {}
            : { contentLength: response.headers['content-length'] }),
          ...(response.headers['content-type'] === undefined
            ? {}
            : { contentType: response.headers['content-type'] }),
          body: response,
          close: () => response.destroy(),
        }),
    );
    connection.once('error', reject);
    connection.end();
  });
}

/**
 * A native host file reference is still untrusted network input. Only a trusted
 * constructor can set hosts/ports; every DNS answer must be public and the
 * selected address is pinned into the actual TLS connection. No redirects,
 * cookies, user headers, server paths or reusable URL storage are supported.
 */
export function createSelectedFileFetcher(options: {
  allowedHosts: readonly string[];
  /** Trusted native-intake composition only; other fetchers remain exact-host. */
  allowNativeRegionalHosts?: boolean;
  maxBytes?: number;
  timeoutMs?: number;
  allowEmpty?: boolean;
  accept?: 'text/html';
  resolve?: (hostname: string) => Promise<readonly PublicAddress[]>;
  transport?: typeof download;
}): SelectedFileFetcher {
  const maxBytes = options.maxBytes ?? 10 * 1024 * 1024,
    timeoutMs = options.timeoutMs ?? 30_000;
  if (
    !Number.isSafeInteger(maxBytes) ||
    maxBytes < 1 ||
    maxBytes > 10 * 1024 * 1024 ||
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 60_000 ||
    (options.allowNativeRegionalHosts !== undefined &&
      typeof options.allowNativeRegionalHosts !== 'boolean') ||
    options.allowedHosts.length > 20 ||
    options.allowedHosts.some(
      (host) =>
        !hostnamePattern.test(host) ||
        host !== host.toLowerCase() ||
        isIP(host),
    )
  )
    throw new Error('INVALID_FILE_FETCH_CONFIGURATION');
  const hosts = new Set(options.allowedHosts);
  const resolve =
    options.resolve ??
    (async (host: string) =>
      (await lookup(host, { all: true, verbatim: true })).map((value) => ({
        address: value.address,
        family: value.family as 4 | 6,
      })));
  const transport = options.transport ?? download;
  return async (raw, caller, budget) => {
    if (caller.aborted) throw new FileFetchError('FILE_CANCELLED');
    const byteLimit = budget?.maxBytes ?? maxBytes;
    const allowEmpty =
      options.allowEmpty === true || budget?.allowEmpty === true;
    if (
      !Number.isSafeInteger(byteLimit) ||
      byteLimit < (allowEmpty ? 0 : 1) ||
      byteLimit > maxBytes
    )
      throw new FileFetchError('FILE_TOO_LARGE');
    let url: URL;
    try {
      if (
        typeof raw !== 'string' ||
        raw.length > 8192 ||
        /[\x00-\x20\x7f]/.test(raw)
      )
        throw new Error();
      const authority = /^https:\/\/([^/?#]+)/.exec(raw)?.[1];
      if (!authority || /[@%\\]|[^\x21-\x7e]/.test(authority))
        throw new Error();
      url = new URL(raw);
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.hash ||
        (url.port && url.port !== '443') ||
        !hostnamePattern.test(url.hostname) ||
        isIP(url.hostname)
      )
        throw new Error();
    } catch {
      throw new FileFetchError('FILE_URL_INVALID');
    }
    if (
      !hosts.has(url.hostname) &&
      !(
        options.allowNativeRegionalHosts === true &&
        (nativeRegionalHostnamePattern.test(url.hostname) ||
          observedNativeRegionalHostnames.has(url.hostname))
      )
    )
      throw new FileFetchError('FILE_HOST_DENIED', { hostname: url.hostname });
    const signal = AbortSignal.any([caller, AbortSignal.timeout(timeoutMs)]);
    let response: FileDownloadResponse | undefined;
    try {
      const addresses = await stopped(signal, () => resolve(url.hostname));
      if (
        !addresses.length ||
        addresses.length > 20 ||
        addresses.some(
          (value) =>
            ![4, 6].includes(value.family) ||
            isIP(value.address) !== value.family ||
            !isPublicFileAddress(value.address),
        )
      )
        throw new FileFetchError('FILE_HOST_NOT_PUBLIC');
      response = await stopped(signal, async () => {
        const value = await transport({
          url,
          address: addresses[0]!,
          signal,
          ...(options.accept ? { accept: options.accept } : {}),
        });
        if (signal.aborted) {
          try {
            value.close();
          } catch {
            /* cleanup is best effort */
          }
          signal.throwIfAborted();
        }
        return value;
      });
      if (response.status !== 200)
        throw new FileFetchError(
          [403, 404, 410].includes(response.status)
            ? 'FILE_ACCESS_UNAVAILABLE'
            : 'FILE_DOWNLOAD_FAILED',
        );
      if (
        options.accept === 'text/html' &&
        !/^text\/html(?:\s*;|$)/iu.test(response.contentType ?? '')
      )
        throw new FileFetchError('FILE_DOWNLOAD_FAILED');
      if (
        response.contentLength !== undefined &&
        (!/^\d+$/.test(response.contentLength) ||
          Number(response.contentLength) > byteLimit)
      )
        throw new FileFetchError('FILE_TOO_LARGE');
      const chunks: Buffer[] = [];
      let size = 0;
      const iterator = response.body[Symbol.asyncIterator]();
      while (true) {
        const part = await stopped(signal, () => iterator.next());
        if (part.done) break;
        if (!(part.value instanceof Uint8Array))
          throw new FileFetchError('FILE_DOWNLOAD_FAILED');
        size += part.value.byteLength;
        if (size > byteLimit) throw new FileFetchError('FILE_TOO_LARGE');
        chunks.push(Buffer.from(part.value));
      }
      if (
        (!size && !allowEmpty) ||
        (response.contentLength !== undefined &&
          size !== Number(response.contentLength))
      )
        throw new FileFetchError('FILE_DOWNLOAD_FAILED');
      return Buffer.concat(chunks, size);
    } catch (error) {
      if (signal.aborted)
        throw new FileFetchError(
          caller.aborted ? 'FILE_CANCELLED' : 'FILE_TIMEOUT',
        );
      throw error instanceof FileFetchError
        ? error
        : new FileFetchError('FILE_DOWNLOAD_FAILED');
    } finally {
      try {
        response?.close();
      } catch {
        /* cleanup must not reveal transport errors */
      }
    }
  };
}
