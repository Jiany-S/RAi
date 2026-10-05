import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getHealth } from '../health.js';

export function createMcpServer(): McpServer {
  const server = new McpServer({ name: 'rai', version: '0.1.0' });
  server.registerTool(
    'rai_health',
    {
      description:
        'Return RAi process liveness. Does not query providers or private data.',
      inputSchema: {},
      outputSchema: { status: z.literal('ok'), service: z.literal('rai') },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const health = getHealth();
      return {
        content: [{ type: 'text', text: JSON.stringify(health) }],
        structuredContent: { ...health },
      };
    },
  );
  return server;
}
