import { ReviewSessions } from '../review-ui/service.js';
import { OwnedReviewSessions } from './owned-review.js';
import { readOwnedSourceDraft } from './review-source.js';
import type { CitationProjectReviewRepository } from './repository.js';

/** Composition only: no evidence/model provider and no local operator server. */
export function createOwnedReviewBridge(
  repository: CitationProjectReviewRepository,
) {
  return new OwnedReviewSessions({
    snapshots: {
      read: (actor, ref, includeArchive, signal) =>
        repository.getCurrentReviewSnapshot(
          actor.subject,
          ref.projectId,
          ref.snapshotId,
          includeArchive,
          signal,
        ),
    },
    readSource: readOwnedSourceDraft,
    createEngine: () => new ReviewSessions(),
  });
}
