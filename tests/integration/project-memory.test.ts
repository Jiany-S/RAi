import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabase } from '../../src/db/client.js';
import { createPostgresProjectRepository } from '../../src/db/repositories/projects.js';
import { createLogger } from '../../src/observability/logger.js';
import {
  createPostgresMemoryRepository,
  type LockedSourceAuthority,
} from '../../src/domain/project-memory/postgres.js';
import { createMemoryService } from '../../src/domain/project-memory/service.js';
import { hashMemory } from '../../src/domain/project-memory/extract.js';
import { selectedDocumentSchema } from '../../src/domain/project-memory/contracts.js';
import { memoryFixture } from '../helpers/memory.js';
import { alice, bob, context, profile } from '../helpers/platform.js';

let container: StartedPostgreSqlContainer;
let database: ReturnType<typeof createDatabase>;
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  database = createDatabase(
    container.getConnectionUri(),
    5000,
    createLogger('silent'),
  );
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
  await database.pool.query('INSERT INTO users(id) VALUES($1),($2)', [
    alice.subject,
    bob.subject,
  ]);
  await database.pool.query(
    'CREATE TABLE test_selected_sources (id uuid PRIMARY KEY,owner_id uuid,project_id uuid,body jsonb)',
  );
});
afterAll(async () => {
  await database?.close();
  await container?.stop();
});
it('a concurrent committed revocation wins a waiting review instead of publishing stale facts', async () => {
  const f = await setup(),
    holder = await database.pool.connect();
  let entered!: () => void;
  const waiting = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const gated: LockedSourceAuthority = {
    async read(client, ctx, projectId, documentId) {
      entered();
      return authority.read(client, ctx, projectId, documentId);
    },
  };
  try {
    await holder.query('BEGIN');
    await holder.query(
      'UPDATE test_selected_sources SET body=$2::jsonb WHERE id=$1',
      [
        f.document.id,
        JSON.stringify({ ...f.document, available: false, epoch: 2 }),
      ],
    );
    const service = createMemoryService(
      createPostgresMemoryRepository(database.pool, gated),
    );
    const outcome = service.review(context(), f.request());
    await waiting;
    await holder.query('COMMIT');
    await expect(outcome).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' });
    expect(
      (
        await createPostgresProjectRepository(database.db).get(
          alice.subject,
          f.project.id,
        )
      )?.version,
    ).toBe(1);
  } finally {
    await holder.query('ROLLBACK');
    holder.release();
  }
});
it('cancellation during source verification leaves profile and decision storage unchanged', async () => {
  const f = await setup(),
    controller = new AbortController();
  const cancelling: LockedSourceAuthority = {
    async read(client, ctx, projectId, documentId) {
      const doc = await authority.read(client, ctx, projectId, documentId);
      controller.abort();
      return doc;
    },
  };
  const service = createMemoryService(
    createPostgresMemoryRepository(database.pool, cancelling),
  );
  await expect(
    service.review({ ...context(), signal: controller.signal }, f.request()),
  ).rejects.toMatchObject({ code: 'CANCELLED' });
  expect(
    (
      await createPostgresProjectRepository(database.db).get(
        alice.subject,
        f.project.id,
      )
    )?.version,
  ).toBe(1);
  expect(
    (
      await database.pool.query(
        'SELECT * FROM memory_decisions WHERE project_id=$1',
        [f.project.id],
      )
    ).rowCount,
  ).toBe(0);
});

