import { pino } from 'pino';
import type { DestinationStream, Logger } from 'pino';
import { z } from 'zod';
import type { Config } from '../security/config.js';

const safeLogSchema = z.object({
  event: z.enum([
    'startup',
    'shutdown',
    'db_unavailable',
    'operation',
    'job_error',
    'request_error',
  ]),
  service: z.literal('rai').default('rai'),
  runId: z.uuid().optional(),
  correlationId: z
    .string()
    .regex(/^[A-Za-z0-9._-]{1,64}$/)
    .optional(),
  durationMs: z.number().nonnegative().optional(),
  retries: z.number().int().nonnegative().optional(),
  inputTokens: z.number().int().nonnegative().optional(),
  outputTokens: z.number().int().nonnegative().optional(),
  costUsd: z.number().nonnegative().optional(),
  outcome: z.enum(['success', 'failure', 'degraded']).optional(),
  errorCode: z
    .enum([
      'DB_UNAVAILABLE',
      'JOB_ERROR',
      'REQUEST_ERROR',
      'STARTUP_FAILED',
      'SHUTDOWN_FAILED',
      'SHUTDOWN_TIMEOUT',
    ])
    .optional(),
});

/** Allowlist output rather than attempting to redact arbitrary strings. */
export function sanitizeLogFields(input: unknown): Record<string, unknown> {
  const parsed = safeLogSchema.safeParse(input);
  return parsed.success
    ? parsed.data
    : { event: 'request_error', service: 'rai', errorCode: 'REQUEST_ERROR' };
}

export function createLogger(
  level: Config['LOG_LEVEL'],
  destination?: DestinationStream,
): Logger {
  const options = {
    level,
    base: { service: 'rai' },
    redact: {
      paths: [
        'password',
        'secret',
        'token',
        'accessToken',
        'refreshToken',
        'apiKey',
        'DATABASE_URL',
        'authorization',
        'req.headers',
        '*.password',
        '*.token',
        '*.secret',
        '*.apiKey',
      ],
      censor: '[REDACTED]',
    },
    serializers: {
      // Error messages/stacks often contain connection strings or upstream data.
      err: () => ({ code: 'UNEXPECTED_ERROR' }),
      req: (request: { id: string; method: string }) => ({
        id: request.id,
        method: request.method,
      }),
      res: (response: { statusCode: number }) => ({
        statusCode: response.statusCode,
      }),
    },
  };
  return destination ? pino(options, destination) : pino(options);
}
