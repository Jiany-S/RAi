import type { EvaluationResult, MetricResult } from '../types.js';

export function accuracy(
  results: readonly EvaluationResult<unknown>[],
): MetricResult {
  if (results.length === 0) throw new Error('EMPTY_EVALUATION');
  if (new Set(results.map((result) => result.split)).size > 1)
    throw new Error('MIXED_EVALUATION_SPLITS');
  if (new Set(results.map((result) => result.provenance)).size > 1)
    throw new Error('MIXED_EVALUATION_PROVENANCE');
  if (
    new Set(
      results.map((result) =>
        JSON.stringify([result.strategyId, result.strategyVersion]),
      ),
    ).size > 1
  )
    throw new Error('MIXED_EVALUATION_STRATEGIES');
  // Missing telemetry on a failed slot must not remove it from its protocol's denominator.
  if (
    new Set(
      results.map((result) => result.mode).filter((mode) => mode !== 'unknown'),
    ).size > 1
  )
    throw new Error('MIXED_EVALUATION_MODES');
  return {
    name: 'accuracy',
    value: results.filter((result) => result.passed).length / results.length,
    unit: 'ratio',
    sampleCount: results.length,
  };
}
