import { expect, it } from 'vitest';
import { createBudgetLedger } from '../../src/workflows/collaborator-scout/budget.js';
import {
  buildScoutUsage,
  scoutUsageSchema,
} from '../../src/observability/scout-usage.js';
import { parseOperatorPricing } from '../../src/scout/pricing.js';
import {
  feedbackSchema,
  presentationSchema,
  hashRecord,
  storedStepSchema,
} from '../../src/scout/contracts.js';
import { loadConfig } from '../../src/security/config.js';
import { createPlatform } from '../../src/platform.js';
import { createProjectService } from '../../src/domain/project-profile/service.js';
import { context, memoryRepository, profile } from '../helpers/platform.js';

it('accepts all references from a three-candidate finish without dropping audit evidence', () => {
  const step = {
    schemaVersion: 1,
    sequence: 7,
    parentSequence: 6,
    recordedAt: '2026-10-24T09:00:00.000Z',
    action: 'finish',
    outcome: 'ok',
    evidenceIds: Array.from({ length: 60 }, (_, i) => `E-${i + 1}`),
    httpAttempts: 0,
    modelAttempts: 1,
    durationMs: 1,
    selectionPropensity: null,
    selectionPolicy: null,
  };
  expect(storedStepSchema.safeParse(step).success).toBe(true);
  expect(
    storedStepSchema.safeParse({
      ...step,
      evidenceIds: [...step.evidenceIds, 'E-61'],
    }).success,
  ).toBe(false);
});

