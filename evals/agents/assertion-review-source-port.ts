import { z } from 'zod';
import {
  createLexicalIndex,
  SOURCE_RANKING,
  validSourceQuery,
} from '../../src/references/retrieval/lexical-index.js';
import { SOURCE_CORPUS_LIMITS } from '../../src/references/retrieval/source-corpus.js';
import type { SourceWindow } from '../../src/references/retrieval/source-corpus.js';
import type { AssertionSourceAccess } from '../../src/references/review/assertion-workflow.js';
import {
  assertionDigest,
  assertionUtf16Boundary,
} from './assertion-review-preflight.js';

export const assertionEvaluationCorpusVersion =
  'assertion-evaluation-collection-corpus@1';
const document = z.strictObject({
  sourceId: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/u),
  work: z.string().min(1).max(300),
  kind: z.enum(['source-text', 'abstract']),
  text: z.string().min(1).max(120_000),
  section: z.string().min(1).max(100),
  provenance: z.strictObject({
    artifactSha256: z.string().regex(/^[a-f0-9]{64}$/u),
    container: z.string().min(1),
    identity: z.enum([
      'unverified-excerpt-collection',
      'provided-record-metadata',
      'draft-internal',
    ]),
    completeness: z.enum([
      'selected-complete-chunk',
      'abstract-only',
      'selected-draft-unit',
    ]),
  }),
});
export type AssertionEvaluationDocument = z.infer<typeof document>;
const limitations = [
  'evaluation-only-exact-container-corpus',
  'collection-id-does-not-establish-bibliographic-identity',
  'source-completeness-not-attested',
  'lexical-match-is-not-semantic-support',
  'no-hit-is-not-source-wide-absence',
];

/**
 * Evaluation-only port for honest dataset collection IDs and draft-internal units.
 * Production DOI/arXiv identity validation is deliberately unchanged. Text chunks
 * are never concatenated into an invented article. Search reuses RAi's BM25.
 */
