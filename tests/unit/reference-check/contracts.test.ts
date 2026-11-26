import { describe, expect, it } from 'vitest';
import {
  ADDITIONS_SCHEMA_VERSION,
  additionsSchema,
  type Additions,
} from '../../../evals/benchmarks/reference-check/additions/schema.js';
import {
  MASK_SCHEMA_VERSION,
  heldOutMaskGoldAtFreezeSchema,
  maskGoldSchema,
  type MaskGold,
} from '../../../evals/benchmarks/reference-check/mask/schema.js';
import {
  BUDGET_PROFILE_ID,
  systemSpecSchema,
  systemsSchema,
  type SystemSpec,
} from '../../../evals/benchmarks/reference-check/run/systems.js';

const paper = { id: 'fixture-contracts', version: 1 };
const location = { file: 'sections/intro.tex', line: 2, column: 4 };
const occurrence = { ...location, sentence: 'The method reduces error.' };
const target: MaskGold['targets'][number] = {
  id: 'm01',
  work: {
    doi: '10.1000/study',
    arxivId: null,
    title: 'A Method for Error Reduction',
    year: 2020,
    authors: ['Jo Smith'],
  },
  claim: { ...occurrence, paragraphId: 'p01' },
  occurrences: [occurrence],
  precheck: {
    soleKeyInCommand: true,
    otherCitesInSentence: 0,
    otherCitesInParagraph: 1,
  },
  adjudication: {
    status: 'pending',
    originalQuestionable: false,
    annotators: [],
    kappaSample: false,
  },
  intent: 'method',
  popularity: 'mid',
};
const mask: MaskGold = {
  schemaVersion: MASK_SCHEMA_VERSION,
  paper,
  seed: 0,
  mode: 'silent',
  targets: [target],
};

const system = { name: 'fixture-system', version: '1.0' };
const rankedWork = (rank: number) => ({
  rank,
  work: { title: 'A Method for Error Reduction' },
  score: null,
});
const suggestion = (rank: number) => ({
  ...rankedWork(rank),
  evidence: [{ quote: 'The method decreased error.', source: 'abstract' }],
});
const gap: Additions['gaps'][number] = {
  location,
  claimSpan: occurrence.sentence,
  suggestions: [suggestion(1)],
  insertion: null,
};
const additions: Additions = {
  schemaVersion: ADDITIONS_SCHEMA_VERSION,
  system,
  paper,
  mode: 'silent',
  run: 1,
  gaps: [gap],
  paperWide: [],
  usage: {
    inputTokens: null,
    cachedInputTokens: null,
    outputTokens: null,
    searches: 0,
    usd: 0,
    seconds: 0.2,
    fetchedUrls: [],
  },
};

describe('mask gold', () => {
  it('allows pending adjudication in ordinary mask gold', () => {
    expect(maskGoldSchema.parse(mask)).toEqual(mask);
  });

  it('rejects a pending held-out target at freeze', () => {
    const result = heldOutMaskGoldAtFreezeSchema.safeParse(mask);
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({
        path: ['targets', 0, 'adjudication', 'status'],
        message: 'PENDING_HELD_OUT_TARGET',
      }),
    );
    const adjudicated = {
      ...mask,
      targets: [
        {
          ...target,
          adjudication: {
            ...target.adjudication,
            status: 'genuine-gap',
            annotators: ['reviewer'],
          },
        },
      ],
    };
    expect(heldOutMaskGoldAtFreezeSchema.parse(adjudicated)).toEqual(
      adjudicated,
    );
  });

  it('rejects duplicate target IDs and control gold with targets', () => {
    expect(
      maskGoldSchema.safeParse({ ...mask, targets: [target, target] }).success,
    ).toBe(false);
    const control = { ...mask, mode: 'control' };
    expect(maskGoldSchema.safeParse(control).success).toBe(false);
    expect(maskGoldSchema.safeParse({ ...control, targets: [] }).success).toBe(
      true,
    );
  });

  it('rejects a mask target without occurrences', () => {
    const result = maskGoldSchema.safeParse({
      ...mask,
      targets: [{ ...target, occurrences: [] }],
    });
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({
        code: 'too_small',
        path: ['targets', 0, 'occurrences'],
        message: 'MISSING_OCCURRENCES',
      }),
    );
  });

  it('rejects a finalized held-out target without an annotator', () => {
    const result = heldOutMaskGoldAtFreezeSchema.safeParse({
      ...mask,
      targets: [
        {
          ...target,
          adjudication: { ...target.adjudication, status: 'genuine-gap' },
        },
      ],
    });
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({
        path: ['targets', 0, 'adjudication', 'annotators'],
        message: 'UNANNOTATED_TARGET',
      }),
    );
  });

  it.each([
    { description: 'one annotator', annotators: ['reviewer'] },
    {
      description: 'a repeated annotator',
      annotators: ['reviewer', 'reviewer'],
    },
  ])('rejects a kappa sample with $description', ({ annotators }) => {
    const sampled = {
      ...mask,
      targets: [
        {
          ...target,
          adjudication: {
            ...target.adjudication,
            status: 'genuine-gap',
            kappaSample: true,
            annotators,
          },
        },
      ],
    };
    const result = heldOutMaskGoldAtFreezeSchema.safeParse(sampled);
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({
        path: ['targets', 0, 'adjudication', 'annotators'],
        message: 'KAPPA_NEEDS_TWO',
      }),
    );
  });

  it('accepts a kappa sample with two distinct annotators', () => {
    const sampled = {
      ...mask,
      targets: [
        {
          ...target,
          adjudication: {
            ...target.adjudication,
            status: 'ambiguous',
            kappaSample: true,
            annotators: ['reviewer', 'second-reviewer'],
          },
        },
      ],
    };
    expect(heldOutMaskGoldAtFreezeSchema.parse(sampled)).toEqual(sampled);
  });
});

