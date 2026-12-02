import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import type { ArxivRecord } from '../../../src/connectors/arxiv/index.js';
import type {
  ReferenceResolver,
  ResolvedRecord,
} from '../../../src/connectors/resolver.js';
import { createCitedVerification } from '../../../src/references/review/cited-verification.js';
import { canonicalQuery } from '../../../src/references/resolution-contracts.js';
import type {
  Observation,
  ResolutionCache,
} from '../../../src/references/resolution-contracts.js';

const correct = 'Prior researchers reported lower latency';
const wrong = 'Prior researchers reported higher latency';
const claim = (text: string) => text + ' \\cite{trial}.';
const draft = {
  sources: {
    'main.tex': [
      '\\documentclass{article}',
      '\\begin{document}',
      claim(correct),
      '',
      claim(wrong),
      '',
      '\\bibliography{refs}',
      '\\end{document}',
    ].join('\r\n'),
    'refs.bib':
      '@article{trial,title={Synthetic latency study},author={Lee, Sam},year={2025},doi={10.1234/trial}}',
  },
};
const record: ResolvedRecord = {
  title: 'Synthetic latency study',
  authors: ['Sam Lee'],
  year: 2025,
  venue: 'Synthetic Proceedings',
  type: 'journal-article',
  doi: '10.1234/trial',
  arxivId: null,
  source: 'crossref',
  sourceUrl: 'https://doi.org/10.1234/trial',
  retrievedAt: '2026-11-28T00:00:00Z',
  abstract: null,
};
const passage = 'Latency fell by 10% under the stated conditions.';
const pageText = 'Results\r\n' + passage + '\r\nDiscussion';
const selectedText = [
  {
    sourceId: 'selected-page-test',
    work: 'doi:10.1234/trial',
    authorization: 'operator-selected' as const,
    page: 4,
    section: 'Results',
    text: pageText,
    start: pageText.indexOf(passage),
    end: pageText.indexOf(passage) + passage.length,
  },
];
const signal = new AbortController().signal;
const quote = (text: string) => ({ start: 0, end: text.length, text });
function fixture(resolved = record) {
  let queries = 0;
  const resolver: ReferenceResolver = {
    async lookupById() {
      queries++;
      return { status: 'found', records: [resolved] };
    },
    async lookupByEntry() {
      queries++;
      return { status: 'found', records: [resolved] };
    },
  };
  const saved = new Map<string, Observation>();
  const cache: ResolutionCache = {
    async read(index, query) {
      return saved.get(index + ':' + canonicalQuery(query));
    },
    async write(index, query, value) {
      saved.set(index + ':' + canonicalQuery(query), value);
    },
  };
  return {
    queryCount: () => queries,
    resolution: { resolvers: { crossref: resolver }, cache },
  };
}
function bind(
  queue: ReturnType<typeof createCitedVerification>,
  offset: number,
  text: string,
) {
  const row = queue.list().occurrences[offset]!;
  const context = queue.context(row.id);
  if (!context) throw new Error('Missing fixture context');
  const start = context.start + context.text.indexOf(text);
  return {
    revision: queue.revision,
    occurrenceId: row.id,
    claim: { start, end: start + text.length, text },
  };
}

it('never substitutes a different arXiv version for the explicitly cited version', async () => {
  const versioned = {
    sources: {
      ...draft.sources,
      'refs.bib':
        '@misc{trial,title={Synthetic latency study},author={Lee, Sam},year={2025},eprint={2501.12345v1},archivePrefix={arXiv}}',
    },
  };
  const arxiv: ArxivRecord = {
    ...record,
    doi: null,
    arxivId: '2501.12345',
    source: 'arxiv',
    sourceUrl: 'https://arxiv.org/abs/2501.12345v2',
    version: 2,
    publishedAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-02T00:00:00Z',
    journalRef: null,
    primaryCategory: 'cs.CL',
    versions: [],
    versionHistoryComplete: false,
    abstract: passage,
  };
  const { resolution } = fixture(arxiv);
  const queue = createCitedVerification(versioned, {
    reviewId: 'version-check',
    resolution: {
      ...resolution,
      resolvers: { arxiv: resolution.resolvers.crossref },
    },
  });
  expect(await queue.inspect(bind(queue, 0, correct), signal)).toMatchObject({
    ok: true,
    value: { evidence: { scope: 'none', support: 'not-assessed' } },
  });
});

