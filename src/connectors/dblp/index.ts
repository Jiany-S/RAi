import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import type {
  ReferenceResolver,
  ResolverResult,
  ResolverOptions,
} from '../resolver.js';
import {
  titleQuery,
  doiQuery,
  normalizeDoi,
  metadataQuery,
  caseEquivalentDoiQuery,
  foldDoi,
} from './query.js';
import {
  normalizeResults,
  candidateIds,
  type DblpRecord,
} from './normalize.js';
type Result =
  | Exclude<ResolverResult, { status: 'found' }>
  | { status: 'found'; records: DblpRecord[] };
export interface DblpResolver extends ReferenceResolver {
  lookupById: (
    input: { doi?: string; arxivId?: string },
    options?: ResolverOptions,
  ) => Promise<Result>;
  lookupByEntry: (
    input: Parameters<ReferenceResolver['lookupByEntry']>[0],
    options?: ResolverOptions,
  ) => Promise<Result>;
}
export interface DblpOptions {
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}
const text = z
  .string()
  .trim()
  .min(1)
  .max(4096)
  .regex(/^[^\x00-\x1f\x7f]+$/);
const unavailable = (
  reason: Extract<ResolverResult, { status: 'unreachable' }>['reason'],
): Extract<Result, { status: 'unreachable' }> => ({
  status: 'unreachable',
  reason,
});
type RawResult =
  { status: 'ok'; value: unknown } | Extract<Result, { status: 'unreachable' }>;
