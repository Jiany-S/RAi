import { pdfFixture } from '../helpers/document-extract.js';
import { expect, it, vi } from 'vitest';
import { createPublicChatEvidence } from '../../src/chatgpt-review/evidence.js';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { createMemoryChatReviewStore } from '../../src/chatgpt-review/state.js';
import {
  chatAccess,
  chatClaim,
  chatEvidence,
} from '../helpers/chatgpt-review.js';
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

it('reads a verified arXiv PDF after a cached abstract and saves a version-pinned citation preview', async () => {
  const quote =
    'A borrowed method improves benchmark performance under fixed memory limits.';
  const pdfDownload = vi.fn(async () =>
    Buffer.from(pdfFixture(['Page one', 'Page two', 'Page three', quote])),
  );
  const evidence = createPublicChatEvidence({
    fetch: async () => new Response(atom()),
    arxivPdfFetcher: pdfDownload,
  });
  const { service, handle } = await fixture(evidence);
  const work = await service.work(reviewOwner, { handle }, signal());
  const recorded = await service.record(
    reviewOwner,
    {
      handle,
      expectedVersion: 0,
      batchId: work.batch!.id,
      assessments: work.batch!.units.map((u) => ({
        unitId: u.id,
        findings: u.passage.text.includes(chatClaim)
          ? [
              {
                claim: chatClaim,
                kind: 'uncited-claim',
                reason: 'Credit for the reported result is missing.',
                ambiguous: false,
              },
            ]
          : [],
      })),
    },
    signal(),
  );

  const abstract = await service.source(
    reviewOwner,
    { handle, searchTerms: 'arXiv:1706.03762v7' },
    signal(),
  );
  expect(abstract.passages[0]?.access).toBe('abstract');
  expect(pdfDownload).not.toHaveBeenCalled();
  const result = await service.source(
    reviewOwner,
    {
      handle,
      searchTerms: 'https://arxiv.org/pdf/1706.03762v7.pdf',
    },
    signal(),
  );
  expect(pdfDownload).toHaveBeenCalledExactlyOnceWith(
    'https://arxiv.org/pdf/1706.03762v7',
    expect.any(AbortSignal),
    expect.any(Object),
  );
  expect(result.passages).toHaveLength(3);
  const pageFour = result.relatedSources!.find(
    (entry) => entry.locator.kind === 'pdf' && entry.locator.physicalPage === 4,
  )!;
  const read = await service.source(
    reviewOwner,
    { handle, sourceId: pageFour.sourceId },
    signal(),
  );
  const again = await service.source(
    reviewOwner,
    { handle, searchTerms: 'arXiv:1706.03762v7' },
    signal(),
  );
  expect(again.passages.map((p) => p.access)).toEqual(['abstract']);
  expect(again.passages[0]?.id).toBe(abstract.passages[0]?.id);
  expect(read.passages[0]).toMatchObject({
    access: 'fulltext-window',
    passage: {
      text: expect.stringContaining(quote),
      locator: { kind: 'pdf', physicalPage: 4 },
    },
  });
  const proposed = await service.propose(
    reviewOwner,
    {
      handle,
      expectedVersion: again.panel.ref.version,
      findingId: recorded.findings[0]!.id,
      question:
        'Does the experiment support the claim under the stated conditions?',
      evidence: [
        {
          receiptId: read.passages[0]!.id,
          quote,
          support: 'supported',
          grounds: 'The excerpt reports the same result.',
        },
      ],
      stopReason: 'settled',
    },
    signal(),
  );
  expect(proposed.findings[0]).toMatchObject({
    decision: 'pending',
    evidence: [
      expect.objectContaining({
        sourceLink: {
          url: 'https://arxiv.org/pdf/1706.03762v7#page=4',
          label: 'Open source PDF · page 4',
        },
      }),
    ],
    proposal: {
      canAccept: true,
      edits: expect.arrayContaining([
        expect.objectContaining({
          after: expect.stringContaining('eprint = {1706.03762v7}'),
        }),
      ]),
    },
  });
});

it('keeps a failed exact PDF request abstract-only and refuses a mismatched revision before fetching', async () => {
  const download = vi.fn(async () => Buffer.from('<html>Unavailable</html>'));
  const url = 'https://arxiv.org/pdf/1706.03762v7';
  const matching = createPublicChatEvidence({
    fetch: async () => new Response(atom()),
    arxivPdfFetcher: download,
  });
  const fallback = await matching.search(url, signal());
  expect(fallback).toHaveLength(1);
  expect(fallback[0]).toMatchObject({ access: 'abstract' });
  expect(fallback[0]!.limitations.join(' ')).toContain(
    'exact arXiv PDF was unavailable',
  );
  const mismatched = createPublicChatEvidence({
    fetch: async () => new Response(atom('1706.03762v1')),
    arxivPdfFetcher: download,
  });
  expect(await mismatched.search(url, signal())).toEqual([]);
  expect(download).toHaveBeenCalledTimes(1);
});

