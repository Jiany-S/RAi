import { expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { createServer, request as httpRequest } from 'node:http';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { createLogger } from '../../src/observability/logger.js';
import { identityHarness } from '../helpers/identity.js';
import { mcpOAuthHarness } from '../helpers/mcp-oauth.js';
import { harness, alice, profile } from '../helpers/platform.js';
import { ApplicationError } from '../../src/domain/errors.js';

function clientTransport(url: string, token: string): Transport {
  const wire = new StreamableHTTPClientTransport(new URL(url + '/mcp'), {
    requestInit: { headers: { authorization: 'Bearer ' + token } },
  });
  const transport: Transport = {
    start: () => wire.start(),
    close: () => wire.close(),
    send: (message, options) => wire.send(message, options),
  };
  for (const name of ['onmessage', 'onclose', 'onerror'] as const)
    Object.defineProperty(transport, name, {
      get: () => wire[name],
      set: (value: unknown) => {
        Reflect.set(wire, name, value);
      },
    });
  return transport;
}

it('serves OAuth discovery and isolates two real TCP MCP clients without shared sessions or actors', async () => {
  const oauth = await mcpOAuthHarness(),
    h = harness();
  const app = createApp({
    logger: createLogger('silent'),
    readiness: { async check() {} },
    platform: h.platform,
    hosted: {
      origin: 'https://rai.example',
      identity: identityHarness().service,
      mcp: oauth.authorization,
    },
  });
  const backendUrl = await app.listen({ host: '127.0.0.1', port: 0 });
  // Simulate the hosting proxy preserving the canonical Host. Native fetch deliberately
  // ignores a caller-supplied Host header; forwarding uses Node's HTTP server API.
  const proxy = createServer((incoming, outgoing) => {
    const forwarded = httpRequest(
      new URL(incoming.url!, backendUrl),
      {
        method: incoming.method,
        headers: { ...incoming.headers, host: 'rai.example' },
      },
      (response) => {
        outgoing.writeHead(response.statusCode!, response.headers);
        response.pipe(outgoing);
      },
    );
    incoming.pipe(forwarded);
    outgoing.once('close', () => forwarded.destroy());
    forwarded.on('error', () => {
      if (!outgoing.headersSent) outgoing.writeHead(502);
      outgoing.end();
    });
  });
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  const address = proxy.address();
  if (!address || typeof address === 'string')
    throw Error('TEST_PROXY_UNAVAILABLE');
  const url = 'http://127.0.0.1:' + address.port;
  const a = new Client({ name: 'synthetic-a', version: '1' }),
    b = new Client({ name: 'synthetic-b', version: '1' });
  const tokenA = await oauth.token(),
    tokenB = await oauth.token({ sub: 'auth0|bob' });
  const rpc = (
    body: unknown,
    authorization?: string,
    extra: Record<string, string> = {},
  ) =>
    fetch(url + '/mcp', {
      method: 'POST',
      headers: {
        host: 'rai.example',
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(authorization ? { authorization } : {}),
        ...extra,
      },
      body: JSON.stringify(body),
    });
  try {
    const metadata = await fetch(
      url + '/.well-known/oauth-protected-resource/mcp',
    );
    expect(await metadata.json()).toMatchObject({
      resource: 'https://rai.example/mcp',
      authorization_servers: ['https://issuer.example/'],
    });
    const denied = await rpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'rai_project_list', arguments: {} },
    });
    expect(denied.status).toBe(401);
    expect(denied.headers.get('www-authenticate')).toContain(
      'resource_metadata=',
    );
    const anonymousTools = await rpc({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/list',
    });
    const event = (await anonymousTools.text())
      .split('\n')
      .find((line) => line.startsWith('data: '));
    const listed = z
      .object({
        result: z.object({
          tools: z.array(
            z.object({
              name: z.string(),
              securitySchemes: z.array(z.unknown()),
            }),
          ),
        }),
      })
      .parse(JSON.parse(event!.slice(6)));
    expect(
      listed.result.tools.find((t) => t.name === 'rai_project_list')
        ?.securitySchemes,
    ).toEqual([{ type: 'oauth2', scopes: ['rai:read'] }]);
    await a.connect(clientTransport(url, tokenA));
    await b.connect(clientTransport(url, tokenB));
    const tools = (await a.listTools()).tools;
    expect(
      tools.find((t) => t.name === 'rai_project_create')?._meta
        ?.securitySchemes,
    ).toEqual([{ type: 'oauth2', scopes: ['rai:read', 'rai:write'] }]);
    expect(tools.some((t) => /send|credential|issue_proof/.test(t.name))).toBe(
      false,
    );
    const created = await a.callTool({
      name: 'rai_project_create',
      arguments: profile,
    });
    expect(created.structuredContent).toMatchObject({ ownerId: alice.subject });
    const id = z.object({ id: z.uuid() }).parse(created.structuredContent).id;
    const foreign = await b.callTool({
      name: 'rai_project_get',
      arguments: { projectId: id },
    });
    expect(foreign.isError).toBe(true);
    expect(JSON.stringify(foreign)).toContain('PROJECT_NOT_FOUND');
    const insufficient = await rpc(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'rai_project_create', arguments: profile },
      },
      'Bearer ' + (await oauth.token({ scope: 'rai:read' })),
    );
    expect(insufficient.status).toBe(403);
    const rebinding = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { host: 'evil.example' },
      payload: { jsonrpc: '2.0', id: 3, method: 'tools/list' },
    });
    expect(rebinding.statusCode).toBe(403);
    const forgedSession = await rpc(
      { jsonrpc: '2.0', id: 4, method: 'tools/list' },
      undefined,
      { 'mcp-session-id': 'other-user' },
    );
    expect(forgedSession.status).toBe(403);
    await oauth.store.setEnabled(alice, 'mcp-test', false);
    const revoked = await rpc(
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'rai_project_list', arguments: {} },
      },
      'Bearer ' + tokenA,
    );
    expect(revoked.status).toBe(401);
  } finally {
    await a.close();
    await b.close();
    proxy.closeAllConnections();
    await new Promise<void>((resolve) => proxy.close(() => resolve()));
    await app.close();
  }
});
it('cancels an in-flight HTTP operation on disconnect and serves the next request independently', async () => {
  const oauth = await mcpOAuthHarness(),
    h = harness();
  let start: () => void = () => {},
    cancel: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  const cancelled = new Promise<void>((resolve) => {
    cancel = resolve;
  });
  const app = createApp({
    logger: createLogger('silent'),
    readiness: { async check() {} },
    platform: {
      ...h.platform,
      list: async (context) => {
        start();
        return new Promise<never>((_resolve, reject) =>
          context.signal.addEventListener(
            'abort',
            () => {
              cancel();
              reject(new ApplicationError('OPERATION_CANCELLED'));
            },
            { once: true },
          ),
        );
      },
    },
    hosted: {
      origin: 'https://rai.example',
      identity: identityHarness().service,
      mcp: oauth.authorization,
    },
  });
  const url = await app.listen({ host: '127.0.0.1', port: 0 });
  const token = await oauth.token();
  const request = httpRequest(
    new URL('/mcp', url),
    {
      method: 'POST',
      headers: {
        host: 'rai.example',
        authorization: 'Bearer ' + token,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
    },
    (response) => {
      response.on('error', () => {});
      response.resume();
    },
  );
  request.on('error', () => {});
  try {
    request.end(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'rai_project_list', arguments: {} },
      }),
    );
    await started;
    request.destroy();
    await cancelled;
    const response = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: {
        host: 'rai.example',
        accept: 'application/json, text/event-stream',
      },
      payload: {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'rai_health', arguments: {} },
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('rai');
  } finally {
    request.destroy();
    await app.close();
  }
});
