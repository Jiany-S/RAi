import { expect, it, vi } from 'vitest';
import { createOpenAlexProvider } from '../../src/connectors/openalex/provider.js';
import { createOfflinePaperProvider } from '../../src/connectors/openalex/offline.js';
import { work, page, context, recordedAt } from '../helpers/openalex.js';

it('rejects invalid UTF-8 instead of silently replacing source title bytes', async () => {
  const encoded = Buffer.from(
    JSON.stringify({ results: [work()], meta: { next_cursor: null } }),
  );
  encoded[encoded.indexOf('Synthetic')] = 0xff;
  const request = vi.fn().mockResolvedValue(new Response(encoded));
  await expect(
    createOpenAlexProvider({}, { fetch: request }).search(context(), {
      query: 'cells',
      limit: 1,
    }),
  ).rejects.toMatchObject({ code: 'OUTPUT_INVALID' });
});

it('shares the retry budget across pages instead of resetting it on every cursor', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(null, { status: 503, headers: { 'retry-after': '0' } }),
    )
    .mockResolvedValueOnce(page([work()], 'next'))
    .mockResolvedValueOnce(
      new Response(null, { status: 429, headers: { 'retry-after': '0' } }),
    );
  const result = await createOpenAlexProvider(
    { maxRetries: 1 },
    { fetch: request },
  ).search(context(), { query: 'cells', limit: 3 });
  expect(result).toMatchObject({
    status: 'partial',
    warnings: ['RATE_LIMITED'],
    usage: { retries: 1 },
    retrieval: { requests: 3, pages: 1 },
  });
});

it('waits for a supplied short Retry-After rather than immediately retrying', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(null, { status: 429, headers: { 'retry-after': '0.02' } }),
    )
    .mockResolvedValueOnce(page([work()]));
  const started = performance.now();
  await createOpenAlexProvider({}, { fetch: request }).search(context(), {
    query: 'cells',
    limit: 1,
  });
  expect(performance.now() - started).toBeGreaterThanOrEqual(15);
});

it('does not report a known total cost after a charged but malformed later page', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(page([work()], 'next', 0.001))
    .mockResolvedValueOnce(new Response('malformed charged response'));
  const result = await createOpenAlexProvider({}, { fetch: request }).search(
    context(),
    { query: 'cells', limit: 2 },
  );
  expect(result.warnings).toEqual(['OUTPUT_INVALID']);
  expect(result.usage).not.toHaveProperty('costUsd');
});

it('honors 429 Retry-After and spends one bounded retry before succeeding', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(null, { status: 429, headers: { 'retry-after': '0' } }),
    )
    .mockResolvedValueOnce(page([work()], null, 0.001));
  const result = await createOpenAlexProvider({}, { fetch: request }).search(
    context(),
    { query: 'cells', limit: 1 },
  );
  expect(result.usage).toMatchObject({ retries: 1, costUsd: 0.001 });
  expect(request).toHaveBeenCalledTimes(2);
});

it.each(['999999', new Date(Date.now() + 60000).toUTCString()])(
  'refuses Retry-After beyond the budget without shortening it (%s)',
  async (retryAfter) => {
    const request = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 429,
        headers: { 'retry-after': retryAfter },
      }),
    );
    await expect(
      createOpenAlexProvider({}, { fetch: request }).search(context(), {
        query: 'cells',
      }),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    expect(request).toHaveBeenCalledTimes(1);
  },
);

it.each([429, 503])(
  'exhausts the retry budget without an unbounded loop (HTTP %s)',
  async (status) => {
    const request = vi
      .fn()
      .mockImplementation(
        async () =>
          new Response(null, { status, headers: { 'retry-after': '0' } }),
      );
    await expect(
      createOpenAlexProvider({ maxRetries: 2 }, { fetch: request }).search(
        context(),
        { query: 'cells' },
      ),
    ).rejects.toMatchObject({
      code: status === 429 ? 'RATE_LIMITED' : 'PROVIDER_UNAVAILABLE',
    });
    expect(request).toHaveBeenCalledTimes(3);
  },
);

it.each([400, 401, 403, 404, 409, 302])(
  'does not retry permanent errors or redirects (HTTP %s)',
  async (status) => {
    const request = vi
      .fn()
      .mockResolvedValue(new Response('private upstream error', { status }));
    const failure = createOpenAlexProvider({}, { fetch: request }).search(
      context(),
      { query: 'cells' },
    );
    await expect(failure).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
      message: 'PROVIDER_UNAVAILABLE',
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[1].redirect).toBe('error');
  },
);

it('retries a network fault without retaining a raw exception or invented cost', async () => {
  const request = vi
    .fn()
    .mockRejectedValueOnce(new Error('secret query / key'))
    .mockResolvedValueOnce(page([work()], null, 0.001));
  const result = await createOpenAlexProvider({}, { fetch: request }).search(
    context(),
    { query: 'cells', limit: 1 },
  );
  expect(result.usage.retries).toBe(1);
  expect(result.usage).not.toHaveProperty('costUsd');
  expect(JSON.stringify(result)).not.toContain('secret query');
});

