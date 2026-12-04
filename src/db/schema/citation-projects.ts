import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import type { PgTableExtraConfigValue } from 'drizzle-orm/pg-core';
import { users } from './identity.js';
import type { ExtractionPayload } from '../../citation-projects/contracts.js';
import type { StoredReviewCheckpoint } from '../../citation-projects/review-journal.js';
import type {
  PaperIdentity,
  PaperProjection,
} from '../../citation-projects/supporting-papers.js';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (value) => value,
  fromDriver: (value) => Buffer.from(value),
});
const at = (name: string) =>
  timestamp(name, { withTimezone: true }).notNull().defaultNow();

/** One explicitly owned project and one logical draft document; no invented profile facts. */
export const citationProjects = pgTable(
  'citation_projects',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    documentId: uuid('document_id').notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    version: integer('version').notNull().default(1),
    sourceGeneration: integer('source_generation').notNull().default(0),
    activeSnapshotId: uuid('active_snapshot_id'),
    createdAt: at('created_at'),
    updatedAt: at('updated_at'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t): PgTableExtraConfigValue[] => [
    unique('citation_projects_owned_id').on(t.ownerId, t.id),
    unique('citation_projects_owned_document').on(
      t.ownerId,
      t.id,
      t.documentId,
    ),
    index('citation_projects_owner_page')
      .on(t.ownerId, t.id)
      .where(sql`${t.deletedAt} is null`),
    check(
      'citation_projects_bounds',
      sql`${t.version}>0 and length(btrim(${t.title})) between 1 and 200`,
    ),
    foreignKey({
      name: 'citation_projects_active_snapshot',
      columns: [t.ownerId, t.id, t.documentId, t.activeSnapshotId],
      foreignColumns: [
        citationDocumentSnapshots.ownerId,
        citationDocumentSnapshots.projectId,
        citationDocumentSnapshots.documentId,
        citationDocumentSnapshots.id,
      ],
    }),
  ],
);

/** Owned originals and immutable extraction receipts. Removal retires a source; it never reuses its authority. */
export const citationSupportingPapers = pgTable(
  'citation_supporting_papers',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    projectId: uuid('project_id').notNull(),
    filename: varchar('filename', { length: 255 }).notNull(),
    rawHash: varchar('raw_hash', { length: 64 }).notNull(),
    byteLength: integer('byte_length').notNull(),
    data: bytea('data'),
    identity: jsonb('identity').$type<PaperIdentity>().notNull(),
    projection: jsonb('projection').$type<PaperProjection>().notNull(),
    createdAt: at('created_at'),
    removedAt: timestamp('removed_at', { withTimezone: true }),
  },
  (t) => [
    foreignKey({
      columns: [t.ownerId, t.projectId],
      foreignColumns: [citationProjects.ownerId, citationProjects.id],
    }),
    index('citation_supporting_papers_project').on(t.ownerId, t.projectId),
    check(
      'citation_supporting_papers_bounds',
      sql`${t.rawHash} ~ '^[a-f0-9]{64}$' and ${t.byteLength} between 1 and 10485760 and (${t.data} is null or octet_length(${t.data})=${t.byteLength}) and octet_length(${t.projection}::text)<=1048576 and octet_length(${t.identity}::text)<=32768`,
    ),
  ],
);

/** Private bytes are never part of a project/receipt DTO. Deletion clears bytes, retaining retry tombstones. */
export const citationAssets = pgTable(
  'citation_assets',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    projectId: uuid('project_id').notNull(),
    documentId: uuid('document_id').notNull(),
    role: text('role').notNull().default('draft'),
    rawHash: varchar('raw_hash', { length: 64 }).notNull(),
    byteLength: integer('byte_length').notNull(),
    mediaType: varchar('media_type', { length: 80 }).notNull(),
    data: bytea('data'),
    createdAt: at('created_at'),
  },
  (t) => [
    unique('citation_assets_owned_id').on(t.ownerId, t.projectId, t.id),
    uniqueIndex('citation_assets_exact_file').on(
      t.ownerId,
      t.projectId,
      t.role,
      t.rawHash,
    ),
    foreignKey({
      columns: [t.ownerId, t.projectId, t.documentId],
      foreignColumns: [
        citationProjects.ownerId,
        citationProjects.id,
        citationProjects.documentId,
      ],
    }),
    check(
      'citation_assets_bounds',
      sql`${t.role}='draft' and ${t.rawHash} ~ '^[a-f0-9]{64}$' and ${t.byteLength} between 1 and 10485760 and (${t.data} is null or octet_length(${t.data})=${t.byteLength}) and ${t.mediaType} in ('application/pdf','application/zip')`,
    ),
  ],
);

