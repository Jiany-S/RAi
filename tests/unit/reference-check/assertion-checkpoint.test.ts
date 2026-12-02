import { expect, it } from 'vitest';
import { createSourceCorpus } from '../../../src/references/retrieval/source-corpus.js';
import { createAssertionReview } from '../../../src/references/review/assertion-workflow.js';
import type { AssertionWorkflowResult } from '../../../src/references/review/assertion-workflow.js';
import { assertionReviewCheckpoint } from '../../../src/references/review/assertion-checkpoint.js';

const text = 'Our pilot used four samples and an internal table.';
const draft = {
  sources: { 'main.tex': '\\begin{document}\n' + text + '\n\\end{document}' },
  root: 'main.tex',
};
function value<T>(result: AssertionWorkflowResult<T>): T {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}
function fixture() {
  const workflow = createAssertionReview(draft, {
    reviewId: 'checkpoint-fixture',
    sourceAccess: createSourceCorpus([]),
  });
  const before = workflow.context();
  const ref = { revision: before.revision, generation: before.generation };
  const paragraph = before.paragraphs[0]!;
  const span = {
    start: paragraph.start,
    end: paragraph.end,
    text: paragraph.nativeText,
  };
  value(
    workflow.declareInventory({
      ...ref,
      paragraphId: paragraph.id,
      declaredComplete: true,
      reason: 'Authored own-method control.',
      assertions: [
        {
          key: 'pilot',
          span,
          parts: [{ key: 'own-method', span, material: true }],
        },
      ],
    }),
  );
  const binding = workflow.context().inventories[0]!.bindings[0]!;
  const inquiry = value(
    workflow.openInquiry({
      ...ref,
      assertionId: binding.id,
      question: 'Does this describe the current pilot?',
      stopCondition: 'Stop when author ownership is explicit.',
    }),
  );
  return { workflow, ref, paragraph, binding, inquiry, span };
}

it('exposes current handles and offsets without copying draft/source text or pretending to verify it', () => {
  const { workflow, binding, inquiry } = fixture();
  const checkpoint = assertionReviewCheckpoint(workflow.summary());
  expect(checkpoint).toMatchObject({
    authority: 'navigation-only',
    accounting: { unassessedAssertions: 1, unknownMaterialParts: 1 },
    focus: {
      assertionId: binding.id,
      assertionOffset: 0,
      terminal: false,
      inquiry: { id: inquiry.id, state: 'open' },
      parts: [{ partId: binding.parts[0]!.id, assessment: 'unassessed' }],
    },
    suggestedOperations: ['acquire-evidence', 'record-assessment'],
    semanticCompleteness: 'unverified',
    researcherAcceptance: 'not-established',
  });
  expect(JSON.stringify(checkpoint)).not.toContain(text);
  checkpoint.focus!.parts[0]!.key = 'mutated-client-value';
  expect(workflow.summary().inventories[0]!.bindings[0]!.parts[0]!.key).toBe(
    'own-method',
  );
});

it('keeps a no-new-evidence inquiry stopped and never recommends another call on its handle', async () => {
  const { workflow, ref, binding, inquiry } = fixture();
  const receipt = value(
    await workflow.acquireEvidence({
      ...ref,
      inquiryId: inquiry.id,
      request: { kind: 'search', query: 'internal table', maxResults: 1 },
    }),
  );
  const checkpoint = assertionReviewCheckpoint(workflow.summary(), {
    inquiryId: inquiry.id,
  });
  expect(checkpoint.focus).toMatchObject({
    assertionId: binding.id,
    inquiry: {
      id: inquiry.id,
      state: 'stopped',
      stopReason: 'no-new-evidence',
    },
    latestEvidence: { receiptId: receipt.id, offset: 0, windowIds: [] },
  });
  expect(checkpoint.suggestedOperations).toEqual([
    'open-inquiry',
    'record-assessment',
  ]);
  expect(workflow.summary().usage.sourceCalls).toBe(1);
  expect(
    assertionReviewCheckpoint(workflow.summary(), {
      inquiryId: '0'.repeat(64),
    }),
  ).toMatchObject({
    focusSelection: 'requested-not-found',
    focus: null,
    suggestedOperations: ['select-current-assertion'],
  });
});

