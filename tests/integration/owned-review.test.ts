import { randomUUID } from 'node:crypto';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createDatabase } from '../../src/db/client.js';
import { users } from '../../src/db/schema/identity.js';
import { createLogger } from '../../src/observability/logger.js';
import { createPostgresCitationProjectRepository } from '../../src/citation-projects/postgres.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';
import { createOwnedReviewBridge } from '../../src/citation-projects/review-composition.js';
import { extractCitationUpload } from '../../src/citation-projects/processor.js';
import { sourceZip, sourceFiles } from '../helpers/owned-review.js';
import { pdfFixture } from '../helpers/document-extract.js';
import type { OwnedReviewSessions } from '../../src/citation-projects/owned-review.js';
import { createPostgresReviewJournal } from '../../src/citation-projects/review-journal-postgres.js';

let container: StartedPostgreSqlContainer,
  database: ReturnType<typeof createDatabase>,
  repository: ReturnType<typeof createPostgresCitationProjectRepository>,
  service: ReturnType<typeof createCitationProjectService>,
  reviews: OwnedReviewSessions;
let actor: { subject: string }, other: { subject: string };
const signal = () => new AbortController().signal;
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  database = createDatabase(
    container.getConnectionUri(),
    5000,
    createLogger('silent'),
  );
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
});
beforeEach(async () => {
  reviews?.close();
  actor = { subject: randomUUID() };
  other = { subject: randomUUID() };
  await database.db
    .insert(users)
    .values([actor, other].map((value) => ({ id: value.subject })));
  repository = createPostgresCitationProjectRepository(database.db);
  service = createCitationProjectService(repository);
  reviews = createOwnedReviewBridge(repository);
});
afterAll(async () => {
  reviews?.close();
  try {
    await database?.close();
  } finally {
    await container?.stop();
  }
});
async function imported(
  bytes = sourceZip(sourceFiles),
  input: Record<string, unknown> = {},
) {
  const result = await service.importFile(
    actor,
    { idempotencyKey: randomUUID(), filename: 'selected.zip', ...input },
    bytes,
    signal(),
  );
  if (result.status === 'needs_target')
    throw Error('UNEXPECTED_TARGET_FIXTURE');
  const claim = await repository.claimProcessing(
    actor.subject,
    result.receipt.id,
    signal(),
  );
  if (!claim) throw Error('UNEXPECTED_CLAIM_FIXTURE');
  await repository.finishProcessing(
    actor.subject,
    result.receipt.id,
    claim.claimToken,
    await extractCitationUpload(claim, signal()),
    signal(),
  );
  return result;
}
it('reclaims retired report slots on the next save while retaining another project and enforcing the current limit', async () => {
  const journal = createPostgresReviewJournal(database.db);
  const bridge = createOwnedReviewBridge(repository, { journal });
  try {
    const first = await imported();
    const opened = await bridge.open(
      actor,
      { projectId: first.project.id, snapshotId: first.snapshot.id },
      signal(),
    );
    await bridge.checkpoint(
      actor,
      { reviewId: opened.reviewId, revision: opened.revision },
      signal(),
    );
    const stored = await journal.read(
      actor,
      first.project.id,
      opened.reviewId,
      signal(),
    );
    if (stored?.schemaVersion !== 'rai-owned-review-checkpoint@2')
      throw Error('EXPECTED_CHECKPOINT_FIXTURE');
    for (let index = 1; index < 20; index++)
      await journal.save(
        actor,
        { ...stored, reviewId: randomUUID().replaceAll('-', '') },
        signal(),
      );
    await expect(
      journal.save(
        actor,
        { ...stored, reviewId: randomUUID().replaceAll('-', '') },
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'REVIEW_STORAGE_LIMIT' });

    const another = await imported(
      sourceZip({
        ...sourceFiles,
        'sections/method.tex': 'A different project.',
      }),
      { newProject: true },
    );
    const otherReview = await bridge.open(
      actor,
      { projectId: another.project.id, snapshotId: another.snapshot.id },
      signal(),
    );
    await bridge.checkpoint(
      actor,
      { reviewId: otherReview.reviewId, revision: otherReview.revision },
      signal(),
    );

    const revised = await imported(
      sourceZip({
        ...sourceFiles,
        'sections/method.tex': 'A replacement draft.',
      }),
      { projectId: first.project.id, expectedVersion: first.project.version },
    );
    expect(
      await journal.read(actor, first.project.id, opened.reviewId, signal()),
    ).toBeUndefined();
    const latest = await bridge.open(
      actor,
      { projectId: revised.project.id, snapshotId: revised.snapshot.id },
      signal(),
    );
    await bridge.checkpoint(
      actor,
      { reviewId: latest.reviewId, revision: latest.revision },
      signal(),
    );
    expect(await journal.list(actor, first.project.id, signal())).toMatchObject(
      [{ reviewId: latest.reviewId, current: true }],
    );
    expect(
      await journal.read(
        actor,
        another.project.id,
        otherReview.reviewId,
        signal(),
      ),
    ).toBeDefined();
    expect(
      (
        await database.pool.query(
          'select count(*)::int as n from citation_review_checkpoints where owner_id=$1',
          [actor.subject],
        )
      ).rows[0].n,
    ).toBe(2);
  } finally {
    bridge.close();
  }
});

