import { afterEach, expect, it, vi } from 'vitest';
import type { ResolvedRecord } from '../../../src/connectors/resolver.js';
import { resolveReferences } from '../../../src/references/resolve.js';
import { createSnapshotSourceAccess } from '../../../src/review-ui/source-snapshot.js';
import { SOURCE_SNAPSHOT_LIMITS } from '../../../src/review-ui/source-snapshot.js';
import type { SourceSnapshot } from '../../../src/review-ui/source-snapshot.js';

const record = (
  change: Partial<ResolvedRecord & { version?: number }> = {},
) => ({
  title: 'Synthetic Germination Measurements',
  authors: ['Alice Example'],
  year: 2026,
  venue: 'Synthetic Journal',
  type: 'article',
  doi: '10.1234/synthetic',
  arxivId: null,
  source: 'crossref',
  sourceUrl: 'https://example.invalid/metadata',
  retrievedAt: '2026-11-29T00:00:00Z',
  ...change,
});
const snapshot = (
  records: SourceSnapshot['records'] = [record()],
): SourceSnapshot => ({
  schemaVersion: 'rai-source-snapshot@1',
  documents: [
    {
      sourceId: 'unit-one',
      work: 'doi:10.1234/synthetic',
      authorization: 'operator-selected',
      section: 'Methods',
      text: 'Synthetic measurements; no real research result.',
    },
  ],
  records,
});
afterEach(() => vi.unstubAllGlobals());

it('preserves complete multi-author metadata within explicit author and aggregate byte bounds', async () => {
  const authors = Array.from(
    { length: 114 },
    (_, index) => 'Synthetic Author ' + index,
  );
  const original = record({
    authors,
    doi: null,
    arxivId: null,
    source: 'openalex',
  });
  const access = createSnapshotSourceAccess(snapshot([original]));
  expect(
    await access.resolution.resolvers.openalex!.lookupByEntry({
      title: original.title,
    }),
  ).toEqual({
    status: 'found',
    records: [original],
  });
  expect(access.candidates).toEqual([]);
  expect(SOURCE_SNAPSHOT_LIMITS.authorsPerRecord).toBe(1000);
  const maximum = record({
    authors: Array.from({ length: 1000 }, (_, index) => 'Author ' + index),
  });
  expect(
    await createSnapshotSourceAccess(
      snapshot([maximum]),
    ).resolution.resolvers.crossref!.lookupById({ doi: maximum.doi! }),
  ).toEqual({ status: 'found', records: [maximum] });
  expect(() =>
    createSnapshotSourceAccess(
      snapshot([record({ authors: [...maximum.authors, 'One too many'] })]),
    ),
  ).toThrow('INVALID_SOURCE_SNAPSHOT');
  expect(() =>
    createSnapshotSourceAccess(
      snapshot([record({ authors: Array(1000).fill('A'.repeat(300)) })]),
    ),
  ).toThrow('SOURCE_SNAPSHOT_METADATA_LIMIT');
  expect(() =>
    createSnapshotSourceAccess(
      snapshot([record({ authors: ['A'.repeat(4097)] })]),
    ),
  ).toThrow('INVALID_SOURCE_SNAPSHOT');
});

it('preserves original provider origins and metadata instead of fabricating one shared provider', async () => {
  const sources = ['crossref', 'arxiv', 'dblp', 'openalex', 'semantic-scholar'];
  const records = sources.map((source, i) =>
    record({
      source,
      doi: '10.1234/provider-' + i,
      sourceUrl: 'https://example.invalid/' + source,
      retrievedAt: `2026-11-${20 + i}T01:02:03+02:00`,
    }),
  );
  const access = createSnapshotSourceAccess(snapshot(records));
  expect(access.mode).toBe('snapshot-replay');
  expect(Object.keys(access.resolution.resolvers)).toEqual(sources);
  for (const original of records) {
    const resolver =
      access.resolution.resolvers[
        original.source as keyof typeof access.resolution.resolvers
      ]!;
    expect(await resolver.lookupById({ doi: original.doi! })).toEqual({
      status: 'found',
      records: [original],
    });
  }
  expect(Object.isFrozen(access.resolution.resolvers)).toBe(true);
  expect(access.limitations).toContain(
    'snapshot-replay-not-fresh-identity-validation',
  );
});

