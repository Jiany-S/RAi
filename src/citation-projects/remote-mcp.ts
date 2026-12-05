import type {
  FastifyInstance,
  RouteHandlerMethod,
  RouteShorthandOptions,
} from 'fastify';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  InitializedNotificationSchema,
  InitializeRequestSchema,
  JSONRPCNotificationSchema,
  JSONRPCRequestSchema,
  ListToolsRequestSchema,
  PingRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type { Actor } from '../domain/context.js';
import type { McpAuthorization, McpScope } from '../mcp/oauth.js';
import { McpAuthorizationError } from '../mcp/authorization-error.js';
import { sanitizeLogFields } from '../observability/logger.js';
import type { UsageMetrics } from '../observability/usage-metrics.js';
import { usageToolName } from '../observability/usage-metrics.js';
import { isPublicReviewResourceRequest } from '../chatgpt-review/ui-resource.js';
import { chatAssessmentSizeRecovery } from '../chatgpt-review/workflow-contracts.js';

const mcpRequestErrors = new Map([
  [400, 'MCP_BAD_REQUEST'],
  [406, 'MCP_NOT_ACCEPTABLE'],
  [413, 'MCP_BODY_TOO_LARGE'],
  [415, 'MCP_UNSUPPORTED_MEDIA_TYPE'],
]);
function mediaTypeClass(value: string | undefined) {
  switch (value?.split(';', 1)[0]?.trim().toLowerCase()) {
    case 'application/json':
      return 'json';
    case 'text/plain':
      return 'plain';
    case 'application/octet-stream':
      return 'octet';
    case 'application/x-www-form-urlencoded':
    case 'multipart/form-data':
      return 'form';
    case '':
    case undefined:
      return 'missing';
    default:
      return 'other';
  }
}

// Adaptive assessments include per-unit claim/reason text in addition to passages.
// Keep one aggregate cap shared by Fastify and the MCP SDK.
const mcpBodyLimit = 256 * 1024;
const mcpDiscoveryBodyLimit = 32 * 1024;
const discoveryRequests = [
  InitializeRequestSchema,
  ListToolsRequestSchema,
  PingRequestSchema,
];
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function decodeDiscoveryBody(bytes: unknown, publicReviewUi = false) {
  if (!Buffer.isBuffer(bytes)) return undefined;
  try {
    const body: unknown = JSON.parse(utf8.decode(bytes));
    if (
      (JSONRPCRequestSchema.safeParse(body).success &&
        (discoveryRequests.some((schema) => schema.safeParse(body).success) ||
          (publicReviewUi && isPublicReviewResourceRequest(body)))) ||
      (JSONRPCNotificationSchema.safeParse(body).success &&
        InitializedNotificationSchema.safeParse(body).success)
    )
      return body;
  } catch {
    // Reject invalid UTF-8 or JSON without disclosing contents or parse errors.
  }
  return undefined;
}

function singleContentTypeIndex(headers: string[]) {
  let valueIndex: number | undefined;
  for (let index = 0; index < headers.length; index += 2) {
    if (headers[index]?.toLowerCase() !== 'content-type') continue;
    if (valueIndex !== undefined) return undefined;
    valueIndex = index + 1;
  }
  return valueIndex;
}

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
  'rai_review_panel',
  'rai_review_panel_read',
  'rai_review_work',
  'rai_review_download',

  'rai_project_review_cited_context',
  'rai_project_review_source_text',
  'rai_project_review_cited_report',
  'rai_review_list',
]);
const anonymous = (body: unknown, publicReviewUi = false) =>
  object(body) &&
  typeof body.method === 'string' &&
  (['initialize', 'notifications/initialized', 'ping', 'tools/list'].includes(
    body.method,
  ) ||
    (publicReviewUi && isPublicReviewResourceRequest(body)));
