import { describe, expect, it, vi } from 'vitest';
import { createResolverTransport } from '../../../src/connectors/openalex/resolver-http.js';
import { clock, json } from './resolver-helpers.js';

describe('reference-check/resolver transport', () => {
  it('measures spacing from fetch dispatch after an admission delay', async () => {
    const time = clock(),
      stamps: number[] = [];
    let delayAdmission = false;
    const request = createResolverTransport('https://api.openalex.org', 1250, {
      ...time,
      now: () => {
        const value = time.now();
        if (delayAdmission) {
          delayAdmission = false;
          queueMicrotask(() => time.advance(300));
        }
        return value;
      },
      fetch: async () => {
        stamps.push(time.now());
        return json({});
      },
    });
    const url = new URL('https://api.openalex.org/works');
    await request(url, {}, undefined, () => {
      delayAdmission = true;
      return true;
    });
    await request(url, {});
    expect(stamps[1]! - stamps[0]!).toBeGreaterThanOrEqual(1250);
  });
  it('keeps elapsed pacing through wall-clock jumps and uses wall time for HTTP-date Retry-After', async () => {
    let wall = Date.parse('2026-11-22T12:00:00Z'),
      elapsed = 0;
    const stamps: number[] = [];
    const request = createResolverTransport('https://api.openalex.org', 1250, {
      now: () => wall,
      monotonicNow: () => elapsed,
      sleep: async (ms) => {
        wall += ms;
        elapsed += ms;
      },
      fetch: async () => {
        stamps.push(elapsed);
        return stamps.length === 2
          ? json({}, 429, {
              'retry-after': new Date(wall + 2000).toUTCString(),
            })
          : json({});
      },
    });
    const url = new URL('https://api.openalex.org/works');
    await request(url, {});
    wall += 60000;
    await request(url, {});
    // The whole-second HTTP date asks for 1,750 ms after the second dispatch.
    expect(stamps).toEqual([0, 1250, 3000]);
  });
  it('keeps an excessive Retry-After cooldown for the next caller', async () => {
    const time = clock(),
      stamps: number[] = [];
    const fetch = vi.fn(async () => {
      stamps.push(time.now());
      return stamps.length === 1
        ? json({}, 429, { 'retry-after': '60' })
        : json({});
    });
    const request = createResolverTransport('https://api.openalex.org', 100, {
      fetch,
      ...time,
    });
    expect(
      (await request(new URL('https://api.openalex.org/works'), {})).status,
    ).toBe('unreachable');
    expect(
      (await request(new URL('https://api.openalex.org/works'), {})).status,
    ).toBe('ok');
    expect(stamps[1]! - stamps[0]!).toBeGreaterThanOrEqual(60000);
  });
  it('rechecks the clock when timers return early', async () => {
    let now = 0;
    const stamps: number[] = [];
    const request = createResolverTransport('https://api.openalex.org', 1000, {
      now: () => now,
      sleep: async (ms) => {
        now += Math.max(1, Math.floor(ms / 2));
      },
      fetch: async () => {
        stamps.push(now);
        return json({});
      },
    });
    await request(new URL('https://api.openalex.org/works'), {});
    await request(new URL('https://api.openalex.org/works'), {});
    expect(stamps).toEqual([0, 1000]);
  });
  const url = new URL('https://api.openalex.org/works');
  it('respects Retry-After and paces every attempt', async () => {
    const time = clock(),
      stamps: number[] = [];
    const fetch = vi.fn(async () => {
      stamps.push(time.now());
      return stamps.length < 3
        ? json({}, 429, { 'retry-after': '2' })
        : json({});
    });
    expect(
      (
        await createResolverTransport(url.origin, 1000, { fetch, ...time })(
          url,
          {},
        )
      ).status,
    ).toBe('ok');
    expect(stamps[1]! - stamps[0]!).toBeGreaterThanOrEqual(2000);
    expect(stamps[2]! - stamps[1]!).toBeGreaterThanOrEqual(2000);
  });
  it('does not shorten excessive Retry-After', async () => {
    const fetch = vi.fn(async () => json({}, 429, { 'retry-after': '60' }));
    expect(
      await createResolverTransport(url.origin, 0, { fetch })(url, {}),
    ).toEqual({ status: 'unreachable', reason: 'rate-limited' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('bounds a noncooperating fetch and body read', async () => {
    for (const fetch of [
      async () => new Promise<Response>(() => {}),
      async () =>
        new Response(
          new ReadableStream({
            pull() {
              return new Promise(() => {});
            },
          }),
        ),
    ]) {
      expect(
        await createResolverTransport(url.origin, 0, {
          fetch,
          requestTimeoutMs: 20,
        })(url, {}),
      ).toEqual({ status: 'unreachable', reason: 'timeout' });
    }
  });
  it('does not dispatch a pre-cancelled call', async () => {
    const fetch = vi.fn();
    expect(
      await createResolverTransport(url.origin, 0, { fetch })(
        url,
        {},
        AbortSignal.abort(),
      ),
    ).toEqual({ status: 'unreachable', reason: 'cancelled' });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('a cancelled waiter does not let a later request overtake the active one', async () => {
    let finish!: (r: Response) => void;
    const fetch = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            finish = resolve;
          }),
      )
      .mockImplementation(async () => json({}));
    const request = createResolverTransport(url.origin, 0, { fetch });
    const first = request(url, {});
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const cancel = new AbortController();
    const second = request(url, {}, cancel.signal);
    const third = request(url, {});
    cancel.abort();
    expect((await second).status).toBe('unreachable');
    await Promise.resolve();
    expect(fetch).toHaveBeenCalledTimes(1);
    finish(json({}));
    await Promise.all([first, third]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('bounds queue admission', async () => {
    const cancel = new AbortController();
    const request = createResolverTransport(url.origin, 0, {
      fetch: async () => new Promise(() => {}),
    });
    const pending = Array.from({ length: 64 }, () =>
      request(url, {}, cancel.signal),
    );
    expect(await request(url, {})).toEqual({
      status: 'unreachable',
      reason: 'busy',
    });
    cancel.abort();
    await Promise.all(pending);
  });
  it('bounds payload size and rejects bad JSON', async () => {
    for (const body of ['x'.repeat(2_000_001), '{', new Uint8Array([255])]) {
      expect(
        await createResolverTransport(url.origin, 0, {
          fetch: async () => new Response(body),
        })(url, {}),
      ).toEqual({ status: 'unreachable', reason: 'invalid-response' });
    }
  });
  it('never follows a foreign origin or returns provider error bodies', async () => {
    const fetch = vi.fn(async () => new Response('SECRET', { status: 403 }));
    const request = createResolverTransport(url.origin, 0, { fetch });
    expect((await request(new URL('https://evil.test'), {})).status).toBe(
      'unreachable',
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(await request(url, {})).toEqual({
      status: 'unreachable',
      reason: 'http-error',
    });
  });
});
