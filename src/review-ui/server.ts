import { createServer } from 'node:http';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { ReviewSessions } from './service.js';
import { ReviewTransportError } from './contracts.js';
import { panelCss, panelHtml, panelScript } from './view.js';
import { readingSources } from './reading.js';
import { sourceProposalZip } from './source-proposal-zip.js';

const MAX_BODY = 1_200_000;
function equal(left: string | undefined, right: string): boolean {
  const supplied = Buffer.from(left ?? ''),
    expected = Buffer.from(right);
  return (
    supplied.length === expected.length && timingSafeEqual(supplied, expected)
  );
}
function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
  });
  response.end(JSON.stringify(body));
}
async function jsonBody(request: IncomingMessage): Promise<unknown> {
  if (
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
      request.headers['content-type'] ?? '',
    )
  )
    throw new ReviewTransportError('JSON_REQUIRED');
  if (Number(request.headers['content-length'] ?? 0) > MAX_BODY)
    throw new ReviewTransportError('INPUT_TOO_LARGE');
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    length += bytes.length;
    if (length > MAX_BODY) throw new ReviewTransportError('INPUT_TOO_LARGE');
    chunks.push(bytes);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new ReviewTransportError('INVALID_JSON');
  }
}

/**
 * Tools served to local MCP clients (for example Codex) by the same process as the panel,
 * so every client and the panel share one session store.
 */
export interface PanelMcpOptions {
  /** Bearer token every MCP request must present. */
  token: string;
  /** A fresh MCP server per request; review state lives in the shared ReviewSessions. */
  create: () => McpServer;
}

async function serveMcp(
  request: IncomingMessage,
  response: ServerResponse,
  mcp: PanelMcpOptions,
) {
  // MCP clients are not browsers. Any browser-originated request is refused before auth.
  if (request.headers.origin || request.headers['sec-fetch-site']) {
    send(response, 403, { status: 'error', code: 'ORIGIN_REJECTED' });
    return;
  }
  const authorization = request.headers.authorization;
  if (
    !equal(
      authorization?.startsWith('Bearer ') ? authorization.slice(7) : undefined,
      mcp.token,
    )
  ) {
    response.setHeader('WWW-Authenticate', 'Bearer');
    send(response, 401, { status: 'error', code: 'MCP_TOKEN_REQUIRED' });
    return;
  }
  if (request.method !== 'POST') {
    // Stateless transport: no server-initiated stream and no session to delete.
    response.setHeader('Allow', 'POST');
    send(response, 405, { status: 'error', code: 'METHOD_NOT_ALLOWED' });
    return;
  }
  const body = await jsonBody(request);
  const server = mcp.create();
  // No sessionIdGenerator: stateless mode, one transport per request.
  const transport = new StreamableHTTPServerTransport({
    enableJsonResponse: true,
  });
  response.on('close', () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport as Transport);
  await transport.handleRequest(request, response, body);
}

/**
 * Local operator surface only: it binds to 127.0.0.1 and has no remote bind option.
 * With `mcp`, it also serves the review tools at /mcp to token-holding local clients.
 */
