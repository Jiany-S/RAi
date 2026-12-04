import { z } from 'zod';
import {
  bindParagraphFindings,
  citationGapInstructions,
  draftRevision,
  fingerprint,
  paragraphAssessmentSchema,
  prepareCitationParagraphs,
} from '../audit/scan.js';
import type {
  Draft,
  Gap,
  ParagraphSelection,
  ParagraphSelectionCoverage,
  PreparedParagraph,
  Scan,
} from '../audit/scan.js';

export interface ReviewLimits {
  maxParagraphs: number;
  maxBatchParagraphs: number;
  maxBatchBytes: number;
  maxAssessmentBytes: number;
  maxHistoryFindings: number;
}
export const MAX_PREPARED_REVIEW_PARAGRAPHS = 1_000;
const defaults: ReviewLimits = {
  maxParagraphs: 500,
  maxBatchParagraphs: 10,
  maxBatchBytes: 50_000,
  maxAssessmentBytes: 128_000,
  maxHistoryFindings: 2_000,
};
const limitsSchema = z.strictObject({
  maxParagraphs: z.int().min(1).max(MAX_PREPARED_REVIEW_PARAGRAPHS),
  maxBatchParagraphs: z.int().min(1).max(20),
  maxBatchBytes: z.int().min(1).max(100_000),
  maxAssessmentBytes: z.int().min(1).max(256_000),
  maxHistoryFindings: z.int().min(1).max(10_000),
});
const label = z.string().trim().min(1).max(120);
const attributionSchema = z.strictObject({ host: label, model: label });
const inputSchema = z.strictObject({
  batchId: z.string().min(1).max(64),
  revision: z.string().length(64),
  attribution: attributionSchema,
  paragraphs: z
    .array(
      z.strictObject({
        paragraphId: z.string().length(64),
        findings: paragraphAssessmentSchema.shape.findings,
      }),
    )
    .max(20),
});
const decisionSchema = z.strictObject({
  revision: z.string().length(64),
  findingId: z.string().length(64),
  batchId: z.string().length(64),
  decision: z.enum(['confirm', 'reject']),
  actor: label,
});

export type ReviewErrorCode =
  | 'invalid-limits'
  | 'batch-too-small'
  | 'invalid-assessment'
  | 'assessment-too-large'
  | 'stale-revision'
  | 'unknown-batch'
  | 'replayed-batch'
  | 'paragraph-mismatch'
  | 'unbound-claim'
  | 'duplicate-finding'
  | 'invalid-decision'
  | 'stale-decision'
  | 'unknown-finding';
export type ReviewResult<T> =
  { ok: true; value: T } | { ok: false; error: { code: ReviewErrorCode } };
const fail = (code: ReviewErrorCode): ReviewResult<never> => ({
  ok: false,
  error: { code },
});
export type ReviewParagraph = Omit<PreparedParagraph, 'citationSpans'>;
export interface ReviewBatch {
  id: string;
  revision: string;
  instructions: string;
  paragraphs: ReviewParagraph[];
  /** An explicitly byte-capped host omitted the next whole paragraph. */
  byteLimited?: boolean;
}
export interface AttributedFinding {
  gap: Gap;
  /** These are host-reported attribution labels, not verified model identities. */
  attribution: z.infer<typeof attributionSchema>;
  batchId: string;
  status: 'proposed' | 'confirmed' | 'rejected';
  decision?: { actor: string; decision: 'confirm' | 'reject' };
}
export interface ReviewSummary {
  revision: string;
  selectedCoverage?: ParagraphSelectionCoverage;
  coverage: {
    status: 'complete' | 'partial';
    assessed: number;
    total: number;
    remaining: number;
  };
  paragraphTraversal: {
    maxPreparedParagraphs: number;
    prepared: number;
    remainingReachable: number;
    unreachable: number;
    pendingAssessment: number;
  };
  findings: AttributedFinding[];
  unresolvedFindings: AttributedFinding[];
  staleFindings: AttributedFinding[];
  limitations: string[];
}
export interface HumanDecisionAccess {
  record(input: unknown): ReviewResult<ReviewSummary>;
}
export interface CitationReview {
  nextBatch(options?: {
    maxParagraphs?: number;
    maxBytes?: number;
  }): ReviewResult<ReviewBatch | null>;
  recordAssessment(input: unknown): ReviewResult<ReviewSummary>;
  updateDraft(draft: Draft): ReviewSummary;
  summary(): ReviewSummary;
  scan(): Scan;
}
export interface ReviewOptions {
  /** Must be unique for each review session, assigned by the trusted host. */
  reviewId: string;
  /** Trusted host selection in the immutable original, never a sliced draft. */
  selection?: ParagraphSelection;
  limits?: Partial<ReviewLimits>;
  /**
   * Separate host-only capability: never expose it through a model tool.
   * Separation is not authentication. The host must authenticate the human
   * action and derive actor from that action, never from model-authored data.
   */
  attachHumanDecisions?: (access: HumanDecisionAccess) => void;
}

