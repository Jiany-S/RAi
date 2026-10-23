import { expect, it } from 'vitest';
import {
  ABSTAIN_REASONS,
  BUDGET_EXHAUSTED_CODE,
  ESCALATE_REASONS,
  FAILURE_STATES,
  SCOUT_CEILINGS,
  authorWorksSchema,
  evidenceSchema,
  isTerminal,
  priorContactSchema,
  recommendationSchema,
  researcherSchema,
  returnedStateSchema,
  runStatusSchema,
  stopReasonSchema,
} from '../../src/workflows/collaborator-scout/contracts.js';
import { authorWorks, researcher, source } from '../helpers/scout.js';

const hash = 'a'.repeat(64);

it('fixes the agreed ceilings and vocabulary', () => {
  expect(SCOUT_CEILINGS).toMatchObject({
    returnedAuthors: 10,
    inspectedCandidates: 3,
    worksPerCandidate: 5,
    recommendations: 3,
    httpAttempts: 10,
    modelInvocations: 8,
    combinedAttempts: 18,
    tokens: 8000,
    spendMicroUsd: 100_000,
  });
  expect(ABSTAIN_REASONS).toEqual([
    'NO_CANDIDATES',
    'INSUFFICIENT_EVIDENCE',
    'NO_SUPPORTED_FIT',
  ]);
  expect(ESCALATE_REASONS).toEqual([
    'AMBIGUOUS_IDENTITY',
    'CONFLICTING_EVIDENCE',
    'STALE_EVIDENCE',
    'CONTACT_CONSTRAINT',
  ]);
  expect(BUDGET_EXHAUSTED_CODE).toBe('BUDGET_EXHAUSTED');
});

it('separates returned states from persisted terminal states', () => {
  expect(returnedStateSchema.options).toEqual([
    'completed',
    'partial',
    'abstained',
    'escalated',
  ]);
  for (const state of [...returnedStateSchema.options, ...FAILURE_STATES])
    expect(runStatusSchema.safeParse(state).success).toBe(true);
  expect(runStatusSchema.safeParse('running').success).toBe(true);
  expect(isTerminal('running')).toBe(false);
  for (const state of FAILURE_STATES) expect(isTerminal(state)).toBe(true);
  // Budget exhaustion is a failure, never a returned success.
  expect(returnedStateSchema.safeParse('budget_exhausted').success).toBe(false);
  expect(runStatusSchema.safeParse('succeeded').success).toBe(false);
});

it('keeps stopping reasons a closed list', () => {
  expect(stopReasonSchema.safeParse('adequate_support').success).toBe(true);
  expect(stopReasonSchema.safeParse('because the model said so').success).toBe(
    false,
  );
});

it.each([
  [{ value: 'unknown' }, true],
  [{ value: 'contacted', source }, true],
  [{ value: 'excluded_by_user', source }, true],
  [{ value: 'contacted' }, false],
  [{ value: 'excluded_by_user' }, false],
  [{ value: 'never_contacted' }, false],
  [{ value: 'unknown', extra: 1 }, false],
])('validates prior contact %j', (input, ok) => {
  expect(priorContactSchema.safeParse(input).success).toBe(ok);
});

it('accepts a minimal researcher and rejects unknown keys and bad IDs', () => {
  const base = researcher(
    'https://openalex.org/A9000000000001',
    'Synthetic Researcher One',
  );
  expect(researcherSchema.safeParse(base).success).toBe(true);
  expect(researcherSchema.safeParse({ ...base, email: 'x@y.z' }).success).toBe(
    false,
  );
  expect(researcherSchema.safeParse({ ...base, id: 'has space' }).success).toBe(
    false,
  );
  expect(researcherSchema.safeParse({ ...base, orcid: '1234' }).success).toBe(
    false,
  );
  expect(
    researcherSchema.safeParse({
      ...base,
      orcid: '0000-0000-9000-0001',
    }).success,
  ).toBe(true);
  expect(
    researcherSchema.safeParse({
      ...base,
      identity: { status: 'verified', evidenceIds: [] },
    }).success,
  ).toBe(false);
});

it('bounds researcher collections', () => {
  const base = researcher('https://openalex.org/A1', 'x');
  expect(
    researcherSchema.safeParse({
      ...base,
      sources: Array.from({ length: 21 }, () => source),
    }).success,
  ).toBe(false);
  expect(researcherSchema.safeParse({ ...base, sources: [] }).success).toBe(
    false,
  );
  expect(
    researcherSchema.safeParse({
      ...base,
      expertise: Array.from({ length: 21 }, () => ({
        topic: 't',
        evidenceIds: [],
      })),
    }).success,
  ).toBe(false);
});

