import { z } from 'zod';
import { sourceSchema } from '../project-profile/contracts.js';

export const digestSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const memoryFieldSchema = z.enum([
  'aims',
  'methods',
  'keywords',
  'context',
]);
export const proposalStateSchema = z.enum([
  'proposed',
  'accepted',
  'rejected',
  'superseded',
  'conflicting',
]);
/** Obtained from a server-side selected-source adapter, never a submitted browser document. */
export const selectedDocumentSchema = z.strictObject({
  id: z.uuid(),
  ownerId: z.uuid(),
  projectId: z.uuid(),
  connectionId: z.uuid().nullable(),
  selectionId: z.uuid(),
  revision: z.string().min(1).max(128),
  epoch: z.number().int().nonnegative(),
  contentHash: digestSchema,
  observedAt: z.iso.datetime(),
  modifiedAt: z.iso.datetime().optional(),
  mediaType: z.enum(['text/plain', 'text/markdown', 'text/x-tex']),
  content: z.string().max(131072),
  selected: z.boolean(),
  available: z.boolean(),
});
export type SelectedDocument = z.infer<typeof selectedDocumentSchema>;
export const proposalSchema = z.strictObject({
  id: z.uuid(),
  ownerId: z.uuid(),
  projectId: z.uuid(),
  documentId: z.uuid(),
  sourceRevision: z.string().min(1).max(128),
  sourceEpoch: z.number().int().nonnegative(),
  contentHash: digestSchema,
  fingerprint: digestSchema,
  field: memoryFieldSchema,
  text: z.string().min(1).max(4000),
  classification: z.enum(['source', 'inference']),
  source: sourceSchema,
  extractorVersion: z.literal('structured-text@1'),
  modelVersion: z.null(),
  expectedProjectVersion: z.number().int().positive(),
  state: proposalStateSchema,
  createdAt: z.iso.datetime(),
  reviewedAt: z.iso.datetime().nullable(),
});
export type FactProposal = z.infer<typeof proposalSchema>;
export const ingestSchema = z.strictObject({
  projectId: z.uuid(),
  documentId: z.uuid(),
  expectedProjectVersion: z.number().int().positive(),
});
export const reviewSchema = z.strictObject({
  projectId: z.uuid(),
  proposalId: z.uuid(),
  decisionId: z.uuid(),
  expectedProjectVersion: z.number().int().positive(),
  decision: z.enum(['accept', 'reject']),
  replaces: z
    .array(z.uuid())
    .min(1)
    .max(50)
    .refine((ids) => new Set(ids).size === ids.length)
    .optional(),
});
export type ReviewInput = z.infer<typeof reviewSchema>;
export const reviewResultSchema = z.strictObject({
  proposalId: z.uuid(),
  decisionId: z.uuid(),
  state: z.enum(['accepted', 'rejected']),
  projectVersion: z.number().int().positive(),
});
export type ReviewResult = z.infer<typeof reviewResultSchema>;
export interface StoredDecision {
  readonly requestHash: string;
  readonly result: ReviewResult;
}
export class MemoryError extends Error {
  constructor(
    readonly code:
      | 'NOT_FOUND'
      | 'SOURCE_UNAVAILABLE'
      | 'VERSION_CONFLICT'
      | 'REVIEW_CONFLICT'
      | 'INVALID_INPUT'
      | 'CANCELLED'
      | 'STORAGE_UNAVAILABLE'
      | 'REVIEW_REQUIRED',
  ) {
    super(code);
    this.name = 'MemoryError';
  }
}
export function parseMemory<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new MemoryError('INVALID_INPUT');
  return result.data;
}
