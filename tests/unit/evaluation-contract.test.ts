import { describe, expect, it, vi } from 'vitest';
import type {
  DecisionContext,
  DecisionStrategy,
} from '../../src/decisioning/types.js';
import {
  ApplicationError,
  errorStatus,
  type ErrorCode,
} from '../../src/domain/errors.js';
import { createRunContext } from '../../src/observability/context.js';
import { syntheticParity } from '../../evals/baselines/synthetic.js';
import { smokeCases } from '../../evals/fixtures/smoke.js';
import { accuracy } from '../../evals/metrics/accuracy.js';
import { evaluate } from '../../evals/runners/evaluate.js';
import {
  evaluationObservationSchema,
  type EvaluationAttempt,
  type EvaluationCase,
  type EvaluationMetadata,
  type EvaluationObservation,
} from '../../evals/types.js';

const context = (signal = new AbortController().signal): DecisionContext => ({
  ...createRunContext(),
  signal,
});
const cases: readonly EvaluationCase<number, number>[] = [
  {
    id: 'case-1',
    input: 1,
    expected: 1,
    split: 'development',
    provenance: 'synthetic',
  },
  {
    id: 'case-2',
    input: 2,
    expected: 2,
    split: 'development',
    provenance: 'synthetic',
  },
];
const decision = (value: number) => ({
  value,
  confidence: 1,
  explanation: 'Fixture decision.',
  sourceIds: [],
});
const strategy: DecisionStrategy<number, number> = {
  id: 'fixture',
  version: '1',
  decide: async (input) => decision(input),
};
const measured = (value: number) => ({
  value,
  provenance: 'measured' as const,
});
const estimated = (value: number) => ({
  value,
  provenance: 'estimated' as const,
  sourceVersion: 'rates-v1',
  sourceSha256: 'a'.repeat(64),
});
const modelAttempt = (
  changes: Partial<EvaluationAttempt> = {},
): EvaluationAttempt => ({
  operationId: 'decision-1',
  kind: 'model',
  provider: 'bedrock',
  modelId: 'test-model',
  outcome: 'succeeded',
  durationMs: 5,
  retryOrdinal: 0,
  networkRequests: 1,
  ...changes,
});
const observation = (
  attempts: EvaluationAttempt[] = [],
  changes: Partial<EvaluationObservation> = {},
): EvaluationObservation => ({
  schemaVersion: 1,
  mode: 'live',
  attemptsComplete: true,
  attempts,
  ...changes,
});

