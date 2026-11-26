import { createHash } from 'node:crypto';
import { cp, lstat, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { z } from 'zod';
import { normalizeText } from '../inject/metadata.js';
import {
  budgetProfile,
  createPaperBudget,
  type PaperBudget,
} from './budget.js';
import { sha256Schema, type CaptureCache, type ReplayCache } from './cache.js';
import { RUN_LOG_VERSION, type RunIdentity, type RunLog } from './log.js';
import {
  resolverIndexes,
  unreachable,
  type JsonValue,
  type Resolver,
  type ResolverIndex,
  type ResolverQuery,
  type ResolverResponse,
  type UnreachableReason,
} from './types.js';

const identifier = z.string().trim().min(1);
const words = (text: string) => normalizeText(text.normalize('NFKC'));
export const denyListSchema = z.strictObject({
  arxivIds: z.array(identifier),
  doi: identifier.nullable(),
  semanticScholarId: identifier.nullable(),
  openAlexId: identifier.nullable(),
  dblpKey: identifier.nullable(),
  openReviewForumId: identifier.nullable(),
  title: identifier.transform(words).pipe(z.string().min(1)),
  fingerprints: z.array(sha256Schema),
});
export type DenyList = z.infer<typeof denyListSchema>;

export function contentFingerprint(text: string): string[] {
  const tokens = words(text).split(' ');
  const hashes = new Set<string>();
  for (let at = 0; at + 12 <= tokens.length; at++)
    hashes.add(
      createHash('sha256')
        .update(tokens.slice(at, at + 12).join(' '))
        .digest('hex'),
    );
  return [...hashes].sort();
}

type IdKind = 'arxiv' | 'doi' | 's2' | 'openalex' | 'dblp' | 'openreview';
const indexId: Record<ResolverIndex, IdKind> = {
  arxiv: 'arxiv',
  crossref: 'doi',
  'semantic-scholar': 's2',
  openalex: 'openalex',
  dblp: 'dblp',
};
const idFields = new Map<string, IdKind>([
  ['arxiv', 'arxiv'],
  ['arxivid', 'arxiv'],
  ['doi', 'doi'],
  ['paperid', 's2'],
  ['semanticscholar', 's2'],
  ['semanticscholarid', 's2'],
  ['openalex', 'openalex'],
  ['openalexid', 'openalex'],
  ['dblp', 'dblp'],
  ['dblpkey', 'dblp'],
  ['forum', 'openreview'],
  ['openreview', 'openreview'],
  ['openreviewforumid', 'openreview'],
]);

function urlIdentity(value: string): [IdKind, string] | undefined {
  const url = URL.parse(value);
  if (!url) return;
  const host = url.hostname.toLowerCase();
  const path = url.pathname;
  if (host === 'doi.org' || host === 'dx.doi.org')
    return ['doi', path.slice(1)];
  if (host === 'arxiv.org' || host === 'export.arxiv.org')
    return ['arxiv', path.replace(/^\/(?:abs|pdf)\//, '')];
  if (host === 'openalex.org' || host === 'api.openalex.org')
    return ['openalex', path.replace(/^\/(?:works\/)?/, '')];
  if (host === 'dblp.org') return ['dblp', path.replace(/^\/rec\//, '')];
  if (host === 'semanticscholar.org' || host === 'www.semanticscholar.org')
    return ['s2', path.split('/').at(-1)!];
  if (host === 'openreview.net')
    return ['openreview', url.searchParams.get('id') ?? ''];
  return;
}

function normalId(kind: IdKind, value: string): string {
  const fromUrl = urlIdentity(value);
  const id = (fromUrl?.[0] === kind ? fromUrl[1] : value).trim().toLowerCase();
  if (kind === 'arxiv')
    return id
      .replace(/^arxiv:\s*/, '')
      .replace(/\.pdf$/, '')
      .replace(/v\d+$/, '');
  if (kind === 'doi') return id.replace(/^doi:\s*/, '');
  return id;
}

function identityFilter(deny: DenyList) {
  const ids: Record<IdKind, Set<string>> = {
    arxiv: new Set(deny.arxivIds.map((value) => normalId('arxiv', value))),
    doi: new Set(deny.doi ? [normalId('doi', deny.doi)] : []),
    s2: new Set(
      deny.semanticScholarId ? [normalId('s2', deny.semanticScholarId)] : [],
    ),
    openalex: new Set(
      deny.openAlexId ? [normalId('openalex', deny.openAlexId)] : [],
    ),
    dblp: new Set(deny.dblpKey ? [normalId('dblp', deny.dblpKey)] : []),
    openreview: new Set(
      deny.openReviewForumId
        ? [normalId('openreview', deny.openReviewForumId)]
        : [],
    ),
  };
  const matches = (kind: IdKind, value: string) =>
    ids[kind].has(normalId(kind, value));
  const matchesUrl = (value: string) => {
    const id = urlIdentity(value);
    return id !== undefined && matches(...id);
  };

  const recordMatches = (record: Record<string, JsonValue>, kind: IdKind) => {
    for (const [rawKey, rawValue] of Object.entries(record)) {
      const key = rawKey.toLowerCase().replaceAll('_', '');
      const value =
        kind === 'dblp' &&
        ['pub', 'title', 'doi'].includes(key) &&
        rawValue &&
        typeof rawValue === 'object' &&
        !Array.isArray(rawValue)
          ? rawValue.value
          : rawValue;
      if (
        (['externalids', 'ids', 'citedpaper', 'citingpaper'].includes(key) ||
          (kind === 'dblp' && key === 'info')) &&
        value &&
        typeof value === 'object' &&
        !Array.isArray(value)
      ) {
        if (recordMatches(value, kind)) return true;
      }
      if (key === 'title' || key === 'displayname') {
        const titles = Array.isArray(value) ? value : [value];
        if (
          titles.some(
            (title) => typeof title === 'string' && words(title) === deny.title,
          )
        )
          return true;
      }
      if (typeof value !== 'string') continue;
      const idKind =
        key === 'id' || (kind === 'dblp' && (key === 'key' || key === 'pub'))
          ? kind
          : idFields.get(key);
      if (idKind && matches(idKind, value)) return true;
      if (
        (key === 'id' || key === 'url' || (kind === 'dblp' && key === 'pub')) &&
        matchesUrl(value)
      )
        return true;
    }
    return false;
  };

  const embedded = new Map<string, IdKind | null>([
    ['referenced_works', 'openalex'],
    ['references', null],
    ['citations', null],
    ['cited_by', null],
  ]);

  function filter(
    payload: JsonValue,
    kind: IdKind,
    drop: () => void,
    scalar = false,
  ): JsonValue | undefined {
    if (Array.isArray(payload))
      return payload.flatMap((entry) => {
        const kept = filter(entry, kind, drop, scalar);
        return kept === undefined ? [] : [kept];
      });
    if (payload !== null && typeof payload === 'object') {
      if (recordMatches(payload, kind)) {
        drop();
        return undefined;
      }
      const fields: [string, JsonValue][] = [];
      for (const [key, value] of Object.entries(payload)) {
        const kept = filter(
          value,
          embedded.get(key) ?? kind,
          drop,
          embedded.has(key),
        );
        if (kept !== undefined) fields.push([key, kept]);
      }
      return Object.fromEntries(fields);
    }
    if (
      scalar &&
      typeof payload === 'string' &&
      (matches(kind, payload) || matchesUrl(payload))
    ) {
      drop();
      return undefined;
    }
    return payload;
  }
  return { ids, filter };
}

function mirror(hostname: string, path: string): boolean {
  const host = hostname.toLowerCase().replace(/^www\.|\.$/g, '');
  return (
    [
      'arxiv.org',
      'export.arxiv.org',
      'ar5iv.org',
      'ar5iv.labs.arxiv.org',
      'alphaxiv.org',
      'paperswithcode.com',
    ].includes(host) ||
    (host === 'semanticscholar.org' && /^\/paper(?:\/|$)/i.test(path)) ||
    (host === 'openreview.net' && /^\/forum(?:\/|$)/i.test(path)) ||
    (host === 'huggingface.co' && /^\/papers(?:\/|$)/i.test(path))
  );
}

function blockedMirror(url: URL, deny: DenyList, identifiers: RegExp | null) {
  // URLSearchParams decodes query values, including plus-encoded titles.
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // A malformed escape does not prevent checking the raw path and query.
  }
  if (!mirror(url.hostname, path)) return false;
  const request = [path, ...url.searchParams.values()].join(' ');
  return (
    ` ${words(request)} `.includes(` ${deny.title} `) ||
    identifiers?.test(request) === true
  );
}

function overlaps(
  value: JsonValue,
  fingerprints: ReadonlySet<string>,
): boolean {
  if (typeof value === 'string')
    return contentFingerprint(value).some((hash) => fingerprints.has(hash));
  if (value !== null && typeof value === 'object')
    return Object.entries(value).some(
      ([key, part]) =>
        overlaps(part, fingerprints) ||
        ((key === 'abstract_inverted_index' ||
          key === 'abstractInvertedIndex') &&
          invertedIndexOverlap(part, fingerprints)),
    );
  return false;
}

function invertedIndexOverlap(
  index: JsonValue,
  fingerprints: ReadonlySet<string>,
): boolean {
  if (!index || typeof index !== 'object' || Array.isArray(index)) return false;
  const positions = new Map<number, string>();
  for (const [token, offsets] of Object.entries(index)) {
    if (!Array.isArray(offsets)) return false;
    for (const offset of offsets)
      if (
        typeof offset === 'number' &&
        Number.isSafeInteger(offset) &&
        offset >= 0
      )
        positions.set(offset, token);
  }
  let previous = -1;
  let segment: string[] = [];
  for (const [offset, token] of [...positions].sort(([a], [b]) => a - b)) {
    if (offset !== previous + 1) {
      if (overlaps(segment.join(' '), fingerprints)) return true;
      segment = [];
    }
    segment.push(token);
    previous = offset;
  }
  return overlaps(segment.join(' '), fingerprints);
}

interface GuardOptions {
  deny: DenyList;
  cache: CaptureCache | ReplayCache;
  resolver?: Resolver;
  budget?: PaperBudget;
  openAlexAuthenticated?: boolean;
  signal?: AbortSignal;
}

export function createGuardedResolver({
  deny: rawDeny,
  cache,
  resolver,
  budget = createPaperBudget(),
  openAlexAuthenticated = false,
  signal,
}: GuardOptions) {
  const deny = denyListSchema.parse(rawDeny);
  if (cache.mode === 'cold' && !resolver)
    throw new Error('LIVE_RESOLVER_REQUIRED');
  const lookup: Resolver =
    cache.mode === 'replay'
      ? (query) => Promise.resolve(cache.replay(query))
      : resolver!;
  const { ids, filter } = identityFilter(deny);
  const identifiers = Object.values(ids)
    .flatMap((values) => [...values])
    .filter(Boolean)
    .map((id) => id.replace(/[$.*+?^{}()|[\]\\]/g, '\\$&'));
  const mirrorIds = identifiers.length
    ? new RegExp(
        `(?<![a-z0-9])(?:${identifiers.join('|')})(?:v[0-9]+)?(?![a-z0-9])`,
        'i',
      )
    : null;
  const fingerprints = new Set(deny.fingerprints);
  const outages: RunLog['unreachable'] = {};
  const leakFlags: RunLog['leakFlags'] = [];
  let blocked = 0;
  function outage(reason: UnreachableReason) {
    outages[reason] = (outages[reason] ?? 0) + 1;
    return unreachable(reason);
  }

  async function resolveQuery(query: ResolverQuery): Promise<ResolverResponse> {
    signal?.throwIfAborted();
    budget.assertOpen();
    if (!budget.withinDeadline() || !resolverIndexes.includes(query.index))
      return outage('budget');
    if (blockedMirror(new URL(query.url), deny, mirrorIds)) {
      blocked++;
      return outage('blocked');
    }
    let fromCapture = false;
    const result = await budget.request(query, (query, signal) => {
      const captured =
        cache.mode === 'cold' &&
        (cache.capturedBeforeResume?.(query) ?? cache.usable(query));
      if (captured) {
        fromCapture = true;
        return Promise.resolve(captured);
      }
      return lookup(query, signal);
    });
    signal?.throwIfAborted();
    if (
      cache.mode === 'cold' &&
      !fromCapture &&
      !(result.status === 'unreachable' && result.reason === 'budget')
    )
      cache.capture(query, result);
    if (result.status === 'unreachable') return outage(result.reason);
    if (result.status !== 'found') return result;

    if (fingerprints.size && overlaps(result.payload, fingerprints))
      leakFlags.push('content-fingerprint');
    const payload = filter(
      result.payload,
      indexId[query.index],
      () => {
        blocked++;
      },
      true,
    );
    return payload === undefined
      ? { status: 'not-found' }
      : { status: 'found', payload };
  }

  return {
    resolve: resolveQuery,
    finish: budget.finish,
    runLog(identity: RunIdentity): RunLog {
      const fields: Omit<
        RunLog,
        'cacheMode' | 'snapshotHash' | 'captureWindow' | 'snapshotOutages'
      > = {
        ...identity,
        schemaVersion: RUN_LOG_VERSION,
        requests: budget.requests,
        unreachable: { ...outages },
        blocked,
        leakFlags: [...leakFlags],
        budgetExhausted: budget.budgetExhausted || (outages.budget ?? 0) > 0,
        overBudget: budget.overBudget,
        budgetProfile: budgetProfile.id,
        openAlexAuthenticated:
          cache.mode === 'cold'
            ? openAlexAuthenticated
            : cache.snapshot.openAlexAuthenticated,
      };
      return cache.mode === 'cold'
        ? {
            ...fields,
            cacheMode: 'cold',
            snapshotHash: null,
            captureWindow: null,
            snapshotOutages: null,
          }
        : {
            ...fields,
            cacheMode: 'replay',
            snapshotHash: cache.snapshot.sha256,
            captureWindow: cache.snapshot.window,
            snapshotOutages: { ...cache.snapshot.outages },
          };
    },
  };
}

const privateNames = new Set(['gold', 'keymap.json', 'v0', 'deny.json']);

/** Give the adapter a temporary copy whose parent contains only the view. */
export async function withIsolatedView<T>(
  viewPath: string,
  adapter: (path: string) => T | Promise<T>,
): Promise<T> {
  const root = resolve(viewPath);
  if (
    privateNames.has(basename(root).toLowerCase()) ||
    !(await lstat(root)).isDirectory()
  )
    throw new Error('UNSAFE_VIEW');
  async function inspect(directory: string): Promise<void> {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (privateNames.has(entry.name.toLowerCase()) || entry.isSymbolicLink())
        throw new Error('UNSAFE_VIEW');
      if (entry.isDirectory()) await inspect(join(directory, entry.name));
    }
  }
  await inspect(root);
  const temporary = await mkdtemp(join(tmpdir(), 'rai-isolated-'));
  const view = join(temporary, 'view');
  try {
    await cp(root, view, { recursive: true, dereference: false });
    if (!(await lstat(view)).isDirectory()) throw new Error('UNSAFE_VIEW');
    await inspect(view);
    return await adapter(view);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
