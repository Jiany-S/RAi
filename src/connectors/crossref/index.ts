import { z } from 'zod';
import { setTimeout as delay } from 'node:timers/promises';
import type {
  ReferenceResolver,
  ResolvedRecord,
  ResolverOptions,
  ResolverResult,
} from '../resolver.js';
import { scholarlySearchSchema } from '../discovery.js';
import type { ScholarlySearchInput } from '../discovery.js';

const text = z.string().min(1).max(4096);
const doiSchema = z
  .string()
  .max(2048)
  .regex(/^10\.\d{4,9}\/[^\s\x00-\x1f]+$/i);
const entrySchema = z
  .strictObject({
    title: text.optional(),
    authors: z.array(text).max(100).optional(),
    year: z.number().int().min(1000).max(9999).optional(),
    venue: text.optional(),
  })
  .refine((v) => Boolean(v.title || v.authors?.length));
const dateSchema = z.object({
  'date-parts': z.array(z.array(z.number().int()).max(3)).max(2),
});
const workSchema = z.object({
  DOI: doiSchema,
  title: z.array(text).min(1).max(20),
  author: z
    .array(
      z.object({
        given: text.optional(),
        family: text.optional(),
        name: text.optional(),
      }),
    )
    .max(1000)
    .nullish(),
  'container-title': z.array(text).max(20).nullish(),
  type: text,
  published: dateSchema.nullish(),
  issued: dateSchema.nullish(),
  abstract: z.string().max(100_000).nullish(),
});
const unavailable = (
  reason: Extract<ResolverResult, { status: 'unreachable' }>['reason'],
): ResolverResult => ({ status: 'unreachable', reason });

function bounded<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new Error('STOPPED'));
    signal.addEventListener('abort', abort, { once: true });
    operation
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort));
    if (signal.aborted) abort();
  });
}
export interface CrossrefOptions {
  contactEmail?: string;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}