export function createAssertionEvaluationCorpus(input: {
  documents: readonly AssertionEvaluationDocument[];
  maxSourceCalls: number;
}) {
  const checked = z
    .strictObject({
      documents: z.array(document).min(1).max(20),
      maxSourceCalls: z.int().min(1).max(500),
    })
    .parse(input);
  const documents = checked.documents;
  if (
    new Set(documents.map(({ sourceId }) => sourceId)).size !== documents.length
  )
    throw new Error('ASSERTION_EVAL_SOURCE_DUPLICATE');
  if (
    documents.some(
      ({ text }) =>
        text.includes('\0') ||
        /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
          text,
        ),
    )
  )
    throw new Error('ASSERTION_EVAL_SOURCE_TEXT_INVALID');
  const sourcePoolSha256 = assertionDigest(JSON.stringify(documents));
  const totalTextBytes = documents.reduce(
    (sum, { text }) => sum + Buffer.byteLength(text),
    0,
  );
  if (totalTextBytes > SOURCE_CORPUS_LIMITS.totalTextBytes)
    throw new Error('ASSERTION_EVAL_SOURCE_LIMIT');
  let sourceCalls = 0;
  const sourceById = new Map(documents.map((item) => [item.sourceId, item]));
  function windowFor(
    item: AssertionEvaluationDocument,
    start: number,
    end: number,
  ): SourceWindow {
    const value = {
      sourceId: item.sourceId,
      work: item.work,
      authorization: 'operator-selected' as const,
      kind: item.kind,
      sourceTextSha256: assertionDigest(item.text),
      section: item.section,
      start,
      end,
      text: item.text.slice(start, end),
      references: [],
      availableScope: 'supplied-text-unit' as const,
      limitations: [
        ...limitations,
        ...(item.kind === 'abstract' ? ['abstract-only'] : []),
      ],
    };
    return {
      id: assertionDigest(
        JSON.stringify(['authorized-source-window@1', value]),
      ),
      ...value,
    };
  }
  function fit(
    item: AssertionEvaluationDocument,
    start: number,
    maxBytes: number,
  ) {
    let end = start;
    let used = 0;
    for (const character of item.text.slice(start)) {
      const size = Buffer.byteLength(character);
      if (used + size > maxBytes) break;
      used += size;
      end += character.length;
    }
    while (
      end > start &&
      Buffer.byteLength(JSON.stringify(windowFor(item, start, end))) >
        SOURCE_CORPUS_LIMITS.windowBytes
    ) {
      end--;
      if (!assertionUtf16Boundary(item.text, end)) end--;
    }
    if (end <= start) throw new Error('ASSERTION_EVAL_SOURCE_READ_TOO_SMALL');
    return windowFor(item, start, end);
  }
  const windows: SourceWindow[] = [];
  for (const item of documents) {
    let start = 0;
    while (start < item.text.length) {
      const window = fit(item, start, 6000);
      windows.push(window);
      start = window.end;
    }
  }
  if (windows.length > SOURCE_CORPUS_LIMITS.indexedWindows)
    throw new Error('ASSERTION_EVAL_SOURCE_LIMIT');
  const byWindow = new Map(windows.map((item) => [item.id, item]));
  const index = createLexicalIndex(windows);
  const admit = (signal?: AbortSignal) => {
    signal?.throwIfAborted();
    if (sourceCalls >= checked.maxSourceCalls)
      throw new Error('ASSERTION_EVAL_SOURCE_BUDGET_EXHAUSTED');
    sourceCalls++;
  };
  const metadataDocuments = documents.map((item) => ({
    sourceId: item.sourceId,
    work: item.work,
    authorization: 'operator-selected' as const,
    kind: item.kind,
    sourceTextSha256: assertionDigest(item.text),
    textBytes: Buffer.byteLength(item.text),
    section: item.section,
    textLength: item.text.length,
    referenceCount: 0,
    availableScope: 'supplied-text-unit' as const,
  }));
  const metadataBytes = Buffer.byteLength(JSON.stringify(metadataDocuments));
  const access: AssertionSourceAccess = {
    metadata() {
      return {
        version: 'authorized-source-corpus@1',
        ranking: { ...SOURCE_RANKING },
        limits: { ...SOURCE_CORPUS_LIMITS },
        documents: structuredClone(metadataDocuments),
        totalTextBytes,
        metadataBytes,
        indexedWindows: windows.length,
        limitations: [...limitations],
      };
    },
    search(raw, signal) {
      const request = z
        .strictObject({
          query: z.string().min(1).max(300),
          work: z.string().min(1).max(300).optional(),
          maxResults: z.int().min(1).max(5).default(5),
        })
        .parse(raw);
      if (!validSourceQuery(request.query))
        throw new Error('ASSERTION_EVAL_SOURCE_QUERY_INVALID');
      if (request.work && !documents.some(({ work }) => request.work === work))
        throw new Error('ASSERTION_EVAL_SOURCE_WORK_NOT_FOUND');
      admit(signal);
      const scoped = request.work
        ? createLexicalIndex(
            windows.filter(({ work }) => work === request.work),
          )
        : index;
      const ranked = scoped(request.query);
      return {
        status: ranked.length > request.maxResults ? 'partial' : 'complete',
        hits: ranked
          .slice(0, request.maxResults)
          .map(({ id }) => structuredClone(byWindow.get(id)!)),
        limitations: [
          ...limitations,
          ...(!ranked.length ? ['no-lexical-hit'] : []),
          ...(ranked.length > request.maxResults
            ? ['search-result-limit']
            : []),
        ],
      };
    },
    read(raw, signal) {
      const request = z
        .strictObject({
          sourceId: z.string(),
          start: z.int().nonnegative(),
          maxBytes: z.int().min(1).max(8000).default(8000),
        })
        .parse(raw);
      const item = sourceById.get(request.sourceId);
      if (!item || !assertionUtf16Boundary(item.text, request.start))
        throw new Error('ASSERTION_EVAL_SOURCE_READ_INVALID');
      admit(signal);
      if (request.start === item.text.length)
        return {
          status: 'complete',
          window: null,
          nextStart: null,
          limitations: [...limitations],
        };
      const window = fit(item, request.start, request.maxBytes);
      const nextStart = window.end < item.text.length ? window.end : null;
      return {
        status: nextStart === null ? 'complete' : 'partial',
        window,
        nextStart,
        limitations: [...limitations],
      };
    },
  };
  return {
    access,
    sourcePoolSha256,
    registry: structuredClone(
      documents.map(({ text, ...item }) => ({
        ...item,
        textSha256: assertionDigest(text),
      })),
    ),
    usage: () => ({ sourceCalls, maxSourceCalls: checked.maxSourceCalls }),
  };
}
