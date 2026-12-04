import { request as httpRequest } from 'node:http';
import Fastify from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { expect, it } from 'vitest';
import { registerCitationProjectMcp } from '../../src/citation-projects/remote-mcp.js';
import { createSelectedFileFetcher } from '../../src/citation-projects/file-fetch.js';
import { registerChatReviewTools } from '../../src/chatgpt-review/mcp.js';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { createMemoryChatReviewStore } from '../../src/chatgpt-review/state.js';
import { mcpOAuthHarness } from '../helpers/mcp-oauth.js';

it('admits32 native references within production transport limits and rejects a24KiB handoff before fetch without exposing temporary URLs', async () => {
  const oauth = await mcpOAuthHarness(),
    app = Fastify({ logger: false });
  let imports = 0;
  const reviews = createChatReviewService({
    store: createMemoryChatReviewStore(),
    snapshots: {
      async getCurrentReviewSnapshot() {
        throw Error('UNEXPECTED_SNAPSHOT');
      },
    },
  });
  registerCitationProjectMcp(app, {
    origin: 'https://rai.example',
    authorization: oauth.authorization,
    createServer: (authorize) => {
      const server = new McpServer(
        { name: 'synthetic-native-wire', version: '1' },
        { maxToolInputElements: 1000 },
      );
      registerChatReviewTools(server, {
        authorize,
        reviews,
        html: '<main>static</main>',
        fileFetcher: createSelectedFileFetcher({ allowedHosts: [] }),
        projects: {
          async importFile() {
            imports++;
            throw Error('UNEXPECTED_IMPORT');
          },
        },
      });
      return server;
    },
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw Error('TEST_ADDRESS');
  const token = await oauth.token(),
    port = address.port;
  async function rpc(input: unknown) {
    const body = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'rai_review_import_files', arguments: input },
    });
    expect(Buffer.byteLength(body)).toBeLessThan(32 * 1024);
    return new Promise<{
      status: number;
      body: {
        result: {
          isError?: boolean;
          content: { text: string }[];
          _meta?: unknown;
        };
      };
    }>((resolve, reject) => {
      const request = httpRequest(
        {
          hostname: '127.0.0.1',
          port,
          path: '/mcp',
          method: 'POST',
          headers: {
            host: 'rai.example',
            origin: 'https://chatgpt.com',
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'mcp-protocol-version': '2025-03-26',
            authorization: 'Bearer ' + token,
          },
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on('data', (part: Buffer) => chunks.push(part));
          response.on('end', () => {
            try {
              resolve({
                status: response.statusCode ?? 0,
                body: JSON.parse(Buffer.concat(chunks).toString('utf8')),
              });
            } catch (error) {
              reject(error);
            }
          });
        },
      );
      request.once('error', reject);
      request.end(body);
    });
  }
  const file = (index: number, padding = 'PRIVATE_TOKEN') => ({
    download_url:
      'https://files.example.test/private/' + index + '?token=' + padding,
    file_id: 'PRIVATE_FILE_' + index,
    file_name: 'part-' + index + '.tex',
    mime_type: 'text/plain',
  });
  try {
    const ordinary = await rpc({
      files: Array.from({ length: 32 }, (_, i) => file(i)),
    });
    expect(ordinary.status).toBe(200);
    expect(ordinary.body.result.isError).toBe(true);
    expect(JSON.parse(ordinary.body.result.content[0]!.text)).toMatchObject({
      code: 'FILE_HOST_DENIED',
      fileTransfer: { hostname: 'files.example.test' },
    });
    const input = {
      files: Array.from({ length: 4 }, (_, i) => file(i, 'x'.repeat(6500))),
    };
    expect(Buffer.byteLength(JSON.stringify(input))).toBeGreaterThan(24 * 1024);
    const oversized = await rpc(input);
    expect(oversized.status).toBe(200);
    expect(JSON.parse(oversized.body.result.content[0]!.text)).toEqual({
      status: 'error',
      code: 'MANUSCRIPT_FILES_TOO_LARGE',
    });
    for (const value of [ordinary, oversized])
      expect(JSON.stringify(value.body)).not.toMatch(
        /token=|PRIVATE_TOKEN|PRIVATE_FILE_|\/private\//,
      );
    expect(imports).toBe(0);
  } finally {
    await app.close();
  }
}, 30000);
