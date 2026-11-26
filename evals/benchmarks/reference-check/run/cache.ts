import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
import { publicQueryUrl } from './auth.js';
import { normalizeDoi, OPENALEX_WORK_FIELDS } from './metadata-queries.js';
import {
  resolverResponseSchema,
  unreachable,
  type JsonValue,
  type ResolverQuery,
  type ResolverResponse,
} from './types.js';

function canonicalJson(value: JsonValue): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key]!)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function canonicalQuery(query: ResolverQuery): string {
  const url = publicQueryUrl(query.url);
  url.hash = '';
  url.searchParams.sort();
  return canonicalJson([
    query.index,
    query.method ?? 'GET',
    url.href,
    query.body ?? null,
  ]);
}

const timestamp = z.iso.datetime();
export const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/);
export const captureWindowSchema = z
  .strictObject({ earliest: timestamp, latest: timestamp })
  .refine(({ earliest, latest }) => Date.parse(earliest) <= Date.parse(latest));
export type CaptureWindow = z.infer<typeof captureWindowSchema>;

const count = z.number().int().nonnegative().safe();
export const snapshotOutagesSchema = z
  .strictObject({ attempts: count, outageAttempts: count })
  .refine(({ attempts, outageAttempts }) => outageAttempts <= attempts);
const entrySchema = z
  .strictObject({
    key: z.string().min(1),
    window: captureWindowSchema,
    attempts: count.positive(),
    outageAttempts: count,
    response: resolverResponseSchema,
  })
  .refine(
    ({ attempts, outageAttempts, response }) =>
      outageAttempts <= attempts &&
      (response.status === 'unreachable'
        ? outageAttempts === attempts
        : outageAttempts < attempts),
  );
const snapshotSchema = z.strictObject({
  entries: z.array(entrySchema),
  sha256: sha256Schema,
  window: captureWindowSchema.nullable(),
  openAlexAuthenticated: z.literal(true).optional(),
});
type Entry = z.infer<typeof entrySchema>;
export type Snapshot = z.infer<typeof snapshotSchema>;

function buildSnapshot(
  entries: readonly Entry[],
  authenticated = false,
): Snapshot {
  const ordered = [...entries].sort((a, b) =>
    a.key < b.key ? -1 : Number(a.key > b.key),
  );
  let window: CaptureWindow | null = null;
  for (const entry of ordered)
    window = window ? mergeWindows(window, entry.window) : entry.window;
  return {
    entries: ordered,
    sha256: createHash('sha256')
      .update(
        canonicalJson(
          authenticated
            ? { openAlexAuthenticated: true, entries: ordered }
            : ordered,
        ),
      )
      .digest('hex'),
    window,
    ...(authenticated ? { openAlexAuthenticated: true as const } : {}),
  };
}

function mergeWindows(a: CaptureWindow, b: CaptureWindow): CaptureWindow {
  return {
    earliest:
      Date.parse(a.earliest) <= Date.parse(b.earliest)
        ? a.earliest
        : b.earliest,
    latest: Date.parse(a.latest) >= Date.parse(b.latest) ? a.latest : b.latest,
  };
}

export interface CaptureCache {
  readonly mode: 'cold';
  capturedBeforeResume?(query: ResolverQuery): ResolverResponse | undefined;
  usable(query: ResolverQuery): ResolverResponse | undefined;
  capture(query: ResolverQuery, response: ResolverResponse): void;
}
export interface ReplayCache {
  readonly mode: 'replay';
  readonly snapshot: Pick<Snapshot, 'sha256' | 'window'> & {
    openAlexAuthenticated: boolean;
    outages: z.infer<typeof snapshotOutagesSchema>;
  };
  replay(query: ResolverQuery): ResolverResponse;
}

/** Keep the first usable response per key and count every captured attempt. */
export function createCaptureCache(
  now = Date.now,
  previous?: Snapshot,
  authenticated = false,
) {
  const entries = new Map(previous?.entries.map((entry) => [entry.key, entry]));
  const saved = new Set(entries.keys());
  let usedAuthentication = previous?.openAlexAuthenticated === true;
  return {
    mode: 'cold' as const,
    has(query: ResolverQuery) {
      return entries.has(canonicalQuery(query));
    },
    capturedBeforeResume(query: ResolverQuery) {
      const key = canonicalQuery(query);
      if (saved.has(key)) return structuredClone(entries.get(key)?.response);
    },
    usable(query: ResolverQuery) {
      const response = entries.get(canonicalQuery(query))?.response;
      if (response && response.status !== 'unreachable')
        return structuredClone(response);
    },
    capture(query: ResolverQuery, response: ResolverResponse) {
      if (authenticated && query.index === 'openalex')
        usedAuthentication = true;
      const key = canonicalQuery(query);
      const previous = entries.get(key);
      const at = new Date(now()).toISOString();
      const window = { earliest: at, latest: at };
      entries.set(key, {
        key,
        window: previous ? mergeWindows(previous.window, window) : window,
        attempts: (previous?.attempts ?? 0) + 1,
        outageAttempts:
          (previous?.outageAttempts ?? 0) +
          Number(response.status === 'unreachable'),
        response:
          previous &&
          (previous.response.status !== 'unreachable' ||
            response.status === 'unreachable')
            ? previous.response
            : structuredClone(response),
      });
    },
    snapshot: () =>
      structuredClone(buildSnapshot([...entries.values()], usedAuthentication)),
  };
}