const snapshot = (draft: Draft): Draft => ({
  sources: { ...draft.sources },
  ...(draft.root !== undefined ? { root: draft.root } : {}),
});
const copy = <T>(value: T): T => structuredClone(value);
function bytes(value: unknown): number | undefined {
  try {
    const json = JSON.stringify(value);
    return json === undefined ? undefined : Buffer.byteLength(json, 'utf8');
  } catch {
    return;
  }
}

/**
 * In-memory review domain, with no provider calls, I/O, or process-global state.
 * All assessments are proposals; coverage never implies source support or human
 * approval. Every changed revision invalidates whole-project coverage, even if
 * a suggested citation is the only edit. Older findings remain stale history.
 */
export function createCitationReview(
  initial: Draft,
  options: ReviewOptions,
): CitationReview {
  const checkedLimits = limitsSchema.safeParse({
    ...defaults,
    ...options.limits,
  });
  if (
    !checkedLimits.success ||
    !/^[A-Za-z0-9._:-]{1,128}$/u.test(options.reviewId)
  )
    throw new Error('INVALID_REVIEW_OPTIONS');
  const reviewId = options.reviewId;
  const limits = checkedLimits.data;
  let draft = snapshot(initial);
  const selection = options.selection ? copy(options.selection) : undefined;
  let prepared = prepareCitationParagraphs(
    draft,
    limits.maxParagraphs,
    selection,
  );
  let generation = 0;
  let sequence = 0;
  let pending: ReviewBatch | undefined;
  const consumed = new Set<string>();
  const assessed = new Set<string>();
  let findings: AttributedFinding[] = [];
  let staleFindings: AttributedFinding[] = [];
  let historyTruncated = false;

  function summary(): ReviewSummary {
    const limitations = [...prepared.limitations];
    if (historyTruncated) limitations.push('history-truncated');
    const remaining = prepared.totalParagraphs - assessed.size;
    return copy({
      revision: prepared.revision,
      ...(prepared.selectedCoverage
        ? { selectedCoverage: prepared.selectedCoverage }
        : {}),
      coverage: {
        status:
          remaining === 0 && prepared.limitations.length === 0
            ? 'complete'
            : 'partial',
        assessed: assessed.size,
        total: prepared.totalParagraphs,
        remaining,
      },
      paragraphTraversal: {
        maxPreparedParagraphs: limits.maxParagraphs,
        prepared: prepared.paragraphs.length,
        remainingReachable: prepared.paragraphs.length - assessed.size,
        unreachable: prepared.totalParagraphs - prepared.paragraphs.length,
        pendingAssessment: pending?.paragraphs.length ?? 0,
      },
      findings,
      unresolvedFindings: findings.filter((f) => f.status !== 'rejected'),
      staleFindings,
      limitations,
    });
  }

  function nextBatch(
    request: { maxParagraphs?: number; maxBytes?: number } = {},
  ): ReviewResult<ReviewBatch | null> {
    const checked = z
      .strictObject({
        maxParagraphs: z.int().min(1).max(limits.maxBatchParagraphs).optional(),
        maxBytes: z.int().min(1).max(limits.maxBatchBytes).optional(),
      })
      .safeParse(request);
    if (!checked.success) return fail('invalid-limits');
    const maxParagraphs =
      checked.data.maxParagraphs ?? limits.maxBatchParagraphs;
    const maxBytes = checked.data.maxBytes ?? limits.maxBatchBytes;
    // Retrying never mints a new batch or hides unassessed paragraphs.
    if (pending) {
      if (
        pending.paragraphs.length > maxParagraphs ||
        bytes(pending)! > maxBytes
      )
        return fail('batch-too-small');
      return { ok: true, value: copy(pending) };
    }
    const batch: ReviewBatch = {
      id: fingerprint([reviewId, prepared.revision, generation, sequence]),
      revision: prepared.revision,
      instructions: citationGapInstructions,
      paragraphs: [],
      ...(options.limits?.maxBatchBytes === undefined
        ? {}
        : { byteLimited: false }),
    };
    for (const paragraph of prepared.paragraphs) {
      if (assessed.has(paragraph.id)) continue;
      batch.paragraphs.push({
        id: paragraph.id,
        file: paragraph.file,
        start: paragraph.start,
        end: paragraph.end,
        text: paragraph.text,
        citationKeys: paragraph.citationKeys,
        context: paragraph.context,
      });
      if (bytes(batch)! > maxBytes) {
        batch.paragraphs.pop();
        if (batch.paragraphs.length === 0) return fail('batch-too-small');
        if (batch.byteLimited !== undefined) batch.byteLimited = true;
        break;
      }
      if (batch.paragraphs.length >= maxParagraphs) break;
    }
    if (!batch.paragraphs.length) return { ok: true, value: null };
    sequence++;
    pending = copy(batch);
    return { ok: true, value: copy(batch) };
  }

  function recordAssessment(input: unknown): ReviewResult<ReviewSummary> {
    const size = bytes(input);
    if (size === undefined) return fail('invalid-assessment');
    if (size > limits.maxAssessmentBytes) return fail('assessment-too-large');
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) return fail('invalid-assessment');
    const value = parsed.data;
    if (value.revision !== prepared.revision) return fail('stale-revision');
    if (consumed.has(value.batchId)) return fail('replayed-batch');
    if (!pending || pending.id !== value.batchId) return fail('unknown-batch');
    const wanted = new Set(pending.paragraphs.map((p) => p.id));
    const supplied = new Set(value.paragraphs.map((p) => p.paragraphId));
    if (
      value.paragraphs.length !== wanted.size ||
      supplied.size !== wanted.size ||
      [...supplied].some((id) => !wanted.has(id))
    )
      return fail('paragraph-mismatch');
    const additions: AttributedFinding[] = [];
    const seen = new Set<string>();
    for (const assessment of value.paragraphs) {
      const paragraph = prepared.paragraphs.find(
        (p) => p.id === assessment.paragraphId,
      )!;
      const located = bindParagraphFindings(
        draft,
        paragraph,
        assessment.findings,
        prepared.revision,
      );
      if (!located) return fail('unbound-claim');
      for (const gap of located) {
        if (seen.has(gap.id)) return fail('duplicate-finding');
        seen.add(gap.id);
        additions.push({
          gap,
          attribution: value.attribution,
          batchId: value.batchId,
          status: 'proposed',
        });
      }
    }
    // Commit only after the whole batch validates.
    findings.push(...additions);
    for (const id of wanted) assessed.add(id);
    consumed.add(value.batchId);
    pending = undefined;
    return { ok: true, value: summary() };
  }

  const human: HumanDecisionAccess = {
    record(input) {
      const size = bytes(input);
      if (size === undefined || size > 1000) return fail('invalid-decision');
      const parsed = decisionSchema.safeParse(input);
      if (!parsed.success) return fail('invalid-decision');
      const value = parsed.data;
      if (value.revision !== prepared.revision) return fail('stale-revision');
      const finding = findings.find((f) => f.gap.id === value.findingId);
      if (!finding) return fail('unknown-finding');
      if (finding.batchId !== value.batchId) return fail('stale-decision');
      finding.decision = { actor: value.actor, decision: value.decision };
      finding.status = value.decision === 'confirm' ? 'confirmed' : 'rejected';
      return { ok: true, value: summary() };
    },
  };
  options.attachHumanDecisions?.(human);

  return {
    nextBatch,
    recordAssessment,
    summary,
    updateDraft(next) {
      const replacement = snapshot(next);
      if (draftRevision(replacement) === prepared.revision) return summary();
      if (selection) throw new Error('SCOPED_REVIEW_REQUIRES_FRESH_RUN');
      staleFindings.push(...findings);
      if (staleFindings.length > limits.maxHistoryFindings) {
        staleFindings = staleFindings.slice(-limits.maxHistoryFindings);
        historyTruncated = true;
      }
      findings = [];
      draft = replacement;
      prepared = prepareCitationParagraphs(draft, limits.maxParagraphs);
      assessed.clear();
      consumed.clear();
      pending = undefined;
      generation++;
      sequence = 0;
      return summary();
    },
    scan() {
      const current = summary();
      const paragraphs = prepared.paragraphs.filter((p) => assessed.has(p.id));
      return copy({
        revision: current.revision,
        status: current.coverage.status,
        findings: current.unresolvedFindings.map((f) => f.gap),
        inspectedFiles: [...new Set(paragraphs.map((p) => p.file))],
        assessed: paragraphs.map((p) => ({
          file: p.file,
          start: p.start,
          end: p.end,
          text: p.text,
          citationKeys: p.citationKeys,
        })),
        limitations: current.limitations,
      });
    },
  };
}
