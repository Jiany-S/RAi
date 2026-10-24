/**
 * LOCAL step recorder interface for issue #24 (SC11). The durable run/step store is #22 (Jiany);
 * until it lands the loop writes to this interface and tests use the in-memory recorder below.
 *
 * A step record holds only concise, safe fields: the action name, the model's short rationale,
 * evidence IDs, closed outcome codes, attempt deltas and durations. It never holds a prompt, a model
 * output, chain of thought, tool payloads or provider error text.
 */
import type { ActionRejection, ScoutActionName } from './actions.js';
import type { ModelUsage } from './model.js';

export type StepOutcome =
  | 'ok'
  | 'rejected_action'
  | 'invalid_output'
  | 'tool_failure'
  | 'model_failure'
  | 'cancelled'
  | 'budget_exhausted'
  | 'timed_out'
  | 'failed';

export interface StepRecord {
  readonly step: number;
  readonly action: ScoutActionName | 'none';
  /** The model's own short reason. Untrusted text, bounded to 200 characters, never a source. */
  readonly rationale?: string;
  readonly evidenceIds: readonly string[];
  readonly outcome: StepOutcome;
  readonly rejection?: ActionRejection;
  readonly httpAttempts: number;
  readonly modelAttempts: number;
  readonly newEvidence: number;
  readonly durationMs: number;
  readonly model?: Pick<
    ModelUsage,
    'provider' | 'retries' | 'inputTokens' | 'outputTokens' | 'provenance'
  >;
}

export interface StepRecorder {
  record(step: StepRecord): void;
}

/** TEST ONLY. Keeps records in memory so scenarios can assert on them. Replaced by #22's recorder. */
export function createMemoryStepRecorder(): StepRecorder & {
  readonly steps: readonly StepRecord[];
} {
  const steps: StepRecord[] = [];
  return {
    steps,
    record(step) {
      steps.push(structuredClone(step));
    },
  };
}