it('keeps cache-only match timestamps conservative and leaves unobserved query absences uncached', async () => {
  const old = record({ retrievedAt: '2020-01-01T00:00:00Z' });
  const unrelated = record({
    doi: '10.1234/unrelated',
    title: 'Unrelated metadata',
    retrievedAt: '2026-11-29T00:00:00Z',
  });
  const access = createSnapshotSourceAccess(snapshot([old, unrelated]));
  const result = await resolveReferences(
    [
      {
        file: 'selected.bib',
        key: 'old',
        reference: access.candidates[0]!.reference,
      },
    ],
    access.resolution,
    { cacheOnly: true },
  );
  expect(result.counts).toMatchObject({
    found: 1,
    cacheHits: 1,
    resolverCalls: 0,
  });
  expect(result.entries[0]!.indexes[0]!.bestRecord).toEqual(old);
  expect(result.entries[0]!.indexes[0]!.attempts[0]!.retrievedAt).toBe(
    old.retrievedAt,
  );
  expect(
    await access.resolution.cache.read('crossref', {
      method: 'id',
      input: { doi: '10.1234/unobserved' },
    }),
  ).toBeUndefined();
  const multiple = createSnapshotSourceAccess(
    snapshot([{ ...old, retrievedAt: '2022-01-01T00:00:00Z' }, old, unrelated]),
  );
  expect(
    (
      await multiple.resolution.cache.read('crossref', {
        method: 'id',
        input: { doi: old.doi! },
      })
    )?.retrievedAt,
  ).toBe(old.retrievedAt);
});

it('requires every supplied identifier and exact requested arXiv version, with no ID-to-title fallback', async () => {
  const observed = record({
    arxivId: '2608.12345',
    version: 2,
    source: 'arxiv',
  });
  const access = createSnapshotSourceAccess(snapshot([observed]));
  const resolver = access.resolution.resolvers.arxiv!;
  expect(
    await resolver.lookupById({ doi: observed.doi!, arxivId: '2608.12345v2' }),
  ).toEqual({ status: 'found', records: [observed] });
  for (const query of [
    { doi: observed.doi!, arxivId: '2608.54321v2' },
    { doi: '10.1234/wrong', arxivId: '2608.12345v2' },
    { arxivId: '2608.12345v1' },
    { arxivId: '2608.12345v3' },
  ])
    expect(await resolver.lookupById(query)).toEqual({ status: 'not-found' });
  for (const query of [
    {},
    { doi: '' },
    { doi: 'malformed', arxivId: '2608.12345v2' },
    { arxivId: '2613.12345v2' },
  ])
    expect(await resolver.lookupById(query)).toEqual({
      status: 'unreachable',
      reason: 'invalid-input',
    });
  const unknown = createSnapshotSourceAccess(
    snapshot([record({ arxivId: '2608.12345', source: 'arxiv' })]),
  );
  expect(
    await unknown.resolution.resolvers.arxiv!.lookupById({
      arxivId: '2608.12345v2',
    }),
  ).toEqual({ status: 'not-found' });
  const explicit = createSnapshotSourceAccess(
    snapshot([record({ arxivId: '2608.12345v2', source: 'arxiv' })]),
  );
  expect(
    (
      await explicit.resolution.resolvers.arxiv!.lookupById({
        arxivId: 'https://arxiv.org/pdf/2608.12345v2.pdf',
      })
    ).status,
  ).toBe('found');
});

