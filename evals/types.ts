import { z } from 'zod';
import type { Decision, DecisionStrategy } from '../src/decisioning/types.js';
import { errorStatus, type ErrorCode } from '../src/domain/errors.js';

const identifier = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$/);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const nonnegative = z
  .number()
  .finite()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER / 128);
export const evaluationErrorCodeSchema = z.custom<
  ErrorCode | 'DECISION_FAILED' | 'BUDGET_EXHAUSTED'
>(
  (value) =>
    typeof value === 'string' &&
    (value === 'DECISION_FAILED' ||
      value === 'BUDGET_EXHAUSTED' ||
      Object.hasOwn(errorStatus, value)),
);
export type EvaluationErrorCode = z.infer<typeof evaluationErrorCodeSchema>;

export const evaluationCaseMetadataSchema = z.strictObject({
  id: identifier,
  split: z.enum(['development', 'validation', 'held-out']),
  provenance: z.enum(['synthetic', 'consented', 'public-dataset']),
});

export interface EvaluationCase<TInput, TOutput> extends Readonly<
  z.infer<typeof evaluationCaseMetadataSchema>
> {
  readonly input: TInput;
  readonly expected: TOutput;
}

/** Estimates identify the pinned source; an absent measurement means unknown. */
const measurementSchema = z
  .strictObject({
    value: nonnegative,
    provenance: z.enum(['measured', 'estimated', 'synthetic']),
    sourceVersion: identifier.optional(),
    sourceSha256: sha256.optional(),
  })
  .refine(
    (value) =>
      value.provenance !== 'estimated' ||
      (value.sourceVersion !== undefined && value.sourceSha256 !== undefined),
  );
const tokenMeasurementSchema = measurementSchema.refine(({ value }) =>
  Number.isSafeInteger(value),
);

export const evaluationAttemptSchema = z
  .strictObject({
    operationId: identifier,
    kind: z.enum(['http', 'model']),
    provider: identifier,
    modelId: identifier.optional(),
    outcome: z.enum([
      'succeeded',
      'failed',
      'cancelled',
      'timed_out',
      'budget_exhausted',
      'stale_project',
    ]),
    durationMs: nonnegative,
    retryOrdinal: z.number().int().min(0).max(127),
    networkRequests: z.union([z.literal(0), z.literal(1)]),
    errorCode: evaluationErrorCodeSchema.optional(),
    inputTokens: tokenMeasurementSchema.optional(),
    outputTokens: tokenMeasurementSchema.optional(),
    costUsd: measurementSchema.optional(),
  })
  .refine(
    (attempt) =>
      attempt.outcome !== 'succeeded' || attempt.errorCode === undefined,
  )
  .refine(
    (attempt) =>
      attempt.kind !== 'http' ||
      (attempt.inputTokens === undefined && attempt.outputTokens === undefined),
  );
export type EvaluationAttempt = Readonly<
  z.infer<typeof evaluationAttemptSchema>
>;

export const evaluationTerminalStateSchema = z.enum([
  'completed',
  'partial',
  'abstained',
  'escalated',
  'failed',
  'cancelled',
  'timed_out',
  'budget_exhausted',
  'stale_project',
]);
export type EvaluationTerminalState = z.infer<
  typeof evaluationTerminalStateSchema
>;

export const evaluationObservationSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    mode: z.enum(['live', 'offline', 'offline_replay', 'synthetic']),
    terminalState: evaluationTerminalStateSchema.optional(),
    errorCode: evaluationErrorCodeSchema.optional(),
    attemptsComplete: z.boolean(),
    attempts: z.array(evaluationAttemptSchema).max(128),
    /** Remaining conservative reservations are separate from billed usage. */
    reservedBudget: z
      .strictObject({
        inputTokens: nonnegative.int().optional(),
        outputTokens: nonnegative.int().optional(),
        costUsd: nonnegative.optional(),
      })
      .optional(),
  })
  .superRefine((observation, ctx) => {
    const previous = new Map<string, EvaluationAttempt>();
    const seen = new Set<string>();
    for (const attempt of observation.attempts) {
      const key = attempt.operationId;
      const prior = previous.get(key);
      const uniqueKey = JSON.stringify([key, attempt.retryOrdinal]);
      if (
        seen.has(uniqueKey) ||
        (prior &&
          (prior.kind !== attempt.kind ||
            prior.provider !== attempt.provider ||
            prior.modelId !== attempt.modelId ||
            prior.outcome === 'succeeded' ||
            prior.retryOrdinal >= attempt.retryOrdinal)) ||
        (observation.attemptsComplete &&
          attempt.retryOrdinal !== (prior ? prior.retryOrdinal + 1 : 0))
      ) {
        ctx.addIssue({ code: 'custom', message: 'INVALID_ATTEMPT_SEQUENCE' });
      }
      seen.add(uniqueKey);
      previous.set(key, attempt);
      if (
        (observation.mode !== 'live' && attempt.networkRequests !== 0) ||
        (observation.mode === 'offline_replay' &&
          attempt.kind === 'model' &&
          attempt.provider !== 'offline_replay') ||
        (attempt.provider === 'offline_replay' &&
          (attempt.networkRequests !== 0 ||
            [attempt.inputTokens, attempt.outputTokens, attempt.costUsd].some(
              (value) => value && value.provenance !== 'synthetic',
            ))) ||
        (attempt.networkRequests === 1 &&
          [attempt.inputTokens, attempt.outputTokens, attempt.costUsd].some(
            (value) => value?.provenance === 'synthetic',
          ))
      ) {
        ctx.addIssue({ code: 'custom', message: 'INVALID_USAGE_PROVENANCE' });
      }
    }
  });
