import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { expect, it } from 'vitest';
import { registerChatReviewTools } from '../../src/chatgpt-review/mcp.js';
import {
  isPublicReviewResourceRequest,
  reviewUiMimeType,
  reviewUiResourceUri,
  priorReviewUiResourceUri,
  legacyReviewUiResourceUri,
  previousReviewUiResourceUri,
} from '../../src/chatgpt-review/ui-resource.js';
import { McpAuthorizationError } from '../../src/mcp/authorization-error.js';

it('serves a document-free UI resource and a separately authenticated read-only intake render', async () => {
  const actor = { subject: '00000000-0000-4000-8000-000000000001' };
  let revoked = false;
  const scopes: string[] = [];
  const server = new McpServer({ name: 'rai-ui-contract', version: '1' });
  registerChatReviewTools(server, {
    origin: 'https://rai.example',
    html: '<!doctype html><main id="root">RAi intake</main>',
    authorize: async (scope) => {
      scopes.push(scope);
      if (revoked) throw new McpAuthorizationError(401, 'Bearer realm="RAi"');
      return actor;
    },
  });
  const client = new Client({ name: 'synthetic-ui-contract', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  try {
    const resources = await client.listResources();
    expect(resources.resources).toEqual([
      expect.objectContaining({
        uri: reviewUiResourceUri,
        mimeType: reviewUiMimeType,
      }),
      expect.objectContaining({
        uri: priorReviewUiResourceUri,
        mimeType: reviewUiMimeType,
      }),
      expect.objectContaining({
        uri: previousReviewUiResourceUri,
        mimeType: reviewUiMimeType,
      }),
      expect.objectContaining({
        uri: legacyReviewUiResourceUri,
        mimeType: reviewUiMimeType,
      }),
    ]);
    const resource = await client.readResource({ uri: reviewUiResourceUri });
    expect(resource.contents[0]).toMatchObject({
      uri: reviewUiResourceUri,
      mimeType: reviewUiMimeType,
      text: '<!doctype html><main id="root">RAi intake</main>',
      _meta: {
        ui: {
          domain: 'https://rai.example',
          csp: { connectDomains: [], resourceDomains: [] },
        },
        'openai/widgetDomain': 'https://rai.example',
        'openai/widgetCSP': {
          connect_domains: [],
          resource_domains: [],
          redirect_domains: ['https://rai.example'],
        },
      },
    });
    expect(scopes).toEqual([]);
    expect(
      (await client.readResource({ uri: priorReviewUiResourceUri }))
        .contents[0],
    ).toMatchObject({
      uri: priorReviewUiResourceUri,
      text: '<!doctype html><main id="root">RAi intake</main>',
    });
    const tool = (await client.listTools()).tools.find(
      (t) => t.name === 'rai_review_panel',
    );
    expect(tool).toMatchObject({
      annotations: { readOnlyHint: true, destructiveHint: false },
      _meta: { ui: { resourceUri: reviewUiResourceUri } },
    });
    const result = await client.callTool({
      name: 'rai_review_panel',
      arguments: {},
    });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      status: 'ok',
      view: 'intake',
    });
    expect(result.structuredContent).not.toHaveProperty('panel');
    expect(result._meta).toMatchObject({
      hostProbe: {
        mode: 'intake',
        downloadUrl: 'https://rai.example/chatgpt/download-check',
      },
    });
    expect(result._meta).not.toHaveProperty('uiCapability');
    expect(scopes).toEqual(['rai:read', 'rai:read']);
    revoked = true;
    const denied = await client.callTool({
      name: 'rai_review_panel',
      arguments: {},
    });
    expect(denied.isError).toBe(true);
    expect(denied.structuredContent).toBeUndefined();
    expect(denied._meta).toMatchObject({
      'mcp/www_authenticate': ['Bearer realm="RAi"'],
    });
    const stillPublic = await client.readResource({ uri: reviewUiResourceUri });
    expect(stillPublic.contents[0]).not.toHaveProperty('uiCapability');
    const legacy = await client.readResource({
      uri: legacyReviewUiResourceUri,
    });
    expect(legacy.contents[0]).toMatchObject({
      uri: legacyReviewUiResourceUri,
      mimeType: reviewUiMimeType,
      text: '<!doctype html><main id="root">RAi intake</main>',
    });
    expect(legacy.contents[0]).not.toHaveProperty('uiCapability');
    expect(legacy.contents[0]).not.toHaveProperty('panel');
    const previous = await client.readResource({
      uri: previousReviewUiResourceUri,
    });
    expect(previous.contents[0]).toMatchObject({
      uri: previousReviewUiResourceUri,
      mimeType: reviewUiMimeType,
      text: '<!doctype html><main id="root">RAi intake</main>',
    });
    expect(previous.contents[0]).not.toHaveProperty('uiCapability');
    expect(previous.contents[0]).not.toHaveProperty('panel');
  } finally {
    await client.close();
    await server.close();
  }
});

it('allows only the exact static UI resource into anonymous discovery', () => {
  const request = (method: string, params?: Record<string, unknown>) => ({
    jsonrpc: '2.0',
    id: 1,
    method,
    ...(params ? { params } : {}),
  });
  expect(isPublicReviewResourceRequest(request('resources/list'))).toBe(true);
  expect(
    isPublicReviewResourceRequest(
      request('resources/read', { uri: priorReviewUiResourceUri }),
    ),
  ).toBe(true);
  expect(
    isPublicReviewResourceRequest(
      request('resources/read', { uri: reviewUiResourceUri }),
    ),
  ).toBe(true);
  expect(
    isPublicReviewResourceRequest(
      request('resources/read', { uri: previousReviewUiResourceUri }),
    ),
  ).toBe(true);
  expect(
    isPublicReviewResourceRequest(
      request('resources/read', { uri: legacyReviewUiResourceUri }),
    ),
  ).toBe(true);
  for (const uri of [
    'ui://rai/private-draft.html',
    reviewUiResourceUri + '?owner=other',
    priorReviewUiResourceUri + '?owner=other',
    previousReviewUiResourceUri + '?owner=other',
    legacyReviewUiResourceUri + '?owner=other',
    'file:///draft.pdf',
  ])
    expect(
      isPublicReviewResourceRequest(request('resources/read', { uri })),
    ).toBe(false);
  expect(
    isPublicReviewResourceRequest(
      request('tools/call', { name: 'rai_review_panel' }),
    ),
  ).toBe(false);
  expect(isPublicReviewResourceRequest(request('resources/read'))).toBe(false);
});
