import { expect, it } from 'vitest';
import { createOfflineResearcherProvider } from '../../src/connectors/openalex/researcher-offline.js';
import {
  ResearcherBudgetError,
  type ResearcherProvider,
} from '../../src/connectors/researchers.js';
import { runDeterministicBaseline } from '../../src/workflows/collaborator-scout/baseline.js';
import { createBudgetLedger } from '../../src/workflows/collaborator-scout/budget.js';
import { runScout } from '../../src/workflows/collaborator-scout/workflow.js';
import { createMemoryStepRecorder } from '../../src/workflows/collaborator-scout/recorder.js';
import { scoutProject } from '../helpers/scout.js';
import {
  developmentFixture,
  developmentModel,
  developmentSearch,
  developmentInspect,
  developmentWorks,
  developmentAbstain,
  devDate,
  devAuthorId,
  devOtherOrcid,
} from '../helpers/scout-development.js';

const ledger = () =>
  createBudgetLedger({ now: Date.now, deadlineAtMs: Date.now() + 30000 });
const common = () => ({
  project: scoutProject(),
  asOf: devDate,
  observedAt: `${devDate}T12:00:00.000Z`,
  signal: new AbortController().signal,
  limit: 1,
});
async function adaptive(provider: ResearcherProvider) {
  const fake = developmentModel([
    developmentSearch,
    developmentInspect,
    developmentWorks,
    developmentAbstain,
  ]);
  const result = await runScout({
    ...common(),
    provider,
    model: fake.model,
    ledger: ledger(),
    recorder: createMemoryStepRecorder(),
    now: Date.now,
  });
  return { result, ...fake };
}
it('uses the actual offline researcher provider through deterministic and adaptive paths', async () => {
  const deterministic = await runDeterministicBaseline({
    ...common(),
    provider: createOfflineResearcherProvider(developmentFixture()),
    ledger: ledger(),
  });
  const { result, observations } = await adaptive(
    createOfflineResearcherProvider(developmentFixture()),
  );
  expect(result.status).toBe('completed');
  expect(deterministic.status).toBe('completed');
  expect(result.recommendations.map((r) => r.researcherId)).toEqual(
    deterministic.recommendations.map((r) => r.researcherId),
  );
  expect(result.recommendations[0]?.researcherId).toBe(devAuthorId);
  expect(result.recommendations[0]?.fit.class).toBe('complementary');
  expect(result.usage.http).toMatchObject({ attempts: 3, networkRequests: 0 });
  expect(result.providerCalls?.map((call) => call.attempts.http)).toEqual([
    1, 1, 1,
  ]);
  const evidenceIds = new Set(result.evidence.map((item) => item.id));
  expect(result.evidence.some((item) => item.id.startsWith('E-'))).toBe(true);
  for (const recommendation of result.recommendations)
    expect(recommendation.evidenceIds.every((id) => evidenceIds.has(id))).toBe(
      true,
    );
  expect(observations).toHaveLength(3);
});
it('handles a legitimate large byline without overflowing local evidence claims or author lists', async () => {
  const result = await runDeterministicBaseline({
    ...common(),
    provider: createOfflineResearcherProvider(
      developmentFixture({ coauthors: 40 }),
    ),
    ledger: ledger(),
  });
  expect(result.status).toBe('completed');
  expect(
    result.evidence.every(
      (item) => item.authorIds.length <= 20 && item.claim.text.length <= 1000,
    ),
  ).toBe(true);
});
it('does not upgrade missing same-ID ORCID corroboration into a supported identity', async () => {
  const result = await runDeterministicBaseline({
    ...common(),
    provider: createOfflineResearcherProvider(
      developmentFixture({ bylineOrcid: null }),
    ),
    ledger: ledger(),
  });
  expect(result.recommendations).toEqual([]);
  expect(result.considered[0]?.identity).toBe('unverified');
});
it('applies the works provider identity conflict and evidence to the candidate', async () => {
  const fixture = developmentFixture();
  const work = fixture.authorWorks[devAuthorId]![0] as {
    authorships: { author: { orcid: string } }[];
  };
  work.authorships[0]!.author.orcid = devOtherOrcid;
  const { result } = await adaptive(createOfflineResearcherProvider(fixture));
  expect(result).toMatchObject({
    status: 'escalated',
    reason: 'CONFLICTING_EVIDENCE',
  });
  expect(result.recommendations).toEqual([]);
  expect(
    result.evidence.some(
      (item) =>
        item.kind === 'identity_assessment' &&
        item.claim.text.includes('conflicting'),
    ),
  ).toBe(true);
});
it('preserves provider ambiguity even after profile and work inspection', async () => {
  const fixture = developmentFixture();
  const discovery = fixture.discoveryWorks[0] as {
    authorships: { author: Record<string, unknown> }[];
  };
  discovery.authorships.push({
    author: {
      id: 'https://openalex.org/A702',
      display_name: 'Synthetic Dana Field',
      orcid: devOtherOrcid,
    },
  });
  const result = await runDeterministicBaseline({
    ...common(),
    provider: createOfflineResearcherProvider(fixture),
    ledger: ledger(),
  });
  expect(result.recommendations).toEqual([]);
  expect(
    result.considered.find((item) => item.researcherId === devAuthorId)
      ?.identity,
  ).toBe('ambiguous');
});
it.each([{ years: [2010] }, { years: [] }])(
  'keeps newly retrieved affiliation years %j separate from recency',
  async ({ years }) => {
    const result = await runDeterministicBaseline({
      ...common(),
      provider: createOfflineResearcherProvider(
        developmentFixture({ years, date: null }),
      ),
      ledger: ledger(),
    });
    const affiliation = result.evidence.find((item) =>
      item.claim.text.includes('Development Lab'),
    );
    expect(affiliation?.sourceDate).toBeUndefined();
    if (years.length)
      expect(result).toMatchObject({
        status: 'escalated',
        reason: 'STALE_EVIDENCE',
      });
    else
      expect(result.recommendations[0]?.uncertainty).toContain('unknown_dates');
  },
);
it('maps a provider-local request budget error to terminal failure without a central refusal', async () => {
  const provider = createOfflineResearcherProvider(developmentFixture());
  provider.searchAuthors = async () => {
    throw new ResearcherBudgetError();
  };
  const l = ledger();
  const result = await runDeterministicBaseline({
    ...common(),
    provider,
    ledger: l,
  });
  expect(l.snapshot().firstRefusal).toBeNull();
  expect(result).toMatchObject({
    status: 'budget_exhausted',
    errorCode: 'BUDGET_EXHAUSTED',
  });
});
it('rejects provider attempt reports that disagree with the shared per-request gate', async () => {
  const provider = createOfflineResearcherProvider(developmentFixture());
  const search = provider.searchAuthors;
  provider.searchAuthors = async (...args) => {
    const result = await search(...args);
    return { ...result, attempts: { ...result.attempts, http: 0 } };
  };
  const result = await runDeterministicBaseline({
    ...common(),
    provider,
    ledger: ledger(),
  });
  expect(result).toMatchObject({
    status: 'failed',
    errorCode: 'OUTPUT_INVALID',
  });
  expect(result.usage.http.attempts).toBe(1);
});
