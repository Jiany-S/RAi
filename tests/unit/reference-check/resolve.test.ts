import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDiskResolutionCache } from '../../../src/references/resolution-cache.js';
import { createDblpResolver } from '../../../src/connectors/dblp/index.js';
import { resolveReferences } from '../../../src/references/resolve.js';
import type { ReferenceInput } from '../../../src/references/resolve.js';
import type {
  ReferenceResolver,
  ResolvedRecord,
  ResolverResult,
} from '../../../src/connectors/resolver.js';
import type {
  Observation,
  ResolutionCache,
} from '../../../src/references/resolution-contracts.js';

const folders: string[] = [];
async function temporary() {
  const dir = await mkdtemp(join(tmpdir(), 'rai-reference-resolve-'));
  folders.push(dir);
  return dir;
}
afterEach(async () => {
  for (const dir of folders.splice(0)) {
    if (
      dirname(resolve(dir)) !== resolve(tmpdir()) ||
      !basename(dir).startsWith('rai-reference-resolve-')
    )
      throw new Error('UNSAFE_TEST_CLEANUP');
    await rm(dir, { recursive: true, force: true });
  }
});
const timestamp = '2026-11-16T12:00:00Z';
const record: ResolvedRecord = {
  title: 'Synthetic Research Paper',
  authors: ['Alice Example'],
  year: 2020,
  venue: 'Test Conference',
  type: 'article',
  doi: '10.1234/test',
  arxivId: null,
  source: 'crossref',
  sourceUrl: 'https://example.org/record',
  retrievedAt: timestamp,
};
const entry: ReferenceInput = {
  key: 'example',
  file: 'refs.bib',
  reference: {
    title: record.title,
    authors: record.authors,
    year: 2020,
    doi: record.doi!,
  },
};
function resolver(result: ResolverResult | (() => Promise<ResolverResult>)) {
  const invoke = typeof result === 'function' ? result : async () => result;
  return {
    lookupById: vi.fn<ReferenceResolver['lookupById']>(invoke),
    lookupByEntry: vi.fn<ReferenceResolver['lookupByEntry']>(invoke),
  };
}
function memoryCache(): ResolutionCache {
  const data = new Map<string, Observation>();
  return {
    read: async (index, query) => data.get(index + JSON.stringify(query)),
    write: async (index, query, observation) => {
      data.set(index + JSON.stringify(query), observation);
    },
  };
}
describe('reference-check/resolve', () => {
  it.each([
    'Heterogeneous Graph Transformer.',
    'Heterogeneous Graph Transformer: A Case-Sensitive Test?',
  ])(
    'preserves the exact DBLP title %s through the adapter and cache',
    async (title) => {
      const fixture = async (name: string) =>
        JSON.parse(
          await readFile(
            new URL('./fixtures/dblp/' + name + '.srj', import.meta.url),
            'utf8',
          ),
        ) as unknown;
      const selected = await fixture('title');
      // The first case uses recorded metadata. The second is an explicitly synthetic
      // punctuation mutation of that fixture, exercising the same exact selector.
      const metadata = JSON.parse(
        JSON.stringify(await fixture('metadata-title')).replaceAll(
          'Heterogeneous Graph Transformer.',
          title,
        ),
      ) as unknown;
      const empty = await fixture('missing');
      const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
        const query =
          new URLSearchParams(String(init?.body)).get('query') ?? '';
        return new Response(
          JSON.stringify(
            query.includes('SELECT DISTINCT')
              ? query.includes(JSON.stringify(title))
                ? selected
                : empty
              : metadata,
          ),
        );
      });
      let clock = Date.parse(timestamp);
      const provider = createDblpResolver({
        fetch: fetcher,
        now: () => clock,
        sleep: async (ms) => {
          clock += ms;
        },
      });
      const input: ReferenceInput[] = [
        {
          ...entry,
          reference: {
            title,
            authors: ['Ziniu Hu', 'Yuxiao Dong', 'Kuansan Wang', 'Yizhou Sun'],
            year: 2020,
          },
        },
      ];
      const cache = createDiskResolutionCache(await temporary());
      const first = await resolveReferences(input, {
        resolvers: { dblp: provider },
        cache,
      });
      expect(first.entries[0]?.indexes[0]).toMatchObject({
        status: 'found',
        complete: true,
        bestRecord: { title },
        match: { classification: 'match' },
      });
      expect(fetcher).toHaveBeenCalledTimes(2);
      const second = await resolveReferences(
        input,
        { resolvers: { dblp: provider }, cache },
        { cacheOnly: true },
      );
      expect(second.counts).toMatchObject({
        found: 1,
        cacheHits: 1,
        resolverCalls: 0,
      });
      expect(fetcher).toHaveBeenCalledTimes(2);
    },
  );
  it('omits empty normalized venue and invalid optional year without dropping a valid title search', async () => {
    const provider = resolver({ status: 'not-found' });
    const report = await resolveReferences(
      [
        {
          ...entry,
          reference: {
            title: 'BERT',
            authors: ['Jacob Devlin'],
            venue: String.raw`\empty{}`,
            year: 0,
          },
        },
      ],
      { resolvers: { crossref: provider }, cache: memoryCache() },
    );
    expect(provider.lookupByEntry.mock.calls[0]?.[0]).toEqual({
      title: 'bert',
      authors: ['jacob devlin'],
    });
    expect(report.entries[0]?.indexes[0]?.status).toBe('not-found');
  });
  it('keeps synthetic cache namespaces separate from public-index evidence', async () => {
    const folder = await temporary(),
      query = { method: 'id' as const, input: { doi: '10.1234/test' } };
    await createDiskResolutionCache(folder, 'synthetic-test-v1').write(
      'crossref',
      query,
      { retrievedAt: timestamp, result: { status: 'not-found' } },
    );
    expect(
      await createDiskResolutionCache(folder).read('crossref', query),
    ).toBeUndefined();
  });
  it('searches with given-family author phrases rather than inverted BibTeX names', async () => {
    const provider = resolver({ status: 'not-found' });
    await resolveReferences(
      [
        {
          ...entry,
          reference: { title: 'BERT', authors: ['Devlin, Jacob', 'others'] },
        },
      ],
      { resolvers: { arxiv: provider }, cache: memoryCache() },
    );
    expect(provider.lookupByEntry.mock.calls[0]?.[0]).toMatchObject({
      title: 'bert',
      authors: ['jacob devlin'],
    });
  });
  it('uses identifiers first and stops once metadata corroborates the record', async () => {
    const provider = resolver({ status: 'found', records: [record] });
    const report = await resolveReferences([entry], {
      resolvers: { crossref: provider },
      cache: memoryCache(),
    });
    expect(provider.lookupById).toHaveBeenCalledWith(
      { doi: '10.1234/test' },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(provider.lookupByEntry).not.toHaveBeenCalled();
    expect(report).toMatchObject({
      status: 'complete',
      counts: { found: 1, resolverCalls: 1 },
    });
    expect(report.entries[0]?.indexes[0]?.match?.classification).toBe('match');
  });
  it('searches after a misleading identifier, retains the conflict and prefers a confirmed match', async () => {
    const provider = resolver({ status: 'not-found' });
    provider.lookupById.mockResolvedValue({
      status: 'found',
      records: [
        { ...record, title: 'Different Paper', authors: ['Other Author'] },
      ],
    });
    provider.lookupByEntry.mockResolvedValue({
      status: 'found',
      records: [{ ...record, doi: '10.1234/corrected' }],
    });
    const report = await resolveReferences([entry], {
      resolvers: { crossref: provider },
      cache: memoryCache(),
    });
    expect(report.entries[0]?.indexes[0]).toMatchObject({
      status: 'found',
      complete: true,
      bestRecord: { doi: '10.1234/corrected' },
      match: { classification: 'match-with-differences' },
    });
    expect(report.entries[0]?.indexes[0]?.attempts).toHaveLength(2);
  });
  it('uses arXiv identifiers before entry search', async () => {
    const provider = resolver({ status: 'found', records: [record] });
    const withoutDoi: ReferenceInput = {
      ...entry,
      reference: {
        title: record.title,
        authors: record.authors,
        arxivId: '2001.12345',
      },
    };
    await resolveReferences([withoutDoi], {
      resolvers: { arxiv: provider },
      cache: memoryCache(),
    });
    expect(provider.lookupById.mock.calls[0]?.[0]).toEqual({
      arxivId: '2001.12345',
    });
  });
  it('does not interpret an inapplicable ID as an outage or absence', async () => {
    const provider = resolver({ status: 'not-found' });
    provider.lookupById.mockResolvedValue({
      status: 'unreachable',
      reason: 'unsupported-id',
    });
    const report = await resolveReferences([entry], {
      resolvers: { crossref: provider },
      cache: memoryCache(),
    });
    expect(report.entries[0]?.indexes[0]).toMatchObject({
      status: 'not-found',
      complete: true,
    });
  });
  it('one index throwing never fails the paper or becomes not-found', async () => {
    const report = await resolveReferences([entry], {
      resolvers: {
        crossref: resolver(async () => {
          throw new Error('PRIVATE_PROVIDER_BODY');
        }),
        openalex: resolver({ status: 'found', records: [record] }),
      },
      cache: memoryCache(),
    });
    expect(report.status).toBe('partial');
    expect(report.entries[0]?.indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          index: 'crossref',
          status: 'unreachable',
          reason: 'network',
        }),
        expect.objectContaining({ index: 'openalex', status: 'found' }),
      ]),
    );
    expect(JSON.stringify(report)).not.toContain('PRIVATE_PROVIDER_BODY');
  });
  it('a failed ID lookup remains visible even if the later title search is empty', async () => {
    const provider = resolver({ status: 'not-found' });
    provider.lookupById.mockResolvedValue({
      status: 'unreachable',
      reason: 'rate-limited',
    });
    const report = await resolveReferences([entry], {
      resolvers: { crossref: provider },
      cache: memoryCache(),
    });
    expect(report.entries[0]?.indexes[0]).toMatchObject({
      status: 'unreachable',
      complete: false,
      reason: 'rate-limited',
    });
  });
  it('valid search candidates that do not match remain candidates, not fabrication findings', async () => {
    const provider = resolver({
      status: 'found',
      records: [{ ...record, title: 'Different', authors: ['Other'] }],
    });
    const report = await resolveReferences([entry], {
      resolvers: { crossref: provider },
      cache: memoryCache(),
    });
    expect(report.entries[0]?.indexes[0]).toMatchObject({
      status: 'found',
      match: { classification: 'no-match' },
    });
    expect(JSON.stringify(report)).not.toContain('fabricated');
  });
  it('restarts from disk with zero resolver calls and the original retrieval times', async () => {
    const folder = await temporary(),
      provider = resolver({ status: 'found', records: [record] });
    const first = await resolveReferences([entry], {
      resolvers: { crossref: provider },
      cache: createDiskResolutionCache(folder),
      now: () => Date.parse(timestamp),
    });
    const forbidden = resolver(async () => {
      throw new Error('NETWORK_FORBIDDEN');
    });
    const second = await resolveReferences([entry], {
      resolvers: { crossref: forbidden },
      cache: createDiskResolutionCache(folder),
      now: () => Date.parse(timestamp) + 86400000,
    });
    expect(second.entries).toEqual(
      first.entries.map((e) => ({
        ...e,
        indexes: e.indexes.map((i) => ({
          ...i,
          attempts: i.attempts.map((a) => ({ ...a, cache: 'hit' })),
        })),
      })),
    );
    expect(second.counts).toMatchObject({ cacheHits: 1, resolverCalls: 0 });
    expect(forbidden.lookupById).not.toHaveBeenCalled();
    expect(forbidden.lookupByEntry).not.toHaveBeenCalled();
  });
  it('caches not-found and outage responses; explicit refresh invokes providers again', async () => {
    const cache = createDiskResolutionCache(await temporary()),
      provider = resolver({ status: 'unreachable', reason: 'rate-limited' });
    await resolveReferences([entry], {
      resolvers: { crossref: provider },
      cache,
    });
    const calls =
      provider.lookupById.mock.calls.length +
      provider.lookupByEntry.mock.calls.length;
    await resolveReferences([entry], {
      resolvers: { crossref: provider },
      cache,
    });
    expect(
      provider.lookupById.mock.calls.length +
        provider.lookupByEntry.mock.calls.length,
    ).toBe(calls);
    await resolveReferences(
      [entry],
      { resolvers: { crossref: provider }, cache },
      { refresh: true },
    );
    expect(
      provider.lookupById.mock.calls.length +
        provider.lookupByEntry.mock.calls.length,
    ).toBe(calls * 2);
  });
  it('cache-only misses dispatch nothing and are not provider absence', async () => {
    const provider = resolver({ status: 'not-found' });
    const report = await resolveReferences(
      [entry],
      { resolvers: { crossref: provider }, cache: memoryCache() },
      { cacheOnly: true },
    );
    expect(report.entries[0]?.indexes[0]).toMatchObject({
      status: 'unreachable',
      reason: 'cache-miss',
    });
    expect(report.counts.resolverCalls).toBe(0);
    expect(provider.lookupById).not.toHaveBeenCalled();
  });
  it('does not silently fall through to the network after corrupt cache data', async () => {
    const folder = await temporary(),
      cache = createDiskResolutionCache(folder),
      provider = resolver({ status: 'found', records: [record] });
    await resolveReferences([entry], {
      resolvers: { crossref: provider },
      cache,
    });
    const file = (await readdir(join(folder, 'crossref')))[0]!;
    await writeFile(join(folder, 'crossref', file), '{ invalid');
    provider.lookupById.mockClear();
    provider.lookupByEntry.mockClear();
    const report = await resolveReferences([entry], {
      resolvers: { crossref: provider },
      cache,
    });
    expect(report.status).toBe('partial');
    expect(report.entries[0]?.indexes[0]?.reason).toBe('cache-read-failed');
    // A different search query can still run; the corrupted ID query never reruns.
    expect(provider.lookupById).not.toHaveBeenCalled();
  });
  it('deduplicates identical concurrent entry queries while preserving both entry locations', async () => {
    const provider = resolver({ status: 'found', records: [record] });
    const report = await resolveReferences(
      [entry, { ...entry, file: 'other.bib' }],
      { resolvers: { crossref: provider }, cache: memoryCache() },
    );
    expect(provider.lookupById).toHaveBeenCalledTimes(1);
    expect(report.entries.map((e) => e.file)).toEqual([
      'refs.bib',
      'other.bib',
    ]);
  });
  it('bounds a noncooperating index and pre-cancelled calls', async () => {
    const provider = resolver(async () => new Promise(() => {}));
    const timed = await resolveReferences(
      [entry],
      { resolvers: { crossref: provider }, cache: memoryCache() },
      { timeoutMs: 20 },
    );
    expect(timed.entries[0]?.indexes[0]).toMatchObject({
      status: 'unreachable',
      reason: 'timeout',
    });
    provider.lookupById.mockClear();
    const cancelled = await resolveReferences(
      [entry],
      { resolvers: { crossref: provider }, cache: memoryCache() },
      { signal: AbortSignal.abort() },
    );
    expect(cancelled.entries[0]?.indexes[0]?.reason).toBe('cancelled');
    expect(provider.lookupById).not.toHaveBeenCalled();
  });
  it('rejects malformed success records instead of claiming absence', async () => {
    const bad = resolver({ status: 'found', records: [] });
    const report = await resolveReferences([entry], {
      resolvers: { crossref: bad },
      cache: memoryCache(),
    });
    expect(report.entries[0]?.indexes[0]).toMatchObject({
      status: 'unreachable',
      reason: 'invalid-response',
    });
  });
  it('keeps returned metadata and a cache-write failure visible together', async () => {
    const report = await resolveReferences([entry], {
      resolvers: { crossref: resolver({ status: 'found', records: [record] }) },
      cache: {
        read: async () => undefined,
        write: async () => {
          throw new Error('DISK_FULL');
        },
      },
    });
    expect(report.entries[0]?.indexes[0]).toMatchObject({
      status: 'found',
      complete: false,
      reason: 'cache-write-failed',
    });
    expect(JSON.stringify(report)).not.toContain('DISK_FULL');
  });
  it('stores bounded query hashes, validates envelopes, and preserves provider extensions', async () => {
    const folder = await temporary(),
      cache = createDiskResolutionCache(folder),
      query = { method: 'entry' as const, input: { title: 'A private title' } };
    const extended = {
      ...record,
      versionHistoryComplete: false,
      versions: [{ version: 1 }],
    };
    await cache.write('arxiv', query, {
      retrievedAt: timestamp,
      result: { status: 'found', records: [extended] },
    });
    const [file] = await readdir(join(folder, 'arxiv'));
    expect(file).toMatch(/^[a-f0-9]{64}\.json$/);
    expect((await cache.read('arxiv', query))?.result).toMatchObject({
      records: [{ versionHistoryComplete: false, versions: [{ version: 1 }] }],
    });
    const raw = JSON.parse(
      await readFile(join(folder, 'arxiv', file!), 'utf8'),
    ) as { index: string };
    raw.index = 'crossref';
    await writeFile(join(folder, 'arxiv', file!), JSON.stringify(raw));
    await expect(cache.read('arxiv', query)).rejects.toThrow(
      'INVALID_REFERENCE_CACHE',
    );
  });
  it('rejects oversized caches and invalid options without dispatch', async () => {
    const folder = await temporary(),
      cache = createDiskResolutionCache(folder),
      query = { method: 'id' as const, input: { doi: '10.1234/test' } };
    await cache.write('crossref', query, {
      retrievedAt: timestamp,
      result: { status: 'not-found' },
    });
    const file = (await readdir(join(folder, 'crossref')))[0]!;
    await writeFile(join(folder, 'crossref', file), 'x'.repeat(4194305));
    await expect(cache.read('crossref', query)).rejects.toThrow(
      'INVALID_REFERENCE_CACHE',
    );
    await expect(
      resolveReferences(
        [entry],
        { resolvers: {}, cache },
        { cacheOnly: true, refresh: true },
      ),
    ).rejects.toThrow('INVALID_RESOLUTION_OPTIONS');
  });
});
