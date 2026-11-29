import type { FastifyInstance } from 'fastify';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { Actor } from '../domain/context.js';
import type { McpAuthorization, McpScope } from '../mcp/oauth.js';
import { McpAuthorizationError } from '../mcp/authorization-error.js';

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const reads = new Set([
  'rai_profile',
  'rai_project_list',
  'rai_project_get',
  'rai_project_read_text',
  'rai_project_import_status',
  'rai_project_review_report',
  'rai_project_review_export',
]);
const anonymous = (body: unknown) =>
  object(body) &&
  typeof body.method === 'string' &&
  ['initialize', 'notifications/initialized', 'ping', 'tools/list'].includes(
    body.method,
  );
const scopeFor = (body: unknown): McpScope =>
  object(body) &&
  body.method === 'tools/call' &&
  object(body.params) &&
  !reads.has(String(body.params.name))
    ? 'rai:write'
    : 'rai:read';

/** A new stateless transport/server for each request; no shared actor or model inference. */
export function registerCitationProjectMcp(
  app: FastifyInstance,
  options: {
    origin: string;
    authorization: McpAuthorization;
    createServer: (
      authorize: (scope: McpScope) => Promise<Actor>,
      signal: AbortSignal,
    ) => McpServer;
  },
) {
  app.register(async (scope) => {
    // Some host discovery requests send JSON with a non-JSON media type. Parse only
    // in this MCP scope; browser/import routes keep their original content-type policy.
    const parseDiscovery = (
      _request: unknown,
      body: string | Buffer,
      done: (error: Error | null, value?: unknown) => void,
    ) => {
      try {
        done(null, JSON.parse(body.toString()));
      } catch {
        done(Object.assign(new Error('INVALID_JSON'), { statusCode: 400 }));
      }
    };
    scope.removeContentTypeParser('text/plain');
    scope.addContentTypeParser(
      'text/plain',
      { parseAs: 'string' },
      parseDiscovery,
    );
    scope.addContentTypeParser('*', { parseAs: 'string' }, parseDiscovery);
    registerMcpRoutes(scope, options);
  });
}
function registerMcpRoutes(
  app: FastifyInstance,
  options: {
    origin: string;
    authorization: McpAuthorization;
    createServer: (
      authorize: (scope: McpScope) => Promise<Actor>,
      signal: AbortSignal,
    ) => McpServer;
  },
) {
  const { origin, authorization } = options;
  // Categorize invalid discovery headers without recording headers, URLs or credentials.
  app.addHook('onResponse', async (request, reply) => {
    if (reply.statusCode !== 415) return;
    if (request.method !== 'POST' || request.url.split('?')[0] !== '/mcp')
      return;
    const raw = request.headers['content-type'];
    const types = raw
      ?.split(',')
      .map((part) => part.split(';')[0]?.trim().toLowerCase());
    const kind = !raw
      ? 'missing'
      : types?.length === 1 && types[0] === 'application/json'
        ? 'json'
        : types &&
            types.length > 1 &&
            types.every((type) => type === 'application/json')
          ? 'duplicate-json'
          : 'other';
    if (kind !== 'json')
      request.log.warn({
        event: 'request_error',
        errorCode: 'REQUEST_ERROR',
        mcpMediaType: kind,
      });
  });
  const metadata = async (
    _request: unknown,
    reply: { header(name: string, value: string): unknown },
  ) => {
    reply.header('cache-control', 'public, max-age=300');
    reply.header('access-control-allow-origin', '*');
    return authorization.metadata;
  };
  app.get('/.well-known/oauth-protected-resource', metadata);
  app.get('/.well-known/oauth-protected-resource/mcp', metadata);
  app.get('/mcp-info', async () => ({
    service: 'RAi citation projects',
    transport: 'Streamable HTTP',
    resource: authorization.resource,
    issuer: authorization.issuer,
    scopes: ['rai:read', 'rai:write'],
    onboarding: origin + '/auth/login',
  }));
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
  const actorRates = new Map<string, { until: number; count: number }>();
  app.post('/mcp', { bodyLimit: 32768 }, async (request, reply) => {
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
    const discovery = anonymous(request.body);
    const type = request.headers['content-type']
      ?.split(';')[0]
      ?.trim()
      .toLowerCase();
    if (!discovery && type !== 'application/json')
      return reply.code(415).send({ code: 'MCP_JSON_REQUIRED' });
    if (discovery) {
      // Canonicalize only already-public discovery. Never normalize a tools/call or
      // mixed batch; authenticated calls still undergo the SDK's original MIME checks.
      request.raw.headers['content-type'] = 'application/json';
      const headers: string[] = [];
      for (let i = 0; i < request.raw.rawHeaders.length; i += 2) {
        if (request.raw.rawHeaders[i]!.toLowerCase() !== 'content-type')
          headers.push(
            request.raw.rawHeaders[i]!,
            request.raw.rawHeaders[i + 1]!,
          );
      }
      headers.push('content-type', 'application/json');
      request.raw.rawHeaders = headers;
    }
    try {
      if (
        request.headers.authorization !== undefined ||
        !anonymous(request.body)
      ) {
        const actor = await authorization.authenticate(
          request.headers.authorization,
          scopeFor(request.body),
        );
        const now = Date.now();
        for (const [key, value] of actorRates)
          if (value.until <= now) actorRates.delete(key);
        if (!actorRates.has(actor.subject) && actorRates.size >= 1000)
          return reply.code(503).send({ code: 'CAPACITY_LIMIT' });
        const rate = actorRates.get(actor.subject) ?? {
          until: now + 60000,
          count: 0,
        };
        actorRates.set(actor.subject, rate);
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
    if (active >= 16) return reply.code(503).send({ code: 'CAPACITY_LIMIT' });
    active++;
    const controller = new AbortController();
    const server = options.createServer(
      (scope) =>
        authorization.authenticate(request.headers.authorization, scope),
      controller.signal,
    );
    const transport = new StreamableHTTPServerTransport({
      maxRequestBodySize: 32768,
      enableJsonResponse: true,
    });
    const send = transport.send.bind(transport);
    // SDK1 extension fields are under _meta; ChatGPT also reads securitySchemes at the top level.
    const wire: Transport = {
      start: () => transport.start(),
      close: () => transport.close(),
      send: async (message, sendOptions) => {
        if (
          'result' in message &&
          object(message.result) &&
          Array.isArray(message.result.tools)
        ) {
          const tools = message.result.tools.map((tool: unknown) =>
            object(tool) &&
            object(tool._meta) &&
            Array.isArray(tool._meta.securitySchemes)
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
      if (!reply.raw.headersSent)
        reply.raw
          .writeHead(504, { 'content-type': 'application/json' })
          .end('{"code":"OPERATION_TIMEOUT"}');
      else reply.raw.end();
      clean();
    }, 30000);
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
