import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Logger } from 'pino';
import type { Platform } from '../platform.js';
import type { Authenticator } from '../security/auth.js';
import type { IdentityService } from '../identity/service.js';
import { browserCredentials } from '../identity/http.js';
import type { RequestContext } from '../domain/context.js';
import { createRunContext } from '../observability/context.js';
import { ApplicationError } from '../domain/errors.js';
import type { WorkflowName } from '../workflows/contracts.js';

export function registerPlatformRoutes(
  app: FastifyInstance<Server, IncomingMessage, ServerResponse, Logger>,
  platform: Platform,
  auth: Authenticator,
  identity?: IdentityService,
) {
  app.register(async (scope) => {
    const contexts = new WeakMap<FastifyRequest, RequestContext>();
    scope.addHook('onRequest', async (request, reply) => {
      const actor = identity
        ? await identity.authenticate(
            browserCredentials(request, identity.sessionCookieName),
          )
        : auth.authenticate(request.headers.authorization);
      const controller = new AbortController();
      const abort = () => controller.abort();
      const cleanup = () => {
        request.raw.off('aborted', abort);
        reply.raw.off('close', disconnected);
        reply.raw.off('finish', cleanup);
      };
      const disconnected = () => {
        if (!reply.raw.writableFinished) abort();
        cleanup();
      };
      request.raw.once('aborted', abort);
      reply.raw.once('close', disconnected);
      reply.raw.once('finish', cleanup);
      const context = {
        ...createRunContext(reply.getHeader('x-correlation-id') as string),
        actor,
        transport: 'rest' as const,
        signal: controller.signal,
      };
      contexts.set(request, context);
      reply.header('x-run-id', context.runId);
    });
    function context(request: FastifyRequest) {
      const result = contexts.get(request);
      if (!result) throw new ApplicationError('UNAUTHORIZED');
      return result;
    }
    const limits = { bodyLimit: 524_288 };
    scope.post('/v1/projects', limits, async (request, reply) =>
      reply
        .code(201)
        .send(await platform.create(context(request), request.body)),
    );
    scope.get('/v1/projects', async (request) =>
      platform.list(context(request), request.query),
    );
    scope.get('/v1/projects/:projectId', async (request) =>
      platform.get(context(request), request.params),
    );
    scope.put('/v1/projects/:projectId', limits, async (request) =>
      platform.update(context(request), request.params, request.body),
    );
    const routes: [string, WorkflowName][] = [
      ['scout', 'scout'],
      ['radar', 'radar'],
      ['emails/import', 'importEmail'],
      ['drafts', 'draftReply'],
      ['drafts/:draftId/review', 'reviewDraft'],
    ];
    for (const [path, name] of routes) {
      scope.post('/v1/projects/:projectId/' + path, limits, async (request) => {
        if (
          !request.body ||
          typeof request.body !== 'object' ||
          Array.isArray(request.body)
        )
          throw new ApplicationError('INVALID_INPUT');
        // Route IDs are authoritative; conflicting body IDs are rejected.
        const params = request.params as Record<string, string>;
        const body = request.body as Record<string, unknown>;
        for (const key of Object.keys(params))
          if (key in body) throw new ApplicationError('INVALID_INPUT');
        return platform.run(context(request), name, { ...body, ...params });
      });
    }
    scope.get('/v1/projects/:projectId/scout/runs/:runId', async (request) =>
      platform.scoutGet(context(request), request.params),
    );
    scope.delete('/v1/projects/:projectId/scout/runs/:runId', async (request) =>
      platform.scoutDelete(context(request), request.params),
    );
    for (const [path, action] of [
      ['presentations', platform.scoutPresent],
      ['feedback', platform.scoutFeedback],
    ] as const) {
      scope.post(
        '/v1/projects/:projectId/scout/runs/:runId/' + path,
        async (request) => {
          if (
            !request.body ||
            typeof request.body !== 'object' ||
            Array.isArray(request.body)
          )
            throw new ApplicationError('INVALID_INPUT');
          const body = request.body as Record<string, unknown>,
            params = request.params as Record<string, string>;
          if (Object.keys(params).some((k) => k in body))
            throw new ApplicationError('INVALID_INPUT');
          return action(context(request), { ...body, ...params });
        },
      );
    }
  });
}
