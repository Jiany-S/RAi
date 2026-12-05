import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { createDatabase } from '../db/client.js';
import { createLogger } from '../observability/logger.js';

/** Explicit migration-owner command. No identity, legacy-token or model configuration is loaded. */
async function main() {
  const args = process.argv.slice(2);
  if (
    args.some((arg) => !['--grant-runtime', '--check-only'].includes(arg)) ||
    args.length > 1
  )
    throw Error('INVALID_MIGRATION_OPTIONS');
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!['postgres:', 'postgresql:'].includes(url.protocol))
    throw Error('INVALID_DATABASE_URL');
  const database = createDatabase(url.href, 10000, createLogger('silent'));
  try {
    const exists = await database.pool.query<{ table_name: string | null }>(
      "select to_regclass('drizzle.__drizzle_migrations')::text as table_name",
    );
    const history = exists.rows[0]?.table_name
      ? (
          await database.pool.query<{ hash: string; created_at: string }>(
            'select hash,created_at from drizzle.__drizzle_migrations order by id',
          )
        ).rows
      : [];
    const files = readMigrationFiles({ migrationsFolder: 'src/db/migrations' });
    for (let index = 0; index < history.length; index++) {
      const applied = history[index]!,
        expected = files[index];
      if (!expected || Number(applied.created_at) !== expected.folderMillis)
        throw Error('MIGRATION_HISTORY_MISMATCH');
      const lf = expected.sql
        .join('--> statement-breakpoint')
        .replaceAll('\r\n', '\n');
      const hash = (text: string) =>
        createHash('sha256').update(text).digest('hex');
      // Windows and Linux checkouts can differ only in line endings; SQL content must match.
      if (
        ![expected.hash, hash(lf), hash(lf.replaceAll('\n', '\r\n'))].includes(
          applied.hash,
        )
      )
        throw Error('MIGRATION_HISTORY_MISMATCH');
    }
    process.stdout.write(
      JSON.stringify({
        event: 'citation_migration_preflight',
        applied: history.length,
        available: files.length,
        status: 'matched',
      }) + '\n',
    );
    if (args.includes('--check-only')) {
      if (history.length !== files.length) throw Error('MIGRATIONS_PENDING');
      return;
    }
    await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
    if (args.includes('--grant-runtime')) {
      const login = process.env.RAI_RUNTIME_LOGIN;
      if (!login || !/^[a-z_][a-z0-9_]{0,62}$/.test(login))
        throw Error('INVALID_RUNTIME_LOGIN');
      const role = await database.pool.query<{
        rolsuper: boolean;
        rolcanlogin: boolean;
        rolcreatedb: boolean;
        rolcreaterole: boolean;
        rolreplication: boolean;
        rolbypassrls: boolean;
      }>(
        'select rolsuper, rolcanlogin, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls from pg_roles where rolname=$1',
        [login],
      );
      const checked = role.rows[0];
      if (
        !checked ||
        !checked.rolcanlogin ||
        checked.rolsuper ||
        checked.rolcreatedb ||
        checked.rolcreaterole ||
        checked.rolreplication ||
        checked.rolbypassrls
      )
        throw Error('UNSAFE_RUNTIME_LOGIN');
      await database.pool.query(
        await readFile('deploy/citation-project-roles.sql', 'utf8'),
      );
      // Identifier is restricted above; runtime credentials are never generated or printed.
      await database.pool.query(`grant rai_web_runtime to "${login}"`);
    }
    process.stdout.write(
      '{"event":"citation_migrations","status":"complete"}\n',
    );
  } finally {
    await database.close();
  }
}
main().catch(() => {
  process.stderr.write(
    '{"event":"citation_migrations","code":"MIGRATION_FAILED"}\n',
  );
  process.exitCode = 1;
});
