import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  integer,
  boolean,
  text,
  timestamp,
  date,
  uniqueIndex,
  foreignKey,
  primaryKey,
  check,
  index,
} from 'drizzle-orm/pg-core';
import { users } from './identity.js';
import { documentSelections } from './documents.js';
import { connections } from './connections.js';

export const syncPreferences = pgTable(
  'sync_preferences',
  {
    ownerId: uuid('owner_id').notNull(),
    selectionId: uuid('selection_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    epoch: integer('epoch').notNull(),
    revision: integer('revision').notNull().default(1),
    enabled: boolean('enabled').notNull().default(false),
    intervalSeconds: integer('interval_seconds').notNull().default(900),
    nextRunAt: timestamp('next_run_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
    state: text('state').notNull().default('paused'),
    errorCode: text('error_code'),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.selectionId] }),
    foreignKey({
      columns: [t.ownerId, t.selectionId],
      foreignColumns: [documentSelections.ownerId, documentSelections.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.ownerId, t.connectionId],
      foreignColumns: [connections.ownerId, connections.id],
    }),
    index('sync_preferences_due')
      .on(t.nextRunAt)
      .where(sql`${t.enabled}`),
    check(
      'sync_preferences_bounds',
      sql`${t.epoch}>0 and ${t.revision}>0 and ${t.intervalSeconds} between 300 and 86400 and ${t.state} in ('queued','running','retry','succeeded','partial','paused','failed','cancelled') and (${t.errorCode} is null or length(${t.errorCode})<=64)`,
    ),
  ],
);
export const syncAttempts = pgTable(
  'sync_attempts',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    selectionId: uuid('selection_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    epoch: integer('epoch').notNull(),
    preferenceRevision: integer('preference_revision').notNull(),
    selectionRevision: integer('selection_revision').notNull(),
    state: text('state').notNull().default('queued'),
    deliveries: integer('deliveries').notNull().default(0),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    leaseId: uuid('lease_id'),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    errorCode: text('error_code'),
  },
  (t) => [
    foreignKey({
      columns: [t.ownerId, t.selectionId],
      foreignColumns: [syncPreferences.ownerId, syncPreferences.selectionId],
    }).onDelete('cascade'),
    uniqueIndex('sync_attempts_owner_running')
      .on(t.ownerId)
      .where(sql`${t.state}='running'`),
    index('sync_attempts_outbox')
      .on(t.createdAt)
      .where(sql`${t.sentAt} is null and ${t.state}='queued'`),
    index('sync_attempts_selection').on(t.ownerId, t.selectionId),
    check(
      'sync_attempts_bounds',
      sql`${t.epoch}>0 and ${t.preferenceRevision}>0 and ${t.selectionRevision}>0 and ${t.deliveries} between 0 and 3 and ${t.state} in ('queued','running','retry','succeeded','partial','paused','failed','cancelled') and (${t.errorCode} is null or length(${t.errorCode})<=64) and ((${t.state}='running')=(${t.leaseId} is not null and ${t.leaseUntil} is not null))`,
    ),
  ],
);
export const syncDailyBudgets = pgTable(
  'sync_daily_budgets',
  {
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    day: date('day').notNull(),
    jobs: integer('jobs').notNull().default(0),
    reservedBytes: integer('reserved_bytes').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.day] }),
    check(
      'sync_budget_bounds',
      sql`${t.jobs} between 0 and 24 and ${t.reservedBytes} between 0 and 94371840`,
    ),
  ],
);
