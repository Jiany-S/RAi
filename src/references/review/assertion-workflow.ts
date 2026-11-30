import { z } from 'zod';
import {
  draftRevision,
  fingerprint,
  prepareCitationParagraphs,
  untilStopped,
} from '../audit/scan.js';
import type { Draft, PreparedParagraph } from '../audit/scan.js';
import { referenceTargetSchema } from '../audit/evidence.js';
import type {
  createSourceCorpus,
  SourceReadResult,
  SourceSearchResult,
  SourceWindow,
} from '../retrieval/source-corpus.js';
import { quotesMatch } from '../support/index.js';

/** Experimental local profile. Structural guards never certify host semantics. */
export const ASSERTION_WORKFLOW_VERSION = 'rai-assertion-workflow@1';
export const PARAGRAPH_WORKFLOW_VERSION = 'rai-paragraph-workflow@1';
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const key = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/u);
const scalarText = (text: string) =>
  !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
    text,
  ) && !text.includes('\0');
const aligned = (text: string, at: number) =>
  !(
    at > 0 &&
    at < text.length &&
    /[\uD800-\uDBFF]/u.test(text[at - 1]!) &&
    /[\uDC00-\uDFFF]/u.test(text[at]!)
  );
const reason = z.string().trim().min(1).max(1000).refine(scalarText);
const spanSchema = z.strictObject({
  start: z.int().nonnegative().max(2_097_152),
  end: z.int().positive().max(2_097_152),
  text: z
    .string()
    .min(1)
    .max(10_000)
    .refine(scalarText)
    .refine((text) => text.trim().length > 0),
});
const binding = {
  revision: digest,
  generation: z.int().nonnegative().max(100),
};
export const assertionInventorySchema = z.strictObject({
  ...binding,
  paragraphId: digest,
  /** A host declaration, never a semantic-completeness certificate. */
  declaredComplete: z.boolean(),
  reason,
  assertions: z
    .array(
      z.strictObject({
        key,
        span: spanSchema,
        parts: z
          .array(
            z.strictObject({ key, span: spanSchema, material: z.boolean() }),
          )
          .min(1)
          .max(20),
      }),
    )
    .max(20),
});
export const assertionInquirySchema = z.strictObject({
  ...binding,
  assertionId: digest,
  question: reason,
  stopCondition: reason,
});
const evidenceRequest = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('read'),
    sourceId: key,
    start: z.int().nonnegative().max(120_000),
    maxBytes: z.int().min(1).max(8000),
  }),
  z.strictObject({
    kind: z.literal('search'),
    query: z.string().trim().min(1).max(300).refine(scalarText),
    work: z.string().min(1).max(300).optional(),
    maxResults: z.int().min(1).max(5),
  }),
]);
export const assertionEvidenceRequestSchema = z.strictObject({
  ...binding,
  inquiryId: digest,
  request: evidenceRequest,
});
const sourceQuoteSchema = z.strictObject({
  receiptId: digest,
  windowId: digest,
  /** Window-local UTF-16 offsets, checked against server-retained text. */
  quote: spanSchema,
});
const purpose = z.enum([
  'evidence',
  'reports',
  'method-credit',
  'dataset-software-credit',
  'synthesis',
  'background',
  'comparison',
  'criticism',
  'quotation',
]);
const sourceRole = z.enum([
  'original-result',
  'secondary-report',
  'synthesis',
  'unknown',
]);
const support = z.enum([
  'supported',
  'partial-conflict',
  'conflicting',
  'insufficient',
  'not-applicable',
]);
export const assertionAssessmentSchema = z.strictObject({
  ...binding,
  assertionId: digest,
  inquiryId: digest,
  scopeDeclaredComplete: z.boolean(),
  overallSupport: support,
  contributionRole: z.enum([
    'own-result',
    'borrowed-finding',
    'borrowed-method',
    'borrowed-data-software',
    'borrowed-figure-quote',
    'synthesis',
    'domain-common',
    'hypothesis',
    'unclear',
  ]),
  credit: z.strictObject({
    obligation: z.enum(['yes', 'no', 'unknown']),
    currentAttribution: z.enum([
      'adequate',
      'missing',
      'misassigned',
      'ambiguous',
      'unassessed',
    ]),
    reason,
    grounds: z
      .array(
        z.discriminatedUnion('kind', [
          z.strictObject({ kind: z.literal('draft'), span: spanSchema }),
          z.strictObject({
            kind: z.literal('source'),
            ...sourceQuoteSchema.shape,
          }),
        ]),
      )
      .max(6),
  }),
  parts: z
    .array(
      z.strictObject({
        partId: digest,
        status: z.enum([
          'supported',
          'conflicting',
          'unknown',
          'unassessed',
          'not-applicable',
        ]),
        reason,
        /** Each mapping is a separate host-proposed source-to-clause relationship. */
        evidence: z
          .array(
            z.strictObject({
              ...sourceQuoteSchema.shape,
              purpose,
              sourceRole,
              identity: z.enum(['consistent', 'unknown', 'conflicting']),
            }),
          )
          .max(5),
      }),
    )
    .min(1)
    .max(20),
  authorClarificationRequired: z.boolean(),
});
/** The host supplies semantic judgments; generated handles are server bookkeeping. */
export const paragraphSubmissionSchema = z.strictObject({
  ...binding,
  paragraphId: digest,
  declaredComplete: z.boolean(),
  reason,
  assertions: z
    .array(
      z.strictObject({
        span: spanSchema,
        scopeDeclaredComplete: z.boolean(),
        overallSupport: support,
        contributionRole: assertionAssessmentSchema.shape.contributionRole,
        credit: assertionAssessmentSchema.shape.credit,
        authorClarificationRequired: z.boolean(),
        parts: z
          .array(
            z.strictObject({
              span: spanSchema,
              material: z.boolean(),
              ...assertionAssessmentSchema.shape.parts.element.omit({
                partId: true,
              }).shape,
            }),
          )
          .min(1)
          .max(20),
      }),
    )
    .max(20),
});
export const reviewInspectionSchema = z.strictObject({
  ...binding,
  request: evidenceRequest,
});
export type AssertionInventoryInput = z.infer<typeof assertionInventorySchema>;
export type AssertionInquiryInput = z.infer<typeof assertionInquirySchema>;
export type AssertionEvidenceRequest = z.infer<
  typeof assertionEvidenceRequestSchema
