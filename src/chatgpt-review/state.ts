import { z } from 'zod';
import { createHash } from 'node:crypto';
import { exactPassageSchema, reviewFindingSchema } from './contracts.js';
import type { PreparedDocument } from './preparation.js';
import { CHAT_PREPARATION_VERSION } from './preparation.js';
import type {
  ReviewListProject,
  ReviewListSnapshot,
} from './review-list-contracts.js';
import {
  publicationReceiptSchema,
  existingBibliographyBindingSchema,
  publicationRecordMatches,
} from '../references/audit/bibliography-binding.js';

const hash = z.string().regex(/^[a-f0-9]{64}$/u);
const citationEditSchema = z.strictObject({
  file: z.string().max(240),
  start: z.int().nonnegative(),
  end: z.int().nonnegative(),
  before: z.string().max(64000),
  after: z.string().max(64000),
});
const record = z.strictObject({
  title: z.string(),
  authors: z.array(z.string()),
  year: z.number().nullable(),
  venue: z.string().nullable(),
  type: z.string(),
  doi: z.string().nullable(),
  arxivId: z.string().nullable(),
  source: z.string(),
  sourceUrl: z.string(),
  retrievedAt: z.string(),
  abstract: z.string().nullable().optional(),
  version: z.number().optional(),
});
const unit = z.strictObject({
  id: hash,
  text: z.string().max(64000),
  eligibilityText: z.string().max(64000).optional(),
  passage: exactPassageSchema,
  start: z.int().nonnegative(),
  end: z.int().nonnegative(),
  file: z.string().optional(),
  citationKeys: z.array(z.string()),
  citationSpans: z.array(
    z.strictObject({
      start: z.int().nonnegative(),
      end: z.int().nonnegative(),
    }),
  ),
});
const source = z
  .strictObject({
    id: z.string(),
    title: z.string(),
    work: z.string(),
    text: z.string().max(120000),
    locator: exactPassageSchema.shape.locator,
    access: z.enum(['fulltext-window', 'abstract']),
    record: record.optional(),
    identityOrigin: z.enum(['supplied', 'retrieved', 'host-supplied']),
    limitations: z.array(z.string()),
    publication: publicationReceiptSchema.optional(),
    bibliographyBinding: existingBibliographyBindingSchema.optional(),
    upload: z
      .strictObject({
        paperId: z.uuid(),
        rawHash: hash,
        uploadedAt: z.iso.datetime(),
        extractorVersion: z.string(),
        extractorConfigHash: hash,
        physicalPage: z.int().positive(),
      })
      .optional(),
  })
  .superRefine((value, context) => {
    const publication = value.publication;
    const binding = value.bibliographyBinding;
    if (
      (binding &&
        (!publication ||
          binding.publicationUrl !== publication.publicationUrl ||
          binding.rawPdfSha256 !== publication.rawPdfSha256)) ||
      (publication &&
        (!value.record ||
          !publicationRecordMatches(value.record, publication) ||
          value.identityOrigin !== 'retrieved' ||
          value.access !== 'fulltext-window' ||
          value.locator.kind !== 'pdf' ||
          value.locator.physicalPage !== publication.physicalPage ||
          createHash('sha256').update(value.text).digest('hex') !==
            publication.pageTextSha256))
    )
      context.addIssue({
        code: 'custom',
        message:
          'Publication source receipt does not match saved source text and provenance.',
      });
  });
