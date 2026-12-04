import { request as httpRequest } from 'node:http';
import Fastify from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { expect, it } from 'vitest';
import { registerCitationProjectMcp } from '../../src/citation-projects/remote-mcp.js';
import { registerChatReviewTools } from '../../src/chatgpt-review/mcp.js';
import {
  reviewUiResourceUri,
  priorReviewUiResourceUri,
  legacyReviewUiResourceUri,
  previousReviewUiResourceUri,
} from '../../src/chatgpt-review/ui-resource.js';
import { mcpOAuthHarness } from '../helpers/mcp-oauth.js';

it('serves exact static resource discovery on JSON/octet without opening private operations', async () => {
  const oauth = await mcpOAuthHarness();
  const app = Fastify({ logger: false });
  registerCitationProjectMcp(app, {
    origin: 'https://rai.example',
    authorization: oauth.authorization,
    publicReviewUi: true,
    createServer: (authorize) => {
      const server = new McpServer({
        name: 'rai-resource-boundary',
        version: '1',
      });
      registerChatReviewTools(server, {
        authorize,
        html: '<main id="root">RAi intake</main>',
      });
      return server;
    },
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw Error('TEST_ADDRESS');
  const port = address.port;
  async function rpc(body: unknown, mediaType: string, token?: string) {
    return new Promise<{ status: number; body: Record<string, unknown> }>(
      (resolve, reject) => {
        const request = httpRequest(
          {
            hostname: '127.0.0.1',
            port,
            path: '/mcp',
            method: 'POST',
            headers: {
              host: 'rai.example',
              origin: 'https://chatgpt.com',
              'content-type': mediaType,
              accept: 'application/json, text/event-stream',
              'mcp-protocol-version': '2025-03-26',
              ...(token ? { authorization: 'Bearer ' + token } : {}),
            },
          },
          (response) => {
            const chunks: Buffer[] = [];
            response.on('data', (part: Buffer) => chunks.push(part));
            response.on('end', () => {
              try {
                resolve({
                  status: response.statusCode ?? 0,
                  body: JSON.parse(
                    Buffer.concat(chunks).toString('utf8'),
                  ) as Record<string, unknown>,
                });
              } catch (error) {
                reject(error);
              }
            });
          },
        );
        request.once('error', reject);
        request.end(JSON.stringify(body));
      },
    );
  }
  const body = (method: string, params?: Record<string, unknown>) => ({
    jsonrpc: '2.0',
    id: 1,
    method,
    ...(params ? { params } : {}),
  });
  try {
    for (const mediaType of ['application/json', 'application/octet-stream']) {
      const listed = await rpc(body('resources/list'), mediaType);
      expect(listed.status).toBe(200);
      expect(listed.body.result).toMatchObject({
        resources: [
          { uri: reviewUiResourceUri },
          { uri: priorReviewUiResourceUri },
          { uri: previousReviewUiResourceUri },
          { uri: legacyReviewUiResourceUri },
        ],
      });
      const resource = await rpc(
        body('resources/read', { uri: reviewUiResourceUri }),
        mediaType,
      );
      expect(resource.status).toBe(200);
      expect(resource.body.result).toMatchObject({
        contents: [
          {
            mimeType: 'text/html;profile=mcp-app',
            text: '<main id="root">RAi intake</main>',
          },
        ],
      });
      const legacy = await rpc(
        body('resources/read', { uri: legacyReviewUiResourceUri }),
        mediaType,
      );
      expect(legacy.status).toBe(200);
      expect(legacy.body.result).toMatchObject({
        contents: [
          {
            uri: legacyReviewUiResourceUri,
            mimeType: 'text/html;profile=mcp-app',
            text: '<main id="root">RAi intake</main>',
          },
        ],
      });
      expect(JSON.stringify(legacy.body)).not.toContain('uiCapability');
      const previous = await rpc(
        body('resources/read', { uri: previousReviewUiResourceUri }),
        mediaType,
      );
      expect(previous.status).toBe(200);
      expect(previous.body.result).toMatchObject({
        contents: [
          {
            uri: previousReviewUiResourceUri,
            text: '<main id="root">RAi intake</main>',
          },
        ],
      });
      expect(JSON.stringify(previous.body)).not.toContain('uiCapability');
      const prior = await rpc(
        body('resources/read', { uri: priorReviewUiResourceUri }),
        mediaType,
      );
      expect(prior.status).toBe(200);
      expect(prior.body.result).toMatchObject({
        contents: [
          {
            uri: priorReviewUiResourceUri,
            text: '<main id="root">RAi intake</main>',
          },
        ],
      });
      expect(JSON.stringify(prior.body)).not.toContain('uiCapability');
      for (const uri of [
        reviewUiResourceUri,
        priorReviewUiResourceUri,
        previousReviewUiResourceUri,
        legacyReviewUiResourceUri,
      ]) {
        const privateQuery = await rpc(
          body('resources/read', { uri: uri + '?owner=other' }),
          mediaType,
        );
        expect(privateQuery.status).toBe(
          mediaType === 'application/json' ? 401 : 415,
        );
      }
    }
    expect(
      (
        await rpc(
          body('resources/read', { uri: 'ui://rai/private.html' }),
          'application/json',
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await rpc(
          body('resources/read', { uri: 'ui://rai/private.html' }),
          'application/octet-stream',
        )
      ).status,
    ).toBe(415);
    expect(
      (
        await rpc(
          body('tools/call', { name: 'rai_review_panel', arguments: {} }),
          'application/octet-stream',
        )
      ).status,
    ).toBe(415);
    expect(
      (
        await rpc(
          body('tools/call', { name: 'rai_review_panel', arguments: {} }),
          'application/json',
        )
      ).status,
    ).toBe(401);
    const authorized = await rpc(
      body('tools/call', { name: 'rai_review_panel', arguments: {} }),
      'application/json',
      await oauth.token(),
    );
    expect(authorized.status).toBe(200);
    expect(authorized.body.result).toMatchObject({
      structuredContent: { view: 'intake' },
    });
  } finally {
    await app.close();
  }
});

it.each([undefined, false])(
  'preserves legacy resource guards without public UI opt-in (%s)',
  async (publicReviewUi) => {
    const oauth = await mcpOAuthHarness(),
      app = Fastify({ logger: false });
    let createdServers = 0;
    registerCitationProjectMcp(app, {
      origin: 'https://rai.example',
      authorization: oauth.authorization,
      ...(publicReviewUi === undefined ? {} : { publicReviewUi }),
      createServer: () => {
        createdServers++;
        const server = new McpServer({
          name: 'legacy-tools-only',
          version: '1',
        });
        server.registerTool(
          'read_fixture',
          { inputSchema: z.strictObject({}) },
          async () => ({
            content: [{ type: 'text', text: 'read-only fixture' }],
          }),
        );
        return server;
      },
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    const address = app.server.address();
    if (!address || typeof address === 'string') throw Error('TEST_ADDRESS');
    const port = address.port,
      token = await oauth.token();
    async function rpc(
      method: string,
      mediaType: string,
      params?: Record<string, unknown>,
      bearer?: string,
    ) {
      return new Promise<{ status: number; body: Record<string, unknown> }>(
        (resolve, reject) => {
          const request = httpRequest(
            {
              hostname: '127.0.0.1',
              port,
              path: '/mcp',
              method: 'POST',
              headers: {
                host: 'rai.example',
                origin: 'https://chatgpt.com',
                'content-type': mediaType,
                accept: 'application/json, text/event-stream',
                'mcp-protocol-version': '2025-03-26',
                ...(bearer ? { authorization: 'Bearer ' + bearer } : {}),
              },
            },
            (response) => {
              const chunks: Buffer[] = [];
              response.on('data', (part: Buffer) => chunks.push(part));
              response.on('end', () => {
                try {
                  resolve({
                    status: response.statusCode ?? 0,
                    body: JSON.parse(
                      Buffer.concat(chunks).toString('utf8'),
                    ) as Record<string, unknown>,
                  });
                } catch (error) {
                  reject(error);
                }
              });
            },
          );
          request.once('error', reject);
          request.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              method,
              ...(params ? { params } : {}),
            }),
          );
        },
      );
    }
    try {
      for (const [method, params] of [
        ['resources/list', undefined],
        ['resources/read', { uri: reviewUiResourceUri }],
      ] as const) {
        expect((await rpc(method, 'application/json', params)).status).toBe(
          401,
        );
        expect(
          (await rpc(method, 'application/octet-stream', params)).status,
        ).toBe(415);
        expect(
          (await rpc(method, 'application/octet-stream', params, token)).status,
        ).toBe(415);
      }
      expect(createdServers).toBe(0);
      for (const mediaType of [
        'application/json',
        'application/octet-stream',
      ]) {
        const listed = await rpc('tools/list', mediaType);
        expect(listed.status).toBe(200);
        expect(listed.body.result).toMatchObject({
          tools: [{ name: 'read_fixture' }],
        });
      }
      expect(createdServers).toBe(2);
    } finally {
      await app.close();
    }
  },
);
