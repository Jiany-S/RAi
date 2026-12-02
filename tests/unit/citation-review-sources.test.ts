import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { frozenRecords } from '../../evals/runners/citation-review-api.js';
import { buildCitationReviewSources } from '../../evals/runners/citation-review-sources.js';
import type {
  ResolvedRecord,
  ResolverResult,
} from '../../src/connectors/resolver.js';
import { createDiskResolutionCache } from '../../src/references/resolution-cache.js';
import type {
  IndexName,
  ResolutionQuery,
} from '../../src/references/resolution-contracts.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const prefix = join(root, 'results', 'source-builder-test-');
const repoPath = (path: string) => relative(root, path).split(sep).join('/');
const hash = (value: Uint8Array | string) =>
  createHash('sha256').update(value).digest('hex');
const time = '2026-11-28T00:00:00Z';
const doi = (name: string) => '10.0000/' + name;
const title = (name: string) => 'Synthetic result for ' + name;
const tooLong = 'é'.repeat(6001);
const exactLimit = 'é'.repeat(6000);
const unsupported = {
  status: 'unreachable',
  reason: 'unsupported-id',
} as const;
let folder: string;
let specPath: string;
let cache: ReturnType<typeof createDiskResolutionCache>;
let offline: ReturnType<typeof createOffline>;
let stdout: ReturnType<typeof vi.fn<(text: string) => void>>;

function createOffline() {
  return {
    lookupById: vi.fn(async (): Promise<ResolverResult> => {
      throw new Error('TEST_NETWORK_DISPATCH');
    }),
    lookupByEntry: vi.fn(async (): Promise<ResolverResult> => {
      throw new Error('TEST_NETWORK_DISPATCH');
    }),
  };
}

beforeEach(async () => {
  folder = await mkdtemp(prefix);
  specPath = join(folder, 'spec.json');
  const cacheDir = join(folder, 'cache');
  await mkdir(cacheDir);
  cache = createDiskResolutionCache(cacheDir);
  offline = createOffline();
  stdout = vi.fn<(text: string) => void>();
});

afterEach(async () => {
  if (folder?.startsWith(prefix))
    await rm(folder, { recursive: true, force: true });
});

function record(
  name: string,
  extra: Partial<ResolvedRecord> = {},
): ResolvedRecord {
  return {
    title: title(name),
    authors: ['Author, Alice'],
    year: 2022,
    venue: null,
    type: 'journal-article',
    doi: doi(name),
    arxivId: null,
    source: 'fixture-index',
    sourceUrl: 'https://example.invalid/' + name,
    retrievedAt: time,
    ...extra,
  };
}

function bibEntry(
  name: string,
  options: { idOnly?: boolean; omitDoi?: boolean } = {},
) {
  const id = options.omitDoi ? '' : 'doi={' + doi(name) + '},';
  const metadata = options.idOnly
    ? ''
    : 'title={' + title(name) + '},author={Author, Alice},year={2022},';
  return '@article{' + name + ',' + metadata + id + '}\n';
}

async function observe(
  index: IndexName,
  query: ResolutionQuery,
  result: ResolverResult,
) {
  await cache.write(index, query, { retrievedAt: time, result });
}

async function cachedDoi(name: string, result: ResolverResult) {
  const query = { method: 'id', input: { doi: doi(name) } } as const;
  await observe('crossref', query, result);
  await observe('arxiv', query, unsupported);
}

const found = (...records: ResolvedRecord[]): ResolverResult => ({
  status: 'found',
  records,
});

async function fixture(bib: string, pool?: readonly unknown[]) {
  const caseDir = join(folder, 'inputs');
  await mkdir(caseDir);
  const files = [
    {
      path: 'draft.tex',
      text: '\\documentclass{article}\n\\begin{document}\nA synthetic claim.\n\\end{document}\n',
    },
    { path: 'references.bib', text: bib },
  ];
  for (const { path, text } of files)
    await writeFile(join(caseDir, path), text);
  const poolFile = join(folder, 'pool.json');
  const poolJson = JSON.stringify(pool);
  if (pool) await writeFile(poolFile, poolJson);
  return {
    schemaVersion: 'citation-review-sources-build@1',
    case: {
      caseDir: repoPath(caseDir),
      rootFile: 'draft.tex',
      files: files.map(({ path, text }) => ({ path, sha256: hash(text) })),
    },
    ...(pool
      ? { candidatePool: { path: repoPath(poolFile), sha256: hash(poolJson) } }
      : {}),
    cacheDir: repoPath(join(folder, 'cache')),
    output: {
      snapshotPath: repoPath(join(folder, 'snapshot.json')),
      reportPath: repoPath(join(folder, 'private', 'build.json')),
    },
  };
}
type Spec = Awaited<ReturnType<typeof fixture>>;

