import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { createOpenRouterModel } from '../../../src/models/openrouter.js';
import { createProjectSpendLedger } from '../../../src/models/project-spend.js';

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((path) => rm(path, { recursive: true, force: true })),
  );
});
async function ledger() {
  const directory = await mkdtemp(join(tmpdir(), 'rai-spend-review-'));
  directories.push(directory);
  const options = {
    path: join(directory, 'spend.json'),
    capUsd: 1,
    priorSpentUsd: 0,
  };
  return { options, spend: await createProjectSpendLedger(options) };
}
const selection = {
  model: 'example/model-v1',
  provider: 'example/endpoint',
  inputUsdPerMillionTokens: 1,
  outputUsdPerMillionTokens: 2,
  inputTokenCeiling: 100_000,
} as const;
const input = {
  tier: 'small',
  system: 'Synthetic fixture',
  messages: [{ role: 'user', content: 'Synthetic text' }],
  maxOutputTokens: 100,
} as const;

it('fails closed on unknown dispatched cost after reopening the ledger', async () => {
  const { options, spend } = await ledger();
  const id = (await spend.reserve(0.1002))!;
  await spend.markDispatched(id);
  const reopened = await createProjectSpendLedger(options);
  expect((await reopened.snapshot()).spentUsd).toBeNull();
  expect((await reopened.snapshot()).blocked).toBe(true);
  expect(await reopened.reserve(0.1002)).toBeNull();
  // A known cost reconciles the active call without permanently bricking it.
  await reopened.settle(id, 0.01);
  expect((await reopened.snapshot()).blocked).toBe(false);
  expect(await reopened.reserve(0.1002)).toBeTypeOf('string');
});

it('atomically permits one active dispatch among already reserved calls', async () => {
  const { options, spend } = await ledger();
  const other = await createProjectSpendLedger(options);
  const ids = [(await spend.reserve(0.1))!, (await other.reserve(0.1))!];
  const results = await Promise.allSettled([
    spend.markDispatched(ids[0]!),
    other.markDispatched(ids[1]!),
  ]);
  expect(
    results.filter((result) => result.status === 'fulfilled'),
  ).toHaveLength(1);
  const active = await spend.snapshot();
  expect(
    active.entries.filter((entry) => entry.state === 'dispatched'),
  ).toHaveLength(1);
  expect(active.committedUsd).toBe(0.2);
  expect(active.blocked).toBe(true);
  const winner = active.entries.find((entry) => entry.state === 'dispatched')!;
  const waiting = active.entries.find((entry) => entry.state === 'reserved')!;
  await spend.settle(winner.id, 0.01);
  await other.markDispatched(waiting.id);
  await other.settle(waiting.id, 0.02);
  expect(await spend.snapshot()).toMatchObject({
    blocked: false,
    spentUsd: 0.03,
    committedUsd: 0.03,
  });
});

