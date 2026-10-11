import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  timestamp,
  uuid,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { ProjectProfile } from '../../domain/project-profile/contracts.js';

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    version: integer('version').notNull().default(1),
    profile: jsonb('profile').$type<ProjectProfile>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('projects_owner_id_id_idx').on(table.ownerId, table.id),
    uniqueIndex('projects_owner_id_unique_idx').on(table.ownerId, table.id),
    check('projects_positive_version', sql`${table.version} > 0`),
  ],
);
