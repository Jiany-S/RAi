import { describe, expect, it } from 'vitest';
import {
  additionsSchema,
  type Additions,
} from '../../../evals/benchmarks/reference-check/additions/schema.js';
import {
  maskGoldSchema,
  type MaskGold,
} from '../../../evals/benchmarks/reference-check/mask/schema.js';
import { runLogSchema } from '../../../evals/benchmarks/reference-check/run/log.js';
import {
  formatMaskReport,
  scoreAdditions,
  type AdditionsInput,
} from '../../../evals/benchmarks/reference-check/score/additions.js';

const paper = { id: '2608.31046', version: 2 };
const system = { name: 'fixture', version: '1' };
const occurrence = {
  file: 'main.tex',
  line: 1,
  column: 1,
  sentence: 'This is a masked claim.',
};
const claim = { ...occurrence, paragraphId: 'p1' };
const target: MaskGold['targets'][number] = {
  id: 'm01',
  claim,
  occurrences: [occurrence],
  work: {
    title:
      'Learning graphs from sparse labelled data with neural methods today',
    doi: '10.1234/work',
    arxivId: '2608.12345v1',
    year: 2024,
    authors: [],
  },
  precheck: {
    soleKeyInCommand: true,
    otherCitesInSentence: 0,
    otherCitesInParagraph: 0,
  },
  adjudication: {
    status: 'genuine-gap',
    originalQuestionable: false,
    annotators: ['a'],
    kappaSample: false,
  },
  intent: 'method',
  popularity: 'low',
};
const loc = { file: claim.file, line: claim.line, column: 11 };
const sources = {
  'main.tex':
    'This is a masked claim. This next sentence is unrelated.\nAnother masked claim.',
};
const gold = (
  targets: MaskGold['targets'],
  mode: MaskGold['mode'] = 'silent',
) =>
  maskGoldSchema.parse({
    schemaVersion: 'reference-check-mask@2',
    paper,
    seed: 1,
    mode,
    targets,
  });
const exact = {
  title: target.work.title,
  doi: target.work.doi!,
  year: target.work.year!,
};
const unrelated = { title: 'Other results', year: 2024 };
const offer = (work = exact, rank = 1) => ({ work, rank, score: null });
const wrong = (rank = 1) => ({ work: unrelated, rank, score: null });
const gap = (suggestions = [offer()]): Additions['gaps'][number] => ({
  location: loc,
  claimSpan: null,
  suggestions: suggestions.map((item) => ({ ...item, evidence: [] })),
  insertion: null,
});
const result = (out: Partial<Additions> = {}) =>
  additionsSchema.parse({
    schemaVersion: 'reference-check-additions@1',
    system,
    paper,
    run: 1,
    mode: 'silent',
    gaps: [],
    paperWide: [],
    usage: {
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      searches: 0,
      usd: 0,
      seconds: 0,
      fetchedUrls: [],
    },
    ...out,
  });
const log = runLogSchema.parse({
  schemaVersion: 'reference-check-runlog@1',
  paper,
  system,
  run: 1,
  cacheMode: 'cold',
  snapshotHash: null,
  captureWindow: null,
  snapshotOutages: null,
  requests: {
    crossref: 0,
    openalex: 5,
    'semantic-scholar': 0,
    arxiv: 0,
    dblp: 0,
  },
  unreachable: { budget: 1 },
  blocked: 2,
  leakFlags: ['content-fingerprint'],
  budgetExhausted: true,
  overBudget: false,
});
function score(
  runs: Additions[],
  targets = [target],
  input: Partial<AdditionsInput> = {},
) {
  const mode = input.mode ?? 'silent';
  const report = scoreAdditions({
    papers: [{ gold: gold(targets, mode), sources, references: 20 }],
    systems: [system.name],
    mode,
    runs,
    resamples: 25,
    ...input,
  });
  return {
    report,
    system: report.systems[0]!,
    headline: report.systems[0]!.recoveryByStatus[0]!,
  };
}

