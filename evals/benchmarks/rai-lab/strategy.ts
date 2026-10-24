import { readFile } from 'node:fs/promises';
import { createOfflineResearcherProvider } from '../../../src/connectors/openalex/researcher-offline.js';
import type { ResearcherProvider } from '../../../src/connectors/researchers.js';
import { ApplicationError } from '../../../src/domain/errors.js';
import {
  createBudgetLedger,
  type RateTable,
} from '../../../src/workflows/collaborator-scout/budget.js';
import {
  runDeterministicBaseline,
  type ScoutRunResult,
} from '../../../src/workflows/collaborator-scout/baseline.js';
import { runScout } from '../../../src/workflows/collaborator-scout/workflow.js';
import {
  createReplayModel,
  parseReplayJsonl,
} from '../../../src/workflows/collaborator-scout/replay.js';
import { createMemoryStepRecorder } from '../../../src/workflows/collaborator-scout/recorder.js';
import type { ScoutModel } from '../../../src/workflows/collaborator-scout/model.js';
import { buildScoutUsage } from '../../../src/observability/scout-usage.js';
import {
  evaluationErrorCodeSchema,
  type EvaluationObservation,
  type EvaluationStrategy,
  type EvaluationAttempt,
} from '../../types.js';
import { runSinglePass } from '../../baselines/scout-single-pass.js';
import { LAB_ROOT, sha256, type LabInput, type LabLabel } from './benchmark.js';
import {
  SCOUT_PROMPT_SHA256,
  SCOUT_PROMPT_VERSION,
} from '../../../src/workflows/collaborator-scout/observation.js';

