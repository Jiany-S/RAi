import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { createCrossrefResolver } from '../../../src/connectors/crossref/index.js';
const doi = JSON.parse(
  readFileSync(
    new URL('./fixtures/crossref/doi.json', import.meta.url),
    'utf8',
  ),
);
const search = JSON.parse(
  readFileSync(
    new URL('./fixtures/crossref/search.json', import.meta.url),
    'utf8',
  ),
);
const response = (
  body: unknown = doi,
  status = 200,
  headers: Record<string, string> = {},
) => new Response(JSON.stringify(body), { status, headers });
function harness(replies: Response[] = [response()], email = '') {
  let time = Date.parse('2026-11-15T00:00:00Z');
  const calls: { url: URL; at: number }[] = [];
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    calls.push({ url: new URL(String(input)), at: time });
    return replies.shift() ?? response();
  });
  const waits: number[] = [];
  const resolver = createCrossrefResolver({
    fetch: fetcher,
    contactEmail: email,
    now: () => time,
    sleep: async (ms) => {
      waits.push(ms);
      time += ms;
    },
  });
  return { resolver, calls, fetcher, waits };
}
afterEach(() => vi.restoreAllMocks());
it.each(['', 'test@example.org'])(
  'preserves an excessive Retry-After for the next caller in pool %j',
  async (email) => {
    const h = harness(
      [response({}, 429, { 'retry-after': '60' }), response()],
      email,
    );
    expect(await h.resolver.lookupById({ doi: '10.1234/first' })).toEqual({
      status: 'unreachable',
      reason: 'rate-limited',
    });
    expect(
      (await h.resolver.lookupById({ doi: '10.1234/second' })).status,
    ).toBe('found');
    expect(h.calls[1]!.at - h.calls[0]!.at).toBeGreaterThanOrEqual(60000);
  },
);
it.each([429, 503])(
  'retains final-attempt cooldown after HTTP %i',
  async (status) => {
    const h = harness([
      response({}, status),
      response({}, status),
      response({}, status, { 'retry-after': '60' }),
      response(),
    ]);
    expect((await h.resolver.lookupById({ doi: '10.1234/first' })).status).toBe(
      'unreachable',
    );
    expect(
      (await h.resolver.lookupById({ doi: '10.1234/second' })).status,
    ).toBe('found');
    expect(h.calls).toHaveLength(4);
    expect(h.calls[3]!.at - h.calls[2]!.at).toBeGreaterThanOrEqual(60000);
  },
);
it('makes other polite callers observe an in-flight retry backoff', async () => {
  let time = 0;
  let releaseBackoff: (() => void) | undefined;
  const starts: number[] = [];
  const resolver = createCrossrefResolver({
    contactEmail: 'test@example.org',
    now: () => time,
    sleep: async (ms) => {
      if (!releaseBackoff) {
        await new Promise<void>((resolve) => {
          releaseBackoff = resolve;
        });
      } else time += ms;
    },
    fetch: async () => {
      starts.push(time);
      return starts.length === 1 ? response({}, 429) : response();
    },
  });
  const first = resolver.lookupById({ doi: '10.1234/first' });
  await vi.waitFor(() => expect(releaseBackoff).toBeTypeOf('function'));
  expect((await resolver.lookupById({ doi: '10.1234/second' })).status).toBe(
    'found',
  );
  expect(starts[1]).toBeGreaterThanOrEqual(250);
  releaseBackoff!();
  expect((await first).status).toBe('found');
});
it('bounds polite concurrency to three and releases queued callers', async () => {
  let active = 0,
    max = 0,
    time = 0;
  const releases: (() => void)[] = [];
  const fetcher = vi.fn<typeof fetch>(async () => {
    active++;
    max = Math.max(max, active);
    await new Promise<void>((resolve) => releases.push(resolve));
    active--;
    return response();
  });
  const resolver = createCrossrefResolver({
    fetch: fetcher,
    contactEmail: 'test@example.org',
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
  });
  const pending = Array.from({ length: 4 }, () =>
    resolver.lookupById({ doi: '10.1234/test' }),
  );
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
  releases.shift()!();
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(4));
  releases.splice(0).forEach((release) => release());
  expect(
    (await Promise.all(pending)).every((value) => value.status === 'found'),
  ).toBe(true);
  expect(max).toBe(3);
});
it('bounds queued work and cancellation even if fetch never cooperates', async () => {
  const controller = new AbortController();
  const resolver = createCrossrefResolver({
    fetch: vi.fn(() => new Promise<Response>(() => {})),
  });
  const pending = Array.from({ length: 256 }, () =>
    resolver.lookupById({ doi: '10.1234/test' }, { signal: controller.signal }),
  );
  expect(await resolver.lookupById({ doi: '10.1234/test' })).toEqual({
    status: 'unreachable',
    reason: 'busy',
  });
  controller.abort();
  expect(
    (await Promise.all(pending)).every(
      (value) => value.status === 'unreachable' && value.reason === 'cancelled',
    ),
  ).toBe(true);
});
it('rejects oversized bodies without treating them as absent records', async () => {
  const h = harness([new Response('x'.repeat(1_048_577))]);
  expect(await h.resolver.lookupById({ doi: '10.1234/test' })).toEqual({
    status: 'unreachable',
    reason: 'invalid-response',
  });
});
it('normalizes the recorded DOI response without fetching its URL', async () => {
  const h = harness();
  const value = await h.resolver.lookupById({
    doi: 'https://doi.org/10.1038/nphys1170',
  });
  expect(value).toMatchObject({
    status: 'found',
    records: [
      {
        doi: '10.1038/nphys1170',
        source: 'crossref',
        retrievedAt: '2026-11-15T00:00:00.000Z',
      },
    ],
  });
  expect(h.calls[0]?.url.pathname).toBe('/works/10.1038%2Fnphys1170');
  expect(h.fetcher).toHaveBeenCalledTimes(1);
});
it('returns five ranked search candidates without asserting a match', async () => {
  const h = harness([response(search)]);
  const value = await h.resolver.lookupByEntry({
    title: 'measuring the wavefunction',
    authors: ['Lundeen'],
    year: 2011,
  });
  expect(value.status).toBe('found');
  if (value.status === 'found') expect(value.records).toHaveLength(5);
  expect(h.calls[0]?.url.searchParams.get('rows')).toBe('5');
  expect(h.calls[0]?.url.searchParams.get('query.bibliographic')).toContain(
    'Lundeen',
  );
});
it('distinguishes a recorded HTTP 404 from an unavailable index', async () => {
  const h = harness([response({}, 404)]);
  expect(await h.resolver.lookupById({ doi: '10.1234/missing' })).toEqual({
    status: 'not-found',
  });
  const broken = createCrossrefResolver({
    fetch: vi.fn().mockRejectedValue(new Error('private provider text')),
  });
  expect(await broken.lookupById({ doi: '10.1234/missing' })).toEqual({
    status: 'unreachable',
    reason: 'network',
  });
});
it.each([429, 500, 503])(
  'retries %s with backoff and Retry-After',
  async (status) => {
    const h = harness([
      response({}, status, { 'retry-after': '2' }),
      response(),
    ]);
    expect((await h.resolver.lookupById({ doi: '10.1234/test' })).status).toBe(
      'found',
    );
    expect(h.waits).toContain(2000);
    expect(h.fetcher).toHaveBeenCalledTimes(2);
  },
);
it('bounds retries and refuses an excessive server delay', async () => {
  const h = harness(Array.from({ length: 3 }, () => response({}, 429)));
  expect(await h.resolver.lookupById({ doi: '10.1234/test' })).toEqual({
    status: 'unreachable',
    reason: 'rate-limited',
  });
  expect(h.fetcher).toHaveBeenCalledTimes(3);
  const long = harness([response({}, 429, { 'retry-after': '3600' })]);
  expect((await long.resolver.lookupById({ doi: '10.1234/test' })).status).toBe(
    'unreachable',
  );
  expect(long.fetcher).toHaveBeenCalledTimes(1);
});
it('times out an uncooperative request at the ten-second signal', async () => {
  const timeout = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
    ms === 10000 ? timeout.signal : new AbortController().signal,
  );
  const r = createCrossrefResolver({
    fetch: vi.fn(() => new Promise<Response>(() => {})),
  });
  const pending = r.lookupById({ doi: '10.1234/test' });
  await vi.waitFor(() =>
    expect(AbortSignal.timeout).toHaveBeenCalledWith(10000),
  );
  timeout.abort();
  expect(await pending).toEqual({ status: 'unreachable', reason: 'timeout' });
});
it('cancels queued work without dispatch and permits later recovery', async () => {
  const h = harness();
  const controller = new AbortController();
  controller.abort();
  expect(
    await h.resolver.lookupById(
      { doi: '10.1234/test' },
      { signal: controller.signal },
    ),
  ).toEqual({ status: 'unreachable', reason: 'cancelled' });
  expect(h.fetcher).not.toHaveBeenCalled();
  expect((await h.resolver.lookupById({ doi: '10.1234/test' })).status).toBe(
    'found',
  );
});
it.each([
  '',
  'not a doi',
  'https://attacker.test/secret',
  '10.1234/x\nInjected',
])('rejects invalid identifiers %j without dispatch', async (value) => {
  const h = harness();
  expect((await h.resolver.lookupById({ doi: value })).status).toBe(
    'unreachable',
  );
  expect(h.fetcher).not.toHaveBeenCalled();
});
it('does not misreport an unsupported arXiv identifier as missing', async () => {
  const h = harness();
  expect(await h.resolver.lookupById({ arxivId: '2301.12345' })).toEqual({
    status: 'unreachable',
    reason: 'unsupported-id',
  });
});
it.each([
  {},
  { message: { items: [] } },
  { message: { items: [{ DOI: 'bad' }] } },
])(
  'keeps malformed metadata separate from a valid empty search',
  async (body) => {
    const h = harness([response(body)]);
    const value = await h.resolver.lookupByEntry({ title: 'test' });
    expect(value.status).toBe(
      'message' in body &&
        'items' in body.message &&
        Array.isArray(body.message.items)
        ? 'not-found'
        : 'unreachable',
    );
  },
);
it('limits public single requests and searches across concurrent callers', async () => {
  const h = harness();
  await Promise.all(
    Array.from({ length: 7 }, () =>
      h.resolver.lookupById({ doi: '10.1234/test' }),
    ),
  );
  for (let i = 1; i < h.calls.length; i++)
    expect(h.calls[i]!.at - h.calls[i - 1]!.at).toBeGreaterThanOrEqual(200);
  const searches = harness([response(search), response(search)]);
  await searches.resolver.lookupByEntry({ title: 'a' });
  await searches.resolver.lookupByEntry({ title: 'b' });
  expect(searches.calls[1]!.at - searches.calls[0]!.at).toBeGreaterThanOrEqual(
    1000,
  );
});
it('keeps usable candidates when other search hits lack titles or fail validation', async () => {
  const h = harness([
    response({
      message: {
        items: [
          doi.message,
          { ...doi.message, title: undefined, type: 'journal-issue' },
          { ...doi.message, title: [] },
        ],
      },
    }),
  ]);
  const value = await h.resolver.lookupByEntry({ title: 'test' });
  expect(value).toMatchObject({ status: 'found' });
  if (value.status === 'found') expect(value.records).toHaveLength(1);
  const none = harness([
    response({ message: { items: [{ ...doi.message, title: [] }] } }),
  ]);
  expect(await none.resolver.lookupByEntry({ title: 'test' })).toEqual({
    status: 'not-found',
  });
  const direct = harness([
    response({ message: { ...doi.message, title: [] } }),
  ]);
  expect(await direct.resolver.lookupById({ doi: '10.1234/test' })).toEqual({
    status: 'unreachable',
    reason: 'invalid-response',
  });
});
it('resolves a 70-reference concurrent paper with pacing instead of rejecting its tail', async () => {
  const h = harness(Array.from({ length: 70 }, () => response(search)));
  const values = await Promise.all(
    Array.from({ length: 70 }, () =>
      h.resolver.lookupByEntry({ title: 'reference' }),
    ),
  );
  expect(values.every((v) => v.status === 'found')).toBe(true);
  expect(h.calls.at(-1)!.at - h.calls[0]!.at).toBeGreaterThanOrEqual(69000);
});
it('starts the 30-second lookup clock only after a queued caller is admitted and paced', async () => {
  const timeout = vi
    .spyOn(AbortSignal, 'timeout')
    .mockImplementation(() => new AbortController().signal);
  let release!: () => void,
    time = 0;
  const fetcher = vi.fn<typeof fetch>(async () => {
    if (fetcher.mock.calls.length === 1)
      await new Promise<void>((resolve) => (release = resolve));
    return response(search);
  });
  const resolver = createCrossrefResolver({
    fetch: fetcher,
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
  });
  const first = resolver.lookupByEntry({ title: 'first' });
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  const second = resolver.lookupByEntry({ title: 'second' });
  expect(timeout.mock.calls.filter(([ms]) => ms === 30000)).toHaveLength(1);
  release();
  expect(
    (await Promise.all([first, second])).every((v) => v.status === 'found'),
  ).toBe(true);
  expect(timeout.mock.calls.filter(([ms]) => ms === 30000)).toHaveLength(2);
});
it('rechecks public spacing after an early timer', async () => {
  let time = 0,
    early = true;
  const starts: number[] = [];
  const resolver = createCrossrefResolver({
    now: () => time,
    sleep: async (ms) => {
      time += early && ms > 1 ? ms - 1 : ms;
      early = false;
    },
    fetch: async () => {
      starts.push(time);
      return response(search);
    },
  });
  await resolver.lookupByEntry({ title: 'a' });
  await resolver.lookupByEntry({ title: 'b' });
  expect(starts).toEqual([0, 1000]);
});
it('accepts doi prefixes, issued-only years and inert provider abstracts', async () => {
  const h = harness([
    response({
      message: {
        ...doi.message,
        published: undefined,
        issued: { 'date-parts': [[2020]] },
        abstract: '<jats:p>Untrusted abstract</jats:p>',
      },
    }),
  ]);
  expect(
    await h.resolver.lookupById({ doi: ' doi:10.1038/nphys1170 ' }),
  ).toMatchObject({
    status: 'found',
    records: [{ year: 2020, abstract: '<jats:p>Untrusted abstract</jats:p>' }],
  });
});
it('does not dispatch if cancellation arrives after pacing resolves but before the caller resumes', async () => {
  const controller = new AbortController();
  let scheduled = false;
  const fetcher = vi.fn<typeof fetch>(async () => response());
  const resolver = createCrossrefResolver({
    fetch: fetcher,
    now: () => {
      if (!scheduled) {
        scheduled = true;
        queueMicrotask(() => queueMicrotask(() => controller.abort()));
      }
      return 0;
    },
  });
  expect(
    await resolver.lookupById(
      { doi: '10.1234/test' },
      { signal: controller.signal },
    ),
  ).toEqual({ status: 'unreachable', reason: 'cancelled' });
  expect(fetcher).not.toHaveBeenCalled();
});
it('uses configured contact and polite search pacing', async () => {
  const h = harness([response(search), response(search)], 'test@example.org');
  await h.resolver.lookupByEntry({ title: 'a' });
  await h.resolver.lookupByEntry({ title: 'b' });
  expect(h.calls[0]?.url.searchParams.get('mailto')).toBe('test@example.org');
  expect(h.calls[1]!.at - h.calls[0]!.at).toBeGreaterThanOrEqual(1000 / 3);
});