it('recognizes a matching arXiv registration DOI as a work alias only', async () => {
  const arxiv: ArxivRecord = {
    ...record,
    doi: null,
    arxivId: '2501.12345',
    source: 'arxiv',
    sourceUrl: 'https://arxiv.org/abs/2501.12345v1',
    version: 1,
    publishedAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
    journalRef: null,
    primaryCategory: 'cs.CL',
    versions: [],
    versionHistoryComplete: false,
    abstract: passage,
  };
  const { resolution } = fixture(arxiv);
  const cases = [
    ['10.48550/arXiv.2501.12345', 'v1', 'verified'],
    ['10.48550/arXiv.2501.12346', 'v1', 'unverified'],
    ['10.48550/arXiv.2501.12345', 'v2', 'unverified'],
    ['10.1234/other', 'v1', 'unverified'],
  ] as const;
  for (const [doi, citedVersion, identity] of cases) {
    const queue = createCitedVerification(
      {
        sources: {
          ...draft.sources,
          'refs.bib':
            '@misc{trial,title={Synthetic latency study},author={Lee, Sam},year={2025},eprint={2501.12345' +
            citedVersion +
            '},archivePrefix={arXiv},doi={' +
            doi +
            '}}',
        },
      },
      {
        reviewId: 'work-alias-check',
        resolution: {
          ...resolution,
          resolvers: { arxiv: resolution.resolvers.crossref },
        },
      },
    );
    expect(await queue.inspect(bind(queue, 0, correct), signal)).toMatchObject({
      ok: true,
      value: {
        evidence: {
          identity,
          support: 'not-assessed',
          scope: identity === 'verified' ? 'abstract-only' : 'none',
        },
      },
    });
  }
});

it('checks cited claims independently of gaps and reuses identity lookup across two different judgments', async () => {
  const { resolution, queryCount } = fixture();
  const queue = createCitedVerification(draft, {
    reviewId: 'session-one',
    resolution,
    selectedText,
  });
  expect(queue.coverage()).toMatchObject({
    locatedOccurrences: 2,
    uncheckedOccurrences: 2,
    hostAssessedClaimPairs: 0,
  });
  expect(queue.list().occurrences.map(({ key }) => key)).toEqual([
    'trial',
    'trial',
  ]);
  const good = await queue.inspect(bind(queue, 0, correct), signal);
  const lookupCount = queryCount();
  const bad = await queue.inspect(bind(queue, 1, wrong), signal);
  if (!good.ok || !bad.ok) throw new Error('Fixture not prepared');
  expect(queryCount()).toBe(lookupCount);
  expect(lookupCount).toBeGreaterThan(0);
  expect(good.value.evidence).toMatchObject({
    identity: 'verified',
    scope: 'full-text-passage',
    support: 'not-assessed',
    inspectedText: passage,
  });
  expect(good.value.provenance).toMatchObject({
    page: 4,
    section: 'Results',
    start: selectedText[0]!.start,
    end: selectedText[0]!.end,
    sourceTextSha256: createHash('sha256').update(pageText).digest('hex'),
  });
  expect(good.value.claim.id).not.toBe(bad.value.claim.id);
  expect(good.value.evidence?.id).not.toBe(bad.value.evidence?.id);
  for (const [prepared, text, label] of [
    [good, correct, 'supported'],
    [bad, wrong, 'unsupported'],
  ] as const) {
    const id = prepared.value.evidence!.id;
    const request = {
      revision: queue.revision,
      pairId: prepared.value.claim.id,
      evidenceId: id,
      attribution: { host: 'fixture host', model: 'scripted' },
      answer: {
        label,
        explanation: 'Fixture statement comparison.',
        sentenceQuotes: [quote(text)],
        abstractQuotes: [quote(passage)],
      },
    };
    expect(
      queue.recordAssessment({ ...request, evidenceId: 'f'.repeat(64) }),
    ).toEqual({
      ok: false,
      reason: 'evidence-id-mismatch',
    });
    expect(
      queue.recordAssessment({
        ...request,
        answer: { ...request.answer, abstractQuotes: [quote('Invented')] },
      }),
    ).toEqual({ ok: false, reason: 'invalid-evidence-assessment' });
    expect(queue.recordAssessment(request)).toMatchObject({
      ok: true,
      value: { evidence: { support: label } },
    });
  }
  expect(queue.coverage()).toMatchObject({
    inspectedOccurrences: 2,
    unavailableOccurrences: 0,
    uncheckedOccurrences: 0,
    hostAssessedClaimPairs: 2,
  });
});

