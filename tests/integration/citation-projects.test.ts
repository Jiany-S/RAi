import { createHash, randomUUID } from 'node:crypto';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { and, eq, sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createDatabase } from '../../src/db/client.js';
import { users } from '../../src/db/schema/identity.js';
import {
  citationAssets,
  citationDocumentSnapshots,
  citationImportOperations,
  citationProjects,
} from '../../src/db/schema/citation-projects.js';
import { createPostgresCitationProjectRepository } from '../../src/citation-projects/postgres.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';
import {
  MAX_UPLOAD_BYTES,
  hashExtraction,
} from '../../src/citation-projects/contracts.js';
import type {
  IntakeResult,
  ProcessingOutcome,
  SnapshotMetadata,
} from '../../src/citation-projects/contracts.js';
import { createLogger } from '../../src/observability/logger.js';
import { sourceZip } from '../helpers/owned-review.js';
import { extractCitationUpload } from '../../src/citation-projects/processor.js';

let container: StartedPostgreSqlContainer;
let database: ReturnType<typeof createDatabase>,
  secondDatabase: ReturnType<typeof createDatabase>;
let owner: string, other: string;
let repository: ReturnType<typeof createPostgresCitationProjectRepository>;
const signal = () => new AbortController().signal;
const pdf = (value = 'compiler benchmark') =>
  Buffer.from('%PDF-1.7\nSynthetic engineering fixture: ' + value);
const actor = (subject = owner) => ({ subject });
const published = (result: IntakeResult) => {
  if (result.status === 'needs_target')
    throw new Error('FIXTURE_TARGET_REQUIRED');
  return result;
};
const service = (repo = repository) => createCitationProjectService(repo);
const importFile = (
  key: string,
  bytes = pdf(),
  input: Record<string, unknown> = {},
  repo = repository,
  subject = owner,
) =>
  createCitationProjectService(repo).importFile(
    actor(subject),
    { idempotencyKey: key, filename: 'compiler.pdf', ...input },
    bytes,
    signal(),
  );
function outcome(
  snapshot: SnapshotMetadata,
  text = 'The compiler benchmark completed.',
  partial = false,
): ProcessingOutcome {
  const data = {
    rawHash: snapshot.rawHash,
    extractorVersion: 'engineering-fixture@1',
    extractorConfigHash: createHash('sha256')
      .update('fixture-config')
      .digest('hex'),
    format: 'pdf' as const,
    text,
    blocks: [{ kind: 'page' as const, page: 1, start: 0, end: text.length }],
    limitations: partial ? ['page-2-unavailable'] : [],
  };
  const extraction = { ...data, derivedHash: hashExtraction(data) };
  return partial
    ? { state: 'partial', extraction }
    : { state: 'ready', extraction };
}
async function counts(subject = owner) {
  const result = await database.db.execute(sql`select
    (select count(*) from citation_projects where owner_id=${subject}) as projects,
    (select count(*) from citation_assets where owner_id=${subject}) as assets,
    (select count(*) from citation_document_snapshots where owner_id=${subject}) as snapshots,
    (select count(*) from citation_import_operations where owner_id=${subject}) as imports,
    (select count(*) from citation_import_keys where owner_id=${subject}) as keys`);
  return Object.fromEntries(
    Object.entries(result.rows[0] ?? {}).map(([key, value]) => [
      key,
      Number(value),
    ]),
  );
}
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  const logger = createLogger('silent');
  database = createDatabase(container.getConnectionUri(), 5000, logger);
  secondDatabase = createDatabase(container.getConnectionUri(), 5000, logger);
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
});
beforeEach(async () => {
  owner = randomUUID();
  other = randomUUID();
  await database.db.insert(users).values([{ id: owner }, { id: other }]);
  repository = createPostgresCitationProjectRepository(database.db);
});
afterAll(async () => {
  await Promise.all([database?.close(), secondDatabase?.close()]);
  await container?.stop();
});

