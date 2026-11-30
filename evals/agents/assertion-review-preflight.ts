import { createHash } from 'node:crypto';
import { z } from 'zod';
import { prepareCitationParagraphs } from '../../src/references/audit/scan.js';
import { locate } from '../../src/references/latex/index.js';
import { draftInput } from '../../src/review-ui/contracts.js';

export const assertionPreflightVersion = 'assertion-review-preflight@1';
export const assertionSourceContainers = [
  'documents[].text',
  'records[].abstract',
] as const;
export const assertionDigest = (value: string | Uint8Array) =>
  createHash('sha256').update(value).digest('hex');

/** Exact bytes, including Unicode and line endings, are pinned before parsing. */
export interface AssertionFrozenInput {
  bytes: Uint8Array;
  sha256: string;
  version: string;
}

const paragraph = z.object({
  id: z.string().regex(/^[a-f0-9]{64}$/u),
  file: z.string().min(1),
  start: z.int().nonnegative(),
  end: z.int().positive(),
  text: z.string().min(1),
  citationKeys: z.array(z.string()),
  context: z.unknown(),
});
const inventorySchema = z.object({
  revision: z.string().regex(/^[a-f0-9]{64}$/u),
  paragraphs: z.array(paragraph).max(500),
});
const sourceSchema = z.object({
  schemaVersion: z.string().min(1),
  documents: z.array(
    z.object({
      sourceId: z.string().min(1),
      work: z.string().min(1),
      text: z.string().min(1),
      kind: z.enum(['source-text', 'abstract']).optional(),
      section: z.string().optional(),
    }),
  ),
  records: z.array(
    z.object({
      title: z.string().min(1),
      doi: z.string().nullable().optional(),
      arxivId: z.string().nullable().optional(),
      abstract: z.string().nullable().optional(),
    }),
  ),
});

/** Unit IDs identify containers, never an invented full paper or neighboring chunk. */
export interface AssertionSourceUnit {
  id: string;
  container: string;
  sourceId: string | null;
  work: string | null;
  identifiers: string[];
  identityBasis: 'supplied-work' | 'provided-record-metadata';
  availableScope: 'supplied-text-unit' | 'abstract-only';
  versionScope: string;
  snapshotSha256: string;
  textSha256: string;
  text: string;
}

type Failure =
  | 'INPUT_HASH_MISMATCH'
  | 'INPUT_VERSION_MISSING'
  | 'INPUT_SCHEMA_INVALID'
  | 'SOURCE_CONTAINER_SCOPE_MISMATCH'
  | 'NATIVE_PARSE_INVALID'
  | 'NATIVE_PREPARATION_PARTIAL'
  | 'REVISION_MISMATCH'
  | 'PARAGRAPH_INVENTORY_MISMATCH'
  | 'UTF16_ANCHOR_INVALID'
  | 'SOURCE_UNIT_DUPLICATE'
  | 'SOURCE_TEXT_INVALID';
class PreflightError extends Error {
  constructor(readonly code: Failure) {
    super(code);
  }
}
const fail = (code: Failure): never => {
  throw new PreflightError(code);
};
const scalar = (text: string) =>
  !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
    text,
  );
export const assertionUtf16Boundary = (text: string, offset: number) =>
  Number.isSafeInteger(offset) &&
  offset >= 0 &&
  offset <= text.length &&
  !(
    offset > 0 &&
    offset < text.length &&
    /[\uD800-\uDBFF]/u.test(text[offset - 1]!) &&
    /[\uDC00-\uDFFF]/u.test(text[offset]!)
  );

function frozen(input: AssertionFrozenInput): unknown {
  if (!input.version || !input.version.trim()) fail('INPUT_VERSION_MISSING');
  if (assertionDigest(input.bytes) !== input.sha256)
    fail('INPUT_HASH_MISMATCH');
  return JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(input.bytes),
  );
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object')
    return (
      '{' +
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => JSON.stringify(key) + ':' + canonical(item))
        .join(',') +
      '}'
    );
  return JSON.stringify(value) ?? 'null';
}

/**
 * Input-only gate for a NEW run. It never rewrites inputs, model artifacts or gold.
 * It validates native masked prose rather than requiring raw TeX equality.
 * All supplied metadata abstracts remain independent, abstract-only containers.
 */
