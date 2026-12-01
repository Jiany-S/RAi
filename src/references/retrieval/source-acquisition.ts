import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { SourceSnapshot } from '../../review-ui/source-snapshot.js';
import { scholarlySearchSchema } from '../../connectors/discovery.js';
import type { ScholarlySearchInput } from '../../connectors/discovery.js';
import type {
  ReferenceResolver,
  ResolvedRecord,
  ResolverOptions,
  ResolverResult,
} from '../../connectors/resolver.js';
import { candidateFromRecord } from '../audit/evidence.js';
import { fingerprint, untilStopped } from '../audit/scan.js';
import { matchRecord } from '../match/index.js';
import type { MatchResult } from '../match/index.js';
import { resolveReferences } from '../resolve.js';
import {
  canonicalQuery,
  resolverResultSchema,
} from '../resolution-contracts.js';
import type { Observation, ResolutionCache } from '../resolution-contracts.js';
import {
  createSourceCorpus,
  SourceCorpusError,
  SOURCE_CORPUS_LIMITS,
} from './source-corpus.js';
import type { SourceReadResult, SourceWindow } from './source-corpus.js';

export type AcquisitionIndex = 'crossref' | 'arxiv';
export interface AcquisitionBinding {
  id: string;
  revision: string;
  generation: number;
  scopeId: string;
}
export interface AcquisitionDiscovery {
  search(
    input: ScholarlySearchInput,
    options?: ResolverOptions,
  ): Promise<ResolverResult>;
}
export type AcquisitionErrorCode =
  | 'invalid-input'
  | 'unknown-observation'
  | 'invalid-record'
  | 'source-unavailable'
  | 'stale-acquisition'
  | 'cancelled'
  | 'timeout'
  | 'query-limit'
  | 'observation-limit'
  | 'size-limit'
  | 'read-too-small'
  | 'abstract-unavailable'
  | 'verification-required'
  | 'work-identity-unavailable'
  | 'snapshot-limit';
export type AcquisitionResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: AcquisitionErrorCode; partial?: T };
export type AcquisitionWindow = Omit<SourceWindow, 'work'> & {
  /** Null means that the actual provider text has no admissible canonical work yet. */
  work: string | null;
};
export type AcquisitionReadResult = Omit<SourceReadResult, 'window'> & {
  observationId: string;
  window: AcquisitionWindow | null;
  cached: boolean;
};
export type AcquisitionRecord = ResolvedRecord & {
  version?: number | null;
  publishedAt?: string;
  updatedAt?: string;
};
export type AcquisitionMetadata = Omit<AcquisitionRecord, 'abstract'>;
export interface AcquisitionVerification {
  observationId: string;
  index: AcquisitionIndex;
  status:
    | 'consistent-primary-metadata'
    | 'metadata-differences'
    | 'identity-unconfirmed';
  method: 'id' | 'entry';
  match: MatchResult | null;
  record: AcquisitionMetadata | null;
  cached: boolean;
  limitations: string[];
  /** A separate observation of text returned by the successful selected lookup. */
  selectedObservationId?: string;
  selectedPreview?: AcquisitionReadResult;
}
export interface AcquisitionObservation {
  id: string;
  queryId: string;
  /** The same query receipt, including for an explicit identifier lookup. */
  searchId: string;
  index: AcquisitionIndex;
  record: AcquisitionMetadata;
  abstract: { sha256: string; bytes: number; length: number } | null;
  work: string | null;
  preview: AcquisitionReadResult;
  verification: AcquisitionVerification | null;
}
export type AcquisitionQuery =
  | ({ kind: 'search'; index: AcquisitionIndex } & ScholarlySearchInput)
  | { kind: 'id'; index: AcquisitionIndex; identifier: string };
export interface AcquisitionQueryResult {
  queryId: string;
  searchId: string;
  index: AcquisitionIndex;
  query: AcquisitionQuery;
  status: 'found' | 'not-found' | 'partial';
  observations: AcquisitionObservation[];
  /** Distinct provider observations returned before local retention limits. */
  observedCount: number;
  retainedCount: number;
  omittedCount: number;
  cached: boolean;
  limitations: string[];
}
export interface SourceAcquisitionOptions extends AcquisitionBinding {
  current?: () => Pick<
    AcquisitionBinding,
    'revision' | 'generation' | 'scopeId'
  >;
  discovery: Record<AcquisitionIndex, AcquisitionDiscovery>;
  resolvers: Record<AcquisitionIndex, ReferenceResolver>;
  limits?: Partial<AcquisitionLimits>;
}
export interface AcquisitionLimits {
  maxQueries: number;
  maxObservations: number;
  maxRetainedBytes: number;
  operationTimeoutMs: number;
}
export interface AcquisitionExport {
  snapshot: SourceSnapshot;
  /** SHA-256 of JSON.stringify(snapshot), without an added newline. */
  sha256: string;
  lineage: {
    version: 'rai-source-acquisition-lineage@1';
    binding: AcquisitionBinding;
    snapshotSha256: string;
    observations: {
      observationId: string;
      queryId: string;
      query: AcquisitionQuery;
      sourceId: string;
      work: string;
      observedWork: string | null;
      sourceUrl: string;
      retrievedAt: string;
      recordSha256: string;
      abstractSha256: string;
      version: number | null;
      publishedAt: string | null;
      updatedAt: string | null;
      readWindows: {
        id: string;
        start: number;
        end: number;
        sourceTextSha256: string;
      }[];
      providedRanges: { start: number; end: number }[];
      providedTextComplete: boolean;
      unreadTail: boolean;
      verification: AcquisitionVerification;
    }[];
    limitations: string[];
  };
  lineageSha256: string;
}

