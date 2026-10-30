import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { createDatabase } from '../../src/db/client.js';
import { createLogger } from '../../src/observability/logger.js';
import { provisionStaging } from '../../src/cli/provision-staging.js';
let container: StartedPostgreSqlContainer;
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine')
    .withDatabase('rai')
    .start();
});
afterAll(async () => {
  await container?.stop();
});
it('initializes an isolated empty staging database with separate unprivileged logins and refuses a populated target', async () => {
  const project = randomUUID(),
    input = {
      deployment: 'staging',
      expectedProjectId: project,
      actualProjectId: project,
      databaseUrl: container.getConnectionUri(),
      webPassword: 'a'.repeat(43),
      syncPassword: 'b'.repeat(43),
      reviewPassword: 'c'.repeat(43),
    };
  await expect(
    provisionStaging({ ...input, actualProjectId: randomUUID() }),
  ).rejects.toThrow('INVALID_PROVISIONING_TARGET');
  expect(await provisionStaging(input)).toEqual({
    migrations: 11,
    queueInitialized: true,
    capabilityLogins: 3,
  });
  const url = new URL(input.databaseUrl);
  url.username = 'rai_web_login';
  url.password = input.webPassword;
  const runtime = createDatabase(url.href, 5000, createLogger('silent'));
  try {
    await runtime.checkSchema(
      ['selected_documents', 'memory_proposals', 'sync_attempts'],
      11,
    );
    await runtime.checkRuntimeRole();
    await expect(
      runtime.pool.query('INSERT INTO human_review_proofs DEFAULT VALUES'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.pool.query('CREATE TABLE public.disallowed(id int)'),
    ).rejects.toMatchObject({ code: '42501' });
    await runtime.pool.query('INSERT INTO users(id) VALUES($1)', [
      randomUUID(),
    ]);
    await expect(provisionStaging(input)).rejects.toThrow(
      'NONEMPTY_STAGING_DATABASE',
    );
  } finally {
    await runtime.close();
  }
});
