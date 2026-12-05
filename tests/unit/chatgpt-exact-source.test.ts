import { expect, it, vi } from 'vitest';
import { createPublicChatEvidence } from '../../src/chatgpt-review/evidence.js';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { createMemoryChatReviewStore } from '../../src/chatgpt-review/state.js';
import { chatAccess, chatEvidence } from '../helpers/chatgpt-review.js';
import { reviewOwner } from '../helpers/owned-review.js';
import type { ResolvedRecord } from '../../src/connectors/resolver.js';
import type { PreparedSource } from '../../src/chatgpt-review/preparation.js';

const signal = () => AbortSignal.timeout(15_000);
// Original synthetic provider responses: routing/identity controls, not paper evidence.
const atom = (id = '1706.03762v7') =>
  `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:o="http://a9.com/-/spec/opensearch/1.1/"><o:totalResults>1</o:totalResults><entry><id>https://arxiv.org/abs/${id}</id><title>CONTROL ONLY source</title><author><name>Test Researcher</name></author><published>2017-06-12T17:57:34Z</published><updated>2023-01-01T12:00:00Z</updated><summary>Original synthetic abstract, not scientific evidence.</summary></entry></feed>`;
const crossref = (DOI = '10.1234/exact-source') =>
  Response.json({
    message: {
      DOI,
      title: ['CONTROL ONLY DOI source'],
      type: 'journal-article',
      abstract: 'Original synthetic abstract.',
    },
  });

it.each([
  '1706.03762v7',
  'arXiv:1706.03762v7',
  'https://arxiv.org/abs/1706.03762v7',
  'https://arxiv.org/pdf/1706.03762v7.pdf',
])(
  'routes exact arXiv input %s to one fixed index ID request and retains its observed version',
  async (terms) => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(atom()));
    const [source] = await createPublicChatEvidence({ fetch: fetcher }).search(
      terms,
      signal(),
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetcher.mock.calls[0]![0]));
    expect(url.origin).toBe('https://export.arxiv.org');
    expect(url.searchParams.get('id_list')).toBe('1706.03762v7');
    expect(url.searchParams.has('search_query')).toBe(false);
    expect(source).toMatchObject({
      work: 'arxiv:1706.03762v7',
      access: 'abstract',
      record: {
        arxivId: '1706.03762',
        version: 7,
        sourceUrl: 'https://arxiv.org/abs/1706.03762v7',
      },
    });
    expect(source!.limitations.join(' ')).toContain('abstract only');
  },
);

it.each([
  '10.1234/EXACT-source',
  'doi:10.1234/exact-source',
  'https://doi.org/10.1234/exact-source',
])(
  'routes exact DOI %s directly without a title search or provider substitution',
  async (terms) => {
    const fetcher = vi.fn<typeof fetch>(async () => crossref());
    const sources = await createPublicChatEvidence({ fetch: fetcher }).search(
      terms,
      signal(),
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0]![0])).toBe(
      'https://api.crossref.org/works/10.1234%2Fexact-source',
    );
    expect(sources).toHaveLength(1);
    expect(sources[0]!.record!.doi).toBe('10.1234/exact-source');
  },
);

it('refuses a different DOI returned by the exact lookup instead of accepting its self-consistent identity', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    crossref('10.1234/wrong-paper'),
  );
  expect(
    await createPublicChatEvidence({ fetch: fetcher }).search(
      'doi:10.1234/exact-source',
      signal(),
    ),
  ).toEqual([]);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each(['1706.03762v1', '1706.03762', '1706.04599v7'])(
  'does not substitute returned arXiv identity/version %s for the requested v7',
  async (returned) => {
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response(atom(returned)),
    );
    expect(
      await createPublicChatEvidence({ fetch: fetcher }).search(
        'arXiv:1706.03762v7',
        signal(),
      ),
    ).toEqual([]);
  },
);

async function fixture(
  evidence: NonNullable<
    Parameters<typeof createChatReviewService>[0]['evidence']
  >,
) {
  const access = await chatAccess('latex');
  const store = createMemoryChatReviewStore();
  const service = createChatReviewService({
    store,
    snapshots: {
      async getCurrentReviewSnapshot() {
        return structuredClone(access);
      },
    },
    evidence,
  });
  const opened = await service.open(
    reviewOwner,
    { projectId: access.project.id, snapshotId: access.snapshot.id },
    signal(),
  );
  return { service, store, handle: opened.ref.handle };
}

