import type { Decision } from '../src/decisioning/types.js';

export interface EvaluationCase<TInput, TOutput> {
  readonly id: string;
  readonly input: TInput;
  readonly expected: TOutput;
  readonly split: 'development' | 'held-out';
  readonly provenance: 'synthetic' | 'consented';
}

export interface MetricResult {
  readonly name: string;
  readonly value: number;
  readonly unit: 'ratio' | 'ms' | 'tokens' | 'usd';
  readonly sampleCount: number;
}

export interface EvaluationResult<TOutput> {
  readonly caseId: string;
  readonly strategyId: string;
  readonly strategyVersion: string;
  readonly decision?: Decision<TOutput>;
  readonly passed: boolean;
  readonly durationMs: number;
  readonly errorCode?: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly costUsd: number;
}
