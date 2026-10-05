import { performance } from 'node:perf_hooks';
import type {
  DecisionStrategy,
  DecisionContext,
} from '../../src/decisioning/types.js';
import type { EvaluationCase, EvaluationResult } from '../types.js';

export async function evaluate<TInput, TOutput>(
  strategy: DecisionStrategy<TInput, TOutput>,
  cases: readonly EvaluationCase<TInput, TOutput>[],
  context: DecisionContext,
  equals: (actual: TOutput, expected: TOutput) => boolean,
): Promise<readonly EvaluationResult<TOutput>[]> {
  const results: EvaluationResult<TOutput>[] = [];
  for (const testCase of cases) {
    const started = performance.now();
    const metadata = {
      caseId: testCase.id,
      strategyId: strategy.id,
      strategyVersion: strategy.version,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
    };
    try {
      context.signal.throwIfAborted();
      const decision = await strategy.decide(testCase.input, context);
      results.push({
        ...metadata,
        decision,
        passed: equals(decision.value, testCase.expected),
        durationMs: performance.now() - started,
      });
    } catch {
      results.push({
        ...metadata,
        passed: false,
        errorCode: 'DECISION_FAILED',
        durationMs: performance.now() - started,
      });
    }
  }
  return results;
}
