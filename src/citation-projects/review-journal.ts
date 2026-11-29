import type { Actor } from '../domain/context.js';
import type { ReviewSessions } from '../review-ui/service.js';

/** Saved guidance is not a rehydratable engine or permission to apply source changes. */
export interface ReviewCheckpoint {
  schemaVersion: 'rai-owned-review-checkpoint@1';
  reviewId: string;
  revision: string;
  projectId: string;
  snapshotId: string;
  rawHash: string;
  derivedHash: string;
  report: ReturnType<ReviewSessions['report']>;
  savedBy: string;
  savedAt: string;
}
export interface ReviewCheckpointSummary {
  reviewId: string;
  revision: string;
  snapshotId: string;
  savedAt: string;
  current: boolean;
}
/** Implementations must atomically recheck owner, live project and exact active snapshot on save. */
export interface ReviewJournal {
  save(
    actor: Actor,
    checkpoint: ReviewCheckpoint,
    signal: AbortSignal,
  ): Promise<void>;
  list(
    actor: Actor,
    projectId: string,
    signal: AbortSignal,
  ): Promise<ReviewCheckpointSummary[]>;
  read(
    actor: Actor,
    projectId: string,
    reviewId: string,
    signal: AbortSignal,
  ): Promise<ReviewCheckpoint | undefined>;
}
