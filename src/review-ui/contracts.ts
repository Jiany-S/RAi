import { z } from 'zod';

export const reviewId = z.string().regex(/^[a-f0-9]{32}$/);
export const revisionId = z.string().regex(/^[a-f0-9]{64}$/);
const sourcePath = z
  .string()
  .min(1)
  .max(240)
  .refine(
    (path) =>
      !path.includes('\\') &&
      !path.startsWith('/') &&
      !path.includes(':') &&
      path
        .split('/')
        .every((part) => part !== '.' && part !== '..' && part.length > 0) &&
      /\.(?:tex|bib)$/i.test(path) &&
      !/[\x00-\x1f]/.test(path),
  );

/** The authenticated host may prepare a larger, reachable-only source map. */
export const HOSTED_MAX_SOURCE_FILES = 64;
/** Source names are virtual paths. This adapter never reads a supplied path or URL. */
const sourceDraftInput = (maxFiles: number) =>
  z
    .strictObject({
      sources: z
        .record(sourcePath, z.string().max(1_000_000))
        .refine((sources) => {
          const entries = Object.entries(sources);
          return (
            entries.length > 0 &&
            entries.length <= maxFiles &&
            entries.reduce(
              (bytes, [path, text]) => bytes + Buffer.byteLength(path + text),
              0,
            ) <= 1_000_000
          );
        }),
      root: sourcePath.optional(),
    })
    .refine(
      (draft) =>
        draft.root === undefined || Object.hasOwn(draft.sources, draft.root),
    );
export const draftInput = sourceDraftInput(40);
export const hostedDraftInput = sourceDraftInput(HOSTED_MAX_SOURCE_FILES);

export const sessionInput = z.strictObject({
  sessionId: reviewId,
  revision: revisionId,
});
export const reportInput = z.strictObject({
  sessionId: reviewId,
  revision: revisionId.optional(),
});
export const fileActionInput = sessionInput.extend({
  generation: reviewId,
  file: sourcePath,
  name: sourcePath.optional(),
});
export const nextBatchInput = sessionInput.extend({
  maxParagraphs: z.number().int().min(1).max(20).optional(),
  maxBytes: z.number().int().min(1).max(48_000).optional(),
});
export const claimInput = sessionInput.extend({ claimId: revisionId });
export const assessmentInput = sessionInput.extend({ assessment: z.unknown() });
export const evidenceInput = claimInput.extend({ input: z.unknown() });
export const corpusSearchInput = z.strictObject({
  searchTerms: z.string().trim().min(1).max(240).optional(),
});
export const selectedSourceWindowInput = z.strictObject({
  selectionId: revisionId,
});
export const selectedEvidenceInput = z.strictObject({
  candidateId: revisionId,
});
export const publicDiscoveryEvidenceInput = z.strictObject({
  discoveryOnly: z.literal(true),
  searchTerms: corpusSearchInput.shape.searchTerms.unwrap(),
});
export const evidenceAssessmentInput = claimInput.extend({
  evidenceId: revisionId,
  assessment: z.unknown(),
});
export const previewInput = claimInput.extend({
  evidenceId: revisionId,
  templateId: z.string().min(1).max(160),
});
export const decisionInput = claimInput.extend({
  generation: reviewId,
  action: z.enum(['accept', 'reject']),
  evidenceId: revisionId,
  previewId: revisionId.optional(),
});
export const editInput = sessionInput.extend({
  generation: reviewId,
  draft: draftInput,
});
export const applyInput = sessionInput.extend({ generation: reviewId });

export class ReviewTransportError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new ReviewTransportError('INVALID_INPUT');
  return result.data;
}
