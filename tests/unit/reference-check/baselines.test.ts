import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bm25Topical } from '../../../evals/baselines/reference-check/bm25-topical.js';
import {
  cocitation,
  rank,
} from '../../../evals/baselines/reference-check/cocitation.js';
import type { Reference } from '../../../evals/baselines/reference-check/input.js';
import { publicMetadata } from '../../../evals/baselines/reference-check/http/public.js';
import { lookupAbstain } from '../../../evals/baselines/reference-check/lookup-abstain.js';
import { lookupNaive } from '../../../evals/baselines/reference-check/lookup-naive.js';
import { popular } from '../../../evals/baselines/reference-check/popular.js';
import { uncitedClaim } from '../../../evals/baselines/reference-check/uncited-claim.js';
import { additionsSchema } from '../../../evals/benchmarks/reference-check/additions/schema.js';
import {
  createCaptureCache,
  createReplayCache,
  withSnapshotCapture,
} from '../../../evals/benchmarks/reference-check/run/cache.js';
import { createGuardedResolver } from '../../../evals/benchmarks/reference-check/run/leak-guard.js';
import type {
  ResolverQuery,
  ResolverResponse,
} from '../../../evals/benchmarks/reference-check/run/types.js';
import {
  systemVerdictsSchema,
  type Verdict,
} from '../../../evals/benchmarks/reference-check/schema.js';
import { locate } from '../../../src/references/latex/index.js';

const alpha: Reference = {
  key: 'alpha',
  title: 'Graph convolution and message passing',
  authors: ['Ada Smith'],
  year: 2020,
  venue: 'Graph Studies',
  venueField: 'journal',
  doi: '10.1234/alpha',
  arxiv: null,
  abstract: '',
};
const beta = {
  ...alpha,
  key: 'beta',
  title: 'Forest canopy temperature measurements',
};
const shared = {
  system: { name: 'fixture', version: '1' },
  paper: { id: '2609.07780', version: 2 },
  run: 1,
  usage: {
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    searches: 0,
    usd: 0,
    seconds: 0,
    fetchedUrls: [],
  },
};
const validate = (references: Verdict[]) =>
  systemVerdictsSchema.parse({
    ...shared,
    schemaVersion: 'reference-check-verdicts@1',
    view: 'V2',
    references,
  }).references;
const found = (
  title: string,
  year: number,
  isSearch = false,
): ResolverResponse => {
  const hit = {
    title: [title],
    DOI: alpha.doi,
    author: [{ given: 'Ada', family: 'Smith' }],
    issued: { 'date-parts': [[year]] },
    'container-title': [alpha.venue],
  };
  return {
    status: 'found',
    payload: { message: isSearch ? { items: [hit] } : hit },
  };
};

