import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  unique,
  foreignKey,
  primaryKey,
  check,
} from 'drizzle-orm/pg-core';
import type { PgTableExtraConfigValue } from 'drizzle-orm/pg-core';
import { users } from './identity.js';
import { projects } from './projects.js';
import { connections } from './connections.js';

export const selectedDocuments = pgTable(
  'selected_documents',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    provider: text('provider').notNull(),
    connectionId: uuid('connection_id'),
    providerItemId: text('provider_item_id').notNull(),
    currentRevision: text('current_revision'),
    currentEpoch: integer('current_epoch').notNull().default(0),
    available: boolean('available').notNull().default(false),
  },
  (t): PgTableExtraConfigValue[] => [
    unique('selected_documents_owned_id').on(t.ownerId, t.id),
    unique('selected_documents_provider_item')
      .on(t.ownerId, t.provider, t.connectionId, t.providerItemId)
      .nullsNotDistinct(),
    foreignKey({
      columns: [t.ownerId, t.connectionId],
      foreignColumns: [connections.ownerId, connections.id],
    }),
    foreignKey({
      name: 'selected_documents_current_version',
      columns: [t.ownerId, t.id, t.currentRevision],
      foreignColumns: [
        selectedDocumentVersions.ownerId,
        selectedDocumentVersions.documentId,
        selectedDocumentVersions.remoteRevision,
      ],
    }),
    check(
      'selected_documents_source',
      sql`${t.provider} in ('google_drive','overleaf','manual_zip') and length(${t.providerItemId}) between 1 and 512 and ${t.currentEpoch}>=0 and ((${t.provider}='manual_zip' and ${t.connectionId} is null) or (${t.provider}<>'manual_zip' and ${t.connectionId} is not null)) and (not ${t.available} or ${t.currentRevision} is not null)`,
    ),
  ],
);
export const documentSelections = pgTable(
  'document_selections',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    projectId: uuid('project_id').notNull(),
    documentId: uuid('document_id').notNull(),
    epoch: integer('epoch').notNull(),
    revision: integer('revision').notNull().default(1),
    enabled: boolean('enabled').notNull().default(true),
    checkpoint: jsonb('checkpoint'),
  },
  (t) => [
    unique('document_selections_owned_id').on(t.ownerId, t.id),
    unique('document_selections_project_document').on(
      t.ownerId,
      t.projectId,
      t.documentId,
    ),
    foreignKey({
      columns: [t.ownerId, t.projectId],
      foreignColumns: [projects.ownerId, projects.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.ownerId, t.documentId],
      foreignColumns: [selectedDocuments.ownerId, selectedDocuments.id],
    }),
    check(
      'document_selections_bounds',
      sql`${t.epoch}>=0 and ${t.revision}>0 and (${t.checkpoint} is null or octet_length(${t.checkpoint}::text)<=16384)`,
    ),
  ],
);
export const selectedDocumentVersions = pgTable(
  'selected_document_versions',
  {
    ownerId: uuid('owner_id').notNull(),
    documentId: uuid('document_id').notNull(),
    remoteRevision: text('remote_revision').notNull(),
    contentHash: text('content_hash').notNull(),
    rawContentHash: text('raw_content_hash').notNull(),
    observedAt: timestamp('observed_at', { withTimezone: true }).notNull(),
    modifiedAt: timestamp('modified_at', { withTimezone: true }),
    mode: text('mode').notNull(),
    providerMediaType: text('provider_media_type').notNull(),
    providerPath: text('provider_path'),
    extracted: jsonb('extracted').notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    primaryKey({ columns: [t.ownerId, t.documentId, t.remoteRevision] }),
    foreignKey({
      columns: [t.ownerId, t.documentId],
      foreignColumns: [selectedDocuments.ownerId, selectedDocuments.id],
    }),
    check(
      'selected_versions_bounds',
      sql`length(${t.remoteRevision}) between 1 and 128 and ${t.contentHash} ~ '^[a-f0-9]{64}$' and ${t.rawContentHash} ~ '^[a-f0-9]{64}$' and ${t.mode} in ('live','manual','fixture') and length(${t.providerMediaType}) between 1 and 256 and (${t.providerPath} is null or length(${t.providerPath}) between 1 and 512) and octet_length(${t.extracted}::text)<=1048576`,
    ),
  ],
);