const versionedSource = (
  supplied: Partial<ResolvedRecord> & { version?: number } = {},
): PreparedSource => ({
  ...chatEvidence,
  id: 'synthetic-versioned-source',
  work: 'arxiv:1706.03762v7',
  record: {
    ...chatEvidence.record!,
    doi: null,
    arxivId: '1706.03762',
    source: 'arxiv',
    sourceUrl: 'https://arxiv.org/abs/1706.03762v7',
    ...supplied,
  },
});
const versionConflicts = [
  { name: 'separate version', supplied: { version: 1 } },
  { name: 'identifier version', supplied: { arxivId: '1706.03762v1' } },
  {
    name: 'both record version markers',
    supplied: { arxivId: '1706.03762v1', version: 1 },
  },
];

it.each(versionConflicts)(
  'refuses conflicting $name at the provider/service boundary before caching text',
  async ({ supplied }) => {
    const conflict = versionedSource(supplied);
    const search = vi.fn(async () => [conflict]);
    const { service, store, handle } = await fixture({ search });
    const result = await service.source(
      reviewOwner,
      { handle, searchTerms: '1706.03762v7' },
      signal(),
    );
    expect(result.passages).toEqual([]);
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenLastCalledWith(
      '1706.03762v7',
      expect.any(AbortSignal),
    );
    const state = await store.load(reviewOwner.subject, handle, signal());
    expect(
      state!.document.sources.some((source) => source.id === conflict.id),
    ).toBe(false);
    expect(state!.sourceReads).toBe(1);
  },
);

it.each(versionConflicts)(
  'does not select cached conflicting $name for a pinned request',
  async ({ supplied }) => {
    const conflict = versionedSource(supplied);
    const search = vi.fn(async () => [conflict]);
    const { service, store, handle } = await fixture({ search });
    await service.source(
      reviewOwner,
      { handle, searchTerms: 'seed source' },
      signal(),
    );
    search.mockResolvedValue([]);
    const result = await service.source(
      reviewOwner,
      { handle, searchTerms: '1706.03762v7' },
      signal(),
    );
    expect(result.passages).toEqual([]);
    expect(search).toHaveBeenCalledTimes(2);
    expect(search).toHaveBeenLastCalledWith(
      '1706.03762v7',
      expect.any(AbortSignal),
    );
    const state = await store.load(reviewOwner.subject, handle, signal());
    expect(state!.sourceReads).toBe(2);
  },
);

it('does not let a consistent discovery authorize a conflicting retained record with the same source ID', async () => {
  const search = vi.fn(async () => [versionedSource({ version: 1 })]);
  const { service, store, handle } = await fixture({ search });
  await service.source(
    reviewOwner,
    { handle, searchTerms: 'seed source' },
    signal(),
  );
  search.mockResolvedValue([versionedSource({ version: 7 })]);
  const result = await service.source(
    reviewOwner,
    { handle, searchTerms: '1706.03762v7' },
    signal(),
  );
  expect(result.passages).toEqual([]);
  expect(search).toHaveBeenCalledTimes(2);
  const state = await store.load(reviewOwner.subject, handle, signal());
  expect(
    state!.document.sources.find(
      (source) => source.id === 'synthetic-versioned-source',
    )!.record,
  ).toMatchObject({ version: 1 });
});

it.each([
  {},
  { version: 7 },
  { arxivId: '1706.03762v7' },
  { arxivId: '1706.03762v7', version: 7 },
])(
  'retains consistent and legacy absent version markers %j in the actual service cache',
  async (supplied) => {
    const search = vi.fn(async () => [versionedSource(supplied)]);
    const { service, handle } = await fixture({ search });
    const first = await service.source(
      reviewOwner,
      { handle, searchTerms: '1706.03762v7' },
      signal(),
    );
    const cached = await service.source(
      reviewOwner,
      { handle, searchTerms: 'https://arxiv.org/abs/1706.03762v7' },
      signal(),
    );
    expect(first.passages).toHaveLength(1);
    expect(first.passages[0]!.access).toBe('abstract');
    expect(cached.passages).toHaveLength(1);
    expect(search).toHaveBeenCalledTimes(1);
  },
);

