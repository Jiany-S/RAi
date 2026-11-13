import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { PgBoss } from 'pg-boss';
import { syntheticDocumentPostgres } from '../helpers/selected-documents.js';
import { profile } from '../helpers/platform.js';
import { createPostgresDocumentRepository } from '../../src/documents/postgres.js';
import {
  DocumentExtractionError,
  extractDocument,
} from '../../src/documents/extract.js';
import {
  createSyncRepository,
  SYNC_RESERVATION_BYTES,
} from '../../src/sync/postgres.js';
import {
  createSyncHandler,
  initializeSyncQueue,
  startSyncWorker,
} from '../../src/sync/worker.js';
import { createLogger } from '../../src/observability/logger.js';
import {
  SYNC_QUEUE,
  SYNC_DEAD_LETTER,
  syncPayloadSchema,
} from '../../src/sync/contracts.js';

let cluster: Awaited<ReturnType<typeof syntheticDocumentPostgres>>,
  pool: Pool,
  boss: PgBoss;
const signal = () => new AbortController().signal;
beforeAll(async () => {
  cluster = await syntheticDocumentPostgres();
  pool = new Pool({ connectionString: cluster.uri, max: 5 });
  await migrate(drizzle(pool), { migrationsFolder: 'src/db/migrations' });
  await initializeSyncQueue(cluster.uri);
  boss = new PgBoss({
    connectionString: cluster.uri,
    migrate: false,
    createSchema: false,
    supervise: false,
    schedule: false,
  });
  boss.on('error', () => {});
  await boss.start();
});
afterAll(async () => {
  await boss?.stop();
  await pool?.end();
  await cluster?.stop();
});
async function fixture() {
  const actor = { subject: randomUUID() },
    projectId = randomUUID(),
    connectionId = randomUUID();
  await pool.query('INSERT INTO users(id) VALUES($1)', [actor.subject]);
  await pool.query(
    'INSERT INTO projects(id,owner_id,profile) VALUES($1,$2,$3::jsonb)',
    [projectId, actor.subject, JSON.stringify(profile)],
  );
  await pool.query(
    "INSERT INTO research_connections(id,owner_id,provider,status,scopes,consent_version,consent_at) VALUES($1,$2,'google_drive','active',ARRAY['https://www.googleapis.com/auth/drive.file'],'research-connections-v1',now())",
    [connectionId, actor.subject],
  );
  const documents = createPostgresDocumentRepository(pool),
    sync = createSyncRepository(pool);
  const selection = await documents.select(
    actor,
    {
      projectId,
      expectedProjectVersion: 1,
      connectionId,
      provider: 'google_drive',
      providerItemId: 'file',
      epoch: 1,
    },
    signal(),
  );
  return { actor, projectId, connectionId, documents, selection, sync };
}
async function queue(f: Awaited<ReturnType<typeof fixture>>) {
  await f.sync.preference(f.actor, {
    selectionId: f.selection.id,
    enabled: true,
  });
  await f.sync.dispatch();
  return (await f.sync.outbox()).find((p) => p.ownerId === f.actor.subject)!;
}
it('finishes extraction failure as partial, keeps opt-in consent, and recovers within the daily budget', async () => {
  const f = await fixture();
  await f.documents.commit(
    f.actor,
    f.selection,
    { revision: '3', observedAt: new Date().toISOString(), mode: 'fixture' },
    await extractDocument(
      {
        bytes: Buffer.from('Aims: synthetic cached source'),
        mediaType: 'text/plain',
      },
      { signal: signal() },
    ),
    null,
    signal(),
  );
  const p = await queue(f);
  expect(p).toBeDefined();
  const handler = createSyncHandler({
    repository: f.sync,
    connections: {
      credential: async () => ({
        credentials: { accessToken: 'synthetic-only-access' },
        epoch: 1,
      }),
    },
    documents: {
      async syncGoogle(actor, id, context) {
        const selected = await f.documents.loadSelection(
          actor,
          String(id),
          context.signal,
        );
        await f.documents.setExtractionUnavailable(
          actor,
          selected,
          '4',
          context.signal,
        );
        throw new DocumentExtractionError('INVALID_UTF8');
      },
    },
  });
  await handler(p, signal());
  const preferences = await f.sync.list(f.actor);
  expect(preferences).toHaveLength(1);
  expect(preferences[0]).toMatchObject({
    enabled: true,
    state: 'partial',
    error_code: 'EXTRACTION_FAILED',
    last_success_at: null,
  });
  expect(
    await f.documents.read(f.actor, f.selection.id, signal()),
  ).toBeUndefined();
  expect(
    (await f.sync.unsettled()).find((row) => row.attemptId === p.attemptId),
  ).toBeUndefined();
  await pool.query(
    "UPDATE sync_preferences SET next_run_at=clock_timestamp()-interval '1 minute' WHERE owner_id=$1",
    [f.actor.subject],
  );
  await f.sync.dispatch();
  // One conservative reservation consumes 60 MiB of the 90 MiB daily cap.
  // Recovery must respect that limit rather than promising another same-day job.
  expect((await f.sync.list(f.actor))[0]).toMatchObject({
    enabled: true,
    state: 'paused',
    error_code: 'QUOTA_EXCEEDED',
  });
  // Simulate the next day's independent ledger in this disposable test database.
  await pool.query(
    'UPDATE sync_daily_budgets SET day=day-1 WHERE owner_id=$1',
    [f.actor.subject],
  );
  await pool.query(
    "UPDATE sync_preferences SET next_run_at=clock_timestamp()-interval '1 minute' WHERE owner_id=$1",
    [f.actor.subject],
  );
  await f.sync.dispatch();
  const next = (await f.sync.outbox()).find(
    (row) => row.ownerId === f.actor.subject && row.attemptId !== p.attemptId,
  );
  expect(next).toBeDefined();
  const claim = await f.sync.claim(next!);
  expect(claim).toBeDefined();
  expect(claim?.selectionRevision).toBe(
    (await f.documents.loadSelection(f.actor, f.selection.id, signal()))
      .revision,
  );
});
it('starts with sync disabled, dispatches once under concurrent ticks, and persists a strict ID-only outbox across restart', async () => {
  const f = await fixture();
  expect(await f.sync.list(f.actor)).toEqual([]);
  await f.sync.preference(f.actor, {
    selectionId: f.selection.id,
    enabled: true,
  });
  await Promise.all([f.sync.dispatch(), f.sync.dispatch()]);
  const rows = (await f.sync.outbox()).filter(
    (p) => p.ownerId === f.actor.subject,
  );
  expect(rows).toHaveLength(1);
  expect(
    syncPayloadSchema.safeParse({ ...rows[0], accessToken: 'forbidden' })
      .success,
  ).toBe(false);
  const p = rows[0]!;
  expect(await boss.send(SYNC_QUEUE, p, { id: p.attemptId })).toBe(p.attemptId);
  // Crash after enqueue, before marking the outbox: stable UUID deduplicates replay.
  await boss.stop();
  boss = new PgBoss({
    connectionString: cluster.uri,
    migrate: false,
    createSchema: false,
    supervise: false,
    schedule: false,
  });
  boss.on('error', () => {});
  await boss.start();
  expect(await boss.send(SYNC_QUEUE, p, { id: p.attemptId })).toBeNull();
  await f.sync.sent(p);
  expect(
    (await f.sync.outbox()).filter((p) => p.ownerId === f.actor.subject),
  ).toEqual([]);
  expect(await boss.findJobs(SYNC_QUEUE, { id: p.attemptId })).toHaveLength(1);
});
// Pins the application clock relative to the database clock, so skew is
// simulated deterministically regardless of the host and container clocks.
async function skewAppClock(offsetMs: number) {
  const { now } = (
    await pool.query<{ now: Date }>('SELECT clock_timestamp() AS now')
  ).rows[0]!;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now.getTime() + offsetMs);
}
it('dispatches a preference due by the database clock while the application clock lags behind', async () => {
  const f = await fixture();
  await f.sync.preference(f.actor, {
    selectionId: f.selection.id,
    enabled: true,
  });
  await skewAppClock(-60_000);
  try {
    expect(await f.sync.dispatch()).toBeGreaterThanOrEqual(1);
  } finally {
    vi.useRealTimers();
  }
  expect(
    (await f.sync.outbox()).filter((p) => p.ownerId === f.actor.subject),
  ).toHaveLength(1);
});
it('fences pause and disconnect before credential refresh, and rejects forged owners', async () => {
  const f = await fixture(),
    p = await queue(f),
    credential = vi.fn();
  const handler = createSyncHandler({
    repository: f.sync,
    connections: { credential },
    documents: { syncGoogle: vi.fn() },
  });
  await f.sync.preference(f.actor, {
    selectionId: f.selection.id,
    enabled: false,
  });
  await handler(p, signal());
  expect(credential).not.toHaveBeenCalled();
  await expect(
    f.sync.claim({ ...p, ownerId: randomUUID() }),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  const g = await fixture(),
    q = await queue(g);
  await pool.query(
    "UPDATE research_connections SET status='revoked',epoch=epoch+1 WHERE id=$1",
    [g.connectionId],
  );
  await createSyncHandler({
    repository: g.sync,
    connections: { credential },
    documents: { syncGoogle: vi.fn() },
  })(q, signal());
  expect(credential).not.toHaveBeenCalled();
});
it('prevents an in-flight document/checkpoint commit and late status after pause', async () => {
  const f = await fixture(),
    p = await queue(f),
    claim = await f.sync.claim(p);
  expect(claim).toBeDefined();
  const expected = await f.documents.loadSelection(
    f.actor,
    f.selection.id,
    signal(),
  );
  await f.sync.preference(f.actor, {
    selectionId: f.selection.id,
    enabled: false,
  });
  await expect(
    f.documents.commit(
      f.actor,
      expected,
      { revision: '1', observedAt: new Date().toISOString(), mode: 'fixture' },
      await extractDocument(
        { bytes: Buffer.from('Aims: synthetic'), mediaType: 'text/plain' },
        { signal: signal() },
      ),
      null,
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'AUTHORITY_CHANGED' });
  expect(await f.sync.finish(p, claim!.leaseId, 'succeeded')).toBe(false);
  expect((await f.sync.list(f.actor))[0]).toMatchObject({
    enabled: false,
    state: 'paused',
    last_success_at: null,
  });
  expect(
    await f.documents.read(f.actor, f.selection.id, signal()),
  ).toBeUndefined();
  expect(
    await f.documents.checkpoint(f.actor, f.selection.id, signal()),
  ).toBeNull();
});
it('recovers expired leases, serializes duplicate claims, and rejects a stale worker completion', async () => {
  const f = await fixture(),
    p = await queue(f),
    claim = await f.sync.claim(p);
  await expect(f.sync.claim(p)).rejects.toMatchObject({
    code: 'CONCURRENCY_LIMIT',
  });
  await pool.query(
    "UPDATE sync_attempts SET lease_until=now()-interval '1 second' WHERE id=$1",
    [p.attemptId],
  );
  const replacement = await createSyncRepository(pool).claim(p);
  expect(replacement?.leaseId).not.toBe(claim?.leaseId);
  expect(await f.sync.finish(p, claim!.leaseId, 'succeeded')).toBe(false);
  expect(await f.sync.finish(p, replacement!.leaseId, 'succeeded')).toBe(true);
  expect(await f.sync.claim(p)).toBeUndefined();
});
it('does not reset the daily owner budget on enable/retry or reserve more than the transfer ceiling', async () => {
  const f = await fixture(),
    p = await queue(f),
    claim = await f.sync.claim(p);
  await f.sync.finish(p, claim!.leaseId, 'succeeded');
  await f.sync.preference(f.actor, {
    selectionId: f.selection.id,
    enabled: true,
  });
  await f.sync.dispatch();
  expect((await f.sync.list(f.actor))[0]).toMatchObject({
    state: 'paused',
    error_code: 'QUOTA_EXCEEDED',
  });
  expect(
    (
      await pool.query(
        'SELECT jobs,reserved_bytes FROM sync_daily_budgets WHERE owner_id=$1',
        [f.actor.subject],
      )
    ).rows,
  ).toEqual([{ jobs: 1, reserved_bytes: SYNC_RESERVATION_BYTES }]);
});
it('commits the immutable version and checkpoint once, then ignores duplicate delivery without refresh', async () => {
  const f = await fixture(),
    p = await queue(f),
    credential = vi.fn(async () => ({
      epoch: 1,
      credentials: { accessToken: 'synthetic' },
    }));
  const syncGoogle = vi.fn(async () => {
    const selected = await f.documents.loadSelection(
      f.actor,
      f.selection.id,
      signal(),
    );
    const document = await f.documents.commit(
      f.actor,
      selected,
      { revision: '1', observedAt: new Date().toISOString(), mode: 'fixture' },
      await extractDocument(
        { bytes: Buffer.from('Aims: synthetic'), mediaType: 'text/plain' },
        { signal: signal() },
      ),
      { revision: 'a'.repeat(40) },
      signal(),
    );
    return { status: 'updated' as const, document };
  });
  const handler = createSyncHandler({
    repository: f.sync,
    connections: { credential },
    documents: { syncGoogle },
  });
  await handler(p, signal());
  await handler(p, signal());
  expect(credential).toHaveBeenCalledTimes(1);
  expect(syncGoogle).toHaveBeenCalledTimes(1);
  expect((await f.sync.list(f.actor))[0]?.state).toBe('succeeded');
  expect(
    await f.documents.checkpoint(f.actor, f.selection.id, signal()),
  ).toEqual({ revision: 'a'.repeat(40) });
  expect(
    (
      await pool.query(
        'SELECT count(*)::int AS n FROM selected_document_versions WHERE document_id=$1',
        [f.selection.documentId],
      )
    ).rows[0]?.n,
  ).toBe(1);
});
it('bounds retries and retains a dead-letter record using the real queue', async () => {
  const id = randomUUID();
  await boss.send(
    SYNC_QUEUE,
    { synthetic: true },
    { id, retryLimit: 0, deadLetter: SYNC_DEAD_LETTER },
  );
  // Fetch by priority in this isolated queue; clear only jobs in this disposable DB.
  const jobs = await boss.fetch(SYNC_QUEUE, { batchSize: 100 });
  const job = jobs.find((j) => j.id === id)!;
  expect(job).toBeDefined();
  await boss.fail(
    SYNC_QUEUE,
    { id: job.id, retryCount: job.retryCount },
    { code: 'SYNTHETIC_FAILURE' },
  );
  expect((await boss.getJobById(SYNC_QUEUE, id))?.state).toBe('failed');
  expect(
    (await boss.findJobs(SYNC_DEAD_LETTER)).some((j) => j.sourceId === id),
  ).toBe(true);
});
it('runs source commits and readiness under the sync capability, without proof issuance or version mutation', async () => {
  const f = await fixture(),
    p = await queue(f);
  await pool.query(await readFile('deploy/database-roles.sql', 'utf8'));
  const url = new URL(cluster.uri);
  url.searchParams.set('options', '-c role=rai_sync_runtime');
  const runtime = new Pool({ connectionString: url.href });
  try {
    const repo = createSyncRepository(runtime),
      claim = await repo.claim(p);
    expect(claim).toBeDefined();
    const docs = createPostgresDocumentRepository(runtime),
      selected = await docs.loadSelection(f.actor, f.selection.id, signal());
    await docs.commit(
      f.actor,
      selected,
      { revision: '1', observedAt: new Date().toISOString(), mode: 'fixture' },
      await extractDocument(
        { bytes: Buffer.from('Synthetic'), mediaType: 'text/plain' },
        { signal: signal() },
      ),
      null,
      signal(),
    );
    await expect(
      runtime.query(
        'UPDATE selected_document_versions SET content_hash=content_hash',
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('INSERT INTO human_review_proofs DEFAULT VALUES'),
    ).rejects.toMatchObject({ code: '42501' });
    await repo.finish(p, claim!.leaseId, 'succeeded');
  } finally {
    await runtime.end();
  }
});
it('starts the real queue consumer using only runtime privileges and completes a queued selection', async () => {
  const f = await fixture();
  await f.sync.preference(f.actor, {
    selectionId: f.selection.id,
    enabled: true,
  });
  await pool.query(await readFile('deploy/database-roles.sql', 'utf8'));
  const url = new URL(cluster.uri);
  url.searchParams.set('options', '-c role=rai_sync_runtime');
  const runtime = new Pool({ connectionString: url.href }),
    repo = createSyncRepository(runtime),
    docs = createPostgresDocumentRepository(runtime);
  const worker = await startSyncWorker({
    connectionString: url.href,
    repository: repo,
    logger: createLogger('silent'),
    connections: {
      async credential() {
        return { epoch: 1, credentials: { accessToken: 'synthetic' } };
      },
    },
    documents: {
      async syncGoogle(actor, id, operation) {
        if (typeof id !== 'string')
          throw new Error('INVALID_SYNTHETIC_SELECTION');
        const selected = await docs.loadSelection(actor, id, operation.signal);
        expect(selected.revision).toBe(operation.selectionRevision);
        const document = await docs.commit(
          actor,
          selected,
          {
            revision: '1',
            observedAt: new Date().toISOString(),
            mode: 'fixture',
          },
          await extractDocument(
            {
              bytes: Buffer.from('Aims: synthetic queue consumer'),
              mediaType: 'text/plain',
            },
            { signal: operation.signal },
          ),
          null,
          operation.signal,
        );
        return { status: 'updated', document };
      },
    },
  });
  try {
    await expect
      .poll(async () => (await f.sync.list(f.actor))[0]?.state, {
        timeout: 10000,
      })
      .toBe('succeeded');
  } finally {
    await worker.stop();
    await runtime.end();
  }
});
