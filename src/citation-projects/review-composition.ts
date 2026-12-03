import { MAX_PREPARED_REVIEW_PARAGRAPHS } from '../references/review/index.js';
import { ReviewSessions } from '../review-ui/service.js';
import type { EvidencePort } from '../review-ui/service.js';
import type { ConfirmedTemplate } from '../references/audit/format.js';
import type { ReviewJournal } from './review-journal.js';
import { OwnedReviewSessions } from './owned-review.js';
import { readOwnedSourceDraft } from './review-source.js';
import type { CitationProjectReviewRepository } from './repository.js';

/** Trusted host composition; optional evidence is explicit and never invokes a model. */
export function createOwnedReviewBridge(
  repository: CitationProjectReviewRepository,
  options: {
    evidence?: EvidencePort;
    template?: ConfirmedTemplate;
    journal?: ReviewJournal;
  } = {},
) {
  const { journal, ...engineOptions } = options;
  return new OwnedReviewSessions({
    ...(journal ? { journal } : {}),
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
    createEngine: (actor) =>
      new ReviewSessions({
        ...engineOptions,
        maxParagraphs: MAX_PREPARED_REVIEW_PARAGRAPHS,
        decisionActor: actor.subject,
      }),
  });
}
