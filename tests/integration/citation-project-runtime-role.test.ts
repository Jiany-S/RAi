import { createHash, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createDatabase } from '../../src/db/client.js';
import { createIdentityStore } from '../../src/db/repositories/identity.js';
import { createMcpAuthorizationStore } from '../../src/db/repositories/mcp-authorizations.js';
import { createPostgresCitationProjectRepository } from '../../src/citation-projects/postgres.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';
import { createCitationProjectReadiness } from '../../src/citation-projects/readiness.js';
import { createLogger } from '../../src/observability/logger.js';

const requiredTables = [
  'users',
  'user_identities',
  'browser_sessions',
  'login_transactions',
  'mcp_authorizations',
  'citation_projects',
  'citation_assets',
  'citation_document_snapshots',
  'citation_import_operations',
  'citation_import_keys',
  'citation_review_checkpoints',
  'citation_supporting_papers',
  'citation_chat_reviews',
] as const;
const login = 'rai_intake_test_login';
let container: StartedPostgreSqlContainer;
let owner: ReturnType<typeof createDatabase>,
  runtime: ReturnType<typeof createDatabase>;
let provisioning: string;
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  owner = createDatabase(
    container.getConnectionUri(),
    5000,
    createLogger('silent'),
  );
  await migrate(owner.db, { migrationsFolder: 'src/db/migrations' });
  await owner.pool.query(
    'CREATE SCHEMA runtime_queue_fixture; CREATE TABLE runtime_queue_fixture.jobs (id integer)',
  );
  // A generated, disposable test credential stays in memory, outside the script/logs.
  const password = randomBytes(24).toString('hex');
  const statement = await owner.pool.query<{ statement: string }>(
    `select format('CREATE ROLE ${login} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', $1::text) as statement`,
    [password],
  );
  await owner.pool.query(statement.rows[0]!.statement);
  const uri = new URL(container.getConnectionUri());
  uri.username = login;
  uri.password = password;
  runtime = createDatabase(uri.href, 5000, createLogger('silent'));
  provisioning = await readFile('deploy/citation-project-roles.sql', 'utf8');
});
afterAll(async () => {
  try {
    await Promise.all([owner?.close(), runtime?.close()]);
  } finally {
    await container?.stop();
  }
});

it('fails without CRUD grants, then runs identity/project intake under the restricted non-owner LOGIN after narrow provisioning', async () => {
  const role = await runtime.pool.query<{
    current_user: string;
    owns: string;
    rolsuper: boolean;
    rolcreaterole: boolean;
    rolcreatedb: boolean;
  }>(`select current_user, r.rolsuper,r.rolcreaterole,r.rolcreatedb,
    (select count(*) from pg_tables where schemaname='public' and tableowner=current_user) as owns
    from pg_roles r where rolname=current_user`);
  expect(role.rows[0]).toMatchObject({
    current_user: login,
    owns: '0',
    rolsuper: false,
    rolcreaterole: false,
    rolcreatedb: false,
  });
  // The old zero-argument guard checks excess rights, but misses absent grants.
  await expect(runtime.checkRuntimeRole()).resolves.toBeUndefined();
  await expect(runtime.checkRuntimeRole(requiredTables)).rejects.toThrow(
    'RUNTIME_ROLE_UNSAFE',
  );
  await owner.pool.query(provisioning);
  await expect(runtime.checkRuntimeRole(requiredTables)).rejects.toThrow(
    'RUNTIME_ROLE_UNSAFE',
  );
  await owner.pool.query(`GRANT rai_web_runtime TO ${login}`);
  await expect(
    runtime.checkRuntimeRole(requiredTables),
  ).resolves.toBeUndefined();
  await expect(
    createCitationProjectReadiness(runtime, requiredTables, true).check(),
  ).resolves.toBeUndefined();
  const capability = await owner.pool.query<{ rolcanlogin: boolean }>(
    "select rolcanlogin from pg_roles where rolname='rai_web_runtime'",
  );
  expect(capability.rows[0]?.rolcanlogin).toBe(false);
  const identities = createIdentityStore(runtime.db),
    identity = {
      issuer: 'https://issuer.example/',
      subject: 'synthetic|restricted-role',
    };
  const actor = await identities.resolveIdentity(identity);
  expect(await identities.resolveIdentity(identity)).toEqual(actor);
  const session = createHash('sha256')
      .update('synthetic-session')
      .digest('hex'),
    csrf = createHash('sha256').update('synthetic-csrf').digest('hex'),
    expires = new Date(Date.now() + 3600000);
  await identities.createSession(session, csrf, actor, expires, expires);
  expect(await identities.session(session, new Date(), expires)).toMatchObject({
    subject: actor.subject,
  });
  await identities.saveLogin(
    'synthetic-flow',
    'synthetic-state',
    'synthetic-encrypted',
    expires,
  );
  expect(
    await identities.consumeLogin(
      'synthetic-flow',
      'synthetic-state',
      new Date(),
    ),
  ).toBe('synthetic-encrypted');
  expect(
    await createMcpAuthorizationStore(runtime.db).authorize(
      identity,
      'mcp-restricted',
      new Date(),
    ),
  ).toEqual(actor);
  const service = createCitationProjectService(
      createPostgresCitationProjectRepository(runtime.db),
    ),
    signal = new AbortController().signal;
  const imported = await service.importFile(
    actor,
    { idempotencyKey: 'restricted-import', filename: 'compiler.pdf' },
    Buffer.from('%PDF-1.7\nSynthetic compiler draft'),
    signal,
  );
  expect(imported.status).toBe('created');
  if (imported.status === 'needs_target')
    throw Error('UNEXPECTED_TARGET_QUESTION');
  expect((await service.list(actor, { limit: 20 }, signal)).projects).toEqual([
    imported.project,
  ]);
  expect(
    await service.getImport(actor, imported.receipt.id, signal),
  ).toMatchObject({ state: 'received' });
});

