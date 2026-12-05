import { z } from 'zod';

/** UI data only. Authorization capabilities are delivered separately in tool-result _meta. */
export const exactPassageSchema = z.strictObject({
  text: z.string().max(64000),
  before: z.string().max(16000).optional(),
  after: z.string().max(16000).optional(),
  locator: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('pdf'),
      filename: z.string().max(255),
      physicalPage: z.int().positive(),
    }),
    z.strictObject({
      kind: z.literal('tex'),
      file: z.string().max(240),
      startLine: z.int().positive(),
      endLine: z.int().positive(),
    }),
    z.strictObject({
      kind: z.literal('web'),
      url: z.url().max(8192),
      label: z.string().max(1000),
    }),
  ]),
  receipt: z.string().min(1).max(1024),
});
export type ExactPassage = z.infer<typeof exactPassageSchema>;
export const reviewDecisionSchema = z.enum([
  'pending',
  'accepted',
  'rejected',
  'unresolved',
]);
export type ReviewDecision = z.infer<typeof reviewDecisionSchema>;
export const reviewFindingSchema = z.strictObject({
  id: z.string().min(1).max(256),
  kind: z.string().max(160),
  reason: z.string().max(16000),
  /** A recorded evidence outcome is separate from support and researcher acceptance. */
  evidenceStatus: z
    .enum(['unchecked', 'reviewed', 'unavailable', 'budget-limited'])
    .optional(),
  manuscript: exactPassageSchema,
  evidence: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(256),
        title: z.string().max(2000),
        /** Exact saved public-source target, never a model-suggested URL. */
        sourceLink: z
          .strictObject({
            url: z.url().max(8192),
            label: z.string().min(1).max(200),
          })
          .optional(),
        identityOrigin: z.enum(['supplied', 'retrieved', 'host-supplied']),
        access: z.enum([
          'fulltext-window',
          'abstract',
          'metadata',
          'unavailable',
        ]),
        passage: exactPassageSchema.optional(),
        limitations: z.array(z.string().max(4000)).max(40),
      }),
    )
    .max(20),
  proposal: z
    .strictObject({
      id: z.string().min(1).max(256),
      before: z.string().max(64000),
      after: z.string().max(64000),
      edits: z
        .array(
          z.strictObject({
            file: z.string().max(240),
            before: z.string().max(64000),
            after: z.string().max(64000),
          }),
        )
        .max(20)
        .optional(),
      canAccept: z.boolean(),
      blockedReason: z.string().max(4000).optional(),
    })
    .nullable(),
  decision: reviewDecisionSchema,
});
export type ReviewFinding = z.infer<typeof reviewFindingSchema>;
export const reviewPanelSchema = z.strictObject({
  schemaVersion: z.literal('rai-review-panel@1'),
  ref: z.strictObject({
    handle: z.string().min(1).max(256),
    version: z.int().nonnegative(),
  }),
  state: z.enum([
    'preparing',
    'reviewing',
    'ready',
    'partial',
    'needs-input',
    'stale',
    'failed',
  ]),
  manuscript: z.strictObject({
    name: z.string().max(1000),
    format: z.enum(['pdf', 'latex']),
    origin: z
      .strictObject({
        repository: z.string().max(2000),
        commit: z.string().regex(/^[a-f0-9]{40}$/),
        scope: z.enum(['repository-archive', 'selected-files']).optional(),
        limitations: z.array(z.string().min(1).max(4000)).max(10).optional(),
      })
      .optional(),
  }),
  progress: z.strictObject({
    assessed: z.int().nonnegative(),
    total: z.int().nonnegative(),
    /** Exact prepared scope; absent only in older panel payloads. */
    prepared: z.int().nonnegative().optional(),
    unit: z.enum(['pages', 'paragraphs', 'text units']),
  }),
  saved: z.strictObject({
    state: z.enum(['saving', 'saved', 'failed']),
    at: z.string().optional(),
  }),
  counts: z.strictObject({
    accepted: z.int().nonnegative(),
    rejected: z.int().nonnegative(),
    unresolved: z.int().nonnegative(),
    pending: z.int().nonnegative(),
  }),
  findings: z.array(reviewFindingSchema).max(200),
  nextCursor: z.string().max(1024).nullable(),
  limitations: z.array(z.string().max(4000)).max(100),
  exports: z
    .array(
      z.strictObject({
        kind: z.enum([
          'review-report',
          'accepted-source-zip',
          'corrected-project-zip',
        ]),
        label: z.string().max(200),
        available: z.boolean(),
        reason: z.string().max(4000).optional(),
      }),
    )
    .max(5),
});
export type ReviewPanel = z.infer<typeof reviewPanelSchema>;
export function uncheckedEvidenceFindings(panel: ReviewPanel) {
  return panel.findings.filter(
    (finding) =>
      finding.evidenceStatus === 'unchecked' && finding.decision === 'pending',
  );
}
export type ReviewExportKind = ReviewPanel['exports'][number]['kind'];
export interface ReviewExport {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
}
