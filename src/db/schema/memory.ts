import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  jsonb,
  unique,
  foreignKey,
  primaryKey,
  check,
} from 'drizzle-orm/pg-core';
import { projects } from './projects.js';
import { documentSelections } from './documents.js';
export const memoryProposals = pgTable(
  'memory_proposals',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    projectId: uuid('project_id').notNull(),
    documentId: uuid('document_id').notNull(),
    fingerprint: text('fingerprint').notNull(),
    body: jsonb('body').notNull(),
  },
  (t) => [
    unique('memory_proposals_owned_id').on(t.ownerId, t.projectId, t.id),
    unique('memory_proposals_fingerprint').on(
      t.ownerId,
      t.projectId,
      t.documentId,
      t.fingerprint,
    ),
    foreignKey({
      columns: [t.ownerId, t.projectId],
      foreignColumns: [projects.ownerId, projects.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.ownerId, t.projectId, t.documentId],
      foreignColumns: [
        documentSelections.ownerId,
        documentSelections.projectId,
        documentSelections.documentId,
      ],
    }).onDelete('cascade'),
    check(
      'memory_proposals_bindings',
      sql`${t.fingerprint} ~ '^[a-f0-9]{64}$' and octet_length(${t.body}::text)<=32768 and ${t.body}->>'id'=${t.id}::text and ${t.body}->>'ownerId'=${t.ownerId}::text and ${t.body}->>'projectId'=${t.projectId}::text and ${t.body}->>'documentId'=${t.documentId}::text and ${t.body}->>'fingerprint'=${t.fingerprint}`,
    ),
  ],
);
export const memoryDecisions = pgTable(
  'memory_decisions',
  {
    id: uuid('id').notNull(),
    ownerId: uuid('owner_id').notNull(),
    projectId: uuid('project_id').notNull(),
    proposalId: uuid('proposal_id').notNull(),
    requestHash: text('request_hash').notNull(),
    result: jsonb('result').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.projectId, t.id] }),
    foreignKey({
      columns: [t.ownerId, t.projectId, t.proposalId],
      foreignColumns: [
        memoryProposals.ownerId,
        memoryProposals.projectId,
        memoryProposals.id,
      ],
    }).onDelete('cascade'),
    check(
      'memory_decisions_bounds',
      sql`${t.requestHash} ~ '^[a-f0-9]{64}$' and octet_length(${t.result}::text)<=4096`,
    ),
  ],
);
