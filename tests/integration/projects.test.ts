import { afterAll, beforeAll, expect, it } from 'vitest';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createDatabase } from '../../src/db/client.js';
import { createPostgresProjectRepository } from '../../src/db/repositories/projects.js';
import { createProjectService } from '../../src/domain/project-profile/service.js';
import { createPlatform } from '../../src/platform.js';
import { createApp } from '../../src/app.js';
import { createMcpServer } from '../../src/mcp/server.js';
import { createAuthenticator } from '../../src/security/auth.js';
import { createLogger } from '../../src/observability/logger.js';
import {
  profile,
  alice,
  bob,
  aliceToken,
  context,
} from '../helpers/platform.js';

const logger = createLogger('silent');
let container: StartedPostgreSqlContainer;
let database: ReturnType<typeof createDatabase>;
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  database = createDatabase(container.getConnectionUri(), 2000, logger);
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
});
afterAll(async () => {
  await database?.close();
  await container?.stop();
});

it('persists all provenance across pool restart and scopes every SQL read/write to its owner', async () => {
  let repository = createPostgresProjectRepository(database.db);
  const project = await repository.create(alice.subject, profile);
  await database.close();
  database = createDatabase(container.getConnectionUri(), 2000, logger);
  repository = createPostgresProjectRepository(database.db);
  const read = await repository.get(alice.subject, project.id);
  expect(read).toEqual(project);
  expect(await repository.get(bob.subject, project.id)).toBeUndefined();
  expect(
    await repository.update(bob.subject, project.id, 1, profile),
  ).toBeUndefined();
  expect(await repository.list(bob.subject, { limit: 100 })).toEqual([]);
  const outcomes = await Promise.all([
    repository.update(alice.subject, project.id, 1, {
      ...profile,
      title: 'Concurrent A',
    }),
    repository.update(alice.subject, project.id, 1, {
      ...profile,
      title: 'Concurrent B',
    }),
  ]);
  expect(outcomes.filter(Boolean)).toHaveLength(1);
  expect((await repository.get(alice.subject, project.id))?.version).toBe(2);
});
it('completes REST to MCP project creation/read/update against real PostgreSQL', async () => {
  const platform = createPlatform(
    createProjectService(createPostgresProjectRepository(database.db)),
    { timeoutMs: 2000, metrics: { record() {} } },
  );
  const app = createApp({
    logger,
    readiness: database,
    platform,
    authenticator: createAuthenticator([{ ...alice, token: aliceToken }]),
  });
  const server = createMcpServer({ platform, actor: alice });
  const client = new Client({ name: 'postgres-integration', version: '1' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const headers = { authorization: 'Bearer ' + aliceToken };
  try {
    await server.connect(st);
    await client.connect(ct);
    const created = await app.inject({
      method: 'POST',
      url: '/v1/projects',
      headers,
      payload: profile,
    });
    expect(created.statusCode).toBe(201);
    const id = created.json<{ id: string }>().id;
    expect(
      (
        await client.callTool({
          name: 'rai_project_get',
          arguments: { projectId: id },
        })
      ).structuredContent,
    ).toEqual(created.json());
    const updated = await app.inject({
      method: 'PUT',
      url: '/v1/projects/' + id,
      headers,
      payload: {
        ...profile,
        expectedVersion: 1,
        title: 'Real DB revised profile',
      },
    });
    expect(updated.statusCode).toBe(200);
    const read = await platform.get(context(), { projectId: id });
    expect(read.version).toBe(2);
    expect(read.title).toBe('Real DB revised profile');
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/projects/' + id + '/radar',
          headers,
          payload: { mode: 'live' },
        })
      ).statusCode,
    ).toBe(501);
    const first = await platform.list(context(), { limit: 1 });
    const second = await platform.list(context(), {
      limit: 1,
      after: first.nextCursor,
    });
    expect(first.projects[0]?.id).not.toBe(second.projects[0]?.id);
  } finally {
    await app.close();
    await client.close();
    await server.close();
  }
});

it('launches the actual MCP stdio entry point with private logs on stderr', async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', 'src/mcp/main.ts'],
    cwd: process.cwd(),
    stderr: 'pipe',
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      ),
      DATABASE_URL: container.getConnectionUri(),
      LOG_LEVEL: 'info',
      RAI_AUTH_TOKENS: JSON.stringify([{ ...alice, token: aliceToken }]),
      RAI_MCP_TOKEN: aliceToken,
    },
  });
  const lines: string[] = [];
  transport.stderr?.on('data', (chunk) => lines.push(String(chunk)));
  const client = new Client({ name: 'real-stdio-test', version: '1' });
  try {
    await client.connect(transport);
    const made = await client.callTool({
      name: 'rai_project_create',
      arguments: profile,
    });
    expect(made.isError).toBeUndefined();
    const id = (made.structuredContent as { id: string }).id;
    expect(
      (
        await createPostgresProjectRepository(database.db).get(
          alice.subject,
          id,
        )
      )?.aims,
    ).toEqual(profile.aims);
    const listed = await client.callTool({
      name: 'rai_project_list',
      arguments: {},
    });
    expect(listed.isError).toBeUndefined();
    expect(lines.join('')).not.toContain(aliceToken);
    expect(lines.join('')).not.toContain(profile.title);
    expect(lines.join('')).toContain('project_create');
  } finally {
    await client.close();
  }
});