const rates = {
  version: 'fixture-v1',
  sha256: 'a'.repeat(64),
  requestUsdUpperBound: 0.001,
  model: {
    modelId: 'example-model',
    inputUsdPerMillionTokens: 1,
    outputUsdPerMillionTokens: 2,
  },
};
const fixturePricing = {
  schemaVersion: 1,
  version: 'fixture-v1',
  recordedAt: '2026-10-01T00:00:00.000Z',
  currency: 'USD',
  rates: [
    {
      provider: 'pretrained',
      modelId: 'example-model',
      sourceUrl: 'https://example.invalid/operator-pricing',
      effectiveAt: '2026-10-01T00:00:00.000Z',
      verifiedAt: '2026-10-01T00:00:00.000Z',
      inputTokenBound: 'utf8-bytes-plus-128@1',
      inputUsdPerMillionTokens: 1,
      outputUsdPerMillionTokens: 2,
    },
    {
      provider: 'openalex',
      sourceUrl: 'https://example.invalid/http-pricing',
      effectiveAt: '2026-10-01T00:00:00.000Z',
      verifiedAt: '2026-10-01T00:00:00.000Z',
      requestUsdUpperBound: 0.001,
    },
  ],
};
it('preserves unknown live cost, measured model tokens, separate estimated cost and multi-provider subtotals', () => {
  const ledger = createBudgetLedger({
    now: () => 0,
    deadlineAtMs: 60000,
    httpProvider: 'openalex',
    modelProvider: 'pretrained',
    meteredHttp: true,
    rates,
  });
  const http = ledger.reserveHttp(),
    model = ledger.reserveModel({
      inputTokensUpperBound: 100,
      maxOutputTokens: 20,
      paid: true,
    });
  if (!http.ok || !model.ok) throw new Error('fixture reserve failed');
  ledger.settleHttp(http.ticket, { outcome: 'failure' });
  ledger.settleModel(model.ticket, {
    outcome: 'success',
    inputTokens: 50,
    outputTokens: 10,
  });
  const s = ledger.snapshot(),
    usage = buildScoutUsage(
      ledger.observations(),
      { version: s.ratesVersion, sha256: s.ratesSha256 },
      {
        tokens: s.tokens.unknownReserved,
        costUsd: s.spendMicroUsd.unknownReserved / 1000000,
      },
    );
  expect(usage.totals.inputTokens).toMatchObject({
    value: 50,
    provenance: 'measured',
  });
  expect(usage.totals.costUsd).toMatchObject({
    knownValue: 0.00007,
    unknownCount: 1,
    provenance: 'unknown',
  });
  expect(usage.totals.costUsd.value).toBeUndefined();
  expect(usage.providers.map((p) => p.provider)).toEqual([
    'openalex',
    'pretrained',
  ]);
  expect(usage.providers[1]?.costUsd.provenance).toBe('estimated');
  expect(usage.reservedBudget.costUsd).toBe(0.001);
  expect(
    scoutUsageSchema.safeParse({
      ...usage,
      totals: {
        ...usage.totals,
        costUsd: { ...usage.totals.costUsd, value: 0.00007 },
      },
    }).success,
  ).toBe(false);
});
it('retains failed/retried reservations and rejects fabricated replay measurements or missing pricing attribution', () => {
  const ledger = createBudgetLedger({
    now: () => 0,
    deadlineAtMs: 60000,
    modelProvider: 'pretrained',
    rates,
  });
  const first = ledger.reserveModel({
    inputTokensUpperBound: 100,
    maxOutputTokens: 20,
    paid: true,
  });
  if (!first.ok) throw new Error();
  ledger.settleModel(first.ticket, { outcome: 'failure' });
  const second = ledger.reserveModel({
    inputTokensUpperBound: 100,
    maxOutputTokens: 20,
    paid: true,
    retry: true,
  });
  if (!second.ok) throw new Error();
  ledger.settleModel(second.ticket, {
    outcome: 'success',
    inputTokens: 50,
    outputTokens: 10,
  });
  const s = ledger.snapshot(),
    usage = buildScoutUsage(
      ledger.observations(),
      { version: s.ratesVersion, sha256: s.ratesSha256 },
      {
        tokens: s.tokens.unknownReserved,
        costUsd: s.spendMicroUsd.unknownReserved / 1000000,
      },
    );
  expect(usage.retries).toBe(1);
  expect(usage.totals.inputTokens.value).toBeUndefined();
  expect(usage.reservedBudget.tokens).toBe(120);
  expect(
    scoutUsageSchema.safeParse({ ...usage, pricingVersion: null }).success,
  ).toBe(false);
  expect(
    scoutUsageSchema.safeParse({
      ...usage,
      attempts: usage.attempts.map((a) => ({
        ...a,
        provider: 'offline_replay',
      })),
    }).success,
  ).toBe(false);
});
it('requires unique applicable explicitly verified operator rates and retains the canonical manifest hash', () => {
  const parsed = parseOperatorPricing(fixturePricing, 'example-model');
  expect(parsed.model?.modelId).toBe('example-model');
  expect(parsed.sha256).toBe(hashRecord(fixturePricing));
  expect(() =>
    parseOperatorPricing(
      {
        ...fixturePricing,
        rates: [...fixturePricing.rates, fixturePricing.rates[0]],
      },
      'example-model',
    ),
  ).toThrow();
  expect(() =>
    parseOperatorPricing(
      {
        ...fixturePricing,
        rates: fixturePricing.rates.map((r) => ({
          ...r,
          verifiedAt: '2999-01-01T00:00:00.000Z',
        })),
      },
      'example-model',
    ),
  ).toThrow();
  expect(() => parseOperatorPricing(fixturePricing, 'unknown-model')).toThrow();
  expect(() =>
    parseOperatorPricing(
      { ...fixturePricing, currency: 'EUR' },
      'example-model',
    ),
  ).toThrow();
  const missing = {
    ...fixturePricing,
    rates: [{ ...fixturePricing.rates[0] }],
  };
  delete (missing.rates[0] as Record<string, unknown>).verifiedAt;
  expect(() => parseOperatorPricing(missing, 'example-model')).toThrow();
});
it('uses stable canonical content hashes and rejects invented acknowledgements or malformed feedback', () => {
  expect(hashRecord({ b: 2, a: 1 })).toBe(hashRecord({ a: 1, b: 2 }));
  const base = {
    projectId: '20000000-0000-4000-8000-000000000001',
    runId: '20000000-0000-4000-8000-000000000002',
    eventId: '20000000-0000-4000-8000-000000000003',
    expectedProjectVersion: 1,
  };
  expect(
    presentationSchema.safeParse({
      ...base,
      recommendationIds: ['R-1'],
      contentHash: 'a'.repeat(64),
      acknowledged: false,
      provenance: 'human_acknowledged',
    }).success,
  ).toBe(false);
  const feedback = {
    ...base,
    exposureId: base.eventId,
    recommendationId: 'R-1',
    kind: 'preference',
    otherRecommendationId: 'R-2',
    rubricVersion: 'v1',
    provenance: 'synthetic_fixture',
  };
  expect(feedbackSchema.safeParse(feedback).success).toBe(true);
  expect(
    feedbackSchema.safeParse({ ...feedback, otherRecommendationId: 'R-1' })
      .success,
  ).toBe(false);
  expect(feedbackSchema.safeParse({ ...feedback, rating: 4 }).success).toBe(
    false,
  );
});
it('keeps Scout timeout configuration separate from legacy operation limits and clips inherited absolute deadlines', async () => {
  const config = loadConfig({
    DATABASE_URL: 'postgresql://synthetic:synthetic@localhost/synthetic',
  });
  expect(config.OPERATION_TIMEOUT_MS).toBe(10000);
  expect(config.SCOUT_TIMEOUT_MS).toBe(60000);
  expect(() =>
    loadConfig({
      DATABASE_URL: 'postgresql://synthetic:synthetic@localhost/synthetic',
      SCOUT_TIMEOUT_MS: '120001',
    }),
  ).toThrow();
  const projects = createProjectService(memoryRepository()),
    project = await projects.create(context(), profile),
    deadlineAt = Date.now() + 30;
  let observed = 0;
  const platform = createPlatform(projects, {
    metrics: { record() {} },
    timeoutMs: 10000,
    workflowTimeoutMs: { scout: 100 },
    workflows: {
      scout: async (ctx) => {
        observed = ctx.deadlineAt!;
        return new Promise(() => {});
      },
    },
  });
  await expect(
    platform.run({ ...context(), deadlineAt }, 'scout', {
      projectId: project.id,
      expectedProjectVersion: 1,
      mode: 'offline',
      strategy: 'deterministic',
    }),
  ).rejects.toMatchObject({ code: 'OPERATION_TIMEOUT' });
  expect(observed).toBe(deadlineAt);
});