it('keeps display names untrusted', () => {
  const base = researcher('https://openalex.org/A1', 'x');
  expect(
    researcherSchema.safeParse({
      ...base,
      displayName: { trust: 'trusted', text: 'x', source: 's' },
    }).success,
  ).toBe(false);
});

it('validates author works, including the five-work bound and counters', () => {
  const works = authorWorks('https://openalex.org/A1', [
    { id: 'W1', title: 'a' },
  ]);
  expect(authorWorksSchema.safeParse(works).success).toBe(true);
  const six = authorWorks(
    'https://openalex.org/A1',
    Array.from({ length: 6 }, (_, i) => ({ id: `W${i}`, title: 't' })),
  );
  expect(authorWorksSchema.safeParse(six).success).toBe(false);
  expect(
    authorWorksSchema.safeParse({
      ...works,
      attempts: { http: 11, retries: 0, pages: 0 },
    }).success,
  ).toBe(false);
  expect(
    authorWorksSchema.safeParse({
      ...works,
      retrieval: { status: 'complete', warnings: ['RATE_LIMITED'] },
    }).success,
  ).toBe(false);
  expect(authorWorksSchema.safeParse({ ...works, extra: true }).success).toBe(
    false,
  );
});

const evidence = {
  id: 'EV-1',
  kind: 'retrieved_claim',
  claim: { trust: 'untrusted', text: 'claim', source: 'test' },
  authorIds: ['https://openalex.org/A1'],
  workIds: ['W1'],
  source,
  observedAt: '2026-10-21T00:00:00Z',
  contentHash: hash,
};

it('validates evidence and rejects unknown kinds, bad hashes and trusted claims', () => {
  expect(evidenceSchema.safeParse(evidence).success).toBe(true);
  expect(
    evidenceSchema.safeParse({ ...evidence, kind: 'opinion' }).success,
  ).toBe(false);
  expect(
    evidenceSchema.safeParse({ ...evidence, contentHash: 'abc' }).success,
  ).toBe(false);
  expect(
    evidenceSchema.safeParse({
      ...evidence,
      claim: { trust: 'trusted', text: 'x', source: 's' },
    }).success,
  ).toBe(false);
  expect(
    evidenceSchema.safeParse({ ...evidence, sourceDate: '2025-13' }).success,
  ).toBe(false);
});

const recommendation = {
  id: 'R-1',
  researcherId: 'https://openalex.org/A1',
  rank: 1,
  score: 1.5,
  fit: { class: 'complementary', topicSimilarity: 0.5, complementarity: 1 },
  priorContact: 'unknown',
  explanation: { trust: 'untrusted', text: 'because', source: 'scout' },
  evidenceIds: ['EV-1'],
  uncertainty: [],
};

it('validates recommendations: at most three ranks, evidence required, closed uncertainty codes', () => {
  expect(recommendationSchema.safeParse(recommendation).success).toBe(true);
  expect(
    recommendationSchema.safeParse({ ...recommendation, rank: 4 }).success,
  ).toBe(false);
  expect(
    recommendationSchema.safeParse({ ...recommendation, evidenceIds: [] })
      .success,
  ).toBe(false);
  expect(
    recommendationSchema.safeParse({
      ...recommendation,
      uncertainty: ['free text'],
    }).success,
  ).toBe(false);
  expect(
    recommendationSchema.safeParse({
      ...recommendation,
      priorContact: 'never_contacted',
    }).success,
  ).toBe(false);
  expect(
    recommendationSchema.safeParse({ ...recommendation, email: 'a@b.c' })
      .success,
  ).toBe(false);
  expect(
    recommendationSchema.safeParse({ ...recommendation, score: Infinity })
      .success,
  ).toBe(false);
});

it('keeps affiliation source dates and bounded source years distinct from observation', () => {
  const affiliation = {
    name: {
      trust: 'untrusted' as const,
      text: 'Synthetic Lab',
      source: 'test',
    },
    observedOn: '2026-10-21',
    evidenceId: 'E1',
    years: [2010, 2025],
  };
  const base = researcher('https://openalex.org/A1', 'Synthetic One', {
    affiliations: [affiliation],
  });
  expect(researcherSchema.safeParse(base).success).toBe(true);
  expect(
    researcherSchema.safeParse({
      ...base,
      affiliations: [{ ...affiliation, sourceDate: '2010-02-01' }],
    }).success,
  ).toBe(true);
  for (const years of [[-1], [0], [1.5], [10000], Array(101).fill(2025)])
    expect(
      researcherSchema.safeParse({
        ...base,
        affiliations: [{ ...affiliation, years }],
      }).success,
    ).toBe(false);
  expect(
    researcherSchema.safeParse({
      ...base,
      affiliations: [{ ...affiliation, sourceDate: '2025-02-30' }],
    }).success,
  ).toBe(false);
});
