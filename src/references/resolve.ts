import type {
  ReferenceResolver,
  ResolvedRecord,
  ResolverResult,
} from '../connectors/resolver.js';
import { matchRecord, normalizeText } from './match/index.js';
import type { MatchResult, ReferenceEntry } from './match/index.js';
import {
  canonicalQuery,
  querySchema,
  resolverResultSchema,
} from './resolution-contracts.js';
import type {
  IndexName,
  Observation,
  ResolutionCache,
  ResolutionQuery,
} from './resolution-contracts.js';

export interface ReferenceInput {
  key: string;
  file: string;
  reference: ReferenceEntry;
}
export interface ResolutionAttempt {
  query: ResolutionQuery;
  cache: 'hit' | 'miss' | 'stored' | 'error';
  retrievedAt: string | null;
  result: ResolverResult | null;
  problem?: 'cache-miss' | 'cache-read-failed' | 'cache-write-failed';
}
export interface IndexResolution {
  index: IndexName;
  status: 'found' | 'not-found' | 'unreachable';
  complete: boolean;
  attempts: ResolutionAttempt[];
  bestRecord: ResolvedRecord | null;
  match: MatchResult | null;
  reason?: string;
}
export interface PaperResolution {
  schemaVersion: 'reference-resolution@1';
  status: 'complete' | 'partial';
  startedAt: string;
  finishedAt: string;
  entries: { key: string; file: string; indexes: IndexResolution[] }[];
  counts: {
    entries: number;
    found: number;
    notFound: number;
    unreachable: number;
    cacheHits: number;
    resolverCalls: number;
  };
}
async function bounded<T>(
  operation: () => Promise<T>,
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
        return operation();
      }),
    ]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}
const inapplicable = (result: ResolverResult) =>
  result.status === 'unreachable' && result.reason === 'unsupported-id';

