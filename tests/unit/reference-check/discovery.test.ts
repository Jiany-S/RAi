import { describe, expect, it, vi } from 'vitest';
import { createArxivResolver } from '../../../src/connectors/arxiv/index.js';
import { createCrossrefResolver } from '../../../src/connectors/crossref/index.js';
import type { ScholarlySearchInput } from '../../../src/connectors/discovery.js';

type Provider = 'arxiv' | 'crossref';
const providers: Provider[] = ['arxiv', 'crossref'];
const xmlEntry = (index = 1) =>
  '<entry><id>https://arxiv.org/abs/1412.' +
  String(index).padStart(5, '0') +
  'v3</id><title>Synthetic orbit software</title><author><name>Ada Researcher</name></author><published>2014-12-01T00:00:00Z</published><updated>2026-11-01T00:00:00Z</updated><summary>Actual &amp; bounded evidence.</summary></entry>';
const atom = (count = 1) =>
  '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:o="http://a9.com/-/spec/opensearch/1.1/"><o:totalResults>' +
  count +
  '</o:totalResults>' +
  Array.from({ length: count }, (_, i) => xmlEntry(i + 1)).join('') +
  '</feed>';
const work = (index = 1) => ({
  DOI: '10.1234/synthetic-' + index,
  title: ['Synthetic orbit software'],
  author: [{ given: 'Ada', family: 'Researcher' }],
  published: { 'date-parts': [[2015, 1, 1]] },
  type: 'journal-article',
  abstract: '<jats:p>Actual &amp; bounded evidence.</jats:p>',
});
const success = (provider: Provider, count = 1) =>
  new Response(
    provider === 'arxiv'
      ? atom(count)
      : JSON.stringify({
          message: {
            items: Array.from({ length: count }, (_, i) => work(i + 1)),
          },
        }),
  );

function harness(
  provider: Provider,
  replies: Response[] = [success(provider)],
) {
  let time = Date.parse('2026-11-30T00:00:00Z');
  const calls: { url: URL; at: number; init: RequestInit | undefined }[] = [];
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    calls.push({ url: new URL(String(input)), at: time, init });
    return replies.shift() ?? success(provider);
  });
  const options = {
    fetch: fetcher,
    now: () => time,
    sleep: async (ms: number) => {
      time += ms;
    },
  };
  return {
    resolver:
      provider === 'arxiv'
        ? createArxivResolver(options)
        : createCrossrefResolver(options),
    calls,
    fetcher,
  };
}

it('searches arXiv fields with separate literal phrases and retains the observed revision', async () => {
  const h = harness('arxiv');
  expect(h.fetcher).not.toHaveBeenCalled();
  const result = await h.resolver.search({
    terms: [' galactic dynamics ', 'numerical'],
    beforeYear: 2016,
    limit: 2,
  });
  expect(result).toMatchObject({
    status: 'found',
    records: [
      {
        title: 'Synthetic orbit software',
        abstract: 'Actual & bounded evidence.',
        source: 'arxiv',
        arxivId: '1412.00001',
        version: 3,
        publishedAt: '2014-12-01T00:00:00Z',
        updatedAt: '2026-11-01T00:00:00Z',
        sourceUrl: 'https://arxiv.org/abs/1412.00001v3',
        versionHistoryComplete: false,
        retrievedAt: '2026-11-30T00:00:00.000Z',
      },
    ],
  });
  expect(h.calls).toHaveLength(1);
  expect(h.calls[0]!.url.searchParams.get('search_query')).toBe(
    'all:"galactic dynamics" AND all:"numerical" AND submittedDate:[100001010000 TO 201512312359]',
  );
  expect(h.calls[0]!.url.searchParams.get('max_results')).toBe('2');
  expect(h.calls[0]!.init?.redirect).toBe('error');
});

it('uses Crossref bibliographic discovery with an exclusive publication-year cutoff', async () => {
  const h = harness('crossref');
  const result = await h.resolver.search({
    terms: ['galactic dynamics', 'numerical'],
    beforeYear: 2016,
    limit: 2,
  });
  expect(result).toMatchObject({
    status: 'found',
    records: [
      {
        title: 'Synthetic orbit software',
        abstract: '<jats:p>Actual &amp; bounded evidence.</jats:p>',
        source: 'crossref',
        doi: '10.1234/synthetic-1',
        year: 2015,
        retrievedAt: '2026-11-30T00:00:00.000Z',
      },
    ],
  });
  expect(h.calls).toHaveLength(1);
  expect(h.calls[0]!.url.searchParams.get('query.bibliographic')).toBe(
    'galactic dynamics numerical',
  );
  expect(h.calls[0]!.url.searchParams.get('filter')).toBe(
    'until-pub-date:2015-12-31',
  );
  expect(h.calls[0]!.url.searchParams.get('rows')).toBe('2');
  expect(h.calls[0]!.init?.redirect).toBe('error');
});

it('keeps quote and operator-shaped terms inside arXiv literal clauses', async () => {
  const h = harness('arxiv', [success('arxiv', 0)]);
  await h.resolver.search({ terms: ['orbit" OR all:secret\\', 'code'] });
  expect(h.calls[0]!.url.searchParams.get('search_query')).toBe(
    'all:"orbit OR all:secret" AND all:"code"',
  );
  expect([...h.calls[0]!.url.searchParams.keys()]).toEqual([
    'search_query',
    'start',
    'max_results',
  ]);
});