it('requires an explicit passage for a work with multiple excerpts and counts each claim once', async () => {
  const { resolution, queryCount } = fixture();
  const second = 'The control group had no measured improvement.';
  const queue = createCitedVerification(draft, {
    reviewId: 'multiple-passages',
    resolution,
    selectedText: [
      ...selectedText,
      {
        ...selectedText[0]!,
        page: 7,
        text: second,
        start: 0,
        end: second.length,
      },
      { ...selectedText[0]!, work: 'doi:10.1234/another-work', page: 9 },
    ],
  });
  const [pageFour, pageSeven, unrelated] = queue.listSelections();
  expect([pageFour?.page, pageSeven?.page, unrelated?.page]).toEqual([4, 7, 9]);
  const request = bind(queue, 0, correct);
  expect(await queue.inspect(request, signal)).toEqual({
    ok: false,
    reason: 'source-selection-required',
  });
  expect(
    await queue.inspect(
      { ...request, selectionId: unrelated!.selectionId },
      signal,
    ),
  ).toEqual({
    ok: false,
    reason: 'selected-passage-unavailable',
  });
  expect(
    await queue.inspect({ ...request, selectionId: 'f'.repeat(64) }, signal),
  ).toEqual({
    ok: false,
    reason: 'unknown-source-selection',
  });
  const count = queryCount();
  for (const [claim, selection, excerpt] of [
    [request, pageFour!, passage],
    [bind(queue, 1, wrong), pageSeven!, second],
    [request, pageSeven!, second],
  ] as const) {
    const prepared = await queue.inspect(
      { ...claim, selectionId: selection.selectionId },
      signal,
    );
    if (!prepared.ok || !prepared.value.evidence)
      throw new Error('Fixture not prepared');
    expect(prepared.value.provenance).toEqual(selection);
    expect(prepared.value.evidence.inspectedText).toBe(excerpt);
    expect(
      queue.recordAssessment({
        revision: queue.revision,
        pairId: prepared.value.claim.id,
        evidenceId: prepared.value.evidence.id,
        attribution: { host: 'fixture', model: 'scripted' },
        answer: {
          label: 'not-enough-evidence',
          explanation: 'Synthetic scope check',
          sentenceQuotes: [quote(claim.claim.text)],
          abstractQuotes: [quote(excerpt)],
        },
      }),
    ).toMatchObject({ ok: true });
  }
  expect(queryCount()).toBe(count);
  expect(queue.coverage()).toMatchObject({
    boundClaimPairs: 2,
    hostAssessedClaimPairs: 2,
    inspectedOccurrences: 2,
  });
});

