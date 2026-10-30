import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import type { Logger } from 'pino';
import { getHealth } from './health.js';
import type { ReadinessProbe } from './health.js';
import { correlationId } from './observability/context.js';
import { ApplicationError, errorStatus } from './domain/errors.js';
import type { Platform } from './platform.js';
import type { Authenticator } from './security/auth.js';
import { registerPlatformRoutes } from './http/routes.js';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import type { IdentityService } from './identity/service.js';
import { registerIdentityRoutes } from './identity/http.js';
import type { ConnectionService } from './connections/service.js';
import { registerConnectionRoutes } from './connections/http.js';
import type { McpAuthorization } from './mcp/oauth.js';
import type { WorkspaceBackend } from './workspace/backend.js';
import { registerWorkspaceRoutes } from './workspace/routes.js';
import { registerSourceRoutes } from './documents/http.js';
import type { composeConnected } from './connected.js';

export interface AppDependencies {
  readonly logger: Logger;
  readonly readiness: ReadinessProbe;
  readonly platform?: Platform;
  readonly authenticator?: Authenticator;
  readonly workspace?: WorkspaceBackend | undefined;
  readonly sources?:
    (ReturnType<typeof composeConnected> & { enabled: boolean }) | undefined;
  readonly hosted?:
    | {
        identity: IdentityService;
        origin: string;
        connections?: ConnectionService;
        mcp?: McpAuthorization | undefined;
        trustProxyHops?: number;
        localDevelopment?: boolean;
      }
    | undefined;
}

export function createApp({
  logger,
  readiness,
  platform,
  authenticator,
  hosted,
  workspace,
  sources,
}: AppDependencies) {
  const app = Fastify({
    loggerInstance: logger,
    genReqId: () => randomUUID(),
    bodyLimit: 16_384,
    requestTimeout: 5000,
    forceCloseConnections: true,
    trustProxy: (_address, hop) => hop < (hosted?.trustProxyHops ?? 0),
  });

  app.addHook('onRequest', async (request, reply) => {
    const id = correlationId(request.headers['x-correlation-id']);
    request.log = request.log.child({ correlationId: id });
    reply.header('x-correlation-id', id);
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      request.log.warn({ event: 'request_error', errorCode: 'INVALID_INPUT' });
      void reply.code(400).send({ status: 'error', code: 'INVALID_INPUT' });
      return;
    }
    if (error instanceof ApplicationError) {
      request.log.warn({ event: 'request_error', errorCode: error.code });
      if (error.code === 'UNAUTHORIZED')
        reply.header('www-authenticate', 'Bearer');
      void reply
        .code(errorStatus[error.code])
        .send({ status: 'error', code: error.code });
      return;
    }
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

  if (hosted) {
    app.register(cookie);
    app.register(rateLimit, { global: true, max: 120, timeWindow: '1 minute' });
    registerIdentityRoutes(
      app,
      hosted.identity,
      hosted.origin,
      Boolean(workspace),
    );
    if (workspace)
      registerWorkspaceRoutes(
        app,
        workspace,
        hosted.origin,
        undefined,
        hosted.localDevelopment,
      );
    if (sources && hosted.connections)
      registerSourceRoutes(app, {
        ...sources,
        identity: hosted.identity,
        connections: hosted.connections,
      });
    if (hosted.mcp && platform) {
      const authorization = hosted.mcp;
      app.register(async (scope) => {
        const { registerRemoteMcpRoutes } = await import('./mcp/http.js');
        registerRemoteMcpRoutes(scope, {
          authorization,
          identity: hosted.identity,
          platform,
          origin: hosted.origin,
        });
      });
    }
    if (hosted.connections)
      registerConnectionRoutes(
        app,
        hosted.identity,
        hosted.connections,
        hosted.origin,
        Boolean(workspace),
      );
  }
  if (platform && authenticator)
    registerPlatformRoutes(app, platform, authenticator, hosted?.identity);
  return app;
}
