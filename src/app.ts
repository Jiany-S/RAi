import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import type { Logger } from 'pino';
import { getHealth } from './health.js';
import type { ReadinessProbe } from './health.js';
import { correlationId } from './observability/context.js';

export interface AppDependencies {
  readonly logger: Logger;
  readonly readiness: ReadinessProbe;
}

export function createApp({ logger, readiness }: AppDependencies) {
  const app = Fastify({
    loggerInstance: logger,
    genReqId: () => randomUUID(),
    bodyLimit: 16_384,
    requestTimeout: 5000,
    forceCloseConnections: true,
  });

  app.addHook('onRequest', async (request, reply) => {
    const id = correlationId(request.headers['x-correlation-id']);
    request.log = request.log.child({ correlationId: id });
    reply.header('x-correlation-id', id);
  });

  app.setErrorHandler((error, request, reply) => {
    request.log.error({ event: 'request_error', errorCode: 'REQUEST_ERROR' });
    const candidate =
      error instanceof Error && 'statusCode' in error
        ? error.statusCode
        : undefined;
    const status =
      typeof candidate === 'number' && candidate >= 400 && candidate < 500
        ? candidate
        : 500;
    void reply.code(status).send({ status: 'error', code: 'REQUEST_ERROR' });
  });

  app.setNotFoundHandler((_request, reply) => {
    void reply.code(404).send({ status: 'error', code: 'NOT_FOUND' });
  });

  app.get(
    '/health',
    {
      schema: {
        response: {
          200: {
            type: 'object',
            required: ['status', 'service'],
            additionalProperties: false,
            properties: { status: { const: 'ok' }, service: { const: 'rai' } },
          },
        },
      },
    },
    async () => getHealth(),
  );

  app.get(
    '/ready',
    {
      schema: {
        response: {
          200: {
            type: 'object',
            required: ['status'],
            additionalProperties: false,
            properties: { status: { const: 'ready' } },
          },
          503: {
            type: 'object',
            required: ['status', 'code'],
            additionalProperties: false,
            properties: {
              status: { const: 'not_ready' },
              code: { const: 'DB_UNAVAILABLE' },
            },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        await readiness.check();
        return { status: 'ready' };
      } catch {
        request.log.warn({
          event: 'db_unavailable',
          errorCode: 'DB_UNAVAILABLE',
        });
        return reply
          .code(503)
          .send({ status: 'not_ready', code: 'DB_UNAVAILABLE' });
      }
    },
  );

  return app;
}