>;
export type AssertionAssessmentInput = z.infer<
  typeof assertionAssessmentSchema
>;
type Span = z.infer<typeof spanSchema>;
type SourceQuote = z.infer<typeof sourceQuoteSchema>;
type Corpus = ReturnType<typeof createSourceCorpus>;
type Catalog = ReturnType<Corpus['metadata']>;
/** Constructor-supplied local scope, not an authenticated hosted source grant. */
export interface AssertionSourceAccess {
  metadata(): Catalog;
  read(
    input: Parameters<Corpus['read']>[0],
    signal?: AbortSignal,
  ): SourceReadResult | Promise<SourceReadResult>;
  search(
    input: Parameters<Corpus['search']>[0],
    signal?: AbortSignal,
  ): SourceSearchResult | Promise<SourceSearchResult>;
}
const limitsSchema = z.strictObject({
  maxParagraphs: z.int().min(1).max(500),
  maxAssertions: z.int().min(1).max(2000),
  maxInquiries: z.int().min(1).max(2000),
  maxQuestionsPerAssertion: z.int().min(1).max(5),
  maxCallsPerInquiry: z.int().min(1).max(10),
  maxSourceCalls: z.int().min(1).max(500),
  maxInputBytes: z.int().min(1).max(256_000),
  maxDraftBytes: z.int().min(1).max(2_097_152),
  maxRetainedBytes: z.int().min(1).max(4_000_000),
  maxEvidenceBytes: z.int().min(1).max(2_000_000),
  maxCallBytes: z.int().min(1).max(50_000),
  sourceTimeoutMs: z.int().min(1).max(30_000),
  maxGenerations: z.int().min(1).max(100),
});
export type AssertionWorkflowLimits = z.infer<typeof limitsSchema>;
const defaults: AssertionWorkflowLimits = {
  maxParagraphs: 200,
  maxAssertions: 1000,
  maxInquiries: 1000,
  maxQuestionsPerAssertion: 3,
  maxCallsPerInquiry: 3,
  maxSourceCalls: 200,
  maxInputBytes: 64_000,
  maxDraftBytes: 2_097_152,
  maxRetainedBytes: 2_000_000,
  maxEvidenceBytes: 1_000_000,
  maxCallBytes: 50_000,
  sourceTimeoutMs: 10_000,
  maxGenerations: 20,
};
export type AssertionWorkflowError =
  | 'invalid-input'
  | 'input-too-large'
  | 'stale-revision'
  | 'unknown-paragraph'
  | 'unknown-assertion'
  | 'unknown-inquiry'
  | 'invalid-span'
  | 'duplicate-binding'
  | 'inventory-already-recorded'
  | 'inventory-refinement-conflict'
  | 'inventory-required'
  | 'replayed-inquiry'
  | 'inquiry-not-open'
  | 'question-limit'
  | 'source-call-in-progress'
  | 'source-scope-changed'
  | 'replayed-evidence-request'
  | 'source-access-unavailable'
  | 'source-timeout'
  | 'invalid-source-result'
  | 'unknown-evidence'
  | 'invalid-quote'
  | 'unbound-evidence'
  | 'part-mismatch'
  | 'inconsistent-assessment'
  | 'assessment-already-recorded'
  | 'budget-exhausted'
  | 'invalid-draft';
export type AssertionWorkflowResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: AssertionWorkflowError } };
const fail = (
  code: AssertionWorkflowError,
): AssertionWorkflowResult<never> => ({ ok: false, error: { code } });
const copy = <T>(value: T): T => structuredClone(value);
function size(value: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(value), 'utf8');
  } catch {
    return Infinity;
  }
}
export interface AssertionParagraph extends PreparedParagraph {
  /** Exact unnormalized native source, including commands masked in prose text. */
  nativeText: string;
  contextHash: string;
  /** Complete issued neighbors only; no arbitrary native file span is exposed. */
  adjacentNativeContext: (Span & {
    file: string;
    direction: 'before' | 'after';
  })[];
}
export interface AssertionBinding {
  id: string;
  paragraphId: string;
  key: string;
  span: Span;
  parts: { id: string; key: string; span: Span; material: boolean }[];
}
export interface AssertionInquiry extends AssertionInquiryInput {
  id: string;
  state: 'open' | 'evidence-ready' | 'blocked' | 'stopped' | 'closed';
  calls: number;
  stopReason: AssertionWorkflowError | 'no-new-evidence' | null;
  /** Present only for an automatically composed paragraph submission. No source call. */
  origin?: 'paragraph-submission';
}
export interface AssertionEvidenceReceipt {
  id: string;
  revision: string;
  generation: number;
  /** Null means an actual review-level inspection, not an assertion-specific inquiry. */
  inquiryId: string | null;
  assertionId: string | null;
  request: AssertionEvidenceRequest['request'];
  windows: SourceWindow[];
  status: 'new-evidence' | 'no-new-evidence';
  sourceStatus: 'complete' | 'partial';
  limitations: string[];
}
export interface AssertionDecision {
  proposal: AssertionAssessmentInput;
  support: z.infer<typeof support>;
  credit:
    | 'established-gap'
    | 'established-misattribution'
    | 'adequate'
    | 'no-external-credit-required'
    | 'unresolved';
  outcome: 'problem' | 'no-issue' | 'clarification' | 'unresolved';
  problems: string[];
  unresolved: string[];
  supportedPartIds: string[];
  conflictingPartIds: string[];
  unknownMaterialPartIds: string[];
  semanticCompleteness: 'unverified';
  researcherAcceptance: 'not-established';
}
export interface AssertionWorkflowSnapshot {
  version:
    typeof ASSERTION_WORKFLOW_VERSION | typeof PARAGRAPH_WORKFLOW_VERSION;
  reviewId: string;
  revision: string;
  generation: number;
  sourceCallInProgress: boolean;
  paragraphs: AssertionParagraph[];
  sourceCatalog: Catalog;
  inventories: (AssertionInventoryInput & { bindings: AssertionBinding[] })[];
  inquiries: AssertionInquiry[];
  receipts: AssertionEvidenceReceipt[];
  decisions: AssertionDecision[];
  reconciliation: {
    status: 'declared-accounted' | 'incomplete';
    totalParagraphs: number;
    issuedParagraphs: number;
    inventoriedParagraphs: number;
    declaredCompleteParagraphs: number;
    declaredAssertions: number;
    assessedAssertions: number;
    unassessedAssertionIds: string[];
    unknownMaterialPartIds: string[];
    unresolvedAssertionIds: string[];
    semanticCompleteness: 'unverified';
  };
  usage: { sourceCalls: number; evidenceBytes: number; retainedBytes: number };
  limits: AssertionWorkflowLimits;
  limitations: string[];
  researcherAcceptance: 'not-established';
}
export interface AssertionWorkflow {
  context(): AssertionWorkflowSnapshot;
  summary(): AssertionWorkflowSnapshot;
  declareInventory(
    input: unknown,
  ): AssertionWorkflowResult<AssertionWorkflowSnapshot>;
  openInquiry(input: unknown): AssertionWorkflowResult<AssertionInquiry>;
  acquireEvidence(
    input: unknown,
  ): Promise<AssertionWorkflowResult<AssertionEvidenceReceipt>>;
  recordAssessment(input: unknown): AssertionWorkflowResult<AssertionDecision>;
  inspectEvidence(
    input: unknown,
  ): Promise<AssertionWorkflowResult<AssertionEvidenceReceipt>>;
  submitParagraph(
    input: unknown,
  ): AssertionWorkflowResult<AssertionWorkflowSnapshot>;
  updateDraft(draft: Draft): AssertionWorkflowResult<AssertionWorkflowSnapshot>;
}

