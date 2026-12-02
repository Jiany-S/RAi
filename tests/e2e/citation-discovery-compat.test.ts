import Fastify from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { expect, it } from 'vitest';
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
      ['application/octet-stream', 415],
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
