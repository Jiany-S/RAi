import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { Logger } from 'pino';
import * as foundation from './schema/foundation.js';
import * as projectTables from './schema/projects.js';
import * as emailTables from './schema/emails.js';
import * as draftTables from './schema/drafts.js';
import * as scoutTables from './schema/scout.js';
import * as identityTables from './schema/identity.js';
import * as connectionTables from './schema/connections.js';

export function createDatabase(
  connectionString: string,
  timeoutMs: number,
  logger: Logger,
) {
  const pool = new Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: timeoutMs,
    query_timeout: timeoutMs,
    statement_timeout: timeoutMs,
    idleTimeoutMillis: 10_000,
    application_name: 'rai',
  });
  pool.on('error', () => {
    logger.error({ event: 'db_unavailable', errorCode: 'DB_UNAVAILABLE' });
  });
  const db = drizzle(pool, {
    schema: {
      ...foundation,
      ...projectTables,
      ...emailTables,
      ...draftTables,
      ...scoutTables,
      ...identityTables,
      ...connectionTables,
    },
  });
  return {
    db,
    pool,
    async check(): Promise<void> {
      await db.execute(sql`select 1`);
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}
