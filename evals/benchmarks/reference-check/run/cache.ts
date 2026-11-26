import { createHash } from 'node:crypto';
import { mkdir, open } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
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
  const url = new URL(query.url);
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
});
type Entry = z.infer<typeof entrySchema>;
export type Snapshot = z.infer<typeof snapshotSchema>;

function buildSnapshot(entries: readonly Entry[]): Snapshot {
  const ordered = [...entries].sort((a, b) =>
    a.key < b.key ? -1 : Number(a.key > b.key),
  );
  let window: CaptureWindow | null = null;
  for (const entry of ordered)
    window = window ? mergeWindows(window, entry.window) : entry.window;
  return {
    entries: ordered,
    sha256: createHash('sha256').update(canonicalJson(ordered)).digest('hex'),
    window,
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
  usable(query: ResolverQuery): ResolverResponse | undefined;
  capture(query: ResolverQuery, response: ResolverResponse): void;
}
export interface ReplayCache {
  readonly mode: 'replay';
  readonly snapshot: Pick<Snapshot, 'sha256' | 'window'> & {
    outages: z.infer<typeof snapshotOutagesSchema>;
  };
  replay(query: ResolverQuery): ResolverResponse;
}

/** Keep the first usable response per key and count every captured attempt. */
export function createCaptureCache(now = Date.now) {
  const entries = new Map<string, Entry>();
  return {
    mode: 'cold' as const,
    usable(query: ResolverQuery) {
      const response = entries.get(canonicalQuery(query))?.response;
      if (response && response.status !== 'unreachable')
        return structuredClone(response);
    },
    capture(query: ResolverQuery, response: ResolverResponse) {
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
    snapshot: () => structuredClone(buildSnapshot([...entries.values()])),
  };
}

/** Reserve a fresh path before making requests and keep the capture on failure. */
export async function withSnapshotCapture<T>(
  path: string,
  run: (cache: ReturnType<typeof createCaptureCache>) => Promise<T>,
): Promise<T> {
  await mkdir(dirname(path), { recursive: true });
  const file = await open(path, 'wx');
  const cache = createCaptureCache();
  try {
    return await run(cache);
  } finally {
    try {
      await file.writeFile(JSON.stringify(cache.snapshot(), null, 2) + '\n');
    } finally {
      await file.close();
    }
  }
}

/** Open a persisted snapshot. Replay has no live fallback. */
export function createReplayCache(raw: unknown): ReplayCache {
  const parsed = snapshotSchema.parse(raw);
  const { sha256, window } = buildSnapshot(parsed.entries);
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
  return {
    mode: 'replay',
    snapshot: {
      sha256,
      window,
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
        entries.get(canonicalQuery(query)) ?? unreachable('not-in-snapshot'),
      );
    },
  };
}

/** Replay snapshots in priority order, falling back only when necessary. */
export function combineSnapshots(snapshots: readonly unknown[]): Snapshot {
  const entries = new Map<string, Entry>();
  for (const raw of snapshots) {
    createReplayCache(raw);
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
  return buildSnapshot([...entries.values()]);
}
