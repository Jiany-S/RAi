import { readFileSync } from 'node:fs';
import { createOfflinePaperProvider } from '../../src/connectors/openalex/offline.js';
import {
  profileSchema,
  projectSchema,
} from '../../src/domain/project-profile/contracts.js';
import { createRunContext } from '../../src/observability/context.js';
import { RADAR_STRATEGY_VERSION } from '../../src/workflows/research-radar/rank.js';
import { createRadarWorkflow } from '../../src/workflows/research-radar/workflow.js';
import { ndcgAtK, precisionAtK } from '../metrics/ranking.js';

const read = (name: string): unknown =>
  JSON.parse(
    readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8'),
  );
const fixture = read('radar-relevance-synthetic.json') as {
  id: string;
  recordedAt: string;
  works: unknown[];
  labels: Record<string, number>;
};
// Synthetic profile bound to a synthetic owner; nothing here is real project data.
const project = projectSchema.parse({
  ...profileSchema.parse(read('project-profile.json')),
  id: '00000000-0000-4000-8000-0000000000e1',
  ownerId: '00000000-0000-4000-8000-0000000000e2',
  version: 1,
  createdAt: fixture.recordedAt,
  updatedAt: fixture.recordedAt,
});

const radar = createRadarWorkflow({
  offline: createOfflinePaperProvider(fixture),
});
const output = await radar(
  {
    ...createRunContext(),
    actor: { subject: project.ownerId },
    signal: new AbortController().signal,
  },
  project,
  { projectId: project.id, mode: 'offline', limit: 10 },
);
const rankedGrades = output.recommendations.map(
  (recommendation) => fixture.labels[recommendation.paper.id] ?? 0,
);
const allGrades = Object.values(fixture.labels);
const metrics = [3, 5].flatMap((k) => [
  { name: `precision@${k}`, value: precisionAtK(rankedGrades, k) },
  { name: `ndcg@${k}`, value: ndcgAtK(rankedGrades, allGrades, k) },
]);
process.stdout.write(
  `${JSON.stringify({
    note: 'SYNTHETIC PLUMBING CHECK: invented works and labels; not evidence of research quality.',
    strategy: RADAR_STRATEGY_VERSION,
    fixture: fixture.id,
    retrieved: output.recommendations.length,
    ranking: output.recommendations.map((r) => r.paper.id),
    metrics,
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
  })}\n`,
);
