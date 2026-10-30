import { z } from 'zod';
export const syncPayloadSchema = z.strictObject({
  attemptId: z.uuid(),
  ownerId: z.uuid(),
  connectionId: z.uuid(),
  selectionId: z.uuid(),
  epoch: z.number().int().positive(),
  preferenceRevision: z.number().int().positive(),
});
export type SyncPayload = z.infer<typeof syncPayloadSchema>;
export type SyncState =
  | 'queued'
  | 'running'
  | 'retry'
  | 'succeeded'
  | 'partial'
  | 'paused'
  | 'failed'
  | 'cancelled';
export class SyncError extends Error {
  constructor(
    readonly code:
      | 'NOT_FOUND'
      | 'AUTHORITY_CHANGED'
      | 'QUOTA_EXCEEDED'
      | 'CONCURRENCY_LIMIT'
      | 'CANCELLED'
      | 'STORAGE_UNAVAILABLE',
  ) {
    super(code);
  }
}
export const SYNC_QUEUE = 'rai-selected-sync-v1';
export const SYNC_DEAD_LETTER = 'rai-selected-sync-dead-v1';
export const SYNC_JOB_BYTES = 10 * 1024 * 1024;
export const SYNC_DAILY_BYTES = 90 * 1024 * 1024;
