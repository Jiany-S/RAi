import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { createWorkspaceFixture } from '../../src/workspace/fixture.js';
import type {
  PaperProvider,
  PaperSearchResult,
} from '../../src/connectors/papers.js';
import { ApplicationError } from '../../src/domain/errors.js';

const origin = 'http://127.0.0.1:4317';
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

const paper = (id: string, title: string) => ({
  id,
  title: { trust: 'untrusted' as const, text: title, source: id },
  authors: ['A. Researcher'],
  year: 2025,
  url: id,
  sources: [
    {
      kind: 'openalex',
      reference: id,
      recordedAt: '2026-11-01T00:00:00.000Z',
      url: id,
    },
  ],
});
const result = (titles: string[]): PaperSearchResult => ({
  mode: 'live',
  status: 'complete',
  warnings: [],
  papers: titles.map((t, i) =>
    paper('https://openalex.org/W' + (i + 1), t),
  ) as PaperSearchResult['papers'],
  publicationDates: {},
  usage: { provider: 'openalex', retries: 0 },
  retrieval: {
    requests: 1,
    pages: 1,
    durationMs: 1,
    duplicates: 0,
    invalidRecords: 0,
    incompleteRecords: 0,
  },
});

async function start(provider: PaperProvider, cachePath?: string) {
  const f = createWorkspaceFixture(
    origin,
    new URL('../../web/', import.meta.url),
    {
      liveRadar: { provider, ...(cachePath ? { cachePath } : {}) },
    },
  );
  const login = await f.app.inject({
    method: 'POST',
    url: '/fixture/session',
    headers: { origin },
    payload: { user: 'alice' },
  });
  const cookie = String(login.headers['set-cookie']).split(';')[0]!;
  const session = (
    await f.app.inject({ url: '/workspace-api/session', headers: { cookie } })
  ).json<{ csrfToken: string }>();
  const headers = { cookie, origin, 'x-csrf-token': session.csrfToken };
  const projects = (
    await f.app.inject({ url: '/workspace-api/projects', headers })
  ).json<{ id: string; version: number; title: string }[]>();
  return { ...f, headers, project: projects[0]! };
}
const runRadar = (f: Awaited<ReturnType<typeof start>>) =>
  f.app.inject({
    method: 'POST',
    url: `/workspace-api/projects/${f.project.id}/run/radar`,
    headers: f.headers,
    payload: { expectedProjectVersion: f.project.version },
  });

it('announces live Radar in bootstrap and gives Alice the RAG profile only in that mode', async () => {
  const f = await start({ mode: 'live', search: async () => result([]) });
  try {
    const boot = await f.app.inject({ url: '/workspace-api/bootstrap' });
    expect(boot.json()).toMatchObject({ mode: 'fixture', liveRadar: true });
    expect(f.project.title).toBe('RAG faithfulness study');
  } finally {
    await f.app.close();
  }
  const plain = createWorkspaceFixture(
    origin,
    new URL('../../web/', import.meta.url),
  );
  try {
    const boot = await plain.app.inject({ url: '/workspace-api/bootstrap' });
    expect(boot.json()).not.toHaveProperty('liveRadar');
  } finally {
    await plain.app.close();
  }
});

it('runs Radar through the provider using only keywords and methods, and returns explained evidence', async () => {
  const queries: string[] = [];
  const provider: PaperProvider = {
    mode: 'live',
    async search(_context, input) {
      queries.push(input.query);
      return result([
        'Faithfulness of retrieval-augmented generation to its sources',
        'An unrelated paper about birds',
      ]);
    },
  };
  const f = await start(provider);
  try {
    const response = await runRadar(f);
    expect(response.statusCode).toBe(200);
    const body = response.json<Record<string, unknown>>();
    expect(body.mode).toBe('live');
    expect(body.status).toBe('complete');
    const recs = body.recommendations as {
      paper: { title: { text: string } };
      explanation: { text: string };
      evidence: unknown[];
    }[];
    expect(recs[0]!.paper.title.text).toContain('Faithfulness');
    expect(recs[0]!.explanation.text.length).toBeGreaterThan(0);
    expect(recs[0]!.evidence.length).toBeGreaterThan(0);
    expect(recs.map((r) => r.paper.title.text)).not.toContain(
      'An unrelated paper about birds',
    );
    expect(queries).toHaveLength(1);
    // The aim text is never part of the outgoing query.
    expect(queries[0]).not.toContain('Measure how faithful');
    expect(queries[0]).toContain('faithfulness');
  } finally {
    await f.app.close();
  }
});

it('shows the last successful result, labelled as recorded, when the live search fails', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rai-live-'));
  dirs.push(dir);
  const cachePath = join(dir, 'cache.json');
  let fail = false;
  const provider: PaperProvider = {
    mode: 'live',
    async search() {
      if (fail) throw new ApplicationError('WORKFLOW_UNAVAILABLE');
      return result(['Faithfulness of retrieval-augmented generation']);
    },
  };
  const f = await start(provider, cachePath);
  try {
    expect((await runRadar(f)).json<{ mode: string }>().mode).toBe('live');
    fail = true;
    const recorded = (await runRadar(f)).json<{
      mode: string;
      summary: string;
      recommendations: unknown[];
    }>();
    expect(recorded.mode).toBe('recorded');
    expect(recorded.summary).toContain('live search failed');
    expect(recorded.recommendations.length).toBeGreaterThan(0);
  } finally {
    await f.app.close();
  }
});

it('fails clearly with no recorded result when the live search fails and nothing was recorded', async () => {
  const provider: PaperProvider = {
    mode: 'live',
    async search() {
      throw new ApplicationError('WORKFLOW_UNAVAILABLE');
    },
  };
  const f = await start(provider);
  try {
    expect((await runRadar(f)).statusCode).toBeGreaterThanOrEqual(400);
  } finally {
    await f.app.close();
  }
});
