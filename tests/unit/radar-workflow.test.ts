import { expect, it, vi } from 'vitest';
import type {
  PaperProvider,
  PaperSearchResult,
} from '../../src/connectors/papers.js';
import { createRadarWorkflow } from '../../src/workflows/research-radar/workflow.js';
import { RADAR_STRATEGY_VERSION } from '../../src/workflows/research-radar/rank.js';
import { workflowOutputs } from '../../src/workflows/contracts.js';
import type { Project } from '../../src/domain/project-profile/contracts.js';
import { alice, context, profile } from '../helpers/platform.js';
import { paper } from '../helpers/radar.js';

const project: Project = {
  ...profile,
  id: '20000000-0000-4000-8000-000000000001',
  ownerId: alice.subject,
  version: 4,
  createdAt: '2026-10-10T00:00:00Z',
  updatedAt: '2026-10-10T00:00:00Z',
};
function result(
  mode: 'live' | 'offline',
  overrides: Partial<PaperSearchResult> = {},
): PaperSearchResult {
  return {
    mode,
    status: 'complete',
    warnings: [],
    papers: [paper('W2', 'microscopy'), paper('W1', 'microscopy vision')],
    publicationDates: {},
    usage:
      mode === 'live'
        ? { provider: 'openalex', retries: 1, costUsd: 0.25 }
        : { provider: 'offline_fixture', retries: 0, costUsd: 0 },
    retrieval: {
      requests: 1,
      pages: 1,
      durationMs: 3,
      duplicates: 0,
      invalidRecords: 0,
      incompleteRecords: 0,
    },
    ...overrides,
  };
}
function fake(
  mode: 'live' | 'offline',
  overrides?: Partial<PaperSearchResult>,
) {
  const search = vi.fn().mockResolvedValue(result(mode, overrides));
  return { provider: { mode, search } satisfies PaperProvider, search };
}
const input = (mode: 'live' | 'offline', limit = 10) =>
  ({ projectId: project.id, mode, limit }) as const;

it('keeps partial retrieval status and warnings visible without discarding usable papers', async () => {
  const offline = fake('offline', {
    status: 'partial',
    warnings: ['INVALID_RECORDS', 'PAGE_LIMIT'],
  });
  const output = await createRadarWorkflow({ offline: offline.provider })(
    context(),
    project,
    input('offline'),
  );
  expect(output.retrieval).toEqual({
    status: 'partial',
    warnings: ['INVALID_RECORDS', 'PAGE_LIMIT'],
  });
  expect(output.recommendations).toHaveLength(2);
  expect(workflowOutputs.radar.safeParse(output).success).toBe(true);
});

it('rejects inconsistent success/warning provider metadata', async () => {
  const offline = fake('offline', {
    status: 'complete',
    warnings: ['RATE_LIMITED'],
  });
  await expect(
    createRadarWorkflow({ offline: offline.provider })(
      context(),
      project,
      input('offline'),
    ),
  ).rejects.toMatchObject({ code: 'OUTPUT_INVALID' });
});

it('routes by mode without using the other provider', async () => {
  const live = fake('live');
  const offline = fake('offline');
  const radar = createRadarWorkflow({
    live: live.provider,
    offline: offline.provider,
  });
  const off = await radar(context(), project, input('offline'));
  expect(off.mode).toBe('offline');
  expect(live.search).not.toHaveBeenCalled();
  const on = await radar(context(), project, input('live'));
  expect(on.mode).toBe('live');
  expect(offline.search).toHaveBeenCalledTimes(1);
});

it('does not fall back to offline when live is not configured', async () => {
  const offline = fake('offline');
  const radar = createRadarWorkflow({ offline: offline.provider });
  await expect(radar(context(), project, input('live'))).rejects.toMatchObject({
    code: 'WORKFLOW_UNAVAILABLE',
  });
  expect(offline.search).not.toHaveBeenCalled();
});

it('rejects a provider whose mode does not match its slot', async () => {
  const wrong = fake('live');
  const radar = createRadarWorkflow({ offline: wrong.provider });
  await expect(
    radar(context(), project, input('offline')),
  ).rejects.toMatchObject({ code: 'WORKFLOW_UNAVAILABLE' });
  expect(wrong.search).not.toHaveBeenCalled();
});

it('queries with keywords and methods and over-fetches candidates', async () => {
  const offline = fake('offline');
  await createRadarWorkflow({ offline: offline.provider })(
    context(),
    project,
    input('offline', 5),
  );
  expect(offline.search).toHaveBeenCalledWith(
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
    { query: 'microscopy computer vision', limit: 15 },
  );
  await createRadarWorkflow({ offline: offline.provider })(
    context(),
    project,
    input('offline', 40),
  );
  expect(offline.search.mock.calls[1]![1].limit).toBe(50);
});

it('copies usage unchanged and echoes project id and version', async () => {
  const live = fake('live');
  const radar = createRadarWorkflow({
    live: live.provider,
    offline: fake('offline').provider,
  });
  const output = await radar(context(), project, input('live'));
  expect(output.usage).toEqual({
    provider: 'openalex',
    retries: 1,
    costUsd: 0.25,
  });
  expect(output.projectId).toBe(project.id);
  expect(output.projectVersion).toBe(4);
  expect(output.strategyVersion).toBe(RADAR_STRATEGY_VERSION);
});

it('returns ranked output that satisfies the radar contract', async () => {
  const radar = createRadarWorkflow({ offline: fake('offline').provider });
  const output = await radar(context(), project, input('offline', 1));
  expect(workflowOutputs.radar.safeParse(output).success).toBe(true);
  expect(output.recommendations.map((r) => r.paper.id)).toEqual(['W1']);
});
