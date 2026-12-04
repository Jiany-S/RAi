import { MAX_PREPARED_REVIEW_PARAGRAPHS } from '../references/review/index.js';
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
import { ReviewTransportError } from '../review-ui/contracts.js';
import { manuscriptCitationTemplate } from './citation-template.js';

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
  const { journal, suppliedSources, template, ...engineOptions } = options;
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
      const corpus = createCorpusEvidencePort({
        corpus: access.corpus,
        resolution: access.resolution,
        candidates: access.candidates,
        ...(suppliedSources
          ? {
              selectedWindow: ({ generation, revision, selectionId }) => {
                const current = engine
                  .list()
                  .find((session) => session.generation === generation);
                if (!current || current.revision !== revision)
                  throw new ReviewTransportError('INVALID_SOURCE_SELECTION');
                return sourceSessions.selectedWindow({
                  sessionId: current.sessionId,
                  revision,
                  selectionId,
                });
              },
            }
          : {}),
      });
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
      const selectedTemplate = manuscriptCitationTemplate(
        source.draft,
        template,
      );
      const engine = new ReviewSessions({
        maxParagraphs: MAX_PREPARED_REVIEW_PARAGRAPHS,
        hostedSourceFiles: true,
        ...engineOptions,
        ...(selectedTemplate ? { template: selectedTemplate } : {}),
        ...(source.sourceAccess
          ? {
              evidence,
            }
          : {}),
        decisionActor: actor.subject,
      });
      if (!suppliedSources) return engine;
      const sourceSessions = new ReviewSourceSessions(engine, {
        resolution: access.resolution,
        sources: () => access.documents,
        reportTool: 'rai_project_review_cited_report',
        includeInspectedText: true,
        provenanceLimitations: access.limitations,
      });
      return Object.assign(engine, {
        sources: sourceSessions,
        suppliedSourceBundle: !!source.sourceAccess,
        sourceLimitations: source.sourceAccess
          ? [
              ...access.limitations,
              'source-permission-bound-to-owned-upload-snapshot',
            ]
          : [],
      });
    },
  });
}
