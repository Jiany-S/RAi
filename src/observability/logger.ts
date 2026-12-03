import { pino } from 'pino';
import type { DestinationStream, Logger } from 'pino';
import { z } from 'zod';
import type { Config } from '../security/config.js';
import { errorStatus } from '../domain/errors.js';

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
  operation: z
    .enum([
      'project_create',
      'project_get',
      'project_list',
      'project_update',
      'radar',
      'importEmail',
      'draftReply',
      'reviewDraft',
    ])
    .optional(),
  kind: z.enum(['model', 'tool', 'workflow', 'job']).optional(),
  provider: z
    .enum([
      'openalex',
      'pretrained',
      'offline_fixture',
      'offline_template',
      'deterministic_eml',
      'internal_review',
    ])
    .optional(),
  modelHash: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  sourceHashes: z
    .array(z.string().regex(/^[a-f0-9]{64}$/))
    .max(2500)
    .optional(),
  inputTokens: z.number().int().nonnegative().optional(),
  outputTokens: z.number().int().nonnegative().optional(),
  costUsd: z.number().nonnegative().optional(),
  outcome: z.enum(['success', 'failure', 'degraded']).optional(),
  mcpHttpMethod: z.literal('POST').optional(),
  mcpMediaType: z
    .enum(['json', 'plain', 'octet', 'form', 'missing', 'other'])
    .optional(),
  errorCode: z
    .enum([
      'DB_UNAVAILABLE',
      'JOB_ERROR',
      'REQUEST_ERROR',
      'MCP_BAD_REQUEST',
      'MCP_NOT_ACCEPTABLE',
      'MCP_BODY_TOO_LARGE',
      'MCP_UNSUPPORTED_MEDIA_TYPE',
      'STARTUP_FAILED',
      'SHUTDOWN_FAILED',
      'SHUTDOWN_TIMEOUT',
      ...Object.keys(errorStatus),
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
