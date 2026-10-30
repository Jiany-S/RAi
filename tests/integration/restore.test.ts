import { randomUUID, createHash } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabase } from '../../src/db/client.js';
import { createLogger } from '../../src/observability/logger.js';
import { profile } from '../helpers/platform.js';

let container: StartedPostgreSqlContainer,
  database: ReturnType<typeof createDatabase>;
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  database = createDatabase(
    container.getConnectionUri(),
    5000,
    createLogger('silent'),
  );
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
});
afterAll(async () => {
  await database?.close();
  await container?.stop();
});
it('restores a synthetic logical backup into an isolated database with the migration journal and owner bindings intact', async () => {
  const owner = randomUUID(),
    project = randomUUID();
  await database.pool.query('INSERT INTO users(id) VALUES($1)', [owner]);
  await database.pool.query(
    'INSERT INTO projects(id,owner_id,profile) VALUES($1,$2,$3::jsonb)',
    [project, owner, JSON.stringify(profile)],
  );
  const before = (
    await database.pool.query(
      'SELECT owner_id,profile FROM projects WHERE id=$1',
      [project],
    )
  ).rows[0];
  const digest = (value: unknown) =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');
  // This disposable container contains synthetic records only. Neither its dump
  // nor its credentials leave the container or become a CI artifact.
  const dump = await container.exec([
    'pg_dump',
    '-U',
    container.getUsername(),
    '-d',
    container.getDatabase(),
    '-Fc',
    '--no-owner',
    '--no-acl',
    '-f',
    '/tmp/rai-synthetic.dump',
  ]);
  expect(dump.exitCode).toBe(0);
  expect(
    (
      await container.exec([
        'createdb',
        '-U',
        container.getUsername(),
        'rai_synthetic_restore',
      ])
    ).exitCode,
  ).toBe(0);
  expect(
    (
      await container.exec([
        'pg_restore',
        '-U',
        container.getUsername(),
        '-d',
        'rai_synthetic_restore',
        '--no-owner',
        '--no-acl',
        '--exit-on-error',
        '/tmp/rai-synthetic.dump',
      ])
    ).exitCode,
  ).toBe(0);
  const url = new URL(container.getConnectionUri());
  url.pathname = '/rai_synthetic_restore';
  const restored = createDatabase(url.href, 5000, createLogger('silent'));
  try {
    await restored.checkSchema(
      ['users', 'selected_documents', 'memory_proposals', 'sync_attempts'],
      11,
    );
    expect(
      digest(
        (
          await restored.pool.query(
            'SELECT owner_id,profile FROM projects WHERE id=$1',
            [project],
          )
        ).rows[0],
      ),
    ).toBe(digest(before));
    expect(
      (await restored.pool.query('SELECT id FROM users WHERE id=$1', [owner]))
        .rows,
    ).toEqual([{ id: owner }]);
    expect(
      (
        await restored.pool.query(
          'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations',
        )
      ).rows[0]?.n,
    ).toBe(11);
  } finally {
    await restored.close();
  }
});