it('invokes only one transport during a guarded adapter race and releases the refused call', async () => {
  const { spend } = await ledger();
  let count = 0;
  let allowReservations!: () => void;
  let signalStarted!: () => void;
  let signalReleased!: () => void;
  let finish!: (response: Response) => void;
  const bothReserved = new Promise<void>((resolve) => {
    allowReservations = resolve;
  });
  const started = new Promise<void>((resolve) => {
    signalStarted = resolve;
  });
  const released = new Promise<void>((resolve) => {
    signalReleased = resolve;
  });
  const answer = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const transport = vi.fn<typeof fetch>(async () => {
    signalStarted();
    return answer;
  });
  const adapter = createOpenRouterModel({
    configuration: {
      models: { small: selection, mid: selection, flagship: selection },
    },
    apiKey: 'FAKE',
    fetch: transport,
    ledger: {
      ...spend,
      reserve: async (usd) => {
        const id = await spend.reserve(usd);
        if (++count === 2) allowReservations();
        await bothReserved;
        return id;
      },
      releaseUndispatched: async (id) => {
        await spend.releaseUndispatched(id);
        signalReleased();
      },
    },
  });
  const results = Promise.all(
    [0, 1].map(() =>
      adapter.complete({ ...input, messages: [...input.messages] }),
    ),
  );
  await Promise.all([started, released]);
  expect(transport).toHaveBeenCalledTimes(1);
  expect(await spend.snapshot()).toMatchObject({
    blocked: true,
    committedUsd: 0.1002,
  });
  finish(
    Response.json({
      model: selection.model,
      choices: [
        {
          finish_reason: 'stop',
          message: { role: 'assistant', content: 'Fixture response' },
        },
      ],
      usage: {
        prompt_tokens: 10,
        completion_tokens: 5,
        total_tokens: 15,
        cost: 0.00002,
        is_byok: false,
      },
    }),
  );
  expect((await results).map((result) => result.status).sort()).toEqual([
    'completed',
    'unavailable',
  ]);
  expect(await spend.snapshot()).toMatchObject({
    blocked: false,
    spentUsd: 0.00002,
    committedUsd: 0.00002,
  });
});

it.each([false, true])(
  'retains only ambiguous state after marking throws (persisted=%s)',
  async (persisted) => {
    const { spend, options } = await ledger();
    const transport = vi.fn<typeof fetch>();
    const adapter = createOpenRouterModel({
      configuration: {
        models: { small: selection, mid: selection, flagship: selection },
      },
      apiKey: 'FAKE',
      fetch: transport,
      ledger: {
        ...spend,
        markDispatched: async (id) => {
          if (persisted) await spend.markDispatched(id);
          throw new Error('PRIVATE_SYNTHETIC_ERROR');
        },
      },
    });
    expect(
      await adapter.complete({ ...input, messages: [...input.messages] }),
    ).toEqual({ status: 'unavailable', reason: 'configuration' });
    expect(transport).not.toHaveBeenCalled();
    expect(await spend.snapshot()).toMatchObject(
      persisted
        ? { blocked: true, committedUsd: 0.1002, spentUsd: null }
        : { blocked: false, committedUsd: 0, spentUsd: 0 },
    );
    if (persisted)
      expect(
        await (await createProjectSpendLedger(options)).reserve(0.1),
      ).toBeNull();
  },
);

it('releases a call cancelled during marking when transport was never invoked', async () => {
  const { spend } = await ledger();
  const controller = new AbortController();
  const transport = vi.fn<typeof fetch>();
  const adapter = createOpenRouterModel({
    configuration: {
      models: { small: selection, mid: selection, flagship: selection },
    },
    apiKey: 'FAKE',
    fetch: transport,
    ledger: {
      ...spend,
      markDispatched: async (id) => {
        await spend.markDispatched(id);
        controller.abort();
      },
    },
  });
  expect(
    await adapter.complete({
      ...input,
      messages: [...input.messages],
      signal: controller.signal,
    }),
  ).toMatchObject({ reason: 'cancelled' });
  expect(transport).not.toHaveBeenCalled();
  expect(await spend.snapshot()).toMatchObject({
    blocked: false,
    committedUsd: 0,
    spentUsd: 0,
  });
});

it('excludes per-request billing outside the token-only reservation', async () => {
  const { spend } = await ledger();
  let body: Record<string, unknown> = {};
  const adapter = createOpenRouterModel({
    configuration: {
      models: { small: selection, mid: selection, flagship: selection },
    },
    apiKey: 'FAKE',
    ledger: spend,
    fetch: async (_url, init) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json({
        model: selection.model,
        choices: [
          {
            finish_reason: 'stop',
            message: { role: 'assistant', content: 'Fixture response' },
          },
        ],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 5,
          total_tokens: 15,
          cost: 0.00002,
          is_byok: false,
        },
      });
    },
  });
  await adapter.complete({ ...input, messages: [...input.messages] });
  expect(body).toMatchObject({ provider: { max_price: { request: 0 } } });
});