export type LabArm = 'deterministic' | 'single-pass' | 'adaptive';
export interface LabDecision {
  run?: ScoutRunResult;
  label?: LabLabel;
}
export const DEVELOPMENT_IDS = new Set(
  Array.from({ length: 8 }, (_, i) => `d${i + 1}`),
);
export const LAB_MODEL_VERSION = 'rai-lab-replay-v1';
export function labProvider(
  input: LabInput,
  onCall: (tool: string, authorId?: string) => void = () => {},
): ResearcherProvider {
  const provider = createOfflineResearcherProvider(input.fixture);
  let fail = input.fault === 'first_search_outage';
  return {
    ...provider,
    async searchAuthors(ctx, request) {
      onCall('searchAuthors');
      if (fail) {
        fail = false;
        const ticket = ctx.budget.reserve(false, 0);
        ticket.outcome = 'failed';
        ticket.costUsd = 0;
        ctx.budget.settle(ticket);
        throw new ApplicationError('PROVIDER_UNAVAILABLE');
      }
      return provider.searchAuthors(ctx, request);
    },
    getAuthor(ctx, request) {
      onCall('getAuthor', request.authorId);
      return provider.getAuthor(ctx, request);
    },
    listAuthorWorks(ctx, request) {
      onCall('listAuthorWorks', request.authorId);
      return provider.listAuthorWorks(ctx, request);
    },
  };
}
export async function replayFor(
  input: LabInput,
  arm: Exclude<LabArm, 'deterministic'>,
) {
  if (!DEVELOPMENT_IDS.has(input.id))
    throw new ApplicationError('OUTPUT_INVALID');
  const expected = {
    caseId: input.id,
    developmentCaseIds: DEVELOPMENT_IDS,
    strategyVersion: '1',
    modelVersion: LAB_MODEL_VERSION,
  };
  const path = `${arm}-${input.id}.jsonl`;
  const pins = JSON.parse(
    await readFile(new URL('replays/manifest.json', LAB_ROOT), 'utf8'),
  ) as Record<string, unknown>;
  const text = await readFile(new URL(`replays/${path}`, LAB_ROOT), 'utf8');
  if (pins[path] !== sha256(text)) throw new ApplicationError('OUTPUT_INVALID');
  const records = parseReplayJsonl(text, expected);
  return createReplayModel({ ...expected, records });
}
function lazyReplay(
  input: LabInput,
  arm: Exclude<LabArm, 'deterministic'>,
): ScoutModel {
  let loaded: Awaited<ReturnType<typeof replayFor>> | undefined;
  return {
    id: 'offline-replay',
    version: LAB_MODEL_VERSION,
    promptVersion: SCOUT_PROMPT_VERSION,
    promptSha256: SCOUT_PROMPT_SHA256,
    async decide(ctx, observation, ledger) {
      loaded ??= await replayFor(input, arm);
      return loaded.decide(ctx, observation, ledger);
    },
    assertFullyConsumed() {
      loaded?.assertFullyConsumed();
    },
  };
}
export function createLabStrategy(options: {
  arm: LabArm;
  mode: 'replay' | 'real' | 'offline';
  asOf: string;
  rates?: RateTable;
  modelFactory?: (input: LabInput) => Promise<ScoutModel> | ScoutModel;
}) {
  const snapshots = new Map<string, EvaluationObservation>();
  const records = new Map<
    string,
    {
      run: ScoutRunResult;
      usage: ReturnType<typeof buildScoutUsage>;
      steps: readonly { step: number; action: string; outcome: string }[];
      toolCalls: readonly { tool: string; authorId?: string }[];
      modelActions: readonly string[];
    }
  >();
  const strategy: EvaluationStrategy<LabInput, LabDecision> = {
    id: `scout-${options.arm}`,
    version: '1',
    observeEvaluation: (execution) =>
      snapshots.get(execution.runId) ?? {
        schemaVersion: 1,
        mode:
          options.mode === 'real'
            ? 'live'
            : options.mode === 'replay'
              ? 'offline_replay'
              : 'offline',
        attemptsComplete: false,
        attempts: [],
      },
    async decide(input, context) {
      const ledger = createBudgetLedger({
        now: Date.now,
        deadlineAtMs: Date.now() + 60000,
        httpProvider: 'offline_fixture',
        modelProvider:
          options.mode === 'real' ? 'pretrained' : 'offline_replay',
        ...(options.rates ? { rates: options.rates } : {}),
      });
      const recorder = createMemoryStepRecorder();
      const toolCalls: { tool: string; authorId?: string }[] = [],
        modelActions: string[] = [];
      let run: ScoutRunResult;
      try {
        const base = {
          project: structuredClone(input.project),
          provider: labProvider(input, (tool, authorId) =>
            toolCalls.push({ tool, ...(authorId ? { authorId } : {}) }),
          ),
          ledger,
          asOf: options.asOf,
          observedAt: `${options.asOf}T00:00:00.000Z`,
          signal: context.signal,
          limit: 3,
          userContactFacts: structuredClone(input.contactFacts),
        };
        if (options.arm === 'deterministic')
          run = await runDeterministicBaseline(base);
        else {
          const original = options.modelFactory
            ? await options.modelFactory(input)
            : lazyReplay(input, options.arm);
          const model: ScoutModel = {
            ...original,
            async decide(ctx, observation, budget) {
              const result = await original.decide(ctx, observation, budget);
              modelActions.push(result.action.action);
              return result;
            },
          };
          run =
            options.arm === 'adaptive'
              ? await runScout({ ...base, model, recorder, now: Date.now })
              : await runSinglePass({ ...base, model });
        }
      } catch (error) {
        ledger.finalizePending(
          context.signal.aborted ? 'cancelled' : 'failure',
        );
        throw error;
      } finally {
        const attempts = ledger.observations();
        const measurement = (value: number | undefined, provenance: string) =>
          value === undefined || provenance === 'unknown'
            ? undefined
            : {
                value,
                provenance: provenance as
                  'measured' | 'estimated' | 'synthetic',
                ...(provenance === 'estimated'
                  ? {
                      sourceVersion: options.rates!.version,
                      sourceSha256: options.rates!.sha256,
                    }
                  : {}),
              };
        const sharedAttempts: EvaluationAttempt[] = attempts.flatMap((a) => {
          // Shared v1 cannot represent unknown network dispatch; retain it in ScoutUsageV1,
          // mark shared telemetry incomplete and never substitute zero.
          if (a.networkRequests === null) return [];
          const inputTokens = measurement(a.inputTokens, a.tokenProvenance),
            outputTokens = measurement(a.outputTokens, a.tokenProvenance),
            costUsd = measurement(a.costUsd, a.costProvenance);
          return [
            {
              operationId: a.operationId,
              kind: a.kind,
              provider: a.provider,
              ...(a.modelId ? { modelId: a.modelId } : {}),
              outcome:
                a.outcome === 'success'
                  ? 'succeeded'
                  : a.outcome === 'cancelled'
                    ? 'cancelled'
                    : 'failed',
              durationMs: a.durationMs,
              retryOrdinal: a.retryOrdinal,
              networkRequests: a.networkRequests,
              ...(inputTokens ? { inputTokens } : {}),
              ...(outputTokens ? { outputTokens } : {}),
              ...(costUsd ? { costUsd } : {}),
            },
          ];
        });
        const s = ledger.snapshot();
        snapshots.set(context.runId, {
          schemaVersion: 1,
          mode:
            options.mode === 'real'
              ? 'live'
              : options.mode === 'replay'
                ? 'offline_replay'
                : 'offline',
          attemptsComplete: attempts.every(
            (a) => a.networkRequests !== null && a.outcome !== 'pending',
          ),
          attempts: sharedAttempts,
          reservedBudget: {
            inputTokens: s.tokens.unknownReserved,
            costUsd: s.spendMicroUsd.unknownReserved / 1000000,
          },
        });
      }
      const error = evaluationErrorCodeSchema.safeParse(run.errorCode);
      snapshots.set(context.runId, {
        ...snapshots.get(context.runId)!,
        terminalState: run.status,
        ...(error.success ? { errorCode: error.data } : {}),
      });
      const snapshot = ledger.snapshot();
      const usage = buildScoutUsage(
        ledger.observations(),
        { version: snapshot.ratesVersion, sha256: snapshot.ratesSha256 },
        {
          tokens: snapshot.tokens.unknownReserved,
          costUsd: snapshot.spendMicroUsd.unknownReserved / 1000000,
        },
      );
      records.set(context.runId, {
        run,
        usage,
        toolCalls,
        modelActions,
        steps: recorder.steps.map((s) => ({
          step: s.step,
          action: s.action,
          outcome: s.outcome,
        })),
      });
      return {
        value: { run },
        confidence: 0,
        explanation:
          'Controlled synthetic RAi-Lab execution; no external quality claim.',
        sourceIds: run.evidence.map((e) => e.id),
      };
    },
  };
  return { strategy, records };
}
