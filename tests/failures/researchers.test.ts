import { expect, it, vi } from 'vitest';
import {
  ResearcherBudget,
  type ResearcherHttpGate,
  type ResearcherHttpTicket,
} from '../../src/connectors/researchers.js';
import { createOpenAlexResearcherProvider } from '../../src/connectors/openalex/researcher-provider.js';
import { createOfflineResearcherProvider } from '../../src/connectors/openalex/researcher-offline.js';
import {
  context,
  query,
  page,
  work,
  author,
  authorId,
  asOf,
  since,
  fixture,
} from '../helpers/researchers.js';

it('reserves before every first request, page and retry and stops without an eleventh dispatch', async () => {
  let dispatches = 0;
  const ctx = context();
  const request = vi.fn(async () => {
    expect(ctx.budget.attempts.length).toBe(++dispatches);
    return page([work()]);
  });
  const provider = createOpenAlexResearcherProvider({}, { fetch: request });
  for (let i = 0; i < 10; i++)
    await provider.searchAuthors(ctx, { query: query() });
  await expect(
    provider.searchAuthors(ctx, { query: query() }),
  ).rejects.toMatchObject({ code: 'BUDGET_EXHAUSTED' });
  expect(request).toHaveBeenCalledTimes(10);
  expect(ctx.budget.attempts).toHaveLength(10);
});

it('counts pagination and retries against the same budget across methods, including failed responses', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      new Response('', { status: 429, headers: { 'Retry-After': '0' } }),
    )
    .mockResolvedValueOnce(page([work()], 'next'))
    .mockResolvedValueOnce(page([work('W102', 'https://openalex.org/A102')]));
  const ctx = context(3);
  const provider = createOpenAlexResearcherProvider(
    { maxPages: 2 },
    { fetch: request },
  );
  const result = await provider.searchAuthors(ctx, {
    query: query(),
    limit: 2,
  });
  expect(result.attempts).toEqual({
    http: 3,
    networkRequests: 3,
    retries: 1,
    pages: 2,
  });
  expect(ctx.budget.attempts.map((attempt) => attempt.purpose)).toEqual([
    'request',
    'retry',
    'page',
  ]);
  expect(ctx.budget.attempts.map((attempt) => attempt.outcome)).toEqual([
    'failed',
    'success',
    'success',
  ]);
  await expect(provider.getAuthor(ctx, { authorId })).rejects.toMatchObject({
    code: 'BUDGET_EXHAUSTED',
  });
  expect(request).toHaveBeenCalledTimes(3);
  expect(result.usage).not.toHaveProperty('costUsd');
});

it('never converts budget exhaustion after a usable page to successful partial output', async () => {
  const request = vi.fn().mockResolvedValue(page([work()], 'next'));
  const ctx = context(1);
  await expect(
    createOpenAlexResearcherProvider(
      { maxPages: 2 },
      { fetch: request },
    ).searchAuthors(ctx, { query: query(), limit: 2 }),
  ).rejects.toMatchObject({ code: 'BUDGET_EXHAUSTED' });
  expect(request).toHaveBeenCalledTimes(1);
});

it('uses equivalent logical attempts for offline fixtures and never refunds missing-author failures', async () => {
  const raw = fixture();
  delete raw.authors[authorId];
  const provider = createOfflineResearcherProvider(raw);
  const ctx = context(2);
  await provider.searchAuthors(ctx, { query: query() });
  await expect(provider.getAuthor(ctx, { authorId })).rejects.toMatchObject({
    code: 'PROVIDER_UNAVAILABLE',
  });
  await expect(provider.getAuthor(ctx, { authorId })).rejects.toMatchObject({
    code: 'BUDGET_EXHAUSTED',
  });
  expect(
    ctx.budget.attempts.map((attempt) => [attempt.network, attempt.outcome]),
  ).toEqual([
    [false, 'success'],
    [false, 'failed'],
  ]);
});

