import { createApp } from '../../src/app.js';
import { expect, it } from 'vitest';
import {
  createLogger,
  sanitizeLogFields,
} from '../../src/observability/logger.js';
import { ConfigurationError, loadConfig } from '../../src/security/config.js';

it('allowlists log/output fields and removes secrets at any unknown depth', () => {
  const secret = 'synthetic-secret-do-not-log';
  const output = sanitizeLogFields({
    event: 'operation',
    outcome: 'success',
    durationMs: 12,
    password: secret,
    apiKey: secret,
    arbitrary: { nested: { OAuth: secret } },
    externalText: secret,
    DATABASE_URL: `postgresql://rai:${secret}@localhost/rai`,
  });
  expect(output).toEqual({
    event: 'operation',
    service: 'rai',
    outcome: 'success',
    durationMs: 12,
  });
  expect(JSON.stringify(output)).not.toContain(secret);
  expect(JSON.stringify(sanitizeLogFields({ event: secret }))).not.toContain(
    secret,
  );
  expect(
    sanitizeLogFields({
      event: 'request_error',
      mcpMediaType: 'duplicate-json',
      headers: { authorization: secret },
    }),
  ).toEqual({
    event: 'request_error',
    service: 'rai',
    mcpMediaType: 'duplicate-json',
  });
  expect(
    JSON.stringify(
      sanitizeLogFields({ event: 'request_error', mcpMediaType: secret }),
    ),
  ).not.toContain(secret);
});

it('redacts credential keys and omits raw request/exception data from Pino', () => {
  const secret = 'synthetic-secret-do-not-log';
  const lines: string[] = [];
  const logger = createLogger('info', {
    write(line: string) {
      lines.push(line);
    },
  });
  logger.info(
    {
      token: secret,
      nested: { password: secret },
      req: {
        id: 'safe-id',
        method: 'GET',
        url: `/health?token=${secret}`,
        headers: { authorization: secret },
      },
      err: new Error(`connection failed: ${secret}`),
    },
    'Safe static message',
  );
  expect(lines.join('')).not.toContain(secret);
  expect(lines.join('')).toContain('[REDACTED]');
});

it('configuration errors identify fields without logging input values', () => {
  const secret = 'synthetic-secret-do-not-log';
  try {
    loadConfig({
      DATABASE_URL: `https://rai:${secret}@localhost/rai`,
      LOG_LEVEL: secret,
    });
    throw new Error('Expected configuration rejection');
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(ConfigurationError);
    expect(String(error)).not.toContain(secret);
    if (error instanceof ConfigurationError)
      expect(error.fields).toContain('DATABASE_URL');
  }
});

it('does not echo or log credential-bearing URLs/headers on missing routes', async () => {
  const secret = 'synthetic-secret-do-not-log';
  const lines: string[] = [];
  const app = createApp({
    logger: createLogger('info', {
      write(line: string) {
        lines.push(line);
      },
    }),
    readiness: { async check() {} },
  });
  try {
    const response = await app.inject({
      method: 'GET',
      url: `/missing?api_key=${secret}`,
      headers: { authorization: `Bearer ${secret}` },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ status: 'error', code: 'NOT_FOUND' });
    expect(response.body).not.toContain(secret);
    expect(lines.join('')).not.toContain(secret);
  } finally {
    await app.close();
  }
});
