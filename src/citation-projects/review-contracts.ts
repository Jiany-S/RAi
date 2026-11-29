import { z } from 'zod';
import { projectIdSchema } from './contracts.js';
import { paragraphAssessmentSchema } from '../references/audit/scan.js';

export const ownedReviewOpenInput = z.strictObject({
  projectId: projectIdSchema,
  snapshotId: projectIdSchema,
});
export const ownedReviewRefInput = z.strictObject({
  reviewId: z.string().regex(/^[a-f0-9]{32}$/),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
});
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
  section: z.enum(['findings', 'warnings']).default('findings'),
  offset: z.int().nonnegative().default(0),
  maxBytes: z.int().min(2000).max(24000).default(12000),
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
  'REVIEW_PAGE_TOO_SMALL',
] as const;
export class OwnedReviewError extends Error {
  constructor(readonly code: (typeof ownedReviewErrorCodes)[number]) {
    super(code);
  }
}
export function parseOwnedReview<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new OwnedReviewError('INVALID_INPUT');
  return parsed.data;
}