it('preserves the first assessment of a cited pair when a later host attempts to replace it', async () => {
  const { resolution } = fixture();
  const queue = createCitedVerification(draft, {
    reviewId: 'assessment-once',
    resolution,
    selectedText,
  });
  const request = bind(queue, 0, correct);
  const prepared = await queue.inspect(request, signal);
  if (!prepared.ok || !prepared.value.evidence)
    throw new Error('Fixture not prepared');
  const assessment = {
    revision: queue.revision,
    pairId: prepared.value.claim.id,
    evidenceId: prepared.value.evidence.id,
    attribution: { host: 'first-host', model: 'scripted' },
    answer: {
      label: 'supported',
      explanation: 'Reported decrease.',
      sentenceQuotes: [quote(correct)],
      abstractQuotes: [quote(passage)],
    },
  };
  expect(queue.recordAssessment(assessment)).toMatchObject({ ok: true });
  expect(
    queue.recordAssessment({
      ...assessment,
      attribution: { host: 'second-host', model: 'scripted' },
      answer: { ...assessment.answer, label: 'unsupported' },
    }),
  ).toEqual({ ok: false, reason: 'assessment-already-recorded' });
  expect(await queue.inspect(request, signal)).toMatchObject({
    ok: true,
    value: {
      evidence: { support: 'supported' },
      attribution: assessment.attribution,
    },
  });
  expect(queue.coverage().hostAssessedClaimPairs).toBe(1);
});

it('counts citations without usable context separately from issuable unchecked occurrences', async () => {
  const { resolution, queryCount } = fixture();
  const oversized = createCitedVerification(
    {
      sources: {
        ...draft.sources,
        'main.tex': draft.sources['main.tex'].replace(
          correct,
          correct + ' phrase'.repeat(1700),
        ),
      },
    },
    { reviewId: 'oversized-paragraph', resolution },
  );
  const [blocked, eligible] = oversized.list().occurrences;
  expect(blocked?.paragraphId).toBeNull();
  expect(eligible?.paragraphId).toBeTruthy();
  expect(oversized.context(blocked!.id)).toBeNull();
  expect(
    await oversized.inspect(
      {
        revision: oversized.revision,
        occurrenceId: blocked!.id,
        claim: quote(correct),
      },
      signal,
    ),
  ).toEqual({ ok: false, reason: 'unsupported-context' });
  expect(oversized.coverage()).toMatchObject({
    locatedOccurrences: 2,
    queuedOccurrences: 2,
    contextUnavailableOccurrences: 1,
    unqueuedOccurrences: 0,
    uncheckedOccurrences: 1,
    attemptedOccurrences: 0,
    unavailableOccurrences: 0,
    limitations: ['main.tex: paragraph-too-large'],
  });
  expect(queryCount()).toBe(0);
});

it('reports occurrences beyond the queue limit separately', () => {
  const { resolution } = fixture();
  const citations = Array.from({ length: 2001 }, () => claim(correct)).join(
    '\n\n',
  );
  const capped = createCitedVerification(
    {
      sources: {
        ...draft.sources,
        'main.tex': [
          '\\documentclass{article}',
          '\\begin{document}',
          citations,
          '\\bibliography{refs}',
          '\\end{document}',
        ].join('\n'),
      },
    },
    { reviewId: 'queue-limit', resolution },
  );
  expect(capped.coverage()).toMatchObject({
    locatedOccurrences: 2001,
    queuedOccurrences: 2000,
    contextUnavailableOccurrences: 1500,
    unqueuedOccurrences: 1,
    uncheckedOccurrences: 500,
  });
});

it('requires version-bound selected text even when the resolved record has a shared DOI', async () => {
  const versioned = {
    sources: {
      ...draft.sources,
      'refs.bib':
        '@misc{trial,title={Synthetic latency study},author={Lee, Sam},year={2025},eprint={2501.12345v1},archivePrefix={arXiv},doi={10.1234/trial}}',
    },
  };
  const arxiv: ArxivRecord = {
    ...record,
    arxivId: '2501.12345',
    source: 'arxiv',
    sourceUrl: 'https://arxiv.org/abs/2501.12345v1',
    version: 1,
    publishedAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
    journalRef: null,
    primaryCategory: 'cs.CL',
    versions: [],
    versionHistoryComplete: false,
    abstract: 'This is the inspected v1 abstract.',
  };
  const { resolution } = fixture(arxiv);
  const configuration = {
    reviewId: 'version-selection',
    resolution: {
      ...resolution,
      resolvers: { arxiv: resolution.resolvers.crossref },
    },
  };
  const doiOnly = createCitedVerification(versioned, {
    ...configuration,
    selectedText,
  });
  expect(
    await doiOnly.inspect(bind(doiOnly, 0, correct), signal),
  ).toMatchObject({
    ok: true,
    value: {
      evidence: {
        identity: 'verified',
        scope: 'abstract-only',
        inspectedWork: 'arxiv:2501.12345v1',
      },
      provenance: null,
    },
  });
  const exact = createCitedVerification(versioned, {
    ...configuration,
    selectedText: [{ ...selectedText[0]!, work: 'arxiv:2501.12345v1' }],
  });
  expect(await exact.inspect(bind(exact, 0, correct), signal)).toMatchObject({
    ok: true,
    value: {
      evidence: { scope: 'full-text-passage' },
      provenance: { work: 'arxiv:2501.12345v1' },
    },
  });
});