it('rejects contradictory/malformed supplied identity metadata, unsupported origins and unknown properties', () => {
  for (const changed of [
    { arxivId: '2608.12345v1', version: 2 },
    { arxivId: null, version: 1 },
    { doi: '10.48550/arxiv.2608.54321', arxivId: '2608.12345v1' },
    { doi: '10.48550/arxiv.https://arxiv.org/abs/2608.12345' },
    { doi: '10.1234/\ud800' },
    { source: 'snapshot' },
    { hiddenAuthority: true },
  ])
    expect(() =>
      createSnapshotSourceAccess(snapshot([record(changed)])),
    ).toThrow('INVALID_SOURCE_SNAPSHOT');
  expect(() =>
    createSnapshotSourceAccess({ ...snapshot(), extra: true }),
  ).toThrow('INVALID_SOURCE_SNAPSHOT');
});

it('links candidates only to exact corpus identifiers and keeps explicit arXiv version information', () => {
  const input = snapshot([
    record(),
    record({ doi: '10.1234/unlinked' }),
    record({ doi: null, arxivId: '2608.12345', version: 1, source: 'arxiv' }),
    record({ doi: null, arxivId: '2608.12345', version: 2, source: 'arxiv' }),
    record({ doi: null, arxivId: '2608.12345', source: 'arxiv' }),
  ]);
  const access = createSnapshotSourceAccess({
    ...input,
    documents: [
      ...input.documents,
      {
        ...input.documents[0],
        sourceId: 'arxiv-one',
        work: 'arxiv:2608.12345v1',
      },
    ],
  });
  expect(access.candidates).toHaveLength(2);
  expect(access.candidates[1]!.reference.arxivId).toBe('2608.12345v1');
  expect(access.candidates.map((item) => item.reference.doi)).not.toContain(
    '10.1234/unlinked',
  );
});

it('enforces record, metadata, candidate and source budgets without silently truncating', () => {
  expect(
    createSnapshotSourceAccess(
      snapshot(Array.from({ length: 50 }, () => record())),
    ).candidates,
  ).toHaveLength(50);
  expect(() =>
    createSnapshotSourceAccess(
      snapshot(Array.from({ length: 51 }, () => record())),
    ),
  ).toThrow('SOURCE_SNAPSHOT_CANDIDATE_LIMIT');
  const many = Array.from({ length: 200 }, (_, i) =>
    record({ doi: '10.1234/item-' + i }),
  );
  expect(
    Object.keys(
      createSnapshotSourceAccess(snapshot(many)).resolution.resolvers,
    ),
  ).toEqual(['crossref']);
  expect(() =>
    createSnapshotSourceAccess(snapshot([...many, record()])),
  ).toThrow('INVALID_SOURCE_SNAPSHOT');
  expect(() =>
    createSnapshotSourceAccess(
      snapshot(
        Array.from({ length: 3 }, (_, i) =>
          record({ doi: '10.1234/large-' + i, abstract: 'A'.repeat(90_000) }),
        ),
      ),
    ),
  ).toThrow('SOURCE_SNAPSHOT_METADATA_LIMIT');
  expect(() =>
    createSnapshotSourceAccess(snapshot([record({ title: 'A'.repeat(4097) })])),
  ).toThrow('INVALID_SOURCE_SNAPSHOT');
  const input = snapshot();
  expect(() =>
    createSnapshotSourceAccess({
      ...input,
      documents: [{ ...input.documents[0], text: 'A'.repeat(120_001) }],
    }),
  ).toThrow('INVALID_SOURCE_DOCUMENTS');
});