export function preflightAssertionInputs(options: {
  draft: AssertionFrozenInput;
  inventory: AssertionFrozenInput;
  sources: AssertionFrozenInput;
  permittedContainers: readonly (typeof assertionSourceContainers)[number][];
}) {
  try {
    if (
      options.permittedContainers.length !== assertionSourceContainers.length ||
      new Set(options.permittedContainers).size !==
        assertionSourceContainers.length ||
      assertionSourceContainers.some(
        (container) => !options.permittedContainers.includes(container),
      )
    )
      fail('SOURCE_CONTAINER_SCOPE_MISMATCH');
    const parsedDraft = draftInput.parse(frozen(options.draft));
    const draft = {
      sources: parsedDraft.sources,
      ...(parsedDraft.root ? { root: parsedDraft.root } : {}),
    };
    const inventory = inventorySchema.parse(frozen(options.inventory));
    const sources = sourceSchema.parse(frozen(options.sources));
    const parsed = locate(
      draft.sources,
      draft.root ? { root: draft.root } : {},
    );
    if (!parsed.ok)
      return { ok: false as const, code: 'NATIVE_PARSE_INVALID' as const };
    const native = prepareCitationParagraphs(draft);
    if (native.totalParagraphs !== native.paragraphs.length)
      fail('NATIVE_PREPARATION_PARTIAL');
    if (native.revision !== inventory.revision) fail('REVISION_MISMATCH');
    if (
      inventory.paragraphs.length !== native.paragraphs.length ||
      new Set(inventory.paragraphs.map(({ id }) => id)).size !==
        inventory.paragraphs.length
    )
      fail('PARAGRAPH_INVENTORY_MISMATCH');
    let maskedParagraphs = 0;
    for (const [index, row] of inventory.paragraphs.entries()) {
      const raw = draft.sources[row.file];
      const prose = parsed.project.proseSources[row.file];
      if (raw === undefined || prose === undefined)
        return fail('UTF16_ANCHOR_INVALID');
      if (
        !scalar(raw) ||
        !assertionUtf16Boundary(raw, row.start) ||
        !assertionUtf16Boundary(raw, row.end) ||
        row.end <= row.start ||
        row.end - row.start !== row.text.length ||
        raw.length !== prose.length
      )
        fail('UTF16_ANCHOR_INVALID');
      const expected = native.paragraphs[index]!;
      if (
        prose.slice(row.start, row.end) !== row.text ||
        canonical(paragraph.parse(expected)) !== canonical(row)
      )
        fail('PARAGRAPH_INVENTORY_MISMATCH');
      if (raw.slice(row.start, row.end) !== row.text) maskedParagraphs++;
    }
    if (
      new Set(sources.documents.map(({ sourceId }) => sourceId)).size !==
      sources.documents.length
    )
      fail('SOURCE_UNIT_DUPLICATE');
    const units: AssertionSourceUnit[] = sources.documents.map(
      (document, index) => ({
        id: `documents[${index}].text`,
        container: `documents[${index}].text`,
        sourceId: document.sourceId,
        work: document.work,
        identifiers: [document.work],
        identityBasis: 'supplied-work',
        availableScope:
          document.kind === 'abstract' ? 'abstract-only' : 'supplied-text-unit',
        versionScope:
          document.section ??
          'supplied text unit; complete article/version not attested',
        snapshotSha256: options.sources.sha256,
        textSha256: assertionDigest(document.text),
        text: document.text,
      }),
    );
    for (const [index, record] of sources.records.entries()) {
      if (!record.abstract) continue;
      const identifiers = [
        ...(record.doi ? ['doi:' + record.doi] : []),
        ...(record.arxivId ? ['arxiv:' + record.arxivId] : []),
      ];
      units.push({
        id: `records[${index}].abstract`,
        container: `records[${index}].abstract`,
        sourceId: null,
        work: identifiers[0] ?? null,
        identifiers,
        identityBasis: 'provided-record-metadata',
        availableScope: 'abstract-only',
        versionScope:
          'provided metadata abstract; snapshot-bound; no full text implied',
        snapshotSha256: options.sources.sha256,
        textSha256: assertionDigest(record.abstract),
        text: record.abstract,
      });
    }
    if (units.some(({ text }) => !scalar(text) || text.includes('\0')))
      fail('SOURCE_TEXT_INVALID');
    const pins = {
      version: assertionPreflightVersion,
      draft: { version: options.draft.version, sha256: options.draft.sha256 },
      inventory: {
        version: options.inventory.version,
        sha256: options.inventory.sha256,
      },
      sources: {
        version: options.sources.version,
        sha256: options.sources.sha256,
      },
      nativeRepresentation: 'offset-preserving-masked-prose',
      offsetUnit: 'UTF-16-code-units',
      permittedContainers: [...options.permittedContainers],
      sourceUnitsSha256: assertionDigest(canonical(units)),
      nativeLimitations: native.limitations,
    };
    return {
      ok: true as const,
      pins,
      draft,
      inventory,
      units,
      maskedParagraphs,
      semanticSupportVerified: false as const,
      sourceCompletenessVerified: false as const,
    };
  } catch (error) {
    return {
      ok: false as const,
      code:
        error instanceof PreflightError
          ? error.code
          : ('INPUT_SCHEMA_INVALID' as const),
    };
  }
}

/** Literal binding is provenance only; it never awards semantic-support credit. */
export function bindAssertionSourceQuote(
  units: readonly AssertionSourceUnit[],
  quote: {
    unitId: string;
    snapshotSha256: string;
    textSha256: string;
    start: number;
    end: number;
    text: string;
  },
) {
  const unit = units.find(({ id }) => id === quote.unitId);
  return Boolean(
    unit &&
    quote.snapshotSha256 === unit.snapshotSha256 &&
    quote.textSha256 === unit.textSha256 &&
    quote.text.length > 0 &&
    assertionUtf16Boundary(unit.text, quote.start) &&
    assertionUtf16Boundary(unit.text, quote.end) &&
    quote.end > quote.start &&
    unit.text.slice(quote.start, quote.end) === quote.text,
  );
}
