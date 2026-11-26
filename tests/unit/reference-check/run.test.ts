import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  budgetProfile,
  createPaperBudget,
} from '../../../evals/benchmarks/reference-check/run/budget.js';
import {
  canonicalQuery,
  createCaptureCache,
  createReplayCache,
} from '../../../evals/benchmarks/reference-check/run/cache.js';
import {
  contentFingerprint,
  createGuardedResolver,
  denyListSchema,
  withIsolatedView,
} from '../../../evals/benchmarks/reference-check/run/leak-guard.js';
import {
  runLogSchema,
  writeRunLog,
} from '../../../evals/benchmarks/reference-check/run/log.js';
import type {
  JsonValue,
  ResolverIndex,
  ResolverQuery,
  ResolverResponse,
} from '../../../evals/benchmarks/reference-check/run/types.js';
import {
  GOLD_SCHEMA_VERSION,
  VERDICTS_SCHEMA_VERSION,
  goldManifestSchema,
  systemVerdictsSchema,
} from '../../../evals/benchmarks/reference-check/schema.js';
import { formatReport } from '../../../evals/benchmarks/reference-check/score/report.js';
import { summarise } from '../../../evals/benchmarks/reference-check/score/summary.js';

const identity = {
  system: { name: 'deterministic', version: '1' },
  paper: { id: 'fixture-harness', version: 1 },
  run: 1,
};
const deny = denyListSchema.parse({
  arxivIds: ['2608.10602', '2608.10602v2'],
  doi: '10.1000/source',
  semanticScholarId: 's2-source',
  openAlexId: 'W123',
  dblpKey: 'conf/example/Source',
  openReviewForumId: 'forumSource',
  title: 'Hidden Source Paper',
  fingerprints: [],
});
const query = (index: ResolverIndex = 'crossref', n = 1): ResolverQuery => ({
  index,
  url: `https://example.invalid/${n}`,
});
const found = (payload: JsonValue): ResolverResponse => ({
  status: 'found',
  payload,
});
const notFound = (): ResolverResponse => ({ status: 'not-found' });

