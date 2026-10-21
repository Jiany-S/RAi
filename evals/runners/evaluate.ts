import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import type { Decision, DecisionContext } from '../../src/decisioning/types.js';
import { ApplicationError } from '../../src/domain/errors.js';
import { createRunContext } from '../../src/observability/context.js';
import {
  evaluationCaseMetadataSchema,
  evaluationErrorCodeSchema,
  evaluationMetadataSchema,
  evaluationObservationSchema,
  type EvaluationAttempt,
  type EvaluationCase,
  type EvaluationErrorCode,
  type EvaluationObservation,
  type EvaluationOptions,
  type EvaluationResult,
  type EvaluationStrategy,
  type EvaluationTerminalState,
  type EvaluationUsage,
  type EvaluationUsageTotal,
} from '../types.js';

const failureStates = new Set<EvaluationTerminalState>([
  'failed',
  'cancelled',
  'timed_out',
  'budget_exhausted',
  'stale_project',
]);

function errorCode(error: unknown, signal: AbortSignal): EvaluationErrorCode {
  if (
    error instanceof ApplicationError &&
    evaluationErrorCodeSchema.safeParse(error.code).success
  )
    return error.code;
  if (signal.aborted) {
    const reason: unknown = signal.reason;
    if (
      reason instanceof ApplicationError &&
      evaluationErrorCodeSchema.safeParse(reason.code).success
    )
      return reason.code;
    return reason instanceof DOMException && reason.name === 'TimeoutError'
      ? 'OPERATION_TIMEOUT'
      : 'OPERATION_CANCELLED';
  }
  if (error instanceof DOMException && error.name === 'AbortError')
    return 'OPERATION_CANCELLED';
  if (error instanceof DOMException && error.name === 'TimeoutError')
    return 'OPERATION_TIMEOUT';
  return 'DECISION_FAILED';
}

function terminalForError(code: EvaluationErrorCode): EvaluationTerminalState {
  // Domain budget/storage additions are preserved through the shared vocabulary.
  const states: Readonly<Record<string, EvaluationTerminalState>> = {
    OPERATION_CANCELLED: 'cancelled',
    OPERATION_TIMEOUT: 'timed_out',
    BUDGET_EXHAUSTED: 'budget_exhausted',
    STALE_PROJECT: 'stale_project',
  };
  return states[code] ?? 'failed';
}

function codeForTerminal(state: EvaluationTerminalState): EvaluationErrorCode {
  const codes: Readonly<Record<string, EvaluationErrorCode>> = {
    cancelled: 'OPERATION_CANCELLED',
    timed_out: 'OPERATION_TIMEOUT',
    budget_exhausted: 'BUDGET_EXHAUSTED',
    stale_project: 'STALE_PROJECT',
  };
  return codes[state] ?? 'DECISION_FAILED';
}

function summarizeUsage(
  attempts: readonly EvaluationAttempt[],
  complete: boolean,
  mode: EvaluationResult<unknown>['mode'],
): EvaluationUsage {
  function total(
    field: 'inputTokens' | 'outputTokens' | 'costUsd',
  ): EvaluationUsageTotal {
    const relevant =
      field === 'costUsd'
        ? attempts
        : attempts.filter((attempt) => attempt.kind === 'model');
    const values = relevant.flatMap((attempt) =>
      attempt[field] ? [attempt[field]] : [],
    );
    const knownValue = values.reduce((sum, value) => sum + value.value, 0);
    const unknownCount = relevant.length - values.length;
    const provenances = new Set(values.map((value) => value.provenance));
    const provenance =
      !complete || unknownCount > 0
        ? 'unknown'
        : provenances.size > 1
          ? 'mixed'
          : (values[0]?.provenance ??
            (mode === 'synthetic' || mode === 'offline_replay'
              ? 'synthetic'
              : 'measured'));
    return {
      ...(complete && unknownCount === 0 ? { value: knownValue } : {}),
      knownValue,
      unknownCount,
      provenance,
    };
  }
  return {
    inputTokens: total('inputTokens'),
    outputTokens: total('outputTokens'),
    costUsd: total('costUsd'),
  };
}

