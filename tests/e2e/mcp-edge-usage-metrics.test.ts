import Fastify from 'fastify';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { registerCitationProjectMcp } from '../../src/citation-projects/remote-mcp.js';
import { registerOwnedReviewTools } from '../../src/citation-projects/review-mcp.js';
import type { OwnedReviewSessions } from '../../src/citation-projects/owned-review.js';
import { OwnedReviewError } from '../../src/citation-projects/review-contracts.js';
import type { UsageObservation } from '../../src/observability/usage-metrics.js';
import { mcpOAuthHarness } from '../helpers/mcp-oauth.js';

describe('usage metrics outside RAi tool handlers', () => {
  async function edge(usage?: { observe(o: UsageObservation): void }) {
    const h = await mcpOAuthHarness();
    const app = Fastify();
    registerCitationProjectMcp(app, {
      origin: 'https://rai.example',
      authorization: h.authorization,
      ...(usage ? { usage } : {}),
      createServer: (authorize) => {
        const server = new McpServer({ name: 'usage-edge', version: '1' });
        server.registerTool(
          'rai_review_list',
          { inputSchema: z.strictObject({ limit: z.int().min(1).max(5) }) },
          async () => {
            await authorize('rai:read');
            return { content: [{ type: 'text', text: 'Synthetic list.' }] };
          },
        );
        server.registerTool(
          'rai_project_review_save',
          { inputSchema: z.strictObject({}) },
          async () => ({
            content: [{ type: 'text', text: 'Synthetic save.' }],
          }),
        );
        return server;
      },
    });
    const read = 'Bearer ' + (await h.token({ scope: 'rai:read' }));
    const write = 'Bearer ' + (await h.token());
    const call = (
      name: string,
      args: Record<string, unknown>,
      authorization?: string,
    ) =>
      app.inject({
        method: 'POST',
        url: '/mcp',
        headers: {
          host: 'rai.example',
          origin: 'https://chatgpt.com',
          ...(authorization ? { authorization } : {}),
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
        },
        payload: {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: args },
        },
      });
    const journey = async () => [
      await call('rai_review_list', { limit: 2 }, read),
      await call('rai_review_list', { limit: 'many' }, read),
      await call('rai_review_missing', {}, write),
      await call('Not A Tool', {}, write),
      await call('rai_review_list', { limit: 2 }),
      await call('rai_project_review_save', {}, read),
    ];
    return { app, journey };
  }

  it('records refusals the handlers never see, without changing responses', async () => {
    const seen: UsageObservation[] = [];
    const observed = await edge({ observe: (o) => seen.push(o) });
    const plain = await edge();
    try {
      const withUsage = await observed.journey();
      const without = await plain.journey();
      expect(withUsage.map((r) => r.statusCode)).toEqual([
        200, 200, 200, 200, 401, 403,
      ]);
      expect(without.map((r) => r.statusCode)).toEqual(
        withUsage.map((r) => r.statusCode),
      );
      expect(without.map((r) => r.body)).toEqual(withUsage.map((r) => r.body));
      expect(
        seen.map((o) => [o.tool, o.errorCode, o.subject !== undefined]),
      ).toEqual([
        ['rai_review_list', 'INVALID_ARGUMENTS', true],
        ['rai_unknown_tool', 'TOOL_NOT_FOUND', true],
        ['rai_unknown_tool', 'TOOL_NOT_FOUND', true],
        ['rai_review_list', 'UNAUTHORIZED', false],
        ['rai_project_review_save', 'FORBIDDEN', false],
      ]);
      for (const o of seen) expect(o.durationMs).toBeGreaterThanOrEqual(0);
    } finally {
      await observed.app.close();
      await plain.app.close();
    }
  });

  it('redacts unregistered names even when authentication refuses first', async () => {
    const seen: UsageObservation[] = [];
    const observed = await edge({ observe: (o) => seen.push(o) });
    try {
      const response = await observed.app.inject({
        method: 'POST',
        url: '/mcp',
        headers: {
          host: 'rai.example',
          origin: 'https://chatgpt.com',
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        payload: {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'rai_private_manuscript_title', arguments: {} },
        },
      });
      expect(response.statusCode).toBe(401);
      expect(seen).toMatchObject([
        { tool: 'rai_unknown_tool', errorCode: 'UNAUTHORIZED' },
      ]);
      expect(JSON.stringify(seen)).not.toContain('private_manuscript');
    } finally {
      await observed.app.close();
    }
  });

  it('keeps responses when the recorder throws', async () => {
    const observed = await edge({
      observe() {
        throw new Error('recorder failure');
      },
    });
    try {
      expect((await observed.journey()).map((r) => r.statusCode)).toEqual([
        200, 200, 200, 200, 401, 403,
      ]);
    } finally {
      await observed.app.close();
    }
  });
});

it('records owned-review tool calls with a review reference and safe error codes', async () => {
  const reviewId = 'a'.repeat(32),
    revision = 'b'.repeat(64);
  const subject = '0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e';
  let fail = false;
  const reviews = {
    surfaceVersion: 'owned-review@3',
    async checkpoint() {
      if (fail) throw new OwnedReviewError('OWNED_REVIEW_STALE');
      return { saved: true };
    },
    async assertCurrent() {},
  } as unknown as OwnedReviewSessions;
  const seen: UsageObservation[] = [];
  const server = new McpServer({ name: 'usage-owned', version: '1' });
  registerOwnedReviewTools(server, {
    reviews,
    authorize: async () => ({ subject }),
    usage: { observe: (o) => seen.push(o) },
  });
  const client = new Client({ name: 'usage-owned', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  try {
    const ok = await client.callTool({
      name: 'rai_project_review_save',
      arguments: { reviewId, revision },
    });
    expect(ok.isError).not.toBe(true);
    fail = true;
    const refused = await client.callTool({
      name: 'rai_project_review_save',
      arguments: { reviewId, revision },
    });
    expect(refused.isError).toBe(true);
    expect(
      seen.map((o) => [o.tool, o.subject, o.reviewRef, o.errorCode]),
    ).toEqual([
      ['rai_project_review_save', subject, reviewId, undefined],
      ['rai_project_review_save', subject, reviewId, 'OWNED_REVIEW_STALE'],
    ]);
  } finally {
    await client.close();
  }
});
