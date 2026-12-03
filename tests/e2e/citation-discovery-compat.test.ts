import { request as httpRequest } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import Fastify from 'fastify';
import type { FastifyBaseLogger } from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { expect, it } from 'vitest';
import { createLogger } from '../../src/observability/logger.js';
import { registerCitationProjectMcp } from '../../src/citation-projects/remote-mcp.js';
import { mcpOAuthHarness } from '../helpers/mcp-oauth.js';

it('keeps discovery and private calls on the standard JSON transport with origin, size and parser boundaries', async () => {
  const h = await mcpOAuthHarness(),
    app = Fastify();
  let calls = 0;
  app.post('/outside', async (request) => ({ body: request.body }));
  registerCitationProjectMcp(app, {
    origin: 'https://rai.example',
    authorization: h.authorization,
    createServer: () => {
      const server = new McpServer({
        name: 'declared-discovery-fixture',
        version: '1',
      });
      server.registerTool(
        'read_fixture',
        { inputSchema: z.strictObject({}) },
        async () => {
          calls++;
          return { content: [{ type: 'text', text: 'synthetic' }] };
        },
      );
      return server;
    },
  });
  const headers = {
    host: 'rai.example',
    origin: 'https://chatgpt.com',
    accept: 'application/json, text/event-stream',
  };
  const metadata = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };
  const tool = {
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name: 'read_fixture', arguments: {} },
  };
  try {
    for (const [type, status] of [
      ['application/json', 200],
      ['text/plain', 401],
      ['application/json-rpc', 415],
    ] as const) {
      const response = await app.inject({
        method: 'POST',
        url: '/mcp',
        headers: { ...headers, 'content-type': type },
        payload: JSON.stringify(metadata),
      });
      expect(response.statusCode, response.body).toBe(status);
      if (status === 200)
        expect(response.json().result.tools[0].name).toBe('read_fixture');
    }
    const initialize = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { ...headers, 'content-type': 'application/json' },
      payload: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'synthetic-host', version: '1' },
        },
      }),
    });
    expect(initialize.statusCode, initialize.body).toBe(200);
    const authorization = 'Bearer ' + (await h.token());
    for (const payload of [tool, [metadata, tool]]) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/mcp',
            headers: {
              ...headers,
              authorization,
              'content-type': 'text/plain',
            },
            payload: JSON.stringify(payload),
          })
        ).statusCode,
      ).toBe(415);
    }
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/mcp',
          headers: {
            ...headers,
            origin: 'https://attacker.example',
            'content-type': 'text/plain',
          },
          payload: JSON.stringify(metadata),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/mcp',
          headers: { ...headers, 'content-type': 'application/json' },
          payload: '{malformed',
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/mcp',
          headers: { ...headers, 'content-type': 'text/plain' },
          payload: ' '.repeat(32769),
        })
      ).statusCode,
    ).toBe(413);
    expect(calls).toBe(0);
    const outside = await app.inject({
      method: 'POST',
      url: '/outside',
      headers: { 'content-type': 'text/plain' },
      payload: JSON.stringify(metadata),
    });
    expect(outside.json().body).toBe(JSON.stringify(metadata));
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/outside',
          headers: { 'content-type': 'application/octet-stream' },
          payload: JSON.stringify(metadata),
        })
      ).statusCode,
    ).toBe(415);
    const allowed = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: {
        ...headers,
        authorization,
        'content-type': 'application/json',
      },
      payload: JSON.stringify(tool),
    });
    expect(allowed.statusCode, allowed.body).toBe(200);
    expect(calls).toBe(1);
  } finally {
    await app.close();
  }
});