describe('EV-04 additions scoring', () => {
  it('gives a perfect located and retrieval result within the claim sentence', () => {
    const { headline, system } = score([
      result({ gaps: [gap()], paperWide: [offer()] }),
    ]);
    for (const value of [
      headline.locatedRecall,
      headline.locatedRecovery,
      headline.locatedPrecision,
      headline.locatedMrr,
      headline.retrievalRecovery,
      headline.retrievalPrecision,
    ])
      expect(value).toMatchObject({
        value: 1,
        num: 1,
        den: 1,
        low: 1,
        high: 1,
        papers: 1,
      });
    expect(system.gapVolume).toMatchObject({ value: 1 });
    expect(system.alternatives).toBe('not evaluated');
    expect(system.patches).toBe('not evaluated');
    expect(system.burden.per100References?.value).toBe(10);
  });

  it('gives paper-wide-only systems retrieval and burden, with no located metrics', () => {
    const { headline, system } = score([result({ paperWide: [offer()] })]);
    expect(headline.retrievalRecovery.value).toBe(1);
    for (const value of [
      headline.locatedRecall,
      headline.locatedRecovery,
      system.alternatives,
      system.patches,
    ])
      expect(value).toBe('not applicable: no locations');
    expect(system.burden.suggestions).toBe(1);
  });

  it('scores a valid empty output as zero recall without a missing file', () => {
    const { headline, system } = score([result()]);
    expect(headline.locatedRecall).toMatchObject({ value: 0, num: 0, den: 1 });
    expect(headline.retrievalRecovery.value).toBe(0);
    expect(headline.retrievalPrecision.value).toBeNull();
    expect(system.missing).toEqual([]);
  });

  it('charges all spam suggestions to burden and scores only ranks one through ten', () => {
    const paperWide = [
      ...Array.from({ length: 10 }, (_, i) => wrong(i + 1)),
      offer(exact, 11),
    ];
    const { headline, system } = score([result({ paperWide })]);
    expect(headline.retrievalRecovery.value).toBe(0);
    expect(headline.retrievalPrecision).toMatchObject({
      value: 0,
      num: 0,
      den: 10,
    });
    expect(system.burden.suggestions).toBe(11);
    expect(system.burden.per100References?.value).toBe(55);
  });

  it.each([
    { title: unrelated.title, doi: 'https://doi.org/10.1234/WORK' },
    { title: unrelated.title, doi: ' DOI:10.1234/WORK ' },
    {
      title: unrelated.title,
      arxivId: 'https://arxiv.org/pdf/2608.12345v8.pdf',
    },
  ])('normalizes identifier variants (%j)', (work) => {
    const { headline } = score([
      result({ paperWide: [{ work, rank: 1, score: null }] }),
    ]);
    expect(headline.retrievalRecovery.value).toBe(1);
  });

  it('matches a normalized title at Jaccard .9 within one year', () => {
    const title =
      'LEARNING graphs from sparse labelled data with neural methods';
    const matches = [{ work: { title, year: 2025 }, rank: 1, score: null }];
    expect(
      score([result({ paperWide: matches })]).headline.retrievalRecovery.value,
    ).toBe(1);
    expect(
      score([
        result({
          paperWide: [{ ...matches[0]!, work: { title, year: 2026 } }],
        }),
      ]).headline.retrievalRecovery.value,
    ).toBe(0);
  });

  it.each([
    { name: 'a different DOI', work: { ...exact, doi: '10.1234/different' } },
    {
      name: 'a different arXiv id',
      work: { title: exact.title, year: exact.year, arxivId: '2608.54321' },
    },
    {
      name: 'a correct DOI but a conflicting arXiv id',
      work: { ...exact, arxivId: '2608.54321v1' },
    },
    {
      name: 'a conflicting DOI but a correct arXiv id',
      work: {
        ...exact,
        doi: '10.1234/different',
        arxivId: target.work.arxivId!,
      },
    },
    {
      name: 'a malformed DOI but a correct arXiv id',
      work: { ...exact, doi: ' DOI: ', arxivId: target.work.arxivId! },
    },
    {
      name: 'a correct DOI but a malformed arXiv id',
      work: { ...exact, arxivId: 'https://arxiv.org/abs/' },
    },
  ])(
    'does not recover a target through title and year when it has $name',
    ({ work }) => {
      const suggestion = { work, rank: 1, score: null };
      const located = {
        ...gap(),
        suggestions: [{ ...suggestion, evidence: [] }],
      };
      const { headline } = score([
        result({ gaps: [located], paperWide: [suggestion] }),
      ]);
      expect(headline.locatedRecovery).toMatchObject({ value: 0, num: 0 });
      expect(headline.retrievalRecovery).toMatchObject({ value: 0, num: 0 });
    },
  );

  it.each([
    {
      name: 'both correct identifiers',
      work: { ...exact, arxivId: target.work.arxivId! },
    },
    { name: 'the correct DOI', work: exact },
    {
      name: 'the correct arXiv id',
      work: {
        title: exact.title,
        year: exact.year,
        arxivId: target.work.arxivId!,
      },
    },
    { name: 'no identifier', work: { title: exact.title, year: exact.year } },
  ])('recovers a target with $name', ({ work }) => {
    const suggestion = { work, rank: 1, score: null };
    const located = {
      ...gap(),
      suggestions: [{ ...suggestion, evidence: [] }],
    };
    const { headline } = score([
      result({ gaps: [located], paperWide: [suggestion] }),
    ]);
    expect(headline.locatedRecovery).toMatchObject({ value: 1, num: 1 });
    expect(headline.retrievalRecovery).toMatchObject({ value: 1, num: 1 });
  });

  it.each([
    { doi: 'not-a-doi' },
    { arxivId: 'not-an-arxiv-id' },
    { doi: 'doi:' },
    { arxivId: 'arxiv:' },
  ])(
    'does not treat a malformed supplied identifier as missing (%j)',
    (ids) => {
      const suggestion = {
        work: { title: exact.title, year: exact.year, ...ids },
        rank: 1,
        score: null,
      };
      const located = {
        ...gap(),
        suggestions: [{ ...suggestion, evidence: [] }],
      };
      const unidentified = {
        ...target,
        work: { ...target.work, doi: null, arxivId: null },
      };
      const { headline } = score(
        [result({ gaps: [located], paperWide: [suggestion] })],
        [unidentified],
      );
      expect(headline.locatedRecovery).toMatchObject({ value: 0, num: 0 });
      expect(headline.retrievalRecovery).toMatchObject({ value: 0, num: 0 });
    },
  );

  it.each([
    {
      name: 'reviewer mismatch across DOI and arXiv fields',
      work: { doi: '10.48550/arXiv.2608.54321' },
      gold: { arxivId: '2608.12345v1' },
      expected: 0,
    },
    {
      name: 'matching alias without matching title or year',
      work: {
        doi: 'https://doi.org/10.48550/arXiv.2608.12345',
        title: unrelated.title,
        year: 2050,
      },
      gold: { arxivId: '2608.12345v1' },
      expected: 1,
    },
    {
      name: 'matching alias with a different work-level version suffix',
      work: { doi: '10.48550/arXiv.2608.12345v8' },
      gold: { arxivId: '2608.12345v1' },
      expected: 1,
    },
    {
      name: 'mismatch in the reverse direction',
      work: { arxivId: '2608.54321v1' },
      gold: { doi: '10.48550/arXiv.2608.12345' },
      expected: 0,
    },
    {
      name: 'matching alias in the reverse direction',
      work: { arxivId: '2608.12345v8', title: unrelated.title, year: 2050 },
      gold: { doi: '10.48550/arXiv.2608.12345' },
      expected: 1,
    },
    {
      name: 'contradictory identifiers inside the suggestion',
      work: { doi: '10.48550/arXiv.2608.54321', arxivId: '2608.12345v1' },
      gold: { arxivId: '2608.12345v1' },
      expected: 0,
    },
    {
      name: 'contradictory identifiers inside gold',
      work: { arxivId: '2608.12345v1' },
      gold: { doi: '10.48550/arXiv.2608.54321', arxivId: '2608.12345v1' },
      expected: 0,
    },
    {
      name: 'equal DOIs with an internally contradictory arXiv field',
      work: { doi: '10.48550/arXiv.2608.12345', arxivId: '2608.54321v1' },
      gold: { doi: '10.48550/arXiv.2608.12345' },
      expected: 0,
    },
    {
      name: 'equal work aliases across different version suffixes',
      work: { doi: '10.48550/arXiv.2608.12345v8' },
      gold: { doi: '10.48550/arXiv.2608.12345v1' },
      expected: 1,
    },
    {
      name: 'a matching legacy arXiv work alias',
      work: { doi: '10.48550/arXiv.math/0611800' },
      gold: { arxivId: 'math/0611800v2' },
      expected: 1,
    },
    {
      name: 'a publisher DOI does not supply an arXiv identifier match',
      work: {
        doi: '10.1234/arxiv.2608.12345',
        title: unrelated.title,
        year: 2050,
      },
      gold: { arxivId: '2608.12345v1' },
      expected: 0,
    },
    {
      name: 'a publisher DOI retains the independent title fallback',
      work: { doi: '10.1234/arxiv.2608.54321' },
      gold: { arxivId: '2608.12345v1' },
      expected: 1,
    },
    {
      name: 'an empty arXiv DOI suffix with a matching arXiv field',
      work: { doi: '10.48550/arXiv.', arxivId: '2608.12345v1' },
      gold: { arxivId: '2608.12345v1' },
      expected: 0,
    },
    {
      name: 'an invalid arXiv DOI suffix',
      work: { doi: '10.48550/arXiv.not-an-id' },
      gold: { arxivId: '2608.12345v1' },
      expected: 0,
    },
    {
      name: 'a PDF filename is not a bare arXiv DOI suffix',
      work: { doi: '10.48550/arXiv.2608.12345.pdf' },
      gold: { arxivId: '2608.12345v1' },
      expected: 0,
    },
    {
      name: 'a URL is not a bare arXiv DOI suffix',
      work: { doi: '10.48550/arXiv.https://arxiv.org/abs/2608.12345' },
      gold: { arxivId: '2608.12345v1' },
      expected: 0,
    },
    {
      name: 'an arxiv prefix is not a bare arXiv DOI suffix',
      work: { doi: '10.48550/arXiv.arxiv:2608.12345' },
      gold: { arxivId: '2608.12345v1' },
      expected: 0,
    },
    {
      name: 'an invalid arXiv DOI suffix in gold',
      work: { arxivId: '2608.12345v1' },
      gold: { doi: '10.48550/arXiv.not-an-id' },
      expected: 0,
    },
    {
      name: 'an equal malformed arXiv DOI on both sides',
      work: { doi: '10.48550/arXiv.not-an-id' },
      gold: { doi: '10.48550/arXiv.not-an-id' },
      expected: 0,
    },
  ])('checks arXiv DOI aliases: $name', ({ work, gold, expected }) => {
    const suggestion = {
      work: { title: exact.title, year: exact.year, ...work },
      rank: 1,
      score: null,
    };
    const located = {
      ...gap(),
      suggestions: [{ ...suggestion, evidence: [] }],
    };
    const aliasTarget = {
      ...target,
      work: { ...target.work, doi: null, arxivId: null, ...gold },
    };
    const { headline } = score(
      [result({ gaps: [located], paperWide: [suggestion] })],
      [aliasTarget],
    );
    expect(headline.locatedRecovery).toMatchObject({
      value: expected,
      num: expected,
      den: 1,
    });
    expect(headline.retrievalRecovery).toMatchObject({
      value: expected,
      num: expected,
      den: 1,
    });
  });

  it('matches a target once and takes the stronger identity before an earlier fuzzy hit', () => {
    const fuzzy = {
      work: { title: target.work.title, year: 2024 },
      rank: 1,
      score: null,
      evidence: [],
    };
    const located = {
      ...gap(),
      suggestions: [fuzzy, { ...offer(exact, 2), evidence: [] }],
    };
    const { headline } = score([
      result({ gaps: [located], paperWide: [offer(), offer(exact, 2)] }),
    ]);
    expect(headline.locatedMrr).toMatchObject({ value: 0.5 });
    expect(headline.locatedPrecision).toMatchObject({
      value: 0.5,
      num: 1,
      den: 2,
    });
    expect(headline.retrievalPrecision).toMatchObject({
      value: 0.5,
      num: 1,
      den: 2,
    });
  });

  it('lists a missing file and includes its target at zero recall', () => {
    const { headline, system, report } = score([]);
    expect(headline.retrievalRecovery).toMatchObject({
      value: 0,
      num: 0,
      den: 1,
    });
    expect(system.missing).toEqual(['2608.31046/run-1.json']);
    expect(system.failures).toMatchObject({
      coverage: 0,
      blocked: null,
      leakRate: null,
    });
    expect(formatMaskReport(report)).toContain('unknown');
  });

  it('reports support-remains separately and excludes it from the genuine-gap cohort', () => {
    const support: typeof target = {
      ...target,
      id: 'm02',
      work: {
        ...target.work,
        doi: '10.1234/support',
        arxivId: null,
        title: 'Different support',
      },
      adjudication: { ...target.adjudication, status: 'support-remains' },
    };
    const { headline, system } = score(
      [
        result({
          paperWide: [
            offer({
              title: support.work.title,
              doi: support.work.doi!,
              year: 2024,
            }),
          ],
        }),
      ],
      [target, support],
    );
    expect(headline.retrievalRecovery).toMatchObject({ value: 0, den: 1 });
    expect(system.recoveryByStatus[1]?.retrievalRecovery).toMatchObject({
      value: 1,
      den: 1,
    });
  });

  it('reads leak and blocked counts from the sidecar independently of budget exhaustion', () => {
    const { system } = score([result()], [target], { logs: [log] });
    expect(system.failures).toMatchObject({
      leakRate: 1,
      leaked: 1,
      blocked: 2,
      exhausted: 1,
      overBudget: 0,
      equalBudgetEligible: true,
      requests: { openalex: 5 },
      unreachable: { budget: 1 },
    });
  });

  it('uses supplied qualifying human judgments and insertion checks', () => {
    const wrongLoc = { ...loc, column: 29 };
    const row = {
      system: system.name,
      paper: paper.id,
      run: 1,
      mode: 'silent' as const,
    };
    const { system: scored } = score(
      [
        result({
          gaps: [
            {
              ...gap(),
              suggestions: [{ ...wrong(), evidence: [] }],
              insertion: {
                citeKey: 'new',
                bibEntry: '@article{new, title={Other results}}',
                position: loc,
              },
            },
            { ...gap(), location: wrongLoc },
          ],
        }),
      ],
      [target],
      {
        human: [
          {
            ...row,
            kind: 'alternative',
            location: loc,
            rank: 1,
            rating: 'partially-supported',
          },
          {
            ...row,
            kind: 'unmatched-gap',
            location: wrongLoc,
            supported: false,
          },
        ],
        patchChecks: [
          {
            ...row,
            location: loc,
            applies: true,
            bibParses: true,
            citationInClaim: true,
            fields: ['agree', 'unknown'],
          },
        ],
      },
    );
    expect(scored.alternatives).toMatchObject({
      value: 1,
      num: 1,
      den: 1,
      high: 1,
    });
    expect(scored.alternatives).toHaveProperty(
      'low',
      expect.closeTo(0.2065, 3),
    );
    expect(scored.gapPrecision).toMatchObject({ value: 0, num: 0, den: 1 });
    expect(scored.patches).toMatchObject({
      assessed: 1,
      passed: 1,
      fieldsAgree: 1,
    });
  });

  it('counts control suggestions and marks the pending split precheck-only', () => {
    const { system: control } = score(
      [result({ mode: 'control', paperWide: [offer()] })],
      [],
      {
        mode: 'control',
        human: [
          {
            kind: 'control-suggestion',
            system: system.name,
            paper: paper.id,
            run: 1,
            mode: 'control',
            location: null,
            rank: 1,
            acceptable: true,
          },
        ],
      },
    );
    expect(control.burden.controlSuggestions).toBe(1);
    expect(control.burden.controlAcceptable).toMatchObject({ value: 1 });
    const { headline, report } = score(
      [result({ paperWide: [offer()] })],
      [
        {
          ...target,
          adjudication: { ...target.adjudication, status: 'pending' },
        },
      ],
    );
    expect(headline.retrievalRecovery.value).toBeNull();
    expect(headline.retrievalPrecision.value).toBeNull();
    expect(formatMaskReport(report)).toContain('unadjudicated, precheck only');
  });
});