export type EvaluationObservation = Readonly<
  Omit<z.infer<typeof evaluationObservationSchema>, 'attempts'>
> & {
  readonly attempts: readonly EvaluationAttempt[];
};

/** Allowlisted public identifiers and hashes only; never prompts, labels or raw config. */
export const evaluationMetadataSchema = z.strictObject({
  schemaVersion: z.literal(1),
  provider: identifier.optional(),
  modelId: identifier.optional(),
  modelRevision: identifier.optional(),
  promptVersion: identifier.optional(),
  promptSha256: sha256.optional(),
  toolVersion: identifier.optional(),
  fixtureVersion: identifier.optional(),
  configurationSha256: sha256.optional(),
  pricingVersion: identifier.optional(),
  pricingSha256: sha256.optional(),
  sampling: z
    .strictObject({
      temperature: nonnegative.max(2).optional(),
      topP: nonnegative.max(1).optional(),
      seed: z.number().int().safe().optional(),
    })
    .optional(),
});
export type EvaluationMetadata = z.infer<typeof evaluationMetadataSchema>;

export interface EvaluationExecution {
  readonly caseId: string;
  readonly repetition: number;
  readonly executionOrder: number;
  readonly runId: string;
}
export type EvaluationObserver = (
  execution: EvaluationExecution,
) => EvaluationObservation;
export interface EvaluationOptions {
  readonly repetitions?: number;
  readonly metadata?: EvaluationMetadata;
  /** Read a per-execution telemetry snapshot, including after a thrown decision. */
  readonly observe?: EvaluationObserver;
}
export interface EvaluationStrategy<TInput, TOutput> extends DecisionStrategy<
  TInput,
  TOutput
> {
  readonly observeEvaluation?: EvaluationObserver;
}

export interface MetricResult {
  readonly name: string;
  readonly value: number;
  readonly unit: 'ratio' | 'ms' | 'tokens' | 'usd';
  readonly sampleCount: number;
}

export interface EvaluationUsageTotal {
  /** Present only when every relevant attempt and measurement is known. */
  readonly value?: number;
  readonly knownValue: number;
  /** Missing measurements among recorded relevant attempts, not unrecorded attempts. */
  readonly unknownCount: number;
  readonly provenance:
    'measured' | 'estimated' | 'synthetic' | 'mixed' | 'unknown';
}
export interface EvaluationUsage {
  readonly inputTokens: EvaluationUsageTotal;
  readonly outputTokens: EvaluationUsageTotal;
  readonly costUsd: EvaluationUsageTotal;
}
export interface EvaluationAccounting {
  readonly complete: boolean;
  readonly recordedHttpAttempts: number;
  readonly recordedModelAttempts: number;
  readonly recordedRetries: number;
  readonly httpAttempts: number | null;
  readonly modelAttempts: number | null;
  readonly retries: number | null;
  readonly networkRequests: number | null;
}
export interface EvaluationResult<TOutput> extends EvaluationExecution {
  readonly schemaVersion: 1;
  readonly split: EvaluationCase<unknown, unknown>['split'];
  readonly provenance: EvaluationCase<unknown, unknown>['provenance'];
  readonly strategyId: string;
  readonly strategyVersion: string;
  readonly strategyInvoked: boolean;
  readonly terminalState: EvaluationTerminalState;
  readonly mode: EvaluationObservation['mode'] | 'unknown';
  readonly metadata?: EvaluationMetadata;
  readonly decision?: Decision<TOutput>;
  readonly passed: boolean;
  readonly durationMs: number;
  readonly errorCode?: EvaluationErrorCode;
  readonly telemetryErrorCode?: 'OUTPUT_INVALID';
  /** Compatibility projections; absence is unknown, never an implied zero. */
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly costUsd?: number;
  readonly attempts: readonly EvaluationAttempt[];
  readonly accounting: EvaluationAccounting;
  readonly usage: EvaluationUsage;
  readonly reservedBudget?: EvaluationObservation['reservedBudget'];
  readonly providerUsage: readonly (EvaluationUsage & {
    readonly provider: string;
    readonly modelId?: string;
  })[];
}