it('admits only bounded SDK discovery messages from octet-stream over HTTP', async () => {
  const h = await mcpOAuthHarness();
  const app = Fastify({ bodyLimit: 16384 });
  registerCitationProjectMcp(app, {
    origin: 'https://rai.example',
    authorization: h.authorization,
    createServer: () => {
      const server = new McpServer({
        name: 'octet-discovery-fixture',
        version: '1',
      });
      server.registerTool(
        'read_fixture',
        { inputSchema: z.strictObject({}) },
        async () => {
          throw new Error('Private tool dispatched through discovery');
        },
      );
      return server;
    },
  });
  const initialize = {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'Équipe', version: '1' },
    },
  };
  const list = { jsonrpc: '2.0', id: 'catalog', method: 'tools/list' };
  const ping = { jsonrpc: '2.0', id: 3, method: 'ping' };
  const initialized = { jsonrpc: '2.0', method: 'notifications/initialized' };
  const tool = {
    ...list,
    method: 'tools/call',
    params: { name: 'read_fixture', arguments: {} },
  };
  const headers = {
    'content-type': 'application/octet-stream',
    host: 'rai.example',
    origin: 'https://chatgpt.com',
    accept: 'application/json, text/event-stream',
  };
  try {
    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    const post = (
      body: Uint8Array | string,
      extra: Record<string, string | string[]> = {},
      url = '/mcp',
    ) =>
      new Promise<{
        status: number | undefined;
        headers: IncomingHttpHeaders;
        body: string;
      }>((resolve, reject) => {
        const request = httpRequest(
          address + url,
          {
            method: 'POST',
            headers: { ...headers, ...extra },
          },
          (response) => {
            response.setEncoding('utf8');
            let text = '';
            response.on('data', (chunk: string) => {
              text += chunk;
            });
            response.on('error', reject);
            response.on('end', () =>
              resolve({
                status: response.statusCode,
                headers: response.headers,
                body: text,
              }),
            );
          },
        );
        request.on('error', reject);
        request.end(body);
      });
    const started = await post(JSON.stringify(initialize));
    expect(started.status, started.body).toBe(200);
    expect(JSON.parse(started.body)).toMatchObject({
      id: 1,
      result: { serverInfo: { name: 'octet-discovery-fixture' } },
    });
    const announced = await post(JSON.stringify(list), {
      'content-type': 'Application/Octet-Stream; charset=utf-8',
    });
    expect(announced.status).toBe(200);
    const catalog: unknown = JSON.parse(announced.body);
    expect(catalog).toMatchObject({
      id: 'catalog',
      result: { tools: [{ name: 'read_fixture' }] },
    });
    const jsonList = await post(JSON.stringify(list), {
      'content-type': 'application/json',
    });
    expect(jsonList.status).toBe(200);
    expect(JSON.parse(jsonList.body)).toEqual(catalog);
    const confirmed = await post(JSON.stringify(initialized));
    expect(confirmed.status).toBe(202);
    expect(confirmed.body).toBe('');
    const pong = await post(JSON.stringify(ping));
    expect(pong.status).toBe(200);
    expect(JSON.parse(pong.body)).toEqual({
      jsonrpc: '2.0',
      id: 3,
      result: {},
    });

    const authorization = 'Bearer ' + (await h.token());
    expect((await post(JSON.stringify(list), { authorization })).status).toBe(
      200,
    );
    const invalidAuth = await post(JSON.stringify(list), {
      authorization: 'Bearer not-a-token',
    });
    expect(invalidAuth.status).toBe(401);
    expect(invalidAuth.headers['www-authenticate']).toContain('invalid_token');
    const wrongScope = 'Bearer ' + (await h.token({ scope: 'rai:write' }));
    expect(
      (await post(JSON.stringify(list), { authorization: wrongScope })).status,
    ).toBe(403);
    expect(
      (await post(JSON.stringify(list), { accept: 'application/json' })).status,
    ).toBe(406);
    expect(
      (await post(JSON.stringify(list), { origin: 'https://attacker.example' }))
        .status,
    ).toBe(403);
    expect(
      (await post(JSON.stringify(list), { host: 'attacker.example' })).status,
    ).toBe(403);
    expect(
      (
        await post(JSON.stringify(list), {
          'mcp-session-id': 'synthetic-session',
        })
      ).status,
    ).toBe(403);
    expect(
      (await post(JSON.stringify(list), {}, '/mcp?credential=synthetic'))
        .status,
    ).toBe(403);

    const invalidMessages = [
      [list],
      [list, tool],
      tool,
      null,
      'tools/list',
      { ...list, method: 'resources/list' },
      { ...list, id: null },
      { ...list, jsonrpc: '1.0' },
      { ...list, result: {} },
      { ...list, params: { cursor: 5 } },
      { ...initialize, params: {} },
      { ...ping, id: undefined },
      { ...initialized, id: 4 },
    ];
    for (const message of invalidMessages) {
      const refused = await post(JSON.stringify(message), { authorization });
      expect(refused.status, JSON.stringify(message)).toBe(415);
    }
    expect((await post(JSON.stringify(tool))).status).toBe(415);
    expect(
      (
        await post(JSON.stringify(list), {
          'content-type': ['application/octet-stream', 'application/json'],
        })
      ).status,
    ).toBe(415);
    expect((await post('{malformed')).status).toBe(415);
    expect((await post('')).status).toBe(415);
    const invalidBytes = new TextEncoder().encode(JSON.stringify(initialize));
    invalidBytes[invalidBytes.indexOf(0xc3)] = 0xff;
    expect((await post(invalidBytes)).status).toBe(415);
    const atLimit = JSON.stringify(list).padEnd(32768);
    expect((await post(atLimit)).status).toBe(200);
    expect((await post(atLimit + ' ')).status).toBe(413);
  } finally {
    await app.close();
  }
});