it('automatically preserves the first assessed batch in PostgreSQL before evidence or explicit save, without restoring an active engine', async () => {
  const made = await imported();
  const journal = createPostgresReviewJournal(database.db);
  const bridge = createOwnedReviewBridge(repository, { journal });
  const fresh = createOwnedReviewBridge(repository, { journal });
  try {
    const opened = await bridge.open(
      actor,
      { projectId: made.project.id, snapshotId: made.snapshot.id },
      signal(),
    );
    const ref = { reviewId: opened.reviewId, revision: opened.revision };
    const batch = (
      await bridge.nextBatch(actor, { ...ref, maxParagraphs: 1 }, signal())
    ).batch!;
    const assessed = await bridge.recordAssessment(
      actor,
      {
        ...ref,
        assessment: {
          batchId: batch.id,
          revision: ref.revision,
          attribution: {
            host: 'PostgreSQL checkpoint fixture',
            model: 'no-inference',
          },
          paragraphs: batch.paragraphs.map((paragraph) => ({
            paragraphId: paragraph.id,
            findings: [],
          })),
        },
      },
      signal(),
    );
    expect(assessed.reportPersistence.state).toBe('saved');
    bridge.close();
    const saved = await fresh.readSaved(
      actor,
      made.project.id,
      ref.reviewId,
      signal(),
    );
    expect(saved.report.coverage.assessed).toBe(1);
    expect(saved.report.evidence).toEqual([]);
    expect(saved.report.decisions).toEqual([]);
    expect(saved.resume).toBe('fresh-run-required-after-restart');
    expect(await fresh.list(actor, made.project.id, signal())).toEqual([]);
    await expect(
      fresh.readSaved(other, made.project.id, ref.reviewId, signal()),
    ).rejects.toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
  } finally {
    bridge.close();
    fresh.close();
  }
});

