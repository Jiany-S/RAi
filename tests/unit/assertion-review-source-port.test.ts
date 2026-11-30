import { describe, expect, it } from 'vitest';
import { bridgeAssertionDatasetParagraph } from '../../evals/agents/assertion-review-bridge.js';
import { createAssertionEvaluationCorpus } from '../../evals/agents/assertion-review-source-port.js';
import { assertionDigest } from '../../evals/agents/assertion-review-preflight.js';
import { createAssertionReview } from '../../src/references/review/assertion-workflow.js';

const documents = [
  {
    sourceId: 'collection-chunk-a',
    work: 'collection:already-exposed',
    kind: 'source-text' as const,
    text: 'Initial broad description of the study cohort.',
    section: 'exact dataset chunk A',
    provenance: {
      artifactSha256: 'a'.repeat(64),
      container: 'chunks[id=A].sentences joined LF',
      identity: 'unverified-excerpt-collection' as const,
      completeness: 'selected-complete-chunk' as const,
    },
  },
  {
    sourceId: 'collection-chunk-z',
    work: 'collection:already-exposed',
    kind: 'source-text' as const,
    text: 'A culture assay recovered infectious virus in one specified group 🧪.',
    section: 'exact noncontiguous dataset chunk Z',
    provenance: {
      artifactSha256: 'a'.repeat(64),
      container: 'chunks[id=Z].sentences joined LF',
      identity: 'unverified-excerpt-collection' as const,
      completeness: 'selected-complete-chunk' as const,
    },
  },
];

describe('evaluation-only exact collection corpus port', () => {
  it('searches actual unseen-in-observation chunk text without inventing an article or neighbor', async () => {
    const corpus = createAssertionEvaluationCorpus({
      documents,
      maxSourceCalls: 3,
    });
    const search = await corpus.access.search({
      query: 'infectious culture assay',
      maxResults: 1,
    });
    expect(search.hits[0]).toMatchObject({
      sourceId: 'collection-chunk-z',
      work: 'collection:already-exposed',
      text: documents[1]!.text,
    });
    expect(
      corpus.access.metadata().documents.map(({ sourceId }) => sourceId),
    ).toEqual(['collection-chunk-a', 'collection-chunk-z']);
    expect(corpus.registry[1]!.provenance.identity).toBe(
      'unverified-excerpt-collection',
    );
    expect(corpus.usage()).toEqual({ sourceCalls: 1, maxSourceCalls: 3 });
  });

  it('returns production-canonical receipts accepted by the actual assertion domain', async () => {
    const bridge = bridgeAssertionDatasetParagraph(
      'No infectious virus was recovered.',
    );
    const corpus = createAssertionEvaluationCorpus({
      documents,
      maxSourceCalls: 3,
    });
    const workflow = createAssertionReview(bridge.draft, {
      reviewId: 'development-source-port',
      sourceAccess: corpus.access,
    });
    const context = workflow.context();
    const p = context.paragraphs[0]!;
    const declared = workflow.declareInventory({
      revision: context.revision,
      generation: context.generation,
      paragraphId: p.id,
      declaredComplete: true,
      reason: 'One explicitly scoped universal assertion.',
      assertions: [
        {
          key: 'absence',
          span: { start: p.start, end: p.end, text: p.text },
          parts: [
            {
              key: 'absence',
              span: { start: p.start, end: p.end, text: p.text },
              material: true,
            },
          ],
        },
      ],
    });
    expect(declared.ok).toBe(true);
    if (!declared.ok) return;
    const assertionId = declared.value.inventories[0]!.bindings[0]!.id;
    const inquiry = workflow.openInquiry({
      revision: context.revision,
      generation: context.generation,
      assertionId,
      question:
        'Does a culture-positive group limit the universal absence assertion?',
      stopCondition:
        'An in-scope assay resolves the component; unavailable scope stays unknown.',
    });
    expect(inquiry.ok).toBe(true);
    if (!inquiry.ok) return;
    const evidence = await workflow.acquireEvidence({
      revision: context.revision,
      generation: context.generation,
      inquiryId: inquiry.value.id,
      request: {
        kind: 'search',
        query: 'infectious culture assay',
        maxResults: 1,
      },
    });
    expect(evidence.ok).toBe(true);
    if (!evidence.ok) return;
    expect(evidence.value.windows[0]!.text).toContain('infectious virus');
    expect(evidence.value.status).toBe('new-evidence');
  });

  it('keeps scalar boundaries, abstract scope and literal source hashes', async () => {
    const corpus = createAssertionEvaluationCorpus({
      documents,
      maxSourceCalls: 3,
    });
    const text = documents[1]!.text;
    const start = text.indexOf('🧪');
    const read = await corpus.access.read({
      sourceId: 'collection-chunk-z',
      start,
      maxBytes: 4,
    });
    expect(read.window).toMatchObject({
      text: '🧪',
      start,
      end: start + 2,
      sourceTextSha256: assertionDigest(text),
    });
    expect(() =>
      corpus.access.read({ sourceId: 'collection-chunk-z', start: start + 1 }),
    ).toThrow('ASSERTION_EVAL_SOURCE_READ_INVALID');
  });

  it('shares an actual source-call ceiling and does not turn a no-hit into contradiction', async () => {
    const corpus = createAssertionEvaluationCorpus({
      documents,
      maxSourceCalls: 1,
    });
    const out = await corpus.access.search({
      query: 'nonexistentword',
      maxResults: 1,
    });
    expect(out.hits).toEqual([]);
    expect(out.limitations).toContain('no-hit-is-not-source-wide-absence');
    expect(() =>
      corpus.access.read({ sourceId: 'collection-chunk-z', start: 0 }),
    ).toThrow('ASSERTION_EVAL_SOURCE_BUDGET_EXHAUSTED');
  });
});

describe('explicit dataset paragraph bridge', () => {
  it('preserves original percent, Unicode, duplicates and exact round-trip spans', () => {
    const original =
      'Only 35% of 🧪 cases are symptomatic. Only 35% of 🧪 cases are symptomatic.\n\n\n';
    const bridge = bridgeAssertionDatasetParagraph(original);
    expect(bridge.original).toBe(original);
    expect(bridge.paragraph.text).toContain('35\\%');
    const start = original.indexOf('35%');
    const native = bridge.toNative(start, start + 3);
    expect(native.text).toBe('35\\%');
    expect(bridge.toOriginal(native.start, native.end)).toEqual({
      start,
      end: start + 3,
      text: '35%',
    });
    expect(bridge.sourceMap.insertedEscapes).toHaveLength(2);
  });

  it('does not double-escape existing TeX percent or accept half-surrogate/inserted boundaries', () => {
    const original = 'The original TeX uses 35\\% and one 🧪 sample.';
    const bridge = bridgeAssertionDatasetParagraph(original);
    expect(bridge.sourceMap.insertedEscapes).toEqual([]);
    expect(() =>
      bridge.toNative(original.indexOf('🧪') + 1, original.length),
    ).toThrow('ASSERTION_BRIDGE_SPAN_INVALID');
    const inserted = bridgeAssertionDatasetParagraph(
      'A 35% proportion was used.',
    );
    const escape = inserted.sourceMap.insertedEscapes[0]!;
    expect(() =>
      inserted.toOriginal(escape.nativeOffset + 1, escape.nativeOffset + 2),
    ).toThrow('ASSERTION_BRIDGE_SPAN_INVALID');
  });
});
