import { createHash } from 'node:crypto';
import { z } from 'zod';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_PDF_EXTRACTED_BYTES = 128 * 1024;
// Reachable TeX/BibTeX sources already have a 1,000,000-byte preparation budget.
// Preserve that complete representation, including separators, without changing
// the separate PDF extraction or per-tool response budgets.
export const MAX_EXTRACTED_BYTES = 1024 * 1024;
export const PROCESSING_LEASE_MS = 60_000;
export const DEFAULT_CITATION_PROJECT_LIMITS = {
  maxProjects: 50,
  maxSnapshotsPerProject: 50,
  maxRetainedBytes: 100 * 1024 * 1024,
  maxImportsPerHour: 60,
  maxPendingImports: 10,
} as const;
export interface CitationProjectLimits {
  maxProjects: number;
  maxSnapshotsPerProject: number;
  maxRetainedBytes: number;
  maxImportsPerHour: number;
  maxPendingImports: number;
}
export const importStates = [
  'received',
  'processing',
  'ready',
  'partial',
  'blocked',
  'failed',
] as const;
export const importStateSchema = z.enum(importStates);
export type ImportState = z.infer<typeof importStateSchema>;
export const uploadMediaTypeSchema = z.enum([
  'application/pdf',
  'application/zip',
]);
export type UploadMediaType = z.infer<typeof uploadMediaTypeSchema>;
export const citationProjectErrorCodes = [
  'INVALID_INPUT',
  'UNAUTHORIZED',
  'NOT_FOUND',
  'VERSION_CONFLICT',
  'IDEMPOTENCY_CONFLICT',
  'QUOTA_EXCEEDED',
  'UPLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'CANCELLED',
  'STORAGE_UNAVAILABLE',
  'PROCESSING_CONFLICT',
  'TEXT_UNAVAILABLE',
] as const;
export type CitationProjectErrorCode =
  (typeof citationProjectErrorCodes)[number];
export class CitationProjectError extends Error {
  constructor(readonly code: CitationProjectErrorCode) {
    super(code);
    this.name = 'CitationProjectError';
  }
}

const hash = z.string().regex(/^[a-f0-9]{64}$/u);
const timestamp = z.iso.datetime();
const invalidUnicode =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u;
const title = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine(
    (value) => !/[\x00-\x1f\x7f]/u.test(value) && !invalidUnicode.test(value),
  );
export const projectIdSchema = z.uuid();
export const importIdSchema = z.uuid();
export const importInputSchema = z
  .strictObject({
    idempotencyKey: z
      .string()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z0-9._:-]+$/u),
    projectId: projectIdSchema.optional(),
    expectedVersion: z.int().positive().optional(),
    newProject: z.boolean().optional(),
    title: title.optional(),
    filename: z.string().trim().min(1).max(255).optional(),
    mediaType: z.string().trim().min(1).max(128).optional(),
  })
  .refine(
    (value) =>
      !(value.projectId && value.newProject) &&
      (!value.expectedVersion || !!value.projectId),
  );
export const listProjectsInputSchema = z.strictObject({
  limit: z.int().min(1).max(100).default(20),
  after: z.uuid().optional(),
});
export type ListProjectsInput = z.infer<typeof listProjectsInputSchema>;
export const renameProjectInputSchema = z.strictObject({
  projectId: projectIdSchema,
  expectedVersion: z.int().positive(),
  title,
});
export type RenameProjectInput = z.infer<typeof renameProjectInputSchema>;
export const deleteProjectInputSchema = z.strictObject({
  projectId: projectIdSchema,
  expectedVersion: z.int().positive(),
});
export type DeleteProjectInput = z.infer<typeof deleteProjectInputSchema>;

export const citationProjectSchema = z.strictObject({
  id: projectIdSchema,
  ownerId: z.uuid(),
  documentId: z.uuid(),
  title,
  version: z.int().positive(),
  activeSnapshotId: z.uuid().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type CitationProject = z.infer<typeof citationProjectSchema>;
const sourcePath = z
  .string()
  .min(1)
  .max(512)
  .refine(
    (value) =>
      !/[\\\x00-\x1f\x7f:]/u.test(value) &&
      !value.startsWith('/') &&
      value.split('/').every((part) => !!part && part !== '.' && part !== '..'),
  );
export const extractionBlockSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('page'),
    page: z.int().min(1).max(50),
    start: z.int().nonnegative(),
    end: z.int().positive(),
  }),
  z.strictObject({
    kind: z.literal('file'),
    path: sourcePath,
    start: z.int().nonnegative(),
    end: z.int().positive(),
  }),
]);
const extractionDataSchema = z.strictObject({
  rawHash: hash,
  extractorVersion: z.string().min(1).max(120),
  extractorConfigHash: hash,
  format: z.enum(['pdf', 'source_zip']),
  text: z.string().min(1).max(MAX_EXTRACTED_BYTES),
  blocks: z.array(extractionBlockSchema).min(1).max(256),
  limitations: z.array(z.string().min(1).max(160)).max(32),
  rootPath: sourcePath.optional(),
});
export type ExtractionData = z.infer<typeof extractionDataSchema>;
/** Bind layout, extractor configuration and original bytes as well as text. */
export function hashExtraction(value: ExtractionData): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        value.rawHash,
        value.extractorVersion,
        value.extractorConfigHash,
        value.format,
        value.text,
        value.blocks.map((block) =>
          block.kind === 'page'
            ? ['page', block.page, block.start, block.end]
            : ['file', block.path, block.start, block.end],
        ),
        value.limitations,
        value.rootPath ?? null,
      ]),
    )
    .digest('hex');
}
export const extractionPayloadSchema = extractionDataSchema
  .extend({ derivedHash: hash })
  .superRefine((value, context) => {
    if (
      Buffer.byteLength(value.text, 'utf8') >
        (value.format === 'pdf'
          ? MAX_PDF_EXTRACTED_BYTES
          : MAX_EXTRACTED_BYTES) ||
      !value.text.trim() ||
      value.text.includes('\0') ||
      invalidUnicode.test(value.text) ||
      value.derivedHash !== hashExtraction(value)
    )
      context.addIssue({
        code: 'custom',
        message: 'Invalid extraction payload',
      });
    let previous = 0;
    const pages = new Set<number>();
    for (const block of value.blocks) {
      if (
        block.start < previous ||
        block.end <= block.start ||
        block.end > value.text.length ||
        (value.format === 'pdf') !== (block.kind === 'page') ||
        value.text.slice(previous, block.start).trim()
      )
        context.addIssue({
          code: 'custom',
          message: 'Invalid extraction block',
        });
      if (block.kind === 'page') {
        if (pages.has(block.page))
          context.addIssue({
            code: 'custom',
            message: 'Duplicate physical page',
          });
        pages.add(block.page);
      }
      previous = block.end;
    }
    if (
      value.text.slice(previous).trim() ||
      (value.format === 'pdf' && value.rootPath !== undefined)
    )
      context.addIssue({
        code: 'custom',
        message: 'Unlocated extraction text',
      });
  });