describe('additions', () => {
  it('requires a claim location on every gap', () => {
    const result = additionsSchema.safeParse({
      ...additions,
      gaps: [{ claimSpan: null, suggestions: [], insertion: null }],
    });
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({ path: ['gaps', 0, 'location'] }),
    );
  });

  it.each([
    { count: 5, accepted: true },
    { count: 6, accepted: false },
  ])(
    'parses $count suggestions in one gap with success=$accepted',
    ({ count, accepted }) => {
      const suggestions = Array.from({ length: count }, (_, index) =>
        suggestion(index + 1),
      );
      const result = additionsSchema.safeParse({
        ...additions,
        gaps: [{ ...gap, suggestions }],
      });
      expect(result.success).toBe(accepted);
    },
  );

  it.each([
    { count: 100, accepted: true },
    { count: 101, accepted: false },
  ])(
    'parses $count paper-wide items with success=$accepted',
    ({ count, accepted }) => {
      const paperWide = Array.from({ length: count }, (_, index) =>
        rankedWork(index + 1),
      );
      const result = additionsSchema.safeParse({
        ...additions,
        gaps: [],
        paperWide,
      });
      expect(result.success).toBe(accepted);
    },
  );

  it.each([
    {
      description: '100 repeated',
      ranks: Array<number>(100).fill(1),
      index: 1,
    },
    { description: 'out-of-order', ranks: [5, 3], index: 0 },
  ])('rejects $description paper-wide ranks', ({ ranks, index }) => {
    const result = additionsSchema.safeParse({
      ...additions,
      paperWide: ranks.map(rankedWork),
    });
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({
        path: ['paperWide', index, 'rank'],
        message: 'RANK_NOT_SEQUENTIAL',
      }),
    );
  });

  it('rejects repeated ranks in one gap', () => {
    const result = additionsSchema.safeParse({
      ...additions,
      gaps: [{ ...gap, suggestions: [suggestion(1), suggestion(1)] }],
    });
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({
        path: ['gaps', 0, 'suggestions', 1, 'rank'],
        message: 'RANK_NOT_SEQUENTIAL',
      }),
    );
  });

  it('rejects two gaps at the same location', () => {
    const result = additionsSchema.safeParse({
      ...additions,
      gaps: [gap, { ...gap, claimSpan: 'A different claim.' }],
    });
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({
        path: ['gaps', 1, 'location'],
        message: 'DUPLICATE_GAP_LOCATION',
      }),
    );
  });

  it('rejects more than 20 evidence items in a suggestion', () => {
    const evidence = Array.from({ length: 21 }, () => ({
      quote: 'The method decreased error.',
      source: 'abstract',
    }));
    const result = additionsSchema.safeParse({
      ...additions,
      gaps: [
        {
          ...gap,
          suggestions: [{ ...suggestion(1), evidence }],
        },
      ],
    });
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({
        code: 'too_big',
        path: ['gaps', 0, 'suggestions', 0, 'evidence'],
      }),
    );
  });

  it('rejects an evidence quote longer than 2,000 characters', () => {
    const result = additionsSchema.safeParse({
      ...additions,
      gaps: [
        {
          ...gap,
          suggestions: [
            {
              ...suggestion(1),
              evidence: [{ quote: 'a'.repeat(2001), source: 'abstract' }],
            },
          ],
        },
      ],
    });
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({
        code: 'too_big',
        path: ['gaps', 0, 'suggestions', 0, 'evidence', 0, 'quote'],
      }),
    );
  });

  it('rejects more than 2,000 gaps', () => {
    const result = additionsSchema.safeParse({
      ...additions,
      gaps: Array.from({ length: 2001 }, (_, index) => ({
        ...gap,
        location: { ...location, line: index + 1 },
      })),
    });
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({ code: 'too_big', path: ['gaps'] }),
    );
  });
});

it('rejects a mode outside silent and control in both contracts', () => {
  expect(
    maskGoldSchema.safeParse({ ...mask, mode: 'placeholder' }).success,
  ).toBe(false);
  expect(
    additionsSchema.safeParse({ ...additions, mode: 'placeholder' }).success,
  ).toBe(false);
});

describe('systems', () => {
  const spec: SystemSpec = {
    ...system,
    commit: 'a'.repeat(40),
    scoreType: 'probability',
    budgetProfile: BUDGET_PROFILE_ID,
    cacheMode: 'replay',
    outputs: ['verdicts', 'additions'],
  };

  it('accepts systems declaring either output kind or both', () => {
    const registry: SystemSpec[] = [
      spec,
      {
        ...spec,
        name: 'retrieval',
        scoreType: 'score',
        outputs: ['additions'],
      },
      {
        ...spec,
        name: 'verdict-only',
        cacheMode: 'cold',
        scoreType: 'none',
        outputs: ['verdicts'],
      },
    ];
    expect(systemsSchema.parse(registry)).toEqual(registry);
  });

  it('rejects incomplete or invalid system declarations', () => {
    for (const changes of [
      { version: undefined },
      { commit: 'latest' },
      { scoreType: 'confidence' },
      { budgetProfile: 'unlimited' },
      { cacheMode: 'live' },
      { outputs: [] },
      { outputs: ['verdicts', 'verdicts'] },
    ])
      expect(systemSpecSchema.safeParse({ ...spec, ...changes }).success).toBe(
        false,
      );
  });

  it('rejects duplicate system names across versions', () => {
    const result = systemsSchema.safeParse([spec, { ...spec, version: '2.0' }]);
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({
        path: [1, 'name'],
        message: 'DUPLICATE_SYSTEM_NAME',
      }),
    );
  });
});
