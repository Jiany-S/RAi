import { expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { OwnedReviewSessions } from '../../src/citation-projects/owned-review.js';
import { readOwnedSourceDraft } from '../../src/citation-projects/review-source.js';
import type { ReviewJournal } from '../../src/citation-projects/review-journal.js';
import { ReviewSessions } from '../../src/review-ui/service.js';
import {
  createSyntheticDemoSessions,
  seedSyntheticDemo,
} from '../../src/review-ui/demo.js';
import {
  sourceReviewAccess,
  reviewOwner,
  otherReviewOwner,
} from '../helpers/owned-review.js';

async function fixture(
  mode: 'normal' | 'revoke' | 'storage-failure' | 'large',
) {
  const synthetic = createSyntheticDemoSessions(),
    original = await seedSyntheticDemo(synthetic);
  let access: Awaited<ReturnType<typeof sourceReviewAccess>> | undefined =
    await sourceReviewAccess({ ...synthetic.draft(original).sources });
  const sourceRef = {
    projectId: access.project.id,
    snapshotId: access.snapshot.id,
  };
  const journal: ReviewJournal = {
    async save() {
      if (mode === 'storage-failure')
        throw Error('private database details must not escape');
    },
    async list() {
      return [];
    },
    async read() {
      return undefined;
    },
  };
  let preparations = 0;
  const evidence = {
    ...synthetic.options.evidence!,
    async prepare(
      ...args: Parameters<
        NonNullable<typeof synthetic.options.evidence>['prepare']
      >
    ) {
      preparations++;
      const result = await synthetic.options.evidence!.prepare(...args);
      if (mode === 'large') {
        const base = result.candidates.find((e) => e.identity === 'verified')!;
        if (!base.record) throw Error('EXPECTED_FIXTURE_RECORD');
        const text = 'Declared synthetic source text. '.repeat(380);
        return {
          ...result,
          candidates: Array.from({ length: 3 }, (_, index) => ({
            ...structuredClone(base),
            id: createHash('sha256')
              .update(JSON.stringify([base.id, preparations, index]))
              .digest('hex'),
            record: { ...base.record!, abstract: text },
            inspectedText: text,
            passage: {
              text,
              start: 0,
              end: text.length,
              locator: 'Declared synthetic abstract',
            },
          })),
        };
      }
      if (mode === 'revoke') access = undefined;
      return result;
    },
  };
  const runs = new OwnedReviewSessions({
    snapshots: {
      async read() {
        return access;
      },
    },
    readSource: readOwnedSourceDraft,
    journal,
    createEngine: (actor) =>
      new ReviewSessions({
        ...synthetic.options,
        evidence,
        decisionActor: actor.subject,
      }),
  });
  const signal = () => new AbortController().signal;
  const open = await runs.open(reviewOwner, sourceRef, signal()),
    ref = { reviewId: open.reviewId, revision: open.revision };
  const batch = (await runs.nextBatch(reviewOwner, ref, signal())).batch!;
  const claim = 'Synthetic exposure improved recall.';
  await runs.recordAssessment(
    reviewOwner,
    {
      ...ref,
      assessment: {
        batchId: batch.id,
        revision: ref.revision,
        attribution: { host: 'declared unit fixture', model: 'no-inference' },
        paragraphs: batch.paragraphs.map((p) => ({
          paragraphId: p.id,
          findings: p.text.includes(claim)
            ? [
                {
                  claim,
                  kind: 'uncited-claim',
                  reason: 'Declared fixture.',
                  ambiguous: false,
                },
              ]
            : [],
        })),
      },
    },
    signal(),
  );
  const view = await runs.operatorView(reviewOwner, ref, signal()),
    claimId = view.page.items[0]!.finding.gap.id;
  return {
    runs,
    ref,
    claimId,
    claim,
    open,
    signal,
    preparations: () => preparations,
    close() {
      runs.close();
      synthetic.close();
    },
  };
}
it('keeps a finding and every long source navigable after repeated accepted evidence lookups', async () => {
  const h = await fixture('large');
  try {
    for (let i = 0; i < 2; i++) {
      const result = await h.runs.inspectEvidence(
        reviewOwner,
        { ...h.ref, claimId: h.claimId, input: {} },
        h.signal(),
      );
      expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(
        128000,
      );
    }
    const view = await h.runs.operatorView(
      reviewOwner,
      { ...h.ref, maxBytes: 128000 },
      h.signal(),
    );
    expect(view.page.items[0]!.evidenceCount).toBe(6);
    expect(view.page.items[0]!.finding.gap.id).toBe(h.claimId);
    expect(Buffer.byteLength(JSON.stringify(view))).toBeLessThan(24000);
    for (const operator of [true, false]) {
      let offset: number | null = 0;
      const ids: string[] = [];
      while (offset !== null) {
        const page:
          | Awaited<ReturnType<OwnedReviewSessions['operatorEvidence']>>
          | Awaited<ReturnType<OwnedReviewSessions['report']>> = operator
          ? await h.runs.operatorEvidence(
              reviewOwner,
              { ...h.ref, claimId: h.claimId, offset, maxBytes: 24000 },
              h.signal(),
            )
          : await h.runs.report(
              reviewOwner,
              { ...h.ref, section: 'evidence', offset, maxBytes: 24000 },
              h.signal(),
            );
        expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThanOrEqual(
          24000,
        );
        if (operator)
          expect(page).toMatchObject({
            reviewId: view.reviewId,
            revision: view.revision,
            generation: view.generation,
            claimId: h.claimId,
            evidenceHash: view.page.items[0]!.evidenceHash,
            source: { snapshotId: view.source.snapshotId },
          });
        if (page.page.section !== 'evidence')
          throw Error('EXPECTED_EVIDENCE_PAGE');
        for (const candidate of page.page.items) {
          expect(candidate.inspectedText).toBe(
            'Declared synthetic source text. '.repeat(380),
          );
          expect(candidate.passage).toMatchObject({
            textSource: 'inspectedText',
            start: 0,
            end: candidate.inspectedText!.length,
          });
          expect(candidate.record).toMatchObject({
            abstractSource: 'inspectedText',
          });
          expect(candidate.passage?.text).toBeUndefined();
          expect(candidate.record?.abstract).toBeUndefined();
          ids.push(candidate.id);
        }
        expect(
          page.page.nextOffset === null || page.page.nextOffset > offset,
        ).toBe(true);
        offset = page.page.nextOffset;
      }
      expect(new Set(ids).size).toBe(6);
    }
  } finally {
    h.close();
  }
});
it('checks owner before evidence access and discards an evidence result after source revocation during retrieval', async () => {
  const h = await fixture('revoke');
  try {
    await expect(
      h.runs.inspectEvidence(
        otherReviewOwner,
        { ...h.ref, claimId: h.claimId, input: {} },
        h.signal(),
      ),
    ).rejects.toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
    expect(h.preparations()).toBe(0);
    await expect(
      h.runs.inspectEvidence(
        reviewOwner,
        { ...h.ref, claimId: h.claimId, input: {} },
        h.signal(),
      ),
    ).rejects.toMatchObject({ code: 'OWNED_REVIEW_STALE' });
    await expect(
      h.runs.operatorView(reviewOwner, h.ref, h.signal()),
    ).rejects.toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
  } finally {
    h.close();
  }
});
it('retains downloadable guidance and explicitly marks the decision unsaved when the journal fails', async () => {
  const h = await fixture('storage-failure');
  try {
    const evidence = (
      await h.runs.inspectEvidence(
        reviewOwner,
        { ...h.ref, claimId: h.claimId, input: {} },
        h.signal(),
      )
    ).candidates.find((e) => e.identity === 'verified')!;
    await h.runs.recordEvidenceAssessment(
      reviewOwner,
      {
        ...h.ref,
        claimId: h.claimId,
        evidenceId: evidence.id,
        assessment: {
          attribution: { host: 'declared fixture', model: 'no-inference' },
          answer: {
            label: 'supported',
            explanation: 'Declared fixture.',
            sentenceQuotes: [{ text: h.claim, start: 0, end: h.claim.length }],
            abstractQuotes: [{ text: h.claim, start: 0, end: h.claim.length }],
          },
        },
      },
      h.signal(),
    );
    const preview = await h.runs.previewCitation(
      reviewOwner,
      {
        ...h.ref,
        claimId: h.claimId,
        evidenceId: evidence.id,
        templateId: h.open.template!.id,
      },
      h.signal(),
    );
    if (preview.status !== 'proposed') throw Error('EXPECTED_FIXTURE_PREVIEW');
    const view = await h.runs.operatorView(reviewOwner, h.ref, h.signal());
    await expect(
      h.runs.decide(
        reviewOwner,
        {
          ...h.ref,
          generation: view.generation,
          claimId: h.claimId,
          evidenceId: evidence.id,
          previewId: preview.id,
          action: 'accept',
        },
        h.signal(),
      ),
    ).rejects.toMatchObject({
      code: 'REVIEW_STORAGE_UNAVAILABLE',
      message: 'REVIEW_STORAGE_UNAVAILABLE',
    });
    const recoverable = await h.runs.operatorView(
      reviewOwner,
      h.ref,
      h.signal(),
    );
    expect(recoverable.reportPersistence.state).toBe('unsaved');
    expect(recoverable.resolution.accepted).toBe(1);
    expect(
      (await h.runs.download(reviewOwner, h.ref, h.signal())).reportPersistence
        .state,
    ).toBe('unsaved');
  } finally {
    h.close();
  }
});
