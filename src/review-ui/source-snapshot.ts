import { z } from 'zod';
import type {
  ReferenceResolver,
  ResolvedRecord,
  ResolverResult,
} from '../connectors/resolver.js';
import {
  candidateFromRecord,
  workIdentifiers,
} from '../references/audit/evidence.js';
import { normalizeText } from '../references/match/index.js';
import { indexNames, querySchema } from '../references/resolution-contracts.js';
import type {
  IndexName,
  ResolutionCache,
  ResolutionQuery,
} from '../references/resolution-contracts.js';
import { createSourceCorpus } from '../references/retrieval/source-corpus.js';
import type { AuthorizedSourceDocument } from '../references/retrieval/source-corpus.js';

export const SOURCE_SNAPSHOT_LIMITS = {
  records: 200,
  metadataBytes: 256_000,
  authorsPerRecord: 1000,
  candidates: 50,
  lookupRecords: 5,
} as const;
export interface SourceSnapshot {
  schemaVersion: 'rai-source-snapshot@1';
  documents: readonly AuthorizedSourceDocument[];
  records: readonly (ResolvedRecord & { version?: number })[];
}
export class SourceSnapshotError extends Error {
  constructor(
    readonly code:
      | 'INVALID_SOURCE_SNAPSHOT'
      | 'SOURCE_SNAPSHOT_METADATA_LIMIT'
      | 'SOURCE_SNAPSHOT_CANDIDATE_LIMIT',
  ) {
    super(code);
  }
}
const scalar = (value: string) =>
  !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
    value,
  ) && !value.includes('\0');
const text = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine(scalar)
    .refine((value) => !!value.trim());
const arxivPattern =
  /^((?:\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{2}(?:0[1-9]|1[0-2])\d{3}))(?:v([1-9]\d{0,4}))?$/u;
function arxiv(raw: string) {
  const value = raw
    .trim()
    .toLowerCase()
    .replace(
      /^(?:arxiv:\s*|https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf)\/)/u,
      '',
    )
    .replace(/\.pdf$/u, '');
  const match = arxivPattern.exec(value);
  return match
    ? { base: match[1]!, version: match[2] ? Number(match[2]) : undefined }
    : undefined;
}
function doi(raw: string) {
  const value = raw
    .trim()
    .toLowerCase()
    .replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/u, '');
  return scalar(value) && /^10\.\d{4,9}\/[^\s\x00-\x1f\x7f]+$/u.test(value)
    ? value
    : undefined;
}
/** A known registration alias must contain a bare ID, never a nested wrapper. */
function registration(doiValue: string) {
  const prefix = '10.48550/arxiv.';
  if (!doiValue.startsWith(prefix)) return undefined;
  const match = arxivPattern.exec(doiValue.slice(prefix.length));
  return match
    ? { base: match[1]!, version: match[2] ? Number(match[2]) : undefined }
    : null;
}
const recordSchema = z
  .strictObject({
    title: text(4096),
    authors: z.array(text(4096)).max(SOURCE_SNAPSHOT_LIMITS.authorsPerRecord),
    year: z.int().min(1).max(9999).nullable(),
    venue: text(4096).nullable(),
    type: text(128),
    doi: text(2048).nullable(),
    arxivId: text(100).nullable(),
    source: z.enum([...indexNames, 'researcher-supplied']),
    sourceUrl: z
      .url({ protocol: /^https?$/ })
      .max(4096)
      .refine(scalar),
    retrievedAt: z.iso.datetime({ offset: true }).max(100),
    abstract: z.string().max(100_000).refine(scalar).nullable().optional(),
    version: z.int().min(1).max(99_999).optional(),
  })
  .refine((value) => {
    const d = value.doi === null ? undefined : doi(value.doi);
    const a = value.arxivId === null ? undefined : arxiv(value.arxivId);
    if ((value.doi !== null && !d) || (value.arxivId !== null && !a))
      return false;
    if (value.version !== undefined && !a) return false;
    if (
      a?.version !== undefined &&
      value.version !== undefined &&
      a.version !== value.version
    )
      return false;
    const alias = d ? registration(d) : undefined;
    if (alias === null) return false;
    return !(
      alias &&
      a &&
      (alias.base !== a.base ||
        (alias.version !== undefined &&
          (value.version ?? a.version) !== undefined &&
          alias.version !== (value.version ?? a.version)))
    );
  })
  .transform((value): ResolvedRecord & { version?: number } => {
    const { abstract, version, ...metadata } = value;
    return {
      ...metadata,
      // Canonical identity strings only; original provider/source URL/time stay intact.
      doi: value.doi === null ? null : doi(value.doi)!,
      arxivId:
        value.arxivId === null
          ? null
          : (() => {
              const id = arxiv(value.arxivId)!;
              return (
                id.base + (id.version === undefined ? '' : 'v' + id.version)
              );
            })(),
      ...(abstract === undefined ? {} : { abstract }),
      ...(version === undefined ? {} : { version }),
    };
  });
