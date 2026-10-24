import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import {
  loadLab,
  scoreLab,
  LAB_ROOT,
  sha256,
  assertLabIsolation,
} from '../../evals/benchmarks/rai-lab/benchmark.js';
import {
  createLabStrategy,
  replayFor,
  type LabDecision,
} from '../../evals/benchmarks/rai-lab/strategy.js';
import { runLab } from '../../evals/runners/scout.js';
import { evaluate } from '../../evals/runners/evaluate.js';
import { createRunContext } from '../../src/observability/context.js';
import { ApplicationError } from '../../src/domain/errors.js';
import { createBudgetLedger } from '../../src/workflows/collaborator-scout/budget.js';
import {
  SCOUT_PROMPT_SHA256,
  SCOUT_PROMPT_VERSION,
} from '../../src/workflows/collaborator-scout/observation.js';
import type { ScoutRunResult } from '../../src/workflows/collaborator-scout/baseline.js';
import { parseAction } from '../../src/workflows/collaborator-scout/actions.js';
const context = () => ({
  ...createRunContext('rai-lab-test'),
  signal: new AbortController().signal,
});

it('checks committed development hashes, twelve isolated families and coverage without reading final labels', async () => {
  const d = await loadLab('development');
  expect(d.inputs).toHaveLength(8);
  expect(d.manifest.splits.filter((s) => s.split === 'held-out')).toHaveLength(
    4,
  );
  expect(new Set(d.manifest.splits.map((s) => s.family)).size).toBe(12);
  expect(new Set(d.inputs.map((i) => i.project.id)).size).toBe(8);
  const authors = d.inputs.flatMap((i) => Object.keys(i.fixture.authors));
  expect(new Set(authors).size).toBe(authors.length);
  expect(() => assertLabIsolation(d.inputs)).not.toThrow();
  expect(() =>
    assertLabIsolation([d.inputs[0]!, { ...d.inputs[0]!, id: 'd2' }]),
  ).toThrow('LAB_FAMILY_LEAKAGE');
  expect(d.manifest.splits.map((s) => s.category)).toEqual(
    expect.arrayContaining([
      'wrong_identity',
      'same_name',
      'merely_similar',
      'missing_evidence',
      'outdated',
      'prior_correspondence',
      'irrelevant_highly_cited',
      'failure_recovery',
      'abstention',
    ]),
  );
  for (const pin of d.manifest.files.filter((f) =>
    f.path.startsWith('development'),
  ))
    expect(sha256(await readFile(new URL(pin.path, LAB_ROOT), 'utf8'))).toBe(
      pin.sha256,
    );
});

it('retains all 24 development slots, typed negative baselines and synthetic recovery', async () => {
  const report = await runLab({ split: 'development', mode: 'replay' });
  expect(report.realModelComparisons).toBe('unmeasured');
  expect(report.reports.map((r) => r.summary.recorded)).toEqual([8, 8, 8]);
  expect(report.reports.map((r) => r.summary.taskSuccesses)).toEqual([7, 7, 8]);
  for (const arm of report.reports) {
    for (const c of arm.cases) {
      expect(c.telemetryErrorCode).toBeNull();
      expect(c.accounting.networkRequests).toBe(0);
      expect(
        c.scoutUsage!.httpAttempts + c.scoutUsage!.modelAttempts,
      ).toBeLessThanOrEqual(18);
      expect(c.metrics.factualErrors).toBe(0);
      expect(c.toolCalls.length).toBeGreaterThan(0);
    }
    expect(arm.cases.find((c) => c.caseId === 'd8')!.taskSuccess).toBe(
      arm.strategy === 'scout-adaptive',
    );
  }
  const failure = report.reports[1]!.cases.find((c) => c.caseId === 'd8')!;
  expect(failure.errorCode).toBe('PROVIDER_UNAVAILABLE');
  expect(failure.scoutUsage!.httpAttempts).toBe(1);
  expect(failure.scoutUsage!.modelAttempts).toBe(0);
  expect(
    report.reports[2]!.cases.find((c) => c.caseId === 'd8')!.modelActions[1],
  ).toBe('search_authors');
});

