import { describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import type { Draft } from '../../../src/references/audit/scan.js';
import { createSourceCorpus } from '../../../src/references/retrieval/source-corpus.js';
import type { SourceReadResult } from '../../../src/references/retrieval/source-corpus.js';
import {
  ASSERTION_WORKFLOW_VERSION,
  PARAGRAPH_WORKFLOW_VERSION,
  createAssertionReview,
} from '../../../src/references/review/assertion-workflow.js';
import type {
  AssertionEvidenceReceipt,
  AssertionSourceAccess,
  AssertionWorkflow,
  AssertionWorkflowLimits,
  AssertionWorkflowResult,
  paragraphSubmissionSchema,
} from '../../../src/references/review/assertion-workflow.js';

const first = 'The design reduced latency in adults 😀.';
const second = 'The same design reduced latency in adults again.';
const text = `${first} ${second}`;
const document = {
  sourceId: 'latency',
  work: 'doi:10.1234/latency',
  authorization: 'operator-selected' as const,
  role: 'original-result' as const,
  text: 'The design reduced latency in adults 😀. Replication also reduced latency.',
};
type Submission = z.infer<typeof paragraphSubmissionSchema>;
type Claim = Submission['assertions'][number];
function draft(body = text): Draft {
  return {
    root: 'main.tex',
    sources: { 'main.tex': `\\begin{document}\n${body}\n\n\\end{document}` },
  };
}
function take<T>(result: AssertionWorkflowResult<T>): T {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}
function error(result: AssertionWorkflowResult<unknown>, code: string) {
  expect(result).toEqual({ ok: false, error: { code } });
}
function base(review: AssertionWorkflow) {
  const { revision, generation } = review.summary();
  return { revision, generation };
}
function setup(
  options: {
    body?: string;
    reviewId?: string;
    limits?: Partial<AssertionWorkflowLimits>;
    sourceAccess?: AssertionSourceAccess;
  } = {},
) {
  const corpus = createSourceCorpus([document]);
  const read = vi.fn((input: Parameters<typeof corpus.read>[0]) =>
    corpus.read(input),
  );
  const search = vi.fn((input: Parameters<typeof corpus.search>[0]) =>
    corpus.search(input),
  );
  const review = createAssertionReview(draft(options.body), {
    reviewId: options.reviewId ?? 'paragraph-unit',
    mode: 'paragraph',
    sourceAccess: options.sourceAccess ?? {
      metadata: () => corpus.metadata(),
      read,
      search,
    },
    ...(options.limits === undefined ? {} : { limits: options.limits }),
  });
  return { review, corpus, read, search };
}
function span(review: AssertionWorkflow, native: string, paragraphIndex = 0) {
  const paragraph = review.summary().paragraphs[paragraphIndex]!;
  const offset = paragraph.nativeText.indexOf(native);
  if (offset < 0) throw new Error('MISSING_FIXTURE_SPAN');
  return {
    start: paragraph.start + offset,
    end: paragraph.start + offset + native.length,
    text: native,
  };
}
function claim(
  review: AssertionWorkflow,
  native = first,
  paragraphIndex = 0,
): Claim {
  const exact = span(review, native, paragraphIndex);
  return {
    span: exact,
    scopeDeclaredComplete: true,
    overallSupport: 'insufficient',
    contributionRole: 'borrowed-finding',
    credit: {
      obligation: 'yes',
      currentAttribution: 'adequate',
      reason:
        'The host proposes continuing attribution in the native paragraph.',
      grounds: [{ kind: 'draft', span: exact }],
    },
    authorClarificationRequired: false,
    parts: [
      {
        span: exact,
        material: true,
        status: 'unknown',
        reason: 'Source support remains unknown.',
        evidence: [],
      },
    ],
  };
}
function submission(
  review: AssertionWorkflow,
  assertions = [claim(review)],
  paragraphIndex = 0,
): Submission {
  return {
    ...base(review),
    paragraphId: review.summary().paragraphs[paragraphIndex]!.id,
    declaredComplete: true,
    reason: 'The host explicitly accounted for this issued paragraph.',
    assertions,
  };
}
function supported(proposal: Claim, receipt: AssertionEvidenceReceipt): Claim {
  const window = receipt.windows[0]!;
  return {
    ...proposal,
    overallSupport: 'supported',
    parts: proposal.parts.map((part) => ({
      ...part,
      status: 'supported',
      reason: 'The host maps this inspected passage to the declared assertion.',
      evidence: [
        {
          receiptId: receipt.id,
          windowId: window.id,
          quote: { start: 0, end: window.text.length, text: window.text },
          purpose: 'evidence',
          sourceRole: 'original-result',
          identity: 'consistent',
        },
      ],
    })),
  };
}
const readRequest = {
  kind: 'read',
  sourceId: 'latency',
  start: 0,
  maxBytes: 8000,
} as const;
async function inspect(review: AssertionWorkflow) {
  return take(
    await review.inspectEvidence({ ...base(review), request: readRequest }),
  );
}

describe('lean paragraph review receipts and semantic proposals', () => {
  it('requires explicit paragraph mode and keeps the default assertion profile unchanged', async () => {
    const review = createAssertionReview(draft(), {
      reviewId: 'legacy',
      sourceAccess: createSourceCorpus([document]),
    });
    expect(review.summary().version).toBe(ASSERTION_WORKFLOW_VERSION);
    error(
      await review.inspectEvidence({ ...base(review), request: readRequest }),
      'invalid-input',
    );
    error(review.submitParagraph(submission(review)), 'invalid-input');
    expect(setup().review.summary().version).toBe(PARAGRAPH_WORKFLOW_VERSION);
  });

  it('reuses one exact actual inspection across independent assertions without another source call or fake inquiry', async () => {
    const fx = setup();
    const receipt = await inspect(fx.review);
    expect(receipt).toMatchObject({
      inquiryId: null,
      assertionId: null,
      status: 'new-evidence',
    });
    expect(fx.review.summary().inquiries).toEqual([]);
    expect(await inspect(fx.review)).toEqual(receipt);
    const out = take(
      fx.review.submitParagraph(
        submission(fx.review, [
          supported(claim(fx.review), receipt),
          supported(claim(fx.review, second), receipt),
        ]),
      ),
    );
    expect(fx.read).toHaveBeenCalledTimes(1);
    expect(out.usage.sourceCalls).toBe(1);
    expect(out.receipts).toEqual([receipt]);
    expect(out.decisions.map((d) => d.outcome)).toEqual([
      'no-issue',
      'no-issue',
    ]);
    expect(out.inventories[0]!.bindings[0]!.id).not.toBe(
      out.inventories[0]!.bindings[1]!.id,
    );
    expect(out.inventories[0]!.bindings[0]!.span.text).toBe(first);
    expect(out.inquiries).toHaveLength(2);
    for (const inquiry of out.inquiries)
      expect(inquiry).toMatchObject({
        origin: 'paragraph-submission',
        calls: 0,
        state: 'closed',
      });
    expect(out.reconciliation).toMatchObject({
      status: 'declared-accounted',
      declaredAssertions: 2,
      assessedAssertions: 2,
      semanticCompleteness: 'unverified',
    });
    expect(out.researcherAcceptance).toBe('not-established');
  });

  it('retains search inspection provenance and reuses an exact repeated search', async () => {
    const fx = setup();
    const input = {
      ...base(fx.review),
      request: { kind: 'search', query: 'reduced latency', maxResults: 2 },
    };
    const receipt = take(await fx.review.inspectEvidence(input));
    expect(receipt.windows.length).toBeGreaterThan(0);
    expect(take(await fx.review.inspectEvidence(input))).toEqual(receipt);
    expect(fx.search).toHaveBeenCalledTimes(1);
    expect(fx.read).not.toHaveBeenCalled();
  });

  it('rejects a fully supported aggregate when a material compound part remains unknown and rolls back', async () => {
    const fx = setup();
    const receipt = await inspect(fx.review);
    const proposal = supported(claim(fx.review, text), receipt);
    proposal.parts[0]!.span = span(fx.review, first);
    proposal.parts.push({
      span: span(fx.review, second),
      material: true,
      status: 'unknown',
      reason: 'The second material proposition remains unverified.',
      evidence: [],
    });
    const before = fx.review.summary();
    error(
      fx.review.submitParagraph(submission(fx.review, [proposal])),
      'inconsistent-assessment',
    );
    expect(fx.review.summary()).toEqual(before);
    proposal.overallSupport = 'insufficient';
    const out = take(
      fx.review.submitParagraph(submission(fx.review, [proposal])),
    );
    expect(out.decisions[0]).toMatchObject({
      support: 'insufficient',
      outcome: 'unresolved',
      unresolved: ['remaining-material-support-question'],
    });
    expect(out.reconciliation.unknownMaterialPartIds).toHaveLength(1);
  });

  it('does not leave the first assertion decision, inventory or inquiry when a second assertion fails', async () => {
    const fx = setup();
    const receipt = await inspect(fx.review);
    const bad = supported(claim(fx.review, second), receipt);
    bad.parts[0]!.evidence = [];
    const before = fx.review.summary();
    error(
      fx.review.submitParagraph(
        submission(fx.review, [supported(claim(fx.review), receipt), bad]),
      ),
      'unbound-evidence',
    );
    expect(fx.review.summary()).toEqual(before);
    expect(
      take(
        fx.review.submitParagraph(
          submission(fx.review, [
            supported(claim(fx.review), receipt),
            supported(bad, receipt),
          ]),
        ),
      ).decisions,
    ).toHaveLength(2);
  });

  it('preserves previously inspected evidence when the second inquiry exceeds the paragraph budget', async () => {
    const fx = setup({ limits: { maxInquiries: 1 } });
    const receipt = await inspect(fx.review);
    const before = fx.review.summary();
    error(
      fx.review.submitParagraph(
        submission(fx.review, [
          supported(claim(fx.review), receipt),
          supported(claim(fx.review, second), receipt),
        ]),
      ),
      'budget-exhausted',
    );
    expect(fx.review.summary()).toEqual(before);
    expect(
      take(
        fx.review.submitParagraph(
          submission(fx.review, [supported(claim(fx.review), receipt)]),
        ),
      ).decisions,
    ).toHaveLength(1);
    expect(fx.read).toHaveBeenCalledTimes(1);
  });

  it('rolls back a retained-byte failure after earlier paragraph bookkeeping while retaining the inspection', async () => {
    const calibration = setup();
    const receipt = await inspect(calibration.review);
    const full = take(
      calibration.review.submitParagraph(
        submission(calibration.review, [
          supported(claim(calibration.review), receipt),
          supported(claim(calibration.review, second), receipt),
        ]),
      ),
    );
    const fx = setup({
      limits: { maxRetainedBytes: full.usage.retainedBytes - 1 },
    });
    const retained = await inspect(fx.review);
    const before = fx.review.summary();
    error(
      fx.review.submitParagraph(
        submission(fx.review, [
          supported(claim(fx.review), retained),
          supported(claim(fx.review, second), retained),
        ]),
      ),
      'budget-exhausted',
    );
    expect(fx.review.summary()).toEqual(before);
    expect(await inspect(fx.review)).toEqual(retained);
    expect(fx.read).toHaveBeenCalledTimes(1);
  });

  it('includes the evidence-ready inquiry transition in the original profile retained-byte limit', async () => {
    function legacy(maxRetainedBytes?: number) {
      const review = createAssertionReview(draft(), {
        reviewId: 'legacy-byte-boundary',
        sourceAccess: createSourceCorpus([document]),
        ...(maxRetainedBytes === undefined
          ? {}
          : { limits: { maxRetainedBytes } }),
      });
      const proposed = claim(review);
      const inventory = take(
        review.declareInventory({
          ...base(review),
          paragraphId: review.summary().paragraphs[0]!.id,
          declaredComplete: true,
          reason: 'Declare this exact native assertion.',
          assertions: [
            {
              key: 'claim',
              span: proposed.span,
              parts: [{ key: 'part', span: proposed.span, material: true }],
            },
          ],
        }),
      );
      const inquiry = take(
        review.openInquiry({
          ...base(review),
          assertionId: inventory.inventories[0]!.bindings[0]!.id,
          question: 'Does the supplied source support this assertion?',
          stopCondition: 'Stop after one actual bounded source inspection.',
        }),
      );
      return { review, inquiry };
    }
    const calibration = legacy();
    take(
      await calibration.review.acquireEvidence({
        ...base(calibration.review),
        inquiryId: calibration.inquiry.id,
        request: readRequest,
      }),
    );
    expect(calibration.review.summary().inquiries[0]!.state).toBe(
      'evidence-ready',
    );
    const limit = calibration.review.summary().usage.retainedBytes - 1;
    const bounded = legacy(limit);
    const acquired = await bounded.review.acquireEvidence({
      ...base(bounded.review),
      inquiryId: bounded.inquiry.id,
      request: readRequest,
    });
    expect(bounded.review.summary().usage.retainedBytes).toBeLessThanOrEqual(
      limit,
    );
    error(acquired, 'budget-exhausted');
    expect(bounded.review.summary()).toMatchObject({
      receipts: [],
      usage: { sourceCalls: 1, evidenceBytes: 0 },
    });
    expect(bounded.review.summary().usage.retainedBytes).toBeLessThanOrEqual(
      limit,
    );
  });

  it.each(['quote', 'receipt', 'window'] as const)(
    'rejects changed %s evidence without leaving a partial submission',
    async (change) => {
      const fx = setup();
      const receipt = await inspect(fx.review);
      const proposal = supported(claim(fx.review), receipt);
      const mapping = proposal.parts[0]!.evidence[0]!;
      if (change === 'quote')
        mapping.quote.text = mapping.quote.text.replace('adults', 'youths');
      if (change === 'receipt') mapping.receiptId = '0'.repeat(64);
      if (change === 'window') mapping.windowId = '0'.repeat(64);
      const before = fx.review.summary();
      error(
        fx.review.submitParagraph(submission(fx.review, [proposal])),
        change === 'quote' ? 'invalid-quote' : 'unknown-evidence',
      );
      expect(fx.review.summary()).toEqual(before);
    },
  );

  it('rejects a foreign review receipt even for identical sources and the same draft', async () => {
    const a = setup({ reviewId: 'review-a' });
    const b = setup({ reviewId: 'review-b' });
    const foreign = await inspect(a.review);
    const local = await inspect(b.review);
    expect(local.windows[0]!.id).toBe(foreign.windows[0]!.id);
    const before = b.review.summary();
    error(
      b.review.submitParagraph(
        submission(b.review, [supported(claim(b.review), foreign)]),
      ),
      'unknown-evidence',
    );
    expect(b.review.summary()).toEqual(before);
  });

  it('allows a host-declared own result without an external source read', () => {
    const fx = setup({ body: 'We introduce our own design 😀.' });
    const proposal = claim(fx.review, 'We introduce our own design 😀.');
    proposal.overallSupport = 'not-applicable';
    proposal.contributionRole = 'own-result';
    proposal.credit.obligation = 'no';
    proposal.credit.currentAttribution = 'unassessed';
    proposal.parts[0]!.status = 'not-applicable';
    const out = take(
      fx.review.submitParagraph(submission(fx.review, [proposal])),
    );
    expect(out.decisions[0]).toMatchObject({
      outcome: 'no-issue',
      credit: 'no-external-credit-required',
    });
    expect(out.usage.sourceCalls).toBe(0);
    expect(fx.read).not.toHaveBeenCalled();
    expect(fx.search).not.toHaveBeenCalled();
  });

  it('keeps every issued paragraph explicitly accounted for and unresolved support visible', () => {
    const fx = setup({ body: `${first}\n\n${second}` });
    const initial = take(fx.review.submitParagraph(submission(fx.review)));
    expect(initial.reconciliation).toMatchObject({
      status: 'incomplete',
      totalParagraphs: 2,
      issuedParagraphs: 2,
      inventoriedParagraphs: 1,
      assessedAssertions: 1,
    });
    const final = take(
      fx.review.submitParagraph(
        submission(fx.review, [claim(fx.review, second, 1)], 1),
      ),
    );
    expect(final.reconciliation).toMatchObject({
      status: 'declared-accounted',
      inventoriedParagraphs: 2,
      assessedAssertions: 2,
      semanticCompleteness: 'unverified',
    });
    expect(final.reconciliation.unresolvedAssertionIds).toHaveLength(2);
    expect(final.reconciliation.unknownMaterialPartIds).toHaveLength(2);
    expect(
      final.decisions.every((decision) => decision.outcome === 'unresolved'),
    ).toBe(true);
  });

  it('refuses duplicate submissions and attempted semantic overwrites under the same revision', () => {
    const fx = setup();
    const input = submission(fx.review);
    const before = take(fx.review.submitParagraph(input));
    error(fx.review.submitParagraph(input), 'inventory-already-recorded');
    input.assertions[0]!.authorClarificationRequired = true;
    error(fx.review.submitParagraph(input), 'inventory-already-recorded');
    expect(fx.review.summary()).toEqual(before);
  });
});

describe('paragraph revision and source-scope fences', () => {
  it('checks live metadata before cached inspection reuse and paragraph submission', async () => {
    const corpus = createSourceCorpus([document]);
    let catalog = corpus.metadata();
    const read = vi.fn((input: Parameters<typeof corpus.read>[0]) =>
      corpus.read(input),
    );
    const { review } = setup({
      sourceAccess: {
        metadata: () => catalog,
        read,
        search: (input) => corpus.search(input),
      },
    });
    const receipt = await inspect(review);
    const before = review.summary();
    catalog = structuredClone(catalog);
    catalog.documents[0]!.sourceTextSha256 = '0'.repeat(64);
    error(
      await review.inspectEvidence({ ...base(review), request: readRequest }),
      'source-scope-changed',
    );
    // An observed scope invalidation is permanent for this review, even if restored.
    catalog = corpus.metadata();
    error(
      await review.inspectEvidence({ ...base(review), request: readRequest }),
      'source-scope-changed',
    );
    error(
      review.submitParagraph(
        submission(review, [supported(claim(review), receipt)]),
      ),
      'source-scope-changed',
    );
    expect(review.summary()).toEqual(before);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('checks metadata again after asynchronous reads and retains the consumed call budget', async () => {
    const corpus = createSourceCorpus([document]);
    let catalog = corpus.metadata();
    let finish!: (value: SourceReadResult) => void;
    const pending = new Promise<SourceReadResult>((resolve) => {
      finish = resolve;
    });
    const { review } = setup({
      sourceAccess: {
        metadata: () => catalog,
        read: () => pending,
        search: (input) => corpus.search(input),
      },
    });
    const request = review.inspectEvidence({
      ...base(review),
      request: readRequest,
    });
    await Promise.resolve();
    catalog = structuredClone(catalog);
    catalog.documents[0]!.authorization = 'open-license';
    finish(corpus.read({ sourceId: 'latency', start: 0, maxBytes: 8000 }));
    error(await request, 'source-scope-changed');
    expect(review.summary()).toMatchObject({
      receipts: [],
      inventories: [],
      decisions: [],
      usage: { sourceCalls: 1, evidenceBytes: 0 },
    });
  });

  it('fences stale requests and receipts through draft edit/revert while budgets remain cumulative', async () => {
    const fx = setup({ limits: { maxSourceCalls: 1 } });
    const receipt = await inspect(fx.review);
    const old = submission(fx.review, [supported(claim(fx.review), receipt)]);
    const oldRequest = { ...base(fx.review), request: readRequest };
    const priorUsage = fx.review.summary().usage;
    take(fx.review.updateDraft(draft('A changed draft.')));
    take(fx.review.updateDraft(draft()));
    expect(base(fx.review)).toEqual({
      revision: old.revision,
      generation: old.generation + 2,
    });
    error(fx.review.submitParagraph(old), 'stale-revision');
    error(await fx.review.inspectEvidence(oldRequest), 'stale-revision');
    error(
      fx.review.submitParagraph({ ...old, ...base(fx.review) }),
      'unknown-evidence',
    );
    error(
      await fx.review.inspectEvidence({
        ...base(fx.review),
        request: readRequest,
      }),
      'budget-exhausted',
    );
    expect(fx.review.summary()).toMatchObject({
      inventories: [],
      inquiries: [],
      receipts: [],
      decisions: [],
      usage: {
        sourceCalls: priorUsage.sourceCalls,
        evidenceBytes: priorUsage.evidenceBytes,
      },
    });
    expect(fx.read).toHaveBeenCalledTimes(1);
  });

  it('fences an in-flight response after edit/revert and cannot recover its consumed source budget', async () => {
    const corpus = createSourceCorpus([document]);
    let finish!: (value: SourceReadResult) => void;
    const pending = new Promise<SourceReadResult>((resolve) => {
      finish = resolve;
    });
    const { review } = setup({
      limits: { maxSourceCalls: 1 },
      sourceAccess: {
        metadata: () => corpus.metadata(),
        read: () => pending,
        search: (input) => corpus.search(input),
      },
    });
    const request = review.inspectEvidence({
      ...base(review),
      request: readRequest,
    });
    await Promise.resolve();
    error(
      review.submitParagraph(submission(review)),
      'source-call-in-progress',
    );
    take(review.updateDraft(draft('Changed.')));
    take(review.updateDraft(draft()));
    finish(corpus.read({ sourceId: 'latency', start: 0, maxBytes: 8000 }));
    error(await request, 'stale-revision');
    expect(review.summary()).toMatchObject({
      receipts: [],
      inventories: [],
      inquiries: [],
      decisions: [],
      usage: { sourceCalls: 1, evidenceBytes: 0 },
    });
    error(
      await review.inspectEvidence({ ...base(review), request: readRequest }),
      'budget-exhausted',
    );
  });
});