it('does not let one cached common word intercept a request for a different paper', async () => {
  const unrelated = {
    ...chatEvidence,
    title: 'Unrelated public source',
    text: 'This paper reports unrelated statistics.',
  };
  const search = vi.fn(async () => [unrelated]);
  const { service, handle } = await fixture({ search });
  await service.source(
    reviewOwner,
    { handle, searchTerms: 'seed source' },
    signal(),
  );
  search.mockResolvedValue([]);
  const result = await service.source(
    reviewOwner,
    { handle, searchTerms: 'Attention Is All You Need' },
    signal(),
  );
  expect(search.mock.calls).toHaveLength(2);
  expect(result.passages).toEqual([]);
});

it('checks exact identity again at the service boundary, including cached abstract text containing another ID', async () => {
  const wrong = {
    ...chatEvidence,
    text: 'This unrelated abstract mentions 10.1234/exact-source.',
  };
  const search = vi.fn(async () => [wrong]);
  const { service, handle } = await fixture({ search });
  await service.source(
    reviewOwner,
    { handle, searchTerms: 'seed source' },
    signal(),
  );
  const result = await service.source(
    reviewOwner,
    { handle, searchTerms: '10.1234/exact-source' },
    signal(),
  );
  expect(search.mock.calls).toHaveLength(2);
  expect(result.passages).toEqual([]);
});

it('reuses an exact pinned source but refreshes an unversioned arXiv request', async () => {
  const sources = await createPublicChatEvidence({
    fetch: async () => new Response(atom()),
  }).search('1706.03762v7', signal());
  const search = vi.fn(async () => sources);
  const { service, handle } = await fixture({ search });
  await service.source(
    reviewOwner,
    { handle, searchTerms: 'arXiv:1706.03762v7' },
    signal(),
  );
  await service.source(
    reviewOwner,
    { handle, searchTerms: 'https://arxiv.org/abs/1706.03762v7' },
    signal(),
  );
  expect(search).toHaveBeenCalledTimes(1);
  await service.source(
    reviewOwner,
    { handle, searchTerms: 'arXiv:1706.03762' },
    signal(),
  );
  expect(search).toHaveBeenCalledTimes(2);
});

it('keeps a one-dispatch exact-ID request inside its existing budget and does not invent an unavailable abstract', async () => {
  const fetcher = vi.fn<typeof fetch>(
    async () => new Response(atom().replace(/<summary>.*?<\/summary>/u, '')),
  );
  const sources = await createPublicChatEvidence({
    fetch: fetcher,
    maxRequests: 1,
  }).search('1706.03762v7', signal());
  expect(sources).toEqual([]);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('saves a direct arXiv abstract with supported record fields and distinct version identities', async () => {
  const first = await createPublicChatEvidence({
    fetch: async () => new Response(atom('1706.03762v1')),
  }).search('1706.03762v1', signal());
  const seventh = await createPublicChatEvidence({
    fetch: async () => new Response(atom()),
  }).search('1706.03762v7', signal());
  expect(first[0]!.id).not.toBe(seventh[0]!.id);
  const search = vi.fn(async () => first);
  const { service, handle } = await fixture({ search });
  const a = await service.source(
    reviewOwner,
    { handle, searchTerms: '1706.03762v1' },
    signal(),
  );
  search.mockResolvedValue(seventh);
  const b = await service.source(
    reviewOwner,
    { handle, searchTerms: '1706.03762v7' },
    signal(),
  );
  expect(a.passages[0]!.id).not.toBe(b.passages[0]!.id);
  expect(b.panel.saved.state).toBe('saved');
  expect(b.passages[0]!.access).toBe('abstract');
  expect(search).toHaveBeenCalledTimes(2);
});

it.each([
  'https://arxiv.org.evil.example/abs/1706.03762v7',
  'https://user@arxiv.org/abs/1706.03762v7',
  'https://arxiv.org/abs/1706.03762v7?redirect=elsewhere',
  'https://doi.org/10.1234/exact-source#secret',
  'https://127.0.0.1/private',
])('does not turn URL %s into an arbitrary fetch', async (terms) => {
  const fetcher = vi.fn<typeof fetch>();
  await expect(
    createPublicChatEvidence({ fetch: fetcher }).search(terms, signal()),
  ).rejects.toMatchObject({ code: 'WEB_SOURCE_URL_REFUSED' });
  expect(fetcher).not.toHaveBeenCalled();
});