export async function evaluate<TInput, TOutput>(
  strategy: EvaluationStrategy<TInput, TOutput>,
  cases: readonly EvaluationCase<TInput, TOutput>[],
  context: DecisionContext,
  equals: (actual: TOutput, expected: TOutput) => boolean,
  options: EvaluationOptions = {},
): Promise<readonly EvaluationResult<TOutput>[]> {
  const repetitions = options.repetitions ?? 1;
  const strategyId = strategy.id;
  const strategyVersion = strategy.version;
  const observe = options.observe ?? strategy.observeEvaluation;
  if (
    !z.number().int().min(1).max(100).safeParse(repetitions).success ||
    !evaluationCaseMetadataSchema.shape.id.safeParse(strategyId).success ||
    !evaluationCaseMetadataSchema.shape.id.safeParse(strategyVersion).success ||
    new Set(cases.map((testCase) => testCase.id)).size !== cases.length
  )
    throw new ApplicationError('INVALID_INPUT');
  const parsedMetadata =
    options.metadata === undefined
      ? undefined
      : evaluationMetadataSchema.safeParse(options.metadata);
  if (parsedMetadata && !parsedMetadata.success)
    throw new ApplicationError('INVALID_INPUT');
  // Preflight identifiers before invoking any strategy; labels stay outside its input.
  const caseMetadata = cases.map(({ id, split, provenance }) => {
    const parsed = evaluationCaseMetadataSchema.safeParse({
      id,
      split,
      provenance,
    });
    if (!parsed.success) throw new ApplicationError('INVALID_INPUT');
    return parsed.data;
  });
  const results: EvaluationResult<TOutput>[] = [];
  for (const [caseIndex, testCase] of cases.entries()) {
    for (let repetition = 0; repetition < repetitions; repetition++) {
      const started = performance.now();
      const runContext: DecisionContext = {
        ...createRunContext(context.correlationId),
        signal: AbortSignal.any([context.signal]),
      };
      const execution = {
        caseId: testCase.id,
        repetition,
        executionOrder: results.length,
        runId: runContext.runId,
      };
      let decision: Decision<TOutput> | undefined;
      let code: EvaluationErrorCode | undefined;
      let strategyInvoked = false;
      let passed = false;
      try {
        runContext.signal.throwIfAborted();
        strategyInvoked = true;
        decision = await strategy.decide(testCase.input, runContext);
        runContext.signal.throwIfAborted();
        passed = equals(decision.value, testCase.expected);
      } catch (error) {
        code = errorCode(error, runContext.signal);
      }
      let observation: EvaluationObservation | undefined;
      let telemetryErrorCode: 'OUTPUT_INVALID' | undefined;
      // Uninvoked slots must not accidentally reuse the previous run's telemetry.
      if (strategyInvoked && observe) {
        try {
          const parsed = evaluationObservationSchema.safeParse(
            observe(execution),
          );
          if (!parsed.success) throw new ApplicationError('OUTPUT_INVALID');
          observation = parsed.data;
        } catch {
          telemetryErrorCode = 'OUTPUT_INVALID';
          code ??= 'OUTPUT_INVALID';
        }
      }
      let terminalState = code
        ? terminalForError(code)
        : (observation?.terminalState ?? 'completed');
      if ((!code || code === 'DECISION_FAILED') && observation?.errorCode) {
        code = observation.errorCode;
        terminalState = terminalForError(code);
      }
      if (
        code === 'DECISION_FAILED' &&
        observation?.terminalState &&
        failureStates.has(observation.terminalState)
      ) {
        code = codeForTerminal(observation.terminalState);
        terminalState = terminalForError(code);
      }
      if (failureStates.has(terminalState)) {
        code ??= codeForTerminal(terminalState);
        passed = false;
      }
      if (code) {
        terminalState = terminalForError(code);
        passed = false;
      }
      const attempts = observation?.attempts ?? [];
      const complete =
        (observation?.attemptsComplete ?? false) &&
        !(failureStates.has(terminalState) && attempts.length === 0);
      const mode = observation?.mode ?? 'unknown';
      const usage = summarizeUsage(attempts, complete, mode);
      const recordedHttpAttempts = attempts.filter(
        (attempt) => attempt.kind === 'http',
      ).length;
      const recordedModelAttempts = attempts.length - recordedHttpAttempts;
      const recordedRetries = attempts.filter(
        (attempt) => attempt.retryOrdinal > 0,
      ).length;
      const providers = new Map<string, EvaluationAttempt[]>();
      for (const attempt of attempts) {
        const key = JSON.stringify([attempt.provider, attempt.modelId]);
        const group = providers.get(key) ?? [];
        group.push(attempt);
        providers.set(key, group);
      }
      results.push({
        schemaVersion: 1,
        split: caseMetadata[caseIndex]!.split,
        provenance: caseMetadata[caseIndex]!.provenance,
        ...execution,
        strategyId,
        strategyVersion,
        strategyInvoked,
        terminalState,
        mode,
        passed,
        durationMs: performance.now() - started,
        ...(parsedMetadata?.success ? { metadata: parsedMetadata.data } : {}),
        ...(decision && !failureStates.has(terminalState) ? { decision } : {}),
        ...(code ? { errorCode: code } : {}),
        ...(telemetryErrorCode ? { telemetryErrorCode } : {}),
        ...(usage.inputTokens.value !== undefined
          ? { inputTokens: usage.inputTokens.value }
          : {}),
        ...(usage.outputTokens.value !== undefined
          ? { outputTokens: usage.outputTokens.value }
          : {}),
        ...(usage.costUsd.value !== undefined
          ? { costUsd: usage.costUsd.value }
          : {}),
        attempts,
        usage,
        ...(observation?.reservedBudget
          ? { reservedBudget: observation.reservedBudget }
          : {}),
        accounting: {
          complete,
          recordedHttpAttempts,
          recordedModelAttempts,
          recordedRetries,
          httpAttempts: complete ? recordedHttpAttempts : null,
          modelAttempts: complete ? recordedModelAttempts : null,
          retries: complete ? recordedRetries : null,
          networkRequests: complete
            ? attempts.reduce(
                (sum, attempt) => sum + attempt.networkRequests,
                0,
              )
            : null,
        },
        providerUsage: [...providers.values()].map((group) => ({
          provider: group[0]!.provider,
          ...(group[0]!.modelId ? { modelId: group[0]!.modelId } : {}),
          ...summarizeUsage(group, complete, mode),
        })),
      });
    }
  }
  return results;
}
