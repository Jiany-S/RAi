import { loadConfig } from '../security/config.js';
import {
  ReviewCredentialError,
  assertNoReviewCredential,
} from '../security/review-credential.js';

// Config is validated before serving. stdout belongs exclusively to MCP.
async function main(): Promise<void> {
  assertNoReviewCredential(process.env);
  const config = loadConfig(process.env);
  // Remote OAuth is a separate transport (#42); never reuse a browser identity in stdio.
  if (config.RAI_AUTH_MODE !== 'local') throw new Error('LOCAL_STDIO_ONLY');
  const [
    { StdioServerTransport },
    { createMcpServer },
    { createDatabase },
    { composePlatform },
    { createLogger },
    { destination },
  ] = await Promise.all([
    import('@modelcontextprotocol/sdk/server/stdio.js'),
    import('./server.js'),
    import('../db/client.js'),
    import('../composition.js'),
    import('../observability/logger.js'),
    import('pino'),
  ]);
  const logger = createLogger(config.LOG_LEVEL, destination(2));
  const database = createDatabase(
    config.DATABASE_URL,
    config.DB_TIMEOUT_MS,
    logger,
  );
  const { platform, authenticator } = composePlatform(database, config, logger);
  const actor = config.RAI_MCP_TOKEN
    ? authenticator.authenticate('Bearer ' + config.RAI_MCP_TOKEN)
    : undefined;
  const server = createMcpServer({ platform, ...(actor ? { actor } : {}) });
  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    const deadline = setTimeout(
      () => process.exit(1),
      config.SHUTDOWN_TIMEOUT_MS,
    );
    deadline.unref();
    try {
      await server.close();
      await database.close();
    } finally {
      clearTimeout(deadline);
    }
  };
  server.server.onclose = () => {
    void close();
  };
  process.once('SIGINT', () => {
    void close();
  });
  process.once('SIGTERM', () => {
    void close();
  });
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  process.stderr.write(
    JSON.stringify(
      error instanceof ReviewCredentialError
        ? {
            event: 'mcp_startup_failed',
            code: error.code,
            message: error.message,
          }
        : { event: 'mcp_startup_failed', code: 'STARTUP_FAILED' },
    ) + '\n',
  );
  process.exitCode = 1;
});