it('settles central ledger reservations for success, failed retries and unknown spend without double reservation', async () => {
  const tickets: ResearcherHttpTicket[] = [];
  const settle = vi.fn();
  const reserve = vi.fn((purpose: ResearcherHttpTicket['purpose']) => {
    const ticket = { id: tickets.length + 1, purpose, timeoutMs: 1000 };
    tickets.push(ticket);
    return ticket;
  });
  const gate: ResearcherHttpGate = {
    reserve,
    settle,
    remaining: () => 10 - tickets.length,
  };
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      new Response('', { status: 503, headers: { 'Retry-After': '0' } }),
    )
    .mockResolvedValueOnce(page([work()], null, 0.001));
  const result = await createOpenAlexResearcherProvider(
    {},
    { fetch: request },
  ).searchAuthors(context(10, gate), { query: query() });
  expect(reserve.mock.calls).toEqual([['request'], ['retry']]);
  expect(settle.mock.calls).toEqual([
    [tickets[0], { outcome: 'failure' }],
    [tickets[1], { outcome: 'success', billedMicroUsd: 1000 }],
  ]);
  expect(result.usage).not.toHaveProperty('costUsd');
});

it('honors a refused central reservation before dispatch and preserves its own consumed accounting', async () => {
  const reserve = vi
    .fn()
    .mockReturnValueOnce({ id: 1, purpose: 'request', timeoutMs: 5000 })
    .mockReturnValue(null);
  const settle = vi.fn();
  const ctx = context(10, { reserve, settle, remaining: () => 1 });
  const request = vi.fn().mockResolvedValue(page([work()]));
  const provider = createOpenAlexResearcherProvider({}, { fetch: request });
  await provider.searchAuthors(ctx, { query: query() });
  await expect(provider.getAuthor(ctx, { authorId })).rejects.toMatchObject({
    code: 'BUDGET_EXHAUSTED',
  });
  expect(request).toHaveBeenCalledTimes(1);
  expect(ctx.budget.attempts).toHaveLength(1);
  expect(settle).toHaveBeenCalledTimes(1);
});

it('does not dispatch for a pre-cancelled context or elapsed run deadline', async () => {
  const request = vi.fn();
  const provider = createOpenAlexResearcherProvider({}, { fetch: request });
  const ctx = context();
  const controller = new AbortController();
  controller.abort();
  await expect(
    provider.searchAuthors(
      { ...ctx, signal: controller.signal },
      { query: query() },
    ),
  ).rejects.toMatchObject({ code: 'OPERATION_CANCELLED' });
  await expect(
    provider.searchAuthors(
      { ...ctx, deadlineAt: Date.now() - 1 },
      { query: query() },
    ),
  ).rejects.toMatchObject({ code: 'OPERATION_TIMEOUT' });
  expect(request).not.toHaveBeenCalled();
  expect(ctx.budget.attempts).toHaveLength(0);
});

it('clips requests to the remaining run deadline even when transport ignores cancellation', async () => {
  const request = vi.fn(() => new Promise<Response>(() => {}));
  const ctx = context();
  ctx.deadlineAt = Date.now() + 30;
  const started = performance.now();
  await expect(
    createOpenAlexResearcherProvider({}, { fetch: request }).searchAuthors(
      ctx,
      { query: query() },
    ),
  ).rejects.toMatchObject({ code: 'OPERATION_TIMEOUT' });
  expect(performance.now() - started).toBeLessThan(1000);
  expect(ctx.budget.attempts[0]!.timeoutMs).toBeLessThanOrEqual(30);
  expect(ctx.budget.attempts[0]!.outcome).toBe('failed');
});

it('uses the smallest central-ticket deadline and settles timed-out attempts', async () => {
  const settle = vi.fn();
  const gate = {
    reserve: () => ({ id: 1, purpose: 'request' as const, timeoutMs: 20 }),
    settle,
    remaining: () => 1,
  };
  const request = vi.fn(() => new Promise<Response>(() => {}));
  const ctx = context(10, gate);
  await expect(
    createOpenAlexResearcherProvider({}, { fetch: request }).searchAuthors(
      ctx,
      { query: query() },
    ),
  ).rejects.toMatchObject({ code: 'OPERATION_TIMEOUT' });
  expect(ctx.budget.attempts[0]!.timeoutMs).toBe(20);
  expect(settle).toHaveBeenCalledWith(expect.anything(), {
    outcome: 'failure',
  });
});