const authority: LockedSourceAuthority = {
  async read(client, ctx, projectId, documentId) {
    const result = await client.query<{ body: unknown }>(
      'SELECT body FROM test_selected_sources WHERE owner_id=$1 AND project_id=$2 AND id=$3 FOR UPDATE',
      [ctx.actor.subject, projectId, documentId],
    );
    return result.rows[0]
      ? selectedDocumentSchema.parse(result.rows[0].body)
      : undefined;
  },
};
async function setup() {
  const project = await createPostgresProjectRepository(database.db).create(
    alice.subject,
    profile,
  );
  const document = { ...memoryFixture().document, projectId: project.id };
  await database.pool.query(
    "INSERT INTO selected_documents(id,owner_id,provider,provider_item_id) VALUES($1,$2,'manual_zip',$3)",
    [document.id, alice.subject, document.id],
  );
  await database.pool.query(
    'INSERT INTO document_selections(id,owner_id,project_id,document_id,epoch) VALUES($1,$2,$3,$4,0)',
    [document.selectionId, alice.subject, project.id, document.id],
  );
  await database.pool.query(
    'INSERT INTO test_selected_sources VALUES ($1,$2,$3,$4::jsonb)',
    [document.id, alice.subject, project.id, JSON.stringify(document)],
  );
  const service = createMemoryService(
    createPostgresMemoryRepository(database.pool, authority),
  );
  const proposals = (
    await service.ingest(context(), {
      projectId: project.id,
      documentId: document.id,
      expectedProjectVersion: 1,
    })
  ).proposals;
  const request = (proposalId = proposals[0]!.id) => ({
    projectId: project.id,
    proposalId,
    decisionId: randomUUID(),
    expectedProjectVersion: 1,
    decision: 'accept',
  });
  return { project, document, service, proposals, request };
}
it('stores review and source provenance across a fresh pool and scopes every operation to its owner', async () => {
  const f = await setup(),
    request = f.request();
  expect(await f.service.review(context(), request)).toMatchObject({
    projectVersion: 2,
    state: 'accepted',
  });
  const other = createDatabase(
    container.getConnectionUri(),
    5000,
    createLogger('silent'),
  );
  try {
    const service = createMemoryService(
      createPostgresMemoryRepository(other.pool, authority),
    );
    expect(await service.review(context(), request)).toMatchObject({
      projectVersion: 2,
    });
    expect(
      await service.retrieve(context(), {
        projectId: f.project.id,
        query: 'microscopy',
      }),
    ).toHaveLength(1);
    await expect(
      service.list(context(bob), { projectId: f.project.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.review(context(bob), request)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  } finally {
    await other.close();
  }
});
it('serializes concurrent decisions and does not permit stale profile overwrite', async () => {
  const f = await setup();
  const results = await Promise.allSettled(
    f.proposals
      .slice(0, 2)
      .map((p) => f.service.review(context(), f.request(p.id))),
  );
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(
    (
      await createPostgresProjectRepository(database.db).get(
        alice.subject,
        f.project.id,
      )
    )?.version,
  ).toBe(2);
  expect(
    (
      await database.pool.query(
        'SELECT * FROM memory_decisions WHERE project_id=$1',
        [f.project.id],
      )
    ).rowCount,
  ).toBe(1);
});
it('rolls back the profile and proposal when the decision insert fails', async () => {
  const f = await setup();
  await database.pool.query(
    `CREATE FUNCTION test_memory_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$`,
  );
  await database.pool.query(
    'CREATE TRIGGER test_memory_failure BEFORE INSERT ON memory_decisions FOR EACH ROW EXECUTE FUNCTION test_memory_failure()',
  );
  try {
    await expect(
      f.service.review(context(), f.request()),
    ).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE' });
    expect(
      (
        await createPostgresProjectRepository(database.db).get(
          alice.subject,
          f.project.id,
        )
      )?.version,
    ).toBe(1);
    expect(
      (await f.service.list(context(), { projectId: f.project.id })).find(
        (p) => p.id === f.proposals[0]!.id,
      )?.state,
    ).toBe('proposed');
  } finally {
    await database.pool.query(
      'DROP TRIGGER test_memory_failure ON memory_decisions',
    );
    await database.pool.query('DROP FUNCTION test_memory_failure()');
  }
});
it('rechecks revoked authority and removes unavailable material from lexical retrieval', async () => {
  const f = await setup();
  await f.service.review(context(), f.request());
  await database.pool.query(
    'UPDATE test_selected_sources SET body=$2::jsonb WHERE id=$1',
    [
      f.document.id,
      JSON.stringify({ ...f.document, available: false, epoch: 2 }),
    ],
  );
  expect(
    await f.service.retrieve(context(), {
      projectId: f.project.id,
      query: 'microscopy',
    }),
  ).toEqual([]);
  await expect(
    f.service.review(context(), {
      ...f.request(f.proposals[1]!.id),
      expectedProjectVersion: 2,
    }),
  ).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' });
  const project = await createPostgresProjectRepository(database.db).get(
    alice.subject,
    f.project.id,
  );
  await expect(
    f.service.workflowProject(context(), project!),
  ).rejects.toMatchObject({ code: 'REVIEW_REQUIRED' });
});
it('does not write after cancellation or an already-expired deadline', async () => {
  const f = await setup();
  await expect(
    f.service.review(
      { ...context(), signal: AbortSignal.abort() },
      f.request(),
    ),
  ).rejects.toMatchObject({ code: 'CANCELLED' });
  await expect(
    f.service.ingest(
      { ...context(), deadlineAt: 0 },
      {
        projectId: f.project.id,
        documentId: f.document.id,
        expectedProjectVersion: 1,
      },
    ),
  ).rejects.toMatchObject({ code: 'CANCELLED' });
  expect(
    (
      await createPostgresProjectRepository(database.db).get(
        alice.subject,
        f.project.id,
      )
    )?.version,
  ).toBe(1);
});

it.each([false, true])(
  'persists reviewed revision recovery and original decisions (changed=%s)',
  async (changed) => {
    const f = await setup();
    const original = f.proposals[0]!;
    await f.service.review(context(), f.request(original.id));
    const content = changed
      ? f.document.content.replace(
          'Map microscopy changes',
          'Measure new microscopy changes',
        )
      : f.document.content;
    await database.pool.query(
      'UPDATE test_selected_sources SET body=$2::jsonb WHERE id=$1',
      [
        f.document.id,
        JSON.stringify({
          ...f.document,
          revision: 'r2',
          content,
          contentHash: hashMemory(content),
        }),
      ],
    );
    const next = (
      await f.service.ingest(context(), {
        projectId: f.project.id,
        documentId: f.document.id,
        expectedProjectVersion: 2,
      })
    ).proposals[0]!;
    const request = {
      ...f.request(next.id),
      expectedProjectVersion: 2,
      ...(changed ? { replaces: [original.id] } : {}),
    };
    await expect(
      f.service.review(context(), { ...request, replaces: [randomUUID()] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(
      (
        await database.pool.query(
          'SELECT * FROM memory_decisions WHERE project_id=$1',
          [f.project.id],
        )
      ).rowCount,
    ).toBe(1);
    await f.service.review(context(), request);
    const fresh = createMemoryService(
      createPostgresMemoryRepository(database.pool, authority),
    );
    const project = await createPostgresProjectRepository(database.db).get(
      alice.subject,
      f.project.id,
    );
    expect(
      project!.aims.filter((fact) => fact.source.kind === 'document'),
    ).toEqual([{ text: next.text, source: next.source }]);
    await expect(
      fresh.workflowProject(context(), project!),
    ).resolves.toMatchObject({ version: 3 });
    await expect(fresh.review(context(), request)).resolves.toMatchObject({
      projectVersion: 3,
    });
    const history = await fresh.list(context(), { projectId: f.project.id });
    expect(history.find((row) => row.id === original.id)).toMatchObject({
      state: 'superseded',
    });
    expect(history.find((row) => row.id === next.id)).toMatchObject({
      state: 'accepted',
    });
    expect(
      (
        await database.pool.query(
          'SELECT * FROM memory_decisions WHERE project_id=$1',
          [f.project.id],
        )
      ).rowCount,
    ).toBe(2);
  },
);
