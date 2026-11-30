import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { untilStopped } from '../../src/references/audit/scan.js';

export const ACQUISITION_HTTP_VERSION = 'acquisition-http-capture@1';
class CaptureFault extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
const fail = (code: string): never => {
  throw new CaptureFault(code);
};

/** Explicit private evaluation sink. No credentials, default telemetry or model calls. */
export async function createAcquisitionHttp(options: {
  directory: string;
  maxRequests: number;
  fetch?: typeof fetch;
  maxMetadataBytes?: number;
  maxPdfBytes?: number;
  timeoutMs?: number;
}) {
  const maxMetadataBytes = options.maxMetadataBytes ?? 2_000_000;
  const maxPdfBytes = options.maxPdfBytes ?? 5 * 1024 * 1024;
  const timeoutMs = options.timeoutMs ?? 30_000;
  if (
    !isAbsolute(options.directory) ||
    !Number.isInteger(options.maxRequests) ||
    options.maxRequests < 1 ||
    options.maxRequests > 250 ||
    !Number.isInteger(maxMetadataBytes) ||
    maxMetadataBytes < 1 ||
    maxMetadataBytes > 2_000_000 ||
    !Number.isInteger(maxPdfBytes) ||
    maxPdfBytes < 1 ||
    maxPdfBytes > 10 * 1024 * 1024 ||
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 30_000
  )
    fail('ACQUISITION_HTTP_OPTIONS_INVALID');
  await mkdir(options.directory, { recursive: false, mode: 0o700 });
  const transport = options.fetch ?? fetch;
  let admissions = 0,
    pending = 0,
    dispatches = 0,
    refusedBudget = 0,
    refusedScope = 0;
  const records: Record<string, unknown>[] = [];
  const persist = async (id: string, phase: string, value: unknown) => {
    try {
      await writeFile(
        join(options.directory, `${id}-${phase}.json`),
        JSON.stringify(value) + '\n',
        { flag: 'wx', mode: 0o600 },
      );
    } catch {
      fail('ACQUISITION_HTTP_RECORD_FAILED');
    }
  };
  const fetcher: typeof fetch = async (input, init) => {
    const callerSignal =
      init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const url = new URL(input instanceof Request ? input.url : String(input));
    const pdf =
      url.hostname === 'arxiv.org' &&
      /^\/pdf\/(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Za-z]{2})?\/\d{7})v[1-9]\d{0,4}$/u.test(
        url.pathname,
      );
    const metadata =
      (url.hostname === 'api.crossref.org' &&
        /^\/works(?:\/|$)/u.test(url.pathname)) ||
      (url.hostname === 'export.arxiv.org' && url.pathname === '/api/query');
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.hash ||
      url.port ||
      (!pdf && !metadata) ||
      (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase() !== 'GET' ||
      init?.body != null ||
      (pdf && url.search)
    ) {
      refusedScope++;
      fail('ACQUISITION_HTTP_SCOPE_REFUSED');
    }
    const limit = pdf ? maxPdfBytes : maxMetadataBytes;
    if (callerSignal?.aborted) fail('ACQUISITION_HTTP_CANCELLED');
    if (dispatches + pending >= options.maxRequests) {
      refusedBudget++;
      fail('ACQUISITION_HTTP_BUDGET_EXHAUSTED');
    }
    const ordinal = ++admissions,
      id = String(ordinal).padStart(4, '0');
    pending++;
    // Persist intent before network activity. An unfinished intent after a crash is
    // an unknown dispatch, never evidence that no request occurred.
    const record: Record<string, unknown> = {
      version: ACQUISITION_HTTP_VERSION,
      admission: ordinal,
      url: url.href,
      method: 'GET',
      bodyLimit: limit,
      intentAt: new Date().toISOString(),
    };
    records.push(record);
    try {
      await persist(id, 'intent', record);
    } catch {
      pending--;
      throw new Error('ACQUISITION_HTTP_RECORD_FAILED');
    }
    if (callerSignal?.aborted) {
      pending--;
      record.state = 'cancelled-before-dispatch';
      await persist(id, 'terminal', record);
      fail('ACQUISITION_HTTP_CANCELLED');
    }
    pending--;
    dispatches++;
    record.dispatch = dispatches;
    record.dispatchedAt = new Date().toISOString();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const signal = callerSignal
      ? AbortSignal.any([callerSignal, controller.signal])
      : controller.signal;
    let received: Response | undefined;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    const chunks: Uint8Array[] = [];
    let size = 0,
      complete = false;
    const started = Date.now();
    try {
      const response = await untilStopped(signal, () =>
        transport(input, {
          ...init,
          redirect: 'manual',
          credentials: 'omit',
          signal,
        }).then((value) => {
          // A noncooperating transport may produce headers after our deadline.
          // The losing promise must not leave its response stream alive.
          if (signal.aborted) void value.body?.cancel().catch(() => {});
          return value;
        }),
      );
      received = response;
      record.status = response.status;
      record.headersElapsedMs = Date.now() - started;
      await persist(id, 'headers', {
        status: response.status,
        contentType: response.headers.get('content-type'),
        contentLength: response.headers.get('content-length'),
        retryAfter: response.headers.get('retry-after'),
      });
      const declared = response.headers.get('content-length');
      if (declared && /^\d+$/u.test(declared) && Number(declared) > limit)
        fail('ACQUISITION_HTTP_BODY_LIMIT');
      if (response.body) {
        reader = response.body.getReader();
        while (true) {
          const part = await untilStopped(signal, () => reader!.read());
          if (part.done) break;
          if (
            !(part.value instanceof Uint8Array) ||
            size + part.value.byteLength > limit
          )
            fail('ACQUISITION_HTTP_BODY_LIMIT');
          size += part.value.byteLength;
          chunks.push(new Uint8Array(part.value));
        }
      }
      signal.throwIfAborted();
      complete = true;
      const body = Buffer.concat(chunks);
      await writeFile(join(options.directory, `${id}-body.bin`), body, {
        flag: 'wx',
        mode: 0o600,
      });
      record.bytes = size;
      record.sha256 = createHash('sha256').update(body).digest('hex');
      record.state = 'complete';
      record.elapsedMs = Date.now() - started;
      await persist(id, 'terminal', record);
      // Capture consumes the bounded decoded stream under the caller's original
      // abort/deadline. Replay identical bytes to the parser; this is not native
      // network-latency instrumentation and never weakens its payload ceiling.
      return new Response(body.length ? new Uint8Array(body) : null, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    } catch (cause) {
      const known =
        cause instanceof CaptureFault
          ? cause.code
          : signal.aborted
            ? 'ACQUISITION_HTTP_INTERRUPTED'
            : 'ACQUISITION_HTTP_FETCH_FAILED';
      record.state = 'incomplete';
      record.code = known;
      record.bytesCaptured = size;
      record.elapsedMs = Date.now() - started;
      // Prefixes are explicitly incomplete, not hashes/records of a whole body.
      if (!complete) {
        const prefix = Buffer.concat(chunks);
        await writeFile(join(options.directory, `${id}-prefix.bin`), prefix, {
          flag: 'wx',
          mode: 0o600,
        }).catch(() => fail('ACQUISITION_HTTP_RECORD_FAILED'));
        record.prefixSha256 = createHash('sha256').update(prefix).digest('hex');
      }
      await persist(id, complete ? 'capture-failure' : 'terminal', record);
      throw new Error(known);
    } finally {
      clearTimeout(timer);
      if (!complete) {
        controller.abort();
        if (reader) void reader.cancel().catch(() => {});
        else void received?.body?.cancel().catch(() => {});
      }
    }
  };
  return {
    fetch: fetcher,
    usage: () => ({
      admissions,
      pendingAdmissions: pending,
      httpDispatches: dispatches,
      maxHttpDispatches: options.maxRequests,
      budgetRefusals: refusedBudget,
      scopeRefusals: refusedScope,
    }),
    records: () => structuredClone(records),
  };
}
