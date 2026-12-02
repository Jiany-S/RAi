import { expect, it } from 'vitest';
import type {
  ReferenceResolver,
  ResolvedRecord,
} from '../../../src/connectors/resolver.js';
import { createCitedVerification } from '../../../src/references/review/cited-verification.js';

const claim = 'Prior experiments reported lower latency';
const quotation = 'Latency decreased under the reported conditions';
const ids = ['10.1234/w0', '10.1234/w1', '10.1234/w2', '10.1234/w3'];
const records: ResolvedRecord[] = ids.map((doi, index) => ({
  doi,
  title: 'Synthetic paper in the selected chain ' + index,
  authors: ['Sam Lee'],
  year: 2025,
  venue: 'Synthetic Journal',
  type: 'journal-article',
  arxivId: null,
  source: 'fixture',
  sourceUrl: 'https://example.org/' + index,
  retrievedAt: '2026-11-28T00:00:00Z',
  abstract: null,
}));
const draft = {
  sources: {
    'main.tex': [
      '\\documentclass{article}',
      '\\begin{document}',
      claim + ' \\cite{root}.',
      '\\bibliography{refs}',
      '\\end{document}',
    ].join('\n'),
    'refs.bib':
      '@article{root,title={Synthetic paper in the selected chain 0},author={Lee, Sam},year={2025},doi={10.1234/w0}}',
  },
};
function setup(
  next: readonly number[],
  firstRole: 'secondary-report' | 'synthesis' = 'secondary-report',
  originalIndex?: number,
) {
  const resolver: ReferenceResolver = {
    async lookupById({ doi }) {
      const match = records.find((r) => r.doi === doi);
      return match
        ? { status: 'found', records: [match] }
        : { status: 'not-found' };
    },
    async lookupByEntry() {
      return { status: 'not-found' };
    },
  };
  const selectedText = records.map((r, index) => {
    const text =
      'Page preface\n' + quotation + ' [7]. An unrelated statement [8].';
    const target = records[next[index] ?? index]!;
    return {
      sourceId: 'fixture-' + index,
      work: 'doi:' + r.doi,
      authorization: 'operator-selected' as const,
      page: 2,
      text,
      start: text.indexOf(quotation),
      end: text.length,
      role:
        index === originalIndex
          ? ('original-result' as const)
          : index === 0
            ? firstRole
            : ('secondary-report' as const),
      references: ['[7]', '[8]'].map((marker) => ({
        marker,
        offset: text.indexOf(marker),
        target: {
          doi: target.doi!,
          title: target.title,
          authors: target.authors,
          year: 2025,
        },
      })),
    };
  });
  return createCitedVerification(draft, {
    reviewId: 'original-attribution-fixture',
    selectedText,
    resolution: {
      resolvers: { crossref: resolver },
      cache: {
        async read() {
          return undefined;
        },
        async write() {},
      },
    },
  });
}
const signal = new AbortController().signal;
async function start(queue: ReturnType<typeof setup>) {
  const occurrenceId = queue.list().occurrences[0]!.id;
  const context = queue.context(occurrenceId)!;
  const start = context.start + context.text.indexOf(claim);
  const row = await queue.inspect(
    {
      revision: queue.revision,
      occurrenceId,
      claim: { text: claim, start, end: start + claim.length },
    },
    signal,
  );
  if (!row.ok || !row.value.evidence) throw new Error('Fixture not prepared');
  return { pairId: row.value.claim.id, evidenceId: row.value.evidence.id };
}
function assess(
  queue: ReturnType<typeof setup>,
  ref: Awaited<ReturnType<typeof start>>,
) {
  const quote = (text: string) => ({ text, start: 0, end: text.length });
  expect(
    queue.recordAssessment({
      revision: queue.revision,
      ...ref,
      attribution: { host: 'fixture', model: 'scripted' },
      answer: {
        label: 'supported',
        explanation: 'Synthetic comparison',
        sentenceQuotes: [quote(claim)],
        abstractQuotes: [quote(quotation)],
      },
    }),
  ).toMatchObject({ ok: true, value: { evidence: { support: 'supported' } } });
}
function follow(
  queue: ReturnType<typeof setup>,
  ref: Awaited<ReturnType<typeof start>>,
  offset = quotation.length + 1,
  selectionId?: string,
) {
  return queue.followReference(
    {
      revision: queue.revision,
      ...ref,
      offset,
      ...(selectionId ? { selectionId } : {}),
      intent: 'original-contribution',
    },
    signal,
  );
}
it('follows only the mapped local marker and assesses original evidence separately', async () => {
  const queue = setup([1], 'secondary-report', 1);
  const parent = await start(queue);
  expect(await follow(queue, parent)).toEqual({
    ok: false,
    reason: 'not-secondary-attribution',
  });
  assess(queue, parent);
  expect(
    await follow(
      queue,
      parent,
      quotation.length + ' [7]. An unrelated statement '.length,
    ),
  ).toEqual({ ok: false, reason: 'reference-not-local' });
  const selection = queue
    .listSelections()
    .find((source) => source.work === 'doi:10.1234/w1')!;
  const child = await follow(queue, parent, undefined, selection.selectionId);
  expect(child).toMatchObject({
    ok: true,
    value: {
      parentEvidenceId: parent.evidenceId,
      parentMarker: { marker: '[7]', offset: quotation.length + 1 },
      parentQuote: { text: quotation, start: 0, end: quotation.length },
      hop: 1,
      evidence: {
        identity: 'verified',
        scope: 'full-text-passage',
        role: 'original-result',
        support: 'not-assessed',
      },
      provenance: {
        work: 'doi:10.1234/w1',
        page: 2,
        selectionId: selection.selectionId,
      },
    },
  });
  if (!child.ok || !child.value.evidence)
    throw new Error('Fixture follow-up missing');
  assess(queue, {
    pairId: child.value.claim.id,
    evidenceId: child.value.evidence.id,
  });
  expect(queue.coverage()).toMatchObject({
    hostAssessedClaimPairs: 1,
    hostAssessedAttributionFollowUps: 1,
  });
  expect(
    await queue.inspect(
      {
        revision: queue.revision,
        occurrenceId: queue.list().occurrences[0]!.id,
        claim: {
          text: claim,
          start: draft.sources['main.tex'].indexOf(claim),
          end: draft.sources['main.tex'].indexOf(claim) + claim.length,
        },
      },
      signal,
    ),
  ).toMatchObject({
    ok: true,
    value: { evidence: { id: parent.evidenceId, support: 'supported' } },
  });
});
it('does not follow a supported synthesis and rejects cycles and a third hop', async () => {
  const synthesis = setup([1], 'synthesis');
  const synthesisRef = await start(synthesis);
  assess(synthesis, synthesisRef);
  expect(await follow(synthesis, synthesisRef)).toEqual({
    ok: false,
    reason: 'not-secondary-attribution',
  });
  for (const [links, failure] of [
    [[1, 0], 'reference-cycle'],
    [[1, 2, 3], 'attribution-hop-limit'],
  ] as const) {
    const queue = setup(links);
    let ref = await start(queue);
    assess(queue, ref);
    for (let hop = 0; hop < (failure === 'reference-cycle' ? 1 : 2); hop++) {
      const child = await follow(queue, ref);
      if (!child.ok || !child.value.evidence)
        throw new Error('Expected valid follow-up');
      ref = {
        pairId: child.value.claim.id,
        evidenceId: child.value.evidence.id,
      };
      assess(queue, ref);
    }
    expect(await follow(queue, ref)).toEqual({ ok: false, reason: failure });
  }
});
