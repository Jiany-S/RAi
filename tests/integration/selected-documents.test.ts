import { afterAll, beforeAll, expect, it } from 'vitest';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { syntheticDocumentPostgres } from '../helpers/selected-documents.js';
import { alice, bob } from '../helpers/platform.js';
import { createPostgresDocumentRepository } from '../../src/documents/postgres.js';
import { extractDocument } from '../../src/documents/extract.js';
import type { DocumentSelection } from '../../src/documents/contracts.js';

let cluster: Awaited<ReturnType<typeof syntheticDocumentPostgres>>;
let pool: Pool;
const signal = () => new AbortController().signal;
const source = (revision = 'remote-1') => ({
  revision,
  observedAt: '2026-10-26T00:00:00Z',
  mode: 'fixture' as const,
});
const extract = (text = 'Synthetic document text') =>
  extractDocument(
    { bytes: Buffer.from(text), mediaType: 'text/plain' },
    { signal: signal() },
  );
const cursor = { revision: 'a'.repeat(40) };
async function fixture(owner = alice) {
  const project = randomUUID(),
    connection = randomUUID();
  await pool.query(
    'INSERT INTO projects(id,owner_id,profile) VALUES($1,$2,$3)',
    [project, owner.subject, {}],
  );
  await pool.query(
    "INSERT INTO research_connections(id,owner_id,provider,status,epoch) VALUES($1,$2,'google_drive','active',1)",
    [connection, owner.subject],
  );
  const repository = createPostgresDocumentRepository(pool);
  const selection = await repository.select(
    owner,
    {
      projectId: project,
      expectedProjectVersion: 1,
      connectionId: connection,
      provider: 'google_drive',
      providerItemId: 'synthetic-file',
      epoch: 1,
    },
    signal(),
  );
  return { repository, selection, project, connection };
}
beforeAll(async () => {
  cluster = await syntheticDocumentPostgres();
  pool = new Pool({
    connectionString: cluster.uri,
    max: 5,
    connectionTimeoutMillis: 2000,
    query_timeout: 5000,
  });
  await migrate(drizzle(pool), { migrationsFolder: 'src/db/migrations' });
  // CLEARLY SYNTHETIC minimal fixtures mirroring only required PR #51 names.
  // Not a migration, identity implementation, real account or compatibility claim.
  await pool.query(`CREATE TABLE users(id uuid PRIMARY KEY,status text NOT NULL DEFAULT 'active');
    CREATE TABLE research_connections(id uuid PRIMARY KEY,owner_id uuid NOT NULL REFERENCES users(id),provider text NOT NULL,status text NOT NULL,epoch integer NOT NULL,expires_at timestamptz,UNIQUE(owner_id,id));`);
  await pool.query('INSERT INTO users(id) VALUES($1),($2)', [
    alice.subject,
    bob.subject,
  ]);
  await pool.query(
    await readFile('docs/proposals/selected-documents-storage.sql', 'utf8'),
  );
});
afterAll(async () => {
  await pool?.end();
  await cluster?.stop();
});