/** Domain orchestration: injected resolvers/cache only. No HTTP, model, TeX or database imports. */
export async function resolveReferences(
  entries: readonly ReferenceInput[],
  dependencies: {
    resolvers: Partial<Record<IndexName, ReferenceResolver>>;
    cache: ResolutionCache;
    now?: () => number;
  },
  options: {
    signal?: AbortSignal;
    timeoutMs?: number;
    concurrency?: number;
    cacheOnly?: boolean;
    refresh?: boolean;
  } = {},
): Promise<PaperResolution> {
  const timeout = options.timeoutMs ?? 300000,
    concurrency = options.concurrency ?? 4;
  if (
    !Number.isInteger(timeout) ||
    timeout < 1 ||
    timeout > 3600000 ||
    !Number.isInteger(concurrency) ||
    concurrency < 1 ||
    concurrency > 16 ||
    entries.length > 1000 ||
    (options.cacheOnly && options.refresh)
  )
    throw new Error('INVALID_RESOLUTION_OPTIONS');
  const ids = new Set<string>();
  for (const entry of entries) {
    if (
      !entry.key ||
      entry.key.length > 200 ||
      !entry.file ||
      entry.file.length > 500 ||
      ids.has(entry.file + '\n' + entry.key)
    )
      throw new Error('INVALID_REFERENCE_INPUT');
    ids.add(entry.file + '\n' + entry.key);
  }
  const now = dependencies.now ?? Date.now,
    startedAt = new Date(now()).toISOString();
  const signal = AbortSignal.any([
    ...(options.signal ? [options.signal] : []),
    AbortSignal.timeout(timeout),
  ]);
  const stopReason = () =>
    options.signal?.aborted ? ('cancelled' as const) : ('timeout' as const);
  const indexes = Object.entries(dependencies.resolvers) as [
    IndexName,
    ReferenceResolver,
  ][];
  if (
    !indexes.length ||
    indexes.some(
      ([name]) =>
        !['crossref', 'openalex', 'semantic-scholar', 'arxiv', 'dblp'].includes(
          name,
        ),
    )
  )
    throw new Error('INVALID_RESOLVER_REGISTRY');
  let cacheHits = 0,
    resolverCalls = 0;
  const pending = new Map<string, Promise<ResolutionAttempt>>();
  const query = (
    index: IndexName,
    resolver: ReferenceResolver,
    request: ResolutionQuery,
  ): Promise<ResolutionAttempt> => {
    if (!querySchema.safeParse(request).success)
      return Promise.resolve({
        query: request,
        cache: 'miss',
        retrievedAt: null,
        result: { status: 'unreachable', reason: 'invalid-input' },
      });
    const key = index + ':' + canonicalQuery(request);
    const existing = pending.get(key);
    if (existing) return existing;
    const operation = (async (): Promise<ResolutionAttempt> => {
      if (signal.aborted)
        return {
          query: request,
          cache: 'miss',
          retrievedAt: null,
          result: { status: 'unreachable', reason: stopReason() },
        };
      if (!options.refresh) {
        try {
          const saved = await bounded(
            () => dependencies.cache.read(index, request),
            signal,
          );
          if (saved) {
            cacheHits++;
            return { query: request, cache: 'hit', ...saved };
          }
        } catch {
          if (signal.aborted)
            return {
              query: request,
              cache: 'miss',
              retrievedAt: null,
              result: { status: 'unreachable', reason: stopReason() },
            };
          return {
            query: request,
            cache: 'error',
            retrievedAt: null,
            result: null,
            problem: 'cache-read-failed',
          };
        }
      }
      if (options.cacheOnly)
        return {
          query: request,
          cache: 'miss',
          retrievedAt: null,
          result: null,
          problem: 'cache-miss',
        };
      let result: ResolverResult;
      try {
        const raw = await bounded(() => {
          resolverCalls++;
          return request.method === 'id'
            ? resolver.lookupById(request.input, { signal })
            : resolver.lookupByEntry(request.input, { signal });
        }, signal);
        const checked = resolverResultSchema.safeParse(raw);
        result = checked.success
          ? (checked.data as ResolverResult)
          : { status: 'unreachable', reason: 'invalid-response' };
      } catch {
        result = {
          status: 'unreachable',
          reason: signal.aborted ? stopReason() : 'network',
        };
      }
      const observation: Observation = {
        retrievedAt: new Date(now()).toISOString(),
        result,
      };
      if (signal.aborted)
        return { query: request, cache: 'miss', ...observation };
      try {
        await bounded(
          () => dependencies.cache.write(index, request, observation),
          signal,
        );
        return { query: request, cache: 'stored', ...observation };
      } catch {
        return {
          query: request,
          cache: 'error',
          ...observation,
          problem: 'cache-write-failed',
        };
      }
    })();
    pending.set(key, operation);
    return operation;
  };
  async function resolveIndex(
    entry: ReferenceEntry,
    index: IndexName,
    resolver: ReferenceResolver,
  ): Promise<IndexResolution> {
    const attempts: ResolutionAttempt[] = [];
    const candidates: { record: ResolvedRecord; match: MatchResult }[] = [];
    const add = async (request: ResolutionQuery) => {
      const attempt = await query(index, resolver, request);
      attempts.push(attempt);
      if (attempt.result?.status === 'found')
        for (const record of attempt.result.records)
          candidates.push({ record, match: matchRecord(entry, record) });
      return candidates.some(
        (candidate) => candidate.match.classification !== 'no-match',
      );
    };
    let identified = false;
    if (entry.doi)
      identified = await add({ method: 'id', input: { doi: entry.doi } });
    if (!identified && entry.arxivId)
      identified = await add({
        method: 'id',
        input: { arxivId: entry.arxivId },
      });
    if (!identified && !signal.aborted) {
      // DBLP's VALUES selector matches literal titles, including case and
      // punctuation. Matcher normalization is lossy and is not its query text.
      const title = entry.title
        ? index === 'dblp'
          ? entry.title.replace(/\s+/g, ' ').trim()
          : normalizeText(entry.title)
        : undefined;
      const venue = entry.venue ? normalizeText(entry.venue) : undefined;
      const authors = entry.authors
        ?.slice(0, 100)
        .map((name) => {
          const parts = name.split(',');
          return normalizeText(
            parts.length > 1 ? parts.slice(1).join(' ') + ' ' + parts[0] : name,
          );
        })
        .filter((name) => Boolean(name) && !['others', 'et al'].includes(name));
      if (title || authors?.length)
        await add({
          method: 'entry',
          input: {
            ...(title ? { title } : {}),
            ...(authors?.length ? { authors } : {}),
            ...(Number.isInteger(entry.year) &&
            entry.year! >= 1000 &&
            entry.year! <= 9999
              ? { year: entry.year! }
              : {}),
            ...(venue ? { venue } : {}),
          },
        });
    }
    candidates.sort(
      (a, b) =>
        Number(b.match.classification !== 'no-match') -
          Number(a.match.classification !== 'no-match') ||
        b.match.score - a.match.score,
    );
    const best = candidates[0];
    const problems = attempts.filter(
      (a) =>
        a.problem ||
        (a.result?.status === 'unreachable' && !inapplicable(a.result)),
    );
    const usable = attempts.some(
      (a) =>
        a.result &&
        !inapplicable(a.result) &&
        a.result.status !== 'unreachable',
    );
    const status = best
      ? 'found'
      : problems.length || !usable
        ? 'unreachable'
        : 'not-found';
    const problem = problems[0];
    const reason =
      problem?.problem ??
      (problem?.result?.status === 'unreachable'
        ? problem.result.reason
        : undefined) ??
      (signal.aborted ? stopReason() : !usable ? 'inapplicable' : undefined);
    return {
      index,
      status,
      complete: usable && !problems.length && !signal.aborted,
      attempts,
      bestRecord: best?.record ?? null,
      match: best?.match ?? null,
      ...(reason ? { reason } : {}),
    };
  }
  const output: PaperResolution['entries'] = new Array(entries.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, entries.length) }, async () => {
      for (;;) {
        const at = cursor++;
        if (at >= entries.length) break;
        const entry = entries[at]!;
        output[at] = {
          key: entry.key,
          file: entry.file,
          indexes: await Promise.all(
            indexes.map(([name, resolver]) =>
              resolveIndex(entry.reference, name, resolver),
            ),
          ),
        };
      }
    }),
  );
  const flat = output.flatMap((e) => e.indexes);
  return {
    schemaVersion: 'reference-resolution@1',
    status: flat.every((index) => index.complete) ? 'complete' : 'partial',
    startedAt,
    finishedAt: new Date(now()).toISOString(),
    entries: output,
    counts: {
      entries: output.length,
      found: flat.filter((i) => i.status === 'found').length,
      notFound: flat.filter((i) => i.status === 'not-found').length,
      unreachable: flat.filter((i) => i.status === 'unreachable').length,
      cacheHits,
      resolverCalls,
    },
  };
}
