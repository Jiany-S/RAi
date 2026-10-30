import { ConfigurationError, loadConfig } from './security/config.js';
import {
  ReviewCredentialError,
  assertNoReviewCredential,
} from './security/review-credential.js';

async function main(): Promise<void> {
  assertNoReviewCredential(process.env);
  const config = loadConfig(process.env);
  // Refuse a misplaced review secret before loading any server/provider runtime.
  const [
    { createApp },
    { createDatabase },
    { createLogger },
    { composePlatform },
    { composeConnected },
    { createLiveWorkspace },
  ] = await Promise.all([
    import('./app.js'),
    import('./db/client.js'),
    import('./observability/logger.js'),
    import('./composition.js'),
    import('./connected.js'),
    import('./workspace/live.js'),
  ]);
  const logger = createLogger(config.LOG_LEVEL);
  const database = createDatabase(
    config.DATABASE_URL,
    config.DB_TIMEOUT_MS,
    logger,
  );
  const hosted =
    config.RAI_AUTH_MODE === 'oidc'
      ? (await import('./identity/composition.js')).composeHosted(
          database,
          config,
        )
      : undefined;
  const connected = hosted
    ? composeConnected(database, config, hosted)
    : undefined;
  const platform = composePlatform(
    database,
    config,
    logger,
    connected ? { memory: connected.memory } : {},
  );
  const workspace =
    hosted && connected && config.RAI_WORKSPACE_ENABLED
      ? createLiveWorkspace({
          pool: database.pool,
          platform: platform.platform,
          identity: hosted.identity,
          connections: hosted.connections,
          memory: connected.memory,
          documents: connected.documents,
          sync: connected.sync,
          origin: hosted.origin,
          sourceAccess: config.RAI_SOURCE_ACCESS_ENABLED,
        })
      : undefined;
  const app = createApp({
    logger,
    readiness: hosted
      ? {
          check: async () => {
            await database.checkSchema(
              [
                'users',
                'user_identities',
                'browser_sessions',
                'login_transactions',
                'research_connections',
                'selected_documents',
                'document_selections',
                'memory_proposals',
                'memory_decisions',
                'sync_preferences',
                'sync_attempts',
                'sync_daily_budgets',
                ...(config.RAI_MCP_ENABLED ? ['mcp_authorizations'] : []),
              ],
              11,
            );
            if (config.RAI_DEPLOYMENT !== 'local')
              await database.checkRuntimeRole();
          },
        }
      : database,
    ...platform,
    hosted,
    workspace,
    sources: connected
      ? { ...connected, enabled: config.RAI_SOURCE_ACCESS_ENABLED }
      : undefined,
  });
  let shuttingDown = false;

  async function shutdown(): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ event: 'shutdown' });
    const deadline = setTimeout(() => {
      logger.fatal({ event: 'shutdown', errorCode: 'SHUTDOWN_TIMEOUT' });
      process.exit(1);
    }, config.SHUTDOWN_TIMEOUT_MS);
    deadline.unref();
    try {
      await app.close();
      await database.close();
    } catch {
      logger.error({ event: 'shutdown', errorCode: 'SHUTDOWN_FAILED' });
      process.exitCode = 1;
    } finally {
      clearTimeout(deadline);
    }
  }

  process.once('SIGINT', () => {
    void shutdown();
  });
  process.once('SIGTERM', () => {
    void shutdown();
  });
  try {
    await app.listen({ host: config.HOST, port: config.PORT });
    logger.info({ event: 'startup' });
  } catch {
    await shutdown();
    throw new Error('STARTUP_FAILED');
  }
}

main().catch((error: unknown) => {
  const safeError =
    error instanceof ConfigurationError
      ? { event: 'startup', code: error.code, fields: error.fields }
      : error instanceof ReviewCredentialError
        ? { event: 'startup', code: error.code, message: error.message }
        : { event: 'startup', code: 'STARTUP_FAILED' };
  process.stderr.write(`${JSON.stringify(safeError)}\n`);
  process.exitCode = 1;
});
