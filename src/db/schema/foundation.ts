import { integer, pgTable, timestamp } from 'drizzle-orm/pg-core';

/** Infrastructure-only migration probe. This is not the application data model. */
export const foundationProbe = pgTable('foundation_probe', {
  id: integer('id').primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});