it('cancels stalled response bodies and reports the consumed attempt', async () => {
  const controller = new AbortController();
  const request = vi
    .fn()
    .mockResolvedValue(new Response(new ReadableStream({ start() {} })));
  const ctx = { ...context(), signal: controller.signal };
  const pending = createOpenAlexResearcherProvider(
    {},
    { fetch: request },
  ).searchAuthors(ctx, { query: query() });
  setTimeout(() => controller.abort(), 20);
  await expect(pending).rejects.toMatchObject({ code: 'OPERATION_CANCELLED' });
  expect(ctx.budget.attempts[0]!.outcome).toBe('cancelled');
});

it.each([
  () => new Response('{invalid'),
  () => Response.json({ results: [], meta: {} }),
  () => new Response('x'.repeat(2_000_001)),
  () => new Response(new Uint8Array([0xff, 0xff])),
])(
  'rejects malformed or oversized provider output while keeping the spent attempt',
  async (response) => {
    const request = vi.fn().mockResolvedValue(response());
    const ctx = context();
    await expect(
      createOpenAlexResearcherProvider({}, { fetch: request }).searchAuthors(
        ctx,
        { query: query() },
      ),
    ).rejects.toMatchObject({ code: 'OUTPUT_INVALID' });
    expect(ctx.budget.attempts).toHaveLength(1);
    expect(request).toHaveBeenCalledTimes(1);
  },
);

it('keeps bounded partial retrieval visible when a subsequent page fails', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(page([work()], 'next'))
    .mockResolvedValueOnce(new Response('', { status: 500 }));
  const result = await createOpenAlexResearcherProvider(
    { maxPages: 2, maxRetries: 0 },
    { fetch: request },
  ).searchAuthors(context(), { query: query(), limit: 2 });
  expect(result.researchers).toHaveLength(1);
  expect(result.retrieval).toEqual({
    status: 'partial',
    warnings: ['PROVIDER_UNAVAILABLE'],
  });
  expect(result.attempts.http).toBe(2);
});

it('marks the one-page ceiling and repeated provider cursors as incomplete retrieval', async () => {
  const request = vi.fn(async () => page([work()], 'same'));
  const result = await createOpenAlexResearcherProvider(
    {},
    { fetch: request },
  ).searchAuthors(context(), { query: query(), limit: 2 });
  expect(result.retrieval.warnings).toContain('PAGE_LIMIT');
  const repeated = await createOpenAlexResearcherProvider(
    { maxPages: 3 },
    { fetch: request },
  ).searchAuthors(context(), { query: query(), limit: 2 });
  expect(repeated.retrieval.warnings).toContain('OUTPUT_INVALID');
  expect(repeated.attempts.http).toBe(2);
});