it('persists one minimal owned project, private asset and receipt across a pool restart', async () => {
  const made = published(await importFile('restart-key'));
  expect(made.project).toMatchObject({
    ownerId: owner,
    title: 'compiler',
    version: 1,
    activeSnapshotId: made.snapshot.id,
  });
  expect(made.snapshot).toMatchObject({
    role: 'draft',
    state: 'received',
    importId: made.receipt.id,
    derivedHash: null,
  });
  expect(JSON.stringify(made)).not.toContain('Synthetic engineering fixture');
  await database.close();
  database = createDatabase(
    container.getConnectionUri(),
    5000,
    createLogger('silent'),
  );
  repository = createPostgresCitationProjectRepository(database.db);
  expect(await service().get(actor(), made.project.id, signal())).toEqual({
    project: made.project,
    snapshots: [made.snapshot],
  });
  expect(await repository.getImport(owner, made.receipt.id, signal())).toEqual(
    made.receipt,
  );
  const claimed = await repository.claimProcessing(
    owner,
    made.receipt.id,
    signal(),
  );
  expect(Buffer.from(claimed!.bytes)).toEqual(pdf());
  claimed!.bytes.fill(0);
  const [stored] = await database.db
    .select({ bytes: citationAssets.data })
    .from(citationAssets)
    .where(eq(citationAssets.ownerId, owner));
  expect(stored?.bytes).toEqual(pdf());
});

it('deduplicates simultaneous same-byte default imports across independent pools and request keys', async () => {
  const second = createPostgresCitationProjectRepository(secondDatabase.db);
  const results = await Promise.all(
    Array.from({ length: 6 }, (_, index) =>
      importFile(
        'concurrent-' + index,
        pdf(),
        { filename: 'renamed-' + index + '.pdf' },
        index % 2 ? second : repository,
      ),
    ),
  );
  const ready = results.map(published);
  expect(new Set(ready.map((row) => row.project.id)).size).toBe(1);
  expect(new Set(ready.map((row) => row.project.documentId)).size).toBe(1);
  expect(new Set(ready.map((row) => row.snapshot.id)).size).toBe(1);
  expect(new Set(ready.map((row) => row.receipt.id)).size).toBe(1);
  expect(ready.filter((row) => row.status === 'created')).toHaveLength(1);
  expect(await counts()).toEqual({
    projects: 1,
    assets: 1,
    snapshots: 1,
    imports: 1,
    keys: 6,
  });
});

it('serializes different unknown defaults so the second requests a target without publishing anything', async () => {
  const results = await Promise.all([
    importFile('first-unbound', pdf('first')),
    importFile(
      'second-unbound',
      pdf('second'),
      {},
      createPostgresCitationProjectRepository(secondDatabase.db),
    ),
  ]);
  expect(results.map((row) => row.status).sort()).toEqual([
    'created',
    'needs_target',
  ]);
  const choice = results.find((row) => row.status === 'needs_target');
  expect(choice).toMatchObject({
    status: 'needs_target',
    reason: 'target_required',
  });
  expect(await counts()).toEqual({
    projects: 1,
    assets: 1,
    snapshots: 1,
    imports: 1,
    keys: 1,
  });
});

it('allows explicit new projects with identical bytes and requires choice when multiple manuscripts match', async () => {
  const first = published(await importFile('first-copy'));
  const second = published(
    await importFile('explicit-copy', pdf(), {
      newProject: true,
      title: 'Independent use',
    }),
  );
  expect(second.project.id).not.toBe(first.project.id);
  expect(second.project.documentId).not.toBe(first.project.documentId);
  const choice = await importFile('ambiguous-copy');
  expect(choice).toMatchObject({
    status: 'needs_target',
    reason: 'multiple_exact_matches',
  });
  if (choice.status !== 'needs_target')
    throw new Error('FIXTURE_EXPECTED_CHOICE');
  expect(new Set(choice.projects.map((row) => row.id))).toEqual(
    new Set([first.project.id, second.project.id]),
  );
  expect(await counts()).toEqual({
    projects: 2,
    assets: 2,
    snapshots: 2,
    imports: 2,
    keys: 2,
  });
  expect(
    published(
      await importFile('selected-copy', pdf(), { projectId: first.project.id }),
    ).receipt.id,
  ).toBe(first.receipt.id);
});