it('keeps parameter-shaped Crossref terms inert and preserves configured contact', async () => {
  const urls: URL[] = [];
  const resolver = createCrossrefResolver({
    contactEmail: 'researcher@example.org',
    fetch: async (input) => {
      urls.push(new URL(String(input)));
      return success('crossref', 0);
    },
  });
  await resolver.search({
    terms: ['orbit&rows=1000&filter=has-abstract:true'],
  });
  expect(urls[0]!.origin).toBe('https://api.crossref.org');
  expect(urls[0]!.searchParams.get('rows')).toBe('5');
  expect(urls[0]!.searchParams.has('filter')).toBe(false);
  expect(urls[0]!.searchParams.get('mailto')).toBe('researcher@example.org');
});

describe.each(providers)('%s bounded topical discovery', (provider) => {
  it('keeps legacy entry-query semantics and shares dispatch pacing', async () => {
    const h = harness(provider, [success(provider, 0), success(provider, 0)]);
    await h.resolver.search({ terms: ['galactic dynamics', 'numerical'] });
    await h.resolver.lookupByEntry({ title: 'A literal complete title' });
    expect(h.calls).toHaveLength(2);
    const legacy = h.calls[1]!.url.searchParams;
    if (provider === 'arxiv') {
      expect(legacy.get('search_query')).toBe('ti:"A literal complete title"');
      expect(h.calls[1]!.at - h.calls[0]!.at).toBeGreaterThanOrEqual(3000);
    } else {
      expect(legacy.get('query.bibliographic')).toBe(
        'A literal complete title',
      );
      expect(legacy.has('filter')).toBe(false);
      expect(h.calls[1]!.at - h.calls[0]!.at).toBeGreaterThanOrEqual(1000);
    }
  });

  it('distinguishes an empty result from provider failures and counts every retry', async () => {
    const empty = harness(provider, [success(provider, 0)]);
    expect(await empty.resolver.search({ terms: ['no match'] })).toEqual({
      status: 'not-found',
    });
    expect(empty.calls).toHaveLength(1);
    const limited = harness(
      provider,
      Array.from({ length: 3 }, () => new Response('busy', { status: 429 })),
    );
    expect(
      await limited.resolver.search({ terms: ['bounded retries'] }),
    ).toEqual({
      status: 'unreachable',
      reason: 'rate-limited',
    });
    expect(limited.calls).toHaveLength(3);
    const missingEndpoint = harness(provider, [
      new Response('', { status: 404 }),
    ]);
    expect(
      await missingEndpoint.resolver.search({ terms: ['not an absence'] }),
    ).toEqual({ status: 'unreachable', reason: 'http-error' });
  });

  it('refuses over-limit provider results rather than silently truncating observations', async () => {
    const h = harness(provider, [success(provider, 2)]);
    expect(
      await h.resolver.search({ terms: ['one result'], limit: 1 }),
    ).toEqual({
      status: 'unreachable',
      reason: 'invalid-response',
    });
    expect(h.calls).toHaveLength(1);
  });

  it('reuses the existing body cap and observes cancellation before dispatch', async () => {
    const oversized = harness(provider, [new Response('x'.repeat(2_097_153))]);
    expect(
      await oversized.resolver.search({ terms: ['bounded text'] }),
    ).toEqual({
      status: 'unreachable',
      reason: 'invalid-response',
    });
    expect(oversized.calls).toHaveLength(1);
    const cancelled = harness(provider);
    expect(
      await cancelled.resolver.search(
        { terms: ['cancelled'] },
        { signal: AbortSignal.abort() },
      ),
    ).toEqual({ status: 'unreachable', reason: 'cancelled' });
    expect(cancelled.fetcher).not.toHaveBeenCalled();
  });

  it('shares the bounded queue with legacy ID lookup and releases cancelled callers', async () => {
    const controller = new AbortController();
    const options = { fetch: vi.fn<typeof fetch>(() => new Promise(() => {})) };
    const resolver =
      provider === 'arxiv'
        ? createArxivResolver(options)
        : createCrossrefResolver(options);
    const pending = Array.from({ length: 256 }, () =>
      resolver.search({ terms: ['queued'] }, { signal: controller.signal }),
    );
    expect(
      await resolver.lookupById(
        provider === 'arxiv'
          ? { arxivId: '1412.00001v3' }
          : { doi: '10.1234/test' },
      ),
    ).toEqual({ status: 'unreachable', reason: 'busy' });
    controller.abort();
    expect(
      (await Promise.all(pending)).every(
        (result) =>
          result.status === 'unreachable' && result.reason === 'cancelled',
      ),
    ).toBe(true);
  });

  const invalid: unknown[] = [
    { terms: [] },
    { terms: [''] },
    { terms: ['  '] },
    { terms: ['"\\'] },
    { terms: ['x'.repeat(81)] },
    { terms: Array.from({ length: 7 }, () => 'word') },
    { terms: Array.from({ length: 4 }, () => 'x'.repeat(80)) },
    { terms: ['control\u0000text'] },
    { terms: ['line\ntext'] },
    { terms: ['lone\ud800'] },
    { terms: ['x'], beforeYear: 1000 },
    { terms: ['x'], beforeYear: 2017.5 },
    { terms: ['x'], beforeYear: 10000 },
    { terms: ['x'], limit: 0 },
    { terms: ['x'], limit: 6 },
    { terms: ['x'], search_query: 'all:secret' },
    { terms: ['x'], url: 'http://127.0.0.1/private' },
  ];
  it.each(invalid)(
    'rejects invalid discovery input without dispatch: %j',
    async (input) => {
      const h = harness(provider);
      expect(await h.resolver.search(input as ScholarlySearchInput)).toEqual({
        status: 'unreachable',
        reason: 'invalid-input',
      });
      expect(h.fetcher).not.toHaveBeenCalled();
    },
  );
});