const snapshotSchema = z.strictObject({
  schemaVersion: z.literal('rai-source-snapshot@1'),
  documents: z.array(z.unknown()).max(20),
  records: z.array(recordSchema).max(SOURCE_SNAPSHOT_LIMITS.records),
});
const unavailable = (): ResolverResult => ({
  status: 'unreachable',
  reason: 'invalid-input',
});
function matchesIds(
  record: ResolvedRecord & { version?: number },
  query: Extract<ResolutionQuery, { method: 'id' }>['input'],
) {
  const d = query.doi === undefined ? undefined : doi(query.doi),
    a = query.arxivId === undefined ? undefined : arxiv(query.arxivId);
  if (query.doi !== undefined && (!d || record.doi !== d)) return false;
  if (query.arxivId !== undefined) {
    const observed = record.arxivId ? arxiv(record.arxivId) : undefined;
    if (
      !a ||
      !observed ||
      a.base !== observed.base ||
      (a.version !== undefined &&
        a.version !== (record.version ?? observed.version))
    )
      return false;
  }
  return true;
}
function validIdQuery(query: Extract<ResolutionQuery, { method: 'id' }>) {
  const { doi: d, arxivId: a } = query.input;
  if (d === undefined && a === undefined) return false;
  if (d !== undefined && (!scalar(d) || !doi(d))) return false;
  if (a !== undefined && (!scalar(a) || !arxiv(a))) return false;
  const alias = d === undefined ? undefined : registration(doi(d)!);
  if (alias === null) return false;
  const id = a === undefined ? undefined : arxiv(a)!;
  return !(
    alias &&
    id &&
    (alias.base !== id.base ||
      (alias.version !== undefined &&
        id.version !== undefined &&
        alias.version !== id.version))
  );
}

/**
 * Trusted, frozen replay composition. No filesystem, network, model, clock or
 * fresh public identity validation. It does not assert the supplied metadata is true.
 */