it('replays repeatably on fresh ledgers with no closest-match or final-case fallback', async () => {
  const { inputs, labels } = await loadLab('development'),
    input = inputs[0]!;
  const run = async () => {
    const { strategy } = createLabStrategy({
      arm: 'adaptive',
      mode: 'replay',
      asOf: '2026-10-24',
    });
    return (await strategy.decide(input, context())).value.run!;
  };
  const a = await run(),
    b = await run();
  expect(a.recommendations).toEqual(b.recommendations);
  expect(scoreLab(a, labels[0]!)).toEqual(scoreLab(b, labels[0]!));
  await expect(
    replayFor({ ...input, id: 'h1' }, 'adaptive'),
  ).rejects.toMatchObject({ code: 'OUTPUT_INVALID' });
  const model = await replayFor(input, 'adaptive');
  await expect(
    model.decide(
      { signal: context().signal },
      {
        schemaVersion: 1,
        step: 0,
        need: { keywords: [], methods: [], aims: [] },
        window: { start: '2021-10-24', end: '2026-10-24' },
        budget: {
          httpLeft: 10,
          modelLeft: 8,
          tokensLeft: 8000,
          inspectedLeft: 3,
        },
        authors: [],
        inspected: [],
        evidence: [],
        history: [],
      },
      createBudgetLedger({ now: Date.now, deadlineAtMs: Date.now() + 60000 }),
    ),
  ).rejects.toMatchObject({ code: 'OUTPUT_INVALID' });
});

it('scores complete outcomes, support and fit separately; successful calls and missing feedback earn nothing', async () => {
  const { inputs, labels } = await loadLab('development');
  const { strategy } = createLabStrategy({
    arm: 'deterministic',
    mode: 'offline',
    asOf: '2026-10-24',
  });
  const run = (await strategy.decide(inputs[0]!, context())).value.run!;
  expect(scoreLab(run, labels[0]!).taskSuccess).toBe(true);
  expect(scoreLab(undefined, labels[0]!).taskSuccess).toBe(false);
  expect(
    scoreLab({ ...run, status: 'failed', recommendations: [] }, labels[0]!)
      .taskSuccess,
  ).toBe(false);
  const unbacked = { ...run, evidence: [] };
  expect(scoreLab(unbacked, labels[0]!)).toMatchObject({
    taskSuccess: false,
    sourceSupport: 0,
  });
  const overstated = {
    ...run,
    recommendations: run.recommendations.map((r) => ({
      ...r,
      fit: { ...r.fit, class: 'similar' as const },
    })),
  };
  expect(scoreLab(overstated, labels[0]!).factualErrors).toBeGreaterThan(0);
  const empty: ScoutRunResult = {
    ...run,
    status: 'abstained',
    stopReason: 'insufficient_evidence',
    recommendations: [],
  };
  expect(scoreLab(empty, labels[4]!)).toMatchObject({
    taskSuccess: true,
    identityPrecision: null,
    ndcg: null,
  });
  expect(
    scoreLab({ ...empty, stopReason: 'adequate_support' }, labels[4]!)
      .taskSuccess,
  ).toBe(false);
});