const scalar = (value: string) =>
  !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
    value,
  ) && !value.includes('\0');
const boundedText = z.string().trim().min(1).max(200).refine(scalar);
const bindingSchema = z.strictObject({
  id: boundedText,
  revision: boundedText,
  generation: z.int().min(0).max(1_000_000),
  scopeId: boundedText,
});
const indexSchema = z.enum(['crossref', 'arxiv']);
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const searchSchema = scholarlySearchSchema.extend({ index: indexSchema });
const lookupSchema = z.strictObject({
  index: indexSchema,
  identifier: z.string().trim().min(1).max(2048).refine(scalar),
});
const observationInput = z.strictObject({ observationId: digest });
const readInput = observationInput.extend({
  start: z.int().nonnegative(),
  maxBytes: z.int().min(1).max(SOURCE_CORPUS_LIMITS.windowBytes).default(8000),
});
const limitsSchema = z.strictObject({
  maxQueries: z.int().min(1).max(40).default(8),
  maxObservations: z.int().min(1).max(40).default(40),
  maxRetainedBytes: z.int().min(1).max(1_000_000).default(1_000_000),
  operationTimeoutMs: z.int().min(1).max(30_000).default(30_000),
});
const bytes = (value: unknown) =>
  Buffer.byteLength(JSON.stringify(value), 'utf8');
// A source hash is over the actual UTF-8 text, rather than a JSON string.
const textHash = (value: string) =>
  createHash('sha256').update(value, 'utf8').digest('hex');
class AcquisitionFault extends Error {
  constructor(readonly code: AcquisitionErrorCode) {
    super(code);
  }
}
const fail = (code: AcquisitionErrorCode): never => {
  throw new AcquisitionFault(code);
};
const failure = <T>(code: AcquisitionErrorCode): AcquisitionResult<T> => ({
  ok: false,
  code,
});
const success = <T>(value: T): AcquisitionResult<T> => ({
  ok: true,
  value: structuredClone(value),
});
const metadata = (record: AcquisitionRecord): AcquisitionMetadata => {
  const result = structuredClone(record);
  delete result.abstract;
  return result;
};
function doi(value: string | null | undefined) {
  const normalized = value
    ?.trim()
    .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/iu, '')
    .toLowerCase();
  return normalized &&
    normalized.length <= 2048 &&
    /^10\.\d{4,9}\/[^\s\\\x00-\x1f\x7f]+$/u.test(normalized)
    ? normalized
    : null;
}
function arxiv(value: string | null | undefined, version?: number | null) {
  const normalized = value
    ?.trim()
    .replace(
      /^(?:https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf)\/|arxiv:\s*)/iu,
      '',
    )
    .replace(/\.pdf$/iu, '')
    .toLowerCase();
  const match = normalized
    ? /^((?:\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{2}(?:0[1-9]|1[0-2])\d{3}))(?:v([1-9]\d{0,4}))?$/u.exec(
        normalized,
      )
    : null;
  if (!match) return null;
  const explicit = match[2] === undefined ? null : Number(match[2]);
  if (
    (version != null &&
      (!Number.isInteger(version) || version < 1 || version > 99999)) ||
    (version != null && explicit !== null && version !== explicit)
  )
    return null;
  return { base: match[1]!, version: version ?? explicit };
}
function canonicalWork(record: AcquisitionRecord, index: AcquisitionIndex) {
  const a = arxiv(record.arxivId, record.version);
  if (index === 'arxiv')
    return a?.version == null ? null : 'arxiv:' + a.base + 'v' + a.version;
  const d = doi(record.doi);
  return d && d.length + 4 <= 300 ? 'doi:' + d : null;
}
function linkedIdentity(a: AcquisitionRecord, b: AcquisitionRecord) {
  const leftDoi = doi(a.doi),
    rightDoi = doi(b.doi);
  const leftArxiv = arxiv(a.arxivId, a.version),
    rightArxiv = arxiv(b.arxivId, b.version);
  if (leftDoi && rightDoi && leftDoi !== rightDoi) return false;
  if (
    leftArxiv &&
    rightArxiv &&
    (leftArxiv.base !== rightArxiv.base ||
      (leftArxiv.version !== null &&
        rightArxiv.version !== null &&
        leftArxiv.version !== rightArxiv.version))
  )
    return false;
  return !!(
    (leftDoi && leftDoi === rightDoi) ||
    (leftArxiv &&
      rightArxiv &&
      leftArxiv.base === rightArxiv.base &&
      leftArxiv.version !== null &&
      leftArxiv.version === rightArxiv.version) ||
    fingerprint(a) === fingerprint(b)
  );
}
function validateRecord(raw: unknown, index: AcquisitionIndex) {
  const checked = resolverResultSchema.safeParse({
    status: 'found',
    records: [raw],
  });
  if (!checked.success || checked.data.status !== 'found')
    return fail('invalid-record');
  const value = checked.data.records[0] as AcquisitionRecord;
  let recordBytes: number;
  try {
    recordBytes = bytes(value);
  } catch {
    return fail('invalid-record');
  }
  if (
    value.source !== index ||
    recordBytes > 128_000 ||
    ![
      value.title,
      value.venue ?? '',
      value.type,
      value.doi ?? '',
      value.arxivId ?? '',
      value.sourceUrl,
    ].every(scalar) ||
    value.type.length > 128 ||
    !value.title.trim() ||
    !value.type.trim() ||
    (value.venue !== null && !value.venue.trim()) ||
    value.authors.some((name) => !scalar(name) || !name.trim()) ||
    (value.abstract != null &&
      (!scalar(value.abstract) ||
        Buffer.byteLength(value.abstract, 'utf8') >
          SOURCE_CORPUS_LIMITS.sourceTextBytes)) ||
    (value.doi !== null && !doi(value.doi)) ||
    (value.arxivId !== null && !arxiv(value.arxivId, value.version)) ||
    (value.version != null && !value.arxivId) ||
    (value.publishedAt !== undefined &&
      !z.iso.datetime({ offset: true }).safeParse(value.publishedAt).success) ||
    (value.updatedAt !== undefined &&
      !z.iso.datetime({ offset: true }).safeParse(value.updatedAt).success)
  )
    return fail('invalid-record');
  const url = new URL(value.sourceUrl);
  if (url.username || url.password) return fail('invalid-record');
  const d = doi(value.doi);
  if (d?.startsWith('10.48550/arxiv.')) {
    const alias = arxiv(d.slice('10.48550/arxiv.'.length));
    const observed = arxiv(value.arxivId, value.version);
    if (
      !alias ||
      (observed &&
        (alias.base !== observed.base ||
          (alias.version !== null &&
            observed.version !== null &&
            alias.version !== observed.version)))
    )
      return fail('invalid-record');
  }
  return structuredClone(value);
}
interface ReadPointer {
  status: SourceReadResult['status'];
  windowId: string | null;
  nextStart: number | null;
  limitations: string[];
}
interface StoredObservation {
  id: string;
  queryId: string;
  index: AcquisitionIndex;
  query: AcquisitionQuery;
  record: AcquisitionRecord;
  work: string | null;
  abstract: AcquisitionObservation['abstract'];
  windows: Map<string, AcquisitionWindow>;
  reads: Map<string, ReadPointer>;
  preview: ReadPointer;
}
interface StoredQuery {
  queryId: string;
  query: AcquisitionQuery;
  status: AcquisitionQueryResult['status'];
  observationIds: string[];
  observedCount: number;
  limitations: string[];
}

