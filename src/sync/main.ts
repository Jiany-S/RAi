import { loadConfig } from '../security/config.js';
import {
  assertNoReviewCredential,
  ReviewCredentialError,
} from '../security/review-credential.js';

async function main() {
  assertNoReviewCredential(process.env);
  if (process.argv.includes('--initialize')) {
    const connectionString = process.env.DATABASE_URL;
    if (
      !connectionString ||
      !URL.canParse(connectionString) ||
      !['postgres:', 'postgresql:'].includes(new URL(connectionString).protocol)
    )
      throw new Error('INVALID_DATABASE_CONFIGURATION');
    const { initializeSyncQueue } = await import('./worker.js');
    await initializeSyncQueue(connectionString);
    process.stdout.write(
      'Sync queues initialized. Apply runtime role grants next.\n',
    );
    return;
  }
  const config = loadConfig(process.env);
  const [
    { createDatabase },
    { createLogger },
    { composeHosted },
    { composeConnected },
    { startSyncWorker },
  ] = await Promise.all([
    import('../db/client.js'),
    import('../observability/logger.js'),
    import('../identity/composition.js'),
    import('../connected.js'),
    import('./worker.js'),
  ]);
  if (
    !config.RAI_WORKER_ENABLED ||
    !config.RAI_SOURCE_ACCESS_ENABLED ||
    config.RAI_AUTH_MODE !== 'oidc'
  )
    throw new Error('SYNC_DISABLED');
  const logger = createLogger(config.LOG_LEVEL),
    database = createDatabase(
      config.DATABASE_URL,
      config.DB_TIMEOUT_MS,
      logger,
    );
  const hosted = composeHosted(database, config)!;
  const connected = composeConnected(database, config, hosted);
  try {
    await database.checkSchema(
      ['sync_preferences', 'sync_attempts', 'sync_daily_budgets'],
      11,
    );
    if (config.RAI_DEPLOYMENT !== 'local') await database.checkRuntimeRole();
    const worker = await startSyncWorker({
      connectionString: config.DATABASE_URL,
      repository: connected.sync,
      connections: hosted.connections,
      documents: connected.documents,
      logger,
    });
    let stopping = false;
    const stop = async () => {
      if (stopping) return;
      stopping = true;
      await worker.stop();
      await database.close();
    };
    process.once('SIGINT', () => void stop());
    process.once('SIGTERM', () => void stop());
    logger.info({ event: 'sync_startup' });
  } catch {
    await database.close();
    throw new Error('SYNC_STARTUP_FAILED');
  }
}
main().catch((error: unknown) => {
  process.stderr.write(
    JSON.stringify(
      error instanceof ReviewCredentialError
        ? { event: 'sync_startup', code: error.code, message: error.message }
        : { event: 'sync_startup', errorCode: 'SYNC_STARTUP_FAILED' },
    ) + '\n',
  );
  process.exitCode = 1;
});
