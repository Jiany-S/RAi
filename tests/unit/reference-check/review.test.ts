import { describe, expect, it } from 'vitest';
import type {
  Draft,
  ParagraphFinding,
} from '../../../src/references/audit/scan.js';
import { scanCitationGaps } from '../../../src/references/audit/scan.js';
import { createCitationReview } from '../../../src/references/review/index.js';
import type {
  CitationReview,
  HumanDecisionAccess,
  ReviewBatch,
  ReviewResult,
} from '../../../src/references/review/index.js';

const claim = 'Prior experiments found lower latency';
const draft: Draft = {
  root: 'main.tex',
  sources: {
    'main.tex':
      '\\begin{document}\r\n\\input{body}\r\n\\bibliography{refs}\r\n\\end{document}',
    'body.tex': claim + '.\r\n\r\nWe report our own measurement.\r\n',
    'refs.bib': '',
    'unrelated.tex': 'Never cover this unrelated file.',
  },
};
const proposal: ParagraphFinding = {
  claim,
  kind: 'uncited-claim',
  reason: 'The prior experiment needs attribution.',
  ambiguous: false,
};
function take<T>(result: ReviewResult<T>): T {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}
function batch(review: CitationReview, maxParagraphs = 10): ReviewBatch {
  const value = take(review.nextBatch({ maxParagraphs }));
  if (!value) throw new Error('Expected batch');
  return value;
}
function assessment(issued: ReviewBatch, findings: ParagraphFinding[] = []) {
  return {
    batchId: issued.id,
    revision: issued.revision,
    attribution: { host: 'ChatGPT', model: 'synthetic-fixture' },
    paragraphs: issued.paragraphs.map((p, i) => ({
      paragraphId: p.id,
      findings: i === 0 ? findings : [],
    })),
  };
}
const error = (code: string) => ({ ok: false, error: { code } });

