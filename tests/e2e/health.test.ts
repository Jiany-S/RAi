import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createLogger } from '../../src/observability/logger.js';

describe('HTTP API', () => {
  let app: ReturnType<typeof createApp> | undefined;
  afterEach(async () => {
    await app?.close();
  });

  it('serves only liveness and readiness with correlation headers', async () => {
    app = createApp({
      logger: createLogger('silent'),
      readiness: { async check() {} },
    });
    const health = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-correlation-id': 'api-test' },
    });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({ status: 'ok', service: 'rai' });
    expect(health.headers['x-correlation-id']).toBe('api-test');
    const ready = await app.inject('/ready');
    expect(ready.statusCode).toBe(200);
    expect(ready.json()).toEqual({ status: 'ready' });
    expect((await app.inject('/papers')).statusCode).toBe(404);
  });

  it('replaces unsafe correlation IDs', async () => {
    app = createApp({
      logger: createLogger('silent'),
      readiness: { async check() {} },
    });
    const response = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-correlation-id': 'x'.repeat(65) },
    });
    expect(response.headers['x-correlation-id']).toMatch(/^[a-f0-9-]{36}$/);
  });
});