it('keeps every unavailable-model repetition and unknown usage without invoking live AI', async () => {
  const { inputs, labels } = await loadLab('development');
  const { strategy } = createLabStrategy({
    arm: 'adaptive',
    mode: 'real',
    asOf: '2026-10-24',
    modelFactory: () => {
      throw new ApplicationError('PROVIDER_UNAVAILABLE');
    },
  });
  const results = await evaluate(
    strategy,
    [
      {
        id: inputs[0]!.id,
        split: 'development',
        provenance: 'synthetic',
        input: inputs[0]!,
        expected: { label: labels[0]! } satisfies LabDecision,
      },
    ],
    context(),
    () => false,
    { repetitions: 3 },
  );
  expect(results).toHaveLength(3);
  for (const r of results) {
    expect(r.errorCode).toBe('PROVIDER_UNAVAILABLE');
    expect(r.passed).toBe(false);
    expect(r.costUsd).toBeUndefined();
    expect(r.accounting.networkRequests).toBeNull();
  }
  await expect(runLab({ split: 'held-out', mode: 'replay' })).rejects.toThrow(
    'HELD_OUT_REPLAY_FORBIDDEN',
  );
  await expect(runLab({ split: 'development', mode: 'real' })).rejects.toThrow(
    'EXPLICIT_MODEL_REVISION_AND_PRICING_REQUIRED',
  );
});

it('single-pass cannot introduce an uninspected identity or request additional retrieval', async () => {
  const { inputs } = await loadLab('development');
  for (const action of [
    {
      action: 'inspect_author',
      authorId: 'https://openalex.org/A99999',
      rationale: 'Forbidden extra retrieval',
    },
    {
      action: 'finish',
      recommendations: [
        { authorId: 'https://openalex.org/A99999', evidenceIds: ['E-1'] },
      ],
      rationale: 'Unsupported identity',
    },
  ] as const) {
    const { strategy } = createLabStrategy({
      arm: 'single-pass',
      mode: 'replay',
      asOf: '2026-10-24',
      modelFactory: () => ({
        id: 'synthetic-model',
        version: '1',
        promptVersion: SCOUT_PROMPT_VERSION,
        promptSha256: SCOUT_PROMPT_SHA256,
        async decide() {
          return {
            action: parseAction(action),
            usage: {
              provider: 'offline_replay',
              retries: 0,
              provenance: 'synthetic',
            },
          };
        },
      }),
    });
    const output = (await strategy.decide(inputs[0]!, context())).value.run!;
    expect(output.status).toBe('failed');
    expect(output.recommendations).toEqual([]);
    expect(output.errorCode).toBe('OUTPUT_INVALID');
  }
});

it('rejects identity-only model citations under the same work-or-fit evidence guard as adaptive Scout', async () => {
  const { inputs } = await loadLab('development');
  const { strategy } = createLabStrategy({
    arm: 'single-pass',
    mode: 'replay',
    asOf: '2026-10-24',
    modelFactory: () => ({
      id: 'synthetic-identity-only',
      version: '1',
      promptVersion: SCOUT_PROMPT_VERSION,
      promptSha256: SCOUT_PROMPT_SHA256,
      async decide(_ctx, observation, budget) {
        const candidate = observation.inspected.find(
          (c) => c.fit === 'complementary',
        )!;
        const identity = observation.evidence.find(
          (e) =>
            e.kind === 'identity_assessment' &&
            candidate.evidence.includes(e.id),
        )!;
        const ticket = budget.reserveModel({
          inputTokensUpperBound: 100,
          maxOutputTokens: 20,
          paid: false,
        });
        if (!ticket.ok) throw new Error('Fixture budget refused');
        budget.settleModel(
          ticket.ticket,
          { outcome: 'success', inputTokens: 100, outputTokens: 20 },
          'synthetic',
        );
        return {
          action: parseAction({
            action: 'finish',
            recommendations: [
              { authorId: candidate.id, evidenceIds: [identity.id] },
            ],
            rationale: 'Identity alone does not support scientific fit',
          }),
          usage: {
            provider: 'offline_replay',
            retries: 0,
            provenance: 'synthetic',
            inputTokens: 100,
            outputTokens: 20,
          },
        };
      },
    }),
  });
  const run = (await strategy.decide(inputs[0]!, context())).value.run!;
  expect(run).toMatchObject({
    status: 'failed',
    errorCode: 'OUTPUT_INVALID',
    recommendations: [],
  });
});
