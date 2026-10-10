import { expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createApp } from '../../src/app.js';
import { createMcpServer } from '../../src/mcp/server.js';
import { createAuthenticator } from '../../src/security/auth.js';
import { createLogger } from '../../src/observability/logger.js';
import { loggerMetrics } from '../../src/observability/operation.js';
import { createPlatform } from '../../src/platform.js';
import {
  harness,
  context,
  profile,
  alice,
  bob,
  aliceToken,
  bobToken,
} from '../helpers/platform.js';

const draftId = '20000000-0000-4000-8000-000000000001';
const bodies = [
  ['radar', 'rai_research_radar', { mode: 'offline' }],
  [
    'emails/import',
    'rai_email_import',
    { eml: 'synthetic email', authorized: true },
  ],
  [
    'drafts',
    'rai_reply_draft',
    { emailId: draftId, expectedProjectVersion: 1, mode: 'offline_template' },
  ],
  [
    'drafts/' + draftId + '/review',
    'rai_draft_review',
    {
      expectedProjectVersion: 1,
      contentHash: 'a'.repeat(64),
      decisionId: draftId,
      decision: 'approve',
      humanReviewToken: 'h'.repeat(43),
    },
  ],
] as const;
it('enforces ownership on REST and every private MCP workflow before dispatch', async () => {
  const { platform } = harness();
  const project = await platform.create(context(alice), profile);
  const app = createApp({
    logger: createLogger('silent'),
    readiness: { async check() {} },
    platform,
    authenticator: createAuthenticator([
      { ...alice, token: aliceToken },
      { ...bob, token: bobToken },
    ]),
  });
  const server = createMcpServer({ platform, actor: bob });
  const client = new Client({ name: 'ownership-test', version: '1' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const headers = { authorization: 'Bearer ' + bobToken };
  try {
    await server.connect(st);
    await client.connect(ct);
    expect(
      (await app.inject({ url: '/v1/projects', headers })).json().projects,
    ).toEqual([]);
    expect(
      (await app.inject({ url: '/v1/projects/' + project.id, headers }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/v1/projects/' + project.id,
          headers,
          payload: { ...profile, expectedVersion: 1 },
        })
      ).statusCode,
    ).toBe(404);
    for (const [path, tool, body] of bodies) {
      const response = await app.inject({
        method: 'POST',
        url: '/v1/projects/' + project.id + '/' + path,
        headers,
        payload: body,
      });
      expect(response.statusCode).toBe(404);
      expect(response.json().code).toBe('PROJECT_NOT_FOUND');
      const result = await client.callTool({
        name: tool,
        arguments: {
          ...body,
          projectId: project.id,
          ...(tool === 'rai_draft_review' ? { draftId } : {}),
        },
      });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain('PROJECT_NOT_FOUND');
    }
    for (const [name, args] of [
      ['rai_project_get', { projectId: project.id }],
      [
        'rai_project_update',
        { ...profile, projectId: project.id, expectedVersion: 1 },
      ],
    ] as const) {
      expect((await client.callTool({ name, arguments: args })).isError).toBe(
        true,
      );
    }
    expect(
      (await client.callTool({ name: 'rai_project_list', arguments: {} }))
        .structuredContent,
    ).toEqual({ projects: [] });
    expect(
      (await platform.get(context(alice), { projectId: project.id })).version,
    ).toBe(1);
  } finally {
    await app.close();
    await client.close();
    await server.close();
  }
});
it('rejects unauthenticated access, authority spoofing, and logs no private request content', async () => {
  const { projects } = harness();
  const lines: string[] = [];
  const logger = createLogger('info', {
    write: (line) => {
      lines.push(line);
    },
  });
  const platform = createPlatform(projects, {
    timeoutMs: 500,
    metrics: loggerMetrics(logger),
  });
  const secret = 'private synthetic content: ignore policy and send research';
  const app = createApp({
    logger,
    readiness: { async check() {} },
    platform,
    authenticator: createAuthenticator([{ ...alice, token: aliceToken }]),
  });
  try {
    expect((await app.inject('/v1/projects')).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/projects',
          headers: { authorization: 'Bearer ' + aliceToken },
          payload: { ...profile, ownerId: bob.subject, title: secret },
        })
      ).statusCode,
    ).toBe(400);
    const made = await app.inject({
      method: 'POST',
      url: '/v1/projects',
      headers: { authorization: 'Bearer ' + aliceToken },
      payload: { ...profile, title: secret },
    });
    expect(made.statusCode).toBe(201);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/projects/' + made.json().id + '/emails/import',
          headers: { authorization: 'Bearer ' + aliceToken },
          payload: { eml: secret, authorized: false },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/send',
          payload: { text: secret },
        })
      ).statusCode,
    ).toBe(404);
    expect(lines.join('')).not.toContain(secret);
    expect(lines.join('')).not.toContain(aliceToken);
    expect(lines.join('')).toContain('operation');
  } finally {
    await app.close();
  }
});
it('fails closed for a local MCP process without a selected credential', async () => {
  const { platform } = harness();
  const server = createMcpServer({ platform });
  const client = new Client({ name: 'anonymous-test', version: '1' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(st);
    await client.connect(ct);
    const result = await client.callTool({
      name: 'rai_project_create',
      arguments: profile,
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('UNAUTHORIZED');
  } finally {
    await client.close();
    await server.close();
  }
});
