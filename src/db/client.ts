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
import * as mcpTables from './schema/mcp-authorizations.js';
import * as documentTables from './schema/documents.js';
import * as memoryTables from './schema/memory.js';
import * as syncTables from './schema/sync.js';
import * as citationProjectTables from './schema/citation-projects.js';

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
      ...mcpTables,
      ...documentTables,
      ...memoryTables,
      ...syncTables,
      ...citationProjectTables,
    },
  });
  return {
    db,
    pool,
    async check(): Promise<void> {
      await db.execute(sql`select 1`);
    },
    async checkSchema(
      tables: readonly string[],
      minimumMigrations = 0,
    ): Promise<void> {
      await db.execute(sql`select 1`);
      for (const table of tables) {
        const result = await pool.query<{ name: string | null }>(
          'select to_regclass($1)::text as name',
          ['public.' + table],
        );
        if (!result.rows[0]?.name) throw Error('SCHEMA_NOT_READY');
      }
      if (minimumMigrations) {
        const result = await pool.query<{ count: number }>(
          'select count(*)::int as count from drizzle.__drizzle_migrations',
        );
        if ((result.rows[0]?.count ?? 0) < minimumMigrations)
          throw Error('SCHEMA_NOT_READY');
      }
    },
    async checkRuntimeRole(): Promise<void> {
      const result = await pool.query<{ safe: boolean }>(`select
        not (r.rolsuper or r.rolcreaterole or r.rolcreatedb)
        and not has_schema_privilege(current_user,'public','CREATE')
        and not has_table_privilege(current_user,'public.human_review_proofs','INSERT')
        and not exists(select 1 from pg_tables where schemaname='public' and tableowner=current_user)
        as safe from pg_roles r where r.rolname=current_user`);
      if (!result.rows[0]?.safe) throw Error('RUNTIME_ROLE_UNSAFE');
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}