export type ExtractionPayload = z.infer<typeof extractionPayloadSchema>;

export const processingErrorCodes = [
  'EXTRACTION_FAILED',
  'UNSUPPORTED_INPUT',
  'SCANNED_OR_EMPTY',
  'PDF_ENCRYPTED',
  'PDF_INVALID',
  'ZIP_INVALID',
  'ROOT_SELECTION_REQUIRED',
  'DEADLINE_EXCEEDED',
  'CANCELLED',
] as const;
export const processingOutcomeSchema = z.discriminatedUnion('state', [
  z
    .strictObject({
      state: z.literal('ready'),
      extraction: extractionPayloadSchema,
    })
    .refine((value) => value.extraction.limitations.length === 0),
  z
    .strictObject({
      state: z.literal('partial'),
      extraction: extractionPayloadSchema,
    })
    .refine((value) => value.extraction.limitations.length > 0),
  z.strictObject({
    state: z.literal('blocked'),
    errorCode: z.enum(processingErrorCodes),
    limitations: z.array(z.string().min(1).max(160)).max(32),
  }),
  z.strictObject({
    state: z.literal('failed'),
    errorCode: z.enum(processingErrorCodes),
    limitations: z.array(z.string().min(1).max(160)).max(32),
  }),
]);
export type ProcessingOutcome = z.infer<typeof processingOutcomeSchema>;
export const snapshotMetadataSchema = z.strictObject({
  id: z.uuid(),
  importId: importIdSchema,
  projectId: projectIdSchema,
  documentId: z.uuid(),
  role: z.literal('draft'),
  rawHash: hash,
  byteLength: z.int().min(1).max(MAX_UPLOAD_BYTES),
  mediaType: uploadMediaTypeSchema,
  filename: z.string().min(1).max(255),
  state: importStateSchema,
  createdAt: timestamp,
  derivedHash: hash.nullable(),
  extractorVersion: z.string().min(1).max(120).nullable(),
  limitations: z.array(z.string().min(1).max(160)).max(32),
});
export type SnapshotMetadata = z.infer<typeof snapshotMetadataSchema>;
export const documentSnapshotSchema = snapshotMetadataSchema
  .extend({
    extraction: extractionPayloadSchema.nullable(),
  })
  .superRefine((value, context) => {
    const extraction = value.extraction;
    if (
      (value.state === 'ready' || value.state === 'partial') !==
        (extraction !== null) ||
      (extraction &&
        (extraction.rawHash !== value.rawHash ||
          extraction.derivedHash !== value.derivedHash ||
          extraction.extractorVersion !== value.extractorVersion ||
          (value.mediaType === 'application/pdf') !==
            (extraction.format === 'pdf') ||
          JSON.stringify(value.limitations) !==
            JSON.stringify(extraction.limitations) ||
          (value.state === 'ready') !== (extraction.limitations.length === 0)))
    )
      context.addIssue({
        code: 'custom',
        message: 'Inconsistent snapshot representation',
      });
  });
export type DocumentSnapshot = z.infer<typeof documentSnapshotSchema>;
export const importReceiptSchema = z.strictObject({
  id: importIdSchema,
  projectId: projectIdSchema,
  documentId: z.uuid(),
  snapshotId: z.uuid(),
  state: importStateSchema,
  createdAt: timestamp,
  updatedAt: timestamp,
  errorCode: z.enum(processingErrorCodes).nullable(),
});
export type ImportReceipt = z.infer<typeof importReceiptSchema>;
export const projectDetailSchema = z.strictObject({
  project: citationProjectSchema,
  snapshots: z.array(snapshotMetadataSchema).max(50),
});
export type ProjectDetail = z.infer<typeof projectDetailSchema>;
export const projectPageSchema = z.strictObject({
  projects: z.array(citationProjectSchema).max(100),
  nextCursor: z.uuid().optional(),
});
export type ProjectPage = z.infer<typeof projectPageSchema>;
export const intakeResultSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.enum(['created', 'attached', 'reused']),
    project: citationProjectSchema,
    snapshot: snapshotMetadataSchema,
    receipt: importReceiptSchema,
  }),
  z.strictObject({
    status: z.literal('needs_target'),
    reason: z.enum(['multiple_exact_matches', 'target_required']),
    projects: z.array(citationProjectSchema).min(1).max(50),
  }),
]);
export type IntakeResult = z.infer<typeof intakeResultSchema>;
