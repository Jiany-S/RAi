import type { Actor } from '../domain/context.js';
import type { ReviewSessions } from '../review-ui/service.js';
import type { ReviewSourceSessions } from '../review-ui/source-review.js';

/** Saved guidance is not a rehydratable engine or permission to apply source changes. */
interface ReviewCheckpointContents {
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
export interface ReviewSourceScope {
  sourceGeneration?: number;
  projectId: string;
  documentId: string;
  snapshotId: string;
  rawHash: string;
  extractionDerivedHash: string;
  root: string;
  sourceHash: string;
  sourceBytes: number;
  sourceFiles: number;
  inspectedFiles: number;
  intakeState: 'ready' | 'partial';
  parserLimitations: { count: number; sha256: string };
  intakeLimitations: { count: number; sha256: string };
}
export interface ReviewCheckpoint extends ReviewCheckpointContents {
  citedReview?: ReturnType<ReviewSourceSessions['snapshot']>;
  schemaVersion: 'rai-owned-review-checkpoint@2';
  source: ReviewSourceScope;
  warnings: { origin: 'parser' | 'intake' | 'review'; message: string }[];
  limitations: string[];
}
/** Earlier checkpoints remain readable with an explicit missing-source-scope caveat. */
export type StoredReviewCheckpoint =
  | ReviewCheckpoint
  | (ReviewCheckpointContents & {
      schemaVersion: 'rai-owned-review-checkpoint@1';
    });
export interface ReviewCheckpointSummary {
  reviewId: string;
  revision: string;
  snapshotId: string;
  savedAt: string;
  current: boolean;
  sourceDownloadAvailable?: boolean;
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
  ): Promise<StoredReviewCheckpoint | undefined>;
}
