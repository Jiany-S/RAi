/** Explicit development authoring only. Never loads labels or the held-out split. */
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import {
  labInputSchema,
  LAB_ROOT,
  sha256,
} from '../evals/benchmarks/rai-lab/benchmark.js';
import {
  createLabStrategy,
  LAB_MODEL_VERSION,
  DEVELOPMENT_IDS,
} from '../evals/benchmarks/rai-lab/strategy.js';
import { parseAction } from '../src/workflows/collaborator-scout/actions.js';
import {
  hashObservation,
  SCOUT_PROMPT_VERSION,
  SCOUT_PROMPT_SHA256,
} from '../src/workflows/collaborator-scout/observation.js';
import {
  replayRecordSchema,
  type ReplayRecord,
} from '../src/workflows/collaborator-scout/replay.js';
import { createRunContext } from '../src/observability/context.js';
import type { ScoutModel } from '../src/workflows/collaborator-scout/model.js';
const raw = JSON.parse(
  await readFile(new URL('development-inputs.json', LAB_ROOT), 'utf8'),
) as { cases: unknown };
const inputs = z.array(labInputSchema).parse(raw.cases);
await mkdir(new URL('replays/', LAB_ROOT), { recursive: true });
const pins: Record<string, string> = {};
for (const arm of ['single-pass', 'adaptive'] as const)
  for (const input of inputs) {
    if (!DEVELOPMENT_IDS.has(input.id)) throw new Error('DEVELOPMENT_ONLY');
    const records: ReplayRecord[] = [];
    const model: ScoutModel = {
      id: 'synthetic-authoring',
      version: LAB_MODEL_VERSION,
      promptVersion: SCOUT_PROMPT_VERSION,
      promptSha256: SCOUT_PROMPT_SHA256,
      async decide(_context, o, ledger) {
        const rationale =
          'Scripted synthetic development decision; not real-model output.';
        const eligible = o.inspected.filter(
          (c) =>
            c.identity === 'supported' &&
            c.prior !== 'excluded_by_user' &&
            ['similar', 'complementary'].includes(c.fit ?? ''),
        );
        const uninspected = o.authors.find((a) => !a.inspected);
        const withoutWorks = o.inspected.find(
          (c) =>
            !c.works.length &&
            !o.history.some((h) => h.action === 'inspect_works'),
        );
        const decision =
          arm === 'single-pass'
            ? eligible.length
              ? {
                  action: 'finish',
                  recommendations: eligible.map((c) => ({
                    authorId: c.id,
                    evidenceIds: c.evidence.slice(0, 20),
                  })),
                  rationale,
                }
              : {
                  action: 'abstain',
                  reason: 'INSUFFICIENT_EVIDENCE',
                  rationale,
                }
            : !o.authors.length &&
                (o.step === 0 || o.history.at(-1)?.outcome === 'tool_failure')
              ? {
                  action: 'search_authors',
                  keywordIndexes: o.need.keywords.map((k) => k.i),
                  methodIndexes: o.need.methods.map((m) => m.i),
                  limit: 10,
                  rationale,
                }
              : uninspected
                ? {
                    action: 'inspect_author',
                    authorId: uninspected.id,
                    rationale,
                  }
                : withoutWorks
                  ? {
                      action: 'inspect_works',
                      authorId: withoutWorks.id,
                      since: o.window.start,
                      limit: 5,
                      rationale,
                    }
                  : eligible.length
                    ? {
                        action: 'finish',
                        recommendations: eligible.map((c) => ({
                          authorId: c.id,
                          evidenceIds: c.evidence.slice(0, 20),
                        })),
                        rationale,
                      }
                    : {
                        action: 'abstain',
                        reason: o.authors.length
                          ? 'INSUFFICIENT_EVIDENCE'
                          : 'NO_CANDIDATES',
                        rationale,
                      };
        const action = parseAction(decision);
        const reserved = ledger.reserveModel({
          inputTokensUpperBound: 100,
          maxOutputTokens: 20,
          paid: false,
        });
        if (!reserved.ok) throw new Error('REPLAY_BUDGET');
        ledger.settleModel(
          reserved.ticket,
          { outcome: 'success', inputTokens: 100, outputTokens: 20 },
          'synthetic',
        );
        records.push(
          replayRecordSchema.parse({
            schemaVersion: 1,
            caseId: input.id,
            step: o.step,
            observationSha256: hashObservation(o),
            strategyVersion: '1',
            modelVersion: LAB_MODEL_VERSION,
            promptVersion: SCOUT_PROMPT_VERSION,
            decision: action,
            usage: {
              provider: 'offline_replay',
              provenance: 'synthetic',
              inputTokens: 100,
              outputTokens: 20,
            },
          }),
        );
        return {
          action,
          usage: {
            provider: 'offline_replay',
            provenance: 'synthetic',
            retries: 0,
            inputTokens: 100,
            outputTokens: 20,
          },
        };
      },
    };
    const { strategy } = createLabStrategy({
      arm,
      mode: 'replay',
      asOf: '2026-10-24',
      modelFactory: () => model,
    });
    // No labels or scoring: capture observable policy decisions only.
    await strategy.decide(input, {
      ...createRunContext('rai-lab-authoring'),
      signal: new AbortController().signal,
    });
    if (records.length) {
      const path = `${arm}-${input.id}.jsonl`,
        text = records.map((r) => JSON.stringify(r)).join('\n') + '\n';
      await writeFile(new URL(`replays/${path}`, LAB_ROOT), text);
      pins[path] = sha256(text);
    }
  }
await writeFile(
  new URL('replays/manifest.json', LAB_ROOT),
  JSON.stringify(pins, null, 2) + '\n',
);
