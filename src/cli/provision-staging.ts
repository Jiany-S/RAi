import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabase } from '../db/client.js';
import { createLogger } from '../observability/logger.js';
import { initializeSyncQueue } from '../sync/worker.js';
import { assertNoReviewCredential } from '../security/review-credential.js';

const inputSchema = z.strictObject({
  deployment: z.literal('staging'),
  expectedProjectId: z.uuid(),
  actualProjectId: z.uuid(),
  databaseUrl: z.url(),
  webPassword: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  syncPassword: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  reviewPassword: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
/** One-shot private owner process for a new, empty staging database. Never a web hook. */
export async function provisionStaging(raw: unknown) {
  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success) throw new Error('INVALID_PROVISIONING_CONFIGURATION');
  const input = parsed.data,
    url = new URL(input.databaseUrl);
  if (
    input.expectedProjectId !== input.actualProjectId ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.pathname !== '/rai'
  )
    throw new Error('INVALID_PROVISIONING_TARGET');
  const database = createDatabase(
    input.databaseUrl,
    5000,
    createLogger('silent'),
  );
  try {
    await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
    const count = await database.pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM users',
    );
    const projects = await database.pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM projects',
    );
    if (count.rows[0]?.n !== 0 || projects.rows[0]?.n !== 0)
      throw new Error('NONEMPTY_STAGING_DATABASE');
    await initializeSyncQueue(input.databaseUrl);
    await database.pool.query(
      await readFile(
        new URL('../../deploy/database-roles.sql', import.meta.url),
        'utf8',
      ),
    );
    const client = await database.pool.connect();
    try {
      await client.query('BEGIN');
      // Names are fixed; passwords have already been restricted to base64url.
      for (const [name, password, capability] of [
        ['rai_web_login', input.webPassword, 'rai_web_runtime'],
        ['rai_sync_login', input.syncPassword, 'rai_sync_runtime'],
        ['rai_review_login', input.reviewPassword, 'rai_review_runtime'],
      ] as const) {
        await client.query(
          `DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${name}') THEN CREATE ROLE ${name}; END IF; END $$`,
        );
        const statement = await client.query<{ statement: string }>(
          "SELECT format('ALTER ROLE %I LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', $1::text, $2::text) AS statement",
          [name, password],
        );
        await client.query(statement.rows[0]!.statement);
        await client.query(
          `REVOKE rai_web_runtime,rai_sync_runtime,rai_review_runtime FROM ${name}`,
        );
        await client.query(`GRANT ${capability} TO ${name}`);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
    return { migrations: 11, queueInitialized: true, capabilityLogins: 3 };
  } finally {
    await database.close();
  }
}
async function main() {
  assertNoReviewCredential(process.env);
  const result = await provisionStaging({
    deployment: process.env.RAI_DEPLOYMENT,
    expectedProjectId: process.env.RAI_PROVISION_PROJECT_ID,
    actualProjectId: process.env.RAILWAY_PROJECT_ID,
    databaseUrl: process.env.DATABASE_URL,
    webPassword: process.env.RAI_PROVISION_WEB_PASSWORD,
    syncPassword: process.env.RAI_PROVISION_SYNC_PASSWORD,
    reviewPassword: process.env.RAI_PROVISION_REVIEW_PASSWORD,
  });
  process.stdout.write(
    JSON.stringify({ event: 'staging_provisioned', ...result }) + '\n',
  );
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  main().catch(() => {
    process.stderr.write(
      '{"event":"staging_provision_failed","code":"PROVISIONING_FAILED"}\n',
    );
    process.exitCode = 1;
  });
