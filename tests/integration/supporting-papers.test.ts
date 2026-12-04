import { randomUUID } from 'node:crypto';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { beforeAll, afterAll, expect, it } from 'vitest';
import { createDatabase } from '../../src/db/client.js';
import { users } from '../../src/db/schema/identity.js';
import { createLogger } from '../../src/observability/logger.js';
import { createPostgresCitationProjectRepository } from '../../src/citation-projects/postgres.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';
import { createCitationImportProcessor } from '../../src/citation-projects/processor.js';
import { createPostgresSupportingPapers } from '../../src/citation-projects/supporting-papers-postgres.js';
import { createSupportingPaperService } from '../../src/citation-projects/supporting-papers.js';
import { createOwnedReviewBridge } from '../../src/citation-projects/review-composition.js';
import { createPostgresReviewJournal } from '../../src/citation-projects/review-journal-postgres.js';
import { readOwnedSourceDraft } from '../../src/citation-projects/review-source.js';
import { sourceZip } from '../helpers/owned-review.js';
import { pdfFixture } from '../helpers/document-extract.js';
let container: StartedPostgreSqlContainer,
  database: ReturnType<typeof createDatabase>;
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
afterAll(async () => {
  await database?.close();
  await container?.stop();
});
it('adds strongly identified source PDFs to an owned PDF manuscript without inventing TeX or weakening generation fences', async () => {
  const actor = { subject: randomUUID() },
    other = { subject: randomUUID() };
  await database.db
    .insert(users)
    .values([{ id: actor.subject }, { id: other.subject }]);
  const repository = createPostgresCitationProjectRepository(database.db),
    projects = createCitationProjectService(repository),
    processor = createCitationImportProcessor({ repository });
  const papers = createSupportingPaperService({
    projects: repository,
    papers: createPostgresSupportingPapers(database.db),
  });
  try {
    const draft = pdfFixture(['A borrowed method improves performance.']);
    const imported = await projects.importFile(
      actor,
      {
        newProject: true,
        filename: 'ordinary-draft.pdf',
        idempotencyKey: 'pdf-draft',
      },
      draft,
      signal(),
    );
    if (imported.status === 'needs_target') throw Error('FIXTURE');
    processor.schedule(actor, imported.receipt);
    await processor.idle();
    const context = await papers.context(actor, imported.project.id, signal());
    expect(context.bibliography).toEqual([]);
    expect(context.sections).toEqual([]);
    const input = {
      snapshotId: context.snapshotId,
      expectedVersion: context.expectedVersion,
      sourceGeneration: context.sourceGeneration,
      filename: 'ordinary-source.pdf',
      permitted: true,
      metadata: {
        title: 'Synthetic source paper',
        authors: ['Tester, Alex'],
        year: 2026,
        doi: '10.5555/rai.synthetic.pdf-context',
        arxivId: null,
      },
    };
    const bytes = pdfFixture([
      'The source reports a bounded benchmark improvement.',
    ]);
    const first = await papers.add(
      actor,
      imported.project.id,
      input,
      bytes,
      signal(),
    );
    expect(first.sourceGeneration).toBe(1);
    const current = await papers.context(actor, imported.project.id, signal());
    expect(current.papers[0]?.identity.basis).toBe('researcher-supplied');
    expect(current.papers[0]?.projection.pages[0]?.page).toBe(1);
    await expect(
      papers.add(actor, imported.project.id, input, bytes, signal()),
    ).rejects.toThrow('VERSION_CONFLICT');
    await expect(
      papers.context(other, imported.project.id, signal()),
    ).rejects.toThrow('NOT_FOUND');
    await expect(
      papers.add(
        actor,
        imported.project.id,
        {
          ...input,
          expectedVersion: current.expectedVersion,
          sourceGeneration: 1,
          metadata: { ...input.metadata, doi: null },
        },
        bytes,
        signal(),
      ),
    ).rejects.toThrow('INVALID_INPUT');
  } finally {
    await processor.close();
  }
});
it('owns ordinary PDFs, preserves original ZIP bytes and retires active and saved reviews on replace/remove/restore', async () => {
  const actor = { subject: randomUUID() },
    other = { subject: randomUUID() };
  await database.db
    .insert(users)
    .values([{ id: actor.subject }, { id: other.subject }]);
  const repository = createPostgresCitationProjectRepository(database.db),
    projects = createCitationProjectService(repository),
    processor = createCitationImportProcessor({ repository }),
    papers = createSupportingPaperService({
      projects: repository,
      papers: createPostgresSupportingPapers(database.db),
    });
  const reviews = createOwnedReviewBridge(repository, {
    suppliedSources: true,
    journal: createPostgresReviewJournal(database.db),
  });
  try {
    const original = sourceZip({
      'main.tex':
        '\\documentclass{article}\r\n\\begin{document}\r\n\\section{Methods}\r\nA borrowed method uses a cache.\r\n\r\nOur own result remains ours.\r\n\r\n\\bibliography{references}\r\n\\end{document}\r\n',
      'references.bib':
        '@article{known,title={Synthetic cache study},author={Tester, Alex},year={2026},doi={10.5555/rai.synthetic.cache}}\r\n',
    });
    const imported = await projects.importFile(
      actor,
      {
        newProject: true,
        filename: 'manuscript.zip',
        idempotencyKey: 'initial',
      },
      original,
      signal(),
    );
    if (imported.status === 'needs_target') throw Error('FIXTURE');
    processor.schedule(actor, imported.receipt);
    await processor.idle();
    const id = imported.project.id,
      snapshotId = imported.snapshot.id;
    const old = await reviews.open(
      actor,
      { projectId: id, snapshotId, sourceGeneration: 0 },
      signal(),
    );
    await reviews.checkpoint(
      actor,
      { reviewId: old.reviewId, revision: old.revision },
      signal(),
    );
    let context = await papers.context(actor, id, signal());
    const input = () => ({
      snapshotId,
      expectedVersion: context.expectedVersion,
      sourceGeneration: context.sourceGeneration,
      filename: 'cache.pdf',
      permitted: true,
      bibliographyKey: 'known',
    });
    const bytes = pdfFixture(['The synthetic cache study uses a cache.']);
    const first = await papers.add(actor, id, input(), bytes, signal());
    await expect(
      reviews.report(
        actor,
        { reviewId: old.reviewId, revision: old.revision },
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'OWNED_REVIEW_STALE' });
    expect((await reviews.saved(actor, id, signal()))[0]?.current).toBe(false);
    await expect(
      reviews.open(
        actor,
        { projectId: id, snapshotId, sourceGeneration: 0 },
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'OWNED_REVIEW_STALE' });
    const current = await repository.getCurrentReviewSnapshot(
      actor.subject,
      id,
      snapshotId,
      true,
      signal(),
    );
    expect(Buffer.from(current!.archive!)).toEqual(original);
    const source = await readOwnedSourceDraft(current!, signal(), {
      suppliedSources: true,
    });
    expect(source.sourceAccess?.documents[0]?.text).toContain('uses a cache');
    expect(source.sourceAccess?.documents[0]?.page).toBe(1);
    await expect(papers.context(other, id, signal())).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    context = await papers.context(actor, id, signal());
    const run = await reviews.open(
      actor,
      { projectId: id, snapshotId, sourceGeneration: context.sourceGeneration },
      signal(),
    );
    await reviews.checkpoint(
      actor,
      { reviewId: run.reviewId, revision: run.revision },
      signal(),
    );
    await papers.add(
      actor,
      id,
      { ...input(), replaceId: first.id },
      pdfFixture(['Changed evidence.']),
      signal(),
    );
    await expect(
      reviews.readSaved(actor, id, run.reviewId, signal()),
    ).rejects.toBeDefined();
    context = await papers.context(actor, id, signal());
    const replacement = context.papers[0]!;
    await papers.remove(
      actor,
      id,
      replacement.id,
      {
        snapshotId,
        expectedVersion: context.expectedVersion,
        sourceGeneration: context.sourceGeneration,
      },
      signal(),
    );
    context = await papers.context(actor, id, signal());
    expect(context.sourceGeneration).toBe(3);
    expect(context.papers).toEqual([]);
    await papers.add(actor, id, input(), bytes, signal());
    context = await papers.context(actor, id, signal());
    expect(context.sourceGeneration).toBe(4);
    expect(context.papers[0]?.id).not.toBe(first.id);
    await expect(
      papers.add(actor, id, input(), bytes, signal(), async () => {
        await papers.remove(
          actor,
          id,
          context.papers[0]!.id,
          {
            snapshotId,
            expectedVersion: context.expectedVersion,
            sourceGeneration: context.sourceGeneration,
          },
          signal(),
        );
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    const raw = await database.pool.query(
      'select octet_length(data) as bytes from citation_supporting_papers where owner_id=$1',
      [actor.subject],
    );
    expect(raw.rows.every((r) => r.bytes === null)).toBe(true);

    // Project deletion must purge both active and retired private PDF projections,
    // identities and filenames, not only the original PDF bytea column.
    context = await papers.context(actor, id, signal());
    await papers.add(actor, id, input(), bytes, signal());
    context = await papers.context(actor, id, signal());
    const retained = await database.pool.query(
      'select filename, identity, projection from citation_supporting_papers where owner_id=$1 and project_id=$2',
      [actor.subject, id],
    );
    expect(retained.rows.length).toBeGreaterThan(1);
    expect(JSON.stringify(retained.rows)).toContain('uses a cache');
    await projects.delete(
      actor,
      {
        projectId: id,
        expectedVersion: context.expectedVersion,
      },
      signal(),
    );
    const afterDelete = await database.pool.query(
      'select * from citation_supporting_papers where owner_id=$1 and project_id=$2',
      [actor.subject, id],
    );
    expect(afterDelete.rows).toEqual([]);
    await expect(papers.context(actor, id, signal())).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      papers.add(actor, id, input(), bytes, signal()),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  } finally {
    reviews.close();
    await processor.close();
  }
});
