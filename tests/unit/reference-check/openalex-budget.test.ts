import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOpenAlexResolver } from '../../../src/connectors/openalex/resolver.js';
import { createDiskOpenAlexBudget } from '../../../src/connectors/openalex/budget.js';
import { clock, fixture, json } from './resolver-helpers.js';

const folders: string[] = [];
async function temporary() {
  const dir = await mkdtemp(join(tmpdir(), 'rai-openalex-budget-'));
  folders.push(dir);
  return dir;
}
afterEach(async () => {
  for (const dir of folders.splice(0)) {
    if (
      dirname(resolve(dir)) !== resolve(tmpdir()) ||
      !basename(dir).startsWith('rai-openalex-budget-')
    )
      throw new Error('UNSAFE_TEST_CLEANUP');
    await rm(dir, { recursive: true, force: true });
  }
});
describe('reference-check/openalex persistent budget', () => {
  it('survives a new resolver instance and stops before dispatch', async () => {
    const directory = await temporary(),
      fetch = vi.fn(async () => json({ results: [] }));
    const config = {
      fetch,
      env: {},
      dailyBudgetUsd: 0.001,
      budgetDirectory: directory,
      ...clock(),
    };
    await createOpenAlexResolver(config).lookupByEntry({ title: 'one' });
    const next = createOpenAlexResolver(config);
    expect(await next.lookupByEntry({ title: 'two' })).toEqual({
      status: 'unreachable',
      reason: 'rate-limited',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(next.budget().spentUsd).toBe(0.001);
  });
  it('serializes reservations across two independently configured instances', async () => {
    const directory = await temporary(),
      fetch = vi.fn(async () => json({ results: [] }));
    const config = {
      fetch,
      env: {},
      dailyBudgetUsd: 0.001,
      budgetDirectory: directory,
      ...clock(),
    };
    const results = await Promise.all([
      createOpenAlexResolver(config).lookupByEntry({ title: 'one' }),
      createOpenAlexResolver(config).lookupByEntry({ title: 'two' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([
      'not-found',
      'unreachable',
    ]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('resets at UTC day boundaries and isolates credentials without storing them', async () => {
    const directory = await temporary(),
      signal = new AbortController().signal;
    const budget = createDiskOpenAlexBudget(directory, 'synthetic-secret');
    expect(await budget.reserve('2026-11-15', 1000, 1000, signal)).toEqual({
      allowed: true,
      spent: 1000,
    });
    expect(await budget.reserve('2026-11-15', 1000, 1000, signal)).toEqual({
      allowed: false,
      spent: 1000,
    });
    expect(await budget.reserve('2026-11-16', 1000, 1000, signal)).toEqual({
      allowed: true,
      spent: 1000,
    });
    expect(
      (
        await createDiskOpenAlexBudget(directory, 'another-secret').reserve(
          '2026-11-16',
          1000,
          1000,
          signal,
        )
      ).allowed,
    ).toBe(true);
    for (const file of await readdir(directory))
      expect(
        file + (await readFile(join(directory, file), 'utf8')),
      ).not.toContain('secret');
  });
  it('fails closed on corrupt state while permitting free ID lookups', async () => {
    const directory = await temporary(),
      time = clock(),
      fetch = vi.fn(async () => json(fixture('openalex-record.json')));
    const file =
      createHash('sha256').update('anonymous').digest('hex') + '.json';
    await writeFile(join(directory, file), '{ invalid');
    const resolver = createOpenAlexResolver({
      fetch,
      env: {},
      budgetDirectory: directory,
      ...time,
    });
    expect((await resolver.lookupByEntry({ title: 'blocked' })).status).toBe(
      'unreachable',
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(resolver.budget().available).toBe(false);
    expect((await resolver.lookupById({ doi: '10.1234/test' })).status).toBe(
      'found',
    );
  });
  it("does not remove someone else's lock after the bounded wait", async () => {
    const directory = await temporary(),
      lock = join(
        directory,
        createHash('sha256').update('test').digest('hex') + '.lock',
      );
    await writeFile(lock, 'occupied');
    await expect(
      createDiskOpenAlexBudget(directory, 'test', 20).reserve(
        '2026-11-16',
        1000,
        1000,
        new AbortController().signal,
      ),
    ).rejects.toThrow('OPENALEX_BUDGET_UNAVAILABLE');
    expect(await readFile(lock, 'utf8')).toBe('occupied');
  });
  it('keeps reservations for dispatched requests with lost responses', async () => {
    const directory = await temporary(),
      fetch = vi.fn(async () => {
        throw new Error('PRIVATE');
      });
    const config = {
      fetch,
      env: {},
      budgetDirectory: directory,
      dailyBudgetUsd: 0.001,
      ...clock(),
    };
    expect(
      await createOpenAlexResolver(config).lookupByEntry({ title: 'one' }),
    ).toEqual({ status: 'unreachable', reason: 'network' });
    expect(
      await createOpenAlexResolver(config).lookupByEntry({ title: 'two' }),
    ).toEqual({ status: 'unreachable', reason: 'rate-limited' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('rejects oversized state and a backwards date without resetting spend', async () => {
    const directory = await temporary(),
      signal = new AbortController().signal,
      budget = createDiskOpenAlexBudget(directory, 'test');
    await budget.reserve('2026-11-16', 1000, 1000, signal);
    await expect(
      budget.reserve('2026-11-15', 1000, 1000, signal),
    ).rejects.toThrow('OPENALEX_BUDGET_UNAVAILABLE');
    const file = (await readdir(directory))[0]!;
    await writeFile(join(directory, file), 'x'.repeat(4097));
    await expect(
      budget.reserve('2026-11-16', 1000, 1000, signal),
    ).rejects.toThrow('OPENALEX_BUDGET_UNAVAILABLE');
  });
  it('does not dispatch after cancellation during a budget reservation', async () => {
    const controller = new AbortController(),
      fetch = vi.fn();
    const resolver = createOpenAlexResolver({
      fetch,
      env: {},
      budgetStore: {
        reserve: async () => {
          controller.abort();
          return { allowed: true, spent: 1000 };
        },
      },
    });
    expect(
      await resolver.lookupByEntry(
        { title: 'cancelled' },
        { signal: controller.signal },
      ),
    ).toEqual({ status: 'unreachable', reason: 'cancelled' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