it('separates verified identity, missing text, and inspected abstract', async () => {
  const unavailable = createCitedVerification(draft, {
    reviewId: 'unavailable',
    resolution: fixture().resolution,
  });
  const result = await unavailable.inspect(
    bind(unavailable, 0, correct),
    signal,
  );
  if (!result.ok) throw new Error(result.reason);
  expect(result.value).toMatchObject({
    evidence: { identity: 'verified', scope: 'none', support: 'not-assessed' },
    limitations: ['full-text-unavailable', 'abstract-unavailable'],
    provenance: null,
  });
  expect(
    unavailable.recordAssessment({
      revision: unavailable.revision,
      pairId: result.value.claim.id,
      evidenceId: result.value.evidence!.id,
      attribution: { host: 'fixture', model: 'scripted' },
      answer: {},
    }),
  ).toEqual({ ok: false, reason: 'evidence-not-inspected' });
  expect(unavailable.coverage()).toMatchObject({
    unavailableOccurrences: 1,
    uncheckedOccurrences: 1,
  });
  const abstract = createCitedVerification(draft, {
    reviewId: 'abstract',
    resolution: fixture({ ...record, abstract: passage }).resolution,
  });
  expect(
    await abstract.inspect(bind(abstract, 0, correct), signal),
  ).toMatchObject({
    ok: true,
    value: {
      evidence: {
        identity: 'verified',
        scope: 'abstract-only',
        support: 'not-assessed',
      },
      provenance: null,
      limitations: ['full-text-unavailable'],
    },
  });
});

it('refuses an old occurrence or a neighboring claim before doing a lookup', async () => {
  const { resolution, queryCount } = fixture();
  const current = createCitedVerification(draft, {
    reviewId: 'current',
    resolution,
    selectedText,
  });
  const previous = createCitedVerification(draft, {
    reviewId: 'previous',
    resolution,
    selectedText,
  });
  expect(await current.inspect(bind(previous, 0, correct), signal)).toEqual({
    ok: false,
    reason: 'unknown-occurrence',
  });
  const other = bind(current, 1, wrong);
  expect(
    await current.inspect(
      { ...other, occurrenceId: current.list().occurrences[0]!.id },
      signal,
    ),
  ).toEqual({ ok: false, reason: 'unbound-claim' });
  expect(
    await current.inspect({ ...other, revision: 'f'.repeat(64) }, signal),
  ).toEqual({ ok: false, reason: 'stale-revision' });
  expect(queryCount()).toBe(0);
});

it('retains located occurrences with missing references and refuses unbound source selections', async () => {
  const { resolution, queryCount } = fixture();
  const source = { sources: { ...draft.sources, 'refs.bib': '% no entries' } };
  const queue = createCitedVerification(source, {
    reviewId: 'no-reference',
    resolution,
  });
  expect(await queue.inspect(bind(queue, 0, correct), signal)).toMatchObject({
    ok: true,
    value: { evidence: null, limitations: ['missing-reference'] },
  });
  expect(queue.coverage()).toMatchObject({
    locatedOccurrences: 2,
    unavailableOccurrences: 1,
  });
  expect(queryCount()).toBe(0);
  expect(() =>
    createCitedVerification(draft, {
      reviewId: 'invalid-selection',
      resolution,
      selectedText: [{ ...selectedText[0]!, end: 5000 }],
    }),
  ).toThrow('INVALID_SOURCE_SELECTION');
});