/** Tool name of a tools/call request, normalized for usage metrics only. */
const calledTool = (body: unknown) => {
  if (
    !object(body) ||
    body.method !== 'tools/call' ||
    !object(body.params) ||
    typeof body.params.name !== 'string'
  )
    return undefined;
  return usageToolName(body.params.name);
};
/** SDK-generated tool errors that are returned before a RAi handler runs. */
function sdkRejection(message: unknown) {
  if (
    !object(message) ||
    !object(message.result) ||
    message.result.isError !== true ||
    !Array.isArray(message.result.content)
  )
    return undefined;
  const first: unknown = message.result.content[0];
  // The SDK prefixes McpError text with its JSON-RPC code.
  const text = (
    object(first) && typeof first.text === 'string' ? first.text : ''
  ).replace(/^MCP error -32602: /u, '');
  if (
    text.startsWith('Input validation error') ||
    text.startsWith('Invalid arguments for tool')
  )
    return 'INVALID_ARGUMENTS';
  if (/^Tool .+ (?:not found|disabled)$/u.test(text)) return 'TOOL_NOT_FOUND';
  return undefined;
}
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
    /** Only an explicitly composed document-free UI resource extends discovery. */
    publicReviewUi?: boolean;
    createServer: (
      authorize: (scope: McpScope) => Promise<Actor>,
      signal: AbortSignal,
    ) => McpServer;
    /**
     * Opt-in developer usage metrics for tool calls refused before a RAi tool
     * handler runs (authorization, rate/capacity limits, SDK input validation).
     */
    usage?: UsageMetrics;
  },
) {
  const { origin, authorization } = options;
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
  const postOptions: RouteShorthandOptions = {
    bodyLimit: mcpBodyLimit,
    errorHandler(error, request, reply) {
      if (
        error.code !== 'FST_ERR_CTP_BODY_TOO_LARGE' ||
        mediaTypeClass(request.headers['content-type']) !== 'json'
      )
        throw error;
      void reply.header('cache-control', 'no-store').code(413).send({
        code: 'MCP_BODY_TOO_LARGE',
        message: chatAssessmentSizeRecovery,
      });
    },
    async onResponse(request, reply) {
      const errorCode = mcpRequestErrors.get(reply.statusCode);
      if (errorCode)
        app.log.warn(
          sanitizeLogFields({
            event: 'request_error',
            errorCode,
            mcpHttpMethod: 'POST',
            mcpMediaType: mediaTypeClass(request.headers['content-type']),
          }),
        );
    },
  };
  const post: RouteHandlerMethod = async (request, reply) => {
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
    const octet = mediaTypeClass(request.headers['content-type']) === 'octet';
    if (
      mediaTypeClass(request.headers['content-type']) !== 'json' &&
      (Buffer.isBuffer(request.body)
        ? request.body.byteLength
        : typeof request.body === 'string'
          ? Buffer.byteLength(request.body)
          : 0) > mcpDiscoveryBodyLimit
    )
      return reply.code(413).send({ code: 'MCP_BODY_TOO_LARGE' });
    const rawHeaders = request.raw.rawHeaders;
    const contentTypeIndex = octet
      ? singleContentTypeIndex(rawHeaders)
      : undefined;
    const body = octet
      ? decodeDiscoveryBody(request.body, options.publicReviewUi === true)
      : request.body;
    if (octet && (contentTypeIndex === undefined || body === undefined))
      return reply.code(415).send({ code: 'MCP_UNSUPPORTED_MEDIA_TYPE' });
    const startedAt = Date.now(),
      started = performance.now(),
      tool = calledTool(body);
    let subject: string | undefined;
    const refused = (errorCode: string) => {
      if (!tool || !options.usage) return;
      try {
        options.usage.observe({
          tool,
          startedAt,
          durationMs: performance.now() - started,
          subject,
          errorCode,
        });
      } catch {
        /* Telemetry must not change the response. */
      }
    };
    try {
      if (
        request.headers.authorization !== undefined ||
        !anonymous(body, options.publicReviewUi === true)
      ) {
        const actor = await authorization.authenticate(
          request.headers.authorization,
          scopeFor(body),
        );
        subject = actor.subject;
        const now = Date.now();
        for (const [key, value] of actorRates)
          if (value.until <= now) actorRates.delete(key);
        if (!actorRates.has(actor.subject) && actorRates.size >= 1000) {
          refused('CAPACITY_LIMIT');
          return reply.code(503).send({ code: 'CAPACITY_LIMIT' });
        }
        const rate = actorRates.get(actor.subject) ?? {
          until: now + 60000,
          count: 0,
        };
        actorRates.set(actor.subject, rate);
        if (++rate.count > 60) {
          refused('RATE_LIMITED');
          return reply
            .header('retry-after', '60')
            .code(429)
            .send({ code: 'RATE_LIMITED' });
        }
      }
    } catch (error) {
      if (error instanceof McpAuthorizationError) {
        refused(error.status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN');
        return reply
          .header('www-authenticate', error.challenge)
          .code(error.status)
          .send({ code: error.message });
      }
      throw error;
    }
    if (active >= 16) {
      refused('CAPACITY_LIMIT');
      return reply.code(503).send({ code: 'CAPACITY_LIMIT' });
    }
    active++;
    const controller = new AbortController();
    const server = options.createServer(
      (scope) =>
        authorization.authenticate(request.headers.authorization, scope),
      controller.signal,
    );
    const transport = new StreamableHTTPServerTransport({
      maxRequestBodySize: mcpBodyLimit,
      enableJsonResponse: true,
    });
    const send = transport.send.bind(transport);
    // SDK1 extension fields are under _meta; ChatGPT also reads securitySchemes at the top level.
    const wire: Transport = {
      start: () => transport.start(),
      close: () => transport.close(),
      send: async (message, sendOptions) => {
        if (tool && options.usage) {
          const code = sdkRejection(message);
          if (code) refused(code);
        }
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
      // The SDK's Node adapter builds its own Headers from rawHeaders. Keep Fastify's
      // original parsed headers for diagnostics and pass the exact object already validated.
      if (contentTypeIndex !== undefined)
        request.raw.rawHeaders = rawHeaders.with(
          contentTypeIndex,
          'application/json',
        );
      await transport.handleRequest(request.raw, reply.raw, body);
    } catch {
      request.log.error({ event: 'request_error', errorCode: 'REQUEST_ERROR' });
      if (!reply.raw.headersSent)
        reply.raw
          .writeHead(500, { 'content-type': 'application/json' })
          .end('{"code":"REQUEST_ERROR"}');
      else reply.raw.end();
    } finally {
      if (contentTypeIndex !== undefined) request.raw.rawHeaders = rawHeaders;
      clean();
      request.raw.removeListener('aborted', clean);
    }
  };
  app.register(async (scope) => {
    scope.addContentTypeParser(
      'application/octet-stream',
      { parseAs: 'buffer' },
      (_request, bytes, done) => done(null, bytes),
    );
    scope.post('/mcp', postOptions, post);
  });
}
