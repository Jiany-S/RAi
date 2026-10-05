import { PgBoss } from 'pg-boss';
import type { Logger } from 'pino';

/** Explicit lifecycle; no worker, schedule, or workflow is started here.
 * pg-boss owns its own schema, created only by boss.start().
 * Future queues must define retries, expiry, dead letters, and idempotency.
 */
export function createJobQueue(
  connectionString: string,
  logger: Logger,
): PgBoss {
  const boss = new PgBoss({ connectionString });
  boss.on('error', () => {
    logger.error({ event: 'job_error', errorCode: 'JOB_ERROR' });
  });
  return boss;
}
