import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpServer } from './server.js';
import { loadConfig } from '../security/config.js';

// Config is validated before serving. stdout belongs exclusively to MCP.
async function main(): Promise<void> {
  loadConfig(process.env);
  const server = createMcpServer();
  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    await server.close();
  };
  process.once('SIGINT', () => {
    void close();
  });
  process.once('SIGTERM', () => {
    void close();
  });
  await server.connect(new StdioServerTransport());
}

main().catch(() => {
  process.stderr.write(
    '{"event":"mcp_startup_failed","code":"STARTUP_FAILED"}\n',
  );
  process.exitCode = 1;
});
