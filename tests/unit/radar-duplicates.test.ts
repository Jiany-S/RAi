import { expect, it, vi } from 'vitest';
import type { PaperSearchResult } from '../../src/connectors/papers.js';
import { rankPapers } from '../../src/workflows/research-radar/rank.js';
import { createRadarWorkflow } from '../../src/workflows/research-radar/workflow.js';
import { workflowOutputs } from '../../src/workflows/contracts.js';
import { alice, context, profile } from '../helpers/platform.js';
import { paper } from '../helpers/radar.js';

it('recommends a repeated paper id once and keeps the first occurrence', () => {
  const ranked = rankPapers(
    [
      paper('A', 'microscopy vision'),
      paper('B', 'microscopy'),
      paper('A', 'unrelated geology'),
    ],
    profile,
    10,
  );
  expect(ranked.map((r) => r.paper.id)).toEqual(['A', 'B']);
  // The first record's text decided the score; the later, weaker duplicate is ignored.
  expect(ranked[0]!.paper.title.text).toBe('microscopy vision');
  expect(ranked[0]!.score).toBe(10);
});

it('does not let a later, higher-scoring duplicate replace the first occurrence', () => {
  const ranked = rankPapers(
    [paper('A', 'geology', 'microscopy'), paper('A', 'microscopy vision')],
    profile,
    10,
  );
  expect(ranked).toHaveLength(1);
  expect(ranked[0]!.score).toBe(3);
});

it('does not let duplicates use up the limit', () => {
  const ranked = rankPapers(
    [
      paper('A', 'microscopy vision'),
      paper('A', 'microscopy vision'),
      paper('B', 'microscopy'),
    ],
    profile,
    2,
  );
  expect(ranked.map((r) => r.paper.id)).toEqual(['A', 'B']);
});

it('handles a list made only of duplicates and an empty list', () => {
  expect(
    rankPapers([paper('A', 'cells'), paper('A', 'cells')], profile, 5),
  ).toHaveLength(1);
  expect(rankPapers([], profile, 5)).toEqual([]);
});

it('stays deterministic when duplicates are present', () => {
  const papers = [
    paper('B', 'cells'),
    paper('A', 'microscopy'),
    paper('B', 'cells'),
  ];
  expect(rankPapers(papers, profile, 5)).toEqual(
    rankPapers(papers, profile, 5),
  );
});

it('returns schema-valid workflow output when a provider repeats a paper', async () => {
  const result: PaperSearchResult = {
    mode: 'offline',
    status: 'complete',
    warnings: [],
    papers: [
      paper('A', 'microscopy'),
      paper('A', 'microscopy'),
      paper('B', 'cells'),
    ],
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
  const radar = createRadarWorkflow({
    offline: { mode: 'offline', search: vi.fn().mockResolvedValue(result) },
  });
  const output = await radar(
    context(),
    {
      ...profile,
      id: '20000000-0000-4000-8000-000000000001',
      ownerId: alice.subject,
      version: 1,
      createdAt: '2026-10-10T00:00:00Z',
      updatedAt: '2026-10-10T00:00:00Z',
    },
    {
      projectId: '20000000-0000-4000-8000-000000000001',
      mode: 'offline',
      limit: 10,
    },
  );
  expect(output.recommendations.map((r) => r.paper.id)).toEqual(['A', 'B']);
  expect(workflowOutputs.radar.safeParse(output).success).toBe(true);
});
