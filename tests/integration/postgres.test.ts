import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabase } from '../../src/db/client.js';
import { foundationProbe } from '../../src/db/schema/foundation.js';
import { createLogger } from '../../src/observability/logger.js';
import { createJobQueue } from '../../src/jobs/queue.js';
import { createApp } from '../../src/app.js';

let container: StartedPostgreSqlContainer | undefined;
let database: ReturnType<typeof createDatabase> | undefined;
const logger = createLogger('silent');

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  database = createDatabase(container.getConnectionUri(), 2000, logger);
});

afterAll(async () => {
  await database?.close();
  await container?.stop();
});

it('applies real migrations idempotently and executes a typed Drizzle round trip', async () => {
  if (!database) throw new Error('Database not initialized');
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
  await database.check();
  await database.db.insert(foundationProbe).values({ id: 1 });
  const rows = await database.db.select().from(foundationProbe);
  expect(rows).toHaveLength(1);
  expect(rows[0]?.id).toBe(1);
  expect(rows[0]?.createdAt).toBeInstanceOf(Date);
});

it('reports ready through the API with a real PostgreSQL probe', async () => {
  if (!database) throw new Error('Database not initialized');
  const app = createApp({ logger, readiness: database });
  try {
    const response = await app.inject('/ready');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ready' });
  } finally {
    await app.close();
  }
});

it('initializes and stops the persistent pg-boss infrastructure explicitly', async () => {
  if (!container) throw new Error('Container not initialized');
  const boss = createJobQueue(container.getConnectionUri(), logger);
  try {
    await boss.start();
    await boss.createQueue('foundation-probe');
    const jobId = await boss.send('foundation-probe', { synthetic: true });
    expect(jobId).toBeTypeOf('string');
  } finally {
    await boss.stop();
  }
});

it('bounds slow SQL and keeps the pool usable after a query timeout', async () => {
  if (!database) throw new Error('Database not initialized');
  await expect(database.db.execute(sql`select pg_sleep(4)`)).rejects.toThrow();
  await database.check();
});
