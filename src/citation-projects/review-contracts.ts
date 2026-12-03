import { z } from 'zod';
import { projectIdSchema } from './contracts.js';
import {
  paragraphAssessmentSchema,
  paragraphSelectionSchema,
} from '../references/audit/scan.js';
import { anchoredSupportAnswerSchema } from '../references/support/quote-anchors.js';
import {
  citedContextInput,
  sourceAccessInput,
  citedInspectInput,
  citedAssessmentInput,
  citedReportInput,
} from '../review-ui/source-review.js';
import {
  evidenceInput,
  corpusSearchInput,
  publicDiscoveryEvidenceInput,
  selectedEvidenceInput,
  selectedSourceWindowInput,
  evidenceAssessmentInput,
  previewInput,
  decisionInput,
  ReviewTransportError,
} from '../review-ui/contracts.js';

export const ownedReviewOpenInput = z.strictObject({
  projectId: projectIdSchema,
  snapshotId: projectIdSchema,
  sourceGeneration: z.int().nonnegative().optional(),
  selection: paragraphSelectionSchema.optional(),
});
export const ownedReviewRefInput = z.strictObject({
  reviewId: z.string().regex(/^[a-f0-9]{32}$/),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
});
export const ownedCitedContextInput = citedContextInput
  .omit({ sessionId: true })
  .extend(ownedReviewRefInput.shape);
export const ownedSourceAccessInput = sourceAccessInput
  .omit({ sessionId: true })
  .extend(ownedReviewRefInput.shape);
export const ownedCitedInspectInput = citedInspectInput
  .omit({ sessionId: true })
  .extend(ownedReviewRefInput.shape);
export const ownedCitedAssessmentInput = citedAssessmentInput
  .omit({ sessionId: true })
  .extend(ownedReviewRefInput.shape);
export const ownedCitedReportInput = citedReportInput
  .omit({ sessionId: true })
  .extend(ownedReviewRefInput.shape);
export const ownedReviewBatchInput = ownedReviewRefInput.extend({
  maxParagraphs: z.int().min(1).max(10).default(4),
  maxBytes: z.int().min(1).max(24000).default(12000),
});
export const ownedReviewAssessmentInput = ownedReviewRefInput.extend({
  assessment: z.strictObject({
    batchId: z.string().regex(/^[a-f0-9]{64}$/),
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    attribution: z.strictObject({
      host: z.string().trim().min(1).max(120),
      model: z.string().trim().min(1).max(120),
    }),
    paragraphs: z
      .array(
        z.strictObject({
          paragraphId: z.string().regex(/^[a-f0-9]{64}$/),
          findings: paragraphAssessmentSchema.shape.findings,
        }),
      )
      .max(20),
  }),
});
export const ownedReviewPageInput = ownedReviewRefInput.extend({
  section: z
    .enum(['findings', 'warnings', 'evidence', 'previews', 'decisions'])
    .default('findings'),
  offset: z.int().nonnegative().default(0),
  maxBytes: z.int().min(2000).max(128000).default(12000),
});
export const ownedReviewEvidenceInput = evidenceInput
  .omit({ sessionId: true })
  .extend(ownedReviewRefInput.shape);
export const ownedSuppliedReviewEvidenceInput = ownedReviewEvidenceInput.extend(
  {
    input: z.union([
      selectedSourceWindowInput,
      corpusSearchInput,
      publicDiscoveryEvidenceInput,
      selectedEvidenceInput,
    ]),
  },
);
export const ownedReviewEvidenceAssessmentInput = evidenceAssessmentInput
  .omit({ sessionId: true })
  .extend({
    ...ownedReviewRefInput.shape,
    assessment: z.strictObject({
      attribution: z.strictObject({
        host: z.string().trim().min(1).max(120),
        model: z.string().trim().min(1).max(120),
      }),
      answer: anchoredSupportAnswerSchema,
    }),
  });
export const ownedReviewPreviewInput = previewInput
  .omit({ sessionId: true })
  .extend(ownedReviewRefInput.shape);
