import { describe, expect, it, vi } from 'vitest';
import { createSemanticScholarResolver } from '../../../src/connectors/semantic-scholar/resolver.js';
import { clock, json } from './resolver-helpers.js';

// Explicitly synthetic success envelope following the documented Graph API shape.
const paper = {
  paperId: 'a'.repeat(40),
  title: 'Synthetic resolver contract paper',
  authors: [{ name: 'A. Example' }],
  year: 2026,
  venue: 'preprint',
  publicationVenue: { name: 'Synthetic Conference' },
  publicationTypes: ['Conference'],
  externalIds: { DOI: '10.1234/example', ArXiv: '2601.12345' },
  publicationDate: '2026-01-10',
};
describe('reference-check/semantic-scholar', () => {
  it('paces concurrent keyed ID, title and retry calls cumulatively below one request per second', async () => {
    const time = clock(),
      stamps: number[] = [];
    const fetcher = vi.fn<typeof fetch>(async (url, init) => {
      stamps.push(time.now());
      expect(new Headers(init?.headers).get('x-api-key')).toBe(
        'synthetic-pacing-key',
      );
      if (stamps.length === 1) return json({ message: 'synthetic limit' }, 429);
      return json(
        new URL(String(url)).pathname.endsWith('/search/match')
          ? { data: [paper] }
          : paper,
      );
    });
    const resolver = createSemanticScholarResolver({
      env: { SEMANTIC_SCHOLAR_API_KEY: 'synthetic-pacing-key' },
      fetch: fetcher,
      ...time,
    });
    const results = await Promise.all([
      resolver.lookupById({ arxivId: '2601.12345' }),
      resolver.lookupByEntry({ title: paper.title }),
      resolver.lookupById({ doi: '10.1234/example' }),
    ]);
    expect(results.map((result) => result.status)).toEqual([
      'found',
      'found',
      'found',
    ]);
    expect(stamps).toHaveLength(4);
    for (let index = 1; index < stamps.length; index++)
      expect(stamps[index]! - stamps[index - 1]!).toBeGreaterThanOrEqual(1250);
  });
  it.each([
    { doi: 'https://doi.org/10.1234/example' },
    { arxivId: '2601.12345v2' },
  ])('looks up an identifier %j', async (input) => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => json(paper));
    const result = await createSemanticScholarResolver({
      fetch,
      env: {},
      ...clock(),
    }).lookupById(input);
    expect(result.status).toBe('found');
    if (result.status !== 'found') throw new Error('EXPECTED_FOUND');
    expect(result.records[0]).toMatchObject({
      venue: 'Synthetic Conference',
      doi: '10.1234/example',
      arxivId: '2601.12345',
      source: 'semantic-scholar',
    });
    expect(String(fetch.mock.calls[0]?.[0])).toContain(
      input.doi ? '/paper/DOI:10.1234%2Fexample' : '/paper/ARXIV:2601.12345',
    );
  });
  it('uses the single-best title endpoint and requested bibliographic fields', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      json({ data: [paper] }),
    );
    expect(
      (
        await createSemanticScholarResolver({ fetch, env: {} }).lookupByEntry({
          title: paper.title,
        })
      ).status,
    ).toBe('found');
    const url = new URL(String(fetch.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/graph/v1/paper/search/match');
    expect(url.searchParams.get('query')).toBe(paper.title);
    expect(url.searchParams.get('fields')).toContain('publicationVenue');
  });
  it('maps HTTP 404 and empty search to not-found', async () => {
    for (const response of [
      new Response(null, { status: 404 }),
      json({ data: [] }),
    ])
      expect(
        await createSemanticScholarResolver({
          env: {},
          fetch: async () => response,
        }).lookupByEntry({ title: 'absent' }),
      ).toEqual({ status: 'not-found' });
  });
  it('repeated keyless 429 is unreachable, with below-limit spacing on retries', async () => {
    const time = clock(),
      stamps: number[] = [];
    const fetch = vi.fn(async () => {
      stamps.push(time.now());
      return json(
        {
          message:
            'Too Many Requests. Please wait and try again or apply for a key for higher rate limits.',
        },
        429,
      );
    });
    expect(
      await createSemanticScholarResolver({
        env: {},
        fetch,
        ...time,
      }).lookupById({ arxivId: '2601.12345' }),
    ).toEqual({ status: 'unreachable', reason: 'rate-limited' });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(stamps[1]! - stamps[0]!).toBeGreaterThanOrEqual(1250);
    expect(stamps[2]! - stamps[1]!).toBeGreaterThanOrEqual(1250);
  });
  it('reads only the configured environment key and never returns it or provider errors', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new Error('private-key');
    });
    const result = await createSemanticScholarResolver({
      env: { SEMANTIC_SCHOLAR_API_KEY: 'private-key' },
      fetch,
    }).lookupById({ doi: '10.1234/example' });
    expect(result).toEqual({ status: 'unreachable', reason: 'network' });
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({
      headers: { 'x-api-key': 'private-key' },
      redirect: 'error',
    });
    expect(JSON.stringify(result)).not.toContain('private-key');
  });
  it('keeps missing metadata unknown', async () => {
    const result = await createSemanticScholarResolver({
      env: {},
      fetch: async () =>
        json({ paperId: 'b'.repeat(40), title: 'Unknown metadata' }),
    }).lookupById({ arxivId: '2601.12345' });
    expect(result.status === 'found' && result.records[0]).toMatchObject({
      authors: [],
      year: null,
      venue: null,
      doi: null,
      type: 'unknown',
    });
  });
  it('rejects invalid IDs and malformed success bodies without claiming absence', async () => {
    const fetch = vi.fn(async () => json({}));
    const resolver = createSemanticScholarResolver({ env: {}, fetch });
    expect(
      (await resolver.lookupById({ arxivId: 'https://evil.test' })).status,
    ).toBe('unreachable');
    expect(fetch).not.toHaveBeenCalled();
    expect(await resolver.lookupById({ doi: '10.1234/example' })).toEqual({
      status: 'unreachable',
      reason: 'invalid-response',
    });
  });
});