describe('EV-07 lookup and snapshot regressions', () => {
  it('leaves the same OpenAlex retry allowance when ranking candidates', async () => {
    const entries = Array.from({ length: 43 }, (_, index) => ({
      ...alpha,
      doi: '10.1234/seed-' + index,
    }));
    const related = Array.from(
      { length: 100 },
      (_, index) => 'W' + (200 + index),
    );
    let requests = 0;
    const candidates = await cocitation(entries, async ({ url }) => {
      requests++;
      const endpoint = new URL(url);
      if (endpoint.searchParams.has('filter')) {
        expect(endpoint.searchParams.get('per_page')).toBe('43');
        return {
          status: 'found',
          payload: {
            results: entries.map(({ doi }, i) => ({
              id: 'W' + i,
              doi,
              display_name: 'Seed',
              referenced_works: related,
            })),
          },
        };
      }
      const id = endpoint.pathname.split('/').at(-1)!;
      return {
        status: 'found',
        payload: {
          id,
          display_name: 'Title ' + id,
          referenced_works: [],
        },
      };
    });
    expect(candidates).toHaveLength(82);
    expect(requests).toBe(83);
  });
  it.each([{ year: undefined }, { venue: '' }, { authors: [] }])(
    'compares only populated reference metadata (%j)',
    async (missing) => {
      const field = Object.keys(missing)[0];
      const [output] = validate(
        await lookupAbstain([{ ...alpha, ...missing }], async () =>
          field === 'year'
            ? found(alpha.title, 2021)
            : {
                status: 'found',
                payload: {
                  message: {
                    title: [alpha.title],
                    author: [
                      { family: field === 'authors' ? 'Jordan' : 'Smith' },
                    ],
                    issued: { 'date-parts': [[2020]] },
                    'container-title': [
                      field === 'venue' ? 'Unrelated Journal' : alpha.venue,
                    ],
                  },
                },
              },
        ),
      );
      expect(output).toMatchObject({ verdict: 'ok', proposedFix: null });
    },
  );

  it('interprets a title-search hit below 0.9 as no match for naive', async () => {
    const input = [{ ...alpha, doi: '' }];
    const request = async () => found(beta.title, 2020, true);
    expect(validate(await lookupNaive(input, request))[0]).toMatchObject({
      verdict: 'fabricated',
      probability: 0.9,
    });
    expect(validate(await lookupAbstain(input, request))[0]?.verdict).toBe(
      'unresolved',
    );
  });

  const query: ResolverQuery = {
    index: 'crossref',
    url: 'https://api.crossref.org/works/1',
  };
  const deny = {
    arxivIds: [],
    doi: null,
    semanticScholarId: null,
    openAlexId: null,
    dblpKey: null,
    openReviewForumId: null,
    title: 'denied title',
    fingerprints: [],
  };

  it('reads through one capture with each system accounting for its own query', async () => {
    const cache = createCaptureCache();
    let upstream = 0;
    for (const name of ['system-a', 'system-b']) {
      const guard = createGuardedResolver({
        cache,
        deny,
        resolver: async () => {
          upstream++;
          return { status: 'found', payload: { title: deny.title } };
        },
      });
      expect(await guard.resolve(query)).toEqual({ status: 'not-found' });
      guard.finish();
      const log = guard.runLog({ ...shared, system: { name, version: '1' } });
      expect(log.requests.crossref).toBe(1);
      expect(log.blocked).toBe(1);
    }
    expect(upstream).toBe(1);
    expect(cache.snapshot().entries[0]?.attempts).toBe(1);
  });

  it('preserves a loadable capture when an interrupted run throws', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'ev07-capture-'));
    const path = join(directory, 'capture.json');
    try {
      await expect(
        withSnapshotCapture(path, async (cache) => {
          const guard = createGuardedResolver({
            cache,
            deny,
            resolver: async () => ({ status: 'not-found' }),
          });
          await guard.resolve(query);
          throw new Error('simulated stop');
        }),
      ).rejects.toThrow('simulated stop');
      const replay = createReplayCache(
        JSON.parse(await readFile(path, 'utf8')),
      );
      expect(replay.replay(query)).toEqual({ status: 'not-found' });
      expect(replay.snapshot.outages).toEqual({
        attempts: 1,
        outageAttempts: 0,
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('retries once through the guard, clamps Retry-After, and stops after two exhausted queries', async () => {
    let time = 0;
    const delays: number[] = [];
    const statuses = [429, 503, 429, 503];
    const live = publicMetadata(
      async () =>
        new Response(null, {
          status: statuses.shift()!,
          headers: { 'Retry-After': '45' },
        }),
      () => time,
      async (ms) => {
        delays.push(ms);
        time += ms;
      },
    );
    const cache = createCaptureCache();
    const guard = createGuardedResolver({
      cache,
      deny,
      resolver: live.resolver,
    });
    expect(await live.request(query, guard.resolve)).toEqual({
      status: 'unreachable',
      reason: 'upstream',
    });
    await expect(
      live.request({ ...query, url: query.url + '2' }, guard.resolve),
    ).rejects.toThrow('METADATA_REFUSED_TWICE');
    expect(delays).toEqual([30_000, 1_000, 30_000]);
    guard.finish();
    expect(guard.runLog(shared).requests.crossref).toBe(4);
    expect(
      cache.snapshot().entries.map(({ outageAttempts }) => outageAttempts),
    ).toEqual([2, 2]);
  });
});

function fixture(use = 'alpha') {
  const result = locate({
    'main.tex': String.raw`\documentclass{article}
\begin{document}
\section{Introduction}
Graph convolution and message passing works \cite{${use}}.
Prior work has been shown to improve benchmarks.
\section{Results}
Prior work inspired these results.
\end{document}`,
  });
  if (!result.ok) throw new Error(result.error.code);
  return result.project;
}

describe('free reference-check baselines', () => {
  it.each([
    ['not-found', { status: 'not-found' }],
    ['upstream', { status: 'unreachable', reason: 'upstream' }],
    ['budget', { status: 'unreachable', reason: 'budget' }],
  ] as const)('lookup-abstain abstains on %s', async (_label, response) => {
    const output = validate(await lookupAbstain([alpha], async () => response));
    expect(output[0]).toMatchObject({
      verdict: 'unresolved',
      probability: null,
    });
  });

  it('reports incompatible identifier hits as identity conflicts', async () => {
    const output = validate(
      await lookupAbstain([alpha], async ({ url }) => {
        expect(new URL(url).pathname).toBe('/works/10.1234/alpha');
        return found(beta.title, 2020);
      }),
    );
    expect(output[0]).toMatchObject({
      verdict: 'unresolved',
      evidence: [{ source: 'identity-conflict', quote: beta.title }],
    });
  });

  it('corrects metadata for a matching title search', async () => {
    const output = validate(
      await lookupAbstain([{ ...alpha, doi: '' }], async () =>
        found(alpha.title, 2021, true),
      ),
    );
    expect(output[0]).toMatchObject({
      verdict: 'wrong-metadata',
      proposedFix: {
        action: 'restore-fields',
        fields: { year: '2021' },
      },
    });
    expect(
      validate(
        await lookupAbstain([alpha], async () => found(alpha.title, 2020)),
      )[0]?.verdict,
    ).toBe('ok');
  });

  it('lookup-naive assigns 0.9 to genuine lookup failure', async () => {
    expect(
      validate(
        await lookupNaive([alpha], async () => ({ status: 'not-found' })),
      )[0],
    ).toMatchObject({ verdict: 'fabricated', probability: 0.9 });
    expect(
      validate(
        await lookupNaive([alpha], async () => ({
          status: 'unreachable',
          reason: 'budget',
        })),
      )[0]?.verdict,
    ).toBe('unresolved');
  });

  it('keeps the top-ranked citation and locates a lower-ranked key', () => {
    expect(validate(bm25Topical([alpha, beta], fixture().citations))).toEqual(
      [],
    );
    const project = fixture('beta');
    expect(
      validate(bm25Topical([alpha, beta], project.citations, 2))[0],
    ).toMatchObject({
      citeKey: 'beta',
      location: project.citations[0]!.keyLocation,
      verdict: 'misplaced',
      proposedFix: { action: 'replace-key', key: 'alpha' },
      probability: null,
    });
  });

  it('guards co-citation seeds and candidates and validates each additions output', async () => {
    const guard = createGuardedResolver({
      deny: {
        arxivIds: [],
        doi: null,
        semanticScholarId: null,
        openAlexId: 'W99',
        dblpKey: null,
        openReviewForumId: null,
        title: 'source paper',
        fingerprints: [],
      },
      cache: createCaptureCache(),
      resolver: async ({ url }) => {
        const pathname = new URL(url).pathname;
        const id = pathname.endsWith('/W2')
          ? 'W2'
          : pathname.endsWith('/W3')
            ? 'W3'
            : 'W1';
        const payload = {
          id,
          display_name: 'Related ' + id,
          cited_by_count: id === 'W2' ? 3 : 9,
          referenced_works: id === 'W1' ? ['W3', 'W99', 'W2', 'W2'] : [],
        };
        if (id === 'W1') {
          expect(new URL(url).searchParams.get('filter')).toBe(
            'doi:https://doi.org/10.1234/alpha',
          );
          return {
            status: 'found',
            payload: { results: [{ ...payload, doi: alpha.doi }] },
          };
        }
        return { status: 'found', payload };
      },
    });
    const candidates = await cocitation([alpha], guard.resolve);
    await guard.finish();
    expect(guard.runLog(shared).blocked).toBe(1);
    const co = rank(candidates, 'count');
    const mostCited = popular(candidates);
    const gaps = uncitedClaim(fixture(), co);
    const base = {
      ...shared,
      schemaVersion: 'reference-check-additions@1',
      mode: 'silent',
    };
    expect(
      additionsSchema
        .parse({ ...base, gaps: [], paperWide: co })
        .paperWide.map(({ rank, work }) => [rank, work.title]),
    ).toEqual([
      [1, 'Related W2'],
      [2, 'Related W3'],
    ]);
    expect(
      additionsSchema
        .parse({ ...base, gaps: [], paperWide: mostCited })
        .paperWide.map(({ work }) => work.title),
    ).toEqual(['Related W3', 'Related W2']);
    expect(
      additionsSchema.parse({ ...base, gaps, paperWide: [] }).gaps,
    ).toMatchObject([
      {
        claimSpan: 'Prior work has been shown to improve benchmarks.',
        location: { file: 'main.tex', line: 5, column: 1 },
        suggestions: [{ rank: 1 }, { rank: 2 }],
      },
    ]);
  });
});