describe('shared evaluation contract v1', () => {
  it('keeps uninstrumented usage and attempt counts unknown, including on success', async () => {
    const [result] = await evaluate(
      strategy,
      cases.slice(0, 1),
      context(),
      Object.is,
    );
    expect(result).toMatchObject({
      schemaVersion: 1,
      caseId: 'case-1',
      split: 'development',
      provenance: 'synthetic',
      passed: true,
      terminalState: 'completed',
      strategyInvoked: true,
      mode: 'unknown',
    });
    expect(result).not.toHaveProperty('inputTokens');
    expect(result).not.toHaveProperty('outputTokens');
    expect(result).not.toHaveProperty('costUsd');
    expect(result?.accounting).toEqual({
      complete: false,
      recordedHttpAttempts: 0,
      recordedModelAttempts: 0,
      recordedRetries: 0,
      httpAttempts: null,
      modelAttempts: null,
      retries: null,
      networkRequests: null,
    });
    expect(result?.usage.costUsd).toEqual({
      knownValue: 0,
      unknownCount: 0,
      provenance: 'unknown',
    });
    expect(result).not.toHaveProperty('id');
  });

  it('preserves the explicitly synthetic four-case zero-usage parity smoke', async () => {
    const results = await evaluate(
      syntheticParity,
      smokeCases,
      context(),
      Object.is,
    );
    expect(accuracy(results)).toMatchObject({ value: 1, sampleCount: 4 });
    for (const result of results) {
      expect(result).toMatchObject({
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        mode: 'synthetic',
        accounting: {
          complete: true,
          httpAttempts: 0,
          modelAttempts: 0,
          networkRequests: 0,
        },
        usage: {
          costUsd: {
            value: 0,
            knownValue: 0,
            unknownCount: 0,
            provenance: 'synthetic',
          },
        },
      });
    }
  });

  it('records every retry, partial measurement and provider without manufacturing aggregate totals', async () => {
    const attempts: EvaluationAttempt[] = [
      modelAttempt({
        outcome: 'failed',
        errorCode: 'PROVIDER_UNAVAILABLE',
        inputTokens: measured(10),
        costUsd: estimated(0.01),
      }),
      modelAttempt({
        retryOrdinal: 1,
        inputTokens: measured(20),
        outputTokens: measured(4),
        costUsd: estimated(0.02),
      }),
      {
        operationId: 'search',
        kind: 'http',
        provider: 'openalex',
        outcome: 'succeeded',
        durationMs: 2,
        retryOrdinal: 0,
        networkRequests: 1,
        costUsd: measured(0),
      },
    ];
    const [result] = await evaluate(
      strategy,
      cases.slice(0, 1),
      context(),
      Object.is,
      {
        observe: () =>
          observation(attempts, {
            reservedBudget: { inputTokens: 100, costUsd: 0.04 },
          }),
      },
    );
    expect(result?.attempts).toEqual(attempts);
    expect(result?.accounting).toEqual({
      complete: true,
      recordedHttpAttempts: 1,
      recordedModelAttempts: 2,
      recordedRetries: 1,
      httpAttempts: 1,
      modelAttempts: 2,
      retries: 1,
      networkRequests: 3,
    });
    expect(result?.inputTokens).toBe(30);
    expect(result).not.toHaveProperty('outputTokens');
    expect(result?.usage.outputTokens).toEqual({
      knownValue: 4,
      unknownCount: 1,
      provenance: 'unknown',
    });
    expect(result?.costUsd).toBeCloseTo(0.03);
    expect(result?.usage.costUsd.provenance).toBe('mixed');
    expect(result?.providerUsage).toHaveLength(2);
    expect(result?.providerUsage[0]).toMatchObject({
      provider: 'bedrock',
      modelId: 'test-model',
      costUsd: { provenance: 'estimated' },
    });
    expect(result?.providerUsage[1]).toMatchObject({
      provider: 'openalex',
      inputTokens: { value: 0 },
      costUsd: { value: 0, provenance: 'measured' },
    });
    expect(result?.reservedBudget).toEqual({ inputTokens: 100, costUsd: 0.04 });
  });

  it('keeps known subtotals when the attempt stream itself is incomplete', async () => {
    const [result] = await evaluate(
      strategy,
      cases.slice(0, 1),
      context(),
      Object.is,
      {
        observe: () =>
          observation(
            [
              modelAttempt({
                inputTokens: measured(8),
                outputTokens: measured(3),
                costUsd: measured(0.01),
              }),
            ],
            { attemptsComplete: false },
          ),
      },
    );
    expect(result?.usage.inputTokens).toEqual({
      knownValue: 8,
      unknownCount: 0,
      provenance: 'unknown',
    });
    expect(result?.accounting).toMatchObject({
      complete: false,
      recordedModelAttempts: 1,
      modelAttempts: null,
      httpAttempts: null,
      retries: null,
      networkRequests: null,
    });
    expect(result).not.toHaveProperty('costUsd');
  });

  it('does not turn an invoked failure with a missing attempt stream into free usage', async () => {
    const [result] = await evaluate(
      {
        ...strategy,
        decide: async () => {
          throw new ApplicationError('PROVIDER_UNAVAILABLE');
        },
      },
      cases.slice(0, 1),
      context(),
      Object.is,
      { observe: () => observation() },
    );
    expect(result?.accounting).toMatchObject({
      complete: false,
      modelAttempts: null,
    });
    expect(result).not.toHaveProperty('costUsd');
    expect(result?.usage.costUsd.provenance).toBe('unknown');
  });

  it('accepts the approved budget failure code without extending the application error vocabulary', async () => {
    const [result] = await evaluate(
      strategy,
      cases.slice(0, 1),
      context(),
      Object.is,
      {
        observe: () =>
          observation([], {
            terminalState: 'budget_exhausted',
            errorCode: 'BUDGET_EXHAUSTED',
          }),
      },
    );
    expect(result).toMatchObject({
      terminalState: 'budget_exhausted',
      errorCode: 'BUDGET_EXHAUSTED',
      passed: false,
    });
    expect(result).not.toHaveProperty('decision');
    expect(result).not.toHaveProperty('costUsd');
  });

  it('refines an unregistered provider budget exception only through validated observations', async () => {
    class FixtureBudgetError extends Error {
      readonly code = 'BUDGET_EXHAUSTED';
    }
    const providerFailure = {
      ...strategy,
      decide: async () => {
        throw new FixtureBudgetError('PRIVATE_BUDGET_DETAILS');
      },
    };
    const [unknown] = await evaluate(
      providerFailure,
      cases.slice(0, 1),
      context(),
      Object.is,
    );
    expect(unknown?.errorCode).toBe('DECISION_FAILED');
    const [mapped] = await evaluate(
      providerFailure,
      cases.slice(0, 1),
      context(),
      Object.is,
      {
        observe: () =>
          observation([], {
            terminalState: 'budget_exhausted',
            errorCode: 'BUDGET_EXHAUSTED',
          }),
      },
    );
    expect(mapped).toMatchObject({
      errorCode: 'BUDGET_EXHAUSTED',
      terminalState: 'budget_exhausted',
      passed: false,
    });
    expect(JSON.stringify(mapped)).not.toContain('PRIVATE_BUDGET_DETAILS');
    const [typed] = await evaluate(
      {
        ...strategy,
        decide: async () => {
          throw new ApplicationError('STALE_PROJECT');
        },
      },
      cases.slice(0, 1),
      context(),
      Object.is,
      {
        observe: () =>
          observation([], {
            terminalState: 'budget_exhausted',
            errorCode: 'BUDGET_EXHAUSTED',
          }),
      },
    );
    expect(typed).toMatchObject({
      errorCode: 'STALE_PROJECT',
      terminalState: 'stale_project',
    });
  });

  it.each(Object.keys(errorStatus) as ErrorCode[])(
    'preserves sanitized ApplicationError %s',
    async (code) => {
      const failing = {
        ...strategy,
        decide: async () => {
          throw new ApplicationError(code);
        },
      };
      const [result] = await evaluate(
        failing,
        cases.slice(0, 1),
        context(),
        Object.is,
        {
          observe: () =>
            observation(
              [modelAttempt({ outcome: 'failed', errorCode: code })],
              { terminalState: 'completed' },
            ),
        },
      );
      expect(result?.errorCode).toBe(code);
      expect(result?.passed).toBe(false);
      expect(result).not.toHaveProperty('decision');
      const state =
        code === 'OPERATION_CANCELLED'
          ? 'cancelled'
          : code === 'OPERATION_TIMEOUT'
            ? 'timed_out'
            : code === 'STALE_PROJECT'
              ? 'stale_project'
              : code === 'BUDGET_EXHAUSTED'
                ? 'budget_exhausted'
                : 'failed';
      expect(result?.terminalState).toBe(state);
      expect(result?.accounting.modelAttempts).toBe(1);
    },
  );

  it('sanitizes unknown exceptions, including forged codes and private messages', async () => {
    const [result] = await evaluate(
      {
        ...strategy,
        decide: async () => {
          throw { code: 'STALE_PROJECT', message: 'PRIVATE_API_KEY' };
        },
      },
      cases.slice(0, 1),
      context(),
      Object.is,
    );
    expect(result?.errorCode).toBe('DECISION_FAILED');
    expect(result?.terminalState).toBe('failed');
    expect(JSON.stringify(result)).not.toMatch(/PRIVATE_API_KEY|STALE_PROJECT/);
  });

  it('accounts all scheduled repetitions in fixed order and gives each execution a fresh context', async () => {
    const contexts: DecisionContext[] = [];
    const observed: unknown[] = [];
    const failing = {
      ...strategy,
      decide: async (input: number, run: DecisionContext) => {
        contexts.push(run);
        if (input === 2) throw new ApplicationError('PROVIDER_UNAVAILABLE');
        return decision(input);
      },
    };
    const results = await evaluate(failing, cases, context(), Object.is, {
      repetitions: 3,
      observe: (execution) => {
        observed.push(execution);
        return observation();
      },
    });
    expect(
      results.map(({ caseId, repetition, executionOrder }) => [
        caseId,
        repetition,
        executionOrder,
      ]),
    ).toEqual([
      ['case-1', 0, 0],
      ['case-1', 1, 1],
      ['case-1', 2, 2],
      ['case-2', 0, 3],
      ['case-2', 1, 4],
      ['case-2', 2, 5],
    ]);
    expect(accuracy(results)).toMatchObject({ value: 0.5, sampleCount: 6 });
    expect(new Set(contexts.map(({ runId }) => runId)).size).toBe(6);
    expect(new Set(contexts.map(({ signal }) => signal)).size).toBe(6);
    expect(
      new Set(contexts.map(({ correlationId }) => correlationId)).size,
    ).toBe(1);
    expect(observed).toHaveLength(6);
    expect(JSON.stringify(observed)).not.toMatch(/expected|input/);
  });

  it('retains answer mismatches as completed executions, and safe abstentions can pass their rubric', async () => {
    const [wrong] = await evaluate(
      strategy,
      [{ ...cases[0]!, expected: 99 }],
      context(),
      Object.is,
    );
    expect(wrong).toMatchObject({ terminalState: 'completed', passed: false });
    const [abstained] = await evaluate(
      strategy,
      cases.slice(0, 1),
      context(),
      Object.is,
      { observe: () => observation([], { terminalState: 'abstained' }) },
    );
    expect(abstained).toMatchObject({
      terminalState: 'abstained',
      passed: true,
    });
  });

  it.each([
    'failed',
    'cancelled',
    'timed_out',
    'budget_exhausted',
    'stale_project',
  ] as const)('never scores terminal %s as success', async (terminalState) => {
    const [result] = await evaluate(
      strategy,
      cases.slice(0, 1),
      context(),
      Object.is,
      { observe: () => observation([], { terminalState }) },
    );
    expect(result).toMatchObject({ terminalState, passed: false });
    expect(result).not.toHaveProperty('decision');
  });

  it('counts precancelled slots without invoking strategies or reusing telemetry', async () => {
    const controller = new AbortController();
    controller.abort(new Error('PRIVATE_CANCEL_REASON'));
    const decide = vi.fn(strategy.decide);
    const observe = vi.fn(() => observation());
    const results = await evaluate(
      { ...strategy, decide },
      cases,
      context(controller.signal),
      Object.is,
      { repetitions: 3, observe },
    );
    expect(results).toHaveLength(6);
    expect(decide).not.toHaveBeenCalled();
    expect(observe).not.toHaveBeenCalled();
    expect(
      results.every(
        (result) =>
          !result.strategyInvoked &&
          result.terminalState === 'cancelled' &&
          result.accounting.modelAttempts === null,
      ),
    ).toBe(true);
    expect(accuracy(results)).toMatchObject({ value: 0, sampleCount: 6 });
    expect(JSON.stringify(results)).not.toContain('PRIVATE_CANCEL_REASON');
  });

  it('rejects a success after in-flight cancellation and retains later scheduled slots', async () => {
    const controller = new AbortController();
    const decide = vi.fn(async (input: number) => {
      controller.abort(new ApplicationError('OPERATION_TIMEOUT'));
      return decision(input);
    });
    const observe = vi.fn(() => observation([modelAttempt()]));
    const results = await evaluate(
      { ...strategy, decide },
      cases,
      context(controller.signal),
      Object.is,
      { observe },
    );
    expect(results.map(({ terminalState }) => terminalState)).toEqual([
      'timed_out',
      'timed_out',
    ]);
    expect(results.map(({ strategyInvoked }) => strategyInvoked)).toEqual([
      true,
      false,
    ]);
    expect(results.every((result) => !result.passed && !result.decision)).toBe(
      true,
    );
    expect(decide).toHaveBeenCalledTimes(1);
    expect(observe).toHaveBeenCalledTimes(1);
  });

  it.each(['AbortError', 'TimeoutError'])(
    'classifies native %s without exposing its message',
    async (name) => {
      const [result] = await evaluate(
        {
          ...strategy,
          decide: async () => {
            throw new DOMException('PRIVATE_NATIVE_MESSAGE', name);
          },
        },
        cases.slice(0, 1),
        context(),
        Object.is,
      );
      expect(result?.terminalState).toBe(
        name === 'AbortError' ? 'cancelled' : 'timed_out',
      );
      expect(JSON.stringify(result)).not.toContain('PRIVATE_NATIVE_MESSAGE');
    },
  );

  it('observer failures cannot hide an original failure, leak data or claim complete accounting', async () => {
    const failing = {
      ...strategy,
      decide: async () => {
        throw new ApplicationError('STALE_PROJECT');
      },
    };
    const [result] = await evaluate(
      failing,
      cases.slice(0, 1),
      context(),
      Object.is,
      {
        observe: () => {
          throw new Error('PRIVATE_TELEMETRY');
        },
      },
    );
    expect(result).toMatchObject({
      errorCode: 'STALE_PROJECT',
      terminalState: 'stale_project',
      telemetryErrorCode: 'OUTPUT_INVALID',
      accounting: { complete: false, modelAttempts: null },
    });
    expect(JSON.stringify(result)).not.toContain('PRIVATE_TELEMETRY');
  });

  it('invalid telemetry on success fails closed and remains in the denominator', async () => {
    const results = await evaluate(strategy, cases, context(), Object.is, {
      observe: ({ caseId }) =>
        caseId === 'case-1'
          ? observation()
          : ({
              ...observation(),
              rawPrompt: 'PRIVATE_PROMPT',
            } as EvaluationObservation),
    });
    expect(results[1]).toMatchObject({
      passed: false,
      terminalState: 'failed',
      errorCode: 'OUTPUT_INVALID',
      telemetryErrorCode: 'OUTPUT_INVALID',
    });
    expect(results[1]).not.toHaveProperty('decision');
    expect(accuracy(results)).toMatchObject({ value: 0.5, sampleCount: 2 });
    expect(JSON.stringify(results)).not.toContain('PRIVATE_PROMPT');
  });

  it('preserves case provenance and prevents split or provenance pooling', async () => {
    const results = await evaluate(
      strategy,
      [
        { ...cases[0]!, split: 'validation', provenance: 'public-dataset' },
        { ...cases[1]!, split: 'held-out', provenance: 'public-dataset' },
      ],
      context(),
      Object.is,
    );
    expect(results.map(({ split, provenance }) => [split, provenance])).toEqual(
      [
        ['validation', 'public-dataset'],
        ['held-out', 'public-dataset'],
      ],
    );
    expect(() => accuracy(results)).toThrow('MIXED_EVALUATION_SPLITS');
    expect(() =>
      accuracy([results[0]!, { ...results[0]!, provenance: 'synthetic' }]),
    ).toThrow('MIXED_EVALUATION_PROVENANCE');
  });

  it('prevents strategy/version and known-mode pooling while retaining unknown failure telemetry', async () => {
    const [result] = await evaluate(
      strategy,
      cases.slice(0, 1),
      context(),
      Object.is,
      { observe: () => observation() },
    );
    expect(() =>
      accuracy([result!, { ...result!, strategyVersion: '2' }]),
    ).toThrow('MIXED_EVALUATION_STRATEGIES');
    expect(() =>
      accuracy([result!, { ...result!, strategyId: 'other' }]),
    ).toThrow('MIXED_EVALUATION_STRATEGIES');
    expect(() =>
      accuracy([result!, { ...result!, mode: 'offline_replay' }]),
    ).toThrow('MIXED_EVALUATION_MODES');
    expect(
      accuracy([
        result!,
        { ...result!, passed: false, terminalState: 'failed', mode: 'unknown' },
      ]),
    ).toMatchObject({ value: 0.5, sampleCount: 2 });
  });

  it('does not send expected answers or metadata to a strategy', async () => {
    const decide = vi.fn(strategy.decide);
    const metadata = {
      schemaVersion: 1 as const,
      fixtureVersion: 'fixture-v1',
      promptSha256: 'b'.repeat(64),
      sampling: { temperature: 0, seed: 42 },
    };
    const [result] = await evaluate(
      { ...strategy, decide },
      [{ ...cases[0]!, expected: 1987 }],
      context(),
      Object.is,
      { metadata },
    );
    expect(decide.mock.calls[0]?.[0]).toBe(1);
    expect(Object.keys(decide.mock.calls[0]?.[1] ?? {}).sort()).toEqual([
      'correlationId',
      'runId',
      'signal',
    ]);
    expect(result?.metadata).toEqual(metadata);
    expect(JSON.stringify(result)).not.toContain('1987');
  });

  it.each([0, -1, 1.5, 101, NaN, Infinity])(
    'rejects invalid repetition configuration %s before executing',
    async (repetitions) => {
      const decide = vi.fn(strategy.decide);
      await expect(
        evaluate({ ...strategy, decide }, cases, context(), Object.is, {
          repetitions,
        }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      expect(decide).not.toHaveBeenCalled();
    },
  );

  it('rejects duplicate IDs and unbounded or private metadata before executing', async () => {
    const decide = vi.fn(strategy.decide);
    await expect(
      evaluate(
        { ...strategy, decide },
        [cases[0]!, cases[0]!],
        context(),
        Object.is,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    for (const metadata of [
      { schemaVersion: 2 },
      { schemaVersion: 1, modelId: 'm'.repeat(129) },
      { schemaVersion: 1, promptSha256: 'invalid' },
      { schemaVersion: 1, rawPrompt: 'PRIVATE_PROMPT' },
      { schemaVersion: 1, sampling: { privateKey: 'PRIVATE_KEY' } },
    ]) {
      await expect(
        evaluate({ ...strategy, decide }, cases, context(), Object.is, {
          metadata: metadata as EvaluationMetadata,
        }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    }
    expect(decide).not.toHaveBeenCalled();
  });
});

describe('bounded telemetry validation', () => {
  it.each([
    [
      'duplicate attempt',
      observation([modelAttempt({ outcome: 'failed' }), modelAttempt()]),
    ],
    ['retry gap', observation([modelAttempt({ retryOrdinal: 2 })])],
    [
      'retry after success',
      observation([modelAttempt(), modelAttempt({ retryOrdinal: 1 })]),
    ],
    [
      'changed retry provider',
      observation([
        modelAttempt({ outcome: 'failed' }),
        modelAttempt({ retryOrdinal: 1, provider: 'other' }),
      ]),
    ],
    [
      'negative count',
      observation([modelAttempt({ inputTokens: measured(-1) })]),
    ],
    [
      'nonfinite cost',
      observation([modelAttempt({ costUsd: measured(Infinity) })]),
    ],
    [
      'fractional tokens',
      observation([modelAttempt({ inputTokens: measured(1.5) })]),
    ],
    [
      'too many attempts',
      observation(
        Array.from({ length: 129 }, (_, index) =>
          modelAttempt({ operationId: `op-${index}` }),
        ),
      ),
    ],
    [
      'unsafe error code',
      observation([
        modelAttempt({
          outcome: 'failed',
          errorCode: 'PRIVATE_SECRET' as ErrorCode,
        }),
      ]),
    ],
    [
      'unattributed estimate',
      observation([
        modelAttempt({ costUsd: { value: 0.01, provenance: 'estimated' } }),
      ]),
    ],
    [
      'offline real request',
      observation([modelAttempt()], { mode: 'offline' }),
    ],
    [
      'live synthetic cost',
      observation([
        modelAttempt({ costUsd: { value: 0, provenance: 'synthetic' } }),
      ]),
    ],
    [
      'mislabeled replay provider',
      observation([modelAttempt({ networkRequests: 0 })], {
        mode: 'offline_replay',
      }),
    ],
    [
      'mislabeled replay measurement',
      observation(
        [
          modelAttempt({
            provider: 'offline_replay',
            networkRequests: 0,
            inputTokens: measured(2),
          }),
        ],
        { mode: 'offline_replay' },
      ),
    ],
  ])('rejects %s', (_name, record) => {
    expect(evaluationObservationSchema.safeParse(record).success).toBe(false);
  });

  it('counts replay attempts logically while recording zero real network and explicitly synthetic usage', async () => {
    const synthetic = (value: number) => ({
      value,
      provenance: 'synthetic' as const,
    });
    const [result] = await evaluate(
      strategy,
      cases.slice(0, 1),
      context(),
      Object.is,
      {
        observe: () =>
          observation(
            [
              modelAttempt({
                provider: 'offline_replay',
                networkRequests: 0,
                inputTokens: synthetic(10),
                outputTokens: synthetic(2),
                costUsd: synthetic(0),
              }),
            ],
            { mode: 'offline_replay' },
          ),
      },
    );
    expect(result).toMatchObject({
      mode: 'offline_replay',
      inputTokens: 10,
      costUsd: 0,
      accounting: { modelAttempts: 1, networkRequests: 0 },
      usage: { inputTokens: { provenance: 'synthetic' } },
    });
  });

  it('supports real inference over synthetic offline tool evidence without confusing their provenance', async () => {
    const fixtureTool: EvaluationAttempt = {
      operationId: 'fixture-search',
      kind: 'http',
      provider: 'fixture-openalex',
      outcome: 'succeeded',
      durationMs: 1,
      retryOrdinal: 0,
      networkRequests: 0,
      costUsd: { value: 0, provenance: 'synthetic' },
    };
    const realModel = modelAttempt({
      inputTokens: measured(10),
      outputTokens: measured(3),
      costUsd: estimated(0.02),
    });
    const [result] = await evaluate(
      strategy,
      cases.slice(0, 1),
      context(),
      Object.is,
      { observe: () => observation([fixtureTool, realModel]) },
    );
    expect(result).toMatchObject({
      mode: 'live',
      inputTokens: 10,
      costUsd: 0.02,
      accounting: { httpAttempts: 1, modelAttempts: 1, networkRequests: 1 },
    });
    expect(result?.usage.costUsd.provenance).toBe('mixed');
    expect(
      result?.providerUsage.map(({ provider, costUsd }) => [
        provider,
        costUsd.provenance,
      ]),
    ).toEqual([
      ['fixture-openalex', 'synthetic'],
      ['bedrock', 'estimated'],
    ]);
  });

  it('accepts incomplete streams with known retry ordinals without pretending to know total attempts', async () => {
    const [result] = await evaluate(
      strategy,
      cases.slice(0, 1),
      context(),
      Object.is,
      {
        observe: () =>
          observation([modelAttempt({ retryOrdinal: 2 })], {
            attemptsComplete: false,
          }),
      },
    );
    expect(result?.accounting).toMatchObject({
      recordedModelAttempts: 1,
      recordedRetries: 1,
      modelAttempts: null,
      retries: null,
    });
  });
});
