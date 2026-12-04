import Fastify from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { expect, it } from 'vitest';
import { registerCitationProjectMcp } from '../../src/citation-projects/remote-mcp.js';
import { mcpOAuthHarness } from '../helpers/mcp-oauth.js';

it('admits supplied-source read tools with a read-only grant and still refuses writes', async () => {
  const h = await mcpOAuthHarness();
  const app = Fastify();
  const reads = [
    'rai_project_review_cited_context',
    'rai_project_review_source_text',
    'rai_project_review_cited_report',
    'rai_review_list',
  ];
  const called: string[] = [];
  registerCitationProjectMcp(app, {
    origin: 'https://rai.example',
    authorization: h.authorization,
    createServer: (authorize) => {
      const server = new McpServer({ name: 'scope-control', version: '1' });
      for (const name of [...reads, 'rai_project_review_save'])
        server.registerTool(
          name,
          { inputSchema: z.strictObject({}) },
          async () => {
            await authorize(
              name === 'rai_project_review_save' ? 'rai:write' : 'rai:read',
            );
            called.push(name);
            return {
              content: [
                { type: 'text', text: 'Original synthetic scope control.' },
              ],
            };
          },
        );
      return server;
    },
  });
  try {
    const authorization = 'Bearer ' + (await h.token({ scope: 'rai:read' }));
    const call = (name: string) =>
      app.inject({
        method: 'POST',
        url: '/mcp',
        headers: {
          host: 'rai.example',
          origin: 'https://chatgpt.com',
          authorization,
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
        },
        payload: {
          jsonrpc: '2.0',
          id: name,
          method: 'tools/call',
          params: { name, arguments: {} },
        },
      });
    for (const name of reads) {
      const response = await call(name);
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json().result.isError).not.toBe(true);
    }
    const forbidden = await call('rai_project_review_save');
    expect(forbidden.statusCode, forbidden.body).toBe(403);
    expect(called).toEqual(reads);
  } finally {
    await app.close();
  }
});
