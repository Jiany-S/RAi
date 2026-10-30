import type { FastifyInstance } from 'fastify';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Logger } from 'pino';
import type { ConnectionService } from './service.js';
import type { IdentityService } from '../identity/service.js';
import { browserCredentials } from '../identity/http.js';
import { providerSchema } from './contracts.js';
import { z } from 'zod';

/** Browser-only administration; there is deliberately no MCP credential/connection API. */
export function registerConnectionRoutes(
  app: FastifyInstance<Server, IncomingMessage, ServerResponse, Logger>,
  identity: IdentityService,
  connections: ConnectionService,
  origin: string,
  workspace = false,
) {
  app.register(async (scope) => {
    scope.addHook('onRequest', async (_request, reply) => {
      reply
        .header('cache-control', 'no-store')
        .header('referrer-policy', 'no-referrer');
    });
    scope.get('/v1/connections', async (request) => {
      const actor = await identity.authenticate(
        browserCredentials(request, identity.sessionCookieName),
      );
      const query = z
        .strictObject({ after: z.uuid().optional() })
        .parse(request.query);
      return { connections: await connections.list(actor, query.after) };
    });
    scope.post('/v1/connections', async (request) => {
      const input = browserCredentials(request, identity.sessionCookieName),
        actor = await identity.authenticate(input);
      return connections.begin(actor, input.session as string, request.body);
    });
    scope.get('/v1/connections/callback/:provider', async (request, reply) => {
      const input = browserCredentials(request, identity.sessionCookieName),
        actor = await identity.authenticate(input);
      const params = z
        .strictObject({ provider: providerSchema })
        .parse(request.params);
      const result = await connections.complete(
        actor,
        input.session as string,
        params.provider,
        new URL(request.raw.url!, origin),
      );
      return workspace ? reply.redirect('/workspace') : result;
    });
    scope.get('/v1/connections/:id', async (request) => {
      const actor = await identity.authenticate(
        browserCredentials(request, identity.sessionCookieName),
      );
      return connections.get(
        actor,
        z.strictObject({ id: z.uuid() }).parse(request.params).id,
      );
    });
    scope.post('/v1/connections/:id/disconnect', async (request) => {
      const actor = await identity.authenticate(
        browserCredentials(request, identity.sessionCookieName),
      );
      return connections.disconnect(
        actor,
        z.strictObject({ id: z.uuid() }).parse(request.params).id,
      );
    });
    scope.delete('/v1/connections/:id', async (request) => {
      const actor = await identity.authenticate(
        browserCredentials(request, identity.sessionCookieName),
      );
      return connections.remove(
        actor,
        z.strictObject({ id: z.uuid() }).parse(request.params).id,
      );
    });
  });
}
