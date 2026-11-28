import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  boolean,
  timestamp,
  primaryKey,
} from 'drizzle-orm/pg-core';
import { users } from './identity.js';

/** Local revocation is independent of a provider JWT's remaining lifetime. No tokens stored. */
export const mcpAuthorizations = pgTable(
  'mcp_authorizations',
  {
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    clientId: text('client_id').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    notBefore: timestamp('not_before', { withTimezone: true })
      .notNull()
      .default(sql`'epoch'::timestamptz`),
  },
  (t) => [primaryKey({ columns: [t.ownerId, t.clientId] })],
);