it('binds a real owned current ZIP snapshot to shared review coverage/report state without exposing raw bytes', async () => {
  const made = await imported(),
    ref = { projectId: made.project.id, snapshotId: made.snapshot.id };
  expect(
    (
      await repository.getCurrentReviewSnapshot(
        actor.subject,
        ref.projectId,
        ref.snapshotId,
        false,
        signal(),
      )
    )?.archive,
  ).toBeNull();
  const opened = await reviews.open(actor, ref, signal()),
    run = { reviewId: opened.reviewId, revision: opened.revision };
  expect(opened.source).toMatchObject({
    rawHash: made.snapshot.rawHash,
    root: 'main.tex',
  });
  const batch = (await reviews.nextBatch(actor, run, signal())).batch!;
  await reviews.recordAssessment(
    actor,
    {
      ...run,
      assessment: {
        batchId: batch.id,
        revision: run.revision,
        attribution: { host: 'real-PG fixture', model: 'scripted' },
        paragraphs: batch.paragraphs.map((paragraph) => ({
          paragraphId: paragraph.id,
          findings: [],
        })),
      },
    },
    signal(),
  );
  await service.rename(
    actor,
    {
      projectId: ref.projectId,
      expectedVersion: 1,
      title: 'Renamed without changing source',
    },
    signal(),
  );
  const report = await reviews.export(actor, run, signal());
  expect(report.coverage.status).toBe('complete');
  expect(report.persistence).toBe('process-local');
  expect(report.status).toBe('unreviewed-proposal');
  expect(JSON.stringify(report)).not.toContain('"archive"');
});
it('denies foreign/historical snapshots, invalidates an old run after a new head, and cannot recover it after deletion/restart', async () => {
  const first = await imported(),
    ref = { projectId: first.project.id, snapshotId: first.snapshot.id };
  expect(
    await repository.getCurrentReviewSnapshot(
      other.subject,
      ref.projectId,
      ref.snapshotId,
      true,
      signal(),
    ),
  ).toBeUndefined();
  await expect(reviews.open(other, ref, signal())).rejects.toMatchObject({
    code: 'OWNED_REVIEW_NOT_FOUND',
  });
  const opened = await reviews.open(actor, ref, signal()),
    run = { reviewId: opened.reviewId, revision: opened.revision };
  const second = await imported(
    sourceZip({
      ...sourceFiles,
      'sections/method.tex': 'A changed source paragraph.',
    }),
    { projectId: first.project.id, expectedVersion: 1 },
  );
  expect(
    await repository.getCurrentReviewSnapshot(
      actor.subject,
      ref.projectId,
      ref.snapshotId,
      true,
      signal(),
    ),
  ).toBeUndefined();
  await expect(reviews.report(actor, run, signal())).rejects.toMatchObject({
    code: 'OWNED_REVIEW_STALE',
  });
  await expect(reviews.report(actor, run, signal())).rejects.toMatchObject({
    code: 'OWNED_REVIEW_NOT_FOUND',
  });
  const latest = await reviews.open(
      actor,
      { projectId: ref.projectId, snapshotId: second.snapshot.id },
      signal(),
    ),
    latestRef = { reviewId: latest.reviewId, revision: latest.revision };
  const restarted = createOwnedReviewBridge(repository);
  await expect(
    restarted.report(actor, latestRef, signal()),
  ).rejects.toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
  restarted.close();
  await service.delete(
    actor,
    { projectId: ref.projectId, expectedVersion: 2 },
    signal(),
  );
  await expect(
    reviews.report(actor, latestRef, signal()),
  ).rejects.toMatchObject({ code: 'OWNED_REVIEW_STALE' });
  expect(
    await repository.getCurrentReviewSnapshot(
      actor.subject,
      ref.projectId,
      second.snapshot.id,
      true,
      signal(),
    ),
  ).toBeUndefined();
});
it('explicitly refuses an actual extracted PDF instead of making editable TeX', async () => {
  const made = await imported(
    Buffer.from(pdfFixture(['A selected PDF manuscript.'])),
    { filename: 'draft.pdf', mediaType: 'application/pdf' },
  );
  await expect(
    reviews.open(
      actor,
      { projectId: made.project.id, snapshotId: made.snapshot.id },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'REVIEW_FORMAT_UNSUPPORTED' });
});

it('opens five successive revisions without stale-capacity exhaustion and preserves the latest against a historical target', async () => {
  const runs: { reviewId: string; revision: string }[] = [],
    snapshots: string[] = [];
  let projectId = '',
    firstBytes: Buffer | undefined;
  for (let version = 1; version <= 5; version++) {
    const bytes = sourceZip({
      ...sourceFiles,
      'sections/method.tex': `Source revision ${version} needs attribution.`,
    });
    if (version === 1) firstBytes = bytes;
    const made = await imported(
      bytes,
      version === 1 ? {} : { projectId, expectedVersion: version - 1 },
    );
    projectId = made.project.id;
    snapshots.push(made.snapshot.id);
    const run = await reviews.open(
      actor,
      { projectId, snapshotId: made.snapshot.id },
      signal(),
    );
    runs.push({ reviewId: run.reviewId, revision: run.revision });
    expect(
      (
        await reviews.nextBatch(actor, runs.at(-1)!, signal())
      ).batch?.paragraphs.some((paragraph) =>
        paragraph.text.includes(`Source revision ${version}`),
      ),
    ).toBe(true);
  }
  // Old runs were never accessed during the loop: admission must reclaim them.
  for (const run of runs.slice(0, 4))
    await expect(reviews.report(actor, run, signal())).rejects.toMatchObject({
      code: 'OWNED_REVIEW_NOT_FOUND',
    });
  await expect(
    reviews.open(actor, { projectId, snapshotId: snapshots[0] }, signal()),
  ).rejects.toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
  const replay = await service.importFile(
    actor,
    {
      idempotencyKey: randomUUID(),
      projectId,
      expectedVersion: 5,
      filename: 'old.zip',
    },
    firstBytes!,
    signal(),
  );
  expect(replay.status).toBe('reused');
  expect(
    (await reviews.report(actor, runs.at(-1)!, signal())).source.snapshotId,
  ).toBe(snapshots[4]);
});