export const citationDocumentSnapshots = pgTable(
  'citation_document_snapshots',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    projectId: uuid('project_id').notNull(),
    documentId: uuid('document_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    sequence: integer('sequence').notNull(),
    filename: varchar('filename', { length: 255 }).notNull(),
    state: text('state').notNull().default('received'),
    derivedHash: varchar('derived_hash', { length: 64 }),
    extractorVersion: varchar('extractor_version', { length: 120 }),
    limitations: jsonb('limitations')
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    extraction: jsonb('extraction').$type<ExtractionPayload>(),
    createdAt: at('created_at'),
  },
  (t): PgTableExtraConfigValue[] => [
    unique('citation_snapshots_owned_id').on(
      t.ownerId,
      t.projectId,
      t.documentId,
      t.id,
    ),
    uniqueIndex('citation_snapshots_owned_lookup').on(
      t.ownerId,
      t.projectId,
      t.id,
    ),
    uniqueIndex('citation_snapshots_asset').on(
      t.ownerId,
      t.projectId,
      t.assetId,
    ),
    uniqueIndex('citation_snapshots_sequence').on(
      t.ownerId,
      t.projectId,
      t.sequence,
    ),
    foreignKey({
      columns: [t.ownerId, t.projectId, t.documentId],
      foreignColumns: [
        citationProjects.ownerId,
        citationProjects.id,
        citationProjects.documentId,
      ],
    }),
    foreignKey({
      columns: [t.ownerId, t.projectId, t.assetId],
      foreignColumns: [
        citationAssets.ownerId,
        citationAssets.projectId,
        citationAssets.id,
      ],
    }),
    check(
      'citation_snapshots_bounds',
      sql`${t.sequence}>0 and length(${t.filename}) between 1 and 255 and ${t.state} in ('received','processing','ready','partial','blocked','failed') and ((${t.state} in ('ready','partial')) = (${t.extraction} is not null)) and ((${t.extraction} is not null) = (${t.derivedHash} is not null and ${t.extractorVersion} is not null)) and (${t.derivedHash} is null or ${t.derivedHash} ~ '^[a-f0-9]{64}$') and jsonb_typeof(${t.limitations})='array' and jsonb_array_length(${t.limitations})<=32 and octet_length(${t.limitations}::text)<=32768 and (${t.extraction} is null or octet_length(${t.extraction}::text)<=1048576)`,
    ),
  ],
);

export const citationImportOperations = pgTable(
  'citation_import_operations',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    projectId: uuid('project_id').notNull(),
    documentId: uuid('document_id').notNull(),
    snapshotId: uuid('snapshot_id').notNull(),
    state: text('state').notNull().default('received'),
    errorCode: varchar('error_code', { length: 80 }),
    claimToken: uuid('claim_token'),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    createdAt: at('created_at'),
    updatedAt: at('updated_at'),
  },
  (t) => [
    unique('citation_imports_owned_id').on(t.ownerId, t.id),
    uniqueIndex('citation_imports_snapshot').on(
      t.ownerId,
      t.projectId,
      t.snapshotId,
    ),
    index('citation_imports_owner_project').on(t.ownerId, t.projectId),
    foreignKey({
      columns: [t.ownerId, t.projectId, t.documentId, t.snapshotId],
      foreignColumns: [
        citationDocumentSnapshots.ownerId,
        citationDocumentSnapshots.projectId,
        citationDocumentSnapshots.documentId,
        citationDocumentSnapshots.id,
      ],
    }),
    check(
      'citation_imports_state',
      sql`${t.state} in ('received','processing','ready','partial','blocked','failed') and ((${t.state}='processing' and ${t.claimToken} is not null and ${t.leaseUntil} is not null) or (${t.state}<>'processing' and ${t.claimToken} is null and ${t.leaseUntil} is null)) and ((${t.state} in ('blocked','failed')) = (${t.errorCode} is not null)) and (${t.errorCode} is null or ${t.errorCode} in ('EXTRACTION_FAILED','UNSUPPORTED_INPUT','SCANNED_OR_EMPTY','PDF_ENCRYPTED','PDF_INVALID','ZIP_INVALID','ROOT_SELECTION_REQUIRED','DEADLINE_EXCEEDED','CANCELLED'))`,
    ),
  ],
);

/** Different retry keys may resolve to one canonical receipt; target intent is bound by requestHash. */
export const citationImportKeys = pgTable(
  'citation_import_keys',
  {
    ownerId: uuid('owner_id').notNull(),
    key: varchar('key', { length: 128 }).notNull(),
    requestHash: varchar('request_hash', { length: 64 }).notNull(),
    importId: uuid('import_id').notNull(),
    createdAt: at('created_at'),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.key] }),
    index('citation_import_keys_receipt').on(t.ownerId, t.importId),
    foreignKey({
      columns: [t.ownerId, t.importId],
      foreignColumns: [
        citationImportOperations.ownerId,
        citationImportOperations.id,
      ],
    }),
    check(
      'citation_import_keys_bounds',
      sql`length(${t.key}) between 1 and 128 and ${t.requestHash} ~ '^[a-f0-9]{64}$'`,
    ),
  ],
);

/** Bounded saved reports/decisions; source snapshots remain immutable and engine state stays ephemeral. */
export const citationReviewCheckpoints = pgTable(
  'citation_review_checkpoints',
  {
    ownerId: uuid('owner_id').notNull(),
    projectId: uuid('project_id').notNull(),
    documentId: uuid('document_id').notNull(),
    snapshotId: uuid('snapshot_id').notNull(),
    reviewId: varchar('review_id', { length: 32 }).notNull(),
    revision: varchar('revision', { length: 64 }).notNull(),
    rawHash: varchar('raw_hash', { length: 64 }).notNull(),
    derivedHash: varchar('derived_hash', { length: 64 }).notNull(),
    artifact: jsonb('artifact').$type<StoredReviewCheckpoint>().notNull(),
    savedAt: at('saved_at'),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.reviewId] }),
    index('citation_review_checkpoints_project').on(t.ownerId, t.projectId),
    foreignKey({
      columns: [t.ownerId, t.projectId, t.documentId, t.snapshotId],
      foreignColumns: [
        citationDocumentSnapshots.ownerId,
        citationDocumentSnapshots.projectId,
        citationDocumentSnapshots.documentId,
        citationDocumentSnapshots.id,
      ],
    }),
    check(
      'citation_review_checkpoint_bounds',
      sql`${t.reviewId} ~ '^[a-f0-9]{32}$' and ${t.revision} ~ '^[a-f0-9]{64}$' and ${t.rawHash} ~ '^[a-f0-9]{64}$' and ${t.derivedHash} ~ '^[a-f0-9]{64}$' and jsonb_typeof(${t.artifact})='object' and octet_length(${t.artifact}::text)<=1048576`,
    ),
  ],
);
