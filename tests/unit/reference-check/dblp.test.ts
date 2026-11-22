import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { createDblpResolver } from '../../../src/connectors/dblp/index.js';
import {
  titleQuery,
  doiQuery,
  normalizeDoi,
  caseEquivalentDoiQuery,
} from '../../../src/connectors/dblp/query.js';
import {
  normalizeResults,
  candidateIds,
} from '../../../src/connectors/dblp/normalize.js';
const fixture = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL('./fixtures/dblp/' + name + '.srj', import.meta.url),
      'utf8',
    ),
  );
const doi = fixture('doi'),
  title = fixture('title'),
  metadata = fixture('metadata'),
  titleMetadata = fixture('metadata-title'),
  missing = fixture('missing');
const respond = (
  value: unknown,
  status = 200,
  headers: Record<string, string> = {},
) => new Response(JSON.stringify(value), { status, headers });
function harness(replies: Response[] = [respond(doi), respond(metadata)]) {
  let time = Date.parse('2026-11-15T00:00:00Z');
  const calls: { url: string; init: RequestInit | undefined; at: number }[] =
    [];
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    calls.push({ url: String(url), init, at: time });
    return replies.shift() ?? respond(missing);
  });
  const resolver = createDblpResolver({
    fetch: fetcher,
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
  });
  return { resolver, fetcher, calls };
}
afterEach(() => vi.restoreAllMocks());
it('keeps a failed case-equivalence fallback unknown rather than absent', async () => {
  const h = harness([
    respond(missing),
    respond({}, 503),
    respond({}, 503),
    respond({}, 503),
  ]);
  expect(await h.resolver.lookupById({ doi: '10.1000/AbCd' })).toMatchObject({
    status: 'unreachable',
  });
});
it('covers arbitrary ASCII DOI spelling after a fast selector miss', async () => {
  const edited = structuredClone(metadata);
  for (const row of edited.results.bindings)
    if (row.doi) row.doi.value = 'https://doi.org/10.1000/AbCd';
  const h = harness([respond(missing), respond(doi), respond(edited)]);
  expect(await h.resolver.lookupById({ doi: '10.1000/abcd' })).toMatchObject({
    status: 'found',
  });
  const q = new URLSearchParams(String(h.calls[1]!.init?.body)).get('query')!;
  const pattern = JSON.parse(/STR\(\?matchedDoi\), (".*")\)\)/.exec(q)![1]!);
  expect(new RegExp(pattern).test('https://doi.org/10.1000/AbCd')).toBe(true);
  const unicode = caseEquivalentDoiQuery('10.1000/Ä');
  const p = JSON.parse(/STR\(\?matchedDoi\), (".*")\)\)/.exec(unicode)![1]!);
  expect(new RegExp(p).test('https://doi.org/10.1000/ä')).toBe(false);
  expect(new RegExp(p).test('https://doi.org/10.1000/Ä')).toBe(true);
});
it('does not validate a non-ASCII DOI case change as equivalent', async () => {
  const edited = structuredClone(metadata);
  for (const row of edited.results.bindings)
    if (row.doi) row.doi.value = 'https://doi.org/10.1000/ä';
  const h = harness([respond(doi), respond(edited)]);
  expect(await h.resolver.lookupById({ doi: '10.1000/Ä' })).toMatchObject({
    status: 'unreachable',
    reason: 'invalid-response',
  });
});
it('replays an exact DOI selector and ordered metadata expansion', async () => {
  const h = harness();
  const result = await h.resolver.lookupById({
    doi: 'https://doi.org/10.1145/3366423.3380027',
  });
  expect(result).toMatchObject({
    status: 'found',
    records: [
      {
        title: 'Heterogeneous Graph Transformer.',
        authors: ['Ziniu Hu', 'Yuxiao Dong', 'Kuansan Wang', 'Yizhou Sun'],
        year: 2020,
        type: 'inproceedings',
        doi: '10.1145/3366423.3380027',
        source: 'dblp',
        sourceUrl: 'https://dblp.org/rec/conf/www/HuDWS20',
        abstract: null,
      },
    ],
  });
  expect(h.fetcher).toHaveBeenCalledTimes(2);
  expect(
    h.calls.every(
      (c) =>
        c.url === 'https://sparql.dblp.org/sparql' &&
        c.init?.method === 'POST' &&
        c.init?.redirect === 'error',
    ),
  ).toBe(true);
  const first = new URLSearchParams(String(h.calls[0]!.init?.body));
  expect(first.get('query')).toBe(doiQuery('10.1145/3366423.3380027'));
  expect(first.get('timeout')).toBe('5s');
});
it('replays title lookup including its second preprint candidate without choosing an identity match', async () => {
  const h = harness([respond(title), respond(titleMetadata)]);
  const result = await h.resolver.lookupByEntry({
    title: 'Heterogeneous Graph Transformer',
  });
  expect(result.status).toBe('found');
  if (result.status === 'found') {
    expect(result.records).toHaveLength(2);
    expect(result.records[0]!.title).toBe('Heterogeneous Graph Transformer.');
  }
  expect(new URLSearchParams(String(h.calls[0]!.init?.body)).get('query')).toBe(
    titleQuery('Heterogeneous Graph Transformer'),
  );
  expect(h.calls[1]!.at - h.calls[0]!.at).toBeGreaterThanOrEqual(1000);
});
it('returns not-found only after empty exact and ASCII-equivalent selectors, without metadata requests', async () => {
  const h = harness([respond(missing)]);
  expect(
    await h.resolver.lookupById({
      doi: '10.1145/rai-nonexistent-reference-20261115',
    }),
  ).toEqual({ status: 'not-found' });
  expect(h.fetcher).toHaveBeenCalledTimes(2);
});
it('does not turn endpoint 404, network failure or invalid JSON into paper absence', async () => {
  const h = harness([respond({}, 404)]);
  expect(await h.resolver.lookupById({ doi: '10.1234/a' })).toEqual({
    status: 'unreachable',
    reason: 'http-error',
  });
  const resolver = createDblpResolver({
    fetch: async () => {
      throw new Error('PRIVATE provider details');
    },
  });
  expect(await resolver.lookupByEntry({ title: 'Test' })).toEqual({
    status: 'unreachable',
    reason: 'network',
  });
  const invalid = harness([new Response('<html>private error</html>')]);
  expect(await invalid.resolver.lookupByEntry({ title: 'Test' })).toEqual({
    status: 'unreachable',
    reason: 'invalid-response',
  });
});
it('quotes query literals instead of interpolating user SPARQL syntax', () => {
  const malicious =
    'Paper" } SERVICE <https://evil.test> { ?s ?p ?o } # \\ end';
  const query = titleQuery(malicious);
  expect(query).toContain(JSON.stringify(malicious));
  expect(query).toContain(JSON.stringify(malicious + '.'));
  expect(query).toContain('LIMIT 5');
  expect(query).not.toContain('FILTER(CONTAINS');
  expect(doiQuery('10.1234/A;B')).toContain(
    JSON.stringify('https://doi.org/10.1234/A;B'),
  );
});
it.each([
  '',
  'not a doi',
  '10.1234/a> SERVICE',
  '10.1234/a?secret',
  '10.1234/../escape',
  '10.1234/%2e%2e/escape',
  '10.1234/x\nprivate',
])('rejects invalid DOI %j without dispatch', async (value) => {
  const h = harness();
  expect(await h.resolver.lookupById({ doi: value })).toEqual({
    status: 'unreachable',
    reason: 'invalid-input',
  });
  expect(h.fetcher).not.toHaveBeenCalled();
});
it('supports DOI prefixes/case variants and reports arXiv-only or author-only requests honestly', async () => {
  expect(normalizeDoi(' doi:10.1145/AbC ')).toBe('10.1145/AbC');
  expect(doiQuery('10.1145/AbC')).toContain('10.1145/abc');
  expect(doiQuery('10.1145/AbC')).toContain('10.1145/ABC');
  const h = harness();
  expect(await h.resolver.lookupById({ arxivId: '1706.03762' })).toEqual({
    status: 'unreachable',
    reason: 'unsupported-id',
  });
  expect(await h.resolver.lookupByEntry({ authors: ['Ada'] })).toEqual({
    status: 'unreachable',
    reason: 'invalid-input',
  });
  expect(h.fetcher).not.toHaveBeenCalled();
});
it('deduplicates Cartesian metadata rows and preserves ordinal/raw author evidence', () => {
  const raw = structuredClone(metadata);
  raw.results.bindings.reverse();
  raw.results.bindings.push(structuredClone(raw.results.bindings[0]));
  const result = normalizeResults(raw, '2026-11-15T00:00:00Z', null);
  expect(result[0]!.authors).toEqual([
    'Ziniu Hu',
    'Yuxiao Dong',
    'Kuansan Wang',
    'Yizhou Sun',
  ]);
  expect(result[0]!.authorSignatures.map((a) => a.ordinal)).toEqual([
    1, 2, 3, 4,
  ]);
  expect(result[0]!.dois).toEqual(['10.1145/3366423.3380027']);
  expect(result[0]!.venues).toEqual(['The Web Conference (WWW)']);
});
it('prefers observed primary creator names but never guesses away homonym numbers', () => {
  const raw = structuredClone(metadata);
  raw.results.bindings[0].author.value = 'Ziniu Hu 0001';
  expect(
    normalizeResults(raw, '2026-11-15T00:00:00Z', null)[0]!.authors[0],
  ).toBe('Ziniu Hu');
  delete raw.results.bindings[0].creatorName;
  const value = normalizeResults(raw, '2026-11-15T00:00:00Z', null)[0]!;
  expect(value.authors[0]).toBe('Ziniu Hu 0001');
  expect(value.authorSignatures[0]!.rawName).toBe('Ziniu Hu 0001');
});
it('preserves unbound metadata as unknown and exposes multiple DOI/venue alternatives', () => {
  const raw = structuredClone(metadata);
  for (const row of raw.results.bindings) {
    delete row.year;
    delete row.type;
    delete row.venue;
    delete row.author;
    delete row.ordinal;
    delete row.creatorName;
  }
  const value = normalizeResults(raw, '2026-11-15T00:00:00Z', null)[0]!;
  expect(value).toMatchObject({
    year: null,
    type: 'unknown',
    venue: null,
    authors: [],
    arxivId: null,
    abstract: null,
  });
  const extra = structuredClone(metadata);
  const alt = structuredClone(extra.results.bindings[0]);
  alt.doi.value = 'https://doi.org/10.1234/alternative';
  alt.venue.value = 'Alternative venue';
  extra.results.bindings.push(alt);
  const multi = normalizeResults(extra, '2026-11-15T00:00:00Z', null)[0]!;
  expect(multi.doi).toBeNull();
  expect(multi.venue).toBeNull();
  expect(multi.dois).toHaveLength(2);
  expect(multi.venues).toHaveLength(2);
});
it('fails explicitly when metadata expansion omits a selected candidate', async () => {
  const h = harness([respond(title), respond(metadata)]);
  expect(
    await h.resolver.lookupByEntry({
      title: 'Heterogeneous Graph Transformer',
    }),
  ).toEqual({ status: 'unreachable', reason: 'invalid-response' });
});
it.each([
  'https://evil.test/rec/a',
  'https://dblp.org/rec/../private',
  'https://dblp.org/rec/a?x=1',
  'https://dblp.org/rec/a> } SERVICE <https://evil.test>',
  'https://dblp.org/rec/%2e%2e/private',
])('rejects untrusted candidate IRI %s before expansion', async (uri) => {
  const raw = structuredClone(doi);
  raw.results.bindings[0].pub.value = uri;
  const h = harness([respond(raw)]);
  expect(await h.resolver.lookupById({ doi: '10.1234/a' })).toEqual({
    status: 'unreachable',
    reason: 'invalid-response',
  });
  expect(h.fetcher).toHaveBeenCalledTimes(1);
});
it('rejects conflicting author positions/year, wrong DOI and malformed term types', () => {
  const a = structuredClone(metadata);
  a.results.bindings[1].ordinal.value = '1';
  expect(() => normalizeResults(a, '2026-11-15T00:00:00Z', null)).toThrow(
    'INVALID_DBLP_RESPONSE',
  );
  const b = structuredClone(metadata);
  b.results.bindings[0].year.value = '2021';
  expect(() => normalizeResults(b, '2026-11-15T00:00:00Z', null)).toThrow();
  expect(() =>
    normalizeResults(metadata, '2026-11-15T00:00:00Z', '10.1234/other'),
  ).toThrow();
  const c = structuredClone(metadata);
  c.results.bindings[0].title.type = 'uri';
  expect(() => normalizeResults(c, '2026-11-15T00:00:00Z', null)).toThrow();
});
it('bounds selected candidates/expanded rows and does not accept ASK/error envelopes as empty results', () => {
  expect(() => candidateIds({ head: { vars: [] }, boolean: false })).toThrow();
  expect(() => candidateIds({ exception: 'timed out' })).toThrow();
  const many = structuredClone(doi);
  many.results.bindings = Array.from({ length: 6 }, (_, i) => ({
    pub: { type: 'uri', value: 'https://dblp.org/rec/test/' + i },
  }));
  expect(() => candidateIds(many)).toThrow();
  const rows = structuredClone(metadata);
  rows.results.bindings = Array.from(
    { length: 5001 },
    () => metadata.results.bindings[0],
  );
  expect(() => normalizeResults(rows, '2026-11-15T00:00:00Z', null)).toThrow();
});
it('serializes requests through body consumption and recovers queued cancelled work', async () => {
  let time = 0,
    finish!: () => void,
    count = 0;
  const starts: number[] = [];
  const resolver = createDblpResolver({
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
    fetch: async () => {
      starts.push(time);
      if (++count === 1)
        return new Response(
          new ReadableStream({
            start(c) {
              finish = () => {
                c.enqueue(new TextEncoder().encode(JSON.stringify(missing)));
                c.close();
              };
            },
          }),
        );
      return respond(missing);
    },
  });
  const first = resolver.lookupById({ doi: '10.1234/a' });
  await vi.waitFor(() => expect(starts).toHaveLength(1));
  const controller = new AbortController();
  const cancelled = resolver.lookupById(
    { doi: '10.1234/b' },
    { signal: controller.signal },
  );
  const last = resolver.lookupById({ doi: '10.1234/c' });
  controller.abort();
  expect(await cancelled).toEqual({
    status: 'unreachable',
    reason: 'cancelled',
  });
  expect(starts).toHaveLength(1);
  finish();
  expect(await first).toEqual({ status: 'not-found' });
  expect(await last).toEqual({ status: 'not-found' });
  expect(starts).toEqual([0, 1000, 2000, 3000]);
});
it('rechecks early clocks and enforces spacing on transient retries', async () => {
  let time = 0,
    early = true;
  const starts: number[] = [];
  const resolver = createDblpResolver({
    now: () => time,
    sleep: async (ms) => {
      time += early && ms > 1 ? ms - 1 : ms;
      early = false;
    },
    fetch: async () => {
      starts.push(time);
      return respond(missing);
    },
  });
  await resolver.lookupById({ doi: '10.1234/a' });
  await resolver.lookupById({ doi: '10.1234/b' });
  expect(starts).toEqual([0, 1000, 2000, 3000]);
  const h = harness([
    respond({}, 429, { 'retry-after': '6' }),
    respond({}, 503),
    respond(missing),
  ]);
  expect(await h.resolver.lookupById({ doi: '10.1234/a' })).toEqual({
    status: 'not-found',
  });
  expect(h.calls[1]!.at - h.calls[0]!.at).toBeGreaterThanOrEqual(6000);
  expect(h.calls[2]!.at - h.calls[1]!.at).toBeGreaterThanOrEqual(10000);
});
it('keeps final Retry-After cooldown for later callers and caps retries', async () => {
  const h = harness([
    respond({}, 429),
    respond({}, 429),
    respond({}, 429, { 'retry-after': '21' }),
    respond(missing),
  ]);
  expect(await h.resolver.lookupById({ doi: '10.1234/a' })).toEqual({
    status: 'unreachable',
    reason: 'rate-limited',
  });
  expect(await h.resolver.lookupById({ doi: '10.1234/b' })).toEqual({
    status: 'not-found',
  });
  expect(h.calls[3]!.at - h.calls[2]!.at).toBeGreaterThanOrEqual(21000);
});
it('bounds noncooperating fetch/body waits and rejects oversized response bodies', async () => {
  const controller = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
    ms === 10000 ? controller.signal : new AbortController().signal,
  );
  const fetcher = vi.fn<typeof fetch>(() => new Promise(() => {}));
  const resolver = createDblpResolver({ fetch: fetcher });
  const pending = resolver.lookupById({ doi: '10.1234/a' });
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  controller.abort();
  expect(await pending).toEqual({ status: 'unreachable', reason: 'timeout' });
  vi.restoreAllMocks();
  const h = harness([new Response('x'.repeat(2097153))]);
  expect(await h.resolver.lookupById({ doi: '10.1234/a' })).toEqual({
    status: 'unreachable',
    reason: 'invalid-response',
  });
});
it('caps queue growth and cancels queued requests without dispatching', async () => {
  const controller = new AbortController();
  const resolver = createDblpResolver({ fetch: () => new Promise(() => {}) });
  const pending = Array.from({ length: 256 }, () =>
    resolver.lookupById({ doi: '10.1234/a' }, { signal: controller.signal }),
  );
  expect(await resolver.lookupById({ doi: '10.1234/b' })).toEqual({
    status: 'unreachable',
    reason: 'busy',
  });
  controller.abort();
  expect(
    (await Promise.all(pending)).every(
      (v) => v.status === 'unreachable' && v.reason === 'cancelled',
    ),
  ).toBe(true);
});
it('rejects provider errors hidden beside an empty result and disclosed truncated metadata', async () => {
  const h = harness([
    respond({
      ...missing,
      status: 'ERROR',
      exception: 'private query failure',
    }),
  ]);
  expect(await h.resolver.lookupById({ doi: '10.1234/a' })).toEqual({
    status: 'unreachable',
    reason: 'invalid-response',
  });
  const truncated = structuredClone(metadata);
  truncated.meta['result-size-total'] = 100;
  const partial = harness([respond(doi), respond(truncated)]);
  expect(
    await partial.resolver.lookupById({ doi: '10.1145/3366423.3380027' }),
  ).toEqual({ status: 'unreachable', reason: 'invalid-response' });
});
it('does not accept a substituted publication during metadata expansion', async () => {
  const raw = structuredClone(metadata);
  for (const row of raw.results.bindings)
    row.pub.value = 'https://dblp.org/rec/conf/other/Unselected';
  const h = harness([respond(doi), respond(raw)]);
  expect(
    await h.resolver.lookupById({ doi: '10.1145/3366423.3380027' }),
  ).toEqual({ status: 'unreachable', reason: 'invalid-response' });
});
it('cancels a stalled body reader when its attempt expires', async () => {
  const controller = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
    ms === 10000 ? controller.signal : new AbortController().signal,
  );
  const cancelled = vi.fn();
  const fetcher = vi.fn<typeof fetch>(
    async () => new Response(new ReadableStream({ cancel: cancelled })),
  );
  const resolver = createDblpResolver({ fetch: fetcher });
  const pending = resolver.lookupById({ doi: '10.1234/a' });
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  controller.abort();
  expect(await pending).toEqual({ status: 'unreachable', reason: 'timeout' });
  await vi.waitFor(() => expect(cancelled).toHaveBeenCalled());
});