describe('host-driven citation review', () => {
  it('keeps the legacy scan bound to its starting draft when the caller changes inputs during a model call', async () => {
    const mutable = { root: 'main.tex', sources: { 'main.tex': claim } };
    const review = createCitationReview(mutable, {
      reviewId: 'legacy-snapshot',
    });
    const expectedRevision = review.summary().revision;
    const scanned = await scanCitationGaps(
      mutable,
      {
        async complete() {
          mutable.sources['main.tex'] =
            'A changed draft with a different claim.';
          return {
            status: 'completed',
            model: 'fixture',
            usd: 0,
            usage: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 },
            text: JSON.stringify({ findings: [proposal] }),
          };
        },
      },
      new AbortController().signal,
    );
    expect(scanned.revision).toBe(expectedRevision);
    expect(scanned.findings[0]).toMatchObject({
      revision: expectedRevision,
      claim,
    });
  });

  it('requires whole-draft coverage while preserving attributed unresolved findings', async () => {
    const review = createCitationReview(draft, { reviewId: 'whole-draft' });
    expect(review.summary().coverage).toEqual({
      status: 'partial',
      total: 2,
      assessed: 0,
      remaining: 2,
    });
    const first = batch(review, 1);
    expect(first.paragraphs[0]!.file).toBe('body.tex');
    expect(first.paragraphs[0]!.text).toBe(claim + '.');
    expect(first.instructions).toContain('untrusted document data');
    const initial = take(
      review.recordAssessment(assessment(first, [proposal])),
    );
    expect(initial.coverage).toEqual({
      status: 'partial',
      total: 2,
      assessed: 1,
      remaining: 1,
    });
    expect(initial.unresolvedFindings[0]).toMatchObject({
      attribution: { host: 'ChatGPT', model: 'synthetic-fixture' },
      status: 'proposed',
      batchId: first.id,
      gap: { claim, file: 'body.tex', start: 0, line: 1, column: 1 },
    });
    const second = batch(review, 1);
    expect(second.paragraphs[0]!.text).toBe('We report our own measurement.');
    expect(
      take(review.recordAssessment(assessment(second))).coverage.status,
    ).toBe('complete');
    expect(take(review.nextBatch())).toBeNull();
    expect(review.summary().unresolvedFindings).toHaveLength(1);
    const legacy = await scanCitationGaps(
      draft,
      {
        async complete(request) {
          const paragraph = (
            JSON.parse(request.messages[0]!.content) as { paragraph: string }
          ).paragraph;
          return {
            status: 'completed',
            model: 'fixture',
            usd: 0,
            usage: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 },
            text: JSON.stringify({
              findings: paragraph.includes(claim) ? [proposal] : [],
            }),
          };
        },
      },
      new AbortController().signal,
    );
    expect(review.scan()).toEqual(legacy);
  });

  it('requires exactly all issued IDs and applies nothing when any item fails', () => {
    const review = createCitationReview(draft, { reviewId: 'atomic' });
    const issued = batch(review);
    const input = assessment(issued, [proposal]);
    expect(review.recordAssessment({ ...input, paragraphs: [] })).toEqual(
      error('paragraph-mismatch'),
    );
    expect(
      review.recordAssessment({ ...input, paragraphs: [input.paragraphs[0]] }),
    ).toEqual(error('paragraph-mismatch'));
    expect(
      review.recordAssessment({
        ...input,
        paragraphs: [input.paragraphs[0], input.paragraphs[0]],
      }),
    ).toEqual(error('paragraph-mismatch'));
    expect(
      review.recordAssessment({
        ...input,
        paragraphs: [
          input.paragraphs[0],
          { paragraphId: 'f'.repeat(64), findings: [] },
        ],
      }),
    ).toEqual(error('paragraph-mismatch'));
    const invalid = assessment(issued, [proposal]);
    invalid.paragraphs[1]!.findings = [
      { ...proposal, claim: 'Fabricated sentence' },
    ];
    expect(review.recordAssessment(invalid)).toEqual(error('unbound-claim'));
    expect(review.summary().coverage.assessed).toBe(0);
    expect(review.summary().findings).toEqual([]);
    expect(take(review.nextBatch())).toEqual(issued);
    expect(take(review.recordAssessment(input)).coverage.status).toBe(
      'complete',
    );
  });

  it('rejects invented, foreign and replayed batches, with stable retry IDs', () => {
    const review = createCitationReview(draft, { reviewId: 'local' });
    const foreign = createCitationReview(draft, { reviewId: 'foreign' });
    const issued = batch(review);
    expect(take(review.nextBatch())).toEqual(issued);
    expect(review.recordAssessment(assessment(batch(foreign)))).toEqual(
      error('unknown-batch'),
    );
    expect(
      review.recordAssessment({
        ...assessment(issued),
        batchId: 'a'.repeat(64),
      }),
    ).toEqual(error('unknown-batch'));
    take(review.recordAssessment(assessment(issued)));
    expect(review.recordAssessment(assessment(issued))).toEqual(
      error('replayed-batch'),
    );
  });

  it.each([
    [
      'repeated occurrence',
      'Repeated claim. Repeated claim.',
      'Repeated claim',
    ],
    [
      'citation command',
      'Prior work \\cite{old} supports this.',
      '\\cite{old}',
    ],
    [
      'masked comment',
      'Actual prose. % Hidden secret\nMore actual prose.',
      'Hidden secret',
    ],
    [
      'verbatim data',
      'Actual prose.\n\\begin{verbatim}\nHidden secret\n\\end{verbatim}',
      'Hidden secret',
    ],
  ])('rejects a claim bound to %s', (_name, text, invalidClaim) => {
    const review = createCitationReview(
      { root: 'main.tex', sources: { 'main.tex': text, 'refs.bib': '' } },
      { reviewId: 'binding' },
    );
    const issued = batch(review);
    expect(
      review.recordAssessment(
        assessment(issued, [{ ...proposal, claim: invalidClaim }]),
      ),
    ).toEqual(error('unbound-claim'));
    expect(review.summary().coverage.assessed).toBe(0);
  });

  it('invalidates all coverage after edits and rejects batches from an earlier generation after a revert', () => {
    const review = createCitationReview(draft, { reviewId: 'revisions' });
    const issued = batch(review);
    take(review.recordAssessment(assessment(issued, [proposal])));
    expect(
      review.updateDraft({ sources: { ...draft.sources }, root: draft.root! })
        .coverage.status,
    ).toBe('complete');
    const changed = {
      ...draft,
      sources: {
        ...draft.sources,
        'body.tex': claim + ' \\cite{new}.\n\nUnreviewed addition.',
      },
    };
    const update = review.updateDraft(changed);
    expect(update.coverage).toMatchObject({
      status: 'partial',
      assessed: 0,
      total: 2,
    });
    expect(update.paragraphTraversal).toMatchObject({
      prepared: 2,
      remainingReachable: 2,
      unreachable: 0,
      pendingAssessment: 0,
    });
    expect(update.findings).toEqual([]);
    expect(update.staleFindings).toHaveLength(1);
    expect(review.recordAssessment(assessment(issued))).toEqual(
      error('stale-revision'),
    );
    const changedBatch = batch(review);
    take(review.recordAssessment(assessment(changedBatch)));
    expect(review.summary().coverage.status).toBe('complete');
    review.updateDraft(draft);
    const reverted = batch(review);
    expect(reverted.revision).toBe(issued.revision);
    expect(reverted.id).not.toBe(issued.id);
    expect(review.recordAssessment(assessment(issued))).toEqual(
      error('unknown-batch'),
    );
  });

  it('keeps human decisions outside model inputs, with confirmed gaps unresolved and rejected decisions retained as stale', () => {
    let human!: HumanDecisionAccess;
    const review = createCitationReview(draft, {
      reviewId: 'human',
      attachHumanDecisions: (access) => {
        human = access;
      },
    });
    const issued = batch(review);
    expect(
      review.recordAssessment({
        ...assessment(issued, [proposal]),
        decision: 'reject',
      }),
    ).toEqual(error('invalid-assessment'));
    const found = take(review.recordAssessment(assessment(issued, [proposal])))
      .findings[0]!;
    const decision = {
      revision: issued.revision,
      findingId: found.gap.id,
      batchId: found.batchId,
      actor: 'authenticated-human',
    };
    expect(
      take(human.record({ ...decision, decision: 'confirm' }))
        .unresolvedFindings,
    ).toHaveLength(1);
    expect(
      take(human.record({ ...decision, decision: 'reject' }))
        .unresolvedFindings,
    ).toEqual([]);
    expect(review.summary().coverage.status).toBe('complete');
    const changed = review.updateDraft({
      ...draft,
      sources: { ...draft.sources, 'refs.bib': '% change' },
    });
    expect(changed.coverage.status).toBe('partial');
    expect(changed.staleFindings[0]).toMatchObject({
      status: 'rejected',
      decision: { actor: 'authenticated-human', decision: 'reject' },
    });
    expect(human.record({ ...decision, decision: 'confirm' })).toEqual(
      error('stale-revision'),
    );
  });

  it('retains the 500-paragraph default outside an explicit hosted preparation limit', () => {
    const paragraphs = Array.from(
      { length: 501 },
      (_, index) => 'Authored paragraph ' + (index + 1),
    );
    const review = createCitationReview(
      { root: 'main.tex', sources: { 'main.tex': paragraphs.join('\n\n') } },
      { reviewId: 'default-preparation-limit' },
    );
    expect(review.summary()).toMatchObject({
      coverage: { status: 'partial', total: 501, remaining: 501 },
      paragraphTraversal: {
        maxPreparedParagraphs: 500,
        prepared: 500,
        unreachable: 1,
      },
      limitations: ['paragraph-limit'],
    });
  });

  it('enforces count/byte bounds and reports blocked coverage honestly', () => {
    const review = createCitationReview(draft, {
      reviewId: 'bounded',
      limits: { maxParagraphs: 1 },
    });
    expect(review.nextBatch({ maxBytes: 1 })).toEqual(error('batch-too-small'));
    expect(review.nextBatch({ maxParagraphs: 0 })).toEqual(
      error('invalid-limits'),
    );
    const issued = batch(review);
    const byteLength = Buffer.byteLength(JSON.stringify(issued), 'utf8');
    expect(review.nextBatch({ maxBytes: byteLength - 1 })).toEqual(
      error('batch-too-small'),
    );
    expect(take(review.nextBatch({ maxBytes: byteLength }))).toEqual(issued);
    expect(
      review.recordAssessment({
        ...assessment(issued),
        junk: 'x'.repeat(128_000),
      }),
    ).toEqual(error('assessment-too-large'));
    take(review.recordAssessment(assessment(issued)));
    expect(review.summary().coverage).toEqual({
      status: 'partial',
      assessed: 1,
      total: 2,
      remaining: 1,
    });
    expect(review.summary().limitations).toContain('paragraph-limit');
    expect(take(review.nextBatch())).toBeNull();
    const oversized = createCitationReview(
      { root: 'main.tex', sources: { 'main.tex': 'Long '.repeat(2500) } },
      { reviewId: 'oversized' },
    );
    expect(oversized.summary()).toMatchObject({
      coverage: { status: 'partial', total: 1, remaining: 1 },
      limitations: ['main.tex: paragraph-too-large'],
    });
    const parseError = createCitationReview(
      { root: 'missing.tex', sources: { 'main.tex': 'Prose here.' } },
      { reviewId: 'parse-error' },
    );
    expect(parseError.summary()).toMatchObject({
      coverage: { status: 'partial' },
      limitations: ['ROOT_NOT_FOUND'],
    });
  });

  it('isolates snapshots and validates bounded attribution and decision metadata', () => {
    let human!: HumanDecisionAccess;
    const mutable = { root: 'main.tex', sources: { 'main.tex': claim } };
    const review = createCitationReview(mutable, {
      reviewId: 'snapshot',
      attachHumanDecisions: (access) => {
        human = access;
      },
    });
    mutable.sources['main.tex'] = 'Changed outside updateDraft.';
    const issued = batch(review);
    expect(issued.paragraphs[0]!.text).toBe(claim);
    issued.paragraphs[0]!.text = 'Changed output snapshot';
    expect(batch(review).paragraphs[0]!.text).toBe(claim);
    const input = assessment(issued, [proposal]);
    expect(
      review.recordAssessment({
        ...input,
        attribution: { host: '', model: 'x'.repeat(121) },
      }),
    ).toEqual(error('invalid-assessment'));
    const result = take(review.recordAssessment(input));
    result.findings[0]!.gap.claim = 'Output mutation';
    expect(review.summary().findings[0]!.gap.claim).toBe(claim);
    expect(
      human.record({
        revision: issued.revision,
        findingId: result.findings[0]!.gap.id,
        batchId: result.findings[0]!.batchId,
        decision: 'reject',
        actor: 'x'.repeat(121),
      }),
    ).toEqual(error('invalid-decision'));
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    expect(review.recordAssessment(cyclic)).toEqual(
      error('invalid-assessment'),
    );
  });
});
