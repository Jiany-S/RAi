import { setTimeout as delay } from 'node:timers/promises';
import type { ResolverResult } from '../resolver.js';

type Reason = Extract<ResolverResult, { status: 'unreachable' }>['reason'];
export type JsonResult =
  | { status: 'ok'; value: unknown }
  | { status: 'not-found' }
  | { status: 'unreachable'; reason: Reason };
export interface TransportOptions {
  fetch?: typeof fetch;
  /** Wall time for HTTP-date Retry-After; also the deterministic test clock. */
  now?: () => number;
  /** Elapsed pacing clock; defaults to performance.now unless now is injected. */
  monotonicNow?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  timeoutMs?: number;
  requestTimeoutMs?: number;
}

// Same bounded-fetch, stream consumption and Retry-After rules as provider.ts.
// Kept separate from the existing PaperProvider's DTO and pagination contract.
export async function interrupted<T>(
  work: () => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  signal.throwIfAborted();
  let abort!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(new Error('STOPPED'));
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([
      cancelled,
      Promise.resolve().then(() => {
        signal.throwIfAborted();
        return work();
      }),
    ]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}
async function readJson(
  response: Response,
  signal: AbortSignal,
): Promise<unknown> {
  if (!response.body) throw new Error('INVALID_RESPONSE');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await interrupted(() => reader.read(), signal);
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 2_000_000) throw new Error('INVALID_RESPONSE');
      chunks.push(chunk.value);
    }
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
    );
  } finally {
    void reader.cancel().catch(() => {});
  }
}
export function createResolverTransport(
  origin: string,
  spacingMs: number,
  options: TransportOptions = {},
) {
  const request = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const paceNow =
    options.monotonicNow ?? options.now ?? (() => performance.now());
  const sleep =
    options.sleep ?? ((ms, signal) => delay(ms, undefined, { signal }));
  const timeoutMs = options.timeoutMs ?? 30_000;
  const requestTimeoutMs = options.requestTimeoutMs ?? 5_000;
  if (
    ![timeoutMs, requestTimeoutMs].every(
      (v) => Number.isInteger(v) && v >= 1 && v <= 30_000,
    )
  )
    throw new Error('INVALID_RESOLVER_TIMEOUT');
  let tail = Promise.resolve(),
    queued = 0,
    nextRequest = 0;
  return async (
    url: URL,
    headers: Record<string, string>,
    caller?: AbortSignal,
    beforeRequest: (signal: AbortSignal) => boolean | Promise<boolean> = () =>
      true,
  ): Promise<JsonResult> => {
    if (url.origin !== origin || url.username || url.password)
      return { status: 'unreachable', reason: 'invalid-input' };
    if (queued >= 64) return { status: 'unreachable', reason: 'busy' };
    queued++;
    const previous = tail;
    let release!: () => void;
    const own = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Aborted waiters must not let later callers overtake an active predecessor.
    tail = previous.then(() => own);
    const signal = AbortSignal.any([
      ...(caller ? [caller] : []),
      AbortSignal.timeout(timeoutMs),
    ]);
    const fail = (reason: Reason): JsonResult => ({
      status: 'unreachable',
      reason,
    });
    try {
      await interrupted(() => previous, signal);
      for (let attempt = 0; attempt < 3; attempt++) {
        for (let rounds = 0; nextRequest > paceNow(); rounds++) {
          if (rounds >= 50) return fail('rate-limited');
          await interrupted(
            () => sleep(nextRequest - paceNow(), signal),
            signal,
          );
        }
        signal.throwIfAborted();
        if (
          !(await interrupted(
            () => Promise.resolve(beforeRequest(signal)),
            signal,
          ))
        )
          return fail('rate-limited');
        signal.throwIfAborted();
        const attemptSignal = AbortSignal.any([
          signal,
          AbortSignal.timeout(requestTimeoutMs),
        ]);
        let response: Response;
        try {
          response = await interrupted(() => {
            const init: RequestInit = {
              redirect: 'error',
              signal: attemptSignal,
              headers: {
                accept: 'application/json',
                'user-agent': 'RAi-Reference-Checker/1.0',
                ...headers,
              },
            };
            // Book the interval at dispatch, after admission and async waits.
            nextRequest = paceNow() + spacingMs;
            return request(url, init).then((value) => {
              if (attemptSignal.aborted)
                void value.body?.cancel().catch(() => {});
              return value;
            });
          }, attemptSignal);
        } catch {
          return fail(
            caller?.aborted
              ? 'cancelled'
              : attemptSignal.aborted
                ? 'timeout'
                : 'network',
          );
        }
        if (response.status === 404) {
          void response.body?.cancel().catch(() => {});
          return { status: 'not-found' };
        }
        if (response.status === 429 || response.status >= 500) {
          const retry = response.headers.get('retry-after');
          void response.body?.cancel().catch(() => {});
          const reason =
            response.status === 429 ? 'rate-limited' : 'http-error';
          const parsed =
            retry === null
              ? NaN
              : /^\d+(?:\.\d+)?$/.test(retry)
                ? Number(retry) * 1000
                : Date.parse(retry) - now();
          const wait = Math.max(
            250 * 2 ** attempt,
            Number.isFinite(parsed) ? Math.max(0, parsed) : 0,
          );
          nextRequest = Math.max(nextRequest, paceNow() + wait);
          if (attempt === 2) return fail(reason);
          if (wait > 10_000) return fail(reason);
          await interrupted(() => sleep(wait, signal), signal);
          continue;
        }
        if (!response.ok) {
          void response.body?.cancel().catch(() => {});
          return fail('http-error');
        }
        try {
          return {
            status: 'ok',
            value: await readJson(response, attemptSignal),
          };
        } catch {
          return fail(
            caller?.aborted
              ? 'cancelled'
              : attemptSignal.aborted
                ? 'timeout'
                : 'invalid-response',
          );
        }
      }
      return fail('http-error');
    } catch {
      return fail(
        caller?.aborted ? 'cancelled' : signal.aborted ? 'timeout' : 'network',
      );
    } finally {
      release();
      void previous.then(() => {
        queued--;
      });
    }
  };
}
