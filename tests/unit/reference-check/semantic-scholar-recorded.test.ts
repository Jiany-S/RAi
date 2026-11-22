import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createSemanticScholarResolver } from '../../../src/connectors/semantic-scholar/resolver.js';
interface Capture {
  name: string;
  url: string;
  capturedAt: string;
  status: number;
  sha256: string;
  bodyBytes: number;
  headers: Record<string, string | null>;
}
const captures = (
  JSON.parse(
    readFileSync(
      new URL('./fixtures/semantic-scholar/captures.json', import.meta.url),
      'utf8',
    ),
  ) as { observations: Capture[] }
).observations;
function replay(name: string) {
  const capture = captures.find((c) => c.name === name);
  if (!capture) throw new Error('CAPTURE_MISSING');
  const body = readFileSync(
    new URL(
      './fixtures/semantic-scholar/' + name + '.response',
      import.meta.url,
    ),
  );
  expect(body.byteLength).toBe(capture.bodyBytes);
  expect(createHash('sha256').update(body).digest('hex')).toBe(capture.sha256);
  let time = Date.parse(capture.capturedAt);
  const stamps: number[] = [];
  const fetcher = vi.fn<typeof fetch>(async () => {
    stamps.push(time);
    return new Response(body.toString('utf8'), {
      status: capture.status,
      headers: Object.fromEntries(
        Object.entries(capture.headers).filter(
          (e): e is [string, string] => e[1] !== null,
        ),
      ),
    });
  });
  return {
    capture,
    stamps,
    fetcher,
    resolver: createSemanticScholarResolver({
      env: {},
      fetch: fetcher,
      now: () => time,
      sleep: async (ms) => {
        time += ms;
      },
    }),
  };
}
describe('reference-check/semantic-scholar recorded responses', () => {
  it.each(['id', 'title'])(
    'normalizes the recorded %s lookup without a key',
    async (name) => {
      const h = replay(name);
      const result =
        name === 'id'
          ? await h.resolver.lookupById({ arxivId: '1706.03762' })
          : await h.resolver.lookupByEntry({
              title: 'Attention Is All You Need',
            });
      expect(result).toMatchObject({
        status: 'found',
        records: [
          {
            title: 'Attention is All you Need',
            year: 2017,
            venue: 'Neural Information Processing Systems',
            arxivId: '1706.03762',
            abstract: null,
            publicationDate: '2017-06-12',
            sourceUrl:
              'https://www.semanticscholar.org/paper/204e3073870fae3d05bcbc2f6a8e263d9b72e776',
          },
        ],
      });
      if (result.status === 'found')
        expect(result.records[0]?.authors).toHaveLength(8);
      expect(h.fetcher).toHaveBeenCalledTimes(1);
      expect(
        new Headers(h.fetcher.mock.calls[0]?.[1]?.headers).has('x-api-key'),
      ).toBe(false);
    },
  );
  it('maps the recorded title-match 404 to not-found without retries', async () => {
    const h = replay('missing');
    expect(
      await h.resolver.lookupByEntry({
        title: new URL(h.capture.url).searchParams.get('query')!,
      }),
    ).toEqual({ status: 'not-found' });
    expect(h.fetcher).toHaveBeenCalledTimes(1);
  });
  it('replays a real 429 body on repeated keyless attempts without leaking its message', async () => {
    const h = replay('rate-limited');
    const result = await h.resolver.lookupByEntry({
      title: 'Attention Is All You Need',
    });
    expect(result).toEqual({ status: 'unreachable', reason: 'rate-limited' });
    expect(h.fetcher).toHaveBeenCalledTimes(3);
    expect(h.stamps[1]! - h.stamps[0]!).toBeGreaterThanOrEqual(1000);
    expect(h.stamps[2]! - h.stamps[1]!).toBeGreaterThanOrEqual(1000);
    expect(JSON.stringify(result)).not.toContain('Too Many Requests');
  });
});