it('fetches an explicit archive PDF even when the same version is present as a supplied PDF', async () => {
  const supplied: PreparedSource = {
    ...versionedSource(),
    id: 'supplied-arxiv-pdf',
    access: 'fulltext-window',
    identityOrigin: 'supplied',
    locator: { kind: 'pdf', filename: 'researcher-copy.pdf', physicalPage: 1 },
  };
  const download = vi.fn(async () =>
    Buffer.from(pdfFixture(['Archive page one'])),
  );
  const provider = createPublicChatEvidence({
    fetch: async () => new Response(atom()),
    arxivPdfFetcher: download,
  });
  const { service, handle } = await fixture({
    search: (terms, requestSignal) =>
      terms === 'supplied fixture'
        ? Promise.resolve([supplied])
        : provider.search(terms, requestSignal),
  });
  await service.source(
    reviewOwner,
    { handle, searchTerms: 'supplied fixture' },
    signal(),
  );
  const archived = await service.source(
    reviewOwner,
    {
      handle,
      searchTerms: 'https://arxiv.org/pdf/1706.03762v7',
    },
    signal(),
  );
  expect(download).toHaveBeenCalledTimes(1);
  expect(archived.passages[0]).toMatchObject({
    identityOrigin: 'retrieved',
    passage: { text: expect.stringContaining('Archive page one') },
  });
  expect(archived.relatedSources?.map((s) => s.sourceId)).not.toContain(
    supplied.id,
  );
  const uploaded = await service.source(
    reviewOwner,
    { handle, sourceId: supplied.id },
    signal(),
  );
  expect(uploaded.passages[0]).toMatchObject({ identityOrigin: 'supplied' });
});

it('preserves PDF fallback scope when it reuses an earlier abstract receipt', async () => {
  const { service, handle } = await fixture(
    createPublicChatEvidence({
      fetch: async () => new Response(atom()),
      arxivPdfFetcher: async () => Buffer.from('<html>Unavailable</html>'),
    }),
  );
  const first = await service.source(
    reviewOwner,
    { handle, searchTerms: 'arXiv:1706.03762v7' },
    signal(),
  );
  const later = await service.source(
    reviewOwner,
    {
      handle,
      searchTerms: 'https://arxiv.org/pdf/1706.03762v7',
    },
    signal(),
  );
  expect(later.passages[0]?.id).toBe(first.passages[0]?.id);
  expect(later.passages[0]?.passage.text).toBe(first.passages[0]?.passage.text);
  expect(later.passages[0]?.limitations.join(' ')).toContain(
    'exact arXiv PDF was unavailable',
  );
});

it('uses one canonical index request, PDF and receipt for legacy arXiv aliases', async () => {
  const download = vi.fn(async () =>
    Buffer.from(pdfFixture(['Archive page with usable text'])),
  );
  const index = vi.fn<typeof fetch>(async (request) =>
    new URL(String(request)).searchParams.get('id_list') === 'math/0309136v1'
      ? new Response(atom('math/0309136v1'))
      : new Response('<feed xmlns="http://www.w3.org/2005/Atom"></feed>'),
  );
  const { service, handle } = await fixture(
    createPublicChatEvidence({
      fetch: index,
      arxivPdfFetcher: download,
    }),
  );
  const canonicalUrl = 'https://arxiv.org/pdf/math/0309136v1';
  const first = await service.source(
    reviewOwner,
    {
      handle,
      searchTerms: 'https://arxiv.org/pdf/math.GT/0309136v1',
    },
    signal(),
  );
  expect(first.passages[0]).toMatchObject({
    access: 'fulltext-window',
    passage: { locator: { kind: 'pdf', physicalPage: 1 } },
    limitations: [expect.stringContaining(canonicalUrl), expect.any(String)],
  });
  const again = await service.source(
    reviewOwner,
    { handle, searchTerms: canonicalUrl },
    signal(),
  );
  expect(again.passages[0]?.id).toBe(first.passages[0]?.id);
  expect(index).toHaveBeenCalledTimes(1);
  expect(download).toHaveBeenCalledExactlyOnceWith(
    canonicalUrl,
    expect.any(AbortSignal),
    expect.any(Object),
  );
});