it('adds no provider/queue or proof INSERT capability and preserves legitimate proof read/update grants on reapplication', async () => {
  await owner.pool.query(
    'GRANT SELECT, UPDATE ON public.human_review_proofs TO rai_web_runtime',
  );
  await owner.pool.query(provisioning);
  const privileges = await runtime.pool.query<{
    proof_read: boolean;
    proof_update: boolean;
    proof_insert: boolean;
    provider_read: boolean;
    legacy_read: boolean;
    migration_write: boolean;
  }>(`select
    has_table_privilege(current_user,'public.human_review_proofs','SELECT') as proof_read,
    has_table_privilege(current_user,'public.human_review_proofs','UPDATE') as proof_update,
    has_table_privilege(current_user,'public.human_review_proofs','INSERT') as proof_insert,
    has_table_privilege(current_user,'public.research_connections','SELECT') as provider_read,
    has_table_privilege(current_user,'public.scout_runs','SELECT') as legacy_read,
    has_table_privilege(current_user,'drizzle.__drizzle_migrations','INSERT') as migration_write`);
  expect(privileges.rows[0]).toEqual({
    proof_read: true,
    proof_update: true,
    proof_insert: false,
    provider_read: false,
    legacy_read: false,
    migration_write: false,
  });
  const queue = await owner.pool.query<{
    queue_usage: boolean;
    queue_read: boolean;
  }>(
    `select
    has_schema_privilege($1::text,'runtime_queue_fixture','USAGE') as queue_usage,
    has_table_privilege($1::text,'runtime_queue_fixture.jobs','SELECT') as queue_read`,
    [login],
  );
  expect(queue.rows[0]).toEqual({ queue_usage: false, queue_read: false });
  await expect(
    runtime.checkRuntimeRole(requiredTables),
  ).resolves.toBeUndefined();
});

it('fails readiness when just one required privilege is revoked, despite the comma-list ANY check still succeeding', async () => {
  await owner.pool.query(
    'REVOKE INSERT ON public.citation_import_keys FROM rai_web_runtime',
  );
  const privileges = await runtime.pool.query<{
    any_privilege: boolean;
    can_insert: boolean;
  }>(`select
    has_table_privilege(current_user,'public.citation_import_keys','SELECT,INSERT,UPDATE,DELETE') as any_privilege,
    has_table_privilege(current_user,'public.citation_import_keys','INSERT') as can_insert`);
  expect(privileges.rows[0]).toEqual({
    any_privilege: true,
    can_insert: false,
  });
  await expect(runtime.checkRuntimeRole(requiredTables)).rejects.toThrow(
    'RUNTIME_ROLE_UNSAFE',
  );
  await owner.pool.query(provisioning);
  await expect(
    runtime.checkRuntimeRole(requiredTables),
  ).resolves.toBeUndefined();
  await expect(
    runtime.checkRuntimeRole([...requiredTables, 'missing_intake_table']),
  ).rejects.toThrow('RUNTIME_ROLE_UNSAFE');
});

it('retains the legacy guard against human-approval INSERT rights', async () => {
  await owner.pool.query(
    `GRANT INSERT ON public.human_review_proofs TO ${login}`,
  );
  try {
    await expect(runtime.checkRuntimeRole(requiredTables)).rejects.toThrow(
      'RUNTIME_ROLE_UNSAFE',
    );
  } finally {
    await owner.pool.query(
      `REVOKE INSERT ON public.human_review_proofs FROM ${login}`,
    );
  }
});

