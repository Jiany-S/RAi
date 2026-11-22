import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import {
  createArxivResolver,
  normalizeArxivId,
} from '../../../src/connectors/arxiv/index.js';
import { parseAtom } from '../../../src/connectors/arxiv/atom.js';
const fixture = (name: string) =>
  readFileSync(
    new URL('./fixtures/arxiv/' + name + '.atom', import.meta.url),
    'utf8',
  );
const recorded = fixture('id'),
  search = fixture('search'),
  empty = fixture('empty');
const entry = (id = '1706.03762v3') =>
  `<entry><id>http://arxiv.org/abs/${id}</id><title>Example &amp; evidence</title><author><name>Ada Researcher</name></author><published>2017-06-12T17:57:34Z</published><updated>2023-01-01T12:00:00Z</updated><summary>Public metadata.</summary><arxiv:journal_ref>Journal 1</arxiv:journal_ref><arxiv:doi>https://doi.org/10.1234/example</arxiv:doi><arxiv:primary_category term="cs.LG"/></entry>`;
const feed = (entries = '', total = entries ? 1 : 0) =>
  `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom" xmlns:o="http://a9.com/-/spec/opensearch/1.1/"><o:totalResults>${total}</o:totalResults>${entries}</feed>`;
const response = (
  body = recorded,
  status = 200,
  headers: Record<string, string> = {},
) => new Response(body, { status, headers });
function harness(replies: Response[] = [response()]) {
  let time = Date.parse('2026-11-15T00:00:00Z');
  const calls: { url: URL; time: number; init: RequestInit | undefined }[] = [];
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    calls.push({ url: new URL(String(url)), time, init });
    return replies.shift() ?? response();
  });
  const resolver = createArxivResolver({
    fetch: fetcher,
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
  });
  return { resolver, calls, fetcher };
}
afterEach(() => vi.restoreAllMocks());
it.each([
  ['math/0611800v2', 'math.CA/0611800v2'],
  ['math.CA/0611800v2', 'math/0611800v2'],
])(
  'accepts equivalent legacy subject forms %s / %s',
  async (requested, returned) => {
    const h = harness([response(feed(entry(returned)))]);
    expect((await h.resolver.lookupById({ arxivId: requested })).status).toBe(
      'found',
    );
    const wrong = harness([
      response(feed(entry(returned.replace('v2', 'v3')))),
    ]);
    expect(
      await wrong.resolver.lookupById({ arxivId: requested }),
    ).toMatchObject({ status: 'unreachable', reason: 'invalid-response' });
  },
);
it('resolves a recorded legacy archive identifier', async () => {
  const h = harness([response(fixture('legacy'))]);
  expect(
    await h.resolver.lookupById({ arxivId: 'cs/9901002v1' }),
  ).toMatchObject({
    status: 'found',
    records: [
      {
        arxivId: 'cs/9901002',
        version: 1,
        title: expect.stringContaining('KnightCap'),
      },
    ],
  });
});
it('normalizes old archive casing before checking the returned identity', async () => {
  const h = harness([response(feed(entry('hep-th/9901001v2')))]);
  expect(
    await h.resolver.lookupById({ arxivId: 'HEP-TH/9901001V2' }),
  ).toMatchObject({
    status: 'found',
    records: [{ arxivId: 'hep-th/9901001', version: 2 }],
  });
  expect(normalizeArxivId('math.gt/0309136V2')?.query).toBe(
    'math.GT/0309136v2',
  );
});
it('preserves unknown optional metadata as null instead of inventing it', async () => {
  const xml = feed(
    entry()
      .replace(/<arxiv:journal_ref>[\s\S]*?<\/arxiv:journal_ref>/, '')
      .replace(/<arxiv:doi>[\s\S]*?<\/arxiv:doi>/, '')
      .replace(/<arxiv:primary_category[^>]*\/>/, ''),
  );
  const h = harness([response(xml)]);
  expect(await h.resolver.lookupById({ arxivId: '1706.03762' })).toMatchObject({
    status: 'found',
    records: [
      { venue: null, journalRef: null, doi: null, primaryCategory: null },
    ],
  });
});
it('retains the last Retry-After cooldown across subsequent callers', async () => {
  const h = harness([
    response('busy', 429),
    response('busy', 429),
    response('busy', 429, { 'retry-after': '9' }),
    response(),
  ]);
  expect(await h.resolver.lookupById({ arxivId: '1706.03762' })).toEqual({
    status: 'unreachable',
    reason: 'rate-limited',
  });
  expect(
    (await h.resolver.lookupById({ arxivId: '1706.03762v1' })).status,
  ).toBe('found');
  expect(h.calls[3]!.time - h.calls[2]!.time).toBeGreaterThanOrEqual(9000);
});
it('bounds stalled response bodies and cancels their readers', async () => {
  const controller = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
    ms === 10000 ? controller.signal : new AbortController().signal,
  );
  const cancelled = vi.fn();
  const fetcher = vi.fn<typeof fetch>(
    async () => new Response(new ReadableStream({ cancel: cancelled })),
  );
  const resolver = createArxivResolver({ fetch: fetcher });
  const pending = resolver.lookupById({ arxivId: '1706.03762' });
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  controller.abort();
  expect(await pending).toEqual({ status: 'unreachable', reason: 'timeout' });
  await vi.waitFor(() => expect(cancelled).toHaveBeenCalled());
});
it('bounds admission and cancellation without requiring an ever-growing request queue', async () => {
  const controller = new AbortController();
  const resolver = createArxivResolver({ fetch: () => new Promise(() => {}) });
  const all = Array.from({ length: 256 }, () =>
    resolver.lookupById(
      { arxivId: '1706.03762' },
      { signal: controller.signal },
    ),
  );
  expect(await resolver.lookupById({ arxivId: '1706.03762' })).toEqual({
    status: 'unreachable',
    reason: 'busy',
  });
  controller.abort();
  expect(
    (await Promise.all(all)).every(
      (r) => r.status === 'unreachable' && r.reason === 'cancelled',
    ),
  ).toBe(true);
});
it('maps a recorded versioned ID response and preserves observed version provenance', async () => {
  const h = harness();
  const result = await h.resolver.lookupById({
    arxivId: 'https://arxiv.org/pdf/1706.03762v1.pdf',
  });
  expect(result.status).toBe('found');
  if (result.status !== 'found') return;
  expect(result.records[0]).toMatchObject({
    title: 'Attention Is All You Need',
    authors: expect.arrayContaining(['Ashish Vaswani']),
    arxivId: '1706.03762',
    source: 'arxiv',
    version: 1,
    versionHistoryComplete: false,
    retrievedAt: '2026-11-15T00:00:00.000Z',
  });
  expect(result.records[0]!.versions).toHaveLength(1);
  expect(result.records[0]!.abstract).toContain('Transformer');
  expect(h.calls[0]!.url.origin).toBe('https://export.arxiv.org');
  expect(h.calls[0]!.url.searchParams.get('id_list')).toBe('1706.03762v1');
  expect(h.calls[0]!.init?.redirect).toBe('error');
});
it('maps journal, DOI, primary category, dates and explicitly unknown version history', async () => {
  const h = harness([response(feed(entry()))]);
  const result = await h.resolver.lookupById({ arxivId: '1706.03762' });
  expect(result).toMatchObject({
    status: 'found',
    records: [
      {
        venue: 'Journal 1',
        journalRef: 'Journal 1',
        doi: '10.1234/example',
        primaryCategory: 'cs.LG',
        year: 2017,
        publishedAt: '2017-06-12T17:57:34Z',
        updatedAt: '2023-01-01T12:00:00Z',
        version: 3,
        versions: [{ version: 3 }],
        versionHistoryComplete: false,
      },
    ],
  });
  const legacy = harness([response(feed(entry('hep-th/9901001')))]);
  expect(
    await legacy.resolver.lookupById({ arxivId: 'hep-th/9901001' }),
  ).toMatchObject({
    status: 'found',
    records: [{ version: null, versions: [] }],
  });
});
it('searches recorded title/author metadata without choosing a match', async () => {
  const h = harness([response(search)]);
  const result = await h.resolver.lookupByEntry({
    title: 'Attention Is All You Need',
    authors: ['Vaswani'],
  });
  expect(result.status).toBe('found');
  expect(h.calls[0]!.url.searchParams.get('search_query')).toBe(
    'ti:"Attention Is All You Need" AND (au:"Vaswani")',
  );
  expect(h.calls[0]!.url.searchParams.get('max_results')).toBe('5');
});
it('distinguishes a recorded valid empty result from a network failure or endpoint 404', async () => {
  const h = harness([response(empty)]);
  expect(await h.resolver.lookupById({ arxivId: '1511.99999' })).toEqual({
    status: 'not-found',
  });
  const network = createArxivResolver({
    fetch: async () => {
      throw new Error('PRIVATE');
    },
  });
  expect(await network.lookupById({ arxivId: '1511.99999' })).toEqual({
    status: 'unreachable',
    reason: 'network',
  });
  const missingEndpoint = harness([response('not found', 404)]);
  expect(
    await missingEndpoint.resolver.lookupById({ arxivId: '1511.99999' }),
  ).toEqual({ status: 'unreachable', reason: 'http-error' });
});
it.each([
  '1706.03762',
  '1706.03762v1',
  'arXiv:1706.03762v1',
  'hep-th/9901001',
  'math.GT/0309136v2',
  'https://arxiv.org/abs/hep-th/9901001v2',
])('accepts new/old/versioned identifier %s', (id) =>
  expect(normalizeArxivId(id)).not.toBeNull(),
);
it.each([
  '',
  '1700.03762',
  '1706.03762v0',
  'https://evil.test/abs/1706.03762',
  '../../secret',
  '1706.03762?x=secret',
  'hep-th/9900001',
])('rejects invalid identifiers %s without dispatch', async (arxivId) => {
  const h = harness();
  expect(await h.resolver.lookupById({ arxivId })).toEqual({
    status: 'unreachable',
    reason: 'invalid-input',
  });
  expect(h.fetcher).not.toHaveBeenCalled();
});
it('distinguishes unsupported DOI-only input and rejects empty entry searches', async () => {
  const h = harness();
  expect(await h.resolver.lookupById({ doi: '10.1234/test' })).toEqual({
    status: 'unreachable',
    reason: 'unsupported-id',
  });
  expect(await h.resolver.lookupByEntry({})).toEqual({
    status: 'unreachable',
    reason: 'invalid-input',
  });
  expect(h.fetcher).not.toHaveBeenCalled();
});
it('quotes user search text and limits author clauses instead of allowing query injection', async () => {
  const h = harness([response(empty)]);
  await h.resolver.lookupByEntry({
    title: 'Title" OR all:secret',
    authors: ['A', 'B', 'C', 'D'],
  });
  expect(h.calls[0]!.url.searchParams.get('search_query')).toBe(
    'ti:"Title OR all:secret" AND (au:"A" OR au:"B" OR au:"C")',
  );
});
it('enforces one connection through body consumption and three-second pacing for concurrent calls', async () => {
  let time = 0,
    finish!: () => void;
  const starts: number[] = [];
  let count = 0;
  const resolver = createArxivResolver({
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
    fetch: async () => {
      starts.push(time);
      count++;
      if (count === 1)
        return new Response(
          new ReadableStream({
            start(controller) {
              finish = () => {
                controller.enqueue(new TextEncoder().encode(recorded));
                controller.close();
              };
            },
          }),
        );
      return response();
    },
  });
  const a = resolver.lookupById({ arxivId: '1706.03762v1' }),
    b = resolver.lookupById({ arxivId: '1706.03762v1' });
  await vi.waitFor(() => expect(starts).toHaveLength(1));
  finish();
  expect((await Promise.all([a, b])).every((r) => r.status === 'found')).toBe(
    true,
  );
  expect(starts).toEqual([0, 3000]);
});
it('rechecks early timers and paces retries on 429/5xx', async () => {
  let time = 0,
    early = true;
  const starts: number[] = [];
  const resolver = createArxivResolver({
    now: () => time,
    sleep: async (ms) => {
      time += early && ms > 1 ? ms - 1 : ms;
      early = false;
    },
    fetch: async () => {
      starts.push(time);
      return response();
    },
  });
  await resolver.lookupById({ arxivId: '1706.03762v1' });
  await resolver.lookupById({ arxivId: '1706.03762v1' });
  expect(starts).toEqual([0, 3000]);
  const h = harness([
    response('busy', 429, { 'retry-after': '4' }),
    response('busy', 503),
    response(),
  ]);
  expect(
    (await h.resolver.lookupById({ arxivId: '1706.03762v1' })).status,
  ).toBe('found');
  expect(h.calls[1]!.time - h.calls[0]!.time).toBeGreaterThanOrEqual(4000);
  expect(h.calls[2]!.time - h.calls[1]!.time).toBeGreaterThanOrEqual(3000);
});
it('bounds retries and excessive Retry-After without turning failure into absence', async () => {
  const h = harness([
    response('busy', 429),
    response('busy', 429),
    response('busy', 429),
  ]);
  expect(await h.resolver.lookupById({ arxivId: '1706.03762' })).toEqual({
    status: 'unreachable',
    reason: 'rate-limited',
  });
  expect(h.fetcher).toHaveBeenCalledTimes(3);
  const long = harness([response('busy', 503, { 'retry-after': '3600' })]);
  expect(await long.resolver.lookupById({ arxivId: '1706.03762' })).toEqual({
    status: 'unreachable',
    reason: 'http-error',
  });
  expect(long.fetcher).toHaveBeenCalledTimes(1);
});
it('times out a noncooperating fetch using the bounded attempt signal', async () => {
  const controller = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
    ms === 10000 ? controller.signal : new AbortController().signal,
  );
  const fetcher = vi.fn<typeof fetch>(() => new Promise(() => {}));
  const resolver = createArxivResolver({ fetch: fetcher });
  const result = resolver.lookupById({ arxivId: '1706.03762' });
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  controller.abort();
  expect(await result).toEqual({ status: 'unreachable', reason: 'timeout' });
});
it('cancels queued callers without overtaking an active request, then recovers', async () => {
  let finish!: () => void,
    time = 0,
    count = 0;
  const starts: number[] = [];
  const resolver = createArxivResolver({
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
    fetch: async () => {
      starts.push(time);
      if (++count === 1) await new Promise<void>((r) => (finish = r));
      return response();
    },
  });
  const first = resolver.lookupById({ arxivId: '1706.03762v1' });
  await vi.waitFor(() => expect(starts).toHaveLength(1));
  const cancel = new AbortController();
  const second = resolver.lookupById(
    { arxivId: '1706.03762v1' },
    { signal: cancel.signal },
  );
  const third = resolver.lookupById({ arxivId: '1706.03762v1' });
  cancel.abort();
  expect(await second).toEqual({ status: 'unreachable', reason: 'cancelled' });
  expect(starts).toHaveLength(1);
  finish();
  expect(
    (await Promise.all([first, third])).every((r) => r.status === 'found'),
  ).toBe(true);
  expect(starts).toHaveLength(2);
});
it.each([
  '<html>busy</html>',
  feed(entry().replace('</entry>', '')),
  feed(
    entry().replace(
      'http://arxiv.org/abs/1706.03762v3',
      'http://arxiv.org/api/errors#bad',
    ),
  ),
  feed('', 1),
  feed(entry(), 0),
  '<!DOCTYPE feed [<!ENTITY leak SYSTEM "file:///private">]>' + feed(entry()),
  feed(entry().replace('Example &amp; evidence', '&leak;')),
  feed(entry().replace('Example &amp; evidence', '&#0;')),
  feed(entry().replace('xmlns', 'invalid').replace('cs.LG', 'x'.repeat(129))),
])(
  'returns invalid-response for untrusted malformed Atom case %#',
  async (xml) => {
    const h = harness([response(xml)]);
    expect(await h.resolver.lookupById({ arxivId: '1706.03762' })).toEqual({
      status: 'unreachable',
      reason: 'invalid-response',
    });
  },
);
it('checks expanded namespaces and CDATA without executing or decoding external entities', () => {
  const atom = feed(
    entry().replace('Example &amp; evidence', '<![CDATA[Example & evidence]]>'),
  )
    .replaceAll('arxiv:', 'a:')
    .replace('xmlns:arxiv=', 'xmlns:a=');
  expect(parseAtom(atom).entries[0]!.title).toBe('Example & evidence');
  expect(() =>
    parseAtom(
      atom.replace('http://arxiv.org/schemas/atom', 'http://evil.test'),
    ),
  ).not.toThrow();
  expect(
    parseAtom(atom.replace('http://arxiv.org/schemas/atom', 'http://evil.test'))
      .entries[0]!.primaryCategory,
  ).toBeNull();
});
it('fails closed on mismatched IDs/versions and invalid dates', async () => {
  for (const xml of [
    feed(entry('1706.03763v1')),
    feed(entry('1706.03762v2')),
    feed(entry().replace('2017-06-12T17:57:34Z', 'bad date')),
  ]) {
    const h = harness([response(xml)]);
    expect(await h.resolver.lookupById({ arxivId: '1706.03762v1' })).toEqual({
      status: 'unreachable',
      reason: 'invalid-response',
    });
  }
});
it('caps declared/streamed response sizes and deeply nested XML', async () => {
  for (const reply of [
    response(recorded, 200, { 'content-length': '2097153' }),
    response('x'.repeat(2097153)),
    response(feed('<x>'.repeat(33) + '</x>'.repeat(33))),
  ]) {
    const h = harness([reply]);
    expect(await h.resolver.lookupById({ arxivId: '1706.03762' })).toEqual({
      status: 'unreachable',
      reason: 'invalid-response',
    });
  }
});
