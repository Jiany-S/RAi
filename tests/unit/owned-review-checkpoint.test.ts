import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { OwnedReviewSessions } from '../../src/citation-projects/owned-review.js';
import { OwnedReviewError } from '../../src/citation-projects/review-contracts.js';
import type {
  ReviewJournal,
  StoredReviewCheckpoint,
} from '../../src/citation-projects/review-journal.js';
import type { CurrentReviewSnapshot } from '../../src/citation-projects/repository.js';
import { readOwnedSourceDraft } from '../../src/citation-projects/review-source.js';
import { ReviewSessions } from '../../src/review-ui/service.js';
import {
  reviewOwner,
  otherReviewOwner,
  sourceReviewAccess,
} from '../helpers/owned-review.js';

const signal = () => new AbortController().signal;
async function fixture(save?: ReviewJournal['save']) {
  const access: CurrentReviewSnapshot = await sourceReviewAccess();
  let stored: StoredReviewCheckpoint | undefined;
  const journal: ReviewJournal = {
    save: vi.fn(
      save ??
        (async (_actor, checkpoint) => {
          stored = structuredClone(checkpoint);
        }),
    ),
    async list() {
      return [];
    },
    async read(actor) {
      return actor.subject === stored?.savedBy
        ? structuredClone(stored)
        : undefined;
    },
  };
  const options = {
    journal,
    snapshots: {
      async read() {
        return access;
      },
    },
    readSource: readOwnedSourceDraft,
    createEngine: () => new ReviewSessions(),
  };
  const reviews = new OwnedReviewSessions(options);
  const sourceRef = {
    projectId: access.project.id,
    snapshotId: access.snapshot.id,
  };
  const opened = await reviews.open(reviewOwner, sourceRef, signal());
  const ref = { reviewId: opened.reviewId, revision: opened.revision };
  const next = () =>
    reviews.nextBatch(reviewOwner, { ...ref, maxParagraphs: 1 }, signal());
  const input = (
    batch: NonNullable<Awaited<ReturnType<typeof next>>['batch']>,
  ) => ({
    ...ref,
    assessment: {
      batchId: batch.id,
      revision: ref.revision,
      attribution: {
        host: 'declared checkpoint fixture',
        model: 'no-inference',
      },
      paragraphs: batch.paragraphs.map((paragraph) => ({
        paragraphId: paragraph.id,
        findings: [],
      })),
    },
  });
  return {
    reviews,
    options,
    journal,
    sourceRef,
    ref,
    next,
    input,
    stored: () => stored,
    change: () => {
      access!.project.activeSnapshotId = randomUUID();
    },
  };
}

