import type {
  FastifyInstance,
  FastifyBaseLogger,
  FastifyTypeProvider,
} from 'fastify';
import type { Server, IncomingMessage, ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { Platform } from '../platform.js';
import type { IdentityService } from '../identity/service.js';
import { browserCredentials } from '../identity/http.js';
import { createMcpServer } from './server.js';
import { McpAuthorizationError } from './oauth.js';
import type { McpAuthorization, McpScope } from './oauth.js';
import { ApplicationError } from '../domain/errors.js';
import { z } from 'zod';

const object = (input: unknown): input is Record<string, unknown> =>
  typeof input === 'object' && input !== null && !Array.isArray(input);
const reads = new Set([
  'rai_project_get',
  'rai_project_list',
  'rai_scout_get',
  'rai_research_radar',
]);
const scopeFor = (body: unknown): McpScope =>
  object(body) &&
  body.method === 'tools/call' &&
  object(body.params) &&
  !reads.has(String(body.params.name)) &&
  body.params.name !== 'rai_health'
    ? 'rai:write'
    : 'rai:read';
const anonymous = (body: unknown) =>
  object(body) &&
  typeof body.method === 'string' &&
  (['initialize', 'notifications/initialized', 'ping', 'tools/list'].includes(
    body.method,
  ) ||
    (body.method === 'tools/call' &&
      object(body.params) &&
      body.params.name === 'rai_health'));

export function registerRemoteMcpRoutes<
  L extends FastifyBaseLogger,
  T extends FastifyTypeProvider,
>(
  app: FastifyInstance<Server, IncomingMessage, ServerResponse, L, T>,
  options: {
    authorization: McpAuthorization;
    identity: IdentityService;
    platform: Platform;
    origin: string;
  },
) {
  const { authorization, identity, platform, origin } = options;
  const metadata = async (
    _request: unknown,
    reply: { header: (name: string, value: string) => unknown },
  ) => {
    reply.header('cache-control', 'public, max-age=300');
    reply.header('access-control-allow-origin', '*');
    return authorization.metadata;
  };
  app.get('/.well-known/oauth-protected-resource', metadata);
  app.get('/.well-known/oauth-protected-resource/mcp', metadata);
  app.get('/mcp-info', async () => ({
    service: 'RAi',
    transport: 'Streamable HTTP',
    resource: authorization.resource,
    issuer: authorization.issuer,
    scopes: ['rai:read', 'rai:write'],
    browserOnboarding: origin + '/auth/login',
    authorizations: origin + '/auth/mcp-authorizations',
    notes:
      'Sign in through the browser first. Credentials use Authorization headers. Email sending is unavailable.',
  }));
  app.get('/auth/mcp-authorizations', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const actor = await identity.authenticate(
      browserCredentials(request, identity.sessionCookieName),
    );
    return { authorizations: await authorization.store.list(actor) };
  });
  app.post('/auth/mcp-authorizations/:clientId', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const actor = await identity.authenticate(
      browserCredentials(request, identity.sessionCookieName),
    );
    const { clientId } = z
      .strictObject({ clientId: z.string().min(1).max(512) })
      .parse(request.params);
    const { enabled } = z
      .strictObject({ enabled: z.boolean() })
      .parse(request.body);
    if (!authorization.clientIds.includes(clientId))
      throw new ApplicationError('INVALID_INPUT');
    await authorization.store.setEnabled(actor, clientId, enabled);
    return { enabled, requiresNewAuthorization: enabled };
  });
  app.route({
    method: ['GET', 'DELETE'],
    url: '/mcp',
    handler: async (_request, reply) =>
      reply
        .header('allow', 'POST')
        .code(405)
        .send({ code: 'METHOD_NOT_ALLOWED' }),
  });
  let active = 0;
  const rates = new Map<string, { until: number; count: number }>();
  app.post('/mcp', { bodyLimit: 16384 }, async (request, reply) => {
    reply
      .header('cache-control', 'no-store')
      .header('referrer-policy', 'no-referrer');
    if (
      request.headers.host !== new URL(origin).host ||
      (request.headers.origin !== undefined &&
        ![origin, 'https://chatgpt.com'].includes(request.headers.origin)) ||
      Object.keys(request.query as object).length ||
      request.headers['mcp-session-id']
    )
      return reply.code(403).send({ code: 'FORBIDDEN' });
    try {
      if (
        request.headers.authorization !== undefined ||
        !anonymous(request.body)
      ) {
        const actor = await authorization.authenticate(
          request.headers.authorization,
          scopeFor(request.body),
        );
        const time = Date.now();
        for (const [key, rate] of rates)
          if (rate.until <= time) rates.delete(key);
        const rate = rates.get(actor.subject) ?? {
          until: time + 60_000,
          count: 0,
        };
        if (rates.size >= 1000 && !rates.has(actor.subject))
          return reply.code(503).send({ code: 'CAPACITY_LIMIT' });
        rates.set(actor.subject, rate);
        if (++rate.count > 60)
          return reply
            .header('retry-after', '60')
            .code(429)
            .send({ code: 'RATE_LIMITED' });
      }
    } catch (error) {
      if (error instanceof McpAuthorizationError)
        return reply
          .header('www-authenticate', error.challenge)
          .code(error.status)
          .send({ code: error.message });
      throw error;
    }
    if (active >= 32) return reply.code(503).send({ code: 'CAPACITY_LIMIT' });
    active++;
    const controller = new AbortController();
    const server = createMcpServer({
      platform,
      signal: controller.signal,
      authorize: (scope) =>
        authorization.authenticate(request.headers.authorization, scope),
    });
    // Both the MCP server and transport are new per request. No actor/session is shared across clients.
    const transport = new StreamableHTTPServerTransport({
      maxRequestBodySize: 16384,
    });
    const send = transport.send.bind(transport);
    const wire: Transport = {
      start: () => transport.start(),
      close: () => transport.close(),
      send: async (message, sendOptions) => {
        // SDK v1 emits extension metadata under _meta. Expose the same scopes at the
        // descriptor top level for current ChatGPT clients, preserving the SDK schemas.
        if (
          'result' in message &&
          object(message.result) &&
          Array.isArray(message.result.tools)
        ) {
          const tools = message.result.tools.map((tool: unknown) =>
            object(tool) && object(tool._meta)
              ? { ...tool, securitySchemes: tool._meta.securitySchemes }
              : tool,
          );
          return send(
            { ...message, result: { ...message.result, tools } },
            sendOptions,
          );
        }
        return send(message, sendOptions);
      },
    };
    for (const name of ['onmessage', 'onclose', 'onerror'] as const)
      Object.defineProperty(wire, name, {
        get: () => transport[name],
        set: (value: unknown) => {
          Reflect.set(transport, name, value);
        },
      });
    let cleaned = false;
    const clean = () => {
      if (cleaned) return;
      cleaned = true;
      active--;
      clearTimeout(deadline);
      controller.abort();
      void server.close().catch(() => {});
    };
    const deadline = setTimeout(() => {
      controller.abort();
      if (!reply.raw.headersSent)
        reply.raw
          .writeHead(504, { 'content-type': 'application/json' })
          .end('{"code":"OPERATION_TIMEOUT"}');
      else reply.raw.end();
      clean();
    }, 30_000);
    request.raw.once('aborted', clean);
    reply.raw.once('close', clean);
    for (const [name, value] of Object.entries(reply.getHeaders()))
      if (value !== undefined) reply.raw.setHeader(name, value);
    reply.hijack();
    try {
      await server.connect(wire);
      await transport.handleRequest(request.raw, reply.raw, request.body);
    } catch {
      request.log.error({ event: 'request_error', errorCode: 'REQUEST_ERROR' });
      if (!reply.raw.headersSent)
        reply.raw
          .writeHead(500, { 'content-type': 'application/json' })
          .end('{"code":"REQUEST_ERROR"}');
      else reply.raw.end();
    } finally {
      clean();
      request.raw.removeListener('aborted', clean);
    }
  });
}