it('returns explicit partial evidence when a later page fails or the page budget is reached', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(page([work()], 'second', 0.001))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  const partial = await createOpenAlexProvider(
    { maxRetries: 0 },
    { fetch: request },
  ).search(context(), { query: 'cells', limit: 3 });
  expect(partial).toMatchObject({
    status: 'partial',
    warnings: ['PROVIDER_UNAVAILABLE'],
    retrieval: { requests: 2, pages: 1 },
  });
  const limited = await createOpenAlexProvider(
    { maxPages: 1 },
    { fetch: vi.fn().mockResolvedValue(page([work()], 'more')) },
  ).search(context(), { query: 'cells', limit: 3 });
  expect(limited.warnings).toEqual(['PAGE_LIMIT']);
  expect(limited.papers).toHaveLength(1);
});

it('rejects a repeated cursor rather than looping over duplicate pages', async () => {
  const request = vi.fn().mockImplementation(async () => page([work()], '*'));
  const result = await createOpenAlexProvider({}, { fetch: request }).search(
    context(),
    { query: 'cells', limit: 3 },
  );
  expect(result.warnings).toEqual(['OUTPUT_INVALID']);
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([
  'not json',
  '{"results":{}}',
  '{"results":[],"meta":{"next_cursor":42}}',
  'x'.repeat(2000001),
])('fails malformed or oversized responses safely (case %#)', async (body) => {
  const request = vi.fn().mockResolvedValue(new Response(body));
  await expect(
    createOpenAlexProvider({}, { fetch: request }).search(context(), {
      query: 'cells',
    }),
  ).rejects.toMatchObject({ code: 'OUTPUT_INVALID' });
  expect(request).toHaveBeenCalledTimes(1);
});

it('bounds an uncooperative request by the per-request timeout and the total deadline', async () => {
  const request = vi
    .fn()
    .mockImplementation(async () => await new Promise<Response>(() => {}));
  await expect(
    createOpenAlexProvider(
      { requestTimeoutMs: 20, timeoutMs: 1000, maxRetries: 0 },
      { fetch: request },
    ).search(context(), { query: 'cells' }),
  ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });
  await expect(
    createOpenAlexProvider(
      { requestTimeoutMs: 1000, timeoutMs: 20 },
      { fetch: request },
    ).search(context(), { query: 'cells' }),
  ).rejects.toMatchObject({ code: 'OPERATION_TIMEOUT' });
});

it('bounds a hung body read, not just the response headers', async () => {
  const request = vi
    .fn()
    .mockImplementation(
      async () => new Response(new ReadableStream({ start() {} })),
    );
  await expect(
    createOpenAlexProvider(
      { timeoutMs: 20, requestTimeoutMs: 1000 },
      { fetch: request },
    ).search(context(), { query: 'cells' }),
  ).rejects.toMatchObject({ code: 'OPERATION_TIMEOUT' });
});

it('cancels during a request and during Retry-After without further dispatch', async () => {
  for (const waiting of ['request', 'backoff']) {
    const controller = new AbortController();
    let started!: () => void;
    const dispatched = new Promise<void>((resolve) => {
      started = resolve;
    });
    let receivedSignal: AbortSignal | undefined;
    const request = vi
      .fn()
      .mockImplementation(async (_url: URL, init: RequestInit) => {
        receivedSignal = init.signal ?? undefined;
        started();
        return waiting === 'request'
          ? await new Promise<Response>(() => {})
          : new Response(null, {
              status: 429,
              headers: { 'retry-after': '1' },
            });
      });
    const result = createOpenAlexProvider({}, { fetch: request }).search(
      { signal: controller.signal },
      { query: 'cells' },
    );
    await dispatched;
    if (waiting === 'backoff')
      await new Promise((resolve) => setImmediate(resolve));
    controller.abort();
    await expect(result).rejects.toMatchObject({ code: 'OPERATION_CANCELLED' });
    expect(receivedSignal?.aborted).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
  }
});

it('validates input and pre-cancellation before any network work, including offline calls', async () => {
  const request = vi.fn();
  const live = createOpenAlexProvider({}, { fetch: request });
  for (const input of [
    { query: ' ' },
    { query: 'cells', limit: 51 },
    { query: 'x'.repeat(201) },
  ])
    await expect(live.search(context(), input)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  const controller = new AbortController();
  controller.abort();
  for (const provider of [
    live,
    createOfflinePaperProvider({ id: 'test-v1', recordedAt, works: [work()] }),
  ])
    await expect(
      provider.search({ signal: controller.signal }, { query: 'cells' }),
    ).rejects.toMatchObject({ code: 'OPERATION_CANCELLED' });
  expect(request).not.toHaveBeenCalled();
});

it('keeps optional credentials in headers and out of URLs and returned failures', async () => {
  const apiKey = 'synthetic-secret-key';
  const request = vi.fn().mockRejectedValue(new Error(apiKey));
  await expect(
    createOpenAlexProvider(
      { apiKey, maxRetries: 0 },
      { fetch: request },
    ).search(context(), { query: 'cells' }),
  ).rejects.toMatchObject({ message: 'PROVIDER_UNAVAILABLE' });
  expect(request.mock.calls[0]?.[0].href).not.toContain(apiKey);
  expect(request.mock.calls[0]?.[1].headers.Authorization).toBe(
    'Bearer ' + apiKey,
  );
});
