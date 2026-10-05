import type { EvaluationResult, MetricResult } from '../types.js';

export function accuracy(
  results: readonly EvaluationResult<unknown>[],
): MetricResult {
  if (results.length === 0) throw new Error('EMPTY_EVALUATION');
  return {
    name: 'accuracy',
    value: results.filter((result) => result.passed).length / results.length,
    unit: 'ratio',
    sampleCount: results.length,
  };
}