const windowSchema = z.strictObject({
  id: digest,
  sourceId: key,
  work: z.string().min(1).max(300),
  authorization: z.enum(['operator-selected', 'open-license']),
  kind: z.enum(['source-text', 'abstract']),
  sourceTextSha256: digest,
  start: z.int().nonnegative().max(120_000),
  end: z.int().positive().max(120_000),
  text: z.string().min(1).max(8000).refine(scalarText),
  page: z.int().positive().max(100_000).optional(),
  section: z.string().min(1).max(100).optional(),
  role: z.enum(['original-result', 'secondary-report', 'synthesis']).optional(),
  references: z
    .array(
      z.strictObject({
        marker: z.string().min(1).max(160).refine(scalarText),
        offset: z.int().nonnegative().max(120_000),
        target: referenceTargetSchema,
      }),
    )
    .max(20),
  availableScope: z.literal('supplied-text-unit'),
  limitations: z.array(z.string().max(200)).max(30),
});
const readResultSchema = z.strictObject({
  status: z.enum(['complete', 'partial']),
  window: windowSchema.nullable(),
  nextStart: z.int().nonnegative().max(120_000).nullable(),
  limitations: z.array(z.string().max(200)).max(30),
});
const searchResultSchema = z.strictObject({
  status: z.enum(['complete', 'partial']),
  hits: z.array(windowSchema).max(5),
  limitations: z.array(z.string().max(200)).max(30),
});
function nativeWindow(window: z.infer<typeof windowSchema>): SourceWindow {
  const { page, section, role, ...rest } = window;
  return {
    ...rest,
    ...(page === undefined ? {} : { page }),
    ...(section === undefined ? {} : { section }),
    ...(role === undefined ? {} : { role }),
  };
}

/**
 * Native LaTeX inventory + bounded source receipts + host semantic proposals.
 * No model, transport, filesystem, URL fetch, edit, or human-decision capability.
 * The source port is a trusted local constructor scope, not remote authorization.
 */
