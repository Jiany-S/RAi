import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import type {
  ReferenceResolver,
  ResolvedRecord,
  ResolverOptions,
  ResolverResult,
} from '../resolver.js';
import { parseAtom } from './atom.js';
import { scholarlySearchSchema } from '../discovery.js';
import type { ScholarlySearchInput } from '../discovery.js';

export interface ArxivRecord extends ResolvedRecord {
  publishedAt: string;
  updatedAt: string;
  journalRef: string | null;
  primaryCategory: string | null;
  version: number | null;
  /** Observed Atom versions only; the API does not return a full revision history. */
  versions: { version: number; updatedAt: string; sourceUrl: string }[];
  versionHistoryComplete: false;
}
type Result =
  | Exclude<ResolverResult, { status: 'found' }>
  | { status: 'found'; records: ArxivRecord[] };
export interface ArxivResolver extends ReferenceResolver {
  /** Topical metadata/abstract discovery, separate from reference identity lookup. */
  search: (
    input: ScholarlySearchInput,
    options?: ResolverOptions,
  ) => Promise<Result>;
  lookupById: (
    input: { doi?: string; arxivId?: string },
    options?: ResolverOptions,
  ) => Promise<Result>;
  lookupByEntry: (
    input: Parameters<ReferenceResolver['lookupByEntry']>[0],
    options?: ResolverOptions,
  ) => Promise<Result>;
}
export interface ArxivOptions {
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}
const text = z.string().trim().min(1).max(4096);
const entrySchema = z
  .strictObject({
    title: text.optional(),
    authors: z.array(text).max(100).optional(),
    year: z.number().int().min(1000).max(9999).optional(),
    venue: text.optional(),
  })
  .refine((v) => Boolean(v.title || v.authors?.length));
const unavailable = (
  reason: Extract<ResolverResult, { status: 'unreachable' }>['reason'],
): Result => ({ status: 'unreachable', reason });
export function normalizeArxivId(
  raw: string,
): { id: string; version: number | null; query: string } | null {
  const value = raw
    .trim()
    .replace(/^arxiv:\s*/i, '')
    .replace(/^https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf)\//i, '')
    .replace(/\.pdf$/i, '');
  const match =
    /^((?:\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z-]+(?:\.[A-Za-z]{2})?\/\d{2}(?:0[1-9]|1[0-2])\d{3}))(?:v([1-9]\d{0,4}))?$/i.exec(
      value,
    );
  if (!match) return null;
  const id = match[1]!.replace(
      /^([a-z-]+)(?:\.([a-z]{2}))?(?=\/)/i,
      (_whole, archive: string, category: string | undefined) =>
        archive.toLowerCase() + (category ? '.' + category.toUpperCase() : ''),
    ),
    version = match[2] ? Number(match[2]) : null;
  return { id, version, query: id + (version === null ? '' : `v${version}`) };
}
async function interrupted<T>(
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
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > 2097152) {
    void response.body.cancel().catch(() => {});
    throw new Error('INVALID_RESPONSE');
  }
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const item = await interrupted(() => reader.read(), signal);
      if (item.done) break;
      size += item.value.byteLength;
      if (size > 2097152) throw new Error('INVALID_RESPONSE');
      chunks.push(item.value);
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(
      Buffer.concat(chunks),
    );
  } finally {
    void reader.cancel().catch(() => {});
  }
}
const phrase = (value: string) =>
  '"' + value.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim() + '"';