it('keeps terminal unresolved assessments visible without reopening them', () => {
  const { workflow, ref, binding, inquiry, span } = fixture();
  value(
    workflow.recordAssessment({
      ...ref,
      assertionId: binding.id,
      inquiryId: inquiry.id,
      scopeDeclaredComplete: true,
      overallSupport: 'insufficient',
      contributionRole: 'unclear',
      credit: {
        obligation: 'unknown',
        currentAttribution: 'unassessed',
        reason: 'Author input still required.',
        grounds: [{ kind: 'draft', span }],
      },
      parts: [
        {
          partId: binding.parts[0]!.id,
          status: 'unknown',
          reason: 'Internal result was not supplied.',
          evidence: [],
        },
      ],
      authorClarificationRequired: true,
    }),
  );
  const checkpoint = assertionReviewCheckpoint(workflow.summary());
  expect(checkpoint).toMatchObject({
    accounting: {
      status: 'declared-accounted',
      unknownMaterialParts: 1,
      unresolvedAssertions: 1,
    },
    nextUnassessedAssertion: null,
    focus: {
      terminal: true,
      assessmentOffset: 0,
      parts: [{ assessment: 'unknown' }],
    },
    suggestedOperations: ['read-assessment'],
  });
});

it('does not reuse old bindings after an edit and content-identical revert', () => {
  const { workflow, ref, binding } = fixture();
  value(
    workflow.updateDraft({
      ...draft,
      sources: {
        'main.tex': draft.sources['main.tex'].replace('four', 'five'),
      },
    }),
  );
  value(workflow.updateDraft(draft));
  const checkpoint = assertionReviewCheckpoint(workflow.summary(), {
    assertionId: binding.id,
  });
  expect(checkpoint.revision).toBe(ref.revision);
  expect(checkpoint.generation).toBe(ref.generation + 2);
  expect(checkpoint.focusSelection).toBe('requested-not-found');
  expect(checkpoint.focus).toBe(null);
  expect(checkpoint.nextParagraph?.offset).toBe(0);
});

it('shows an in-flight source request without offering parallel retrieval or an assessment', async () => {
  const corpus = createSourceCorpus([]);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { workflow: seed } = fixture();
  const workflow = createAssertionReview(draft, {
    reviewId: 'busy-fixture',
    sourceAccess: {
      metadata: corpus.metadata,
      read: corpus.read,
      search: async (input) => {
        await pending;
        return corpus.search(input);
      },
    },
  });
  const declaration = seed.summary().inventories[0]!;
  value(
    workflow.declareInventory({
      revision: workflow.context().revision,
      generation: 0,
      paragraphId: workflow.context().paragraphs[0]!.id,
      declaredComplete: true,
      reason: declaration.reason,
      assertions: declaration.assertions,
    }),
  );
  const assertion = workflow.summary().inventories[0]!.bindings[0]!;
  const inquiry = value(
    workflow.openInquiry({
      revision: workflow.context().revision,
      generation: 0,
      assertionId: assertion.id,
      question: 'What methods are available?',
      stopCondition: 'Stop at the selected corpus boundary.',
    }),
  );
  const work = workflow.acquireEvidence({
    revision: workflow.context().revision,
    generation: 0,
    inquiryId: inquiry.id,
    request: { kind: 'search', query: 'method', maxResults: 1 },
  });
  try {
    expect(assertionReviewCheckpoint(workflow.summary())).toMatchObject({
      sourceCallInProgress: true,
      suggestedOperations: ['wait-for-source'],
    });
  } finally {
    release();
    await work;
  }
  expect(workflow.summary().sourceCallInProgress).toBe(false);
});

it('keeps the checkpoint bounded as assertion inventories grow and returns a next paragraph pointer', () => {
  const paragraphs = Array.from(
    { length: 35 },
    (_, index) =>
      `Fixture ${index}: ` +
      Array.from({ length: 20 }, (_, n) => `Unique fact ${n}.`).join(' '),
  );
  const largeDraft = {
    root: 'main.tex',
    sources: {
      'main.tex':
        '\\begin{document}\n' + paragraphs.join('\n\n') + '\n\\end{document}',
    },
  };
  const workflow = createAssertionReview(largeDraft, {
    reviewId: 'large-checkpoint',
    sourceAccess: createSourceCorpus([]),
  });
  const snapshot = workflow.context();
  for (const paragraph of snapshot.paragraphs.slice(0, -1)) {
    const assertions = Array.from({ length: 20 }, (_, index) => {
      const fragment = `Unique fact ${index}.`;
      const start = largeDraft.sources['main.tex'].indexOf(
        fragment,
        paragraph.start,
      );
      const span = { start, end: start + fragment.length, text: fragment };
      return {
        key: 'fact-' + index,
        span,
        parts: [{ key: 'material', span, material: true }],
      };
    });
    value(
      workflow.declareInventory({
        revision: snapshot.revision,
        generation: snapshot.generation,
        paragraphId: paragraph.id,
        declaredComplete: true,
        reason: 'Bounded projection fixture.',
        assertions,
      }),
    );
  }
  const checkpoint = assertionReviewCheckpoint(workflow.summary());
  expect(checkpoint.accounting.declaredAssertions).toBe(680);
  expect(checkpoint.nextParagraph?.offset).toBe(34);
  expect(Buffer.byteLength(JSON.stringify(checkpoint))).toBeLessThan(6000);
});
