import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './identity.js';

export const connections = pgTable(
  'research_connections',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    provider: text('provider').notNull(),
    accountId: text('account_id'),
    scopes: text('scopes').array().notNull(),
    status: text('status').notNull().default('pending'),
    revision: integer('revision').notNull().default(1),
    epoch: integer('epoch').notNull().default(1),
    encrypted: text('encrypted'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    consentVersion: text('consent_version').notNull(),
    consentAt: timestamp('consent_at', { withTimezone: true }).notNull(),
    leaseId: uuid('lease_id'),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    revokePending: boolean('revoke_pending').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique('connections_owned_id').on(t.ownerId, t.id),
    uniqueIndex('connections_account').on(t.ownerId, t.provider, t.accountId),
    index('connections_owner_page').on(t.ownerId, t.id),
    check(
      'connections_status',
      sql`${t.status} in ('pending','active','expired','reconnect_required','revoking','revoked','error')`,
    ),
    check(
      'connections_provider',
      sql`${t.provider} in ('google_drive','overleaf','microsoft365')`,
    ),
    check('connections_versions', sql`${t.revision}>0 and ${t.epoch}>0`),
  ],
);
export const connectionTransactions = pgTable(
  'connection_transactions',
  {
    digest: text('digest').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    sessionDigest: text('session_digest').notNull(),
    revision: integer('revision').notNull(),
    epoch: integer('epoch').notNull(),
    encrypted: text('encrypted').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.ownerId, t.connectionId],
      foreignColumns: [connections.ownerId, connections.id],
    }).onDelete('cascade'),
    index('connection_transactions_expiry').on(t.expiresAt),
  ],
);
export const connectionConsents = pgTable(
  'connection_consents',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    action: text('action').notNull(),
    scopes: text('scopes').array().notNull(),
    policyVersion: text('policy_version').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.ownerId, t.connectionId],
      foreignColumns: [connections.ownerId, connections.id],
    }).onDelete('cascade'),
    check('consent_action', sql`${t.action} in ('connect','disconnect')`),
  ],
);
