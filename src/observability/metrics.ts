import type { RunContext } from './context.js';

export interface OperationRecord extends RunContext {
  readonly kind: 'model' | 'tool' | 'workflow' | 'job';
  readonly operation: string;
  readonly durationMs: number;
  readonly outcome: 'success' | 'failure' | 'degraded';
  readonly retries: number;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly costUsd?: number;
  readonly errorCode?: string;
  readonly strategyVersion?: string;
  readonly provider?:
    | 'openalex'
    | 'pretrained'
    | 'offline_fixture'
    | 'offline_replay'
    | 'offline_template'
    | 'deterministic_eml'
    | 'internal_review';
  readonly modelHash?: string;
  readonly sourceHashes?: readonly string[];
}

export interface MetricsRecorder {
  /** Record metadata only. Never include prompts, external text, secrets, or PII. */
  record(operation: OperationRecord): void;
}