it('requires migration 0015 for both runtime profiles and the deployment preflight, then becomes ready after the real upgrade', async () => {
  await owner.pool.query('create database rai_readiness_0015');
  const ownerUri = new URL(container.getConnectionUri());
  ownerUri.pathname = '/rai_readiness_0015';
  const runtimeUri = new URL(runtime.pool.options.connectionString!);
  runtimeUri.pathname = ownerUri.pathname;
  const upgradedOwner = createDatabase(
    ownerUri.href,
    5000,
    createLogger('silent'),
  );
  const upgradedRuntime = createDatabase(
    runtimeUri.href,
    5000,
    createLogger('silent'),
  );
  const folder = await mkdtemp(join(tmpdir(), 'rai-readiness-upgrade-'));
  const profiles = [
    requiredTables,
    requiredTables.filter((table) => table !== 'citation_chat_reviews'),
  ];
  const preflight = () =>
    spawnSync(
      process.execPath,
      ['--import', 'tsx', 'src/citation-projects/migrate.ts', '--check-only'],
      {
        cwd: process.cwd(),
        encoding: 'utf8',
        windowsHide: true,
        timeout: 30000,
        env: {
          PATH: process.env.PATH ?? '',
          ...(process.env.SystemRoot
            ? { SystemRoot: process.env.SystemRoot }
            : {}),
          DATABASE_URL: runtimeUri.href,
        },
      },
    );
  try {
    const journal = JSON.parse(
      await readFile('src/db/migrations/meta/_journal.json', 'utf8'),
    );
    journal.entries = journal.entries.filter(
      (entry: { idx: number }) => entry.idx <= 14,
    );
    await mkdir(join(folder, 'meta'));
    for (const entry of journal.entries as { tag: string }[])
      await copyFile(
        join('src/db/migrations', entry.tag + '.sql'),
        join(folder, entry.tag + '.sql'),
      );
    await writeFile(
      join(folder, 'meta/_journal.json'),
      JSON.stringify(journal),
    );
    await migrate(upgradedOwner.db, { migrationsFolder: folder });
    await upgradedOwner.pool.query(provisioning);
    // All old tables and grants are present: only the new migration is absent.
    await expect(
      upgradedRuntime.checkSchema(requiredTables, 15),
    ).resolves.toBeUndefined();
    for (const tables of profiles)
      await expect(
        createCitationProjectReadiness(upgradedRuntime, tables, true).check(),
      ).rejects.toThrow('SCHEMA_NOT_READY');
    const pending = preflight();
    expect(pending.status, pending.stderr).toBe(1);
    expect(pending.stderr).toContain('"code":"MIGRATION_FAILED"');
    await migrate(upgradedOwner.db, { migrationsFolder: 'src/db/migrations' });
    await migrate(upgradedOwner.db, { migrationsFolder: 'src/db/migrations' });
    for (const tables of profiles)
      await expect(
        createCitationProjectReadiness(upgradedRuntime, tables, true).check(),
      ).resolves.toBeUndefined();
    const complete = preflight();
    expect(complete.status, complete.stderr).toBe(0);
    expect(complete.stdout).toContain('"applied":16,"available":16');
  } finally {
    await Promise.all([upgradedOwner.close(), upgradedRuntime.close()]);
    await rm(folder, { recursive: true, force: true });
  }
});

it('runs the citation-only migration command and refuses mismatched applied SQL before changing schema', async () => {
  const run = (arg: string) =>
    spawnSync(
      process.execPath,
      ['--import', 'tsx', 'src/citation-projects/migrate.ts', arg],
      {
        cwd: process.cwd(),
        encoding: 'utf8',
        windowsHide: true,
        timeout: 30000,
        env: {
          PATH: process.env.PATH ?? '',
          ...(process.env.SystemRoot
            ? { SystemRoot: process.env.SystemRoot }
            : {}),
          DATABASE_URL: container.getConnectionUri(),
          RAI_RUNTIME_LOGIN: login,
        },
      },
    );
  const granted = run('--grant-runtime');
  expect(granted.status, granted.stderr).toBe(0);
  expect(granted.stdout).toContain('"status":"complete"');
  const beforeCount = (
    await owner.pool.query<{ n: number }>(
      'select count(*)::int as n from drizzle.__drizzle_migrations',
    )
  ).rows[0]!.n;
  const [first] = (
    await owner.pool.query<{ id: number; hash: string }>(
      'select id,hash from drizzle.__drizzle_migrations order by id limit 1',
    )
  ).rows;
  await owner.pool.query(
    'update drizzle.__drizzle_migrations set hash=$1 where id=$2',
    ['0'.repeat(64), first!.id],
  );
  try {
    const refused = run('--check-only');
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain('"code":"MIGRATION_FAILED"');
    expect(
      (
        await owner.pool.query(
          'select count(*)::int as n from drizzle.__drizzle_migrations',
        )
      ).rows[0].n,
    ).toBe(beforeCount);
  } finally {
    await owner.pool.query(
      'update drizzle.__drizzle_migrations set hash=$1 where id=$2',
      [first!.hash, first!.id],
    );
  }
});
