import Fastify from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { expect, it } from 'vitest';
import { registerCitationProjectMcp } from '../../src/citation-projects/remote-mcp.js';
import { registerChatReviewTools } from '../../src/chatgpt-review/mcp.js';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { createMemoryChatReviewStore } from '../../src/chatgpt-review/state.js';
import { chatRecordInput } from '../../src/chatgpt-review/workflow-contracts.js';
import { chatAccess } from '../helpers/chatgpt-review.js';
import { mcpOAuthHarness } from '../helpers/mcp-oauth.js';
import { sourceFiles } from '../helpers/owned-review.js';
import { alice } from '../helpers/platform.js';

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

it('resumes one unit at a time from the same checkpoint after an oversized adaptive save', async () => {
  const h = await mcpOAuthHarness();
  const app = Fastify();
  const claims = [
    'First source claim',
    'Second source claim',
    'Third source claim',
    'Fourth source claim',
    'Fifth source claim',
  ];
  const access = await chatAccess('latex', {
    ...sourceFiles,
    'sections/method.tex': Array.from(
      { length: 100 },
      (_, i) => `Observation ${i + 1}. ${claims.join('. ')}.`,
    ).join('\n\n'),
  });
  access.project.ownerId = alice.subject;
  const reviews = createChatReviewService({
    store: createMemoryChatReviewStore(),
    snapshots: {
      async getCurrentReviewSnapshot(owner, project, snapshot) {
        if (
          owner === alice.subject &&
          project === access.project.id &&
          snapshot === access.snapshot.id
        )
          return access;
      },
    },
  });
  registerCitationProjectMcp(app, {
    origin: 'https://rai.example',
    authorization: h.authorization,
    createServer(authorize, signal) {
      const server = new McpServer({ name: 'adaptive-recovery', version: '1' });
      registerChatReviewTools(server, { reviews, authorize, signal });
      return server;
    },
  });
  const headers = {
    host: 'rai.example',
    accept: 'application/json, text/event-stream',
    'content-type': 'application/json',
    authorization: 'Bearer ' + (await h.token()),
  };
  const send = (name: string, args: Record<string, unknown>) =>
    app.inject({
      method: 'POST',
      url: '/mcp',
      headers,
      payload: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      },
    });
  type Work = {
    batch: { id: string; units: { id: string }[] };
    review: {
      ref: { handle: string; version: number };
      progress: { assessed: number };
      traversal: {
        nextAction: {
          arguments: {
            handle: string;
            expectedVersion: number;
            batchId: string;
            includeNextBatch: boolean;
          };
        };
      };
    };
  };
  async function call(name: string, args: Record<string, unknown>) {
    const response = await send(name, args);
    expect(response.statusCode, response.body).toBe(200);
    const { result } = response.json<{
      result: { isError?: boolean; structuredContent: { result: Work } };
    }>();
    expect(result.isError).not.toBe(true);
    return result.structuredContent.result;
  }
  try {
    const { review } = await call('rai_review_open', {
      projectId: access.project.id,
      snapshotId: access.snapshot.id,
    });
    const { handle } = review.ref;
    const first = await call('rai_review_work', { handle });
    expect(first.batch.units).toHaveLength(5);
    const adaptive = await call('rai_review_record', {
      ...first.review.traversal.nextAction.arguments,
      assessments: first.batch.units.map(({ id }) => ({
        unitId: id,
        findings: [],
      })),
    });
    expect(adaptive.batch.units.length).toBeGreaterThan(5);
    const assessments = adaptive.batch.units.map(({ id }) => ({
      unitId: id,
      findings: claims.map((claim) => ({
        claim,
        kind: 'uncited-claim',
        reason: '資料檢查'.repeat(450),
        ambiguous: false,
      })),
    }));
    const save = adaptive.review.traversal.nextAction.arguments;
    expect(Buffer.byteLength(JSON.stringify(assessments))).toBeGreaterThan(
      256 * 1024,
    );
    expect(chatRecordInput.safeParse({ ...save, assessments }).success).toBe(
      true,
    );
    const denied = await send('rai_review_record', { ...save, assessments });
    expect(denied.statusCode).toBe(413);
    expect(denied.json()).toMatchObject({
      code: 'MCP_BODY_TOO_LARGE',
      message: expect.stringContaining(
        'rai_review_work with the same handle and maxUnits:1',
      ),
    });
    const recovery = await call('rai_review_work', { handle, maxUnits: 1 });
    expect(recovery.review.ref).toEqual(adaptive.review.ref);
    expect(recovery.review.progress.assessed).toBe(5);
    expect(recovery.batch.units).toEqual(adaptive.batch.units.slice(0, 1));
    expect(recovery.batch.id).not.toBe(adaptive.batch.id);
    const truncated = await send('rai_review_record', {
      ...save,
      assessments: assessments.slice(0, 1),
    });
    const refusal = truncated.json<{
      result: { isError: boolean; content: { text: string }[] };
    }>().result;
    expect(refusal.isError).toBe(true);
    expect(JSON.parse(refusal.content[0]!.text)).toMatchObject({
      status: 'error',
      code: 'REVIEW_INVALID_INPUT',
    });
    const recoverySave = recovery.review.traversal.nextAction.arguments;
    expect(recoverySave.includeNextBatch).toBe(false);
    const saved = await call('rai_review_record', {
      ...recoverySave,
      assessments: assessments.slice(0, 1),
    });
    expect(saved.review.progress.assessed).toBe(6);
    const next = await call('rai_review_work', { handle, maxUnits: 1 });
    expect(next.batch.units).toEqual(adaptive.batch.units.slice(1, 2));
  } finally {
    await app.close();
  }
});
