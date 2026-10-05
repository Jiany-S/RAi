import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabase } from './client.js';
import { createLogger } from '../observability/logger.js';
import { loadConfig } from '../security/config.js';

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const logger = createLogger(config.LOG_LEVEL);
  const database = createDatabase(
    config.DATABASE_URL,
    config.DB_TIMEOUT_MS,
    logger,
  );
  try {
    await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
    logger.info(
      { event: 'operation', outcome: 'success' },
      'Migrations complete',
    );
  } finally {
    await database.close();
  }
}

main().catch(() => {
  process.stderr.write(
    '{"event":"migration_failed","code":"MIGRATION_FAILED"}\n',
  );
  process.exitCode = 1;
});
