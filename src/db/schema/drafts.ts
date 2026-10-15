import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import type { z } from 'zod';
import type { usageSchema } from '../../workflows/contracts.js';
import { projectEmails } from './emails.js';

export const replyDrafts = pgTable(
  'reply_drafts',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    projectId: uuid('project_id').notNull(),
    emailId: uuid('email_id').notNull(),
    projectVersion: integer('project_version').notNull(),
    mode: text('mode').$type<'pretrained' | 'offline_template'>().notNull(),
    content: text('content').notNull(),
    contentHash: varchar('content_hash', { length: 64 }).notNull(),
    status: text('status')
      .$type<'pending_review' | 'approved' | 'rejected'>()
      .notNull()
      .default('pending_review'),
    usage: jsonb('usage').$type<z.infer<typeof usageSchema>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    decisionId: uuid('decision_id'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (table) => [
    unique('draft_owner_project_id_unique').on(
      table.ownerId,
      table.projectId,
      table.id,
    ),
    unique('draft_owner_decision_unique').on(table.ownerId, table.decisionId),
    foreignKey({
      columns: [table.ownerId, table.projectId, table.emailId],
      foreignColumns: [
        projectEmails.ownerId,
        projectEmails.projectId,
        projectEmails.emailId,
      ],
    }).onDelete('restrict'),
    check(
      'draft_valid_state',
      sql`${table.projectVersion} > 0 and ${table.expiresAt} > ${table.createdAt} and ${table.mode} in ('pretrained', 'offline_template') and ${table.status} in ('pending_review', 'approved', 'rejected') and length(${table.content}) between 1 and 8000 and ${table.contentHash} ~ '^[a-f0-9]{64}$' and ((${table.status} = 'pending_review' and ${table.decisionId} is null and ${table.decidedAt} is null) or (${table.status} in ('approved', 'rejected') and ${table.decisionId} is not null and ${table.decidedAt} is not null))`,
    ),
  ],
);
export const humanReviewProofs = pgTable(
  'human_review_proofs',
  {
    tokenHash: varchar('token_hash', { length: 64 }).primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    projectId: uuid('project_id').notNull(),
    draftId: uuid('draft_id').notNull(),
    projectVersion: integer('project_version').notNull(),
    contentHash: varchar('content_hash', { length: 64 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    decisionId: uuid('decision_id'),
  },
  (table) => [
    unique('proof_owner_decision_unique').on(table.ownerId, table.decisionId),
    foreignKey({
      columns: [table.ownerId, table.projectId, table.draftId],
      foreignColumns: [
        replyDrafts.ownerId,
        replyDrafts.projectId,
        replyDrafts.id,
      ],
    }).onDelete('cascade'),
    check(
      'proof_valid_state',
      sql`${table.projectVersion} > 0 and ${table.expiresAt} > ${table.createdAt} and ${table.contentHash} ~ '^[a-f0-9]{64}$' and ${table.tokenHash} ~ '^[a-f0-9]{64}$' and ((${table.consumedAt} is null) = (${table.decisionId} is null))`,
    ),
  ],
);