export async function startCitationReviewPanel(
  sessions: ReviewSessions,
  options: {
    port?: number;
    mcpEnabled?: boolean;
    mcpPublicIndex?: boolean;
    mcp?: PanelMcpOptions;
  } = {},
) {
  const port = options.port ?? 0;
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new ReviewTransportError('INVALID_PORT');
  const operator = randomBytes(32).toString('hex'),
    csrf = randomBytes(32).toString('hex'),
    cookieName = 'rai_review_operator_' + randomBytes(8).toString('hex');
  let origin = '',
    host = '';
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    response.setHeader('X-Frame-Options', 'DENY');
    const run = async () => {
      if (
        !['127.0.0.1', '::ffff:127.0.0.1'].includes(
          request.socket.remoteAddress ?? '',
        ) ||
        request.headers.host !== host
      ) {
        send(response, 421, { status: 'error', code: 'LOOPBACK_REQUIRED' });
        return;
      }
      if (
        (request.headers.origin && request.headers.origin !== origin) ||
        request.headers['sec-fetch-site'] === 'cross-site'
      ) {
        send(response, 403, { status: 'error', code: 'ORIGIN_REJECTED' });
        return;
      }
      const path = request.url;
      if (path === '/mcp' && options.mcp) {
        await serveMcp(request, response, options.mcp);
        return;
      }
      if (request.method === 'GET' && path === '/') {
        response.setHeader(
          'Set-Cookie',
          `${cookieName}=${operator}; HttpOnly; SameSite=Strict; Path=/`,
        );
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end(panelHtml);
        return;
      }
      if (
        request.method === 'GET' &&
        (path === '/panel.js' || path === '/panel.css')
      ) {
        response.writeHead(200, {
          'Content-Type': path.endsWith('.js')
            ? 'text/javascript; charset=utf-8'
            : 'text/css; charset=utf-8',
        });
        response.end(path.endsWith('.js') ? panelScript : panelCss);
        return;
      }
      const cookie = request.headers.cookie
        ?.split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(cookieName + '='))
        ?.slice(cookieName.length + 1);
      if (!equal(cookie, operator)) {
        send(response, 403, {
          status: 'error',
          code: 'OPERATOR_SESSION_REQUIRED',
        });
        return;
      }
      if (request.method === 'GET' && path === '/api/bootstrap') {
        send(response, 200, {
          csrf,
          sessions: sessions.listForPanel(),
          localOnly: true,
          mcpEnabled: options.mcpEnabled === true || options.mcp !== undefined,
          mcpPublicIndex: options.mcpPublicIndex === true,
        });
        return;
      }
      if (
        request.method !== 'POST' ||
        request.headers.origin !== origin ||
        !equal(
          typeof request.headers['x-rai-csrf'] === 'string'
            ? request.headers['x-rai-csrf']
            : undefined,
          csrf,
        )
      ) {
        send(response, 403, {
          status: 'error',
          code: 'OPERATOR_CSRF_REQUIRED',
        });
        return;
      }
      const body = await jsonBody(request);
      const signal = AbortSignal.timeout(60_000);
      let result: unknown;
      switch (path) {
        case '/api/open':
          result = sessions.open(body);
          break;
        case '/api/delete-draft':
          result = sessions.deleteForPanel(body);
          break;
        case '/api/change-file':
          result = sessions.changeFileForPanel(body);
          break;
        case '/api/report':
          result = sessions.report(body);
          break;
        case '/api/next-batch':
          result = sessions.nextBatch(body);
          break;
        case '/api/record-assessment':
          result = sessions.recordAssessment(body);
          break;
        case '/api/inspect-evidence':
          result = await sessions.inspectEvidence(body, signal);
          break;
        case '/api/record-evidence-assessment':
          result = sessions.recordEvidenceAssessment(body);
          break;
        case '/api/preview':
          result = sessions.previewCitation(body);
          break;
        case '/api/decision':
          result = sessions.decide(body);
          break;
        case '/api/edit':
          result = sessions.edit(body);
          break;
        case '/api/apply-accepted':
          result = sessions.applyAccepted(body);
          break;
        case '/api/draft':
          result = sessions.draft(body);
          break;
        case '/api/reading':
          result = readingSources(sessions.draft(body));
          break;
        case '/api/export':
          result = sessions.export(body);
          break;
        case '/api/source-download': {
          const exported = sessions.export(body);
          const changed = Object.fromEntries(
            Object.entries(exported.proposedSources).filter(
              ([path, text]) => exported.draft.sources[path] !== text,
            ),
          );
          const archive = sourceProposalZip(changed);
          response.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Disposition':
              'attachment; filename="rai-citation-edits.zip"',
          });
          response.end(archive);
          return;
        }
        default:
          send(response, 404, { status: 'error', code: 'NOT_FOUND' });
          return;
      }
      send(response, 200, { status: 'ok', result });
    };
    void run().catch((error: unknown) => {
      if (response.headersSent) {
        response.end();
        return;
      }
      const code =
        error instanceof ReviewTransportError ? error.code : 'REVIEW_FAILED';
      send(
        response,
        code === 'INPUT_TOO_LARGE'
          ? 413
          : code === 'STALE_REVISION' || code === 'STALE_PROPOSAL'
            ? 409
            : 400,
        { status: 'error', code },
      );
    });
  });
  server.requestTimeout = 65_000;
  server.headersTimeout = 10_000;
  server.maxConnections = 16;
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new ReviewTransportError('PANEL_START_FAILED');
  host = `127.0.0.1:${address.port}`;
  origin = `http://${host}`;
  return {
    origin,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeIdleConnections();
      }),
  };
}
