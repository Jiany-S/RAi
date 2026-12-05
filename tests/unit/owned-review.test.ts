import { createHash, randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { ReviewSessions } from '../../src/review-ui/service.js';
import { OwnedReviewSessions } from '../../src/citation-projects/owned-review.js';
import type { OwnedReviewEngine } from '../../src/citation-projects/owned-review.js';
import { readOwnedSourceDraft } from '../../src/citation-projects/review-source.js';
import { hashExtraction } from '../../src/citation-projects/contracts.js';
import type { CurrentReviewSnapshot } from '../../src/citation-projects/repository.js';
import type {
  ReviewJournal,
  StoredReviewCheckpoint,
} from '../../src/citation-projects/review-journal.js';
import {
  reviewOwner,
  otherReviewOwner,
  sourceFiles,
  sourceReviewAccess,
  warningHeavySources,
} from '../helpers/owned-review.js';

const signal = () => new AbortController().signal;
async function harness(
  sources: Record<string, string> = sourceFiles,
  journal?: ReviewJournal,
) {
  let access: CurrentReviewSnapshot | undefined =
      await sourceReviewAccess(sources),
    now = 0;
  const initial = structuredClone(access),
    engines: ReviewSessions[] = [];
  const read = vi.fn(
    async (
      _actor: typeof reviewOwner,
      _ref: { projectId: string; snapshotId: string },
      includeArchive: boolean,
    ) =>
      access
        ? structuredClone({
            ...access,
            archive: includeArchive ? access.archive : null,
          })
        : undefined,
  );
  const options = {
    ...(journal ? { journal } : {}),
    snapshots: { read },
    readSource: readOwnedSourceDraft,
    createEngine: () => {
      const engine = new ReviewSessions({ now: () => now });
      engines.push(engine);
      return engine;
    },
    now: () => now,
  };
  const reviews = new OwnedReviewSessions(options),
    ref = { projectId: access.project.id, snapshotId: access.snapshot.id };
  return {
    reviews,
    options,
    read,
    ref,
    engines,
    initial,
    get: () => access,
    set: (value: CurrentReviewSnapshot | undefined) => {
      access = value;
    },
    time: (value: number) => {
      now = value;
    },
  };
}
it('preserves full warning-heavy source scope after restart and labels legacy saved guidance as incomplete', async () => {
  let stored: StoredReviewCheckpoint | undefined;
  const journal: ReviewJournal = {
    async save(_actor, checkpoint) {
      stored = structuredClone(checkpoint);
    },
    async list() {
      return [];
    },
    async read() {
      return structuredClone(stored);
    },
  };
  const h = await harness(warningHeavySources(), journal);
  let restarted: OwnedReviewSessions | undefined;
  try {
    const opened = await h.reviews.open(reviewOwner, h.ref, signal());
    const ref = { reviewId: opened.reviewId, revision: opened.revision };
    await h.reviews.checkpoint(reviewOwner, ref, signal());
    const download = await h.reviews.download(reviewOwner, ref, signal());
    h.reviews.close();
    restarted = new OwnedReviewSessions(h.options);
    const saved = await restarted.readSaved(
      reviewOwner,
      h.ref.projectId,
      ref.reviewId,
      signal(),
    );
    if (saved.schemaVersion !== 'rai-owned-review-checkpoint@2')
      throw Error('EXPECTED_CURRENT_CHECKPOINT');
    expect(saved.sourceScopeAvailable).toBe(true);
    await expect(
      restarted.downloadSavedSources(
        reviewOwner,
        h.ref.projectId,
        ref,
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'REVIEW_NO_ACCEPTED_EDITS' });
    expect(saved.source).toEqual(opened.source);
    expect(saved.warnings.length).toBe(opened.warnings.count);
    expect(
      createHash('sha256').update(JSON.stringify(saved.warnings)).digest('hex'),
    ).toBe(opened.warnings.sha256);
    expect(saved.warnings).toContainEqual({
      origin: 'intake',
      message: 'SOURCE_LITERAL_ONLY',
    });
    expect(saved.warnings.some((w) => w.origin === 'parser')).toBe(true);
    expect(saved.limitations).toEqual(opened.limitations);
    expect(download.ownedWarnings).toEqual(saved.warnings);
    expect(download.ownedLimitations).toEqual(saved.limitations);
    expect(saved.report.paragraphTraversal).toBeDefined();
    const historicalReport = { ...saved.report };
    delete historicalReport.paragraphTraversal;
    stored = {
      schemaVersion: 'rai-owned-review-checkpoint@1',
      reviewId: saved.reviewId,
      revision: saved.revision,
      projectId: saved.projectId,
      snapshotId: saved.snapshotId,
      rawHash: saved.rawHash,
      derivedHash: saved.derivedHash,
      report: historicalReport,
      savedBy: saved.savedBy,
      savedAt: saved.savedAt,
    };
    const old = await restarted.readSaved(
      reviewOwner,
      h.ref.projectId,
      ref.reviewId,
      signal(),
    );
    expect(old.sourceScopeAvailable).toBe(false);
    await expect(
      restarted.downloadSavedSources(
        reviewOwner,
        h.ref.projectId,
        ref,
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE' });

    expect(old.report).not.toHaveProperty('paragraphTraversal');
    expect(old.limitations.join(' ')).toContain(
      'did not retain the owned source scope',
    );
  } finally {
    h.reviews.close();
    restarted?.close();
  }
});
it('keeps warning-heavy summaries bounded and pages every complete warning through reports and exports', async () => {
  const h = await harness(warningHeavySources());
  try {
    const opened = await h.reviews.open(reviewOwner, h.ref, signal());
    const ref = { reviewId: opened.reviewId, revision: opened.revision };
    const core = h.engines[0]!.report({
      sessionId: ref.reviewId,
      revision: ref.revision,
    });
    expect(Buffer.byteLength(JSON.stringify(core.limitations))).toBeGreaterThan(
      24_000,
    );
    const source = await readOwnedSourceDraft(h.initial, signal());
    expect(source.scope.fileCount).toBe(40);
    expect(
      Object.keys(source.draft.sources).every((path) => path.length === 231),
    ).toBe(true);
    const expected = [
      ...source.scope.limitations.map((message) => ({
        origin: 'parser',
        message,
      })),
      ...h.initial.snapshot.limitations.map((message) => ({
        origin: 'intake',
        message,
      })),
      ...core.limitations.map((message) => ({ origin: 'review', message })),
    ];
    const hash = (values: unknown[]) =>
      createHash('sha256').update(JSON.stringify(values)).digest('hex');
    expect(opened.warnings).toMatchObject({
      count: expected.length,
      sha256: hash(expected),
      origins: {
        review: {
          count: core.limitations.length,
          sha256: hash(core.limitations),
        },
      },
      access: { section: 'warnings', offset: 0 },
    });
    expect(opened.source.parserLimitations).toEqual({
      count: source.scope.limitations.length,
      sha256: hash(source.scope.limitations),
    });
    expect(opened.source.intakeLimitations).toEqual({
      count: h.initial.snapshot.limitations.length,
      sha256: hash(h.initial.snapshot.limitations),
    });
    expect(opened.reviewRepresentation.id).toBe('reachable-source-zip@2');
    expect(opened.limitations).toHaveLength(3);
    expect(JSON.stringify(opened)).not.toContain(core.limitations[0]);
    expect(Buffer.byteLength(JSON.stringify(opened))).toBeLessThan(12_000);
    for (const method of ['report', 'export'] as const) {
      const findings = await h.reviews[method](reviewOwner, ref, signal());
      expect(findings.page).toMatchObject({
        section: 'findings',
        items: [],
        nextOffset: null,
      });
      const collected = [];
      let offset: number | null = 0,
        pages = 0;
      while (offset !== null) {
        const page: Awaited<ReturnType<OwnedReviewSessions['report']>> =
          await h.reviews[method](
            reviewOwner,
            { ...ref, section: 'warnings', offset, maxBytes: 6_000 },
            signal(),
          );
        if (page.page.section !== 'warnings')
          throw Error('EXPECTED_WARNING_SECTION');
        expect(page.warnings.sha256).toBe(opened.warnings.sha256);
        expect(page.page.total).toBe(expected.length);
        expect(page.page.items.length).toBeGreaterThan(0);
        expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThanOrEqual(
          6_000,
        );
        if (page.page.nextOffset !== null)
          expect(page.page.nextOffset).toBeGreaterThan(offset);
        collected.push(...page.page.items);
        offset = page.page.nextOffset;
        pages++;
      }
      expect(pages).toBeGreaterThan(1);
      expect(collected).toEqual(expected);
      expect(hash(collected)).toBe(opened.warnings.sha256);
      const first = await h.reviews[method](
        reviewOwner,
        { ...ref, section: 'warnings', maxBytes: 6_000 },
        signal(),
      );
      if (first.page.section !== 'warnings')
        throw Error('EXPECTED_WARNING_SECTION');
      const oneItem = structuredClone(first);
      oneItem.page.items = oneItem.page.items.slice(0, 1);
      oneItem.page.nextOffset = 1;
      const noItemRoom = Buffer.byteLength(JSON.stringify(oneItem)) - 1;
      expect(noItemRoom).toBeGreaterThanOrEqual(2_000);
      await expect(
        h.reviews[method](
          reviewOwner,
          { ...ref, section: 'warnings', maxBytes: noItemRoom },
          signal(),
        ),
      ).rejects.toMatchObject({ code: 'REVIEW_PAGE_TOO_SMALL' });
      expect(
        (
          await h.reviews[method](
            reviewOwner,
            { ...ref, section: 'warnings', offset: expected.length },
            signal(),
          )
        ).page,
      ).toMatchObject({ items: [], nextOffset: null });
      await expect(
        h.reviews[method](
          reviewOwner,
          { ...ref, section: 'warnings', offset: expected.length + 1 },
          signal(),
        ),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      await expect(
        h.reviews[method](
          reviewOwner,
          { ...ref, section: 'warnings', maxBytes: 2_000 },
          signal(),
        ),
      ).rejects.toMatchObject({ code: 'REVIEW_PAGE_TOO_SMALL' });
    }
    const issued = await h.reviews.nextBatch(
      reviewOwner,
      { ...ref, maxParagraphs: 1 },
      signal(),
    );
    expect(issued.warnings).toEqual(opened.warnings);
    const { batch, ...batchSummary } = issued;
    expect(Buffer.byteLength(JSON.stringify(batchSummary))).toBeLessThan(
      12_000,
    );
    expect(Buffer.byteLength(JSON.stringify(batch))).toBeLessThanOrEqual(
      12_000,
    );
    const recorded = await h.reviews.recordAssessment(
      reviewOwner,
      {
        ...ref,
        assessment: {
          batchId: issued.batch!.id,
          revision: ref.revision,
          attribution: { host: 'offline-warning-fixture', model: 'scripted' },
          paragraphs: issued.batch!.paragraphs.map(({ id }) => ({
            paragraphId: id,
            findings: [],
          })),
        },
      },
      signal(),
    );
    expect(recorded.warnings).toEqual(opened.warnings);
    expect(Buffer.byteLength(JSON.stringify(recorded))).toBeLessThan(12_000);
    await expect(
      h.reviews.report(
        otherReviewOwner,
        { ...ref, section: 'warnings' },
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
    h.get()!.project.activeSnapshotId = randomUUID();
    await expect(
      h.reviews.export(reviewOwner, { ...ref, section: 'warnings' }, signal()),
    ).rejects.toMatchObject({ code: 'OWNED_REVIEW_STALE' });
  } finally {
    h.reviews.close();
  }
});
it('reviews original exact UTF-8 sources/root, preserving BOM/CRLF and source beyond the truncated intake excerpt', async () => {
  const sources = {
    ...sourceFiles,
    'main.tex':
      '\ufeff\\documentclass{article}\r\n\\begin{document}\r\n%' +
      'x'.repeat(140000) +
      '\r\nA method after the extraction limit needs attribution.\r\n\\bibliography{references}\r\n\\end{document}\r\n',
  };
  const h = await harness(sources);
  // Recreate a valid stored excerpt from the pre-1-MiB importer. New imports now
  // retain the whole source; old snapshots must still review original ZIP bytes.
  const legacy = h.get()!;
  const extraction = legacy.snapshot.extraction!;
  extraction.text = Buffer.from(extraction.text)
    .subarray(0, 128 * 1024)
    .toString('utf8');
  extraction.blocks = extraction.blocks
    .filter((block) => block.start < extraction.text.length)
    .map((block) => ({
      ...block,
      end: Math.min(block.end, extraction.text.length),
    }));
  extraction.limitations.push(
    'SOURCE_TEXT_LIMIT:remaining source text was not extracted',
  );
  extraction.derivedHash = hashExtraction(extraction);
  legacy.snapshot.derivedHash = extraction.derivedHash;
  legacy.snapshot.limitations = extraction.limitations;
  h.set(legacy);
  const opened = await h.reviews.open(reviewOwner, h.ref, signal());
  expect(extraction.text).not.toContain('A method after');
  expect(
    h.engines[0]!.draft({
      sessionId: opened.reviewId,
      revision: opened.revision,
    }),
  ).toEqual({
    sources: {
      'main.tex': sources['main.tex'],
      'references.bib': sources['references.bib'],
    },
    root: 'main.tex',
  });
  expect(opened.source.sourceFiles).toBe(2);
  expect(opened).toMatchObject({
    persistence: 'process-local',
    source: { root: 'main.tex', intakeState: 'partial' },
    capabilities: {
      sourceVerification: 'not-wired',
      humanDecisions: false,
      sourceEdits: false,
    },
  });
  const batch = await h.reviews.nextBatch(
    reviewOwner,
    { reviewId: opened.reviewId, revision: opened.revision },
    signal(),
  );
  expect(
    batch.batch?.paragraphs.some((p) => p.text.includes('A method after')),
  ).toBe(true);
  h.reviews.close();
});
it('keeps coverage, proposed findings and byte-bounded advancing report/export pages separate from acceptance', async () => {
  const h = await harness(),
    opened = await h.reviews.open(reviewOwner, h.ref, signal()),
    ref = { reviewId: opened.reviewId, revision: opened.revision };
  const batch = (await h.reviews.nextBatch(reviewOwner, ref, signal())).batch!;
  const recorded = await h.reviews.recordAssessment(
    reviewOwner,
    {
      ...ref,
      assessment: {
        batchId: batch.id,
        revision: ref.revision,
        attribution: { host: 'offline-fixture', model: 'scripted' },
        paragraphs: batch.paragraphs.map((p) => ({
          paragraphId: p.id,
          findings: [
            {
              claim: p.text.trim(),
              kind: 'uncited-claim',
              reason: 'A'.repeat(600),
              ambiguous: false,
            },
          ],
        })),
      },
    },
    signal(),
  );
  expect(recorded.coverage.status).toBe('complete');
  expect(recorded.unresolved).toBe(recorded.findings);
  expect(recorded.findings).toBeGreaterThan(0);
  const full = await h.reviews.report(
    reviewOwner,
    { ...ref, maxBytes: 24000 },
    signal(),
  );
  if (full.page.section !== 'findings') throw Error('EXPECTED_FINDING_SECTION');
  const all = full.page.items;
  expect(all[0]!.finding.status).toBe('proposed');
  expect(all[0]!.context?.claim).toBe(all[0]!.finding.gap.claim);
  const one = structuredClone(full);
  one.page.items = one.page.items.slice(0, 1);
  one.page.nextOffset = 1;
  const budget = Math.max(2000, Buffer.byteLength(JSON.stringify(one)) + 2);
  const first = await h.reviews.report(
    reviewOwner,
    { ...ref, maxBytes: budget },
    signal(),
  );
  expect(first.page.nextOffset).toBe(1);
  expect(Buffer.byteLength(JSON.stringify(first))).toBeLessThanOrEqual(budget);
  const second = await h.reviews.export(
    reviewOwner,
    { ...ref, offset: first.page.nextOffset, maxBytes: 24000 },
    signal(),
  );
  expect(second.status).toBe('unreviewed-proposal');
  expect([...first.page.items, ...second.page.items]).toEqual(all);
  expect(second.page.nextOffset).toBeNull();
  await expect(
    h.reviews.report(reviewOwner, { ...ref, maxBytes: 2000 }, signal()),
  ).rejects.toMatchObject({ code: 'REVIEW_PAGE_TOO_SMALL' });
  h.reviews.close();
});
it('rejects injected owner/approval/source fields and incomplete batches atomically', async () => {
  const h = await harness();
  await expect(
    h.reviews.open(
      reviewOwner,
      { ...h.ref, ownerId: otherReviewOwner.subject },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  const opened = await h.reviews.open(reviewOwner, h.ref, signal()),
    ref = { reviewId: opened.reviewId, revision: opened.revision },
    batch = (await h.reviews.nextBatch(reviewOwner, ref, signal())).batch!;
  await expect(
    h.reviews.recordAssessment(
      reviewOwner,
      {
        ...ref,
        assessment: {
          batchId: batch.id,
          revision: ref.revision,
          attribution: { host: 'fixture', model: 'script' },
          paragraphs: [],
        },
      },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'paragraph-mismatch' });
  expect(
    (await h.reviews.report(reviewOwner, ref, signal())).coverage.assessed,
  ).toBe(0);
  await expect(
    h.reviews.recordAssessment(
      reviewOwner,
      { ...ref, approved: true, assessment: {} },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  h.reviews.close();
});
it('hides foreign/missing sessions, rejects old revisions, expires runs and fails closed after restart', async () => {
  const h = await harness(),
    opened = await h.reviews.open(reviewOwner, h.ref, signal()),
    ref = { reviewId: opened.reviewId, revision: opened.revision },
    before = h.read.mock.calls.length;
  await expect(
    h.reviews.report(otherReviewOwner, ref, signal()),
  ).rejects.toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
  expect(h.read.mock.calls).toHaveLength(before);
  await expect(
    h.reviews.report(
      reviewOwner,
      { ...ref, revision: '0'.repeat(64) },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'OWNED_REVIEW_STALE' });
  const restarted = new OwnedReviewSessions(h.options);
  await expect(
    restarted.report(reviewOwner, ref, signal()),
  ).rejects.toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
  restarted.close();
  h.time(3600001);
  await expect(
    h.reviews.report(reviewOwner, ref, signal()),
  ).rejects.toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
  expect(h.engines[0]!.list()).toEqual([]);
  h.reviews.close();
});
it.each(['deleted', 'head', 'raw', 'derived'] as const)(
  'blocks output and destroys contaminated state when %s authority changes during async work',
  async (change) => {
    const h = await harness();
    let release!: () => void, started!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
      }),
      entered = new Promise<void>((resolve) => {
        started = resolve;
      });
    const engine = new ReviewSessions();
    const wrapped: OwnedReviewEngine = {
      open: (draft) => engine.open(draft),
      nextBatch: (input) => engine.nextBatch(input),
      recordAssessment: (input) => engine.recordAssessment(input),
      close: () => engine.close(),
      report: async (input) => {
        const report = engine.report(input);
        started();
        await gate;
        return report;
      },
    };
    const reviews = new OwnedReviewSessions({
        ...h.options,
        createEngine: () => wrapped,
      }),
      opened = await reviews.open(reviewOwner, h.ref, signal()),
      ref = { reviewId: opened.reviewId, revision: opened.revision };
    const running = reviews.report(reviewOwner, ref, signal());
    await entered;
    if (change === 'deleted') h.set(undefined);
    else {
      const access = h.get()!;
      if (change === 'head') access.project.activeSnapshotId = randomUUID();
      if (change === 'raw') {
        access.snapshot.rawHash = 'f'.repeat(64);
        access.snapshot.extraction!.rawHash = access.snapshot.rawHash;
      }
      if (change === 'derived') {
        access.snapshot.derivedHash = 'e'.repeat(64);
        access.snapshot.extraction!.derivedHash = access.snapshot.derivedHash;
      }
      h.set(access);
    }
    release();
    await expect(running).rejects.toMatchObject({ code: 'OWNED_REVIEW_STALE' });
    expect(engine.list()).toEqual([]);
    h.set(h.initial);
    await expect(
      reviews.report(reviewOwner, ref, signal()),
    ).rejects.toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
    reviews.close();
    h.reviews.close();
  },
);
it('reserves per-owner capacity before asynchronous opens can race', async () => {
  const h = await harness();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const source = vi.fn(
    async (access: CurrentReviewSnapshot, abort: AbortSignal) => {
      await gate;
      return readOwnedSourceDraft(access, abort);
    },
  );
  const reviews = new OwnedReviewSessions({ ...h.options, readSource: source }),
    runs = Array.from({ length: 4 }, () =>
      reviews.open(reviewOwner, h.ref, signal()),
    );
  await vi.waitFor(() => expect(source).toHaveBeenCalledTimes(4));
  await expect(
    reviews.open(reviewOwner, h.ref, signal()),
  ).rejects.toMatchObject({ code: 'OWNED_REVIEW_LIMIT' });
  release();
  expect(await Promise.all(runs)).toHaveLength(4);
  reviews.close();
  h.reviews.close();
});

it('does not publish a run if the source head changes while its original ZIP is being read', async () => {
  const h = await harness();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const readSource = vi.fn(
    async (access: CurrentReviewSnapshot, abort: AbortSignal) => {
      await gate;
      return readOwnedSourceDraft(access, abort);
    },
  );
  const reviews = new OwnedReviewSessions({ ...h.options, readSource });
  const opening = reviews.open(reviewOwner, h.ref, signal());
  await vi.waitFor(() => expect(readSource).toHaveBeenCalledOnce());
  h.get()!.project.activeSnapshotId = randomUUID();
  release();
  await expect(opening).rejects.toMatchObject({ code: 'OWNED_REVIEW_STALE' });
  expect(h.engines[0]!.list()).toEqual([]);
  h.set(h.initial);
  expect(await reviews.open(reviewOwner, h.ref, signal())).toMatchObject({
    persistence: 'process-local',
  });
  reviews.close();
  h.reviews.close();
});

it('rejects a batch from another same-owner run without advancing its coverage', async () => {
  const h = await harness(),
    first = await h.reviews.open(reviewOwner, h.ref, signal()),
    second = await h.reviews.open(reviewOwner, h.ref, signal());
  const firstRef = { reviewId: first.reviewId, revision: first.revision },
    secondRef = { reviewId: second.reviewId, revision: second.revision };
  const batch = (await h.reviews.nextBatch(reviewOwner, firstRef, signal()))
    .batch!;
  await h.reviews.nextBatch(reviewOwner, secondRef, signal());
  await expect(
    h.reviews.recordAssessment(
      reviewOwner,
      {
        ...secondRef,
        assessment: {
          batchId: batch.id,
          revision: second.revision,
          attribution: { host: 'fixture', model: 'script' },
          paragraphs: batch.paragraphs.map((paragraph) => ({
            paragraphId: paragraph.id,
            findings: [],
          })),
        },
      },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'unknown-batch' });
  expect(
    (await h.reviews.report(reviewOwner, secondRef, signal())).coverage
      .assessed,
  ).toBe(0);
  h.reviews.close();
});
it('caps sessions globally as well as per owner', async () => {
  const h = await harness(),
    third = { subject: randomUUID() };
  const owners = [reviewOwner, otherReviewOwner, third],
    accesses = await Promise.all(
      owners.map((owner) => sourceReviewAccess(sourceFiles, owner)),
    );
  const reviews = new OwnedReviewSessions({
    ...h.options,
    snapshots: {
      read: async (actor) =>
        structuredClone(
          accesses.find((access) => access.project.ownerId === actor.subject),
        ),
    },
  });
  for (const access of accesses.slice(0, 2))
    for (let index = 0; index < 4; index++)
      await reviews.open(
        { subject: access.project.ownerId },
        { projectId: access.project.id, snapshotId: access.snapshot.id },
        signal(),
      );
  await expect(
    reviews.open(
      third,
      {
        projectId: accesses[2]!.project.id,
        snapshotId: accesses[2]!.snapshot.id,
      },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'OWNED_REVIEW_LIMIT' });
  reviews.close();
  h.reviews.close();
});

it('does not evict four valid same-head runs for forged, foreign or historical targets', async () => {
  const h = await harness(),
    runs = [];
  for (let index = 0; index < 4; index++)
    runs.push(await h.reviews.open(reviewOwner, h.ref, signal()));
  await expect(
    h.reviews.open(
      reviewOwner,
      { ...h.ref, projectId: randomUUID() },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
  await expect(
    h.reviews.open(
      reviewOwner,
      { ...h.ref, snapshotId: randomUUID() },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
  await expect(
    h.reviews.open(otherReviewOwner, h.ref, signal()),
  ).rejects.toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
  await expect(
    h.reviews.open(
      reviewOwner,
      { ...h.ref, ownerId: otherReviewOwner.subject },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  await expect(
    h.reviews.open(reviewOwner, h.ref, signal()),
  ).rejects.toMatchObject({ code: 'OWNED_REVIEW_LIMIT' });
  expect(h.engines).toHaveLength(4);
  for (const run of runs)
    expect(
      await h.reviews.report(
        reviewOwner,
        { reviewId: run.reviewId, revision: run.revision },
        signal(),
      ),
    ).toMatchObject({ reviewId: run.reviewId });
  h.reviews.close();
});

it('bounds metadata preflights globally before loading any original archive', async () => {
  const h = await harness(),
    third = { subject: randomUUID() },
    owners = [reviewOwner, otherReviewOwner, third];
  const accesses = await Promise.all(
    owners.map((owner) => sourceReviewAccess(sourceFiles, owner)),
  );
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const read = vi.fn(
    async (
      actor: typeof reviewOwner,
      _ref: { projectId: string; snapshotId: string },
      includeArchive: boolean,
    ) => {
      if (!includeArchive) await gate;
      const access = accesses.find(
        (value) => value.project.ownerId === actor.subject,
      );
      return access
        ? structuredClone({
            ...access,
            archive: includeArchive ? access.archive : null,
          })
        : undefined;
    },
  );
  const reviews = new OwnedReviewSessions({
    ...h.options,
    snapshots: { read },
  });
  const openings = accesses
    .slice(0, 2)
    .flatMap((access) =>
      Array.from({ length: 4 }, () =>
        reviews.open(
          { subject: access.project.ownerId },
          { projectId: access.project.id, snapshotId: access.snapshot.id },
          signal(),
        ),
      ),
    );
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(8));
  expect(read.mock.calls.every((call) => call[2] === false)).toBe(true);
  await expect(
    reviews.open(
      third,
      {
        projectId: accesses[2]!.project.id,
        snapshotId: accesses[2]!.snapshot.id,
      },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'OWNED_REVIEW_LIMIT' });
  expect(read).toHaveBeenCalledTimes(8);
  release();
  expect(await Promise.all(openings)).toHaveLength(8);
  reviews.close();
  h.reviews.close();
});

it('does not let a delayed old-head preflight evict a newer admitted run', async () => {
  const h = await harness();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  h.read.mockImplementationOnce(async () => {
    const captured = structuredClone(h.get()!);
    captured.archive = null;
    await gate;
    return captured;
  });
  const opening = h.reviews.open(reviewOwner, h.ref, signal());
  await vi.waitFor(() => expect(h.read).toHaveBeenCalledOnce());
  const newer = structuredClone(h.initial);
  newer.snapshot.id = randomUUID();
  newer.project.activeSnapshotId = newer.snapshot.id;
  h.set(newer);
  try {
    const current = await h.reviews.open(
      reviewOwner,
      { projectId: newer.project.id, snapshotId: newer.snapshot.id },
      signal(),
    );
    const ref = { reviewId: current.reviewId, revision: current.revision };
    expect(await h.reviews.report(reviewOwner, ref, signal())).toMatchObject({
      reviewId: current.reviewId,
    });
    release();
    await expect(opening).rejects.toMatchObject({
      code: 'OWNED_REVIEW_NOT_FOUND',
    });
    expect(await h.reviews.report(reviewOwner, ref, signal())).toMatchObject({
      reviewId: current.reviewId,
    });
  } finally {
    release();
    h.reviews.close();
  }
});

it('rejects a colliding engine id without deleting a different existing run', async () => {
  const h = await harness(),
    firstEngine = new ReviewSessions(),
    secondEngine = new ReviewSessions();
  let id = '',
    created = 0;
  const colliding: OwnedReviewEngine = {
    open: (draft) => ({ ...secondEngine.open(draft), sessionId: id }),
    nextBatch: (input) => secondEngine.nextBatch(input),
    recordAssessment: (input) => secondEngine.recordAssessment(input),
    report: (input) => secondEngine.report(input),
    close: () => secondEngine.close(),
  };
  const reviews = new OwnedReviewSessions({
    ...h.options,
    createEngine: () => (++created === 1 ? firstEngine : colliding),
  });
  const first = await reviews.open(reviewOwner, h.ref, signal());
  id = first.reviewId;
  await expect(
    reviews.open(reviewOwner, h.ref, signal()),
  ).rejects.toMatchObject({ code: 'OWNED_REVIEW_UNAVAILABLE' });
  expect(secondEngine.list()).toEqual([]);
  expect(firstEngine.list()).toHaveLength(1);
  expect(
    await reviews.report(
      reviewOwner,
      { reviewId: first.reviewId, revision: first.revision },
      signal(),
    ),
  ).toMatchObject({ reviewId: first.reviewId });
  reviews.close();
  h.reviews.close();
});
it('does not disguise PDFs or a mismatched original source root as editable TeX', async () => {
  const h = await harness(),
    access = h.get()!;
  access.snapshot.mediaType = 'application/pdf';
  access.snapshot.extraction!.format = 'pdf';
  h.set(access);
  await expect(
    h.reviews.open(reviewOwner, h.ref, signal()),
  ).rejects.toMatchObject({ code: 'REVIEW_FORMAT_UNSUPPORTED' });
  expect(h.engines).toHaveLength(0);
  const mismatched = structuredClone(h.initial);
  mismatched.snapshot.extraction!.rootPath = 'other.tex';
  await expect(
    readOwnedSourceDraft(mismatched, signal()),
  ).rejects.toMatchObject({ code: 'SOURCE_ROOT_MISMATCH' });
  h.reviews.close();
});
