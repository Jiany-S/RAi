import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createRunContext } from '../../src/observability/context.js';
import {
  SCOUT_PROMPT_SHA256,
  SCOUT_PROMPT_VERSION,
} from '../../src/workflows/collaborator-scout/observation.js';
import { createBedrockScoutModelFromEnv } from '../../src/workflows/collaborator-scout/model.js';
import { loadOperatorPricing } from '../../src/scout/pricing.js';
import { evaluate } from './evaluate.js';
import { loadLab, scoreLab, sha256 } from '../benchmarks/rai-lab/benchmark.js';
import {
  createLabStrategy,
  LAB_MODEL_VERSION,
  type LabArm,
  type LabDecision,
} from '../benchmarks/rai-lab/strategy.js';
import type { EvaluationCase } from '../types.js';

export async function runLab(options: {
  split: 'development' | 'held-out';
  mode: 'replay' | 'real' | 'offline';
  modelId?: string;
  modelRevision?: string;
  pricingFile?: string;
}) {
  if (options.split === 'held-out' && options.mode === 'replay')
    throw new Error('HELD_OUT_REPLAY_FORBIDDEN');
  if (
    options.mode === 'real' &&
    (!options.modelId || !options.modelRevision || !options.pricingFile)
  )
    throw new Error('EXPLICIT_MODEL_REVISION_AND_PRICING_REQUIRED');
  const data = await loadLab(options.split);
  const rates =
    options.mode === 'real'
      ? loadOperatorPricing(options.pricingFile, options.modelId)
      : undefined;
  if (options.mode === 'real' && !rates?.model)
    throw new Error('VERIFIED_PRICING_REQUIRED');
  const cases: EvaluationCase<(typeof data.inputs)[number], LabDecision>[] =
    data.inputs.map((input) => ({
      id: input.id,
      split: options.split,
      provenance: 'synthetic',
      input,
      expected: { label: data.labels.find((l) => l.id === input.id)! },
    }));
  const reports = [];
  const arms: LabArm[] =
    options.mode === 'offline'
      ? ['deterministic']
      : ['deterministic', 'single-pass', 'adaptive'];
  for (const arm of arms) {
    const mode = arm === 'deterministic' ? 'offline' : options.mode;
    const execution = createLabStrategy({
      arm,
      mode,
      asOf: data.manifest.asOf,
      ...(rates ? { rates } : {}),
      ...(mode === 'real'
        ? {
            modelFactory: () =>
              createBedrockScoutModelFromEnv({
                ...process.env,
                BEDROCK_SCOUT_MODEL_ID: options.modelId,
              }),
          }
        : {}),
    });
    const results = await evaluate(
      execution.strategy,
      cases,
      {
        ...createRunContext('rai-lab-evaluation'),
        signal: new AbortController().signal,
      },
      (actual, expected) => scoreLab(actual.run, expected.label!).taskSuccess,
      {
        repetitions: mode === 'real' ? 3 : 1,
        metadata: {
          schemaVersion: 1,
          fixtureVersion: data.manifest.id,
          configurationSha256: data.manifestSha256,
          toolVersion: 'researcher-provider@1',
          ...(arm !== 'deterministic'
            ? {
                provider: mode === 'real' ? 'pretrained' : 'offline_replay',
                modelId: options.modelId ?? 'offline-replay',
                modelRevision: options.modelRevision ?? LAB_MODEL_VERSION,
                promptVersion: SCOUT_PROMPT_VERSION,
                promptSha256: SCOUT_PROMPT_SHA256,
                sampling: { temperature: 0 },
              }
            : {}),
          ...(rates
            ? { pricingVersion: rates.version, pricingSha256: rates.sha256 }
            : {}),
        },
      },
    );
    const rows = results.map((result) => {
      const record = execution.records.get(result.runId),
        label = data.labels.find((l) => l.id === result.caseId)!;
      return {
        caseId: result.caseId,
        category: label.category,
        repetition: result.repetition,
        runId: result.runId,
        terminalState: result.terminalState,
        stopReason: record?.run.stopReason ?? null,
        errorCode: result.errorCode ?? record?.run.errorCode ?? null,
        telemetryErrorCode: result.telemetryErrorCode ?? null,
        taskSuccess: result.passed && scoreLab(record?.run, label).taskSuccess,
        metrics: scoreLab(record?.run, label),
        durationMs: result.durationMs,
        accounting: result.accounting,
        usage: result.usage,
        attempts: result.attempts,
        scoutUsage: record?.usage ?? null,
        steps: record?.steps ?? [],
        toolCalls: record?.toolCalls ?? [],
        modelActions: record?.modelActions ?? [],
        recommendations:
          record?.run.recommendations.map((r) => ({
            researcherId: r.researcherId,
            rank: r.rank,
            fit: r.fit.class,
            evidenceIds: r.evidenceIds,
          })) ?? [],
      };
    });
    const percent = (q: number) => {
      const a = rows.map((r) => r.durationMs).sort((a, b) => a - b);
      return a[Math.max(0, Math.ceil(q * a.length) - 1)] ?? null;
    };
    const recommended = rows.reduce((s, r) => s + r.metrics.recommendations, 0);
    reports.push({
      strategy: execution.strategy.id,
      version: execution.strategy.version,
      mode,
      metadata: results[0]?.metadata ?? null,
      cases: rows,
      summary: {
        scheduled: cases.length * (mode === 'real' ? 3 : 1),
        recorded: rows.length,
        taskSuccesses: rows.filter((r) => r.taskSuccess).length,
        factualErrors: rows.reduce((s, r) => s + r.metrics.factualErrors, 0),
        identityPrecision: recommended
          ? rows.reduce((s, r) => s + r.metrics.validIdentities, 0) /
            recommended
          : null,
        recommendations: recommended,
        sourceSupport: recommended
          ? rows.reduce((s, r) => s + r.metrics.supported, 0) / recommended
          : null,
        fit: rows
          .filter((r) => r.metrics.fitGrade !== null)
          .map((r) => ({
            caseId: r.caseId,
            grade: r.metrics.fitGrade,
            ndcg: r.metrics.ndcg,
          })),
        failures: rows.filter((r) =>
          ['failed', 'cancelled', 'timed_out', 'budget_exhausted'].includes(
            r.terminalState,
          ),
        ).length,
        recovery: rows
          .filter((r) => r.category === 'failure_recovery')
          .map((r) => ({ caseId: r.caseId, success: r.taskSuccess })),
        latencyMs: { p50: percent(0.5), p95: percent(0.95) },
        categories: [...new Set(rows.map((r) => r.category))].map(
          (category) => ({
            category,
            count: rows.filter((r) => r.category === category).length,
            taskSuccesses: rows.filter(
              (r) => r.category === category && r.taskSuccess,
            ).length,
          }),
        ),
      },
    });
  }
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim();
  return {
    schemaVersion: 1,
    benchmark: data.manifest.id,
    provenance: 'synthetic',
    split: options.split,
    manifestSha256: data.manifestSha256,
    sourceCommit: revision,
    dirty:
      execFileSync('git', ['status', '--porcelain'], {
        encoding: 'utf8',
      }).trim().length > 0,
    lockfileSha256: sha256(await readFile('pnpm-lock.yaml', 'utf8')),
    node: process.version,
    realModelComparisons:
      options.mode === 'real' ? 'measured_attempts_in_report' : 'unmeasured',
    unmeasuredComparisons:
      options.mode === 'real'
        ? []
        : ['scout-single-pass', 'scout-adaptive'].map((strategy) => ({
            strategy,
            mode: 'real',
            status: 'unmeasured',
            cases: cases.length,
            repetitions: 3,
            reason:
              'No explicitly selected real-model execution; replay is synthetic engineering evidence.',
          })),
    limitations:
      'Author-written synthetic cases and replays measure controlled engineering behavior, not expert usefulness or real-model quality.',
    reports,
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const args = process.argv.slice(2),
    flags = new Set(['--held-out-final', '--offline', '--real-model']);
  const value = (name: string) => {
    const i = args.indexOf(name);
    return i < 0 ? undefined : args[i + 1];
  };
  for (let i = 0; i < args.length; i++)
    if (flags.has(args[i]!)) continue;
    else if (
      ['--model-id', '--revision', '--pricing', '--output'].includes(args[i]!)
    ) {
      if (!args[++i] || args[i]!.startsWith('--'))
        throw new Error('INVALID_LAB_ARGUMENTS');
    } else throw new Error('INVALID_LAB_ARGUMENTS');
  if (args.includes('--offline') && args.includes('--real-model'))
    throw new Error('INVALID_LAB_MODE');
  const split = args.includes('--held-out-final') ? 'held-out' : 'development';
  const mode = args.includes('--real-model')
    ? 'real'
    : args.includes('--offline') || split === 'held-out'
      ? 'offline'
      : 'replay';
  const report = await runLab({
    split,
    mode,
    ...(value('--model-id') ? { modelId: value('--model-id')! } : {}),
    ...(value('--revision') ? { modelRevision: value('--revision')! } : {}),
    ...(value('--pricing') ? { pricingFile: value('--pricing')! } : {}),
  });
  const output = JSON.stringify(report, null, 2) + '\n';
  if (value('--output')) await writeFile(value('--output')!, output);
  else process.stdout.write(output);
}