describe('paper budget', () => {
  it('refuses request 601 at an index and counts it as a budget outage', async () => {
    const resolver = vi.fn(() => Promise.resolve(notFound()));
    const harness = createGuardedResolver({
      deny,
      cache: createCaptureCache(),
      resolver,
    });
    const results = await Promise.all(
      Array.from({ length: 601 }, (_, n) =>
        harness.resolve(query('crossref', n)),
      ),
    );
    expect(results.slice(0, 600)).toEqual(
      Array.from({ length: 600 }, notFound),
    );
    expect(results[600]).toEqual({ status: 'unreachable', reason: 'budget' });
    expect(resolver).toHaveBeenCalledTimes(600);
    harness.finish();
    const log = harness.runLog(identity);
    expect(log).toMatchObject({
      requests: { crossref: 600, openalex: 0 },
      unreachable: { budget: 1 },
      budgetExhausted: true,
      overBudget: false,
    });
    const gold = goldManifestSchema.parse({
      schemaVersion: GOLD_SCHEMA_VERSION,
      paper: identity.paper,
      seed: 0,
      view: 'V2',
      items: [
        {
          id: 'c1',
          kind: 'control',
          citeKey: 'ref01',
          location: { file: 'main.tex', line: 1, column: 1 },
          original: null,
          injected: null,
          goldRepair: { action: 'none' },
        },
      ],
    });
    const report = summarise({
      view: 'V2',
      split: 'development',
      golds: [gold],
      runs: [],
      runLogs: [log],
    });
    expect(report.systems[0]?.failures).toMatchObject({
      budgetExhausted: 1,
      overBudget: 0,
      equalBudgetEligible: true,
    });
    expect(formatReport(report)).toContain(
      'budget=1, not-in-snapshot=0, blocked=0, upstream=0',
    );
  });

  it('serves 600 of 650 replay requests under the same budget', async () => {
    const capture = createCaptureCache();
    capture.capture(query(), notFound());
    const replay = createReplayCache(capture.snapshot());
    const lookup = vi.spyOn(replay, 'replay');
    const harness = createGuardedResolver({ deny, cache: replay });
    const responses = await Promise.all(
      Array.from({ length: 650 }, () => harness.resolve(query())),
    );
    expect(responses.slice(0, 600)).toEqual(
      Array.from({ length: 600 }, notFound),
    );
    expect(responses.slice(600)).toEqual(
      Array.from({ length: 50 }, () => ({
        status: 'unreachable',
        reason: 'budget',
      })),
    );
    expect(lookup).toHaveBeenCalledTimes(600);
    harness.finish();
    expect(harness.runLog(identity)).toMatchObject({
      requests: { crossref: 600 },
      unreachable: { budget: 50 },
      budgetExhausted: true,
      overBudget: false,
    });
  });

  it('requires finish and preserves a compliant finish at 10 seconds through a log read at 3,700 seconds', async () => {
    let now = 0;
    const harness = createGuardedResolver({
      deny,
      budget: createPaperBudget(() => now),
      cache: createReplayCache(createCaptureCache().snapshot()),
    });
    expect(() => harness.runLog(identity)).toThrow('RUN_NOT_FINISHED');
    now = 10_000;
    harness.finish();
    const initial = harness.runLog(identity);
    expect(initial).toMatchObject({
      overBudget: false,
      budgetExhausted: false,
    });
    now = 3_700_000;
    harness.finish();
    expect(harness.runLog(identity)).toEqual(initial);
    await expect(harness.resolve(query())).rejects.toThrow(
      'RUN_ALREADY_FINISHED',
    );
  });

  it('enforces 1,500 total requests across indexes and denies token or USD use', async () => {
    const budget = createPaperBudget();
    const resolver = vi.fn(() => Promise.resolve(notFound()));
    const indexes = budgetProfile.indexes;
    const results = await Promise.all(
      Array.from({ length: 1501 }, (_, n) =>
        budget.request(query(indexes[n % indexes.length]!, n), resolver),
      ),
    );
    expect(
      results.filter((response) => response.status === 'unreachable'),
    ).toEqual([{ status: 'unreachable', reason: 'budget' }]);
    expect(resolver).toHaveBeenCalledTimes(1500);
    expect(budget.allowModelUse(0, 0)).toBe(true);
    expect(budget.allowModelUse(1, 0)).toBe(false);
    expect(budget.allowModelUse(0, 0.01)).toBe(false);
  });

  it('queues the same index while allowing another index in flight', async () => {
    let release!: (result: ResolverResponse) => void;
    const held = new Promise<ResolverResponse>((finish) => {
      release = finish;
    });
    const resolver = vi.fn((request: ResolverQuery) =>
      request.url.endsWith('/1') ? held : Promise.resolve(notFound()),
    );
    const budget = createPaperBudget();
    const first = budget.request(query('crossref', 1), resolver);
    const second = budget.request(query('crossref', 2), resolver);
    try {
      await budget.request(query('openalex', 3), resolver);
      expect(resolver.mock.calls.map(([request]) => request.url)).toEqual([
        query('crossref', 1).url,
        query('openalex', 3).url,
      ]);
    } finally {
      release(notFound());
      await Promise.all([first, second]);
    }
    expect(resolver).toHaveBeenCalledTimes(3);
  });

  it('aborts an in-flight request at the 3,600-second deadline', async () => {
    vi.useFakeTimers();
    try {
      const budget = createPaperBudget(Date.now);
      const abort = vi.fn();
      const resolver = vi.fn((_query: ResolverQuery, signal: AbortSignal) => {
        signal.addEventListener('abort', abort);
        return new Promise<ResolverResponse>(() => {});
      });
      const response = budget.request(query(), resolver);
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(await response).toEqual({
        status: 'unreachable',
        reason: 'budget',
      });
      expect(abort).toHaveBeenCalledOnce();
      expect(await budget.request(query(), resolver)).toEqual({
        status: 'unreachable',
        reason: 'budget',
      });
      expect(resolver).toHaveBeenCalledOnce();
      expect(budget.budgetExhausted).toBe(true);
      await vi.advanceTimersByTimeAsync(1);
      budget.finish();
      expect(budget.overBudget).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('snapshot and leak filter', () => {
  it('replays usable responses that replace outages and retains the outage attempts', () => {
    let now = 0;
    const capture = createCaptureCache(() => now);
    const second = query('crossref', 2);
    const outage: ResolverResponse = {
      status: 'unreachable',
      reason: 'upstream',
    };
    const usable = found({ title: 'Unrelated record' });
    capture.capture(query(), outage);
    capture.capture(second, outage);
    now = 10_000;
    capture.capture(query(), usable);
    capture.capture(second, notFound());
    now = 20_000;
    capture.capture(query(), outage);
    const snapshot = capture.snapshot();
    expect(
      snapshot.entries.map(({ attempts, outageAttempts }) => [
        attempts,
        outageAttempts,
      ]),
    ).toEqual([
      [3, 2],
      [2, 1],
    ]);
    expect(snapshot.window?.latest).toBe('1970-01-01T00:00:20.000Z');
    const replay = createReplayCache(snapshot);
    expect(replay.replay(query())).toEqual(usable);
    expect(replay.replay(second)).toEqual(notFound());
    expect(replay.snapshot.outages).toEqual({ attempts: 5, outageAttempts: 3 });
  });

  it('canonicalizes queries, captures the time window, and refuses a tampered snapshot', () => {
    const first: ResolverQuery = {
      ...query(),
      method: 'POST',
      url: 'https://example.invalid/?b=2&a=1',
      body: { z: 3, a: 4 },
    };
    const same: ResolverQuery = {
      ...first,
      url: 'https://example.invalid/?a=1&b=2#fragment',
      body: { a: 4, z: 3 },
    };
    expect(canonicalQuery(first)).toBe(canonicalQuery(same));
    expect(canonicalQuery(first)).not.toBe(
      canonicalQuery({ ...same, method: 'GET' }),
    );
    let now = 0;
    const capture = createCaptureCache(() => now);
    capture.capture(first, found({ title: 'First response' }));
    capture.capture(same, notFound());
    now = 1000;
    capture.capture(query('openalex'), notFound());
    const snapshot = capture.snapshot();
    expect(snapshot.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(snapshot.window).toEqual({
      earliest: '1970-01-01T00:00:00.000Z',
      latest: '1970-01-01T00:00:01.000Z',
    });
    expect(snapshot.entries).toHaveLength(2);
    expect(
      createReplayCache(JSON.parse(JSON.stringify(snapshot))).replay(same),
    ).toEqual(found({ title: 'First response' }));
    expect(() =>
      createReplayCache({
        ...snapshot,
        entries: snapshot.entries.slice(1),
      }),
    ).toThrow('INVALID_SNAPSHOT');
  });

  it('drops cached source records and embedded OpenAlex and Semantic Scholar references', async () => {
    const capture = createCaptureCache();
    const openalex = query('openalex');
    const s2 = query('semantic-scholar');
    capture.capture(
      openalex,
      found([
        { id: 'https://openalex.org/W123', referenced_works: ['W123'] },
        { id: 'W456', referenced_works: ['https://openalex.org/W123', 'W999'] },
      ]),
    );
    capture.capture(
      s2,
      found({
        paperId: 'other',
        references: [
          {
            citedPaper: {
              paperId: 's2-source',
              references: [{ paperId: 's2-source' }],
            },
            contexts: ['Source citation'],
          },
          { paperId: 'allowed' },
        ],
      }),
    );
    const harness = createGuardedResolver({
      deny,
      cache: createReplayCache(capture.snapshot()),
    });
    expect(await harness.resolve(openalex)).toEqual(
      found([{ id: 'W456', referenced_works: ['W999'] }]),
    );
    expect(await harness.resolve(s2)).toEqual(
      found({
        paperId: 'other',
        references: [{ paperId: 'allowed' }],
      }),
    );
    harness.finish();
    expect(harness.runLog(identity)).toMatchObject({
      cacheMode: 'replay',
      snapshotHash: capture.snapshot().sha256,
      blocked: 3,
      requests: { openalex: 1, 'semantic-scholar': 1 },
    });
  });

  it('filters live identifiers and normalized titles but keeps other records', async () => {
    const resolver = vi.fn(() =>
      Promise.resolve(
        found([
          { id: 'https://arxiv.org/pdf/2608.10602v5.pdf' },
          { ids: { DOI: 'https://doi.org/10.1000/SOURCE' } },
          { externalIds: { DBLP: 'conf/example/Source' } },
          { forum: 'forumSource' },
          { display_name: 'HIDDEN Source—Paper' },
          { title: ['Hidden source paper'], DOI: '10.1000/other-id' },
          {
            title: 'Unrelated work',
            citations: [{ title: 'Unrelated citer' }],
          },
        ]),
      ),
    );
    const harness = createGuardedResolver({
      deny,
      cache: createCaptureCache(),
      resolver,
    });
    expect(await harness.resolve(query('arxiv'))).toEqual(
      found([
        { title: 'Unrelated work', citations: [{ title: 'Unrelated citer' }] },
      ]),
    );
    harness.finish();
    expect(harness.runLog(identity).blocked).toBe(6);
  });

  it('drops a DBLP hit whose info.key names the source', async () => {
    const allowed = { info: { key: 'conf/x/Other26', title: 'Other paper' } };
    const resolver = () =>
      Promise.resolve(
        found({
          result: {
            hits: { hit: [{ info: { key: 'conf/x/Src26' } }, allowed] },
          },
        }),
      );
    const harness = createGuardedResolver({
      deny: { ...deny, dblpKey: 'conf/x/Src26' },
      cache: createCaptureCache(),
      resolver,
    });
    expect(await harness.resolve(query('dblp'))).toEqual(
      found({
        result: { hits: { hit: [allowed] } },
      }),
    );
    harness.finish();
    expect(harness.runLog(identity).blocked).toBe(1);
  });

  it('flags a 12-word overlap in a live and replayed payload without dropping it', async () => {
    const source =
      'one two three four five six seven eight nine ten eleven twelve';
    const fingerprints = contentFingerprint(source);
    expect(fingerprints).toHaveLength(1);
    expect(contentFingerprint(source.split(' ').slice(1).join(' '))).toEqual(
      [],
    );
    const response = found({
      abstract: `Prefix. ${source.toUpperCase()}! Suffix`,
    });
    const capture = createCaptureCache();
    const options = { deny: { ...deny, fingerprints } };
    const live = createGuardedResolver({
      ...options,
      cache: capture,
      resolver: () => Promise.resolve(response),
    });
    expect(await live.resolve(query())).toEqual(response);
    live.finish();
    expect(live.runLog(identity)).toMatchObject({
      leakFlags: ['content-fingerprint'],
      blocked: 0,
    });
    const replay = createGuardedResolver({
      ...options,
      cache: createReplayCache(capture.snapshot()),
    });
    expect(await replay.resolve(query())).toEqual(response);
    replay.finish();
    expect(replay.runLog(identity).leakFlags).toEqual(['content-fingerprint']);
  });

  it('blocks named source-paper mirrors before live or replay access', async () => {
    const urls = [
      'https://arxiv.org/abs/2608.10602',
      'https://export.arxiv.org/pdf/2608.10602v2',
      'https://ar5iv.labs.arxiv.org/html/2608.10602',
      'https://www.alphaxiv.org/abs/2608.10602',
      'https://www.semanticscholar.org/paper/s2-source',
      'https://www.semanticscholar.org/p%61per/s2-source',
      'https://openreview.net/forum?id=forumSource',
      'https://paperswithcode.com/paper/hidden-source-paper',
      'https://huggingface.co/papers?q=Hidden+Source+Paper',
    ];
    const resolver = vi.fn(() => Promise.resolve(notFound()));
    const capture = createCaptureCache();
    capture.capture(
      { ...query(), url: urls[0]! },
      found({ title: 'Not the source' }),
    );
    const live = createGuardedResolver({ deny, cache: capture, resolver });
    for (const url of urls)
      expect(await live.resolve({ ...query(), url })).toEqual({
        status: 'unreachable',
        reason: 'blocked',
      });
    expect(resolver).not.toHaveBeenCalled();
    const replay = createGuardedResolver({
      deny,
      cache: createReplayCache(capture.snapshot()),
      resolver,
    });
    expect(await replay.resolve({ ...query(), url: urls[0]! })).toEqual({
      status: 'unreachable',
      reason: 'blocked',
    });
    replay.finish();
    expect(replay.runLog(identity)).toMatchObject({
      blocked: 1,
      unreachable: { blocked: 1 },
    });
    for (const url of [
      'https://arxiv.org/abs/2608.106021',
      'https://arxiv.org.example.invalid/abs/2608.10602',
    ])
      expect(await live.resolve({ ...query(), url })).toEqual(notFound());
    expect(resolver).toHaveBeenCalledTimes(2);
  });

  it('checks a text sequence encoded as an OpenAlex inverted abstract', async () => {
    const tokens =
      'one two three four five six seven eight nine ten eleven twelve'.split(
        ' ',
      );
    const response = found({
      abstract_inverted_index: Object.fromEntries(
        tokens.map((word, index) => [word, [index]]),
      ),
    });
    const harness = createGuardedResolver({
      deny: { ...deny, fingerprints: contentFingerprint(tokens.join(' ')) },
      cache: createCaptureCache(),
      resolver: () => Promise.resolve(response),
    });
    expect(await harness.resolve(query('openalex'))).toEqual(response);
    harness.finish();
    expect(harness.runLog(identity).leakFlags).toEqual(['content-fingerprint']);
  });

  it('produces identical verdicts across replays and counts misses without a live fallback', async () => {
    const capture = createCaptureCache();
    capture.capture(query(), found({ title: 'Other paper' }));
    const snapshot = capture.snapshot();
    const resolver = vi.fn(() => Promise.resolve(notFound()));
    async function baseline() {
      const harness = createGuardedResolver({
        deny,
        cache: createReplayCache(snapshot),
        resolver,
      });
      const result = await harness.resolve(query());
      expect(await harness.resolve(query('crossref', 2))).toEqual({
        status: 'unreachable',
        reason: 'not-in-snapshot',
      });
      harness.finish();
      expect(harness.runLog(identity)).toMatchObject({
        unreachable: { 'not-in-snapshot': 1 },
        requests: { crossref: 2 },
      });
      return systemVerdictsSchema.parse({
        ...identity,
        schemaVersion: VERDICTS_SCHEMA_VERSION,
        view: 'V2',
        references: [
          {
            citeKey: 'ref01',
            verdict: result.status === 'found' ? 'ok' : 'unresolved',
            probability: null,
            proposedFix: null,
            evidence: [],
            indexRecords: [],
          },
        ],
        usage: {
          inputTokens: 0,
          cachedInputTokens: 0,
          outputTokens: 0,
          searches: 0,
          usd: 0,
          seconds: 0,
          fetchedUrls: [],
        },
      });
    }
    expect(await baseline()).toEqual(await baseline());
    expect(resolver).not.toHaveBeenCalled();
  });
});

describe('run log and view isolation', () => {
  const harness = createGuardedResolver({
    deny,
    cache: createCaptureCache(),
    resolver: () => Promise.resolve(notFound()),
  });
  harness.finish();
  const log = harness.runLog(identity);

  it('records profile @2 and reads both explicit and unlabelled legacy logs', () => {
    expect(log.budgetProfile).toBe('evaluations/reference-check-budget@2');
    expect(
      runLogSchema.parse({
        ...log,
        budgetProfile: 'evaluations/reference-check-budget@1',
      }).budgetProfile,
    ).toBe('evaluations/reference-check-budget@1');
    const unlabelled = { ...log };
    delete unlabelled.budgetProfile;
    expect(runLogSchema.parse(unlabelled).budgetProfile).toBeUndefined();
  });

  it('rejects a negative sidecar count', () => {
    const result = runLogSchema.safeParse({ ...log, blocked: -1 });
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({ path: ['blocked'] }),
    );
  });

  it('rejects an unknown sidecar reason', () => {
    const result = runLogSchema.safeParse({
      ...log,
      unreachable: { imaginary: 1 },
    });
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({
        code: 'unrecognized_keys',
        keys: ['imaginary'],
        path: ['unreachable'],
      }),
    );
  });

  it.each(['gold', 'keymap.json', 'v0', 'deny.json'])(
    'refuses %s inside a view',
    async (name) => {
      const root = await mkdtemp(join(tmpdir(), 'rai-view-'));
      try {
        const nested = join(root, 'nested');
        await mkdir(nested);
        const privatePath = join(nested, name);
        if (name.endsWith('.json')) await writeFile(privatePath, '{}');
        else await mkdir(privatePath);
        const adapter = vi.fn();
        await expect(withIsolatedView(root, adapter)).rejects.toThrow(
          'UNSAFE_VIEW',
        );
        expect(adapter).not.toHaveBeenCalled();
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
  );

  it('passes only the view path and writes the sidecar beside the output', async () => {
    const root = await mkdtemp(join(tmpdir(), 'rai-sidecar-'));
    try {
      const view = join(root, 'v2');
      const output = join(root, 'output');
      await mkdir(view);
      await mkdir(output);
      await mkdir(join(root, 'gold'));
      await writeFile(join(view, 'main.tex'), 'Public view');
      const adapter = vi.fn((path: string) =>
        readFile(join(path, 'main.tex'), 'utf8'),
      );
      expect(await withIsolatedView(view, adapter)).toBe('Public view');
      expect(adapter).toHaveBeenCalledOnce();
      expect(adapter.mock.calls[0]?.[0]).not.toBe(view);
      const outputPath = join(output, 'run-1.json');
      await writeFile(outputPath, '{}');
      await writeRunLog(outputPath, log);
      expect(await readdir(view)).toEqual(['main.tex']);
      expect((await readdir(root)).sort()).toEqual(['gold', 'output', 'v2']);
      expect((await readdir(output)).sort()).toEqual([
        'run-1.json',
        'run-1.runlog.json',
      ]);
      expect(
        runLogSchema.parse(
          JSON.parse(await readFile(join(output, 'run-1.runlog.json'), 'utf8')),
        ),
      ).toEqual(log);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('copies the view to a parent without gold and cleans it after the adapter returns', async () => {
    const root = await mkdtemp(join(tmpdir(), 'rai-fixture-'));
    try {
      const view = join(root, 'v2');
      await mkdir(view);
      await mkdir(join(root, 'gold'));
      await writeFile(join(root, 'gold', 'private.json'), '{}');
      await writeFile(join(view, 'main.tex'), 'public');
      const passed = await withIsolatedView(view, async (path) => {
        expect(await readdir(join(path, '..'))).toEqual(['view']);
        expect(await readFile(join(path, 'main.tex'), 'utf8')).toBe('public');
        return path;
      });
      expect(passed).not.toBe(view);
      await expect(readdir(join(passed, '..'))).rejects.toMatchObject({
        code: 'ENOENT',
      });
      expect(await readdir(view)).toEqual(['main.tex']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
