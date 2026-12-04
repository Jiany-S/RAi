import { createHash } from 'node:crypto';
import { z } from 'zod';
import { referenceTargetSchema } from '../audit/evidence.js';
import type { ReferenceEntry } from '../match/index.js';
import {
  createLexicalIndex,
  SOURCE_RANKING,
  validSourceQuery,
} from './lexical-index.js';

export const SOURCE_CORPUS_LIMITS = {
  documents: 20,
  sourceTextBytes: 120_000,
  totalTextBytes: 1_000_000,
  totalMetadataBytes: 64_000,
  referencesPerDocument: 20,
  referenceBytes: 1024,
  windowBytes: 8000,
  indexedWindows: 1000,
  searchHits: 5,
} as const;
export interface SourceReference {
  marker: string;
  offset: number;
  target: ReferenceEntry;
}
export interface AuthorizedSourceDocument {
  sourceId: string;
  work: string;
  authorization: 'operator-selected' | 'open-license';
  /** Unknown source completeness stays explicit; abstracts never imply full text. */
  kind?: 'source-text' | 'abstract';
  text: string;
  page?: number;
  section?: string;
  role?: 'original-result' | 'secondary-report' | 'synthesis';
  references?: readonly SourceReference[];
}
export interface SourceWindow {
  id: string;
  sourceId: string;
  work: string;
  authorization: AuthorizedSourceDocument['authorization'];
  kind: 'source-text' | 'abstract';
  sourceTextSha256: string;
  start: number;
  end: number;
  text: string;
  page?: number;
  section?: string;
  role?: AuthorizedSourceDocument['role'];
  /** Offsets are window-local UTF-16; source offset = start + offset. */
  references: SourceReference[];
  availableScope: 'supplied-text-unit';
  limitations: string[];
}
export interface SourceSearchResult {
  status: 'complete' | 'partial';
  hits: SourceWindow[];
  limitations: string[];
}
export interface SourceReadResult {
  status: 'complete' | 'partial';
  window: SourceWindow | null;
  nextStart: number | null;
  limitations: string[];
}
type ErrorCode =
  | 'INVALID_SOURCE_DOCUMENTS'
  | 'SOURCE_CORPUS_LIMIT'
  | 'INVALID_SOURCE_QUERY'
  | 'INVALID_SOURCE_READ'
  | 'SOURCE_NOT_FOUND'
  | 'SOURCE_WORK_NOT_FOUND'
  | 'SOURCE_READ_TOO_SMALL';
export class SourceCorpusError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}
const fail = (code: ErrorCode): never => {
  throw new SourceCorpusError(code);
};
const sha = (value: string) =>
  createHash('sha256').update(value, 'utf8').digest('hex');
const byteSize = (value: unknown) =>
  Buffer.byteLength(JSON.stringify(value), 'utf8');
const limitations = [
  'supplied-text-units-only',
  'source-completeness-not-attested',
  'lexical-match-is-not-semantic-support',
  'no-hit-is-not-source-wide-absence',
  'reference-offsets-window-local-complete-markers-only',
];
const scalarText = (value: string) =>
  !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
    value,
  ) && !value.includes('\0');
const aligned = (text: string, offset: number) =>
  !(
    offset > 0 &&
    offset < text.length &&
    /[\uD800-\uDBFF]/u.test(text[offset - 1]!) &&
    /[\uDC00-\uDFFF]/u.test(text[offset]!)
  );
const sourceId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/u);
const workSchema = z
  .string()
  .max(300)
  .refine(scalarText)
  .regex(
    /^(?:doi:10\.\d{4,9}\/[^\s]+|arxiv:(?:\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z.-]+\/\d{2}(?:0[1-9]|1[0-2])\d{3})v[1-9]\d{0,4})$/u,
  )
  .transform((value) =>
    value.startsWith('doi:')
      ? value.replace(/[A-Z]/g, (c) => c.toLowerCase())
      : value,
  );
const referenceSchema = z
  .strictObject({
    marker: z.string().min(1).max(160).refine(scalarText),
    offset: z.int().nonnegative(),
    target: referenceTargetSchema,
  })
  .refine((value) => byteSize(value) <= SOURCE_CORPUS_LIMITS.referenceBytes);