export function createSnapshotSourceAccess(raw: unknown) {
  const parsed = snapshotSchema.safeParse(raw);
  if (!parsed.success) throw new SourceSnapshotError('INVALID_SOURCE_SNAPSHOT');
  const { records } = parsed.data;
  if (
    Buffer.byteLength(JSON.stringify(records), 'utf8') >
    SOURCE_SNAPSHOT_LIMITS.metadataBytes
  )
    throw new SourceSnapshotError('SOURCE_SNAPSHOT_METADATA_LIMIT');
  // The corpus factory performs the strict document validation before cloning.
  const corpus = createSourceCorpus(
    parsed.data.documents as AuthorizedSourceDocument[],
  );
  const documents = structuredClone(
    parsed.data.documents,
  ) as AuthorizedSourceDocument[];
  const works = new Set(corpus.metadata().documents.map((doc) => doc.work));
  const candidates = records
    .filter((record) => workIdentifiers(record).some((work) => works.has(work)))
    .map(candidateFromRecord);
  if (candidates.length > SOURCE_SNAPSHOT_LIMITS.candidates)
    throw new SourceSnapshotError('SOURCE_SNAPSHOT_CANDIDATE_LIMIT');
  const grouped = new Map<IndexName, typeof records>();
  for (const record of records) {
    // Resolver slots are local replay adapters; retain the actual supplied origin.
    const source = (
      record.source === 'researcher-supplied' ? 'crossref' : record.source
    ) as IndexName;
    const group = grouped.get(source) ?? [];
    group.push(record);
    grouped.set(source, group);
  }
  function lookup(index: IndexName, rawQuery: ResolutionQuery): ResolverResult {
    const parsedQuery = querySchema.safeParse(rawQuery);
    if (!parsedQuery.success) return unavailable();
    const query = parsedQuery.data;
    let found: typeof records;
    if (query.method === 'id') {
      const input = {
        ...(query.input.doi === undefined ? {} : { doi: query.input.doi }),
        ...(query.input.arxivId === undefined
          ? {}
          : { arxivId: query.input.arxivId }),
      };
      if (!validIdQuery({ method: 'id', input })) return unavailable();
      found = (grouped.get(index) ?? []).filter((record) =>
        matchesIds(record, input),
      );
    } else {
      const { title, authors, year, venue } = query.input;
      if (
        (!title && !authors?.length) ||
        [title, venue, ...(authors ?? [])].some(
          (value) =>
            value !== undefined && (!scalar(value) || !normalizeText(value)),
        )
      )
        return unavailable();
      found = (grouped.get(index) ?? []).filter(
        (record) =>
          (title === undefined ||
            normalizeText(title) === normalizeText(record.title)) &&
          (year === undefined || year === record.year) &&
          (venue === undefined ||
            normalizeText(venue) === normalizeText(record.venue ?? '')) &&
          (authors ?? []).every((author) =>
            record.authors.some(
              (name) => normalizeText(name) === normalizeText(author),
            ),
          ),
      );
    }
    if (found.length > SOURCE_SNAPSHOT_LIMITS.lookupRecords)
      return { status: 'unreachable', reason: 'busy' };
    return found.length
      ? { status: 'found', records: structuredClone(found) }
      : { status: 'not-found' };
  }
  const resolvers: Partial<Record<IndexName, ReferenceResolver>> = {};
  for (const index of grouped.keys())
    resolvers[index] = Object.freeze({
      async lookupById(input, options) {
        if (options?.signal?.aborted)
          return { status: 'unreachable', reason: 'cancelled' };
        return lookup(index, { method: 'id', input });
      },
      async lookupByEntry(input, options) {
        if (options?.signal?.aborted)
          return { status: 'unreachable', reason: 'cancelled' };
        return lookup(index, { method: 'entry', input });
      },
    } satisfies ReferenceResolver);
  const cache: ResolutionCache = Object.freeze({
    async read(index, query) {
      if (!grouped.has(index)) return undefined;
      const result = lookup(index, query);
      // Record presence supports replaying a match, not inventing a timestamped
      // upstream query absence. The input contains no negative query observations.
      if (result.status !== 'found') return undefined;
      // Preserve the oldest matched observation; unrelated or newer records
      // must never make a replayed older match appear freshly retrieved.
      const oldest = result.records.reduce((a, b) =>
        Date.parse(a.retrievedAt) <= Date.parse(b.retrievedAt) ? a : b,
      );
      return { retrievedAt: oldest.retrievedAt, result };
    },
    // The cache is a read-through projection of the immutable snapshot, not an
    // authority for new observations. Caller writes cannot poison later lookups.
    async write() {},
  } satisfies ResolutionCache);
  return Object.freeze({
    mode: 'snapshot-replay' as const,
    limitations: Object.freeze([
      'snapshot-replay-not-fresh-identity-validation',
      'metadata-trusted-host-supplied-not-independently-attested',
      'not-found-is-snapshot-local-not-fabrication',
      'snapshot-cache-read-through-not-persistent',
    ]),
    get metadataRecords() {
      return structuredClone(records);
    },
    get documents() {
      return structuredClone(documents);
    },
    corpus,
    get candidates() {
      return structuredClone(candidates);
    },
    resolution: Object.freeze({ resolvers: Object.freeze(resolvers), cache }),
  });
}