/** Browser-session route only. Never register as an MCP tool. */
export const ownedReviewDecisionInput = decisionInput
  .omit({ sessionId: true })
  .extend(ownedReviewRefInput.shape);
export const ownedReviewOperatorPageInput = ownedReviewRefInput.extend({
  offset: z.int().nonnegative().default(0),
  maxBytes: z.int().min(4000).max(128000).default(64000),
});
export const ownedReviewOperatorEvidenceInput = ownedReviewRefInput.extend({
  claimId: z.string().regex(/^[a-f0-9]{64}$/),
  offset: z.int().nonnegative().default(0),
  maxBytes: z.int().min(4000).max(128000).default(24000),
});
export const ownedReviewErrorCodes = [
  'INVALID_INPUT',
  'CANCELLED',
  'OWNED_REVIEW_NOT_FOUND',
  'OWNED_REVIEW_STALE',
  'OWNED_REVIEW_LIMIT',
  'OWNED_REVIEW_BUSY',
  'OWNED_REVIEW_UNAVAILABLE',
  'REVIEW_FORMAT_UNSUPPORTED',
  'SOURCE_REVIEW_UNAVAILABLE',
  'SOURCE_ROOT_MISMATCH',
  'REVIEW_SOURCE_BUNDLE_INVALID',
  'REVIEW_SELECTION_INVALID',
  'REVIEW_NO_ACCEPTED_EDITS',
  'REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE',
  'REVIEW_PAGE_TOO_SMALL',
  'REVIEW_CAPABILITY_UNAVAILABLE',
  'REVIEW_EVIDENCE_TOO_LARGE',
  'REVIEW_STORAGE_UNAVAILABLE',
  'REVIEW_STORAGE_LIMIT',
  'REVIEW_STORAGE_SUPERSEDED',
  'REVIEW_QUOTE_NOT_UNIQUE',
] as const;
export class OwnedReviewError extends Error {
  constructor(readonly code: (typeof ownedReviewErrorCodes)[number]) {
    super(code);
  }
}
const coreCodes = new Set([
  'SOURCE_SCOPE_CHANGED',
  'CITED_CONTEXT_TOO_LARGE',
  'CITED_REPORT_TOO_LARGE',
  'SOURCE_SELECTION_LIMIT',
  'SOURCE_SELECTION_CONFLICT',
  'INVALID_SOURCE_SELECTION',
  'TEXT_ANCHOR_NOT_UNIQUE',
  'INVALID_SOURCE_QUERY',
  'SOURCE_WORK_NOT_FOUND',
  'SOURCE_NOT_FOUND',
  'INVALID_SOURCE_READ',
  'SOURCE_READ_TOO_SMALL',
  'invalid-limits',
  'batch-too-small',
  'invalid-assessment',
  'assessment-too-large',
  'stale-revision',
  'unknown-batch',
  'replayed-batch',
  'paragraph-mismatch',
  'unbound-claim',
  'duplicate-finding',
  'INVALID_INPUT',
  'CLAIM_NOT_FOUND',
  'EVIDENCE_NOT_FOUND',
  'EVIDENCE_NOT_CONFIGURED',
  'SESSION_BUSY',
  'EVIDENCE_LIMIT',
  'INVALID_EVIDENCE',
  'EVIDENCE_ID_CONFLICT',
  'EVIDENCE_ALREADY_REVIEWED',
  'TEMPLATE_NOT_CONFIGURED',
  'PREVIOUSLY_REJECTED',
  'PREVIEW_LIMIT',
  'STALE_REVISION',
  'STALE_PROPOSAL',
  'DECISION_LIMIT',
  'DECISION_ALREADY_RECORDED',
  'PREVIEW_NOT_FOUND',
  'CLAIM_ALREADY_ACCEPTED',
  'EDIT_CONFLICT',
]);
export function safeOwnedReviewError(error: unknown): string {
  return error instanceof OwnedReviewError
    ? error.code
    : error instanceof ReviewTransportError && coreCodes.has(error.code)
      ? error.code
      : 'OWNED_REVIEW_UNAVAILABLE';
}
export function parseOwnedReview<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new OwnedReviewError('INVALID_INPUT');
  return parsed.data;
}
