import { describe, expect, it, vi } from 'vitest';
import { createOpenAlexResolver as createResolver } from '../../../src/connectors/openalex/resolver.js';
import { createMemoryOpenAlexBudget } from '../../../src/connectors/openalex/budget.js';
import { clock, fixture, json } from './resolver-helpers.js';
const createOpenAlexResolver = (
  options: NonNullable<Parameters<typeof createResolver>[0]>,
) => createResolver({ ...options, budgetStore: createMemoryOpenAlexBudget() });

describe('reference-check/openalex', () => {
  const work = fixture('openalex-record.json');
  it('maps a captured DOI response and preserves locations without changing paperSchema', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => json(work));
    const resolver = createOpenAlexResolver({ fetch, env: {}, ...clock() });
    const result = await resolver.lookupById({
      doi: 'https://doi.org/10.48550/arXiv.1706.03762',
    });
    expect(result.status).toBe('found');
    if (result.status !== 'found') throw new Error('EXPECTED_FOUND');
    expect(result.records[0]).toMatchObject({
      title: 'Attention Is All You Need',
      source: 'openalex',
      arxivId: '1706.03762',
      isRetracted: false,
    });
    expect(result.records[0]!.locations.length).toBeGreaterThan(0);
    expect(String(fetch.mock.calls[0]?.[0])).toContain(
      '/works/doi:10.48550%2Farxiv.1706.03762',
    );
    expect(resolver.budget().spentUsd).toBe(0);
  });
  it('performs native ID lookup', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => json(work));
    await createOpenAlexResolver({ fetch, env: {} }).lookupByOpenAlexId(
      'W2741809807',
    );
    expect(String(fetch.mock.calls[0]?.[0])).toContain('/works/W2741809807');
  });
  it('uses title.search and returns up to five candidates', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      json({ results: [work] }),
    );
    const resolver = createOpenAlexResolver({ fetch, env: {}, ...clock() });
    expect(
      (await resolver.lookupByEntry({ title: 'Attention, Is All You Need' }))
        .status,
    ).toBe('found');
    const url = new URL(String(fetch.mock.calls[0]?.[0]));
    expect(url.searchParams.get('filter')).toBe(
      'title.search:Attention, Is All You Need',
    );
    expect(resolver.budget().spentUsd).toBe(0.001);
  });
  it('distinguishes 404 and empty results from outages', async () => {
    for (const response of [
      new Response(null, { status: 404 }),
      json({ results: [] }),
    ]) {
      const fetch = vi.fn(async () => response);
      expect(
        await createOpenAlexResolver({ fetch, env: {} }).lookupByEntry({
          title: 'missing',
        }),
      ).toEqual({ status: 'not-found' });
    }
    expect(
      await createOpenAlexResolver({
        fetch: async () => {
          throw new Error('SECRET');
        },
        env: {},
      }).lookupById({ doi: '10.1234/test' }),
    ).toEqual({ status: 'unreachable', reason: 'network' });
  });
  it('reserves search spend across retries and stops before exceeding the cap', async () => {
    const fetch = vi.fn(async () => json({}, 503));
    const resolver = createOpenAlexResolver({
      fetch,
      env: {},
      dailyBudgetUsd: 0.002,
      ...clock(),
    });
    expect(await resolver.lookupByEntry({ title: 'test' })).toEqual({
      status: 'unreachable',
      reason: 'rate-limited',
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(resolver.budget().spentUsd).toBe(0.002);
    await resolver.lookupByEntry({ title: 'other' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('resets at UTC midnight and permits free singletons after budget exhaustion', async () => {
    const time = clock(),
      fetch = vi.fn(async (url: Parameters<typeof globalThis.fetch>[0]) =>
        json(String(url).includes('?') ? { results: [] } : work),
      );
    const resolver = createOpenAlexResolver({
      fetch,
      env: {},
      dailyBudgetUsd: 0.001,
      ...time,
    });
    await resolver.lookupByEntry({ title: 'test' });
    await resolver.lookupById({ doi: '10.1234/test' });
    expect(fetch).toHaveBeenCalledTimes(2);
    time.advance(86_400_000);
    await resolver.lookupByEntry({ title: 'test' });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(resolver.budget().spentUsd).toBe(0.001);
  });
  it('reserves concurrent searches atomically', async () => {
    const fetch = vi.fn(async () => json({ results: [] }));
    const resolver = createOpenAlexResolver({
      fetch,
      env: {},
      dailyBudgetUsd: 0.001,
      ...clock(),
    });
    const results = await Promise.all([
      resolver.lookupByEntry({ title: 'one' }),
      resolver.lookupByEntry({ title: 'two' }),
    ]);
    expect(results.map((r) => r.status)).toEqual(['not-found', 'unreachable']);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('uses an environment key only in the fixed-origin header', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => json(work));
    const resolver = createOpenAlexResolver({
      fetch,
      env: { OPENALEX_API_KEY: 'private-key' },
    });
    await resolver.lookupById({ doi: '10.1234/test' });
    expect(resolver.budget().limitUsd).toBe(1);
    expect(String(fetch.mock.calls[0]?.[0])).not.toContain('private-key');
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({
      redirect: 'error',
      headers: { authorization: 'Bearer private-key' },
    });
  });
  it.each([
    'https://evil.test/a',
    '10.1234/../x',
    '10.1234/%2e%2e/x',
    '10.1234/x?key=x',
    '',
  ])('rejects hostile DOI %s without dispatch', async (doi) => {
    const fetch = vi.fn();
    expect(
      (await createOpenAlexResolver({ fetch, env: {} }).lookupById({ doi }))
        .status,
    ).toBe('unreachable');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('rejects malformed metadata rather than claiming absence', async () => {
    expect(
      await createOpenAlexResolver({
        fetch: async () => json({ results: [{}] }),
        env: {},
      }).lookupByEntry({ title: 'x' }),
    ).toEqual({ status: 'unreachable', reason: 'invalid-response' });
  });
});
