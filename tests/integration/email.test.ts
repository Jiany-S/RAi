import { afterAll, beforeAll, expect, it } from 'vitest';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { sql } from 'drizzle-orm';
import { setTimeout as delay } from 'node:timers/promises';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createDatabase } from '../../src/db/client.js';
import { createPostgresEmailRepository } from '../../src/db/repositories/emails.js';
import { createPostgresProjectRepository } from '../../src/db/repositories/projects.js';
import { parseEml } from '../../src/email/parse.js';
import { projectEmails, importedEmails } from '../../src/db/schema/emails.js';
import { createLogger } from '../../src/observability/logger.js';
import { composePlatform } from '../../src/composition.js';
import { loadConfig } from '../../src/security/config.js';
import { createApp } from '../../src/app.js';
import { createMcpServer } from '../../src/mcp/server.js';
import { fixture, eml } from '../helpers/email.js';
import {
  profile,
  alice,
  bob,
  aliceToken,
  context,
} from '../helpers/platform.js';
import type { WorkflowOutput } from '../../src/workflows/contracts.js';
import type { EmailLookup } from '../../src/domain/email/lookup.js';
import { generateDraft } from '../../src/workflows/academic-inbox/draft.js';

const logger = createLogger('silent');
let container: StartedPostgreSqlContainer;
let database: ReturnType<typeof createDatabase>;
function compose() {
  return composePlatform(
    database,
    loadConfig({
      DATABASE_URL: container.getConnectionUri(),
      RAI_AUTH_TOKENS: JSON.stringify([{ ...alice, token: aliceToken }]),
      OPERATION_TIMEOUT_MS: '5000',
    }),
    logger,
  );
}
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

it('upgrades an existing platform database without losing project facts and then imports EML', async () => {
  await database.pool.query('create database rai_eml_upgrade_review');
  const uri = new URL(container.getConnectionUri());
  uri.pathname = '/rai_eml_upgrade_review';
  const upgraded = createDatabase(uri.href, 2000, logger);
  const folder = mkdtempSync(join(tmpdir(), 'rai-eml-upgrade-'));
  const oldFiles = ['0000_foundation_probe.sql', '0001_projects.sql'];
  try {
    mkdirSync(join(folder, 'meta'));
    for (const file of oldFiles)
      copyFileSync(join('src/db/migrations', file), join(folder, file));
    const journal = JSON.parse(
      readFileSync('src/db/migrations/meta/_journal.json', 'utf8'),
    );
    journal.entries = journal.entries.slice(0, 2);
    writeFileSync(join(folder, 'meta/_journal.json'), JSON.stringify(journal));
    await migrate(upgraded.db, { migrationsFolder: folder });
    const projectRepository = createPostgresProjectRepository(upgraded.db);
    const project = await projectRepository.create(alice.subject, profile);
    await migrate(upgraded.db, { migrationsFolder: 'src/db/migrations' });
    await migrate(upgraded.db, { migrationsFolder: 'src/db/migrations' });
    expect(await projectRepository.get(alice.subject, project.id)).toEqual(
      project,
    );
    const parsed = await parseEml(fixture, new AbortController().signal);
    const emailRepository = createPostgresEmailRepository(upgraded.db);
    const imported = await emailRepository.import(context(), {
      projectId: project.id,
      projectVersion: project.version,
      authorized: true,
      subject: parsed.subject,
      body: parsed.body,
      contentHash: parsed.contentHash,
      identityHash: parsed.identityHash,
    });
    expect(imported.duplicate).toBe(false);
    expect(
      await emailRepository.getOwned(
        alice.subject,
        project.id,
        imported.email.id,
      ),
    ).toEqual(imported.email);
  } finally {
    await upgraded.close();
    for (const file of [...oldFiles, 'meta/_journal.json'])
      if (existsSync(join(folder, file))) unlinkSync(join(folder, file));
    if (existsSync(join(folder, 'meta'))) rmdirSync(join(folder, 'meta'));
    rmdirSync(folder);
  }
});

it('rolls back an import cancelled while its owned project lock is waiting', async () => {
  const { platform } = compose();
  const project = await platform.create(context(), profile);
  const lock = await database.pool.connect();
  const before = await database.db
    .select({ count: sql<number>`count(*)::int` })
    .from(importedEmails);
  const controller = new AbortController();
  let pending: Promise<unknown> | undefined;
  try {
    await lock.query('begin');
    await lock.query('select id from projects where id = $1 for update', [
      project.id,
    ]);
    pending = createPostgresEmailRepository(database.db).import(
      { ...context(), signal: controller.signal },
      {
        projectId: project.id,
        projectVersion: 1,
        authorized: true,
        identityHash: 'c'.repeat(64),
        contentHash: 'd'.repeat(64),
        subject: 'Cancelled private content',
        body: 'Never stored',
      },
    );
    const rejected = expect(pending).rejects.toThrow();
    let waiting = false;
    for (let attempt = 0; attempt < 50 && !waiting; attempt++) {
      const state = await database.pool.query(
        "select 1 from pg_stat_activity where application_name = 'rai' and wait_event_type = 'Lock'",
      );
      waiting = state.rowCount! > 0;
      if (!waiting) await delay(10);
    }
    expect(waiting).toBe(true);
    controller.abort();
    await lock.query('rollback');
    await rejected;
    const after = await database.db
      .select({ count: sql<number>`count(*)::int` })
      .from(importedEmails);
    expect(after).toEqual(before);
  } finally {
    await lock.query('rollback');
    lock.release();
    await pending?.catch(() => {});
  }
});

