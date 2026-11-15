// One-connection, rate-limited HTTP client for arXiv (RC-01, RC-02).
// arXiv asks bulk clients for at most one request every 3 seconds on a
// single connection. Requests run strictly one after another.

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;
export type Sleep = (ms: number) => Promise<void>;

export interface PoliteOptions {
  fetch?: Fetch;
  sleep?: Sleep;
  now?: () => number;
  intervalMs?: number;
  timeoutMs?: number;
  maxBytes?: number;
  maxRetries?: number;
  userAgent?: string;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
  ) {
    super(`HTTP_${status}`);
  }
}

const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const MAX_RETRY_AFTER_MS = 10 * 60_000;

export function retryAfterMs(
  header: string | null,
  now: number,
): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0)
    return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
  const at = Date.parse(header);
  return Number.isNaN(at)
    ? null
    : Math.min(Math.max(0, at - now), MAX_RETRY_AFTER_MS);
}

async function readCapped(response: Response, maxBytes: number) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes)
    throw new Error('RESPONSE_TOO_LARGE');
  if (!response.body) return Buffer.alloc(0);
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
    total += chunk.byteLength;
    if (total > maxBytes) throw new Error('RESPONSE_TOO_LARGE');
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export function politeClient(options: PoliteOptions = {}) {
  const fetchImpl = options.fetch ?? ((url, init) => fetch(url, init));
  const sleep =
    options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = options.now ?? Date.now;
  const interval = options.intervalMs ?? 3000;
  const timeout = options.timeoutMs ?? 5 * 60_000;
  const maxBytes = options.maxBytes ?? 100 * 1024 * 1024;
  const maxRetries = options.maxRetries ?? 4;
  const userAgent = options.userAgent ?? 'rai-reference-check-benchmark/1';
  let last = -Infinity;
  let queue: Promise<unknown> = Promise.resolve();

  async function once(url: string) {
    // Timers may fire a little early, so re-check the clock after each sleep
    // and never dispatch before the full interval has passed.
    for (let rounds = 0; ; rounds++) {
      const wait = last + interval - now();
      if (wait <= 0) break;
      if (rounds >= 50) throw new Error('CLOCK_NOT_ADVANCING');
      await sleep(wait);
    }
    last = now();
    const response = await fetchImpl(url, {
      headers: { 'user-agent': userAgent },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeout),
    });
    return response;
  }

  async function get(url: string) {
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await once(url);
      } catch (error) {
        if (attempt >= maxRetries) throw error;
        await sleep(interval * 2 ** attempt);
        continue;
      }
      if (response.ok)
        return {
          body: await readCapped(response, maxBytes),
          contentType: response.headers.get('content-type') ?? '',
        };
      await response.body?.cancel();
      if (!RETRYABLE.has(response.status) || attempt >= maxRetries)
        throw new HttpError(response.status, url);
      const hinted = retryAfterMs(response.headers.get('retry-after'), now());
      await sleep(Math.max(hinted ?? 0, interval * 2 ** attempt));
    }
  }

  // Serialise callers so there is only ever one request in flight.
  return {
    get(url: string) {
      const result = queue.then(() => get(url));
      queue = result.catch(() => undefined);
      return result;
    },
  };
}
