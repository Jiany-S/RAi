import { ReviewSessions } from '../review-ui/service.js';
import type { EvidencePort } from '../review-ui/service.js';
import type { ConfirmedTemplate } from '../references/audit/format.js';
import type { ReviewJournal } from './review-journal.js';
import { OwnedReviewSessions } from './owned-review.js';
import { readOwnedSourceDraft } from './review-source.js';
import type { CitationProjectReviewRepository } from './repository.js';
import { createCorpusEvidencePort } from '../review-ui/corpus-evidence.js';
import { createSnapshotSourceAccess } from '../review-ui/source-snapshot.js';
import { ReviewSourceSessions } from '../review-ui/source-review.js';

/** Trusted host composition; optional evidence is explicit and never invokes a model. */
export function createOwnedReviewBridge(
  repository: CitationProjectReviewRepository,
  options: {
    evidence?: EvidencePort;
    template?: ConfirmedTemplate;
    journal?: ReviewJournal;
    suppliedSources?: boolean;
  } = {},
) {
  const { journal, suppliedSources, ...engineOptions } = options;
  return new OwnedReviewSessions({
    suppliedSources: suppliedSources === true,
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
    readSource: (access, signal) =>
      readOwnedSourceDraft(access, signal, {
        suppliedSources: suppliedSources === true,
      }),
    createEngine: (actor, source) => {
      const access =
        source.sourceAccess ??
        createSnapshotSourceAccess({
          schemaVersion: 'rai-source-snapshot@1',
          documents: [],
          records: [],
        });
      const corpus = createCorpusEvidencePort(access);
      const evidence: EvidencePort = {
        ...corpus,
        async prepare(...args) {
          const result = await corpus.prepare(...args);
          return {
            ...result,
            candidates: result.candidates.map((candidate) => ({
              ...candidate,
              identityBasis: 'supplied-snapshot-metadata' as const,
              limitations: [...candidate.limitations, ...access.limitations],
            })),
            limitations: [...result.limitations, ...access.limitations],
          };
        },
      };
      const engine = new ReviewSessions({
        ...engineOptions,
        ...(source.sourceAccess
          ? {
              evidence,
            }
          : {}),
        decisionActor: actor.subject,
      });
      return suppliedSources
        ? Object.assign(engine, {
            sources: new ReviewSourceSessions(engine, {
              resolution: access.resolution,
              sources: () => access.documents,
              reportTool: 'rai_project_review_cited_report',
              includeInspectedText: true,
              provenanceLimitations: access.limitations,
            }),
            sourceLimitations: [
              ...access.limitations,
              'source-permission-bound-to-owned-upload-snapshot',
            ],
          })
        : engine;
    },
  });
}