it('persists a REST import, reimports through MCP, and retains provenance across pool restart', async () => {
  const composition = compose();
  const app = createApp({ logger, readiness: database, ...composition });
  const server = createMcpServer({
    platform: composition.platform,
    actor: alice,
  });
  const client = new Client({ name: 'email-integration', version: '1' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(st);
    await client.connect(ct);
    const project = await composition.platform.create(context(), profile);
    const response = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/emails/import`,
      headers: { authorization: 'Bearer ' + aliceToken },
      payload: { authorized: true, eml: fixture },
    });
    expect(response.statusCode).toBe(200);
    const first = response.json<WorkflowOutput<'importEmail'>>();
    const lookup: EmailLookup = createPostgresEmailRepository(database.db);
    const stored = await lookup.getOwned(
      alice.subject,
      project.id,
      first.email.id,
    );
    expect(stored).toEqual(first.email);
    const draft = await generateDraft({
      mode: 'offline_template',
      email: stored!,
      project,
      signal: new AbortController().signal,
    });
    expect(draft.text).toContain(first.email.subject.text);
    expect(draft.usage.provider).toBe('offline_template');
    const repeated = await client.callTool({
      name: 'rai_email_import',
      arguments: { projectId: project.id, authorized: true, eml: fixture },
    });
    expect(repeated.isError).not.toBe(true);
    expect(repeated.structuredContent).toMatchObject({
      duplicate: true,
      email: first.email,
      category: 'research',
      priority: 'high',
      projectMatch: { matched: true },
    });
    await database.close();
    database = createDatabase(container.getConnectionUri(), 2000, logger);
    expect(
      await createPostgresEmailRepository(database.db).getOwned(
        alice.subject,
        project.id,
        first.email.id,
      ),
    ).toEqual(first.email);
    expect(
      await createPostgresEmailRepository(database.db).getOwned(
        bob.subject,
        project.id,
        first.email.id,
      ),
    ).toBeUndefined();
    const [link] = await database.db.select().from(projectEmails);
    expect(link).toMatchObject({
      ownerId: alice.subject,
      projectId: project.id,
      authorized: true,
      projectVersion: 1,
    });
  } finally {
    await app.close();
    await client.close();
    await server.close();
  }
});
it('atomically deduplicates concurrent imports and isolates owner/project associations', async () => {
  const { platform } = compose();
  const project = await platform.create(context(), profile);
  const message = eml('Concurrent research', 'A separate synthetic dataset');
  const results = await Promise.all(
    Array.from({ length: 5 }, () =>
      platform.run(context(), 'importEmail', {
        projectId: project.id,
        authorized: true,
        eml: message,
      }),
    ),
  );
  expect(new Set(results.map((result) => result.email.id)).size).toBe(1);
  expect(results.filter((result) => !result.duplicate)).toHaveLength(1);
  const secondProject = await platform.create(context(), profile);
  const repository = createPostgresEmailRepository(database.db);
  expect(
    await repository.getOwned(
      alice.subject,
      secondProject.id,
      results[0]!.email.id,
    ),
  ).toBeUndefined();
  const linked = await platform.run(context(), 'importEmail', {
    projectId: secondProject.id,
    authorized: true,
    eml: message,
  });
  expect(linked.email).toEqual(results[0]!.email);
  const foreign = await platform.create(context(bob), profile);
  const own = await platform.run(context(bob), 'importEmail', {
    projectId: foreign.id,
    authorized: true,
    eml: message,
  });
  expect(own.duplicate).toBe(false);
  expect(own.email.id).not.toBe(linked.email.id);
  await expect(
    database.db.insert(projectEmails).values({
      ownerId: bob.subject,
      projectId: project.id,
      emailId: own.email.id,
      projectVersion: 1,
      authorized: true,
    }),
  ).rejects.toThrow();
  await expect(
    database.db.insert(projectEmails).values({
      ownerId: alice.subject,
      projectId: project.id,
      emailId: own.email.id,
      projectVersion: 1,
      authorized: true,
    }),
  ).rejects.toThrow();
});
it('rejects stale/foreign repository imports and rolls back without inserting private data', async () => {
  const { platform } = compose();
  const project = await platform.create(context(), profile);
  const repository = createPostgresEmailRepository(database.db);
  const input = {
    projectId: project.id,
    projectVersion: 2,
    authorized: true as const,
    identityHash: 'a'.repeat(64),
    contentHash: 'b'.repeat(64),
    subject: 'Rejected private data',
    body: 'Never stored',
  };
  const before = await database.db
    .select({ count: sql<number>`count(*)::int` })
    .from(importedEmails);
  await expect(repository.import(context(), input)).rejects.toMatchObject({
    code: 'STALE_PROJECT',
  });
  await expect(
    repository.import(context(bob), { ...input, projectVersion: 1 }),
  ).rejects.toMatchObject({ code: 'PROJECT_NOT_FOUND' });
  const after = await database.db
    .select({ count: sql<number>`count(*)::int` })
    .from(importedEmails);
  expect(after).toEqual(before);
});
