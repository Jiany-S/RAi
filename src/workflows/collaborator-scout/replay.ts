/**
 * LOCAL replay model for issue #24 (SC10). Development cases only.
 *
 * A replay is versioned JSON Lines. Each line is keyed by (caseId, step, observationSha256) and holds
 * the strict next-action decision plus explicitly synthetic usage. The model returns a recorded
 * decision only when the exact observation hash matches. A missing or changed key fails with
 * OUTPUT_INVALID: there is no closest match and no fallback to a live model. Replays consume the same
 * logical model budget as a live call but make no network request, and they are never a measurement
 * of a real model.
 */
import { z } from 'zod';
import { ApplicationError } from '../../domain/errors.js';
import { parseAction, scoutActionSchema } from './actions.js';
import type { BudgetLedger } from './budget.js';
import { ModelRefused, type ScoutDecision, type ScoutModel } from './model.js';
import {
  SCOUT_PROMPT_SHA256,
  SCOUT_PROMPT_VERSION,
  hashObservation,
  type ScoutObservation,
} from './observation.js';

export const REPLAY_SCHEMA_VERSION = 1;
export const REPLAY_MODEL_ID = 'offline-replay';

export const replayRecordSchema = z.strictObject({
  schemaVersion: z.literal(REPLAY_SCHEMA_VERSION),
  caseId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
  step: z.number().int().min(0).max(63),
  observationSha256: z.string().regex(/^[a-f0-9]{64}$/),
  strategyVersion: z.string().min(1).max(64),
  modelVersion: z.string().min(1).max(64),
  promptVersion: z.string().min(1).max(64),
  /** Malformed actions reject the whole file before any replay dispatch. */
  decision: scoutActionSchema,
  usage: z.strictObject({
    provider: z.literal('offline_replay'),
    provenance: z.literal('synthetic'),
    inputTokens: z.number().int().min(0).max(100_000),
    outputTokens: z.number().int().min(0).max(100_000),
  }),
});
export type ReplayRecord = z.infer<typeof replayRecordSchema>;

const keyOf = (caseId: string, step: number, sha: string) =>
  `${caseId}\u0000${step}\u0000${sha}`;
const invalid = (): never => {
  throw new ApplicationError('OUTPUT_INVALID');
};

export interface ReplayExpectations {
  readonly caseId: string;
  readonly strategyVersion: string;
  readonly modelVersion: string;
  readonly promptVersion?: string;
  /** IDs of DEVELOPMENT cases. A record for any other case is rejected, so holdout data cannot be replayed. */
  readonly developmentCaseIds: ReadonlySet<string>;
}

/** Parses and validates a whole replay file for one case. Any defect rejects the entire file. */
export function parseReplayJsonl(
  text: string,
  expected: ReplayExpectations,
): ReplayRecord[] {
  if (!expected.developmentCaseIds.has(expected.caseId)) return invalid();
  const records: ReplayRecord[] = [];
  const keys = new Set<string>();
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    if (line.trim() === '') continue;
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch {
      return invalid();
    }
    const parsed = replayRecordSchema.safeParse(json);
    if (!parsed.success) return invalid();
    const r = parsed.data;
    if (
      r.caseId !== expected.caseId ||
      !expected.developmentCaseIds.has(r.caseId) ||
      r.strategyVersion !== expected.strategyVersion ||
      r.modelVersion !== expected.modelVersion ||
      r.promptVersion !== (expected.promptVersion ?? SCOUT_PROMPT_VERSION)
    )
      return invalid();
    const key = keyOf(r.caseId, r.step, r.observationSha256);
    if (keys.has(key)) return invalid();
    keys.add(key);
    records.push(r);
  }
  if (records.length === 0) return invalid();
  // Steps are zero-based and contiguous: a missing step means a missing decision.
  const steps = new Set(records.map((r) => r.step));
  if (steps.size !== records.length) return invalid();
  for (let i = 0; i < steps.size; i++) if (!steps.has(i)) return invalid();
  return records;
}

export function createReplayModel(
  options: ReplayExpectations & { records: readonly ReplayRecord[] },
): ScoutModel & {
  /** Fails with OUTPUT_INVALID if recorded decisions were never used (an unused trailing decision). */
  assertFullyConsumed(): void;
  readonly consumed: number;
} {
  if (!options.developmentCaseIds.has(options.caseId)) return invalid();
  const byKey = new Map<string, ReplayRecord>();
  const validated = parseReplayJsonl(
    options.records.map((record) => JSON.stringify(record)).join('\n'),
    options,
  );
  for (const r of validated) {
    if (r.caseId !== options.caseId) return invalid();
    const key = keyOf(r.caseId, r.step, r.observationSha256);
    if (byKey.has(key)) return invalid();
    byKey.set(key, r);
  }
  const used = new Set<string>();
  const model = {
    id: REPLAY_MODEL_ID,
    version: options.modelVersion,
    promptVersion: options.promptVersion ?? SCOUT_PROMPT_VERSION,
    promptSha256: SCOUT_PROMPT_SHA256,
    get consumed() {
      return used.size;
    },
    assertFullyConsumed() {
      if (used.size !== byKey.size) invalid();
    },
    async decide(
      { signal }: { signal: AbortSignal },
      observation: ScoutObservation,
      ledger: BudgetLedger,
    ): Promise<ScoutDecision> {
      signal.throwIfAborted();
      const key = keyOf(
        options.caseId,
        observation.step,
        hashObservation(observation),
      );
      const record = byKey.get(key);
      if (!record || used.has(key) || observation.step !== used.size)
        return invalid();
      // Same logical budget as a live call (an unpaid reservation), zero real network requests.
      const reservation = ledger.reserveModel({
        inputTokensUpperBound: record.usage.inputTokens,
        maxOutputTokens: Math.max(1, record.usage.outputTokens),
        paid: false,
      });
      if (!reservation.ok) throw new ModelRefused();
      used.add(key);
      const action = parseAction(record.decision);
      ledger.settleModel(
        reservation.ticket,
        {
          outcome: 'success',
          inputTokens: record.usage.inputTokens,
          outputTokens: record.usage.outputTokens,
        },
        'synthetic',
      );
      return {
        action,
        usage: {
          provider: 'offline_replay',
          model: REPLAY_MODEL_ID,
          retries: 0,
          inputTokens: record.usage.inputTokens,
          outputTokens: record.usage.outputTokens,
          provenance: 'synthetic',
        },
      };
    },
  };
  return model;
}