async function build(spec: unknown, live = false) {
  await writeFile(specPath, JSON.stringify(spec));
  return buildCitationReviewSources({
    specPath,
    live,
    stdout,
    resolvers: { crossref: offline, arxiv: offline },
  });
}

async function snapshot(spec: Spec) {
  const bytes = await readFile(join(root, spec.output.snapshotPath));
  const parsed: unknown = JSON.parse(bytes.toString('utf8'));
  return { bytes, parsed, data: frozenRecords.parse(parsed) };
}

async function report(spec: Spec): Promise<unknown> {
  return JSON.parse(await readFile(join(root, spec.output.reportPath), 'utf8'));
}

describe('frozen citation-review source builder', () => {
  it('projects verified records only, reports exclusions, and never calls cache-only resolvers', async () => {
    const spec = await fixture(
      bibEntry('z-bib') +
        bibEntry('strong', { omitDoi: true }) +
        bibEntry('disputed') +
        bibEntry('missing', { idOnly: true }) +
        bibEntry('uncached', { idOnly: true }),
      [{ doi: doi('a-pool') }, { title: title('title-only') }],
    );
    const withOrigin = {
      ...record('z-bib', { abstract: tooLong }),
      origin: 'bib',
      caseId: 'private-case',
    };
    await cachedDoi('z-bib', found(withOrigin));
    await cachedDoi(
      'disputed',
      found(
        record('disputed'),
        record('disputed', {
          title: 'Materially different title',
          authors: ['Other, Bo'],
        }),
      ),
    );
    await cachedDoi('missing', { status: 'not-found' });
    const poolOrigin = {
      ...record('a-pool', { abstract: exactLimit }),
      poolMembership: 'private-pool',
    };
    await cachedDoi('a-pool', found(poolOrigin));
    const strongQuery = {
      method: 'entry',
      input: {
        title: title('strong').toLowerCase(),
        authors: ['alice author'],
        year: 2022,
      },
    } as const;
    await observe(
      'crossref',
      {
        ...strongQuery,
        input: { ...strongQuery.input, authors: ['alice author'] },
      },
      found(record('strong')),
    );
    await observe(
      'arxiv',
      {
        ...strongQuery,
        input: { ...strongQuery.input, authors: ['alice author'] },
      },
      { status: 'not-found' },
    );
    const onlyTitle = {
      method: 'entry',
      input: { title: 'synthetic result for title only' },
    } as const;
    await observe('crossref', onlyTitle, found(record('title-only')));
    await observe('arxiv', onlyTitle, { status: 'not-found' });

    const result = await build({
      ...spec,
      declaredCounts: { nonBibGoldCandidates: 1, distractors: 4 },
    });
    expect(offline.lookupById).not.toHaveBeenCalled();
    expect(offline.lookupByEntry).not.toHaveBeenCalled();
    const output = await snapshot(spec);
    expect(result.sha256).toBe(hash(output.bytes));
    expect(JSON.parse(stdout.mock.calls[0]![0])).toEqual({
      sha256: result.sha256,
    });
    expect(output.data.records.map(({ doi }) => doi)).toEqual([
      doi('a-pool'),
      doi('strong'),
      doi('z-bib'),
    ]);
    expect(output.data.records[0]?.abstract).toBe(exactLimit);
    expect(output.data.records.at(-1)).not.toHaveProperty('abstract');
    expect(output.parsed).toEqual(output.data);
    expect(output.bytes.toString()).not.toMatch(
      /origin|caseId|poolMembership|private-case|private-pool/u,
    );
    expect(await report(spec)).toMatchObject({
      status: 'built',
      mode: 'cache-only',
      bib: {
        total: 5,
        resolved: 2,
        excludedByReason: { conflicting: 1, 'not-found': 1, 'cache-miss': 1 },
      },
      pool: {
        total: 2,
        resolved: 1,
        additionalWorks: 1,
        excludedByReason: { ambiguous: 1 },
      },
      finalRecordCount: 3,
      oversizedAbstractsDropped: 1,
      warnings: [
        'DISTRACTOR_RATIO_BELOW_MINIMUM',
        'OVERSIZED_ABSTRACTS_DROPPED',
      ],
    });
  });

  it('deduplicates a pinned arXiv version and keeps order and hash independent of pool order', async () => {
    const arxivId = '2210.01234';
    const work = record('versioned', {
      doi: null,
      arxivId,
      type: 'preprint',
      source: 'arxiv',
    });
    const pinned = { ...work, version: 3 };
    const items = [
      { arxivId },
      { arxivId, version: 3 },
      { doi: doi('a-pool') },
    ];
    const first = await fixture(bibEntry('z-bib'), items);
    await cachedDoi('z-bib', found(record('z-bib')));
    await cachedDoi('a-pool', found(record('a-pool')));
    for (const [key, candidate] of [
      [arxivId, work],
      [arxivId + 'v3', pinned],
    ] as const) {
      const query = { method: 'id', input: { arxivId: key } } as const;
      await observe('arxiv', query, found(candidate));
      await observe('crossref', query, unsupported);
    }
    const firstBuild = await build(first);
    const firstResult = await snapshot(first);
    expect(
      firstResult.data.records.map((item) => item.arxivId ?? item.doi),
    ).toEqual([arxivId + 'v3', doi('a-pool'), doi('z-bib')]);
    expect(firstResult.data.records[0]).not.toHaveProperty('version');

    const poolJson = JSON.stringify(items.reverse());
    await writeFile(join(folder, 'pool.json'), poolJson);
    const second = {
      ...first,
      candidatePool: {
        path: first.candidatePool!.path,
        sha256: hash(poolJson),
      },
      output: {
        snapshotPath: repoPath(join(folder, 'snapshot-2.json')),
        reportPath: repoPath(join(folder, 'private', 'build-2.json')),
      },
    };
    const secondBuild = await build(second);
    expect(secondBuild.sha256).toBe(firstBuild.sha256);
    expect((await snapshot(second)).bytes.equals(firstResult.bytes)).toBe(true);
    expect(offline.lookupById).not.toHaveBeenCalled();
    expect(offline.lookupByEntry).not.toHaveBeenCalled();
  });

  it('excludes conflicting pinned versions across pool entries', async () => {
    const arxivId = '2210.01234';
    const spec = await fixture('', [
      { arxivId, version: 2 },
      { arxivId, version: 3 },
      { doi: doi('other') },
    ]);
    for (const version of [2, 3]) {
      const query = {
        method: 'id',
        input: { arxivId: arxivId + 'v' + version },
      } as const;
      await observe('crossref', query, unsupported);
      const observed = { ...record('arxiv', { doi: null, arxivId }), version };
      await observe('arxiv', query, found(observed));
    }
    await cachedDoi('other', found(record('other')));
    await build(spec);
    expect((await snapshot(spec)).data.records.map((item) => item.doi)).toEqual(
      [doi('other')],
    );
    expect(await report(spec)).toMatchObject({
      pool: { resolved: 1, excludedByReason: { conflicting: 2 } },
    });
  });

  it.each(['case', 'candidatePool'] as const)(
    'refuses protected paths in the %s',
    async (field) => {
      const spec = await fixture('', [{ doi: doi('a-pool') }]);
      const input =
        field === 'case'
          ? {
              ...spec,
              case: { ...spec.case, caseDir: spec.case.caseDir + '/GoLd' },
            }
          : {
              ...spec,
              candidatePool: {
                ...spec.candidatePool,
                path: repoPath(join(folder, 'gold', 'pool.json')),
              },
            };
      await expect(build(input)).rejects.toThrow(
        /^SOURCE_BUILD_INVALID_INPUT$/u,
      );
      expect(offline.lookupById).not.toHaveBeenCalled();
      expect(stdout).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, 'duplicate'] as const)(
    'refuses a removal build whose %s pool adds no work beyond the bibliography',
    async (poolKind) => {
      const spec = await fixture(
        bibEntry('cited'),
        poolKind ? [{ doi: doi('cited') }] : undefined,
      );
      await cachedDoi('cited', found(record('cited')));
      await expect(
        build({
          ...spec,
          declaredCounts: { nonBibGoldCandidates: 1, distractors: 0 },
        }),
      ).rejects.toThrow(/^SOURCE_BUILD_POOL_NO_ADDITIONAL_WORKS$/u);
      await expect(
        readFile(join(root, spec.output.snapshotPath)),
      ).rejects.toMatchObject({ code: 'ENOENT' });
      expect(await report(spec)).toMatchObject({
        status: 'refused',
        reason: 'SOURCE_BUILD_POOL_NO_ADDITIONAL_WORKS',
        pool: { additionalWorks: 0 },
      });
      expect(stdout).not.toHaveBeenCalled();
    },
  );

  it('refuses an extra case file and a drifted pool hash before publishing anything', async () => {
    const spec = await fixture('', [{ doi: doi('a-pool') }]);
    await writeFile(join(root, spec.case.caseDir, 'extra.tex'), 'Unlisted');
    await expect(build(spec)).rejects.toThrow(/^SOURCE_BUILD_INVALID_CASE$/u);
    await rm(join(root, spec.case.caseDir, 'extra.tex'));
    await writeFile(join(folder, 'pool.json'), '[]');
    await expect(build(spec)).rejects.toThrow(/^SOURCE_BUILD_HASH_MISMATCH$/u);
    expect(stdout).not.toHaveBeenCalled();
  });

  it('keeps the default offline if a live flag is supplied without a live spec', async () => {
    const spec = await fixture('');
    await expect(build(spec, true)).rejects.toThrow(
      /^SOURCE_BUILD_LIVE_FLAG_MISMATCH$/u,
    );
    expect(offline.lookupById).not.toHaveBeenCalled();
    expect(offline.lookupByEntry).not.toHaveBeenCalled();
  });
});