/** Reuse one instance across callers. No key, uploads, model or matching decisions. */
export function createArxivResolver(options: ArxivOptions = {}): ArxivResolver {
  const fetcher = options.fetch ?? fetch,
    now = options.now ?? Date.now;
  const sleep =
    options.sleep ?? ((ms, signal) => delay(ms, undefined, { signal }));
  let tail = Promise.resolve(),
    queued = 0,
    nextDispatch = 0;
  async function lookup(
    url: URL,
    expected: { id: string; version: number | null } | null,
    caller?: AbortSignal,
    maxResults = 5,
  ): Promise<Result> {
    if (queued >= 256) return unavailable('busy');
    queued++;
    const previous = tail;
    let release!: () => void;
    const own = new Promise<void>((resolve) => (release = resolve));
    tail = previous.then(() => own);
    let signal = AbortSignal.any([
      ...(caller ? [caller] : []),
      AbortSignal.timeout(600000),
    ]);
    const pace = async () => {
      for (let rounds = 0; ; rounds++) {
        signal.throwIfAborted();
        const wait = nextDispatch - now();
        if (wait <= 0) break;
        if (rounds >= 50) throw new Error('CLOCK_NOT_ADVANCING');
        await interrupted(() => sleep(Math.min(wait, 30000), signal), signal);
      }
      signal.throwIfAborted();
      nextDispatch = now() + 3000;
    };
    try {
      await interrupted(() => previous, signal);
      await pace();
      signal = AbortSignal.any([
        ...(caller ? [caller] : []),
        AbortSignal.timeout(30000),
      ]);
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await pace();
        const attemptSignal = AbortSignal.any([
          signal,
          AbortSignal.timeout(10000),
        ]);
        let response: Response;
        try {
          response = await interrupted(
            () =>
              fetcher(url, {
                headers: {
                  accept: 'application/atom+xml',
                  'user-agent': 'RAi-Reference-Checker/1.0',
                },
                redirect: 'error',
                signal: attemptSignal,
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
            3000,
            Number.isFinite(parsed) ? Math.max(0, parsed) : 0,
          );
          // Retry-After applies to subsequent callers as well as this retry.
          nextDispatch = Math.max(nextDispatch, now() + wait);
          if (attempt === 2 || wait > 10000) return unavailable(reason);
          await interrupted(() => sleep(wait, signal), signal);
          continue;
        }
        // An endpoint 404 is not evidence that an arXiv identifier is missing.
        if (!response.ok) {
          void response.body?.cancel().catch(() => {});
          return unavailable('http-error');
        }
        try {
          const feed = parseAtom(await read(response, attemptSignal));
          if (feed.entries.length > maxResults)
            throw new Error('INVALID_RESPONSE');
          const records = feed.entries.map((entry): ArxivRecord => {
            if (!/^https?:\/\/(?:www\.)?arxiv\.org\/abs\//i.test(entry.id))
              throw new Error('INVALID_RESPONSE');
            const id = normalizeArxivId(entry.id);
            if (
              !id ||
              (expected &&
                id.id.replace(/\.[A-Za-z]{2}(?=\/)/, '') !==
                  expected.id.replace(/\.[A-Za-z]{2}(?=\/)/, '')) ||
              (expected?.version !== null &&
                expected?.version !== undefined &&
                id.version !== null &&
                id.version !== expected.version)
            )
              throw new Error('INVALID_RESPONSE');
            const publishedAt = z.iso
                .datetime({ offset: true })
                .parse(entry.published),
              updatedAt = z.iso.datetime({ offset: true }).parse(entry.updated);
            const doi =
              entry.doi
                ?.trim()
                .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '')
                .toLowerCase() ?? null;
            if (doi && !/^10\.\d{4,9}\/[^\s\\\x00-\x1f]+$/.test(doi))
              throw new Error('INVALID_RESPONSE');
            const sourceUrl = 'https://arxiv.org/abs/' + id.query;
            return {
              title: entry.title,
              authors: entry.authors,
              year: Number(publishedAt.slice(0, 4)),
              venue: entry.journalRef,
              type: 'preprint',
              doi,
              arxivId: id.id,
              source: 'arxiv',
              sourceUrl,
              retrievedAt: new Date(now()).toISOString(),
              abstract: entry.abstract,
              publishedAt,
              updatedAt,
              journalRef: entry.journalRef,
              primaryCategory: entry.primaryCategory,
              version: id.version,
              versions:
                id.version === null
                  ? []
                  : [{ version: id.version, updatedAt, sourceUrl }],
              versionHistoryComplete: false,
            };
          });
          if (expected && records.length > 1)
            throw new Error('INVALID_RESPONSE');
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
      release();
      void previous.then(() => queued--);
    }
  }
  return {
    async search(input, settings = {}) {
      const parsed = scholarlySearchSchema.safeParse(input);
      if (!parsed.success) return unavailable('invalid-input');
      const value = parsed.data;
      const clauses = value.terms.map((term) => 'all:' + phrase(term));
      // The API filters first submission, not the date of the returned revision.
      // Preserve publishedAt, updatedAt and the observed version independently.
      if (value.beforeYear !== undefined)
        clauses.push(
          'submittedDate:[100001010000 TO ' +
            (value.beforeYear - 1) +
            '12312359]',
        );
      const url = new URL('https://export.arxiv.org/api/query');
      url.searchParams.set('search_query', clauses.join(' AND '));
      url.searchParams.set('start', '0');
      url.searchParams.set('max_results', String(value.limit));
      return lookup(url, null, settings.signal, value.limit);
    },
    async lookupById(input, settings = {}) {
      const value = z
        .strictObject({ doi: text.optional(), arxivId: text.optional() })
        .safeParse(input);
      if (!value.success) return unavailable('invalid-input');
      if (!value.data.arxivId)
        return unavailable(value.data.doi ? 'unsupported-id' : 'invalid-input');
      const id = normalizeArxivId(value.data.arxivId);
      if (!id) return unavailable('invalid-input');
      const url = new URL('https://export.arxiv.org/api/query');
      url.searchParams.set('id_list', id.query);
      url.searchParams.set('max_results', '1');
      return lookup(url, id, settings.signal);
    },
    async lookupByEntry(input, settings = {}) {
      const value = entrySchema.safeParse(input);
      if (!value.success) return unavailable('invalid-input');
      const clauses: string[] = [];
      if (value.data.title) clauses.push('ti:' + phrase(value.data.title));
      const authors = value.data.authors
        ?.slice(0, 3)
        .map((name) => 'au:' + phrase(name));
      if (authors?.length) clauses.push('(' + authors.join(' OR ') + ')');
      const url = new URL('https://export.arxiv.org/api/query');
      url.searchParams.set('search_query', clauses.join(' AND '));
      url.searchParams.set('start', '0');
      url.searchParams.set('max_results', '5');
      return lookup(url, null, settings.signal);
    },
  };
}
