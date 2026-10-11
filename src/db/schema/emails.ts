import {
  boolean,
  check,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { Email } from '../../email/repository.js';
import { projects } from './projects.js';

export const importedEmails = pgTable(
  'imported_emails',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    identityHash: varchar('identity_hash', { length: 64 }).notNull(),
    email: jsonb('email').$type<Email>().notNull(),
  },
  (table) => [
    uniqueIndex('emails_owner_identity_idx').on(
      table.ownerId,
      table.identityHash,
    ),
    uniqueIndex('emails_owner_id_idx').on(table.ownerId, table.id),
  ],
);
export const projectEmails = pgTable(
  'project_emails',
  {
    ownerId: uuid('owner_id').notNull(),
    projectId: uuid('project_id').notNull(),
    emailId: uuid('email_id').notNull(),
    projectVersion: integer('project_version').notNull(),
    authorized: boolean('authorized').notNull(),
    authorizedAt: timestamp('authorized_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ownerId, table.projectId, table.emailId] }),
    check(
      'project_emails_authorized_version',
      sql`${table.authorized} = true and ${table.projectVersion} > 0`,
    ),
    foreignKey({
      columns: [table.ownerId, table.projectId],
      foreignColumns: [projects.ownerId, projects.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.ownerId, table.emailId],
      foreignColumns: [importedEmails.ownerId, importedEmails.id],
    }).onDelete('cascade'),
  ],
);
