import { ApplicationError, errorStatus, safeError } from '../domain/errors.js';
import type { RequestContext } from '../domain/context.js';
import type { Project } from '../domain/project-profile/contracts.js';
import type { ResearcherProvider } from '../connectors/researchers.js';
import {
  createBudgetLedger,
  type RateTable,
} from '../workflows/collaborator-scout/budget.js';
import { runScout } from '../workflows/collaborator-scout/workflow.js';
import {
  runDeterministicBaseline,
  type ScoutRunResult,
} from '../workflows/collaborator-scout/baseline.js';
import type { ScoutModel } from '../workflows/collaborator-scout/model.js';
import type { StepRecord } from '../workflows/collaborator-scout/recorder.js';
import { buildScoutUsage } from '../observability/scout-usage.js';
import type { ScoutRepository } from './repository.js';
import {
  scoutOutputSchema,
  sourceEvidenceSchema,
  storedRecommendationSchema,
  hashRecord,
  recommendationSetHash,
} from './contracts.js';
import type { scoutInputSchema } from './contracts.js';
import type { z } from 'zod';

export function createScoutWorkflow(options: {
  repository: ScoutRepository;
  researchers: { offline: ResearcherProvider; live: ResearcherProvider };
  model?: () => ScoutModel;
  modelExecutionMode?: 'offline_replay' | 'live';
  rates?: RateTable | undefined;
  meteredHttp?: boolean;
  offlineAsOf?: string;
}) {
  return async (
    ctx: RequestContext,
    project: Project,
    input: z.infer<typeof scoutInputSchema>,
  ) => {
    const ref = { projectId: project.id, runId: ctx.runId };
    const controller = new AbortController();
    const signal = AbortSignal.any([ctx.signal, controller.signal]);
    const deadlineAt = ctx.deadlineAt ?? Date.now() + 60000;
    const executionMode: 'offline' | 'live' | 'offline_replay' =
      input.strategy === 'deterministic'
        ? input.mode === 'live'
          ? 'live'
          : 'offline'
        : (options.modelExecutionMode ?? 'live');
    if (executionMode === 'offline_replay' && input.mode !== 'offline')
      throw new ApplicationError('INVALID_INPUT');
    const requested = {
      ...(input.budgets?.httpAttempts !== undefined
        ? { httpAttempts: input.budgets.httpAttempts }
        : {}),
      ...(input.budgets?.modelInvocations !== undefined
        ? { modelInvocations: input.budgets.modelInvocations }
        : {}),
      ...(input.budgets?.combinedAttempts !== undefined
        ? { combinedAttempts: input.budgets.combinedAttempts }
        : {}),
      ...(input.budgets?.tokens !== undefined
        ? { tokens: input.budgets.tokens }
        : {}),
      ...(input.budgets?.spendMicroUsd !== undefined
        ? { spendMicroUsd: input.budgets.spendMicroUsd }
        : {}),
    };
    const ledger = createBudgetLedger({
      now: Date.now,
      deadlineAtMs: deadlineAt,
      requested,
      httpProvider: input.mode === 'offline' ? 'offline_fixture' : 'openalex',
      modelProvider:
        executionMode === 'offline_replay' ? 'offline_replay' : 'pretrained',
      ...(options.rates ? { rates: options.rates } : {}),
      meteredHttp: input.mode === 'live' && options.meteredHttp === true,
    });
    let model: ScoutModel | undefined, modelError: unknown;
    if (input.strategy === 'pretrained')
      try {
        model = options.model?.();
        if (!model) throw new ApplicationError('PROVIDER_UNAVAILABLE');
      } catch (error) {
        modelError = error;
      }
    const metadata = {
      schemaVersion: 1 as const,
      mode: input.mode,
      strategy: input.strategy,
      executionMode,
      strategyVersion:
        input.strategy === 'deterministic'
          ? 'scout-deterministic@1'
          : 'scout-adaptive@1',
      toolVersion: 'researcher-provider@1',
      ...(model
        ? {
            modelId: model.id,
            modelVersion: model.version,
            promptVersion: model.promptVersion,
            promptSha256: model.promptSha256,
          }
        : {}),
      configurationSha256: hashRecord({
        mode: input.mode,
        strategy: input.strategy,
        limit: input.limit,
        budgets: ledger.limits,
      }),
      pricingVersion: options.rates?.version ?? null,
      pricingSha256: options.rates?.sha256 ?? null,
      requestedBudgets: input.budgets,
      effectiveBudgets: ledger.limits,
    };
    await options.repository.begin(ctx, {
      ...ref,
      projectVersion: project.version,
      deadlineAt: new Date(deadlineAt),
      metadata,
    });
    // The existing synchronous core recorder feeds a bounded, serialized async durable writer.
    // Only the fixed metadata projection is retained; model rationale/prompt/payload are excluded.
    const storageContext = (): RequestContext => ({
      ...ctx,
      deadlineAt: deadlineAt + 3000,
      signal: AbortSignal.timeout(Math.max(1, deadlineAt + 3000 - Date.now())),
    });
    let queue = Promise.resolve(),
      storageFailed = false,
      closed = false,
      sequence = 0;
    const record = (step: StepRecord) => {
      if (closed) return;
      if (sequence >= 32) {
        storageFailed = true;
        controller.abort();
        return;
      }
      const seq = sequence++;
      const payload = {
        schemaVersion: 1 as const,
        recordedAt: new Date().toISOString(),
        sequence: seq,
        parentSequence: seq === 0 ? null : seq - 1,
        action: step.action,
        outcome: step.outcome,
        evidenceIds: [...step.evidenceIds],
        httpAttempts: step.httpAttempts,
        modelAttempts: step.modelAttempts,
        durationMs: step.durationMs,
        selectionPropensity: null,
        selectionPolicy: null,
      };
      queue = queue
        .then(() => options.repository.step(storageContext(), ref, payload))
        .catch(() => {
          storageFailed = true;
          controller.abort();
        });
    };
    const provider = options.researchers[input.mode];
    const trace = <T>(
      action: StepRecord['action'],
      work: () => Promise<T>,
    ): Promise<T> => {
      const started = Date.now(),
        before = ledger.snapshot();
      let failed = false;
      return work()
        .catch((error: unknown) => {
          failed = true;
          throw error;
        })
        .finally(() => {
          const after = ledger.snapshot();
          record({
            step: sequence,
            action,
            outcome: signal.aborted
              ? 'cancelled'
              : failed
                ? 'tool_failure'
                : 'ok',
            evidenceIds: [],
            httpAttempts: after.http.attempts - before.http.attempts,
            modelAttempts: 0,
            newEvidence: 0,
            durationMs: Date.now() - started,
          });
        });
    };
    const traced: ResearcherProvider = {
      mode: provider.mode,
      searchAuthors: (c, i) =>
        trace('search_authors', () => provider.searchAuthors(c, i)),
      getAuthor: (c, i) =>
        trace('inspect_author', () => provider.getAuthor(c, i)),
      listAuthorWorks: (c, i) =>
        trace('inspect_works', () => provider.listAuthorWorks(c, i)),
    };
    const asOf =
      input.mode === 'offline'
        ? (options.offlineAsOf ?? new Date().toISOString().slice(0, 10))
        : new Date().toISOString().slice(0, 10);
    let result: ScoutRunResult;
    try {
      if (modelError) throw modelError;
      const base = {
        project,
        provider: input.strategy === 'deterministic' ? traced : provider,
        ledger,
        asOf,
        observedAt: `${asOf}T12:00:00.000Z`,
        signal,
        limit: input.limit,
      };
      result =
        input.strategy === 'deterministic'
          ? await runDeterministicBaseline(base)
          : await runScout({
              ...base,
              model: model!,
              recorder: { record },
              now: Date.now,
            });
    } catch (error) {
      ledger.finalizePending(signal.aborted ? 'cancelled' : 'failure');
      result = {
        strategy: { id: 'scout', version: '1' },
        status: signal.aborted ? 'cancelled' : 'failed',
        stopReason: signal.aborted ? 'cancelled' : 'tool_failure',
        errorCode: signal.aborted
          ? 'OPERATION_CANCELLED'
          : safeError(error).code,
        recommendations: [],
        considered: [],
        evidence: [],
        warnings: [],
        usage: ledger.snapshot(),
      };
    }
    closed = true;
    await queue;
    if (storageFailed) throw new ApplicationError('STORAGE_UNAVAILABLE');
    const snapshot = ledger.snapshot();
    const usage = buildScoutUsage(
      ledger.observations(),
      { version: snapshot.ratesVersion, sha256: snapshot.ratesSha256 },
      {
        tokens: snapshot.tokens.unknownReserved,
        costUsd: snapshot.spendMicroUsd.unknownReserved / 1000000,
      },
    );
    const recommendations = result.recommendations.map(
      ({ explanation: _explanation, ...r }) => {
        void _explanation;
        return storedRecommendationSchema.parse({
          ...r,
          contentHash: hashRecord(r),
        });
      },
    );
    const output = scoutOutputSchema.parse({
      schemaVersion: 1,
      runId: ctx.runId,
      projectId: project.id,
      projectVersion: project.version,
      mode: input.mode,
      strategy: input.strategy,
      executionMode,
      status: result.status,
      stopReason: result.stopReason,
      ...(result.errorCode ? { errorCode: result.errorCode } : {}),
      recommendations,
      considered: result.considered,
      evidence: result.evidence.map(({ claim: _claim, ...e }) => {
        void _claim;
        return sourceEvidenceSchema.parse(e);
      }),
      usage,
      contentHash: recommendationSetHash(recommendations),
      durable: true,
      stale: false,
    });
    // Reconciliation has its own bounded storage signal: cancellation must not erase committed audit data.
    const saved = await options.repository.finish(
      storageContext(),
      output,
      ctx.transport ?? 'internal',
    );
    if (saved.errorCode && Object.hasOwn(errorStatus, saved.errorCode))
      throw new ApplicationError(saved.errorCode as keyof typeof errorStatus);
    return saved;
  };
}
