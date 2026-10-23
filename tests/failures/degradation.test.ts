import { expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createLogger } from '../../src/observability/logger.js';
import { createRunContext } from '../../src/observability/context.js';
import { evaluate } from '../../evals/runners/evaluate.js';
import { syntheticParity } from '../../evals/baselines/synthetic.js';
import { smokeCases } from '../../evals/fixtures/smoke.js';

it('keeps liveness available when PostgreSQL readiness fails without exposing errors', async () => {
  const app = createApp({
    logger: createLogger('silent'),
    readiness: {
      async check() {
        throw new Error('postgresql://user:synthetic-secret@host/db');
      },
    },
  });
  try {
    const ready = await app.inject('/ready');
    expect(ready.statusCode).toBe(503);
    expect(ready.json()).toEqual({
      status: 'not_ready',
      code: 'DB_UNAVAILABLE',
    });
    expect(ready.body).not.toContain('synthetic-secret');
    expect((await app.inject('/health')).statusCode).toBe(200);
  } finally {
    await app.close();
  }
});

it('records cancelled decisions as failures with sanitized error codes', async () => {
  const controller = new AbortController();
  controller.abort(new Error('synthetic-secret'));
  const results = await evaluate(
    syntheticParity,
    smokeCases,
    { ...createRunContext(), signal: controller.signal },
    (actual, expected) => actual === expected,
  );
  expect(results).toHaveLength(4);
  expect(
    results.every(
      (result) =>
        !result.passed &&
        result.errorCode === 'OPERATION_CANCELLED' &&
        result.terminalState === 'cancelled',
    ),
  ).toBe(true);
  expect(JSON.stringify(results)).not.toContain('synthetic-secret');
});
