import { expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createApp } from '../../src/app.js';
import { createMcpServer } from '../../src/mcp/server.js';
import { createAuthenticator } from '../../src/security/auth.js';
import { createLogger } from '../../src/observability/logger.js';
import { harness, profile, alice, aliceToken } from '../helpers/platform.js';

it('creates through REST, reads and updates through MCP, then reads the same state over REST', async () => {
  const { platform } = harness();
  const app = createApp({
    logger: createLogger('silent'),
    readiness: { async check() {} },
    platform,
    authenticator: createAuthenticator([{ ...alice, token: aliceToken }]),
  });
  const server = createMcpServer({ platform, actor: alice });
  const client = new Client({ name: 'platform-test', version: '1.0.0' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const headers = {
    authorization: 'Bearer ' + aliceToken,
    'x-correlation-id': 'synthetic-e2e',
  };
  try {
    await server.connect(st);
    await client.connect(ct);
    const created = await app.inject({
      method: 'POST',
      url: '/v1/projects',
      headers,
      payload: profile,
    });
    expect(created.statusCode).toBe(201);
    expect(created.headers['x-run-id']).toMatch(/^[a-f0-9-]{36}$/);
    expect(created.headers['x-correlation-id']).toBe('synthetic-e2e');
    const id = created.json<{ id: string }>().id;
    const result = await client.callTool({
      name: 'rai_project_get',
      arguments: { projectId: id },
    });
    expect(result.structuredContent).toEqual(created.json());
    const changed = await client.callTool({
      name: 'rai_project_update',
      arguments: {
        ...profile,
        projectId: id,
        expectedVersion: 1,
        title: 'Revised through MCP',
      },
    });
    expect(changed.isError).toBeUndefined();
    const read = await app.inject({ url: '/v1/projects/' + id, headers });
    expect(read.json()).toMatchObject({
      title: 'Revised through MCP',
      version: 2,
    });
    const unavailable = await app.inject({
      method: 'POST',
      url: '/v1/projects/' + id + '/radar',
      headers,
      payload: { mode: 'offline' },
    });
    expect(unavailable.statusCode).toBe(501);
    expect(unavailable.json().code).toBe('WORKFLOW_UNAVAILABLE');
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toHaveLength(9);
    expect(tools.some((name) => /send|delete|document_edit/.test(name))).toBe(
      false,
    );
    expect(
      (
        await client.callTool({
          name: 'rai_research_radar',
          arguments: { projectId: id, mode: 'live' },
        })
      ).isError,
    ).toBe(true);
  } finally {
    await app.close();
    await client.close();
    await server.close();
  }
});