it('persists current content/provenance across pool restart and rejects foreign IDs', async () => {
  const { repository, selection } = await fixture();
  const expected = await repository.commit(
    alice,
    selection,
    source(),
    await extract(),
    cursor,
    signal(),
  );
  expect(expected).toMatchObject({
    id: selection.documentId,
    selectionId: selection.id,
    content: 'Synthetic document text',
    mode: 'fixture',
    selected: true,
    available: true,
  });
  await pool.end();
  pool = new Pool({
    connectionString: cluster.uri,
    max: 5,
    connectionTimeoutMillis: 2000,
    query_timeout: 5000,
  });
  const reopened = createPostgresDocumentRepository(pool);
  expect(await reopened.read(alice, selection.id, signal())).toEqual(expected);
  await expect(
    reopened.read(bob, selection.id, signal()),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(
    reopened.loadSelection(bob, selection.id, signal()),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await reopened.checkpoint(alice, selection.id, signal())).toEqual(
    cursor,
  );
});
it('deduplicates concurrent identical revisions and rejects changed hashes atomically', async () => {
  const { repository, selection } = await fixture(),
    content = await extract();
  const results = await Promise.all([
    repository.commit(alice, selection, source(), content, cursor, signal()),
    repository.commit(alice, selection, source(), content, cursor, signal()),
  ]);
  expect(results[0]).toEqual(results[1]);
  expect(
    (
      await pool.query(
        'SELECT count(*)::int AS count FROM selected_document_versions WHERE owner_id=$1 AND document_id=$2',
        [alice.subject, selection.documentId],
      )
    ).rows[0].count,
  ).toBe(1);
  await expect(
    repository.commit(
      alice,
      selection,
      source(),
      await extract('Changed payload same remote revision'),
      { revision: 'b'.repeat(40) },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
  expect(await repository.checkpoint(alice, selection.id, signal())).toEqual(
    cursor,
  );
});
it('rolls back version, current pointer and checkpoint when a later write fails', async () => {
  const { repository, selection } = await fixture();
  await pool.query(
    "CREATE FUNCTION synthetic_checkpoint_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.checkpoint IS NOT NULL THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER synthetic_checkpoint_failure BEFORE UPDATE ON document_selections FOR EACH ROW EXECUTE FUNCTION synthetic_checkpoint_failure();",
  );
  try {
    await expect(
      repository.commit(
        alice,
        selection,
        source(),
        await extract(),
        cursor,
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE' });
    expect(
      await repository.read(alice, selection.id, signal()),
    ).toBeUndefined();
    expect(
      await repository.checkpoint(alice, selection.id, signal()),
    ).toBeNull();
    expect(
      (
        await pool.query(
          'SELECT count(*)::int AS count FROM selected_document_versions WHERE document_id=$1',
          [selection.documentId],
        )
      ).rows[0].count,
    ).toBe(0);
  } finally {
    await pool.query(
      'DROP TRIGGER synthetic_checkpoint_failure ON document_selections; DROP FUNCTION synthetic_checkpoint_failure();',
    );
  }
});
it('disconnect wins a blocked in-flight commit and later reconnect requires a fresh epoch', async () => {
  const { repository, selection, connection, project } = await fixture();
  const blocker = await pool.connect();
  try {
    await blocker.query('BEGIN');
    await blocker.query(
      "UPDATE research_connections SET status='revoked',epoch=2 WHERE id=$1",
      [connection],
    );
    const pending = repository.commit(
      alice,
      selection,
      source(),
      await extract(),
      cursor,
      signal(),
    );
    await blocker.query('COMMIT');
    await expect(pending).rejects.toMatchObject({ code: 'AUTHORITY_CHANGED' });
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
  }
  await pool.query(
    "UPDATE research_connections SET status='active' WHERE id=$1",
    [connection],
  );
  const next = await repository.select(
    alice,
    {
      projectId: project,
      expectedProjectVersion: 1,
      connectionId: connection,
      provider: 'google_drive',
      providerItemId: 'synthetic-file',
      epoch: 2,
    },
    signal(),
  );
  expect(next.id).toBe(selection.id);
  expect(next.revision).toBe(selection.revision + 1);
  await expect(
    repository.commit(
      alice,
      selection,
      source(),
      await extract(),
      cursor,
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'AUTHORITY_CHANGED' });
  expect(
    (
      await repository.commit(
        alice,
        next,
        source(),
        await extract(),
        cursor,
        signal(),
      )
    ).epoch,
  ).toBe(2);
});
it('unselect and deletion suppress current retrieval and checkpoint reuse', async () => {
  const { repository, selection } = await fixture();
  await repository.commit(
    alice,
    selection,
    source(),
    await extract(),
    cursor,
    signal(),
  );
  await repository.setUnavailable(alice, selection, signal());
  expect(await repository.read(alice, selection.id, signal())).toBeUndefined();
  expect(await repository.checkpoint(alice, selection.id, signal())).toBeNull();
  await repository.unselect(alice, selection.id, signal());
  await expect(
    repository.read(alice, selection.id, signal()),
  ).rejects.toMatchObject({ code: 'AUTHORITY_CHANGED' });
  await expect(
    repository.commit(
      alice,
      selection,
      source('remote-2'),
      await extract(),
      cursor,
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'AUTHORITY_CHANGED' });
});
it('disabled owner accounts block content and commits', async () => {
  const { repository, selection } = await fixture(bob);
  await repository.commit(
    bob,
    selection,
    source(),
    await extract(),
    cursor,
    signal(),
  );
  await pool.query("UPDATE users SET status='disabled' WHERE id=$1", [
    bob.subject,
  ]);
  try {
    await expect(
      repository.read(bob, selection.id, signal()),
    ).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' });
    await expect(
      repository.commit(
        bob,
        selection,
        source('new'),
        await extract(),
        cursor,
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' });
  } finally {
    await pool.query("UPDATE users SET status='active' WHERE id=$1", [
      bob.subject,
    ]);
  }
});
it('uses null connection and epoch zero for manual ZIP without forged provider credentials', async () => {
  const { project, repository } = await fixture();
  const selected = await repository.select(
    alice,
    {
      projectId: project,
      expectedProjectVersion: 1,
      connectionId: null,
      provider: 'manual_zip',
      providerItemId: 'upload-sha256:' + 'f'.repeat(64),
      epoch: 0,
    },
    signal(),
  );
  const doc = await repository.commit(
    alice,
    selected,
    {
      ...source('f'.repeat(64)),
      mode: 'manual',
      providerPath: 'project/main.tex',
      providerMediaType: 'text/x-tex',
    },
    await extract(),
    null,
    signal(),
  );
  expect(doc).toMatchObject({
    connectionId: null,
    epoch: 0,
    provider: 'manual_zip',
    mode: 'manual',
    providerPath: 'project/main.tex',
    providerMediaType: 'text/x-tex',
  });
});

it('allows removal after disconnect without returning content or requiring a provider credential', async () => {
  const { repository, selection, connection } = await fixture();
  await repository.commit(
    alice,
    selection,
    source(),
    await extract(),
    cursor,
    signal(),
  );
  await pool.query(
    "UPDATE research_connections SET status='revoked',epoch=epoch+1 WHERE id=$1",
    [connection],
  );
  await expect(
    repository.read(alice, selection.id, signal()),
  ).rejects.toMatchObject({ code: 'AUTHORITY_CHANGED' });
  await repository.unselect(alice, selection.id, signal());
  await repository.unselect(alice, selection.id, signal());
  const row = (
    await pool.query(
      'SELECT enabled,checkpoint FROM document_selections WHERE id=$1',
      [selection.id],
    )
  ).rows[0];
  expect(row).toEqual({ enabled: false, checkpoint: null });
});
it('rejects arbitrary cursor secrets, invalid extraction hashes and aborted writes', async () => {
  const { repository, selection } = await fixture();
  await expect(
    repository.commit(
      alice,
      selection,
      source(),
      await extract(),
      { accessToken: 'dummy-not-a-real-secret' },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  await expect(
    repository.commit(
      alice,
      selection,
      source(),
      { ...(await extract()), contentHash: '0'.repeat(64) },
      null,
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  const abort = new AbortController();
  abort.abort();
  await expect(
    repository.commit(
      alice,
      selection,
      source(),
      await extract(),
      cursor,
      abort.signal,
    ),
  ).rejects.toMatchObject({ code: 'CANCELLED' });
  expect(await repository.read(alice, selection.id, signal())).toBeUndefined();
});
it('rejects a foreign expected selection even when its fields are structurally valid', async () => {
  const { repository, selection } = await fixture();
  const foreign: DocumentSelection = { ...selection, ownerId: bob.subject };
  await expect(
    repository.commit(
      alice,
      foreign,
      source(),
      await extract(),
      cursor,
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
});

it('lists only owned project selection metadata with stable bounded pagination', async () => {
  const { repository, project, connection, selection } = await fixture();
  const other = await repository.select(
    alice,
    {
      projectId: project,
      expectedProjectVersion: 1,
      connectionId: connection,
      provider: 'google_drive',
      providerItemId: 'other-file',
      epoch: 1,
    },
    signal(),
  );
  const page = await repository.list(
    alice,
    { projectId: project, limit: 1 },
    signal(),
  );
  expect(page.selections).toHaveLength(1);
  expect(page.nextCursor).toBe(page.selections[0]?.id);
  const next = await repository.list(
    alice,
    { projectId: project, limit: 1, after: page.nextCursor! },
    signal(),
  );
  expect(next.nextCursor).toBeUndefined();
  expect(
    new Set([...page.selections, ...next.selections].map((row) => row.id)),
  ).toEqual(new Set([selection.id, other.id]));
  expect(JSON.stringify(page)).not.toContain('content');
  expect(JSON.stringify(page)).not.toContain('accessToken');
  await expect(
    repository.list(bob, { projectId: project, limit: 10 }, signal()),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
});
it('keeps owned revoked selection inventory visible without exposing source content', async () => {
  const { repository, project, connection, selection } = await fixture();
  await pool.query(
    "UPDATE research_connections SET status='revoked',epoch=epoch+1 WHERE id=$1",
    [connection],
  );
  expect(
    (await repository.list(alice, { projectId: project, limit: 10 }, signal()))
      .selections[0]?.id,
  ).toBe(selection.id);
  await expect(
    repository.loadSelection(alice, selection.id, signal()),
  ).rejects.toMatchObject({ code: 'AUTHORITY_CHANGED' });
});

it('stores an update once with a new current pointer and checkpoint while preserving immutable history', async () => {
  const { repository, selection } = await fixture();
  await repository.commit(
    alice,
    selection,
    source(),
    await extract(),
    cursor,
    signal(),
  );
  const current = await repository.commit(
    alice,
    selection,
    source('remote-2'),
    await extract('Synthetic revised document'),
    { revision: 'b'.repeat(40) },
    signal(),
  );
  expect(current.revision).toBe('remote-2');
  expect((await repository.read(alice, selection.id, signal()))?.content).toBe(
    'Synthetic revised document',
  );
  expect(
    (
      await pool.query(
        'SELECT count(*)::int AS count FROM selected_document_versions WHERE document_id=$1',
        [selection.documentId],
      )
    ).rows[0].count,
  ).toBe(2);
  expect(await repository.checkpoint(alice, selection.id, signal())).toEqual({
    revision: 'b'.repeat(40),
  });
});
it('rolls back a commit cancelled while waiting on connection authority', async () => {
  const { repository, selection, connection } = await fixture();
  const blocker = await pool.connect(),
    abort = new AbortController();
  try {
    await blocker.query('BEGIN');
    await blocker.query(
      'SELECT id FROM research_connections WHERE id=$1 FOR UPDATE',
      [connection],
    );
    const pending = repository.commit(
      alice,
      selection,
      source(),
      await extract(),
      cursor,
      abort.signal,
    );
    const rejected = expect(pending).rejects.toMatchObject({
      code: 'CANCELLED',
    });
    let waiting = false;
    for (let attempt = 0; attempt < 20; attempt++) {
      const active = await pool.query(
        "SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE 'SELECT provider,status,epoch,expires_at%'",
      );
      if (active.rows.length) {
        waiting = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(waiting).toBe(true);
    abort.abort();
    await blocker.query('COMMIT');
    await rejected;
    expect(
      await repository.read(alice, selection.id, signal()),
    ).toBeUndefined();
    expect(
      await repository.checkpoint(alice, selection.id, signal()),
    ).toBeNull();
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
  }
});
it('rejects expired connection reads and stale commits', async () => {
  const { repository, selection, connection } = await fixture();
  await repository.commit(
    alice,
    selection,
    source(),
    await extract(),
    cursor,
    signal(),
  );
  await pool.query(
    "UPDATE research_connections SET expires_at=now()-interval '1 second' WHERE id=$1",
    [connection],
  );
  await expect(
    repository.read(alice, selection.id, signal()),
  ).rejects.toMatchObject({ code: 'AUTHORITY_CHANGED' });
  await expect(
    repository.commit(
      alice,
      selection,
      source('remote-2'),
      await extract(),
      cursor,
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'AUTHORITY_CHANGED' });
});
