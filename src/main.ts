import { createApp } from './app.js';
import { createDatabase } from './db/client.js';
import { createLogger } from './observability/logger.js';
import { ConfigurationError, loadConfig } from './security/config.js';
import { composePlatform } from './composition.js';
import {
  ReviewCredentialError,
  assertNoReviewCredential,
} from './security/review-credential.js';

async function main(): Promise<void> {
  assertNoReviewCredential(process.env);
  const config = loadConfig(process.env);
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
                ...(config.RAI_MCP_ENABLED ? ['mcp_authorizations'] : []),
              ],
              config.RAI_MCP_ENABLED ? 8 : 7,
            );
            if (config.RAI_DEPLOYMENT !== 'local')
              await database.checkRuntimeRole();
          },
        }
      : database,
    ...composePlatform(database, config, logger),
    hosted,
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