const documentSchema = z.strictObject({
  sourceId,
  work: workSchema,
  authorization: z.enum(['operator-selected', 'open-license']),
  kind: z.enum(['source-text', 'abstract']).default('source-text'),
  text: z
    .string()
    .min(1)
    .max(120_000)
    .refine(scalarText)
    .refine((value) => !!value.trim()),
  page: z.int().positive().max(100_000).optional(),
  section: z.string().trim().min(1).max(100).refine(scalarText).optional(),
  role: z.enum(['original-result', 'secondary-report', 'synthesis']).optional(),
  references: z
    .array(referenceSchema)
    .max(SOURCE_CORPUS_LIMITS.referencesPerDocument)
    .optional(),
});
interface Document extends Omit<AuthorizedSourceDocument, 'references'> {
  kind: 'source-text' | 'abstract';
  references: SourceReference[];
  sourceTextSha256: string;
  textBytes: number;
}
function locators(
  page: number | undefined,
  section: string | undefined,
  role: AuthorizedSourceDocument['role'],
) {
  return {
    ...(page === undefined ? {} : { page }),
    ...(section === undefined ? {} : { section }),
    ...(role === undefined ? {} : { role }),
  };
}
function documentMetadata(document: Document) {
  return {
    sourceId: document.sourceId,
    work: document.work,
    authorization: document.authorization,
    kind: document.kind,
    sourceTextSha256: document.sourceTextSha256,
    textBytes: document.textBytes,
    ...locators(document.page, document.section, document.role),
    references: document.references,
  };
}
function unitLimitations(kind: Document['kind']) {
  return [...limitations, ...(kind === 'abstract' ? ['abstract-only'] : [])];
}

function windowFor(
  document: Document,
  start: number,
  end: number,
): SourceWindow {
  const refs = document.references
    .filter(
      (ref) => ref.offset >= start && ref.offset + ref.marker.length <= end,
    )
    .map((ref) => ({ ...ref, offset: ref.offset - start }));
  const result = {
    sourceId: document.sourceId,
    work: document.work,
    authorization: document.authorization,
    kind: document.kind,
    sourceTextSha256: document.sourceTextSha256,
    ...locators(document.page, document.section, document.role),
    start,
    end,
    text: document.text.slice(start, end),
    references: refs,
    availableScope: 'supplied-text-unit' as const,
    limitations: unitLimitations(document.kind),
  };
  return {
    id: sha(JSON.stringify(['authorized-source-window@1', result])),
    ...result,
  };
}
/** maxBytes bounds requested text; the complete serialized window also has an 8KB hard cap. */
function fitWindow(
  document: Document,
  start: number,
  maxBytes: number,
): SourceWindow {
  const ends: number[] = [];
  let offset = start,
    bytes = 0;
  for (const character of document.text.slice(start)) {
    bytes += Buffer.byteLength(character, 'utf8');
    if (bytes > maxBytes) break;
    offset += character.length;
    ends.push(offset);
  }
  if (!ends.length) return fail('SOURCE_READ_TOO_SMALL');
  let low = 0,
    high = ends.length - 1,
    result: SourceWindow | undefined;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2),
      candidate = windowFor(document, start, ends[middle]!);
    if (byteSize(candidate) <= SOURCE_CORPUS_LIMITS.windowBytes) {
      result = candidate;
      low = middle + 1;
    } else high = middle - 1;
  }
  return result ?? fail('SOURCE_READ_TOO_SMALL');
}
function nextIndexStart(text: string, start: number, end: number) {
  const overlapBytes = Math.min(
    1000,
    Math.floor(Buffer.byteLength(text.slice(start, end)) / 4),
  );
  let next = end,
    bytes = 0;
  while (next > start) {
    const previous = next - (/[\uDC00-\uDFFF]/u.test(text[next - 1]!) ? 2 : 1);
    const width = Buffer.byteLength(text.slice(previous, next));
    if (bytes + width > overlapBytes) break;
    bytes += width;
    next = previous;
  }
  return next;
}