async function bounded<T>(
  work: () => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  signal.throwIfAborted();
  let abort!: () => void;
  const stopped = new Promise<never>((_, reject) => {
    abort = () => reject(new Error('STOPPED'));
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([
      stopped,
      Promise.resolve().then(() => {
        signal.throwIfAborted();
        return work();
      }),
    ]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}
async function read(response: Response, signal: AbortSignal) {
  if (!response.body) throw new Error('INVALID_RESPONSE');
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > 2097152) {
    void response.body.cancel().catch(() => {});
    throw new Error('INVALID_RESPONSE');
  }
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const item = await bounded(() => reader.read(), signal);
      if (item.done) break;
      size += item.value.byteLength;
      if (size > 2097152) throw new Error('INVALID_RESPONSE');
      chunks.push(item.value);
    }
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
    ) as unknown;
  } finally {
    void reader.cancel().catch(() => {});
  }
}
/** Single shared instance per configuration; metadata candidates, not identity verdicts. */
export function createDblpResolver(options: DblpOptions = {}): DblpResolver {
  const fetcher = options.fetch ?? fetch,
    now = options.now ?? Date.now,
    sleep = options.sleep ?? ((ms, signal) => delay(ms, undefined, { signal }));
  let tail = Promise.resolve(),
    queued = 0,
    next = 0;
  async function request(
    query: string,
    caller?: AbortSignal,
  ): Promise<RawResult> {
    const body = new URLSearchParams({ query, timeout: '5s' }).toString();
    if (Buffer.byteLength(body) > 131072) return unavailable('invalid-input');
    if (queued >= 256) return unavailable('busy');
    queued++;
    const previous = tail;
    let release!: () => void;
    const own = new Promise<void>((resolve) => (release = resolve));
    tail = previous.then(() => own);
    let signal = AbortSignal.any([
      ...(caller ? [caller] : []),
      AbortSignal.timeout(300000),
    ]);
    const gate = async () => {
      for (let rounds = 0; ; rounds++) {
        signal.throwIfAborted();
        const wait = next - now();
        if (wait <= 0) break;
        if (rounds >= 50) throw new Error('CLOCK_NOT_ADVANCING');
        await bounded(() => sleep(Math.min(wait, 30000), signal), signal);
      }
      signal.throwIfAborted();
      next = now() + 1000;
    };
    try {
      await bounded(() => previous, signal);
      await gate();
      signal = AbortSignal.any([
        ...(caller ? [caller] : []),
        AbortSignal.timeout(30000),
      ]);
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await gate();
        const attemptSignal = AbortSignal.any([
          signal,
          AbortSignal.timeout(10000),
        ]);
        let response: Response;
        try {
          response = await bounded(
            () =>
              fetcher('https://sparql.dblp.org/sparql', {
                method: 'POST',
                redirect: 'error',
                signal: attemptSignal,
                headers: {
                  accept: 'application/sparql-results+json',
                  'content-type': 'application/x-www-form-urlencoded',
                  'user-agent': 'RAi-Reference-Checker/1.0',
                },
                body,
              }).then((value) => {
                if (attemptSignal.aborted)
                  void value.body?.cancel().catch(() => {});
                return value;
              }),
            attemptSignal,
          );
        } catch {
          return unavailable(
            caller?.aborted
              ? 'cancelled'
              : attemptSignal.aborted
                ? 'timeout'
                : 'network',
          );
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
            5000 * 2 ** attempt,
            Number.isFinite(parsed) ? Math.max(0, parsed) : 0,
          );
          next = Math.max(next, now() + wait);
          if (attempt === 2 || wait > 10000) return unavailable(reason);
          await bounded(() => sleep(wait, signal), signal);
          continue;
        }
        if (!response.ok) {
          void response.body?.cancel().catch(() => {});
          return unavailable('http-error');
        }
        try {
          return { status: 'ok', value: await read(response, attemptSignal) };
        } catch {
          return unavailable(
            caller?.aborted
              ? 'cancelled'
              : attemptSignal.aborted
                ? 'timeout'
                : 'invalid-response',
          );
        }
      }
      return unavailable('http-error');
    } catch {
      return unavailable(
        caller?.aborted ? 'cancelled' : signal.aborted ? 'timeout' : 'network',
      );
    } finally {
      release();
      void previous.then(() => queued--);
    }
  }
  async function lookup(
    query: string,
    expectedDoi: string | null,
    caller?: AbortSignal,
  ): Promise<Result> {
    const selected = await request(query, caller);
    if (selected.status !== 'ok') return selected;
    let ids: string[];
    try {
      ids = candidateIds(selected.value);
    } catch {
      return unavailable('invalid-response');
    }
    if (!ids.length && expectedDoi) {
      const equivalent = await request(
        caseEquivalentDoiQuery(expectedDoi),
        caller,
      );
      if (equivalent.status !== 'ok') return equivalent;
      try {
        ids = candidateIds(equivalent.value);
      } catch {
        return unavailable('invalid-response');
      }
    }
    if (!ids.length) return { status: 'not-found' };
    const metadata = await request(metadataQuery(ids), caller);
    if (metadata.status !== 'ok') return metadata;
    try {
      const records = normalizeResults(
        metadata.value,
        new Date(now()).toISOString(),
        expectedDoi,
      );
      if (
        records.length !== ids.length ||
        records.some((record) => !ids.includes(record.sourceUrl))
      )
        throw new Error('INCOMPLETE_METADATA');
      return { status: 'found', records };
    } catch {
      return unavailable('invalid-response');
    }
  }
  return {
    async lookupById(input, settings = {}) {
      const value = z
        .strictObject({ doi: text.optional(), arxivId: text.optional() })
        .safeParse(input);
      if (!value.success) return unavailable('invalid-input');
      if (!value.data.doi)
        return unavailable(
          value.data.arxivId ? 'unsupported-id' : 'invalid-input',
        );
      const doi = normalizeDoi(value.data.doi);
      if (!doi) return unavailable('invalid-input');
      return lookup(doiQuery(doi), foldDoi(doi), settings.signal);
    },
    async lookupByEntry(input, settings = {}) {
      const value = z
        .strictObject({
          title: text,
          authors: z.array(text).max(100).optional(),
          year: z.number().int().min(1000).max(9999).optional(),
          venue: text.optional(),
        })
        .safeParse(input);
      if (!value.success) return unavailable('invalid-input');
      return lookup(titleQuery(value.data.title), null, settings.signal);
    },
  };
}
