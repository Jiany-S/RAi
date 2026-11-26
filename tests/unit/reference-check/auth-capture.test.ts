import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { publicMetadata } from '../../../evals/baselines/reference-check/http/public.js';
import {
  canonicalQuery,
  createCaptureCache,
  createReplayCache,
  withSnapshotCapture,
} from '../../../evals/benchmarks/reference-check/run/cache.js';
import { createGuardedResolver } from '../../../evals/benchmarks/reference-check/run/leak-guard.js';
import { writeRunLog } from '../../../evals/benchmarks/reference-check/run/log.js';
import { identifierBatches } from '../../../evals/benchmarks/reference-check/run/metadata-queries.js';
import type { ResolverQuery } from '../../../evals/benchmarks/reference-check/run/types.js';

const deny = {
  arxivIds: [],
  doi: null,
  semanticScholarId: null,
  openAlexId: null,
  dblpKey: null,
  openReviewForumId: null,
  title: 'synthetic fixture',
  fingerprints: [],
};
const query: ResolverQuery = {
  index: 'openalex',
  url: 'https://api.openalex.org/works/W12',
};
const identity = {
  system: { name: 'fixture', version: '1' },
  paper: { id: '2608.31046', version: 1 },
  run: 1,
};

describe('authenticated metadata and resumable capture', () => {
  it('paces arXiv title searches at five seconds and identifier lookups at three', async () => {
    let now = 0;
    const stamps: number[] = [];
    const live = publicMetadata(
      async () => {
        stamps.push(now);
        return new Response('<feed></feed>');
      },
      () => now,
      async (delay) => {
        now += delay;
      },
    );
    const guard = createGuardedResolver({
      deny,
      cache: createCaptureCache(),
      resolver: live.resolver,
    });
    for (const suffix of [
      'id_list=2608.00001',
      'id_list=2608.00002',
      'search_query=ti:example',
    ]) {
      const query: ResolverQuery = {
        index: 'arxiv',
        url: 'https://export.arxiv.org/api/query?' + suffix,
      };
      expect((await live.request(query, guard.resolve)).status).toBe('found');
    }
    expect(stamps).toEqual([0, 3000, 8000]);
  });

  it('backs off 30 and 120 seconds before recording each arXiv refusal', async () => {
    let now = 0;
    const stamps: number[] = [];
    const live = publicMetadata(
      async () => {
        stamps.push(now);
        return new Response(null, { status: 429 });
      },
      () => now,
      async (delay) => {
        now += delay;
      },
    );
    const guard = createGuardedResolver({
      deny,
      cache: createCaptureCache(),
      resolver: live.resolver,
    });
    const endpoint: ResolverQuery = {
      index: 'arxiv',
      url: 'https://export.arxiv.org/api/query?search_query=ti:first',
    };
    expect((await live.request(endpoint, guard.resolve)).status).toBe(
      'unreachable',
    );
    await expect(
      live.request({ ...endpoint, url: endpoint.url + '2' }, guard.resolve),
    ).rejects.toThrow('METADATA_REFUSED_TWICE');
    expect(stamps).toEqual([0, 30_000, 150_000, 155_000, 185_000, 305_000]);
    guard.finish();
    expect(guard.runLog(identity).requests.arxiv).toBe(6);
  });
  it('keeps the fake credential out of every saved artifact, including 429 diagnostics', async () => {
    const root = await mkdtemp(join(tmpdir(), 'openalex-auth-fixture-'));
    const fake = 'fixture-key+abc-qualifier';
    const input = {
      ...query,
      url: query.url + '?api_key=' + encodeURIComponent(fake),
    };
    const path = join(root, 'snapshot.json');
    let now = 0;
    let calls = 0;
    const live = publicMetadata(
      async (url, init) => {
        expect(String(url)).toBe(query.url);
        expect(new Headers(init?.headers).get('authorization')).toBe(
          'Bearer ' + fake,
        );
        return ++calls === 1
          ? new Response(
              'refused ' + fake + '; encoded=' + encodeURIComponent(fake),
              {
                status: 429,
                headers: {
                  'retry-after': '1',
                  'set-cookie': fake,
                  'x-test': fake,
                },
              },
            )
          : Response.json({
              id: 'W12',
              title: 'record ' + fake,
              api_key: fake,
              nested: { [fake]: fake },
            });
      },
      () => now,
      async (delay) => {
        now += delay;
      },
      fake,
    );
    try {
      expect(canonicalQuery(input)).toBe(canonicalQuery(query));
      await withSnapshotCapture(
        path,
        async (cache) => {
          const guard = createGuardedResolver({
            deny,
            cache,
            resolver: live.resolver,
            openAlexAuthenticated: live.openAlexAuthenticated,
          });
          expect((await live.request(input, guard.resolve)).status).toBe(
            'found',
          );
          guard.finish();
          await writeRunLog(join(root, 'verdict.json'), guard.runLog(identity));
        },
        { openAlexAuthenticated: true },
      );
      await writeFile(
        join(root, 'diagnostics.json'),
        JSON.stringify(live.rateLimits()),
      );
      expect(live.rateLimits()[0]).toMatchObject({
        host: 'api.openalex.org',
        headers: { 'retry-after': '1', 'x-test': '[redacted]' },
      });
      expect(
        JSON.parse(await readFile(join(root, 'verdict.runlog.json'), 'utf8'))
          .openAlexAuthenticated,
      ).toBe(true);
      expect(
        createReplayCache(JSON.parse(await readFile(path, 'utf8'))).snapshot
          .openAlexAuthenticated,
      ).toBe(true);
      for (const file of await readdir(root)) {
        const contents = await readFile(join(root, file), 'utf8');
        expect(contents).not.toContain(fake);
        expect(contents).not.toContain(encodeURIComponent(fake));
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('quarantines Semantic Scholar while required indexes continue', async () => {
    let now = 0;
    const dispatched: string[] = [];
    const live = publicMetadata(
      async (input, init) => {
        const host = new URL(String(input)).host;
        dispatched.push(host);
        if (host === 'api.semanticscholar.org') {
          expect(new Headers(init?.headers).has('authorization')).toBe(false);
          return new Response(null, { status: 429 });
        }
        return Response.json({ title: 'a different paper' });
      },
      () => now,
      async (delay) => {
        now += delay;
      },
    );
    const cache = createCaptureCache();
    const guard = createGuardedResolver({
      deny,
      cache,
      resolver: live.resolver,
      signal: live.signal,
    });
    for (const id of ['first', 'second', 'third']) {
      expect(
        await live.request(
          {
            index: 'semantic-scholar',
            url: 'https://api.semanticscholar.org/graph/v1/paper/' + id,
          },
          guard.resolve,
        ),
      ).toEqual({ status: 'unreachable', reason: 'upstream' });
    }
    expect(await live.request(query, guard.resolve)).toMatchObject({
      status: 'found',
    });
    expect(live.semanticScholarUnavailable()).toBe(true);
    expect(live.signal.aborted).toBe(false);
    expect(dispatched).toEqual([
      ...Array<string>(4).fill('api.semanticscholar.org'),
      'api.openalex.org',
    ]);
  });

  it('throws before charging or capturing any query after a required host stops', async () => {
    let now = 0;
    const live = publicMetadata(
      async () => new Response(null, { status: 503 }),
      () => now,
      async (delay) => {
        now += delay;
      },
    );
    const cache = createCaptureCache();
    const guard = createGuardedResolver({
      deny,
      cache,
      resolver: live.resolver,
      signal: live.signal,
    });
    await live.request(query, guard.resolve);
    await expect(
      live.request({ ...query, url: query.url + '3' }, guard.resolve),
    ).rejects.toThrow('METADATA_REFUSED_TWICE');
    const hash = cache.snapshot().sha256;
    const later: ResolverQuery = {
      index: 'crossref',
      url: 'https://api.crossref.org/works',
    };
    await expect(live.request(later, guard.resolve)).rejects.toThrow(
      'METADATA_REFUSED_TWICE',
    );
    await expect(guard.resolve(later)).rejects.toThrow(
      'METADATA_REFUSED_TWICE',
    );
    expect(cache.snapshot().sha256).toBe(hash);
    expect(live.signal.aborted).toBe(true);
    guard.finish();
    expect(guard.runLog(identity).requests).toMatchObject({
      openalex: 4,
      crossref: 0,
    });
  });

  it('filters DBLP SPARQL bindings with matching titles without dropping other rows', async () => {
    const other = { title: { type: 'literal', value: 'Different cited work' } };
    const guard = createGuardedResolver({
      deny,
      cache: createCaptureCache(),
      resolver: async () => ({
        status: 'found',
        payload: {
          results: {
            bindings: [
              other,
              { title: { type: 'literal', value: deny.title } },
            ],
          },
        },
      }),
    });
    expect(
      await guard.resolve({
        index: 'dblp',
        url: 'https://sparql.dblp.org/sparql',
      }),
    ).toEqual({
      status: 'found',
      payload: { results: { bindings: [other] } },
    });
    guard.finish();
    expect(guard.runLog(identity).blocked).toBe(1);
  });

  it('resumes a partial capture without fetching any saved query again', async () => {
    const root = await mkdtemp(join(tmpdir(), 'metadata-resume-fixture-'));
    const path = join(root, 'snapshot.json');
    const missing = { ...query, url: query.url + '3' };
    try {
      await expect(
        withSnapshotCapture(path, async (cache) => {
          cache.capture(query, { status: 'unreachable', reason: 'upstream' });
          throw new Error('interrupted');
        }),
      ).rejects.toThrow('interrupted');
      const requested: string[] = [];
      await withSnapshotCapture(
        path,
        async (cache) => {
          const guard = createGuardedResolver({
            deny,
            cache,
            resolver: async ({ url }) => {
              requested.push(url);
              return { status: 'not-found' };
            },
          });
          expect(await guard.resolve(query)).toEqual({
            status: 'unreachable',
            reason: 'upstream',
          });
          expect(await guard.resolve(missing)).toEqual({ status: 'not-found' });
          guard.finish();
        },
        { resume: true },
      );
      expect(requested).toEqual([missing.url]);
      const replay = createReplayCache(
        JSON.parse(await readFile(path, 'utf8')),
      );
      expect(replay.snapshot.outages).toEqual({
        attempts: 2,
        outageAttempts: 1,
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('caps identified batches at 50 and replays Crossref batch members by exact DOI', () => {
    for (const index of ['openalex', 'crossref', 'arxiv'] as const) {
      const batches = identifierBatches(
        index,
        Array.from({ length: 51 }, (_, i) =>
          index === 'arxiv' ? '2608.' + (10000 + i) : '10.1234/' + i,
        ),
      );
      expect(batches.map(({ identifiers }) => identifiers.length)).toEqual([
        50, 1,
      ]);
    }
    const capture = createCaptureCache();
    const batched = identifierBatches('crossref', [
      '10.1234/a',
      '10.1234/b',
    ])[0]!.query;
    expect(new URL(batched.url).searchParams.get('filter')).toBe(
      'doi:10.1234/a,doi:10.1234/b',
    );
    capture.capture(batched, {
      status: 'found',
      payload: { message: { items: [{ DOI: '10.1234/a' }] } },
    });
    const replay = createReplayCache(capture.snapshot());
    const direct = (id: string) =>
      replay.replay({
        index: 'crossref',
        url: 'https://api.crossref.org/works/10.1234/' + id,
      });
    expect(direct('a')).toEqual({
      status: 'found',
      payload: { message: { DOI: '10.1234/a' } },
    });
    expect(direct('b')).toEqual({ status: 'not-found' });
    expect(direct('c')).toEqual({
      status: 'unreachable',
      reason: 'not-in-snapshot',
    });
  });
});
