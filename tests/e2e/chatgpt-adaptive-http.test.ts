import Fastify from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { expect, it } from 'vitest';
import { registerCitationProjectMcp } from '../../src/citation-projects/remote-mcp.js';
import { chatRecordInput } from '../../src/chatgpt-review/workflow-contracts.js';
import { mcpOAuthHarness } from '../helpers/mcp-oauth.js';

it('carries a complete adaptive assessment through hosted HTTP while retaining size and scope refusals', async () => {
  const h = await mcpOAuthHarness();
  const app = Fastify();
  let received = 0;
  registerCitationProjectMcp(app, {
    origin: 'https://rai.example',
    authorization: h.authorization,
    createServer: (authorize) => {
      const server = new McpServer({
        name: 'adaptive-http-fixture',
        version: '1',
      });
      server.registerTool(
        'rai_review_record',
        { inputSchema: chatRecordInput },
        async (input) => {
          await authorize('rai:write');
          received += input.assessments.length;
          return {
            content: [{ type: 'text', text: 'Synthetic assessment received.' }],
          };
        },
      );
      return server;
    },
  });
  const payload = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: {
      name: 'rai_review_record',
      arguments: {
        handle: 'a'.repeat(48),
        expectedVersion: 0,
        batchId: 'b'.repeat(64),
        includeNextBatch: true,
        assessments: Array.from({ length: 20 }, (_, i) => ({
          unitId: (i + 1).toString(16).padStart(64, '0'),
          findings: [
            {
              claim: 'c'.repeat(100),
              kind: 'uncited-claim',
              reason: 'r'.repeat(1500),
              ambiguous: false,
            },
          ],
        })),
      },
    },
  });
  expect(Buffer.byteLength(payload)).toBeGreaterThan(32 * 1024);
  expect(Buffer.byteLength(payload)).toBeLessThan(256 * 1024);
  const headers = {
    host: 'rai.example',
    origin: 'https://chatgpt.com',
    accept: 'application/json, text/event-stream',
    'content-type': 'application/json',
  };
  try {
    const token = 'Bearer ' + (await h.token());
    const response = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { ...headers, authorization: token },
      payload,
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().result.isError).not.toBe(true);
    expect(received).toBe(20);
    const readOnly = 'Bearer ' + (await h.token({ scope: 'rai:read' }));
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/mcp',
          headers: { ...headers, authorization: readOnly },
          payload,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: 'POST', url: '/mcp', headers, payload }))
        .statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/mcp',
          headers: { ...headers, authorization: token },
          payload: payload.padEnd(256 * 1024 + 1),
        })
      ).statusCode,
    ).toBe(413);
    expect(received).toBe(20);
  } finally {
    await app.close();
  }
});