it('respects Retry-After without shortening it or consuming an undispatched retry', async () => {
  const request = vi
    .fn()
    .mockResolvedValue(
      new Response('', { status: 429, headers: { 'Retry-After': '600' } }),
    );
  const ctx = context();
  await expect(
    createOpenAlexResearcherProvider({}, { fetch: request }).searchAuthors(
      ctx,
      { query: query() },
    ),
  ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  expect(ctx.budget.attempts).toHaveLength(1);
  expect(request).toHaveBeenCalledTimes(1);
});

it('never investigates a fourth distinct candidate, even after repeated requests for one candidate', async () => {
  const provider = createOfflineResearcherProvider(fixture());
  const ctx = context();
  const found = await provider.searchAuthors(ctx, { query: query() });
  for (const candidate of found.researchers.slice(0, 3))
    await provider.getAuthor(ctx, { authorId: candidate.id });
  await provider.getAuthor(ctx, { authorId });
  await expect(
    provider.getAuthor(ctx, { authorId: found.researchers[3]!.id }),
  ).rejects.toMatchObject({ code: 'BUDGET_EXHAUSTED' });
  expect(ctx.budget.attempts).toHaveLength(5);
});

it('never exposes more than ten distinct author discoveries across repeated searches', async () => {
  let n = 0;
  const request = vi.fn(async () =>
    page(
      Array.from({ length: 10 }, () =>
        work(`W${++n}`, `https://openalex.org/A${n}`),
      ),
    ),
  );
  const provider = createOpenAlexResearcherProvider({}, { fetch: request });
  const ctx = context();
  expect(
    (await provider.searchAuthors(ctx, { query: query() })).researchers,
  ).toHaveLength(10);
  expect(
    (await provider.searchAuthors(ctx, { query: query() })).researchers,
  ).toHaveLength(0);
  await expect(
    provider.getAuthor(ctx, { authorId: 'https://openalex.org/A11' }),
  ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
});

it('limits total distinct fetched works to five per candidate across repeated inspections', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(page([work()]))
    .mockResolvedValueOnce(Response.json(author()))
    .mockResolvedValueOnce(
      page(Array.from({ length: 5 }, (_, index) => work(`W${index + 1}`))),
    )
    .mockResolvedValueOnce(page([work('W6')]));
  const provider = createOpenAlexResearcherProvider({}, { fetch: request });
  const ctx = context();
  await provider.searchAuthors(ctx, { query: query() });
  await provider.getAuthor(ctx, { authorId });
  expect(
    (await provider.listAuthorWorks(ctx, { authorId, since, asOf })).works,
  ).toHaveLength(5);
  await expect(
    provider.listAuthorWorks(ctx, { authorId, since, asOf }),
  ).rejects.toMatchObject({ code: 'BUDGET_EXHAUSTED' });
});

it.each([
  { since: '2000-01-01', asOf },
  { since, asOf: '2026-10-20' },
  { since: '2026-10-22', asOf },
  { since: '2026-02-30', asOf },
])(
  'rejects an out-of-window/reset date without sending a request (%j)',
  async (dates) => {
    const request = vi.fn();
    await expect(
      createOpenAlexResearcherProvider({}, { fetch: request }).listAuthorWorks(
        context(),
        { authorId, ...dates },
      ),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(request).not.toHaveBeenCalled();
  },
);

it('does not use a future/out-of-window publication to corroborate an identity or prove recency', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(page([work()]))
    .mockResolvedValueOnce(Response.json(author()))
    .mockResolvedValueOnce(
      page([work('W999', authorId, { publication_date: '2099-01-01' })]),
    );
  const provider = createOpenAlexResearcherProvider({}, { fetch: request });
  const ctx = context();
  await provider.searchAuthors(ctx, { query: query() });
  await provider.getAuthor(ctx, { authorId });
  const result = await provider.listAuthorWorks(ctx, { authorId, since, asOf });
  expect(result.works).toEqual([]);
  expect(result.identity.status).toBe('unverified');
});

it('does not let callers erase consumed budget through the attempt snapshot', () => {
  const budget = new ResearcherBudget(1);
  budget.reserve(false, 0);
  const snapshot = budget.attempts;
  (snapshot as unknown[]).pop();
  expect(budget.remaining).toBe(0);
  expect(() => budget.reserve(false, 0)).toThrow('BUDGET_EXHAUSTED');
});

it('falls back for an unparseable HTTP-date Retry-After instead of reducing it to a 1ms retry', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      new Response('', {
        status: 429,
        headers: { 'Retry-After': 'Wed, 99 Xxx 2026 00:00:00 GMT' },
      }),
    )
    .mockResolvedValueOnce(page([work()]));
  await expect(
    createOpenAlexResearcherProvider(
      { maxRetryDelayMs: 0 },
      { fetch: request },
    ).searchAuthors(context(), { query: query() }),
  ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  expect(request).toHaveBeenCalledTimes(1);
});

it('keeps unrepresentable provider costs unknown without failing otherwise usable records', async () => {
  const request = vi
    .fn()
    .mockResolvedValue(page([work()], null, Number.MAX_VALUE));
  const result = await createOpenAlexResearcherProvider(
    {},
    { fetch: request },
  ).searchAuthors(context(), { query: query() });
  expect(result.usage).not.toHaveProperty('costUsd');
  expect(result.researchers).toHaveLength(1);
});