export function createAssertionReview(
  initial: Draft,
  options: {
    reviewId: string;
    sourceAccess: AssertionSourceAccess;
    limits?: Partial<AssertionWorkflowLimits>;
    /** Opt in explicitly. The original assertion profile retains its old receipt scope. */
    mode?: 'paragraph';
  },
): AssertionWorkflow {
  const checked = limitsSchema.safeParse({ ...defaults, ...options.limits });
  if (!checked.success || !key.safeParse(options.reviewId).success)
    throw new Error('INVALID_ASSERTION_OPTIONS');
  const limits = checked.data;
  const reviewId = options.reviewId;
  const sourceAccess = options.sourceAccess;
  const catalog = copy(sourceAccess.metadata());
  const paragraphMode = options.mode === 'paragraph';
  const catalogHash = fingerprint(catalog);
  let sourceScopeInvalidated = false;
  function sourceScopeUnchanged() {
    if (sourceScopeInvalidated) return false;
    try {
      sourceScopeInvalidated =
        fingerprint(sourceAccess.metadata()) !== catalogHash;
    } catch {
      sourceScopeInvalidated = true;
    }
    return !sourceScopeInvalidated;
  }
  const documents = catalog.documents;
  if (
    size(catalog) > 64_000 ||
    documents.length > 20 ||
    new Set(documents.map((d) => d.sourceId)).size !== documents.length ||
    documents.some(
      (d) =>
        !key.safeParse(d.sourceId).success ||
        !digest.safeParse(d.sourceTextSha256).success ||
        d.textLength < 1 ||
        d.textLength > 120_000,
    )
  )
    throw new Error('INVALID_ASSERTION_SOURCE_CATALOG');
  const bySource = new Map(documents.map((d) => [d.sourceId, d]));
  function prepare(value: Draft) {
    if (
      size(value) > limits.maxDraftBytes ||
      !Object.values(value.sources).every(scalarText)
    )
      throw new Error('INVALID_ASSERTION_DRAFT');
    const frozen: Draft = {
      sources: { ...value.sources },
      ...(value.root === undefined ? {} : { root: value.root }),
    };
    const prepared = prepareCitationParagraphs(frozen, limits.maxParagraphs);
    const paragraphs: AssertionParagraph[] = prepared.paragraphs.map(
      (p, index) => {
        const adjacentNativeContext: AssertionParagraph['adjacentNativeContext'] =
          [];
        for (const direction of ['before', 'after'] as const) {
          const neighbor =
            prepared.paragraphs[index + (direction === 'before' ? -1 : 1)];
          if (
            neighbor?.file !== p.file ||
            p.context[direction] !==
              (direction === 'before'
                ? neighbor.text.slice(-600)
                : neighbor.text.slice(0, 600))
          )
            continue;
          adjacentNativeContext.push({
            direction,
            file: neighbor.file,
            start: neighbor.start,
            end: neighbor.end,
            text: frozen.sources[neighbor.file]!.slice(
              neighbor.start,
              neighbor.end,
            ),
          });
        }
        const nativeText = frozen.sources[p.file]!.slice(p.start, p.end);
        return {
          ...p,
          nativeText,
          adjacentNativeContext,
          contextHash: fingerprint([
            p.text,
            p.context,
            nativeText,
            adjacentNativeContext,
          ]),
        };
      },
    );
    if (
      size([
        frozen,
        paragraphs,
        catalog,
        { inventories: [], inquiries: [], receipts: [], decisions: [] },
      ]) > limits.maxRetainedBytes
    )
      throw new Error('INVALID_ASSERTION_DRAFT');
    return { frozen, prepared, paragraphs };
  }
  let { frozen: draft, prepared, paragraphs } = prepare(initial);
  let generation = 0;
  let inventories: AssertionWorkflowSnapshot['inventories'] = [];
  let inquiries: AssertionInquiry[] = [];
  let receipts: AssertionEvidenceReceipt[] = [];
  let decisions: AssertionDecision[] = [];
  let sourceCalls = 0;
  let evidenceBytes = 0;
  let active: AbortController | undefined;
  const requested = new Set<string>();
  function retained(next = { inventories, inquiries, receipts, decisions }) {
    return size([draft, paragraphs, catalog, next]);
  }
  function fits(next: Parameters<typeof retained>[0]) {
    return retained(next) <= limits.maxRetainedBytes;
  }
  function checkInput<S extends z.ZodType>(
    schema: S,
    raw: unknown,
  ): AssertionWorkflowResult<z.infer<S>> {
    const bytes = size(raw);
    if (!Number.isFinite(bytes)) return fail('invalid-input');
    if (bytes > limits.maxInputBytes) return fail('input-too-large');
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return fail('invalid-input');
    const value = parsed.data as z.infer<S> & {
      revision: string;
      generation: number;
    };
    if (value.revision !== prepared.revision || value.generation !== generation)
      return fail('stale-revision');
    return { ok: true, value: parsed.data };
  }
  function assertion(id: string) {
    return inventories.flatMap((i) => i.bindings).find((a) => a.id === id);
  }
  function exact(span: Span, source: string, start = 0, end = source.length) {
    return (
      span.start >= start &&
      span.end <= end &&
      aligned(source, span.start) &&
      aligned(source, span.end) &&
      quotesMatch([span], source)
    );
  }
  function sourceQuote(
    quote: SourceQuote,
    assertionId: string,
  ): AssertionWorkflowError | undefined {
    const receipt = receipts.find(
      (r) =>
        r.id === quote.receiptId &&
        r.revision === prepared.revision &&
        r.generation === generation &&
        (paragraphMode || r.assertionId === assertionId),
    );
    const window = receipt?.windows.find((w) => w.id === quote.windowId);
    if (!receipt || !window) return 'unknown-evidence';
    if (!exact(quote.quote, window.text)) return 'invalid-quote';
    return;
  }
  function summary(): AssertionWorkflowSnapshot {
    const all = inventories.flatMap((i) => i.bindings);
    const unassessed = all.filter(
      (a) => !decisions.some((d) => d.proposal.assertionId === a.id),
    );
    const unknownMaterialPartIds = [
      ...unassessed.flatMap((a) =>
        a.parts.filter((p) => p.material).map((p) => p.id),
      ),
      ...decisions.flatMap((d) => d.unknownMaterialPartIds),
    ];
    const declaredComplete = inventories.filter(
      (i) => i.declaredComplete,
    ).length;
    const status =
      prepared.totalParagraphs > 0 &&
      prepared.limitations.length === 0 &&
      declaredComplete === prepared.totalParagraphs &&
      unassessed.length === 0
        ? 'declared-accounted'
        : 'incomplete';
    return copy({
      version: paragraphMode
        ? PARAGRAPH_WORKFLOW_VERSION
        : ASSERTION_WORKFLOW_VERSION,
      reviewId,
      revision: prepared.revision,
      generation,
      sourceCallInProgress: active !== undefined,
      paragraphs,
      sourceCatalog: catalog,
      inventories,
      inquiries,
      receipts,
      decisions,
      reconciliation: {
        status,
        totalParagraphs: prepared.totalParagraphs,
        issuedParagraphs: paragraphs.length,
        inventoriedParagraphs: inventories.length,
        declaredCompleteParagraphs: declaredComplete,
        declaredAssertions: all.length,
        assessedAssertions: decisions.length,
        unassessedAssertionIds: unassessed.map((a) => a.id),
        unknownMaterialPartIds,
        unresolvedAssertionIds: [
          ...new Set([
            ...unassessed.map((a) => a.id),
            ...decisions
              .filter((d) => d.unresolved.length > 0)
              .map((d) => d.proposal.assertionId),
          ]),
        ],
        semanticCompleteness: 'unverified',
      },
      usage: { sourceCalls, evidenceBytes, retainedBytes: retained() },
      limits,
      limitations: [
        ...prepared.limitations,
        'experimental-local-profile',
        'host-declared-assertions-materiality-credit-and-semantics',
        'semantic-completeness-unverified',
        'exact-bindings-are-not-semantic-proof',
        'source-publication-binding-is-host-supplied',
        'local-constructor-source-scope-not-hosted-revocation',
        'adjacent-prose-context-is-parser-bounded',
      ],
      researcherAcceptance: 'not-established',
    });
  }
  function declareInventory(
    raw: unknown,
  ): AssertionWorkflowResult<AssertionWorkflowSnapshot> {
    const checked = checkInput(assertionInventorySchema, raw);
    if (!checked.ok) return checked;
    const value = checked.value;
    const paragraph = paragraphs.find((p) => p.id === value.paragraphId);
    if (!paragraph) return fail('unknown-paragraph');
    const existing = inventories.find((i) => i.paragraphId === paragraph.id);
    if (existing) {
      if (
        existing.assertions.some(
          (old) =>
            !value.assertions.some(
              (next) =>
                next.key === old.key && fingerprint(next) === fingerprint(old),
            ),
        )
      )
        return fail('inventory-refinement-conflict');
      if (
        value.assertions.length === existing.assertions.length &&
        value.declaredComplete === existing.declaredComplete &&
        value.reason === existing.reason
      )
        return fail('inventory-already-recorded');
    }
    if (
      inventories.reduce((n, i) => n + i.bindings.length, 0) +
        value.assertions.length -
        (existing?.assertions.length ?? 0) >
      limits.maxAssertions
    )
      return fail('budget-exhausted');
    const seen = new Set<string>();
    const keys = new Set<string>();
    const bindings: AssertionBinding[] = [];
    for (const proposed of value.assertions) {
      const source = draft.sources[paragraph.file]!;
      if (!exact(proposed.span, source, paragraph.start, paragraph.end))
        return fail('invalid-span');
      const occurrence = `${proposed.span.start}:${proposed.span.end}`;
      if (seen.has(occurrence) || keys.has(proposed.key))
        return fail('duplicate-binding');
      seen.add(occurrence);
      keys.add(proposed.key);
      const id = fingerprint([
        reviewId,
        generation,
        prepared.revision,
        paragraph.id,
        proposed.key,
        proposed.span,
      ]);
      const partSpans = new Set<string>(),
        partKeys = new Set<string>();
      const parts: AssertionBinding['parts'] = [];
      for (const part of proposed.parts) {
        if (!exact(part.span, source, proposed.span.start, proposed.span.end))
          return fail('invalid-span');
        const occurrence = `${part.span.start}:${part.span.end}`;
        if (partSpans.has(occurrence) || partKeys.has(part.key))
          return fail('duplicate-binding');
        partSpans.add(occurrence);
        partKeys.add(part.key);
        parts.push({
          ...part,
          id: fingerprint([id, part.key, part.span, part.material]),
        });
      }
      bindings.push({
        id,
        paragraphId: paragraph.id,
        key: proposed.key,
        span: proposed.span,
        parts,
      });
    }
    const next = existing
      ? inventories.map((i) => (i === existing ? { ...value, bindings } : i))
      : [...inventories, { ...value, bindings }];
    if (!fits({ inventories: next, inquiries, receipts, decisions }))
      return fail('budget-exhausted');
    inventories = copy(next);
    return { ok: true, value: summary() };
  }
  function openInquiry(
    raw: unknown,
  ): AssertionWorkflowResult<AssertionInquiry> {
    const checked = checkInput(assertionInquirySchema, raw);
    if (!checked.ok) return checked;
    const value = checked.value;
    if (!assertion(value.assertionId))
      return fail(
        inventories.length ? 'unknown-assertion' : 'inventory-required',
      );
    if (decisions.some((d) => d.proposal.assertionId === value.assertionId))
      return fail('assessment-already-recorded');
    const previous = inquiries.filter(
      (i) => i.assertionId === value.assertionId,
    );
    if (previous.some((i) => i.question === value.question))
      return fail('replayed-inquiry');
    if (
      previous.some((i) => i.state === 'open' || i.state === 'evidence-ready')
    )
      return fail('inquiry-not-open');
    if (previous.length >= limits.maxQuestionsPerAssertion)
      return fail('question-limit');
    if (inquiries.length >= limits.maxInquiries)
      return fail('budget-exhausted');
    const result: AssertionInquiry = {
      ...value,
      id: fingerprint([reviewId, generation, value]),
      state: 'open',
      calls: 0,
      stopReason: null,
    };
    const next = [...inquiries, result];
    if (!fits({ inventories, inquiries: next, receipts, decisions }))
      return fail('budget-exhausted');
    // Keep existing server-held inquiry identities stable while source work awaits.
    // The parsed input contains only scalar fields; callers receive a copy below.
    inquiries = next;
    return { ok: true, value: copy(result) };
  }
  function validateWindow(window: SourceWindow) {
    const doc = bySource.get(window.sourceId);
    if (
      !doc ||
      doc.work !== window.work ||
      doc.sourceTextSha256 !== window.sourceTextSha256 ||
      doc.authorization !== window.authorization ||
      doc.kind !== window.kind ||
      doc.page !== window.page ||
      doc.section !== window.section ||
      doc.role !== window.role ||
      window.end > doc.textLength ||
      window.end - window.start !== window.text.length ||
      size(window) > 8000
    )
      return false;
    const { id, ...data } = window;
    // Preserve the corpus's canonical property order rather than accepting a model hash.
    const canonical = {
      sourceId: data.sourceId,
      work: data.work,
      authorization: data.authorization,
      kind: data.kind,
      sourceTextSha256: data.sourceTextSha256,
      ...(data.page === undefined ? {} : { page: data.page }),
      ...(data.section === undefined ? {} : { section: data.section }),
      ...(data.role === undefined ? {} : { role: data.role }),
      start: data.start,
      end: data.end,
      text: data.text,
      references: data.references,
      availableScope: data.availableScope,
      limitations: data.limitations,
    };
    return (
      id === fingerprint(['authorized-source-window@1', canonical]) &&
      window.references.every((r) =>
        exact(
          { start: r.offset, end: r.offset + r.marker.length, text: r.marker },
          window.text,
        ),
      )
    );
  }
  async function acquireEvidence(
    raw: unknown,
  ): Promise<AssertionWorkflowResult<AssertionEvidenceReceipt>> {
    const checked = checkInput(assertionEvidenceRequestSchema, raw);
    if (!checked.ok) return checked;
    const value = checked.value;
    const inquiry = inquiries.find((i) => i.id === value.inquiryId);
    if (!inquiry) return fail('unknown-inquiry');
    if (inquiry.state !== 'open' && inquiry.state !== 'evidence-ready')
      return fail('inquiry-not-open');
    return acquireInspected(value, inquiry);
  }
  async function inspectEvidence(
    raw: unknown,
  ): Promise<AssertionWorkflowResult<AssertionEvidenceReceipt>> {
    if (!paragraphMode) return fail('invalid-input');
    const checked = checkInput(reviewInspectionSchema, raw);
    if (!checked.ok) return checked;
    return acquireInspected(checked.value);
  }
  async function acquireInspected(
    value: z.infer<typeof reviewInspectionSchema>,
    inquiry?: AssertionInquiry,
  ): Promise<AssertionWorkflowResult<AssertionEvidenceReceipt>> {
    if (active) return fail('source-call-in-progress');
    if (paragraphMode && !sourceScopeUnchanged())
      return fail('source-scope-changed');
    // A cached receipt retains the original actual inspection. It does not invent a new read.
    if (!inquiry) {
      const previous = receipts.find(
        (r) =>
          r.inquiryId === null &&
          fingerprint(r.request) === fingerprint(value.request),
      );
      if (previous) return { ok: true, value: copy(previous) };
    }
    const mark = (
      state: AssertionInquiry['state'],
      stopReason: AssertionInquiry['stopReason'],
    ) => {
      if (
        inquiry &&
        fits({
          inventories,
          inquiries: inquiries.map((i) =>
            i === inquiry ? { ...i, state, stopReason } : i,
          ),
          receipts,
          decisions,
        })
      ) {
        inquiry.state = state;
        inquiry.stopReason = stopReason;
      }
    };
    const requestId = fingerprint([
      inquiry?.id ?? 'review-inspection',
      value.request,
    ]);
    if (requested.has(requestId)) {
      mark('stopped', 'replayed-evidence-request');
      return fail('replayed-evidence-request');
    }
    if (
      sourceCalls >= limits.maxSourceCalls ||
      (inquiry !== undefined && inquiry.calls >= limits.maxCallsPerInquiry) ||
      evidenceBytes >= limits.maxEvidenceBytes
    ) {
      mark('stopped', 'budget-exhausted');
      return fail('budget-exhausted');
    }
    const request = value.request;
    if (
      (request.kind === 'read' && !bySource.has(request.sourceId)) ||
      (request.kind === 'search' &&
        request.work !== undefined &&
        !documents.some((d) => d.work === request.work))
    ) {
      mark('blocked', 'source-access-unavailable');
      return fail('source-access-unavailable');
    }
    if (
      inquiry &&
      !fits({
        inventories,
        inquiries: inquiries.map((i) =>
          i === inquiry ? { ...i, calls: i.calls + 1 } : i,
        ),
        receipts,
        decisions,
      })
    )
      return fail('budget-exhausted');
    sourceCalls++;
    if (inquiry) inquiry.calls++;
    requested.add(requestId);
    const controller = new AbortController();
    active = controller;
    const timer = setTimeout(() => controller.abort(), limits.sourceTimeoutMs);
    try {
      const result: unknown = await untilStopped(controller.signal, async () =>
        request.kind === 'read'
          ? sourceAccess.read(
              {
                sourceId: request.sourceId,
                start: request.start,
                maxBytes: request.maxBytes,
              },
              controller.signal,
            )
          : sourceAccess.search(
              {
                query: request.query,
                maxResults: request.maxResults,
                ...(request.work === undefined ? {} : { work: request.work }),
              },
              controller.signal,
            ),
      );
      if (
        generation !== value.generation ||
        prepared.revision !== value.revision
      )
        return fail('stale-revision');
      if (paragraphMode && !sourceScopeUnchanged())
        return fail('source-scope-changed');
      if (size(result) > limits.maxCallBytes) {
        mark('stopped', 'budget-exhausted');
        return fail('budget-exhausted');
      }
      let windows: SourceWindow[],
        status: 'complete' | 'partial',
        limitations: string[];
      if (request.kind === 'read') {
        const parsed = readResultSchema.safeParse(result);
        if (!parsed.success) {
          mark('blocked', 'invalid-source-result');
          return fail('invalid-source-result');
        }
        const read = parsed.data;
        if (
          (read.window &&
            (read.window.sourceId !== request.sourceId ||
              read.window.start !== request.start ||
              Buffer.byteLength(read.window.text, 'utf8') > request.maxBytes ||
              read.nextStart !==
                (read.window.end < bySource.get(request.sourceId)!.textLength
                  ? read.window.end
                  : null))) ||
          (!read.window &&
            (request.start !== bySource.get(request.sourceId)!.textLength ||
              read.nextStart !== null)) ||
          (read.status === 'complete') !== (read.nextStart === null)
        ) {
          mark('blocked', 'invalid-source-result');
          return fail('invalid-source-result');
        }
        windows = read.window ? [nativeWindow(read.window)] : [];
        status = read.status;
        limitations = read.limitations;
      } else {
        const parsed = searchResultSchema.safeParse(result);
        if (
          !parsed.success ||
          parsed.data.hits.length > request.maxResults ||
          parsed.data.hits.some(
            (w) => request.work !== undefined && w.work !== request.work,
          )
        ) {
          mark('blocked', 'invalid-source-result');
          return fail('invalid-source-result');
        }
        windows = parsed.data.hits.map(nativeWindow);
        status = parsed.data.status;
        limitations = parsed.data.limitations;
      }
      if (
        windows.some((w) => !validateWindow(w)) ||
        new Set(windows.map((w) => w.id)).size !== windows.length
      ) {
        mark('blocked', 'invalid-source-result');
        return fail('invalid-source-result');
      }
      const previous = receipts
        .filter((r) => paragraphMode || r.assertionId === inquiry?.assertionId)
        .flatMap((r) => r.windows);
      const hasNew = windows.some(
        (w) =>
          !previous.some(
            (p) =>
              p.sourceId === w.sourceId &&
              p.sourceTextSha256 === w.sourceTextSha256 &&
              p.start <= w.start &&
              p.end >= w.end,
          ),
      );
      const receipt: AssertionEvidenceReceipt = {
        id: fingerprint([
          reviewId,
          generation,
          inquiry?.id ?? 'review-inspection',
          requestId,
          windows.map((w) => w.id),
        ]),
        revision: value.revision,
        generation,
        inquiryId: inquiry?.id ?? null,
        assertionId: inquiry?.assertionId ?? null,
        request,
        windows,
        status: hasNew ? 'new-evidence' : 'no-new-evidence',
        sourceStatus: status,
        limitations: [
          ...limitations,
          'read-search-is-not-semantic-support',
          ...(hasNew ? [] : ['no-new-evidence-means-no-new-text-range']),
        ],
      };
      const receiptBytes = size(receipt);
      const next = [...receipts, receipt];
      const nextInquiries = inquiry
        ? inquiries.map((i) =>
            i === inquiry
              ? {
                  ...i,
                  state: hasNew
                    ? ('evidence-ready' as const)
                    : ('stopped' as const),
                  stopReason: hasNew ? null : ('no-new-evidence' as const),
                }
              : i,
          )
        : inquiries;
      if (
        evidenceBytes + receiptBytes > limits.maxEvidenceBytes ||
        !fits({
          inventories,
          inquiries: nextInquiries,
          receipts: next,
          decisions,
        })
      ) {
        mark('stopped', 'budget-exhausted');
        return fail('budget-exhausted');
      }
      receipts = copy(next);
      evidenceBytes += receiptBytes;
      mark(
        hasNew ? 'evidence-ready' : 'stopped',
        hasNew ? null : 'no-new-evidence',
      );
      return { ok: true, value: copy(receipt) };
    } catch {
      if (
        generation !== value.generation ||
        prepared.revision !== value.revision
      )
        return fail('stale-revision');
      const code = controller.signal.aborted
        ? 'source-timeout'
        : 'source-access-unavailable';
      mark('blocked', code);
      return fail(code);
    } finally {
      clearTimeout(timer);
      if (active === controller) active = undefined;
    }
  }
  function recordAssessment(
    raw: unknown,
  ): AssertionWorkflowResult<AssertionDecision> {
    const checked = checkInput(assertionAssessmentSchema, raw);
    if (!checked.ok) return checked;
    const value = checked.value;
    if (active) return fail('source-call-in-progress');
    if (paragraphMode && !sourceScopeUnchanged())
      return fail('source-scope-changed');
    const bound = assertion(value.assertionId);
    if (!bound) return fail('unknown-assertion');
    const inquiry = inquiries.find(
      (i) => i.id === value.inquiryId && i.assertionId === bound.id,
    );
    if (!inquiry) return fail('unknown-inquiry');
    if (decisions.some((d) => d.proposal.assertionId === bound.id))
      return fail('assessment-already-recorded');
    if (
      value.parts.length !== bound.parts.length ||
      new Set(value.parts.map((p) => p.partId)).size !== value.parts.length ||
      value.parts.some((p) => !bound.parts.some((b) => b.id === p.partId))
    )
      return fail('part-mismatch');
    for (const part of value.parts) {
      for (const evidence of part.evidence) {
        const error = sourceQuote(evidence, bound.id);
        if (error) return fail(error);
      }
      if (
        (part.status === 'supported' || part.status === 'conflicting') &&
        !part.evidence.length
      )
        return fail('unbound-evidence');
      if (
        (part.status === 'supported' || part.status === 'conflicting') &&
        part.evidence.some((e) => e.identity !== 'consistent')
      )
        return fail('inconsistent-assessment');
    }
    const paragraph = paragraphs.find((p) => p.id === bound.paragraphId)!;
    for (const ground of value.credit.grounds) {
      if (ground.kind === 'draft') {
        const source = draft.sources[paragraph.file]!;
        if (
          !exact(ground.span, source, paragraph.start, paragraph.end) &&
          !paragraph.adjacentNativeContext.some((context) =>
            exact(ground.span, source, context.start, context.end),
          )
        )
          return fail('invalid-span');
      } else {
        const error = sourceQuote(ground, bound.id);
        if (error) return fail(error);
      }
    }
    if (
      (value.credit.obligation === 'yes' || value.credit.obligation === 'no') &&
      value.credit.grounds.length === 0
    )
      return fail('unbound-evidence');
    const material = value.parts.filter(
      (p) => bound.parts.find((b) => b.id === p.partId)!.material,
    );
    const supportedPartIds = material
      .filter((p) => p.status === 'supported')
      .map((p) => p.partId);
    const conflictingPartIds = material
      .filter((p) => p.status === 'conflicting')
      .map((p) => p.partId);
    const unknownMaterialPartIds = material
      .filter((p) => p.status === 'unknown' || p.status === 'unassessed')
      .map((p) => p.partId);
    const aggregate = conflictingPartIds.length
      ? supportedPartIds.length ||
        unknownMaterialPartIds.length ||
        !value.scopeDeclaredComplete
        ? 'partial-conflict'
        : 'conflicting'
      : unknownMaterialPartIds.length || !value.scopeDeclaredComplete
        ? 'insufficient'
        : supportedPartIds.length
          ? 'supported'
          : 'not-applicable';
    if (aggregate !== value.overallSupport)
      return fail('inconsistent-assessment');
    const credit =
      value.credit.obligation === 'no'
        ? 'no-external-credit-required'
        : value.credit.obligation === 'yes' &&
            value.credit.currentAttribution === 'missing'
          ? 'established-gap'
          : value.credit.obligation === 'yes' &&
              value.credit.currentAttribution === 'misassigned'
            ? 'established-misattribution'
            : value.credit.obligation === 'yes' &&
                value.credit.currentAttribution === 'adequate'
              ? 'adequate'
              : 'unresolved';
    const problems = [
      ...(conflictingPartIds.length ? ['scoped-claim-source-conflict'] : []),
      ...(['established-gap', 'established-misattribution'].includes(credit)
        ? [credit]
        : []),
    ];
    const unresolved = [
      ...(unknownMaterialPartIds.length
        ? ['remaining-material-support-question']
        : []),
      ...(!value.scopeDeclaredComplete ? ['review-scope-incomplete'] : []),
      ...(credit === 'unresolved' ? ['credit-or-allocation-question'] : []),
      ...(value.authorClarificationRequired ? ['author-intent-question'] : []),
    ];
    const decision: AssertionDecision = {
      proposal: value,
      support: aggregate,
      credit,
      outcome: problems.length
        ? 'problem'
        : value.authorClarificationRequired
          ? 'clarification'
          : unresolved.length
            ? 'unresolved'
            : 'no-issue',
      problems,
      unresolved,
      supportedPartIds,
      conflictingPartIds,
      unknownMaterialPartIds,
      semanticCompleteness: 'unverified',
      researcherAcceptance: 'not-established',
    };
    const next = [...decisions, decision];
    const nextInquiries = inquiries.map((i) =>
      i === inquiry ? { ...i, state: 'closed' as const } : i,
    );
    if (
      !fits({
        inventories,
        inquiries: nextInquiries,
        receipts,
        decisions: next,
      })
    )
      return fail('budget-exhausted');
    decisions = copy(next);
    inquiries = nextInquiries;
    return { ok: true, value: copy(decision) };
  }
  function submitParagraph(
    raw: unknown,
  ): AssertionWorkflowResult<AssertionWorkflowSnapshot> {
    if (!paragraphMode) return fail('invalid-input');
    const checked = checkInput(paragraphSubmissionSchema, raw);
    if (!checked.ok) return checked;
    if (active) return fail('source-call-in-progress');
    if (!sourceScopeUnchanged()) return fail('source-scope-changed');
    const value = checked.value;
    if (inventories.some((i) => i.paragraphId === value.paragraphId))
      return fail('inventory-already-recorded');
    // Synchronous composition, with no source/provider call or externally visible half-commit.
    // Existing inquiry objects are untouched: this submission creates a new paragraph inventory.
    const before = { inventories, inquiries, decisions };
    const rollback = (result: AssertionWorkflowResult<never>) => {
      inventories = before.inventories;
      inquiries = before.inquiries;
      decisions = before.decisions;
      return result;
    };
    const declared = declareInventory({
      revision: value.revision,
      generation: value.generation,
      paragraphId: value.paragraphId,
      declaredComplete: value.declaredComplete,
      reason: value.reason,
      assertions: value.assertions.map((a, i) => ({
        key: `claim-${i}`,
        span: a.span,
        parts: a.parts.map((p, j) => ({
          key: `part-${j}`,
          span: p.span,
          material: p.material,
        })),
      })),
    });
    if (!declared.ok) return rollback(declared);
    const inventory = inventories.find(
      (i) => i.paragraphId === value.paragraphId,
    )!;
    for (const [index, proposed] of value.assertions.entries()) {
      const bound = inventory.bindings[index]!;
      const opened = openInquiry({
        revision: value.revision,
        generation: value.generation,
        assertionId: bound.id,
        question:
          'Record the host-proposed paragraph assessment. This bookkeeping entry is not a source inspection.',
        stopCondition: 'Paragraph submission performs no source work.',
      });
      if (!opened.ok) return rollback(opened);
      inquiries.find((i) => i.id === opened.value.id)!.origin =
        'paragraph-submission';
      const assessed = recordAssessment({
        revision: value.revision,
        generation: value.generation,
        assertionId: bound.id,
        inquiryId: opened.value.id,
        scopeDeclaredComplete: proposed.scopeDeclaredComplete,
        overallSupport: proposed.overallSupport,
        contributionRole: proposed.contributionRole,
        credit: proposed.credit,
        authorClarificationRequired: proposed.authorClarificationRequired,
        parts: proposed.parts.map((p, i) => ({
          partId: bound.parts[i]!.id,
          status: p.status,
          reason: p.reason,
          evidence: p.evidence,
        })),
      });
      if (!assessed.ok) return rollback(assessed);
    }
    return { ok: true, value: summary() };
  }
  return {
    context: summary,
    summary,
    declareInventory,
    openInquiry,
    acquireEvidence,
    recordAssessment,
    inspectEvidence,
    submitParagraph,
    updateDraft(value) {
      if (draftRevision(value) === prepared.revision)
        return { ok: true, value: summary() };
      if (generation >= limits.maxGenerations) return fail('budget-exhausted');
      let next: ReturnType<typeof prepare>;
      try {
        next = prepare(value);
      } catch {
        return fail('invalid-draft');
      }
      active?.abort();
      active = undefined;
      draft = next.frozen;
      prepared = next.prepared;
      paragraphs = next.paragraphs;
      generation++;
      inventories = [];
      inquiries = [];
      receipts = [];
      decisions = [];
      requested.clear();
      return { ok: true, value: summary() };
    },
  };
}
