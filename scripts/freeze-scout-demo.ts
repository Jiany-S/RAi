/** Explicit synthetic DEVELOPMENT replay authoring; never imports final benchmark cases/labels. */
import { readFile, writeFile } from 'node:fs/promises';
import { createOfflineResearcherProvider } from '../src/connectors/openalex/researcher-offline.js';
import { projectSchema } from '../src/domain/project-profile/contracts.js';
import { createBudgetLedger } from '../src/workflows/collaborator-scout/budget.js';
import { runScout } from '../src/workflows/collaborator-scout/workflow.js';
import {
  hashObservation,
  SCOUT_PROMPT_VERSION,
  SCOUT_PROMPT_SHA256,
} from '../src/workflows/collaborator-scout/observation.js';
import { parseAction } from '../src/workflows/collaborator-scout/actions.js';
import {
  replayRecordSchema,
  type ReplayRecord,
} from '../src/workflows/collaborator-scout/replay.js';
const profile = JSON.parse(
  await readFile('evals/fixtures/scout-demo-profile.json', 'utf8'),
) as Record<string, unknown>;
const project = projectSchema.parse({
  ...profile,
  id: '20000000-0000-4000-8000-000000000001',
  ownerId: '10000000-0000-4000-8000-000000000001',
  version: 1,
  createdAt: '2026-10-21T12:00:00.000Z',
  updatedAt: '2026-10-21T12:00:00.000Z',
});
const provider = createOfflineResearcherProvider(
  JSON.parse(
    await readFile('evals/fixtures/scout-demo-researchers.json', 'utf8'),
  ),
);
const records: ReplayRecord[] = [];
const ledger = createBudgetLedger({
  now: Date.now,
  deadlineAtMs: Date.now() + 60000,
  httpProvider: 'offline_fixture',
  modelProvider: 'offline_replay',
});
const result = await runScout({
  project,
  provider,
  ledger,
  asOf: '2026-10-21',
  observedAt: '2026-10-21T12:00:00.000Z',
  signal: new AbortController().signal,
  limit: 1,
  now: Date.now,
  recorder: { record() {} },
  model: {
    id: 'synthetic-authoring',
    version: 'scout-demo-v1',
    promptVersion: SCOUT_PROMPT_VERSION,
    promptSha256: SCOUT_PROMPT_SHA256,
    async decide(_context, observation, budget) {
      const action = parseAction(
        observation.step === 0
          ? {
              action: 'search_authors',
              keywordIndexes: [0],
              methodIndexes: [],
              limit: 1,
              rationale:
                'Synthetic development replay: discover a public candidate',
            }
          : observation.step === 1
            ? {
                action: 'inspect_author',
                authorId: observation.authors[0]!.id,
                rationale: 'Synthetic development replay: inspect identity',
              }
            : {
                action: 'inspect_works',
                authorId: observation.authors[0]!.id,
                since: observation.window.start,
                limit: 5,
                rationale: 'Synthetic development replay: inspect evidence',
              },
      );
      const reservation = budget.reserveModel({
        inputTokensUpperBound: 100,
        maxOutputTokens: 20,
        paid: false,
      });
      if (!reservation.ok) throw new Error('Synthetic replay budget refused');
      records.push(
        replayRecordSchema.parse({
          schemaVersion: 1,
          caseId: 'scout-demo',
          step: observation.step,
          observationSha256: hashObservation(observation),
          strategyVersion: '1',
          modelVersion: 'scout-demo-v1',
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
      budget.settleModel(
        reservation.ticket,
        { outcome: 'success', inputTokens: 100, outputTokens: 20 },
        'synthetic',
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
  },
});
if (result.status !== 'completed' || result.recommendations.length !== 1)
  throw new Error(`Synthetic fixture failed: ${result.status}`);
await writeFile(
  'evals/fixtures/scout-demo-replay.jsonl',
  records.map((r) => JSON.stringify(r)).join('\n') + '\n',
);
process.stdout.write(
  JSON.stringify({
    fixture: 'scout-demo',
    decisions: records.length,
    provenance: 'synthetic',
    realModel: false,
  }) + '\n',
);