/** Local, bounded provider observations. This capability performs no semantic judgment. */
export function createSourceAcquisition(options: SourceAcquisitionOptions) {
  const parsedBinding = bindingSchema.safeParse({
    id: options.id,
    revision: options.revision,
    generation: options.generation,
    scopeId: options.scopeId,
  });
  const parsedLimits = limitsSchema.safeParse(options.limits ?? {});
  if (!parsedBinding.success || !parsedLimits.success)
    throw new Error('INVALID_SOURCE_ACQUISITION_OPTIONS');
  const binding = parsedBinding.data;
  const limits = parsedLimits.data;
  const discovery = { ...options.discovery };
  const resolvers = { ...options.resolvers };
  for (const index of ['crossref', 'arxiv'] as const)
    if (
      typeof discovery[index]?.search !== 'function' ||
      typeof resolvers[index]?.lookupById !== 'function' ||
      typeof resolvers[index]?.lookupByEntry !== 'function'
    )
      throw new Error('INVALID_SOURCE_ACQUISITION_OPTIONS');
  const current = options.current;
  let invalidated = false;
  let observations = new Map<string, StoredObservation>();
  let queries = new Map<string, StoredQuery>();
  let verifications = new Map<string, AcquisitionVerification>();
  let verifiedRecords = new Map<string, AcquisitionRecord>();
  const admitted = new Set<string>();
  const pendingQueries = new Map<
    string,
    Promise<AcquisitionResult<AcquisitionQueryResult>>
  >();
  const pendingVerifications = new Map<
    string,
    Promise<AcquisitionResult<AcquisitionVerification>>
  >();
  let resolutionCache = new Map<string, Observation>();
  const usage = {
    queryCalls: 0,
    searchCalls: 0,
    lookupCalls: 0,
    verificationCalls: 0,
    readCalls: 0,
    cachedQueries: 0,
    cachedVerifications: 0,
    cachedReads: 0,
  };
  const fence = () => {
    if (current && !invalidated) {
      try {
        const observed = current();
        if (
          observed.revision !== binding.revision ||
          observed.generation !== binding.generation ||
          observed.scopeId !== binding.scopeId
        )
          invalidated = true;
      } catch {
        invalidated = true;
      }
    }
    if (invalidated) return fail('stale-acquisition');
  };
  const retainedBytes = (
    nextObservations = observations,
    nextQueries = queries,
    nextVerifications = verifications,
    nextVerifiedRecords = verifiedRecords,
    nextCache = resolutionCache,
  ) =>
    bytes({
      binding,
      admitted: [...admitted],
      observations: [...nextObservations.values()].map((item) => ({
        ...item,
        windows: [...item.windows],
        reads: [...item.reads],
      })),
      queries: [...nextQueries],
      verifications: [...nextVerifications],
      verifiedRecords: [...nextVerifiedRecords],
      cache: [...nextCache],
    });
  const checkedSize = (...args: Parameters<typeof retainedBytes>) => {
    if (retainedBytes(...args) > limits.maxRetainedBytes)
      return fail('size-limit');
  };
  const errorCode = (
    error: unknown,
    signal?: AbortSignal,
  ): AcquisitionErrorCode => {
    if (invalidated) return 'stale-acquisition';
    if (error instanceof AcquisitionFault) return error.code;
    if (signal?.aborted) return 'cancelled';
    return 'source-unavailable';
  };
  const windowResult = (
    item: StoredObservation,
    pointer: ReadPointer,
    cached: boolean,
  ): AcquisitionReadResult => ({
    observationId: item.id,
    status: pointer.status,
    window: pointer.windowId ? item.windows.get(pointer.windowId)! : null,
    nextStart: pointer.nextStart,
    limitations: [...pointer.limitations],
    cached,
  });
  function buildRead(item: StoredObservation, start: number, maxBytes: number) {
    const text = item.record.abstract;
    if (!text?.trim())
      return {
        result: {
          status: 'complete' as const,
          windowId: null,
          nextStart: null,
          limitations: ['abstract-unavailable'],
        },
        window: null,
      };
    if (
      start > text.length ||
      (start > 0 &&
        start < text.length &&
        /[\uD800-\uDBFF]/u.test(text[start - 1]!) &&
        /[\uDC00-\uDFFF]/u.test(text[start]!))
    )
      return fail('invalid-input');
    if (start === text.length)
      return {
        result: {
          status: 'complete' as const,
          windowId: null,
          nextStart: null,
          limitations: ['abstract-only'],
        },
        window: null,
      };
    const sourceId = 'acq:' + item.id;
    let window: AcquisitionWindow;
    if (item.work !== null) {
      try {
        const corpus = createSourceCorpus([
          {
            sourceId,
            work: item.work,
            authorization: 'operator-selected',
            kind: 'abstract',
            text,
          },
        ]);
        window = corpus.read({ sourceId, start, maxBytes }).window!;
      } catch (error) {
        if (
          error instanceof SourceCorpusError &&
          error.code === 'SOURCE_READ_TOO_SMALL'
        )
          return fail('read-too-small');
        return fail('invalid-record');
      }
    } else {
      // Actual text remains readable when canonical identity is unknown. The
      // window explicitly carries null work; no temporary DOI is manufactured.
      const ends: number[] = [];
      let end = start,
        length = 0;
      for (const character of text.slice(start)) {
        length += Buffer.byteLength(character, 'utf8');
        if (length > maxBytes) break;
        end += character.length;
        ends.push(end);
      }
      const make = (end: number): AcquisitionWindow => ({
        id: fingerprint([
          'acquisition-window@1',
          binding,
          item.id,
          start,
          end,
          item.abstract!.sha256,
        ]),
        sourceId,
        work: null,
        authorization: 'operator-selected',
        kind: 'abstract',
        sourceTextSha256: item.abstract!.sha256,
        start,
        end,
        text: text.slice(start, end),
        references: [],
        availableScope: 'supplied-text-unit',
        limitations: [
          'abstract-only',
          'work-identity-unconfirmed',
          'provider-text-not-semantic-support',
        ],
      });
      let low = 0,
        high = ends.length - 1,
        selected: AcquisitionWindow | undefined;
      while (low <= high) {
        const middle = Math.floor((low + high) / 2),
          candidate = make(ends[middle]!);
        if (bytes(candidate) <= SOURCE_CORPUS_LIMITS.windowBytes) {
          selected = candidate;
          low = middle + 1;
        } else high = middle - 1;
      }
      window = selected ?? fail('read-too-small');
    }
    const nextStart = window.end < text.length ? window.end : null;
    return {
      result: {
        status:
          nextStart === null ? ('complete' as const) : ('partial' as const),
        windowId: window.id,
        nextStart,
        limitations: ['abstract-only', 'provider-text-not-semantic-support'],
      },
      window,
    };
  }
  const publicObservation = (
    item: StoredObservation,
    cached = false,
  ): AcquisitionObservation => ({
    id: item.id,
    queryId: item.queryId,
    searchId: item.queryId,
    index: item.index,
    record: metadata(item.record),
    abstract: item.abstract,
    work: item.work,
    preview: windowResult(item, item.preview, cached),
    verification: verifications.get(item.id) ?? null,
  });
  const queryResult = (
    item: StoredQuery,
    cached: boolean,
  ): AcquisitionQueryResult => ({
    queryId: item.queryId,
    searchId: item.queryId,
    index: item.query.index,
    query: item.query,
    status: item.status,
    observations: item.observationIds.map((id) =>
      publicObservation(observations.get(id)!, cached),
    ),
    observedCount: item.observedCount,
    retainedCount: item.observationIds.length,
    omittedCount: item.observedCount - item.observationIds.length,
    cached,
    limitations: [
      'provider-observation-not-semantic-support',
      'local-acquisition-not-authenticated-source-grant',
      ...item.limitations,
    ],
  });
  const cache: ResolutionCache = {
    async read(index, query) {
      fence();
      const key = index + ':' + canonicalQuery(query),
        value = resolutionCache.get(key);
      if (value) {
        resolutionCache.delete(key);
        resolutionCache.set(key, value);
      }
      return value ? structuredClone(value) : undefined;
    },
    async write(index, query, value) {
      fence();
      if (value.result.status === 'unreachable' || bytes(value) > 128_000)
        return;
      if (value.result.status === 'found') {
        if (index !== 'arxiv' && index !== 'crossref') return;
        try {
          value.result.records.forEach((record) =>
            validateRecord(record, index),
          );
        } catch {
          return;
        }
      }
      const next = new Map(resolutionCache),
        key = index + ':' + canonicalQuery(query);
      next.delete(key);
      next.set(key, structuredClone(value));
      while (
        next.size > 64 ||
        retainedBytes(
          observations,
          queries,
          verifications,
          verifiedRecords,
          next,
        ) > limits.maxRetainedBytes
      ) {
        const oldest = next.keys().next().value;
        if (oldest === undefined) break;
        next.delete(oldest);
      }
      resolutionCache = next;
    },
  };
  function primaryStatus(
    item: StoredObservation,
    found: AcquisitionRecord,
    method: 'id' | 'entry',
    requested?: string,
  ): AcquisitionVerification {
    const original = candidateFromRecord(item.record).reference;
    const match = matchRecord(original, found);
    let status: AcquisitionVerification['status'] =
      match.classification === 'match'
        ? 'consistent-primary-metadata'
        : match.classification === 'match-with-differences'
          ? 'metadata-differences'
          : 'identity-unconfirmed';
    const limitations = ['identity-consistency-is-not-semantic-support'];
    if (method === 'id') {
      if (item.index === 'crossref') {
        const expected = doi(requested ?? item.record.doi),
          observed = doi(found.doi);
        if (!observed) {
          status = 'identity-unconfirmed';
          limitations.push('primary-identifier-unconfirmed');
        } else if (expected !== observed) {
          status = 'metadata-differences';
          limitations.push('primary-identifier-conflict');
        }
      } else {
        const expected = arxiv(
            requested ?? item.record.arxivId,
            requested ? undefined : item.record.version,
          ),
          observed = arxiv(found.arxivId, found.version);
        if (
          !expected ||
          !observed ||
          (expected.version !== null && observed.version === null)
        ) {
          status = 'identity-unconfirmed';
          limitations.push('primary-identifier-unconfirmed');
        } else if (
          expected.base !== observed.base ||
          (expected.version !== null && expected.version !== observed.version)
        ) {
          status = 'metadata-differences';
          limitations.push('primary-identifier-conflict');
        }
      }
    }
    return {
      observationId: item.id,
      index: item.index,
      status,
      method,
      match,
      record: metadata(found),
      cached: false,
      limitations,
    };
  }
  function makeObservation(
    query: AcquisitionQuery,
    record: AcquisitionRecord,
  ): StoredObservation {
    const queryId = fingerprint(['source-acquisition-query@1', binding, query]);
    const item: StoredObservation = {
      id: fingerprint([
        'source-acquisition-observation@1',
        binding,
        queryId,
        record,
      ]),
      queryId,
      index: query.index,
      query,
      record,
      work: canonicalWork(record, query.index),
      abstract: record.abstract?.trim()
        ? {
            sha256: textHash(record.abstract),
            bytes: Buffer.byteLength(record.abstract, 'utf8'),
            length: record.abstract.length,
          }
        : null,
      windows: new Map(),
      reads: new Map(),
      preview: {
        status: 'complete',
        windowId: null,
        nextStart: null,
        limitations: [],
      },
    };
    const preview = buildRead(item, 0, 3000);
    item.preview = preview.result;
    if (preview.window) item.windows.set(preview.window.id, preview.window);
    item.reads.set('0:3000', preview.result);
    return item;
  }
  async function acquire(
    query: AcquisitionQuery,
    signal?: AbortSignal,
  ): Promise<AcquisitionResult<AcquisitionQueryResult>> {
    let key = '',
      queryId = '';
    try {
      fence();
      if (signal?.aborted) return failure('cancelled');
      key = JSON.stringify(query);
      queryId = fingerprint(['source-acquisition-query@1', binding, query]);
      const saved = queries.get(key);
      if (saved) {
        usage.cachedQueries++;
        return success(queryResult(saved, true));
      }
      const pending = pendingQueries.get(key);
      if (pending) {
        const result = await untilStopped(
          signal ?? new AbortController().signal,
          () => pending,
        );
        fence();
        return result;
      }
      if (!admitted.has(key) && admitted.size >= limits.maxQueries)
        return failure('query-limit');
      const capacityLimitations = [
        'provider-observations-truncated',
        'observation-limit',
        'size-limit',
      ];
      const ensureCapacity = () => {
        if (observations.size >= limits.maxObservations)
          return fail('observation-limit');
        // A new response needs a receipt even if none of its records fits.
        // Reserve that bounded metadata before consuming another source call.
        const reservedQueries = new Map(queries);
        reservedQueries.set(key, {
          queryId,
          query,
          status: 'partial',
          observationIds: [],
          observedCount: query.kind === 'id' ? 1 : (query.limit ?? 5),
          limitations: capacityLimitations,
        });
        checkedSize(observations, reservedQueries);
      };
      if (!admitted.has(key)) {
        admitted.add(key);
        try {
          ensureCapacity();
        } catch (error) {
          admitted.delete(key);
          throw error;
        }
      } else ensureCapacity();
      usage.queryCalls++;
      if (query.kind === 'search') usage.searchCalls++;
      else usage.lookupCalls++;
      const operationSignal = AbortSignal.any([
        ...(signal ? [signal] : []),
        AbortSignal.timeout(limits.operationTimeoutMs),
      ]);
      const operation = (async (): Promise<
        AcquisitionResult<AcquisitionQueryResult>
      > => {
        let observedCount = 0;
        try {
          const raw = await untilStopped(operationSignal, () => {
            fence();
            ensureCapacity();
            return query.kind === 'search'
              ? discovery[query.index].search(
                  {
                    terms: query.terms,
                    ...(query.beforeYear === undefined
                      ? {}
                      : { beforeYear: query.beforeYear }),
                    ...(query.limit === undefined
                      ? {}
                      : { limit: query.limit }),
                  },
                  { signal: operationSignal },
                )
              : resolvers[query.index].lookupById(
                  query.index === 'crossref'
                    ? { doi: query.identifier }
                    : { arxivId: query.identifier },
                  { signal: operationSignal },
                );
          });
          fence();
          operationSignal.throwIfAborted();
          const checked = resolverResultSchema.safeParse(raw);
          if (!checked.success) return fail('invalid-record');
          if (checked.data.status === 'unreachable')
            return fail('source-unavailable');
          const records =
            checked.data.status === 'found'
              ? checked.data.records.map((record) =>
                  validateRecord(record, query.index),
                )
              : [];
          if (records.length > (query.kind === 'id' ? 1 : (query.limit ?? 5)))
            return fail('invalid-record');
          const unique = new Map<string, AcquisitionRecord>();
          for (const record of records) {
            const id = fingerprint([
              'source-acquisition-observation@1',
              binding,
              queryId,
              record,
            ]);
            unique.set(id, record);
          }
          observedCount = unique.size;
          const nextObservations = new Map(observations),
            nextVerifications = new Map(verifications),
            nextVerifiedRecords = new Map(verifiedRecords);
          const ids: string[] = [];
          let truncatedBy: 'observation-limit' | 'size-limit' | undefined;
          for (const [id, record] of unique) {
            if (nextObservations.size >= limits.maxObservations) {
              truncatedBy = 'observation-limit';
              break;
            }
            const item = makeObservation(query, record);
            nextObservations.set(id, item);
            if (query.kind === 'id') {
              nextVerifications.set(
                id,
                primaryStatus(item, record, 'id', query.identifier),
              );
              nextVerifiedRecords.set(id, record);
            }
            ids.push(id);
            const candidateQueries = new Map(queries);
            const more = ids.length < observedCount;
            candidateQueries.set(key, {
              queryId,
              query,
              status: more ? 'partial' : 'found',
              observationIds: [...ids],
              observedCount,
              // Reserve enough receipt space for either later capacity limit.
              limitations: more ? capacityLimitations : [],
            });
            if (
              retainedBytes(
                nextObservations,
                candidateQueries,
                nextVerifications,
                nextVerifiedRecords,
              ) > limits.maxRetainedBytes
            ) {
              nextObservations.delete(id);
              nextVerifications.delete(id);
              nextVerifiedRecords.delete(id);
              ids.pop();
              truncatedBy = 'size-limit';
              break;
            }
          }
          const nextQueries = new Map(queries);
          const stored: StoredQuery = {
            queryId,
            query,
            status: truncatedBy
              ? 'partial'
              : observedCount
                ? 'found'
                : 'not-found',
            observationIds: ids,
            observedCount,
            limitations: truncatedBy
              ? ['provider-observations-truncated', truncatedBy]
              : [],
          };
          nextQueries.set(key, stored);
          checkedSize(
            nextObservations,
            nextQueries,
            nextVerifications,
            nextVerifiedRecords,
          );
          fence();
          observations = nextObservations;
          queries = nextQueries;
          verifications = nextVerifications;
          verifiedRecords = nextVerifiedRecords;
          return success(queryResult(stored, false));
        } catch (error) {
          try {
            fence();
          } catch {
            return failure('stale-acquisition');
          }
          const code = operationSignal.aborted
            ? signal?.aborted
              ? 'cancelled'
              : 'timeout'
            : errorCode(error, signal);
          return {
            ok: false,
            code,
            partial: {
              queryId,
              searchId: queryId,
              index: query.index,
              query,
              status: 'partial',
              observations: [],
              observedCount,
              retainedCount: 0,
              omittedCount: observedCount,
              cached: false,
              limitations: observedCount
                ? [code, 'provider-observations-truncated']
                : [code, 'unavailable-is-not-absence'],
            },
          };
        }
      })();
      pendingQueries.set(key, operation);
      try {
        return await operation;
      } finally {
        pendingQueries.delete(key);
      }
    } catch (error) {
      return failure(errorCode(error, signal));
    }
  }
  return {
    async search(
      raw: unknown,
      signal?: AbortSignal,
    ): Promise<AcquisitionResult<AcquisitionQueryResult>> {
      const parsed = searchSchema.safeParse(raw);
      if (!parsed.success) return failure('invalid-input');
      return acquire({ kind: 'search', ...parsed.data }, signal);
    },
    async lookup(
      raw: unknown,
      signal?: AbortSignal,
    ): Promise<AcquisitionResult<AcquisitionQueryResult>> {
      const parsed = lookupSchema.safeParse(raw);
      if (
        !parsed.success ||
        !(parsed.data.index === 'crossref'
          ? doi(parsed.data.identifier)
          : arxiv(parsed.data.identifier))
      )
        return failure('invalid-input');
      return acquire({ kind: 'id', ...parsed.data }, signal);
    },
    read(raw: unknown): AcquisitionResult<AcquisitionReadResult> {
      try {
        fence();
        const parsed = readInput.safeParse(raw);
        if (!parsed.success) return failure('invalid-input');
        const input = parsed.data,
          item = observations.get(input.observationId);
        if (!item) return failure('unknown-observation');
        if (!item.abstract) return failure('abstract-unavailable');
        usage.readCalls++;
        const key = input.start + ':' + input.maxBytes,
          cached = item.reads.get(key);
        if (cached) {
          usage.cachedReads++;
          return success(windowResult(item, cached, true));
        }
        const result = buildRead(item, input.start, input.maxBytes);
        const nextItem = {
          ...item,
          windows: new Map(item.windows),
          reads: new Map(item.reads),
        };
        nextItem.reads.set(key, result.result);
        if (result.window)
          nextItem.windows.set(result.window.id, result.window);
        const nextObservations = new Map(observations);
        nextObservations.set(item.id, nextItem);
        checkedSize(nextObservations);
        fence();
        observations = nextObservations;
        return success(windowResult(nextItem, result.result, false));
      } catch (error) {
        return failure(errorCode(error));
      }
    },
    async verify(
      raw: unknown,
      signal?: AbortSignal,
    ): Promise<AcquisitionResult<AcquisitionVerification>> {
      try {
        fence();
        if (signal?.aborted) return failure('cancelled');
        const parsed = observationInput.safeParse(raw);
        if (!parsed.success) return failure('invalid-input');
        const item = observations.get(parsed.data.observationId);
        if (!item) return failure('unknown-observation');
        const saved = verifications.get(item.id);
        if (saved) {
          usage.cachedVerifications++;
          return success({ ...saved, cached: true });
        }
        const pending = pendingVerifications.get(item.id);
        if (pending) {
          const result = await untilStopped(
            signal ?? new AbortController().signal,
            () => pending,
          );
          fence();
          return result;
        }
        usage.verificationCalls++;
        const operationSignal = AbortSignal.any([
          ...(signal ? [signal] : []),
          AbortSignal.timeout(limits.operationTimeoutMs),
        ]);
        const operation = (async (): Promise<
          AcquisitionResult<AcquisitionVerification>
        > => {
          try {
            const reference = candidateFromRecord(item.record).reference;
            const primary =
              item.index === 'crossref' ? !!reference.doi : !!reference.arxivId;
            if (item.index === 'arxiv') delete reference.doi;
            else delete reference.arxivId;
            const resolver = resolvers[item.index];
            const selectedResolver: ReferenceResolver = {
              lookupById: (input, settings) =>
                resolver.lookupById(input, settings),
              lookupByEntry: (input, settings) =>
                primary
                  ? Promise.resolve({
                      status: 'unreachable',
                      reason: 'unsupported-id',
                    })
                  : resolver.lookupByEntry(input, settings),
            };
            const result = await resolveReferences(
              [{ key: 'selected', file: 'source-acquisition', reference }],
              { resolvers: { [item.index]: selectedResolver }, cache },
              { signal: operationSignal, timeoutMs: limits.operationTimeoutMs },
            );
            fence();
            operationSignal.throwIfAborted();
            const index = result.entries[0]?.indexes[0];
            if (!index || index.status === 'unreachable')
              return fail('source-unavailable');
            const found = index.bestRecord
              ? validateRecord(index.bestRecord, item.index)
              : null;
            const verified: AcquisitionVerification = found
              ? primaryStatus(item, found, primary ? 'id' : 'entry')
              : {
                  observationId: item.id,
                  index: item.index,
                  status: 'identity-unconfirmed',
                  method: primary ? 'id' : 'entry',
                  match: null,
                  record: null,
                  cached: false,
                  limitations: [
                    'primary-identity-unconfirmed',
                    'non-discovery-is-not-fabrication',
                  ],
                };
            if (!primary && found) {
              // Resolution deliberately chooses its best metadata row. An ID-less
              // observation cannot inherit that choice when another plausible
              // returned work has no proven identifier link to it.
              const alternatives = index.attempts
                .flatMap((attempt) =>
                  attempt.result?.status === 'found'
                    ? attempt.result.records.map((record) =>
                        validateRecord(record, item.index),
                      )
                    : [],
                )
                .filter(
                  (record) =>
                    matchRecord(reference, record).classification !==
                    'no-match',
                );
              if (
                alternatives.some(
                  (record) =>
                    !linkedIdentity(found, record) ||
                    matchRecord(candidateFromRecord(found).reference, record)
                      .classification !== 'match',
                )
              ) {
                verified.status = 'identity-unconfirmed';
                verified.record = null;
                verified.match = null;
                verified.limitations.push('ambiguous-primary-metadata');
              }
            }
            const next = new Map(verifications),
              nextRecords = new Map(verifiedRecords),
              nextObservations = new Map(observations);
            next.set(item.id, verified);
            if (found && verified.status === 'consistent-primary-metadata')
              nextRecords.set(item.id, found);
            if (
              primary &&
              found?.abstract?.trim() &&
              !item.abstract &&
              verified.status === 'consistent-primary-metadata'
            ) {
              const manifestation = arxiv(
                item.record.arxivId,
                item.record.version,
              );
              const sameVersion =
                item.index === 'crossref' ||
                (manifestation?.version != null &&
                  manifestation.version ===
                    arxiv(found.arxivId, found.version)?.version);
              if (!sameVersion)
                verified.limitations.push('selected-text-version-unconfirmed');
              else {
                const proposed = makeObservation(
                  {
                    kind: 'id',
                    index: item.index,
                    identifier:
                      item.index === 'crossref'
                        ? doi(item.record.doi)!
                        : manifestation!.base + 'v' + manifestation!.version,
                  },
                  found,
                );
                const selected = nextObservations.get(proposed.id) ?? proposed;
                if (
                  !nextObservations.has(selected.id) &&
                  nextObservations.size >= limits.maxObservations
                )
                  verified.limitations.push(
                    'selected-text-not-retained-observation-limit',
                  );
                else {
                  const candidateObservations = new Map(nextObservations),
                    candidateRecords = new Map(nextRecords),
                    candidateVerifications = new Map(next);
                  const selectedVerification = next.get(selected.id) ?? {
                    ...verified,
                    observationId: selected.id,
                  };
                  candidateObservations.set(selected.id, selected);
                  candidateRecords.set(selected.id, found);
                  candidateVerifications.set(selected.id, selectedVerification);
                  verified.selectedObservationId = selected.id;
                  verified.selectedPreview = windowResult(
                    selected,
                    selected.preview,
                    false,
                  );
                  try {
                    checkedSize(
                      candidateObservations,
                      queries,
                      candidateVerifications,
                      candidateRecords,
                    );
                    nextObservations.set(selected.id, selected);
                    nextRecords.set(selected.id, found);
                    next.set(selected.id, selectedVerification);
                  } catch {
                    delete verified.selectedObservationId;
                    delete verified.selectedPreview;
                    verified.limitations.push(
                      'selected-text-not-retained-size-limit',
                    );
                  }
                }
              }
            }
            checkedSize(nextObservations, queries, next, nextRecords);
            fence();
            verifications = next;
            verifiedRecords = nextRecords;
            observations = nextObservations;
            return success(verified);
          } catch (error) {
            try {
              fence();
            } catch {
              return failure('stale-acquisition');
            }
            return failure(
              operationSignal.aborted
                ? signal?.aborted
                  ? 'cancelled'
                  : 'timeout'
                : errorCode(error, signal),
            );
          }
        })();
        pendingVerifications.set(item.id, operation);
        try {
          return await operation;
        } finally {
          pendingVerifications.delete(item.id);
        }
      } catch (error) {
        return failure(errorCode(error, signal));
      }
    },
    exportSources(raw: unknown): AcquisitionResult<AcquisitionExport> {
      try {
        fence();
        const parsed = z
          .strictObject({
            observationIds: z
              .array(digest)
              .max(20)
              .refine((ids) => new Set(ids).size === ids.length),
          })
          .safeParse(raw);
        if (!parsed.success) return failure('invalid-input');
        const snapshot: SourceSnapshot = {
          schemaVersion: 'rai-source-snapshot@1',
          documents: [],
          records: [],
        };
        const documents: SourceSnapshot['documents'][number][] = [];
        const records: SourceSnapshot['records'][number][] = [];
        const rows: AcquisitionExport['lineage']['observations'] = [];
        const recordHashes = new Set<string>();
        for (const id of parsed.data.observationIds) {
          const item = observations.get(id);
          if (!item) return failure('unknown-observation');
          const verification = verifications.get(id);
          if (verification?.status !== 'consistent-primary-metadata')
            return failure('verification-required');
          const observed = verifiedRecords.get(id);
          const work =
            item.work ??
            (observed ? canonicalWork(observed, item.index) : null);
          if (!work || (item.index === 'arxiv' && !item.work))
            return failure('work-identity-unavailable');
          const abstract = item.record.abstract;
          if (!abstract?.trim() || !item.abstract)
            return failure('abstract-unavailable');
          const windows = [...item.windows.values()].sort(
            (a, b) => a.start - b.start || a.end - b.end,
          );
          const ranges: { start: number; end: number }[] = [];
          for (const window of windows) {
            const previous = ranges.at(-1);
            if (previous && window.start <= previous.end)
              previous.end = Math.max(previous.end, window.end);
            else ranges.push({ start: window.start, end: window.end });
          }
          const providedTextComplete =
            ranges.length === 1 &&
            ranges[0]!.start === 0 &&
            ranges[0]!.end === abstract.length;
          const unreadTail = (ranges.at(-1)?.end ?? 0) < abstract.length;
          const sourceId = 'acq:' + id;
          documents.push({
            sourceId,
            work,
            authorization: 'operator-selected',
            kind: 'abstract',
            text: abstract,
          });
          const originals =
            item.work || !observed ? [item.record] : [item.record, observed];
          for (const record of originals) {
            const projected: SourceSnapshot['records'][number] = {
              title: record.title,
              authors: [...record.authors],
              year: record.year,
              venue: record.venue,
              type: record.type,
              doi: record.doi,
              arxivId: record.arxivId,
              source: record.source,
              sourceUrl: record.sourceUrl,
              retrievedAt: record.retrievedAt,
              ...(record.abstract === undefined
                ? {}
                : { abstract: record.abstract }),
              ...(record.version == null ? {} : { version: record.version }),
            };
            const hash = fingerprint(projected);
            if (!recordHashes.has(hash)) {
              records.push(projected);
              recordHashes.add(hash);
            }
          }
          rows.push({
            observationId: id,
            queryId: item.queryId,
            query: item.query,
            sourceId,
            work,
            observedWork: item.work,
            sourceUrl: item.record.sourceUrl,
            retrievedAt: item.record.retrievedAt,
            recordSha256: fingerprint(item.record),
            abstractSha256: item.abstract.sha256,
            version:
              arxiv(item.record.arxivId, item.record.version)?.version ?? null,
            publishedAt: item.record.publishedAt ?? null,
            updatedAt: item.record.updatedAt ?? null,
            readWindows: windows.map((window) => ({
              id: window.id,
              start: window.start,
              end: window.end,
              sourceTextSha256: window.sourceTextSha256,
            })),
            providedRanges: ranges,
            providedTextComplete,
            unreadTail,
            verification: structuredClone(verification),
          });
        }
        if (bytes(records) > 256_000) return failure('snapshot-limit');
        try {
          createSourceCorpus(documents);
        } catch {
          return failure('snapshot-limit');
        }
        snapshot.documents = documents;
        snapshot.records = records;
        const sha256 = fingerprint(snapshot);
        const lineage: AcquisitionExport['lineage'] = {
          version: 'rai-source-acquisition-lineage@1',
          binding: { ...binding },
          snapshotSha256: sha256,
          observations: rows,
          limitations: [
            'abstract-only',
            'local-acquisition-not-authenticated-source-grant',
            'identity-consistency-is-not-semantic-support',
            'selection-is-not-researcher-approval',
            'export-is-available-text-not-an-inspection-certificate',
          ],
        };
        fence();
        return success({
          snapshot,
          sha256,
          lineage,
          lineageSha256: fingerprint(lineage),
        });
      } catch (error) {
        return failure(errorCode(error));
      }
    },
    context() {
      try {
        fence();
      } catch {
        /* Only counters and binding status remain readable after a fence. */
      }
      return structuredClone({
        binding,
        invalidated,
        limits,
        usage: {
          ...usage,
          queries: admitted.size,
          observations: observations.size,
          retainedBytes: retainedBytes(),
        },
        observations: (invalidated ? [] : [...observations.values()]).map(
          (item) => publicObservation(item, true),
        ),
        verifications: invalidated ? [] : [...verifications.values()],
      });
    },
  };
}