it('isolates input and returned document, candidate, lookup and cache mutations', async () => {
  const input = snapshot();
  const access = createSnapshotSourceAccess(input);
  input.records[0]!.authors[0] = 'Caller replacement';
  input.documents[0]!.text = 'Caller replacement';
  access.documents[0]!.text = 'Returned replacement';
  access.candidates[0]!.reference.title = 'Returned replacement';
  const resolver = access.resolution.resolvers.crossref!;
  const first = await resolver.lookupById({ doi: '10.1234/synthetic' });
  if (first.status !== 'found') throw Error('TEST_EXPECTED_FOUND');
  first.records[0]!.authors[0] = 'Returned replacement';
  expect(await resolver.lookupById({ doi: '10.1234/synthetic' })).toEqual({
    status: 'found',
    records: [record()],
  });
  expect(access.documents[0]!.text).toContain('Synthetic measurements');
  expect(access.candidates[0]!.reference.title).toBe(record().title);
  const cache = access.resolution.cache;
  const query = { method: 'id' as const, input: { doi: '10.1234/injected' } };
  await cache.write('crossref', query, {
    retrievedAt: '2099-01-01T00:00:00Z',
    result: { status: 'found', records: [record({ doi: query.input.doi })] },
  });
  expect(await cache.read('crossref', query)).toBeUndefined();
  const originalQuery = {
    method: 'id' as const,
    input: { doi: '10.1234/synthetic' },
  };
  const cached = await cache.read('crossref', originalQuery);
  if (cached?.result.status !== 'found') throw Error('TEST_EXPECTED_FOUND');
  cached.result.records[0]!.title = 'Cached replacement';
  expect((await cache.read('crossref', originalQuery))?.result).toEqual({
    status: 'found',
    records: [record()],
  });
});

it('bounds metadata-only title matching, reports excess ambiguity, and respects cancellation', async () => {
  const withoutIds = record({ doi: null, arxivId: null });
  const access = createSnapshotSourceAccess(snapshot([withoutIds]));
  const resolver = access.resolution.resolvers.crossref!;
  expect(
    await resolver.lookupByEntry({
      title: 'synthetic germination measurements.',
      authors: ['Alice Example'],
      year: 2026,
    }),
  ).toEqual({ status: 'found', records: [withoutIds] });
  expect(
    await resolver.lookupByEntry({ title: withoutIds.title, year: 2025 }),
  ).toEqual({ status: 'not-found' });
  expect(
    await resolver.lookupByEntry({
      title: withoutIds.title,
      authors: ['Wrong Author'],
    }),
  ).toEqual({ status: 'not-found' });
  expect(await resolver.lookupByEntry({})).toEqual({
    status: 'unreachable',
    reason: 'invalid-input',
  });
  expect(
    await resolver.lookupById(
      { doi: '10.1234/synthetic' },
      { signal: AbortSignal.abort() },
    ),
  ).toEqual({ status: 'unreachable', reason: 'cancelled' });
  const ambiguous = createSnapshotSourceAccess(
    snapshot(Array.from({ length: 6 }, () => withoutIds)),
  );
  expect(
    await ambiguous.resolution.resolvers.crossref!.lookupByEntry({
      title: withoutIds.title,
    }),
  ).toEqual({ status: 'unreachable', reason: 'busy' });
  expect(access.candidates).toEqual([]);
  expect(
    Object.keys(createSnapshotSourceAccess(snapshot([])).resolution.resolvers),
  ).toEqual([]);
});

it('runs the real resolution pipeline entirely from snapshot cache with no fetch or invented provider fields', async () => {
  const fetcher = vi.fn(() => {
    throw Error('UNEXPECTED_FETCH');
  });
  vi.stubGlobal('fetch', fetcher);
  const original = record({ source: 'openalex', doi: '10.1234/synthetic' });
  const access = createSnapshotSourceAccess(snapshot([original]));
  const result = await resolveReferences(
    [
      {
        file: 'selected.bib',
        key: 'synthetic',
        reference: access.candidates[0]!.reference,
      },
    ],
    access.resolution,
    { cacheOnly: true },
  );
  expect(result.counts).toMatchObject({
    found: 1,
    cacheHits: 1,
    resolverCalls: 0,
  });
  expect(result.entries[0]!.indexes[0]!.bestRecord).toEqual(original);
  expect(result.entries[0]!.indexes[0]!.attempts[0]!.retrievedAt).toBe(
    original.retrievedAt,
  );
  expect(result.entries[0]!.indexes[0]!.bestRecord).not.toHaveProperty(
    'abstract',
  );
  expect(fetcher).not.toHaveBeenCalled();
});
