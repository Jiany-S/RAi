import { expect, it, vi } from 'vitest';
import type {
  PaperProvider,
  PaperSearchResult,
} from '../../src/connectors/papers.js';
import { ApplicationError } from '../../src/domain/errors.js';
import type { Project } from '../../src/domain/project-profile/contracts.js';
import { createRadarWorkflow } from '../../src/workflows/research-radar/workflow.js';
import * as rank from '../../src/workflows/research-radar/rank.js';
import { alice, context, profile } from '../helpers/platform.js';
import { paper } from '../helpers/radar.js';

vi.mock('../../src/workflows/research-radar/rank.js', async (original) => {
  const actual = await original<typeof rank>();
  return { ...actual, rankPapers: vi.fn(actual.rankPapers) };
});

const project: Project = {
  ...profile,
  id: '20000000-0000-4000-8000-000000000001',
  ownerId: alice.subject,
  version: 1,
  createdAt: '2026-10-10T00:00:00Z',
  updatedAt: '2026-10-10T00:00:00Z',
};
const input = { projectId: project.id, mode: 'offline', limit: 5 } as const;
const okResult: PaperSearchResult = {
  mode: 'offline',
  status: 'complete',
  warnings: [],
  papers: [paper('W1', 'microscopy')],
  publicationDates: {},
  usage: { provider: 'offline_fixture', retries: 0, costUsd: 0 },
  retrieval: {
    requests: 0,
    pages: 0,
    durationMs: 0,
    duplicates: 0,
    invalidRecords: 0,
    incompleteRecords: 0,
  },
};
const withSearch = (search: PaperProvider['search']) =>
  createRadarWorkflow({ offline: { mode: 'offline', search } });

it.each(['RATE_LIMITED', 'PROVIDER_UNAVAILABLE'] as const)(
  'propagates %s from the provider',
  async (code) => {
    const radar = withSearch(
      vi.fn().mockRejectedValue(new ApplicationError(code)),
    );
    await expect(radar(context(), project, input)).rejects.toMatchObject({
      code,
    });
  },
);

it('fails with OPERATION_CANCELLED before searching when already aborted', async () => {
  const search = vi.fn().mockResolvedValue(okResult);
  const controller = new AbortController();
  controller.abort();
  await expect(
    withSearch(search)(
      { ...context(), signal: controller.signal },
      project,
      input,
    ),
  ).rejects.toMatchObject({ code: 'OPERATION_CANCELLED' });
  expect(search).not.toHaveBeenCalled();
});

it('fails with OPERATION_CANCELLED when aborted during search and does not rank', async () => {
  vi.mocked(rank.rankPapers).mockClear();
  const controller = new AbortController();
  const search = vi.fn().mockImplementation(async () => {
    controller.abort();
    return okResult;
  });
  await expect(
    withSearch(search)(
      { ...context(), signal: controller.signal },
      project,
      input,
    ),
  ).rejects.toMatchObject({ code: 'OPERATION_CANCELLED' });
  expect(rank.rankPapers).not.toHaveBeenCalled();
});

it('keeps recommendations from a partial provider result', async () => {
  const search = vi.fn().mockResolvedValue({
    ...okResult,
    status: 'partial',
    warnings: ['INVALID_RECORDS', 'RATE_LIMITED'],
  } satisfies PaperSearchResult);
  const output = await withSearch(search)(context(), project, input);
  expect(output.recommendations.map((r) => r.paper.id)).toEqual(['W1']);
});

it('rejects a provider result that reports a different mode', async () => {
  const search = vi.fn().mockResolvedValue({ ...okResult, mode: 'live' });
  await expect(
    withSearch(search)(context(), project, input),
  ).rejects.toMatchObject({ code: 'OUTPUT_INVALID' });
});
