import { createHash } from 'node:crypto';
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

const entrySchema = z.strictObject({
  key: z.string().min(1),
  capturedAt: timestamp,
  response: resolverResponseSchema,
});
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
  const times = entries.map((entry) => entry.capturedAt).sort();
  return {
    entries: ordered,
    sha256: createHash('sha256').update(canonicalJson(ordered)).digest('hex'),
    window: times.length
      ? { earliest: times[0]!, latest: times.at(-1)! }
      : null,
  };
}

export interface CaptureCache {
  readonly mode: 'cold';
  capture(query: ResolverQuery, response: ResolverResponse): void;
}
export interface ReplayCache {
  readonly mode: 'replay';
  readonly snapshot: Pick<Snapshot, 'sha256' | 'window'>;
  replay(query: ResolverQuery): ResolverResponse;
}

/** Share one capture across cold runs. The first response for a key wins. */
export function createCaptureCache(now = Date.now) {
  const entries = new Map<string, Entry>();
  return {
    mode: 'cold' as const,
    capture(query: ResolverQuery, response: ResolverResponse) {
      const key = canonicalQuery(query);
      if (entries.has(key)) return;
      entries.set(key, {
        key,
        capturedAt: new Date(now()).toISOString(),
        response: structuredClone(response),
      });
    },
    snapshot: () => structuredClone(buildSnapshot([...entries.values()])),
  };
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
    snapshot: { sha256, window },
    replay(query) {
      return structuredClone(
        entries.get(canonicalQuery(query)) ?? unreachable('not-in-snapshot'),
      );
    },
  };
}