/** Trusted-host supplied corpus only. No I/O, URL access, model or semantic judgment. */
export function createSourceCorpus(raw: readonly AuthorizedSourceDocument[]) {
  const parsed = z
    .array(documentSchema)
    .max(SOURCE_CORPUS_LIMITS.documents)
    .safeParse(raw);
  if (!parsed.success) return fail('INVALID_SOURCE_DOCUMENTS');
  const documents: Document[] = parsed.data.map((item) => ({
    sourceId: item.sourceId,
    work: item.work,
    authorization: item.authorization,
    kind: item.kind,
    text: item.text,
    ...locators(item.page, item.section, item.role),
    references: item.references ?? [],
    sourceTextSha256: sha(item.text),
    textBytes: Buffer.byteLength(item.text, 'utf8'),
  }));
  const totalTextBytes = documents.reduce((sum, doc) => sum + doc.textBytes, 0);
  const metadataBytes = byteSize(documents.map(documentMetadata));
  if (new Set(documents.map((doc) => doc.sourceId)).size !== documents.length)
    return fail('INVALID_SOURCE_DOCUMENTS');
  if (
    totalTextBytes > SOURCE_CORPUS_LIMITS.totalTextBytes ||
    metadataBytes > SOURCE_CORPUS_LIMITS.totalMetadataBytes ||
    documents.some(
      (doc) => doc.textBytes > SOURCE_CORPUS_LIMITS.sourceTextBytes,
    )
  )
    return fail('SOURCE_CORPUS_LIMIT');
  for (const doc of documents)
    for (const ref of doc.references)
      if (
        !aligned(doc.text, ref.offset) ||
        !aligned(doc.text, ref.offset + ref.marker.length) ||
        doc.text.slice(ref.offset, ref.offset + ref.marker.length) !==
          ref.marker
      )
        return fail('INVALID_SOURCE_DOCUMENTS');
  const bySource = new Map(documents.map((doc) => [doc.sourceId, doc]));
  const windows = new Map<string, SourceWindow>();
  for (const doc of documents) {
    let start = 0;
    while (start < doc.text.length) {
      const window = fitWindow(doc, start, SOURCE_CORPUS_LIMITS.windowBytes);
      windows.set(window.id, window);
      if (windows.size > SOURCE_CORPUS_LIMITS.indexedWindows)
        return fail('SOURCE_CORPUS_LIMIT');
      if (window.end === doc.text.length) break;
      start = nextIndexStart(doc.text, start, window.end);
    }
  }
  const all = [...windows.values()];
  const globalIndex = createLexicalIndex(all);
  const byWork = new Map<string, ReturnType<typeof createLexicalIndex>>();
  return {
    exportUnits() {
      return documents.map((document) => ({
        ...structuredClone(documentMetadata(document)),
        text: document.text,
        availableScope: 'supplied-text-unit' as const,
        limitations: unitLimitations(document.kind),
      }));
    },
    metadata() {
      return {
        version: 'authorized-source-corpus@1' as const,
        ranking: { ...SOURCE_RANKING },
        limits: { ...SOURCE_CORPUS_LIMITS },
        documents: documents.map((document) => {
          const { references, ...metadata } = documentMetadata(document);
          return {
            ...metadata,
            textLength: document.text.length,
            referenceCount: references.length,
            availableScope: 'supplied-text-unit' as const,
          };
        }),
        totalTextBytes,
        metadataBytes,
        indexedWindows: windows.size,
        limitations: [...limitations],
      };
    },
    search(rawQuery: {
      query: string;
      work?: string;
      maxResults?: number;
    }): SourceSearchResult {
      const checked = z
        .strictObject({
          query: z.string().max(300).refine(scalarText),
          work: workSchema.optional(),
          maxResults: z.int().min(1).max(5).default(5),
        })
        .safeParse(rawQuery);
      if (!checked.success || !validSourceQuery(checked.data.query))
        return fail('INVALID_SOURCE_QUERY');
      const { query, work, maxResults } = checked.data;
      let index = globalIndex;
      if (work !== undefined) {
        if (!documents.some((doc) => doc.work === work))
          return fail('SOURCE_WORK_NOT_FOUND');
        let scoped = byWork.get(work);
        if (!scoped) {
          scoped = createLexicalIndex(
            all.filter((window) => window.work === work),
          );
          byWork.set(work, scoped);
        }
        index = scoped;
      }
      const ranked = index(query),
        partial = ranked.length > maxResults;
      return {
        status: partial ? 'partial' : 'complete',
        hits: ranked
          .slice(0, maxResults)
          .map((hit) => structuredClone(windows.get(hit.id)!)),
        limitations: [
          ...limitations,
          ...(partial ? ['search-result-limit'] : []),
          ...(!ranked.length ? ['no-lexical-hit'] : []),
        ],
      };
    },
    read(rawRead: {
      sourceId: string;
      start: number;
      maxBytes?: number;
    }): SourceReadResult {
      const checked = z
        .strictObject({
          sourceId,
          start: z.int().nonnegative(),
          maxBytes: z.int().min(1).max(8000).default(8000),
        })
        .safeParse(rawRead);
      if (!checked.success) return fail('INVALID_SOURCE_READ');
      const { sourceId: id, start, maxBytes } = checked.data;
      const doc = bySource.get(id) ?? fail('SOURCE_NOT_FOUND');
      if (start > doc.text.length || !aligned(doc.text, start))
        return fail('INVALID_SOURCE_READ');
      if (start === doc.text.length)
        return {
          status: 'complete',
          window: null,
          nextStart: null,
          limitations: [...limitations],
        };
      const window = fitWindow(doc, start, maxBytes),
        nextStart = window.end < doc.text.length ? window.end : null;
      return {
        status: nextStart === null ? 'complete' : 'partial',
        window,
        nextStart,
        limitations: [...limitations],
      };
    },
  };
}