it('reuses a known version under changed filenames/keys without rolling back a newer active snapshot', async () => {
  const first = published(await importFile('old-version', pdf('v1')));
  const next = published(
    await importFile('new-version', pdf('v2'), {
      projectId: first.project.id,
      expectedVersion: 1,
    }),
  );
  expect(next.project.documentId).toBe(first.project.documentId);
  expect(next.project.version).toBe(2);
  const old = published(
    await importFile('old-reupload', pdf('v1'), {
      projectId: first.project.id,
      filename: 'different-name.pdf',
      expectedVersion: 1,
    }),
  );
  expect(old).toMatchObject({
    status: 'reused',
    snapshot: { id: first.snapshot.id },
    receipt: { id: first.receipt.id },
    project: { activeSnapshotId: next.snapshot.id, version: 2 },
  });
  expect(
    (await service().get(actor(), first.project.id, signal())).snapshots.map(
      (row) => row.id,
    ),
  ).toEqual([next.snapshot.id, first.snapshot.id]);
});

it('returns one committed receipt after a lost response and rejects conflicting key reuse', async () => {
  await expect(
    (async () => {
      await importFile('lost-response');
      throw new Error('SYNTHETIC_RESPONSE_LOST');
    })(),
  ).rejects.toThrow('SYNTHETIC_RESPONSE_LOST');
  const [before] = await database.db
    .select({ id: citationImportOperations.id })
    .from(citationImportOperations)
    .where(eq(citationImportOperations.ownerId, owner));
  const retried = published(
    await importFile('lost-response', pdf(), { filename: 'retried-name.pdf' }),
  );
  expect(retried.receipt.id).toBe(before?.id);
  await expect(
    importFile('lost-response', pdf('different bytes')),
  ).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  expect(await counts()).toEqual({
    projects: 1,
    assets: 1,
    snapshots: 1,
    imports: 1,
    keys: 1,
  });
});

