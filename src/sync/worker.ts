import { PgBoss } from 'pg-boss';
import type { Logger } from 'pino';
import type {
  DocumentConnections,
  createDocumentService,
} from '../documents/service.js';
import { DocumentError } from '../documents/contracts.js';
import { DocumentExtractionError } from '../documents/extract.js';
import { GoogleDriveError } from '../connectors/google-drive/index.js';
import { ApplicationError } from '../domain/errors.js';
import {
  SYNC_QUEUE,
  SYNC_DEAD_LETTER,
  SyncError,
  syncPayloadSchema,
  type SyncPayload,
} from './contracts.js';
import type { SyncRepository } from './postgres.js';

/** Run as the migration owner, once per environment. Runtime workers never migrate. */
export async function initializeSyncQueue(connectionString: string) {
  const boss = new PgBoss({
    connectionString,
    application_name: 'rai-sync-init',
  });
  boss.on('error', () => {});
  try {
    await boss.start();
    await boss.createQueue(SYNC_DEAD_LETTER, {
      retryLimit: 0,
      retentionSeconds: 86400,
      deleteAfterSeconds: 86400,
    });
    await boss.createQueue(SYNC_QUEUE, {
      retryLimit: 2,
      retryDelay: 60,
      retryBackoff: true,
      retryDelayMax: 300,
      expireInSeconds: 45,
      retentionSeconds: 86400,
      deleteAfterSeconds: 86400,
      deadLetter: SYNC_DEAD_LETTER,
    });
  } finally {
    await boss.stop({ graceful: true, timeout: 5000 });
  }
}
export function createSyncHandler(options: {
  repository: Pick<SyncRepository, 'claim' | 'cancel' | 'finish'>;
  connections: Pick<DocumentConnections, 'credential'>;
  documents: Pick<ReturnType<typeof createDocumentService>, 'syncGoogle'>;
}) {
  return async (raw: unknown, signal: AbortSignal) => {
    const parsed = syncPayloadSchema.safeParse(raw);
    if (!parsed.success) throw new Error('SYNC_INVALID_JOB');
    const p = parsed.data,
      actor = { subject: p.ownerId };
    let claimed;
    try {
      claimed = await options.repository.claim(p);
    } catch (error) {
      if (error instanceof SyncError && error.code === 'NOT_FOUND') return;
      if (error instanceof SyncError && error.code === 'AUTHORITY_CHANGED') {
        await options.repository.cancel(p);
        return;
      }
      throw new Error('SYNC_RETRY');
    }
    if (!claimed) return;
    const bounded = AbortSignal.any([signal, AbortSignal.timeout(30000)]);
    try {
      bounded.throwIfAborted();
      // The claim checks owner/selection/consent/epoch before refreshing an expired grant.
      const grant = await options.connections.credential(actor, p.connectionId);
      if (grant.epoch !== p.epoch) throw new SyncError('AUTHORITY_CHANGED');
      bounded.throwIfAborted();
      const output = await options.documents.syncGoogle(actor, p.selectionId, {
        signal: bounded,
        deadlineAt: Date.now() + 30000,
        selectionRevision: claimed.selectionRevision,
      });
      const state =
        output.status === 'deleted' || output.status === 'unsupported'
          ? 'partial'
          : 'document' in output && output.document.status === 'partial'
            ? 'partial'
            : 'succeeded';
      await options.repository.finish(
        p,
        claimed.leaseId,
        state,
        state === 'partial' ? 'SOURCE_UNAVAILABLE' : null,
      );
    } catch (error) {
      const extractionFailed = error instanceof DocumentExtractionError;
      const operationStopped =
        error instanceof DocumentError &&
        ['CANCELLED', 'TIMED_OUT'].includes(error.code);
      if (extractionFailed || operationStopped) {
        // The confirmed-source invalidation fences this attempt's old selection
        // revision. Finish it visibly rather than retrying that stale delivery
        // and accidentally disabling consent. A future opted-in poll can recover.
        const cancelled =
          operationStopped ||
          bounded.aborted ||
          (extractionFailed && error.code === 'ABORTED');
        await options.repository.finish(
          p,
          claimed.leaseId,
          cancelled ? 'cancelled' : 'partial',
          operationStopped && error.code === 'TIMED_OUT'
            ? 'TIMED_OUT'
            : cancelled
              ? 'CANCELLED'
              : 'EXTRACTION_FAILED',
        );
        return;
      }
      const permanent =
        (error instanceof DocumentError &&
          [
            'NOT_FOUND',
            'SOURCE_UNAVAILABLE',
            'AUTHORITY_CHANGED',
            'UNSUPPORTED',
          ].includes(error.code)) ||
        (error instanceof SyncError &&
          ['NOT_FOUND', 'AUTHORITY_CHANGED'].includes(error.code)) ||
        (error instanceof GoogleDriveError &&
          [
            'permission_denied',
            'not_found',
            'reconnect_required',
            'invalid_input',
            'invalid_response',
            'budget_exceeded',
          ].includes(error.code)) ||
        (error instanceof ApplicationError &&
          [
            'CONNECTION_NOT_FOUND',
            'FORBIDDEN',
            'UNAUTHORIZED',
            'WORKFLOW_UNAVAILABLE',
          ].includes(error.code));
      const code = permanent
        ? 'AUTHORITY_CHANGED'
        : bounded.aborted
          ? 'CANCELLED'
          : 'PROVIDER_UNAVAILABLE';
      await options.repository.finish(
        p,
        claimed.leaseId,
        permanent ? 'cancelled' : 'retry',
        code,
      );
      if (!permanent) throw new Error('SYNC_RETRY');
    }
  };
}
export async function startSyncWorker(options: {
  connectionString: string;
  repository: SyncRepository;
  logger: Logger;
  connections: Pick<DocumentConnections, 'credential'>;
  documents: Pick<ReturnType<typeof createDocumentService>, 'syncGoogle'>;
}) {
  const boss = new PgBoss({
    connectionString: options.connectionString,
    migrate: false,
    createSchema: false,
    application_name: 'rai-sync',
  });
  boss.on('error', () =>
    options.logger.error({
      event: 'sync_queue',
      errorCode: 'QUEUE_UNAVAILABLE',
    }),
  );
  const controller = new AbortController();
  const handler = createSyncHandler(options);
  try {
    await boss.start();
    if (!(await boss.getQueue(SYNC_QUEUE)))
      throw new Error('SYNC_QUEUE_NOT_READY');
    await boss.work<SyncPayload>(
      SYNC_QUEUE,
      {
        batchSize: 1,
        localConcurrency: 2,
        groupConcurrency: 2,
        pollingIntervalSeconds: 2,
      },
      async (jobs) => {
        for (const job of jobs)
          await handler(
            job.data,
            AbortSignal.any([controller.signal, job.signal]),
          );
      },
    );
    let ticking = false;
    const tick = async () => {
      if (ticking || controller.signal.aborted) return;
      ticking = true;
      try {
        await options.repository.dispatch();
        for (const p of await options.repository.outbox()) {
          const sent = await boss.send(SYNC_QUEUE, p, {
            id: p.attemptId,
            group: { id: 'google_drive' },
            retryLimit: 2,
            retryDelay: 60,
            retryBackoff: true,
            retryDelayMax: 300,
            expireInSeconds: 45,
          });
          if (
            sent === null &&
            !(await boss.getJobById(SYNC_QUEUE, p.attemptId))
          )
            throw new Error('OUTBOX_NOT_SENT');
          await options.repository.sent(p);
        }
        for (const p of await options.repository.unsettled()) {
          const job = await boss.getJobById(SYNC_QUEUE, p.attemptId);
          if (!job || ['failed', 'cancelled', 'completed'].includes(job.state))
            await options.repository.queueFailed(p);
        }
      } catch {
        options.logger.error({
          event: 'sync_dispatch',
          errorCode: 'SYNC_UNAVAILABLE',
        });
      } finally {
        ticking = false;
      }
    };
    await tick();
    let pending: Promise<void> | undefined;
    const timer = setInterval(() => {
      if (!ticking) pending = tick();
    }, 10000);
    timer.unref();
    return {
      boss,
      async stop() {
        clearInterval(timer);
        controller.abort();
        await pending;
        await boss.stop({ graceful: true, timeout: 35000 });
      },
    };
  } catch (error) {
    controller.abort();
    await boss.stop({ graceful: false }).catch(() => {});
    throw error;
  }
}