/** Reserve a fresh path before making requests and keep the capture on failure. */
export async function withSnapshotCapture<T>(
  path: string,
  run: (cache: ReturnType<typeof createCaptureCache>) => Promise<T>,
  options: { resume?: boolean; openAlexAuthenticated?: boolean } = {},
): Promise<T> {
  await mkdir(dirname(path), { recursive: true });
  const lockPath = path + '.capture-lock';
  const file = await open(lockPath, 'wx');
  const temporary = path + '.' + randomUUID() + '.tmp';
  try {
    let previous: Snapshot | undefined;
    try {
      const raw: unknown = JSON.parse(await readFile(path, 'utf8'));
      if (!options.resume) throw new Error('SNAPSHOT_ALREADY_EXISTS');
      createReplayCache(raw);
      previous = snapshotSchema.parse(raw);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const cache = createCaptureCache(
      Date.now,
      previous,
      options.openAlexAuthenticated,
    );
    try {
      return await run(cache);
    } finally {
      await writeFile(
        temporary,
        JSON.stringify(cache.snapshot(), null, 2) + '\n',
        { flag: 'wx' },
      );
      await rename(temporary, path);
    }
  } finally {
    try {
      await file.close();
    } finally {
      await Promise.all([
        rm(lockPath, { force: true }),
        rm(temporary, { force: true }),
      ]);
    }
  }
}

/** Open a persisted snapshot. Replay has no live fallback. */
export function createReplayCache(raw: unknown): ReplayCache {
  const parsed = snapshotSchema.parse(raw);
  const { sha256, window } = buildSnapshot(
    parsed.entries,
    parsed.openAlexAuthenticated,
  );
  const entries = new Map(
    parsed.entries.map(({ key, response }) => [key, response]),
  );
  if (
    parsed.sha256 !== sha256 ||
    parsed.window?.earliest !== window?.earliest ||
    parsed.window?.latest !== window?.latest ||
    entries.size !== parsed.entries.length
  )
    throw new Error('INVALID_SNAPSHOT');
  const aliases = bulkDoiAliases(parsed.entries);
  return {
    mode: 'replay',
    snapshot: {
      sha256,
      window,
      openAlexAuthenticated: parsed.openAlexAuthenticated === true,
      outages: {
        attempts: parsed.entries.reduce(
          (sum, entry) => sum + entry.attempts,
          0,
        ),
        outageAttempts: parsed.entries.reduce(
          (sum, entry) => sum + entry.outageAttempts,
          0,
        ),
      },
    },
    replay(query) {
      return structuredClone(
        entries.get(canonicalQuery(query)) ??
          aliases.get(canonicalQuery(query)) ??
          unreachable('not-in-snapshot'),
      );
    },
  };
}

function jsonRecord(value: JsonValue | undefined): Record<string, JsonValue> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value
    : {};
}

/** A DOI lookup can replay a captured list that explicitly requested that DOI. */
function bulkDoiAliases(entries: readonly Entry[]) {
  const aliases = new Map<string, ResolverResponse>();
  for (const { key, response } of entries) {
    const [index, method, href] = JSON.parse(key) as [
      unknown,
      unknown,
      unknown,
    ];
    if (
      method !== 'GET' ||
      typeof href !== 'string' ||
      (index !== 'crossref' && index !== 'openalex')
    )
      continue;
    const url = new URL(href);
    if (
      index === 'openalex' &&
      url.searchParams.get('select') !== OPENALEX_WORK_FIELDS
    )
      continue;
    const filter = url.searchParams.get('filter');
    if (!filter?.startsWith('doi:')) continue;
    const ids = (
      index === 'crossref'
        ? filter.split(',').map((part) => part.slice(4))
        : filter.slice(4).split('|')
    ).map(normalizeDoi);
    const payload =
      response.status === 'found' ? jsonRecord(response.payload) : {};
    const rows =
      index === 'crossref'
        ? jsonRecord(payload.message).items
        : payload.results;
    const byDoi = new Map<string, JsonValue>();
    if (Array.isArray(rows))
      for (const row of rows) {
        const fields = jsonRecord(row);
        const doi = fields.DOI ?? fields.doi;
        if (typeof doi === 'string') byDoi.set(normalizeDoi(doi), row);
      }
    for (const id of ids) {
      const direct = new URL(
        '/works/' +
          (index === 'openalex' ? 'https://doi.org/' : '') +
          id.split('/').map(encodeURIComponent).join('/'),
        url,
      );
      if (index === 'openalex')
        direct.searchParams.set('select', OPENALEX_WORK_FIELDS);
      const hash = canonicalQuery({ index, url: direct.href });
      const row = byDoi.get(id);
      const result: ResolverResponse =
        response.status !== 'found'
          ? response
          : !Array.isArray(rows)
            ? unreachable('upstream')
            : row
              ? {
                  status: 'found',
                  payload: index === 'crossref' ? { message: row } : row,
                }
              : { status: 'not-found' };
      if (aliases.get(hash)?.status !== 'found') aliases.set(hash, result);
    }
  }
  return aliases;
}

/** Replay snapshots in priority order, falling back only when necessary. */
export function combineSnapshots(snapshots: readonly unknown[]): Snapshot {
  const entries = new Map<string, Entry>();
  let authenticated = false;
  for (const raw of snapshots) {
    authenticated =
      createReplayCache(raw).snapshot.openAlexAuthenticated || authenticated;
    for (const entry of snapshotSchema.parse(raw).entries) {
      const prior = entries.get(entry.key);
      entries.set(
        entry.key,
        !prior
          ? entry
          : {
              key: entry.key,
              window: mergeWindows(prior.window, entry.window),
              attempts: prior.attempts + entry.attempts,
              outageAttempts: prior.outageAttempts + entry.outageAttempts,
              response:
                prior.response.status === 'unreachable'
                  ? entry.response
                  : prior.response,
            },
      );
    }
  }
  return buildSnapshot([...entries.values()], authenticated);
}