it('preserves the first assessed batch across restart without a save action, and makes later unsaved work explicit', async () => {
  const h = await fixture();
  let restarted: OwnedReviewSessions | undefined;
  try {
    const first = (await h.next()).batch!;
    const assessment = h.input(first);
    const accepted = await h.reviews.recordAssessment(
      reviewOwner,
      assessment,
      signal(),
    );
    expect(accepted).toMatchObject({
      coverage: { assessed: 1 },
      reportPersistence: { state: 'saved' },
    });
    expect(h.stored()!.report.coverage.assessed).toBe(1);
    expect(h.stored()!.report.decisions).toEqual([]);
    await expect(
      h.reviews.recordAssessment(reviewOwner, assessment, signal()),
    ).rejects.toMatchObject({ code: 'replayed-batch' });
    const second = (await h.next()).batch!;
    const later = await h.reviews.recordAssessment(
      reviewOwner,
      h.input(second),
      signal(),
    );
    expect(later).toMatchObject({
      coverage: { assessed: 2 },
      reportPersistence: { state: 'unsaved' },
    });
    expect(h.journal.save).toHaveBeenCalledOnce();
    h.reviews.close();
    restarted = new OwnedReviewSessions(h.options);
    expect(
      await restarted.list(reviewOwner, h.sourceRef.projectId, signal()),
    ).toEqual([]);
    const saved = await restarted.readSaved(
      reviewOwner,
      h.sourceRef.projectId,
      h.ref.reviewId,
      signal(),
    );
    expect(saved.report.coverage.assessed).toBe(1);
    expect(saved.resume).toBe('fresh-run-required-after-restart');
    await expect(
      restarted.readSaved(
        otherReviewOwner,
        h.sourceRef.projectId,
        h.ref.reviewId,
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
    h.change();
    await expect(
      restarted.readSaved(
        reviewOwner,
        h.sourceRef.projectId,
        h.ref.reviewId,
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'OWNED_REVIEW_STALE' });
  } finally {
    h.reviews.close();
    restarted?.close();
  }
});

it.each(['REVIEW_STORAGE_LIMIT', 'REVIEW_STORAGE_UNAVAILABLE'] as const)(
  'returns accepted coverage on %s and permits explicit save recovery without replay',
  async (code) => {
    let fail = true;
    const h = await fixture(async () => {
      if (fail) throw new OwnedReviewError(code);
    });
    try {
      const first = (await h.next()).batch!;
      const accepted = await h.reviews.recordAssessment(
        reviewOwner,
        h.input(first),
        signal(),
      );
      expect(accepted).toMatchObject({
        coverage: { assessed: 1 },
        earlyCheckpointError: code,
        reportPersistence: { state: 'unsaved', savedAt: null },
      });
      const second = (await h.next()).batch!;
      await h.reviews.recordAssessment(reviewOwner, h.input(second), signal());
      expect(h.journal.save).toHaveBeenCalledOnce();
      fail = false;
      await h.reviews.checkpoint(reviewOwner, h.ref, signal());
      expect(h.journal.save).toHaveBeenCalledTimes(2);
      expect(
        await h.reviews.report(reviewOwner, h.ref, signal()),
      ).toMatchObject({
        coverage: { assessed: 2 },
        reportPersistence: { state: 'saved' },
      });
    } finally {
      h.reviews.close();
    }
  },
);

it('bounds an unresponsive journal when authority remains available, without marking later work saved after a late acknowledgment', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const h = await fixture(async () => {
    await gate;
  });
  try {
    const first = (await h.next()).batch!;
    const accepted = await h.reviews.recordAssessment(
      reviewOwner,
      h.input(first),
      signal(),
    );
    expect(accepted).toMatchObject({
      coverage: { assessed: 1 },
      earlyCheckpointError: 'REVIEW_STORAGE_UNAVAILABLE',
      reportPersistence: { state: 'unsaved', savedAt: null },
    });
    const second = (await h.next()).batch!;
    await h.reviews.recordAssessment(reviewOwner, h.input(second), signal());
    release();
    await vi.waitFor(async () =>
      expect(
        await h.reviews.report(reviewOwner, h.ref, signal()),
      ).toMatchObject({
        coverage: { assessed: 2 },
        reportPersistence: { state: 'unsaved', savedAt: null },
      }),
    );
    expect(h.journal.save).toHaveBeenCalledOnce();
  } finally {
    release();
    h.reviews.close();
  }
}, 15000);

it('still blocks output when storage failure is followed by an unavailable authority check', async () => {
  const h = await fixture(async () => {
    blockAuthority();
    throw new OwnedReviewError('REVIEW_STORAGE_UNAVAILABLE');
  });
  const blockAuthority = () => {
    vi.spyOn(h.options.snapshots, 'read').mockRejectedValue(
      new Error('private database diagnostics'),
    );
  };
  try {
    const batch = (await h.next()).batch!;
    await expect(
      h.reviews.recordAssessment(reviewOwner, h.input(batch), signal()),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
    await expect(
      h.reviews.report(reviewOwner, h.ref, signal()),
    ).rejects.toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
  } finally {
    h.reviews.close();
  }
});

it.each(['change', 'cancel'] as const)(
  'fences an automatic checkpoint across %s while preserving no successful stale response',
  async (mode) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const h = await fixture(async () => {
      await gate;
    });
    try {
      const controller = new AbortController();
      const first = (await h.next()).batch!;
      const pending = h.reviews.recordAssessment(
        reviewOwner,
        h.input(first),
        controller.signal,
      );
      const rejected = expect(pending).rejects.toMatchObject({
        code: mode === 'change' ? 'OWNED_REVIEW_STALE' : 'CANCELLED',
      });
      await vi.waitFor(() => expect(h.journal.save).toHaveBeenCalledOnce());
      if (mode === 'change') h.change();
      else controller.abort();
      release();
      await rejected;
      await expect(
        h.reviews.report(reviewOwner, h.ref, signal()),
      ).rejects.toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
    } finally {
      release();
      h.reviews.close();
    }
  },
);