it('admits only one payload when different bytes race under the same retry key', async () => {
  const results = await Promise.allSettled([
    importFile('same-key', pdf('a')),
    importFile(
      'same-key',
      pdf('b'),
      {},
      createPostgresCitationProjectRepository(secondDatabase.db),
    ),
  ]);
  expect(results.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
  const failure = results.find((row) => row.status === 'rejected');
  expect(
    failure?.status === 'rejected' ? failure.reason : undefined,
  ).toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  expect(await counts()).toEqual({
    projects: 1,
    assets: 1,
    snapshots: 1,
    imports: 1,
    keys: 1,
  });
});

it('scopes every read, explicit target and exact-byte lookup to the owner', async () => {
  const first = published(await importFile('owner-a'));
  const second = published(
    await importFile('owner-b', pdf(), {}, repository, other),
  );
  expect(second.project.id).not.toBe(first.project.id);
  expect(
    await repository.get(other, first.project.id, signal()),
  ).toBeUndefined();
  expect(
    await repository.getImport(other, first.receipt.id, signal()),
  ).toBeUndefined();
  expect(
    await repository.getSnapshot(
      other,
      first.project.id,
      first.snapshot.id,
      signal(),
    ),
  ).toBeUndefined();
  await expect(
    importFile(
      'foreign-target',
      pdf(),
      { projectId: first.project.id },
      repository,
      other,
    ),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(
    await repository.delete(
      other,
      { projectId: first.project.id, expectedVersion: 1 },
      signal(),
    ),
  ).toBe(false);
  expect(
    (await service().list(actor(other), {}, signal())).projects.map(
      (row) => row.id,
    ),
  ).toEqual([second.project.id]);
});

it('uses stable owner pagination and optimistic concurrency for rename and targeted imports', async () => {
  const first = published(await importFile('page-a'));
  await importFile('page-b', pdf('b'), { newProject: true });
  await importFile('page-c', pdf('c'), { newProject: true });
  const a = await service().list(actor(), { limit: 2 }, signal());
  const b = await service().list(
    actor(),
    { limit: 2, after: a.nextCursor },
    signal(),
  );
  expect(a.projects).toHaveLength(2);
  expect(b.projects).toHaveLength(1);
  expect(
    new Set([...a.projects, ...b.projects].map((row) => row.id)).size,
  ).toBe(3);
  const second = createPostgresCitationProjectRepository(secondDatabase.db);
  const renamed = await Promise.allSettled([
    repository.rename(
      owner,
      { projectId: first.project.id, expectedVersion: 1, title: 'Compiler A' },
      signal(),
    ),
    second.rename(
      owner,
      { projectId: first.project.id, expectedVersion: 1, title: 'Compiler B' },
      signal(),
    ),
  ]);
  expect(renamed.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
  expect(renamed.find((row) => row.status === 'rejected')).toMatchObject({
    reason: { code: 'VERSION_CONFLICT' },
  });
  const current = await service().get(actor(), first.project.id, signal());
  await expect(
    importFile('stale-target', pdf('new'), {
      projectId: first.project.id,
      expectedVersion: 1,
    }),
  ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
  expect(current.project.version).toBe(2);
});

it('admits only one concurrent new snapshot against the same explicit project version', async () => {
  const first = published(await importFile('cas-baseline'));
  const target = { projectId: first.project.id, expectedVersion: 1 };
  const raced = await Promise.allSettled([
    importFile('cas-left', pdf('left'), target),
    importFile(
      'cas-right',
      pdf('right'),
      target,
      createPostgresCitationProjectRepository(secondDatabase.db),
    ),
  ]);
  expect(raced.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
  expect(raced.find((row) => row.status === 'rejected')).toMatchObject({
    reason: { code: 'VERSION_CONFLICT' },
  });
  const winner = raced.find((row) => row.status === 'fulfilled');
  if (winner?.status !== 'fulfilled') throw new Error('FIXTURE_NO_WINNER');
  const created = published(winner.value);
  expect(
    (await repository.get(owner, first.project.id, signal()))?.project,
  ).toMatchObject({ version: 2, activeSnapshotId: created.snapshot.id });
  expect(await counts()).toEqual({
    projects: 1,
    assets: 2,
    snapshots: 2,
    imports: 2,
    keys: 2,
  });
});

it.each(['asset-staged', 'associated'] as const)(
  'rolls back all associations after an injected %s failure, then safely retries',
  async (phase) => {
    const broken = createPostgresCitationProjectRepository(database.db, {
      checkpoint(point) {
        if (point === phase) throw new Error('PRIVATE_STAGING_ERROR_SENTINEL');
      },
    });
    await expect(
      importFile('rollback-key', pdf(), {}, broken),
    ).rejects.toMatchObject({
      code: 'STORAGE_UNAVAILABLE',
      message: 'STORAGE_UNAVAILABLE',
    });
    expect(await counts()).toEqual({
      projects: 0,
      assets: 0,
      snapshots: 0,
      imports: 0,
      keys: 0,
    });
    expect(published(await importFile('rollback-key')).status).toBe('created');
  },
);

it('leaves an existing attach target and its active revision unchanged when association fails', async () => {
  const first = published(await importFile('baseline'));
  const broken = createPostgresCitationProjectRepository(database.db, {
    checkpoint(phase) {
      if (phase === 'associated') throw new Error('ROLLBACK_ATTACH');
    },
  });
  await expect(
    importFile(
      'failed-attach',
      pdf('next'),
      { projectId: first.project.id, expectedVersion: 1 },
      broken,
    ),
  ).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE' });
  expect(
    (await service().get(actor(), first.project.id, signal())).project,
  ).toEqual(first.project);
  expect(await counts()).toEqual({
    projects: 1,
    assets: 1,
    snapshots: 1,
    imports: 1,
    keys: 1,
  });
});

it('bounds owner lock waits, keeps uncommitted staging invisible, and releases the lock after completion', async () => {
  let staged!: () => void, release!: () => void;
  const entered = new Promise<void>((resolve) => {
    staged = resolve;
  });
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const holding = createPostgresCitationProjectRepository(database.db, {
    checkpoint: async (phase) => {
      if (phase === 'asset-staged') {
        staged();
        await held;
      }
    },
  });
  const pending = importFile('holding', pdf(), {}, holding);
  await Promise.race([
    entered,
    pending.then(() => {
      throw new Error('FIXTURE_STAGING_NOT_REACHED');
    }),
  ]);
  try {
    expect(await counts()).toEqual({
      projects: 0,
      assets: 0,
      snapshots: 0,
      imports: 0,
      keys: 0,
    });
    const bounded = createPostgresCitationProjectRepository(secondDatabase.db, {
      lockTimeoutMs: 50,
      statementTimeoutMs: 1000,
    });
    await expect(
      importFile('contender', pdf(), {}, bounded),
    ).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE' });
    expect(
      published(
        await importFile('independent-owner', pdf(), {}, bounded, other),
      ).project.ownerId,
    ).toBe(other);
  } finally {
    release();
  }
  const first = published(await pending);
  expect(published(await importFile('contender')).receipt.id).toBe(
    first.receipt.id,
  );
});

it('rolls back cancellation after staging without leaving an empty project', async () => {
  const controller = new AbortController();
  const cancelling = createPostgresCitationProjectRepository(database.db, {
    checkpoint() {
      controller.abort();
    },
  });
  await expect(
    service(cancelling).importFile(
      actor(),
      { idempotencyKey: 'cancelled' },
      pdf(),
      controller.signal,
    ),
  ).rejects.toMatchObject({ code: 'CANCELLED' });
  // The service may return promptly before the SQL callback unwinds. This read
  // waits for the same owner lock and observes the completed rollback.
  expect(
    (await repository.list(owner, { limit: 20 }, signal())).projects,
  ).toEqual([]);
  expect(await counts()).toEqual({
    projects: 0,
    assets: 0,
    snapshots: 0,
    imports: 0,
    keys: 0,
  });
});

it.each([
  ['project', { maxProjects: 1 }, true],
  ['versions', { maxSnapshotsPerProject: 1 }, false],
  [
    'storage',
    { maxRetainedBytes: pdf('first').length + pdf('second').length - 1 },
    false,
  ],
  ['pending', { maxPendingImports: 1 }, false],
  ['hourly', { maxImportsPerHour: 1 }, false],
] as const)(
  'enforces the %s quota atomically without breaking same-key replay',
  async (_name, limits, newProject) => {
    const bounded = createPostgresCitationProjectRepository(database.db, {
      limits,
    });
    const first = published(
      await importFile('quota-first', pdf('first'), {}, bounded),
    );
    expect(
      published(await importFile('quota-first', pdf('first'), {}, bounded))
        .receipt.id,
    ).toBe(first.receipt.id);
    await expect(
      importFile(
        'quota-second',
        pdf('second'),
        newProject ? { newProject: true } : { projectId: first.project.id },
        bounded,
      ),
    ).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
    expect(await counts()).toEqual({
      projects: 1,
      assets: 1,
      snapshots: 1,
      imports: 1,
      keys: 1,
    });
  },
);

it('caps exact-byte aliases and file size while allowing existing-key replays', async () => {
  const bounded = createPostgresCitationProjectRepository(database.db, {
    maxAliasesPerImport: 2,
  });
  const first = published(await importFile('alias-a', pdf(), {}, bounded));
  expect(
    published(
      await importFile('alias-b', pdf(), { filename: 'renamed.pdf' }, bounded),
    ).receipt.id,
  ).toBe(first.receipt.id);
  await expect(importFile('alias-c', pdf(), {}, bounded)).rejects.toMatchObject(
    { code: 'QUOTA_EXCEEDED' },
  );
  expect(
    published(await importFile('alias-a', pdf(), {}, bounded)).receipt.id,
  ).toBe(first.receipt.id);
  const oversized = Buffer.alloc(MAX_UPLOAD_BYTES + 1, 0x61);
  oversized.write('%PDF-1.7');
  await expect(
    importFile('too-large', oversized, { newProject: true }, bounded),
  ).rejects.toMatchObject({ code: 'UPLOAD_TOO_LARGE' });
  expect(await counts()).toEqual({
    projects: 1,
    assets: 1,
    snapshots: 1,
    imports: 1,
    keys: 2,
  });
});

it('persists near-budget source text when JSON escaping exceeds one MiB', async () => {
  const manuscript =
    '\\documentclass{article}\n\\begin{document}\n' +
    '\\textbf{x}\n'.repeat(90000) +
    '\nFinal retained paragraph.\n\\bibliography{refs}\n\\end{document}\n';
  const bibliography =
    '@article{final,title={Final retained bibliography},author={Example, A},year={2026}}';
  expect(Buffer.byteLength(manuscript + bibliography)).toBeLessThan(1000000);
  const made = published(
    await importFile(
      'large-escaped-source',
      Buffer.from(
        sourceZip({
          'main.tex': manuscript,
          'refs.bib': bibliography,
        }),
      ),
      { filename: 'source.zip' },
    ),
  );
  const claim = (await repository.claimProcessing(
    owner,
    made.receipt.id,
    signal(),
  ))!;
  const extracted = await extractCitationUpload(claim, signal());
  expect(extracted.state).toBe('partial');
  if (extracted.state !== 'partial') throw Error('EXPECTED_SOURCE_EXTRACTION');
  expect(
    Buffer.byteLength(JSON.stringify(extracted.extraction)),
  ).toBeGreaterThan(1024 * 1024);
  const finished = await repository.finishProcessing(
    owner,
    made.receipt.id,
    claim.claimToken,
    extracted,
    signal(),
  );
  expect(finished.state).toBe('partial');
  const saved = await repository.getSnapshot(
    owner,
    made.project.id,
    made.snapshot.id,
    signal(),
  );
  expect(saved?.extraction?.text).toBe(extracted.extraction.text);
  expect(saved?.extraction?.text).toContain('Final retained paragraph.');
  expect(saved?.extraction?.text).toContain(bibliography);
  expect(
    await repository.claimProcessing(owner, made.receipt.id, signal()),
  ).toBeUndefined();
});

it('reclaims an expired processing lease after restart and rejects obsolete or repeated completion', async () => {
  const made = published(await importFile('worker-restart'));
  const old = await repository.claimProcessing(
    owner,
    made.receipt.id,
    signal(),
  );
  expect(old).toBeDefined();
  const second = createPostgresCitationProjectRepository(secondDatabase.db);
  expect(
    await second.claimProcessing(owner, made.receipt.id, signal()),
  ).toBeUndefined();
  await database.db
    .update(citationImportOperations)
    .set({ leaseUntil: new Date(0) })
    .where(
      and(
        eq(citationImportOperations.ownerId, owner),
        eq(citationImportOperations.id, made.receipt.id),
      ),
    );
  const current = await second.claimProcessing(
    owner,
    made.receipt.id,
    signal(),
  );
  expect(current).toBeDefined();
  expect(current!.claimToken).not.toBe(old!.claimToken);
  await expect(
    repository.finishProcessing(
      owner,
      made.receipt.id,
      old!.claimToken,
      outcome(made.snapshot),
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'PROCESSING_CONFLICT' });
  const finished = await second.finishProcessing(
    owner,
    made.receipt.id,
    current!.claimToken,
    outcome(made.snapshot, 'A bounded partial compiler extraction.', true),
    signal(),
  );
  expect(finished.state).toBe('partial');
  expect(
    await repository.claimProcessing(owner, made.receipt.id, signal()),
  ).toBeUndefined();
  await expect(
    second.finishProcessing(
      owner,
      made.receipt.id,
      current!.claimToken,
      outcome(made.snapshot),
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'PROCESSING_CONFLICT' });
  const saved = await repository.getSnapshot(
    owner,
    made.project.id,
    made.snapshot.id,
    signal(),
  );
  expect(saved?.limitations).toEqual(['page-2-unavailable']);
  expect(saved?.extraction?.text).toBe(
    'A bounded partial compiler extraction.',
  );
  expect(
    (await repository.get(owner, made.project.id, signal()))?.snapshots[0],
  ).not.toHaveProperty('extraction');
});

it('finishes historical work without moving a newer active snapshot and binds derivation to original bytes', async () => {
  const first = published(await importFile('worker-old', pdf('old-layout')));
  const oldClaim = (await repository.claimProcessing(
    owner,
    first.receipt.id,
    signal(),
  ))!;
  const next = published(
    await importFile('worker-next', pdf('new-layout'), {
      projectId: first.project.id,
      expectedVersion: 1,
    }),
  );
  const nextClaim = (await repository.claimProcessing(
    owner,
    next.receipt.id,
    signal(),
  ))!;
  const nextOutcome = outcome(next.snapshot);
  await expect(
    repository.finishProcessing(
      owner,
      first.receipt.id,
      oldClaim.claimToken,
      nextOutcome,
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  await repository.finishProcessing(
    owner,
    next.receipt.id,
    nextClaim.claimToken,
    nextOutcome,
    signal(),
  );
  await repository.finishProcessing(
    owner,
    first.receipt.id,
    oldClaim.claimToken,
    outcome(first.snapshot),
    signal(),
  );
  const detail = await repository.get(owner, first.project.id, signal());
  expect(detail?.project).toMatchObject({
    activeSnapshotId: next.snapshot.id,
    version: 2,
  });
  expect(detail?.snapshots.every((row) => row.state === 'ready')).toBe(true);
  expect(detail?.snapshots[0]!.derivedHash).not.toBe(
    detail?.snapshots[1]!.derivedHash,
  );
});

it('purges private bytes/text/names on deletion, hides all artifacts, and prevents replay resurrection', async () => {
  const made = published(
    await importFile('delete-me', pdf('private raw sentinel'), {
      title: 'PRIVATE_TITLE_SENTINEL',
      filename: 'PRIVATE_FILENAME_SENTINEL.pdf',
    }),
  );
  const claim = (await repository.claimProcessing(
    owner,
    made.receipt.id,
    signal(),
  ))!;
  await repository.finishProcessing(
    owner,
    made.receipt.id,
    claim.claimToken,
    outcome(made.snapshot, 'PRIVATE_EXTRACTED_TEXT_SENTINEL'),
    signal(),
  );
  expect(
    await repository.delete(
      owner,
      { projectId: made.project.id, expectedVersion: 1 },
      signal(),
    ),
  ).toBe(true);
  expect(
    await repository.get(owner, made.project.id, signal()),
  ).toBeUndefined();
  expect(
    await repository.getImport(owner, made.receipt.id, signal()),
  ).toBeUndefined();
  expect(
    await repository.getSnapshot(
      owner,
      made.project.id,
      made.snapshot.id,
      signal(),
    ),
  ).toBeUndefined();
  expect(
    await repository.claimProcessing(owner, made.receipt.id, signal()),
  ).toBeUndefined();
  await expect(
    repository.finishProcessing(
      owner,
      made.receipt.id,
      claim.claimToken,
      outcome(made.snapshot),
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(
    importFile('delete-me', pdf('private raw sentinel'), {
      title: 'PRIVATE_TITLE_SENTINEL',
      filename: 'PRIVATE_FILENAME_SENTINEL.pdf',
    }),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(
    importFile('foreign-or-deleted-target', pdf(), {
      projectId: made.project.id,
    }),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  const [asset] = await database.db
    .select()
    .from(citationAssets)
    .where(eq(citationAssets.ownerId, owner));
  const [version] = await database.db
    .select()
    .from(citationDocumentSnapshots)
    .where(eq(citationDocumentSnapshots.ownerId, owner));
  const [project] = await database.db
    .select()
    .from(citationProjects)
    .where(eq(citationProjects.ownerId, owner));
  expect(asset?.data).toBeNull();
  expect(version?.extraction).toBeNull();
  expect(project?.title).toBe('[deleted]');
  expect(version?.filename).toBe('[deleted]');
  expect((await service().list(actor(), {}, signal())).projects).toEqual([]);
});

it('does not let a deleted owner finish pending work', async () => {
  const made = published(await importFile('disable-owner'));
  const claim = (await repository.claimProcessing(
    owner,
    made.receipt.id,
    signal(),
  ))!;
  await database.db
    .update(users)
    .set({ status: 'deleted' })
    .where(eq(users.id, owner));
  await expect(
    repository.finishProcessing(
      owner,
      made.receipt.id,
      claim.claimToken,
      outcome(made.snapshot),
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  const [row] = await database.db
    .select({ state: citationImportOperations.state })
    .from(citationImportOperations)
    .where(eq(citationImportOperations.ownerId, owner));
  expect(row?.state).toBe('processing');
});

it.each(['blocked', 'failed'] as const)(
  'preserves %s processing as unavailable rather than an empty ready document',
  async (state) => {
    const made = published(await importFile('processing-unavailable'));
    const claim = (await repository.claimProcessing(
      owner,
      made.receipt.id,
      signal(),
    ))!;
    const saved = await repository.finishProcessing(
      owner,
      made.receipt.id,
      claim.claimToken,
      {
        state,
        errorCode: 'SCANNED_OR_EMPTY',
        limitations: ['no-readable-text'],
      },
      signal(),
    );
    expect(saved).toMatchObject({ state, errorCode: 'SCANNED_OR_EMPTY' });
    expect(
      await repository.getSnapshot(
        owner,
        made.project.id,
        made.snapshot.id,
        signal(),
      ),
    ).toMatchObject({
      state,
      derivedHash: null,
      extraction: null,
      limitations: ['no-readable-text'],
    });
    expect(
      await repository.claimProcessing(owner, made.receipt.id, signal()),
    ).toBeUndefined();
  },
);
