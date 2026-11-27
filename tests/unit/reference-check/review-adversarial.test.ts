import { describe, expect, it } from 'vitest';
import { createCitationReview } from '../../../src/references/review/index.js';
import type {
  CitationReview,
  HumanDecisionAccess,
  ReviewBatch,
  ReviewResult,
} from '../../../src/references/review/index.js';
import type {
  Draft,
  ParagraphFinding,
} from '../../../src/references/audit/scan.js';

const claim = 'Earlier experiments reduced latency';
const draft: Draft = {
  root: 'main.tex',
  sources: { 'main.tex': claim + '.\n\nAn independent paragraph.' },
};
const finding: ParagraphFinding = {
  claim,
  kind: 'uncited-claim',
  reason: 'Prior-work attribution requires review.',
  ambiguous: false,
};
function take<T>(result: ReviewResult<T>): T {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}
function issue(review: CitationReview): ReviewBatch {
  const batch = take(review.nextBatch());
  if (!batch) throw new Error('MISSING_BATCH');
  return batch;
}
function submit(
  review: CitationReview,
  batch: ReviewBatch,
  proposals: ParagraphFinding[] = [finding],
) {
  return review.recordAssessment({
    batchId: batch.id,
    revision: batch.revision,
    attribution: { host: 'fixture', model: 'scripted' },
    paragraphs: batch.paragraphs.map((paragraph, index) => ({
      paragraphId: paragraph.id,
      findings: index === 0 ? proposals : [],
    })),
  });
}
function session(reviewId: string) {
  let decisions!: HumanDecisionAccess;
  const review = createCitationReview(draft, {
    reviewId,
    attachHumanDecisions: (access) => {
      decisions = access;
    },
  });
  const batch = issue(review);
  const result = take(submit(review, batch));
  return { review, decisions, batch, id: result.findings[0]!.gap.id };
}

describe('independent citation review adversarial regressions', () => {
  it('does not replay an old human rejection against a new assessment after an edit/revert', () => {
    const { review, decisions, batch, id } = session('revert-boundary');
    const oldDecision = {
      revision: batch.revision,
      findingId: id,
      batchId: batch.id,
      decision: 'reject',
      actor: 'trusted-human',
    };
    expect(decisions.record(oldDecision).ok).toBe(true);
    review.updateDraft({
      ...draft,
      sources: { ...draft.sources, 'main.tex': 'A changed revision.' },
    });
    review.updateDraft(draft);
    const fresh = issue(review);
    take(submit(review, fresh));
    expect(fresh.id).not.toBe(batch.id);
    expect(review.summary().findings[0]!.status).toBe('proposed');
    expect(decisions.record(oldDecision)).toEqual({
      ok: false,
      error: { code: 'stale-decision' },
    });
    expect(review.summary().unresolvedFindings).toHaveLength(1);
    expect(
      decisions.record({
        ...oldDecision,
        batchId: fresh.id,
        decision: 'confirm',
      }).ok,
    ).toBe(true);
    expect(review.summary().unresolvedFindings[0]!.status).toBe('confirmed');
  });

  it('does not accept a human decision routed from another review session of the same draft', () => {
    const first = session('first-session');
    const second = session('second-session');
    expect(first.batch.id).not.toBe(second.batch.id);
    const foreignDecision = {
      revision: first.batch.revision,
      findingId: first.id,
      batchId: first.batch.id,
      decision: 'reject',
      actor: 'trusted-human',
    };
    expect(second.decisions.record(foreignDecision)).toEqual({
      ok: false,
      error: { code: 'stale-decision' },
    });
    expect(second.review.summary().unresolvedFindings).toHaveLength(1);
  });

  it.each([
    ['identical record', finding],
    [
      'conflicting ambiguity',
      { ...finding, ambiguous: true, reason: 'Attribution is uncertain.' },
    ],
  ])('atomically rejects a duplicate claim with %s', (_, duplicate) => {
    const review = createCitationReview(draft, {
      reviewId: 'duplicate-conflict',
    });
    const batch = issue(review);
    const result = submit(review, batch, [finding, duplicate]);
    expect(result).toEqual({ ok: false, error: { code: 'duplicate-finding' } });
    expect(review.summary().coverage.assessed).toBe(0);
    expect(review.summary().findings).toEqual([]);
    expect(issue(review)).toEqual(batch);
    expect(submit(review, batch).ok).toBe(true);
  });

  it('keeps duplicate text in separate paragraphs independently located and unresolved', () => {
    const review = createCitationReview(
      {
        root: 'main.tex',
        sources: { 'main.tex': claim + '.\n\n' + claim + '.' },
      },
      { reviewId: 'duplicate-paragraphs' },
    );
    const batch = issue(review);
    const result = take(
      review.recordAssessment({
        batchId: batch.id,
        revision: batch.revision,
        attribution: { host: 'fixture', model: 'scripted' },
        paragraphs: batch.paragraphs.map((paragraph) => ({
          paragraphId: paragraph.id,
          findings: [finding],
        })),
      }),
    );
    expect(result.coverage.status).toBe('complete');
    expect(new Set(result.findings.map(({ gap }) => gap.id)).size).toBe(2);
    expect(result.unresolvedFindings).toHaveLength(2);
  });

  it('ignores mutations to nested citation context returned to the host', () => {
    const review = createCitationReview(
      {
        root: 'main.tex',
        sources: {
          'main.tex':
            'Prior work \\cite{old} reduced latency.\n\nAnother paragraph.',
          'refs.bib': '',
        },
      },
      { reviewId: 'context-snapshot' },
    );
    const batch = issue(review);
    batch.paragraphs[0]!.citationKeys.push('forged');
    batch.paragraphs[0]!.context.references[0]!.key = 'forged';
    const repeated = issue(review);
    expect(repeated.paragraphs[0]!.citationKeys).toEqual(['old']);
    expect(repeated.paragraphs[0]!.context.references[0]!.key).toBe('old');
  });
});
