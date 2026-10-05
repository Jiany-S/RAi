import { expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../../src/mcp/server.js';
import { getHealth } from '../../src/health.js';

it('exposes only rai_health through the official MCP client/server', async () => {
  const server = createMcpServer();
  const client = new Client({ name: 'foundation-test', version: '1.0.0' });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual([
      'rai_health',
    ]);
    const result = await client.callTool({ name: 'rai_health', arguments: {} });
    expect(result.structuredContent).toEqual(getHealth());
  } finally {
    await client.close();
    await server.close();
  }
});