export interface CrossrefResolver extends ReferenceResolver {
  /** Topical metadata/abstract discovery, separate from reference identity lookup. */
  search(
    input: ScholarlySearchInput,
    options?: ResolverOptions,
  ): Promise<ResolverResult>;
}
/** Fixed Crossref origin, bounded retries/bytes, no document uploads or matching decisions. */
export function createCrossrefResolver(
  options: CrossrefOptions = {},
): CrossrefResolver {
  const email = options.contactEmail ?? '';
  if (email && !z.email().safeParse(email).success)
    throw new Error('INVALID_CROSSREF_CONTACT');
  const request = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ?? ((ms, signal) => delay(ms, undefined, { signal }));
  const concurrency = email ? 3 : 1;
  let active = 0,
    queued = 0,
    nextRequest = 0,
    nextSearch = 0,
    cooldownUntil = 0;
  let scheduler = Promise.resolve();
  const waiters: (() => void)[] = [];
  async function slot(signal: AbortSignal) {
    if (active >= concurrency) {
      await new Promise<void>((resolve, reject) => {
        const ready = () => {
          signal.removeEventListener('abort', abort);
          resolve();
        };
        const abort = () => {
          const index = waiters.indexOf(ready);
          if (index >= 0) waiters.splice(index, 1);
          reject(new Error('STOPPED'));
        };
        waiters.push(ready);
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort();
      });
    } else active++;
  }
  function release() {
    const next = waiters.shift();
    if (next) next();
    else active--;
  }
  async function gate(search: boolean, signal: AbortSignal) {
    const previous = scheduler;
    let unlock!: () => void;
    scheduler = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    try {
      await previous;
      signal.throwIfAborted();
      for (let rounds = 0; ; rounds++) {
        const wait = Math.max(
          0,
          nextRequest - now(),
          cooldownUntil - now(),
          search ? nextSearch - now() : 0,
        );
        if (!wait) break;
        if (rounds >= 50) throw new Error('CLOCK_NOT_ADVANCING');
        await bounded(sleep(wait, signal), signal);
        signal.throwIfAborted();
      }
      signal.throwIfAborted();
      nextRequest = now() + (email ? 100 : 200);
      if (search) nextSearch = now() + (email ? 334 : 1000);
    } finally {
      unlock();
    }
  }
  async function json(
    response: Response,
    signal: AbortSignal,
  ): Promise<unknown> {
    if (!response.body) throw new Error('INVALID_RESPONSE');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        signal.throwIfAborted();
        const { done, value } = await bounded(reader.read(), signal);
        if (done) break;
        size += value.byteLength;
        if (size > 1_048_576) throw new Error('INVALID_RESPONSE');
        chunks.push(value);
      }
      return JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
      );
    } finally {
      void reader.cancel().catch(() => {});
    }
  }
  function normalize(value: unknown): ResolvedRecord {
    const work = workSchema.parse(value);
    const year =
      [
        work.published?.['date-parts'][0]?.[0],
        work.issued?.['date-parts'][0]?.[0],
      ].find((y) => y !== undefined && y >= 1000 && y <= 9999) ?? null;
    return {
      title: work.title[0]!,
      authors: (work.author ?? [])
        .map((a) => a.name ?? [a.given, a.family].filter(Boolean).join(' '))
        .filter(Boolean),
      year,
      venue: work['container-title']?.[0] ?? null,
      type: work.type,
      doi: work.DOI.toLowerCase(),
      arxivId: null,
      source: 'crossref',
      sourceUrl:
        'https://api.crossref.org/works/' + encodeURIComponent(work.DOI),
      retrievedAt: new Date(now()).toISOString(),
      abstract: work.abstract ?? null,
    };
  }
  async function lookup(
    url: URL,
    search: boolean,
    caller?: AbortSignal,
    maxResults = 5,
  ): Promise<ResolverResult> {
    if (queued >= 256) return unavailable('busy');
    queued++;
    let signal = AbortSignal.any([
      ...(caller ? [caller] : []),
      AbortSignal.timeout(300_000),
    ]);
    let acquired = false;
    try {
      await slot(signal);
      acquired = true;
      // Waiting for admission/pacing must not consume the active lookup deadline.
      await bounded(gate(search, signal), signal);
      signal = AbortSignal.any([
        ...(caller ? [caller] : []),
        AbortSignal.timeout(30_000),
      ]);
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await bounded(gate(search, signal), signal);
        const attemptSignal = AbortSignal.any([
          signal,
          AbortSignal.timeout(10_000),
        ]);
        let response: Response;
        try {
          attemptSignal.throwIfAborted();
          response = await bounded(
            request(url, {
              signal: attemptSignal,
              redirect: 'error',
              headers: {
                accept: 'application/json',
                'user-agent':
                  'RAi-Reference-Checker/1.0' +
                  (email ? ' (mailto:' + email + ')' : ''),
              },
            }).then((response) => {
              if (attemptSignal.aborted)
                void response.body?.cancel().catch(() => {});
              return response;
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
        if (response.status === 404 && !search) {
          void response.body?.cancel().catch(() => {});
          return { status: 'not-found' };
        }
        if (response.status === 429 || response.status >= 500) {
          const header = response.headers.get('retry-after');
          void response.body?.cancel().catch(() => {});
          const parsed =
            header === null
              ? NaN
              : /^\d+(?:\.\d+)?$/.test(header)
                ? Number(header) * 1000
                : Date.parse(header) - now();
          const backoff = Math.max(
            250 * 2 ** attempt,
            Number.isFinite(parsed) ? Math.max(0, parsed) : 0,
          );
          // Retain provider cooldown even when this lookup will not retry;
          // every pool caller consults it through the shared dispatch gate.
          cooldownUntil = Math.max(cooldownUntil, now() + backoff);
          if (attempt === 2 || backoff > 10_000)
            return unavailable(
              response.status === 429 ? 'rate-limited' : 'http-error',
            );
          await bounded(sleep(backoff, signal), signal);
          continue;
        }
        if (!response.ok) {
          void response.body?.cancel().catch(() => {});
          return unavailable('http-error');
        }
        try {
          const envelope = z
            .object({ message: z.unknown() })
            .parse(await json(response, attemptSignal));
          const raw = search
            ? z
                .object({ items: z.array(z.unknown()).max(maxResults) })
                .parse(envelope.message).items
            : [envelope.message];
          const records = search
            ? raw.flatMap((item) => {
                try {
                  return [normalize(item)];
                } catch {
                  return [];
                }
              })
            : raw.map(normalize);
          return records.length
            ? { status: 'found', records }
            : { status: 'not-found' };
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
      queued--;
      if (acquired) release();
    }
  }
  return {
    async search(input, settings = {}) {
      const parsed = scholarlySearchSchema.safeParse(input);
      if (!parsed.success) return unavailable('invalid-input');
      const value = parsed.data;
      const url = new URL('https://api.crossref.org/works');
      url.searchParams.set('query.bibliographic', value.terms.join(' '));
      url.searchParams.set('rows', String(value.limit));
      // Crossref's until-pub-date is inclusive, so subtract one year for this
      // exclusive cutoff. This does not establish the age of inspected text.
      if (value.beforeYear !== undefined)
        url.searchParams.set(
          'filter',
          'until-pub-date:' + (value.beforeYear - 1) + '-12-31',
        );
      if (email) url.searchParams.set('mailto', email);
      return lookup(url, true, settings.signal, value.limit);
    },
    async lookupById(input, settings = {}) {
      const parsed = z
        .strictObject({
          doi: z.string().max(2048).optional(),
          arxivId: text.optional(),
        })
        .safeParse(input);
      if (!parsed.success) return unavailable('invalid-input');
      if (!parsed.data.doi)
        return unavailable(
          parsed.data.arxivId ? 'unsupported-id' : 'invalid-input',
        );
      const doi = parsed.data.doi
        .trim()
        .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '');
      if (!doiSchema.safeParse(doi).success)
        return unavailable('invalid-input');
      const url = new URL(
        'https://api.crossref.org/works/' + encodeURIComponent(doi),
      );
      if (email) url.searchParams.set('mailto', email);
      return lookup(url, false, settings.signal);
    },
    async lookupByEntry(input, settings = {}) {
      const parsed = entrySchema.safeParse(input);
      if (!parsed.success) return unavailable('invalid-input');
      const value = parsed.data;
      const url = new URL('https://api.crossref.org/works');
      url.searchParams.set(
        'query.bibliographic',
        [value.title, ...(value.authors ?? []), value.year, value.venue]
          .filter((v) => v !== undefined)
          .join(' '),
      );
      url.searchParams.set('rows', '5');
      if (email) url.searchParams.set('mailto', email);
      return lookup(url, true, settings.signal);
    },
  };
}