export const chatStateSchema = z.strictObject({
  schemaVersion: z.literal('rai-chat-review-state@1'),
  handle: z.string().regex(/^[a-f0-9]{48}$/u),
  ownerId: z.uuid(),
  projectId: z.uuid(),
  snapshotId: z.uuid(),
  rawHash: hash,
  derivedHash: hash,
  sourceGeneration: z.int().nonnegative(),
  version: z.int().nonnegative(),
  savedAt: z.iso.datetime(),
  document: z.strictObject({
    preparationVersion: z.literal('rai-chat-preparation@2').optional(),
    name: z.string(),
    format: z.enum(['pdf', 'latex']),
    revision: hash,
    units: z.array(unit).max(1000),
    totalUnits: z.int().nonnegative(),
    limitations: z.array(z.string()).max(100),
    draft: z
      .strictObject({
        sources: z.record(z.string(), z.string()),
        root: z.string().optional(),
      })
      .optional(),
    sources: z.array(source).max(40),
  }),
  origin: z
    .strictObject({
      repository: z.string().max(2000),
      commit: z.string().regex(/^[a-f0-9]{40}$/u),
      scope: z.enum(['repository-archive', 'selected-files']).optional(),
      limitations: z.array(z.string().min(1).max(4000)).max(10).optional(),
    })
    .optional(),
  assessed: z.array(hash).max(1000),
  findings: z
    .array(
      z.strictObject({
        view: reviewFindingSchema,
        unitId: hash,
        start: z.int().nonnegative(),
        end: z.int().nonnegative(),
        ambiguous: z.boolean(),
        edits: z.array(citationEditSchema).max(20),
        proposalRevisions: z.int().min(0).max(2),
        question: z.string().max(1000).optional(),
        stopReason: z.string().max(100).optional(),
      }),
    )
    .max(200),
  receipts: z
    .array(
      z.strictObject({
        id: hash,
        sourceId: z.string(),
        start: z.int().nonnegative(),
        end: z.int().nonnegative(),
        passage: exactPassageSchema,
      }),
    )
    .max(60),
  sourceReads: z.int().nonnegative().max(80),
  recordedBatches: z.array(z.strictObject({ id: hash, hash })).max(1000),
  decisions: z
    .array(z.strictObject({ key: z.string().max(128), hash }))
    .max(400),
});
export type ChatReviewState = Omit<
  z.infer<typeof chatStateSchema>,
  'document'
> & { document: PreparedDocument };
/** Persisted JSON cannot contain explicit undefined values; optional native DTO fields stay absent. */
export function parseChatState(raw: unknown): ChatReviewState {
  return chatStateSchema.parse(raw) as ChatReviewState;
}
export interface ChatReviewStore {
  create(state: ChatReviewState, signal: AbortSignal): Promise<void>;
  list(
    ownerId: string,
    projectId: string,
    signal: AbortSignal,
  ): Promise<ReviewListSnapshot | undefined>;
  load(
    ownerId: string,
    handle: string,
    signal: AbortSignal,
  ): Promise<ChatReviewState | undefined>;
  /** Atomically recheck owner/current source and compare stored version before writing. */
  save(
    state: ChatReviewState,
    expectedVersion: number,
    signal: AbortSignal,
  ): Promise<void>;
}

/** Deterministic test/development store. Production composition must supply the PostgreSQL store. */
export function createMemoryChatReviewStore(
  readProject?: (
    ownerId: string,
    projectId: string,
    signal: AbortSignal,
  ) => Promise<
    | {
        project: ReviewListProject;
        source?: { rawHash: string; derivedHash: string };
      }
    | undefined
  >,
): ChatReviewStore {
  const rows = new Map<string, ChatReviewState>();
  return {
    async list(owner, projectId, signal) {
      signal.throwIfAborted();
      const access = await readProject?.(owner, projectId, signal);
      signal.throwIfAborted();
      if (!access || access.project.id !== projectId) return undefined;
      const { project, source } = access;
      return {
        project,
        reviews: [...rows.values()]
          .filter((s) => s.ownerId === owner && s.projectId === projectId)
          .map((s) => ({
            handle: s.handle,
            version: s.version,
            savedAt: s.savedAt,
            manuscript: { name: s.document.name, format: s.document.format },
            sourceStatus:
              s.snapshotId === project.activeSnapshotId &&
              s.sourceGeneration === project.sourceGeneration &&
              s.rawHash === source?.rawHash &&
              s.derivedHash === source.derivedHash &&
              s.document.preparationVersion === CHAT_PREPARATION_VERSION
                ? ('current' as const)
                : ('stale' as const),
          })),
      };
    },
    async create(state, signal) {
      signal.throwIfAborted();
      if (rows.has(state.handle)) throw Error('REVIEW_STORAGE_CONFLICT');
      rows.set(state.handle, structuredClone(parseChatState(state)));
    },
    async load(owner, handle, signal) {
      signal.throwIfAborted();
      const s = rows.get(handle);
      return s?.ownerId === owner ? structuredClone(s) : undefined;
    },
    async save(state, version, signal) {
      signal.throwIfAborted();
      const s = rows.get(state.handle);
      if (!s || s.ownerId !== state.ownerId || s.version !== version) {
        const { ChatReviewError } = await import('./workflow-contracts.js');
        throw new ChatReviewError('REVIEW_VERSION_CONFLICT');
      }
      rows.set(state.handle, structuredClone(parseChatState(state)));
    },
  };
}
