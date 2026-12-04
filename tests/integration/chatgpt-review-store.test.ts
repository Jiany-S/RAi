import { randomUUID } from 'node:crypto';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { expect, it } from 'vitest';
import { createDatabase } from '../../src/db/client.js';
import { createLogger } from '../../src/observability/logger.js';
import { createPostgresCitationProjectRepository } from '../../src/citation-projects/postgres.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';
import { createCitationImportProcessor } from '../../src/citation-projects/processor.js';
import { createPostgresChatReviewStore } from '../../src/chatgpt-review/store.js';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { sourceFiles, sourceZip } from '../helpers/owned-review.js';
import { chatEvidence } from '../helpers/chatgpt-review.js';
const signal = () => new AbortController().signal;

it('persists decisions through independent service instances, rejects CAS/source races and purges private excerpts on project deletion', async () => {
  const container = await new PostgreSqlContainer('postgres:17-alpine').start();
  const database = createDatabase(
    container.getConnectionUri(),
    5000,
    createLogger('silent'),
  );
  const repository = createPostgresCitationProjectRepository(database.db),
    intake = createCitationProjectService(repository),
    processor = createCitationImportProcessor({ repository });
  try {
    await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
    const actor = { subject: randomUUID() };
    await database.pool.query(
      "insert into users(id,status) values($1,'active')",
      [actor.subject],
    );
    const imported = await intake.importFile(
      actor,
      {
        idempotencyKey: 'app-review-pg',
        filename: 'ordinary.zip',
        newProject: true,
      },
      sourceZip(sourceFiles),
      signal(),
    );
    if (imported.status === 'needs_target') throw Error('FIXTURE_TARGET');
    processor.schedule(actor, imported.receipt);
    await processor.idle();
    const store = createPostgresChatReviewStore(database.pool),
      service = createChatReviewService({ snapshots: repository, store });
    const panel = await service.open(
      actor,
      { projectId: imported.project.id, snapshotId: imported.snapshot.id },
      signal(),
    );
    const otherReview = await service.open(
      actor,
      { projectId: imported.project.id, snapshotId: imported.snapshot.id },
      signal(),
    );
    const work = await service.work(
      actor,
      { handle: panel.ref.handle },
      signal(),
    );
    if (!work.batch) throw Error('FIXTURE_BATCH');
    const assessed = await service.record(
      actor,
      {
        handle: panel.ref.handle,
        expectedVersion: panel.ref.version,
        batchId: work.batch.id,
        assessments: work.batch.units.map((u, i) => ({
          unitId: u.id,
          findings: i
            ? []
            : [
                {
                  claim: 'A borrowed method improves benchmark performance.',
                  kind: 'partial-claim',
                  reason: 'Synthetic partial-support control.',
                  ambiguous: false,
                },
                {
                  claim: 'A borrowed method improves benchmark performance.',
                  kind: 'missing-credit',
                  reason: 'Synthetic decision control.',
                  ambiguous: false,
                },
                {
                  claim: 'A borrowed method improves benchmark performance.',
                  kind: 'uncited-claim',
                  reason: 'Borrowed result needs attribution.',
                  ambiguous: false,
                },
              ],
        })),
      },
      signal(),
    );
    const request = {
      handle: panel.ref.handle,
      expectedVersion: assessed.ref.version,
      findingId: assessed.findings[0]!.id,
    };
    const service2 = createChatReviewService({
      snapshots: repository,
      store: createPostgresChatReviewStore(database.pool),
    });
    const outcomes = await Promise.allSettled([
      service.decide(
        actor,
        { ...request, action: 'reject', idempotencyKey: 'pg-race-reject' },
        signal(),
      ),
      service2.decide(
        actor,
        {
          ...request,
          action: 'unresolved',
          idempotencyKey: 'pg-race-unresolved',
        },
        signal(),
      ),
    ]);
    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter((o) => o.status === 'rejected')).toHaveLength(1);
    const afterRace = await service2.panel(
      actor,
      { handle: panel.ref.handle },
      signal(),
    );
    expect(afterRace.counts.rejected + afterRace.counts.unresolved).toBe(1);
    await service2.decide(
      actor,
      {
        handle: panel.ref.handle,
        expectedVersion: afterRace.ref.version,
        findingId: assessed.findings.find((f) => f.kind === 'missing-credit')!
          .id,
        action: afterRace.counts.rejected ? 'unresolved' : 'reject',
        idempotencyKey: 'pg-other-disposition',
      },
      signal(),
    );
    const withEvidence = createChatReviewService({
      snapshots: repository,
      store: createPostgresChatReviewStore(database.pool),
      evidence: {
        async search() {
          return [chatEvidence];
        },
      },
    });
    const found = await withEvidence.source(
      actor,
      {
        handle: panel.ref.handle,
        searchTerms: 'synthetic benchmark',
      },
      signal(),
    );
    const wantedFinding = assessed.findings.find(
      (f) => f.kind === 'uncited-claim',
    )!.id;
    const proposed = await withEvidence.propose(
      actor,
      {
        handle: panel.ref.handle,
        expectedVersion: found.panel.ref.version,
        findingId: wantedFinding,
        question: 'Does the synthetic benchmark support this claim?',
        stopReason: 'settled',
        evidence: [
          {
            receiptId: found.passages[0]!.id,
            quote: chatEvidence.text,
            support: 'supported',
            grounds: 'Synthetic evidence for this test.',
          },
        ],
      },
      signal(),
    );
    const accepted = await withEvidence.decide(
      actor,
      {
        handle: panel.ref.handle,
        expectedVersion: proposed.ref.version,
        findingId: wantedFinding,
        action: 'accept',
        idempotencyKey: 'pg-accept-disposition',
      },
      signal(),
    );
    const restarted = createChatReviewService({
      snapshots: repository,
      store: createPostgresChatReviewStore(database.pool),
    });
    const reopened = await restarted.panel(
      actor,
      { handle: panel.ref.handle },
      signal(),
    );
    expect(reopened.ref).toEqual(accepted.ref);
    expect(reopened.progress).toEqual(accepted.progress);
    expect(reopened.counts).toMatchObject({
      accepted: 1,
      rejected: 1,
      unresolved: 1,
    });
    const projectId = imported.project.id;
    const page = await service2.list(actor, { projectId, limit: 1 }, signal());
    expect(page).toEqual({
      schemaVersion: 'rai-review-list@1',
      project: {
        id: projectId,
        title: imported.project.title,
        activeSnapshotId: imported.snapshot.id,
        sourceGeneration: 0,
      },
      reviews: [
        {
          handle: panel.ref.handle,
          version: reopened.ref.version,
          savedAt: reopened.saved.at,
          manuscript: { name: reopened.manuscript.name, format: 'latex' },
          sourceStatus: 'current',
        },
      ],
      nextCursor: expect.any(String),
    });
    expect(
      await service2.list(
        actor,
        { projectId, after: page.nextCursor },
        signal(),
      ),
    ).toMatchObject({
      reviews: [{ handle: otherReview.ref.handle }],
      nextCursor: null,
    });
    await expect(
      service2.list(
        { subject: randomUUID() },
        { projectId, after: page.nextCursor },
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'REVIEW_NOT_FOUND' });
    expect(
      (
        await database.pool.query(
          'select count(*)::int as count from citation_chat_reviews where owner_id=$1',
          [actor.subject],
        )
      ).rows[0]?.count,
    ).toBe(2);
    const state = await store.load(actor.subject, panel.ref.handle, signal());
    if (!state) throw Error('FIXTURE_STATE');
    await database.pool.query(
      'update citation_projects set source_generation=source_generation+1 where id=$1',
      [imported.project.id],
    );
    await expect(
      service2.panel(actor, { handle: panel.ref.handle }, signal()),
    ).rejects.toMatchObject({ code: 'REVIEW_STALE' });
    await expect(
      restarted.export(
        actor,
        {
          handle: panel.ref.handle,
          kind: 'corrected-project-zip',
        },
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'REVIEW_STALE' });
    await expect(
      service2.list(actor, { projectId, after: page.nextCursor }, signal()),
    ).rejects.toMatchObject({ code: 'REVIEW_LIST_CHANGED' });
    expect(
      (await service2.list(actor, { projectId }, signal())).reviews.map(
        (r) => r.sourceStatus,
      ),
    ).toEqual(['stale', 'stale']);
    await expect(
      store.save(
        { ...state, version: state.version + 1 },
        state.version,
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'REVIEW_STALE' });
    const detail = await intake.get(actor, imported.project.id, signal());
    await intake.delete(
      actor,
      {
        projectId: imported.project.id,
        expectedVersion: detail.project.version,
      },
      signal(),
    );
    expect(
      (
        await database.pool.query(
          'select count(*)::int as count from citation_chat_reviews where owner_id=$1',
          [actor.subject],
        )
      ).rows[0]?.count,
    ).toBe(0);
    expect(
      await store.load(actor.subject, panel.ref.handle, signal()),
    ).toBeUndefined();
  } finally {
    await processor.close();
    await database.close();
    await container.stop();
  }
}, 60000);