it('records only static media and rejection classes for failed MCP POSTs', async () => {
  const h = await mcpOAuthHarness();
  const logs: string[] = [];
  const logger: FastifyBaseLogger = createLogger('warn', {
    write: (line) => {
      logs.push(line);
    },
  });
  const app = Fastify({ loggerInstance: logger });
  app.post('/outside', async () => ({ status: 'ok' }));
  registerCitationProjectMcp(app, {
    origin: 'https://rai.example',
    authorization: h.authorization,
    createServer: () =>
      new McpServer({ name: 'media-diagnostic-fixture', version: '1' }),
  });
  const token = await h.token();
  const headers = {
    host: 'rai.example',
    origin: 'https://chatgpt.com',
    accept: 'application/json, text/event-stream',
    authorization: 'Bearer ' + token,
    'request-id': 'hidden-request-header',
  };
  const invalidBody = '{hidden-test-body';
  const secretParameter = 'hidden-content-parameter';
  const unsupported = 'application/x-hidden-raw-media';
  try {
    for (const [media, status, payload] of [
      ['application/json', 400, invalidBody],
      ['text/plain; charset=' + secretParameter, 415, invalidBody],
      ['application/octet-stream', 415, invalidBody],
      ['application/x-www-form-urlencoded', 415, invalidBody],
      [unsupported + '; private=' + secretParameter, 415, invalidBody],
      [undefined, 415, undefined],
    ] as const) {
      const response = await app.inject({
        method: 'POST',
        url: '/mcp',
        headers: { ...headers, ...(media ? { 'content-type': media } : {}) },
        ...(payload === undefined ? {} : { payload }),
      });
      expect(response.statusCode, response.body).toBe(status);
    }
    const refused = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: {
        ...headers,
        accept: 'application/json',
        'content-type': 'application/octet-stream',
      },
      payload: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    expect(refused.statusCode).toBe(406);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/outside',
          headers: { ...headers, 'content-type': unsupported },
          payload: invalidBody,
        })
      ).statusCode,
    ).toBe(415);

    expect(
      logs
        .map((line) => JSON.parse(line))
        .map((entry) => ({
          event: entry.event,
          mcpHttpMethod: entry.mcpHttpMethod,
          mcpMediaType: entry.mcpMediaType,
          errorCode: entry.errorCode,
        })),
    ).toEqual([
      {
        event: 'request_error',
        mcpHttpMethod: 'POST',
        mcpMediaType: 'json',
        errorCode: 'MCP_BAD_REQUEST',
      },
      ...['plain', 'octet', 'form', 'other', 'missing'].map((mcpMediaType) => ({
        event: 'request_error',
        mcpHttpMethod: 'POST',
        mcpMediaType,
        errorCode: 'MCP_UNSUPPORTED_MEDIA_TYPE',
      })),
      {
        event: 'request_error',
        mcpHttpMethod: 'POST',
        mcpMediaType: 'octet',
        errorCode: 'MCP_NOT_ACCEPTABLE',
      },
    ]);
    for (const secret of [
      token,
      invalidBody,
      secretParameter,
      unsupported,
      'hidden-request-header',
    ])
      expect(logs.join('')).not.toContain(secret);
  } finally {
    await app.close();
  }
});
