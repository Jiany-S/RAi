import { z } from 'zod';
import type { Actor } from '../domain/context.js';
import type { ExtractedDocument } from './extract.js';

export const documentProviderSchema = z.enum([
  'google_drive',
  'overleaf',
  'manual_zip',
]);
export type DocumentProvider = z.infer<typeof documentProviderSchema>;
export const selectionSchema = z
  .strictObject({
    id: z.uuid(),
    documentId: z.uuid(),
    ownerId: z.uuid(),
    projectId: z.uuid(),
    connectionId: z.uuid().nullable(),
    provider: documentProviderSchema,
    providerItemId: z.string().min(1).max(512),
    epoch: z.number().int().nonnegative(),
    revision: z.number().int().positive(),
    enabled: z.boolean(),
  })
  .refine((value) =>
    value.provider === 'manual_zip'
      ? value.connectionId === null && value.epoch === 0
      : value.connectionId !== null && value.epoch > 0,
  );
export type DocumentSelection = z.infer<typeof selectionSchema>;
export const selectDocumentSchema = z
  .strictObject({
    projectId: z.uuid(),
    expectedProjectVersion: z.number().int().positive(),
    connectionId: z.uuid().nullable(),
    provider: documentProviderSchema,
    providerItemId: z.string().min(1).max(512),
    epoch: z.number().int().nonnegative(),
  })
  .refine((value) =>
    value.provider === 'manual_zip'
      ? value.connectionId === null && value.epoch === 0
      : value.connectionId !== null && value.epoch > 0,
  );
export type SelectDocument = z.infer<typeof selectDocumentSchema>;
export const listDocumentsSchema = z.strictObject({
  projectId: z.uuid(),
  limit: z.number().int().min(1).max(100).default(20),
  after: z.uuid().optional(),
});
export type ListDocuments = z.infer<typeof listDocumentsSchema>;
export interface DocumentPage {
  readonly selections: readonly DocumentSelection[];
  readonly nextCursor?: string;
}
export const sourceVersionSchema = z.strictObject({
  revision: z.string().min(1).max(128),
  observedAt: z.iso.datetime(),
  modifiedAt: z.iso.datetime().optional(),
  providerMediaType: z.string().min(1).max(256).optional(),
  providerPath: z.string().min(1).max(512).optional(),
  mode: z.enum(['live', 'manual', 'fixture']),
});
export type SourceVersion = z.infer<typeof sourceVersionSchema>;
export interface StoredDocument {
  readonly id: string;
  readonly ownerId: string;
  readonly projectId: string;
  readonly connectionId: string | null;
  readonly selectionId: string;
  readonly provider: DocumentProvider;
  readonly providerItemId: string;
  readonly revision: string;
  readonly epoch: number;
  readonly contentHash: string;
  readonly rawContentHash: string;
  readonly observedAt: string;
  readonly modifiedAt?: string;
  readonly mediaType: ExtractedDocument['mediaType'];
  readonly sourceMediaType: string;
  readonly content: string;
  readonly providerMediaType: string;
  readonly providerPath?: string;
  readonly extractorVersion: string;
  readonly locators: ExtractedDocument['locators'];
  readonly status: 'complete' | 'partial';
  readonly warnings: readonly string[];
  readonly mode: SourceVersion['mode'];
  readonly selected: boolean;
  readonly available: boolean;
}
export class DocumentError extends Error {
  constructor(
    readonly code:
      | 'INVALID_INPUT'
      | 'NOT_FOUND'
      | 'SOURCE_UNAVAILABLE'
      | 'AUTHORITY_CHANGED'
      | 'VERSION_CONFLICT'
      | 'REVISION_CONFLICT'
      | 'CANCELLED'
      | 'STORAGE_UNAVAILABLE'
      | 'PROVIDER_UNAVAILABLE'
      | 'UNSUPPORTED'
      | 'TIMED_OUT',
  ) {
    super(code);
    this.name = 'DocumentError';
  }
}
export function parseDocument<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new DocumentError('INVALID_INPUT');
  return parsed.data;
}
/** Owner is always taken from the trusted Actor. Credential values never enter this repository. */
export interface DocumentRepository {
  list(
    actor: Actor,
    input: ListDocuments,
    signal: AbortSignal,
  ): Promise<DocumentPage>;
  select(
    actor: Actor,
    input: SelectDocument,
    signal: AbortSignal,
  ): Promise<DocumentSelection>;
  loadSelection(
    actor: Actor,
    selectionId: string,
    signal: AbortSignal,
  ): Promise<DocumentSelection>;
  /** Metadata-only authority check for refreshing an active grant's expired token. */
  loadSelectionForRefresh(
    actor: Actor,
    selectionId: string,
    signal: AbortSignal,
  ): Promise<DocumentSelection>;
  /** Atomic authority check, immutable version write and checkpoint advancement. */
  commit(
    actor: Actor,
    expected: DocumentSelection,
    source: SourceVersion,
    extracted: ExtractedDocument,
    checkpoint: unknown,
    signal: AbortSignal,
  ): Promise<StoredDocument>;
  read(
    actor: Actor,
    selectionId: string,
    signal: AbortSignal,
  ): Promise<StoredDocument | undefined>;
  checkpoint(
    actor: Actor,
    selectionId: string,
    signal: AbortSignal,
  ): Promise<unknown>;
  setUnavailable(
    actor: Actor,
    expected: DocumentSelection,
    signal: AbortSignal,
  ): Promise<void>;
  /** Confirmed Drive extraction failure: hide older content and fence in-flight selections.
   * Retain checkpoints/history; token aging alone cannot block this hiding-only cleanup.
   */
  setExtractionUnavailable(
    actor: Actor,
    expected: DocumentSelection,
    failedRevision: string,
    signal: AbortSignal,
  ): Promise<void>;
  unselect(
    actor: Actor,
    selectionId: string,
    signal: AbortSignal,
  ): Promise<void>;
}
