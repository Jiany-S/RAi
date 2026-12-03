import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import {
  citationProjects,
  citationDocumentSnapshots,
} from './citation-projects.js';
import type { ChatReviewState } from '../../chatgpt-review/state.js';

export const citationChatReviews = pgTable(
  'citation_chat_reviews',
  {
    handle: varchar('handle', { length: 48 }).primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    projectId: uuid('project_id').notNull(),
    snapshotId: uuid('snapshot_id')
      .notNull()
      .references(() => citationDocumentSnapshots.id),
    sourceGeneration: integer('source_generation').notNull(),
    rawHash: varchar('raw_hash', { length: 64 }).notNull(),
    derivedHash: varchar('derived_hash', { length: 64 }).notNull(),
    version: integer('version').notNull(),
    artifact: jsonb('artifact').$type<ChatReviewState>().notNull(),
    savedAt: timestamp('saved_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.ownerId, t.projectId],
      foreignColumns: [citationProjects.ownerId, citationProjects.id],
    }),
    index('citation_chat_reviews_project').on(t.ownerId, t.projectId),
    check(
      'citation_chat_reviews_bounds',
      sql`${t.handle} ~ '^[a-f0-9]{48}$' and ${t.version}>=0 and ${t.sourceGeneration}>=0 and ${t.rawHash} ~ '^[a-f0-9]{64}$' and ${t.derivedHash} ~ '^[a-f0-9]{64}$' and jsonb_typeof(${t.artifact})='object' and octet_length(${t.artifact}::text)<=4194304`,
    ),
  ],
);
