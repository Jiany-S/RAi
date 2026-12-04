import { isDeepStrictEqual } from 'node:util';
import { formatCitation } from '../references/audit/format.js';
import { draftRevision, fingerprint } from '../references/audit/scan.js';
import type { Draft } from '../references/audit/scan.js';
import { composeProposedSources } from '../review-ui/proposed-sources.js';
import type { StoredReviewCheckpoint } from './review-journal.js';
import { OwnedReviewError } from './review-contracts.js';
import { sourceProposalZip } from './source-proposal-zip.js';
import { savedCitationTemplateCompatible } from './citation-template.js';

/** Verify and compose saved acceptances against the original draft without an engine. */
export function savedSourceProposalZip(
  checkpoint: Extract<
    StoredReviewCheckpoint,
    { schemaVersion: 'rai-owned-review-checkpoint@2' }
  >,
  draft: Draft,
): Buffer {
  const { report, reviewId, revision, savedBy } = checkpoint;
  if (draftRevision(draft) !== revision)
    throw new OwnedReviewError('OWNED_REVIEW_STALE');
  const accepted = report.decisions.filter(({ action }) => action === 'accept');
  const invalid = () =>
    new OwnedReviewError('REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE');
  if (
    report.sessionId !== reviewId ||
    report.revision !== revision ||
    report.resolution.accepted !== accepted.length ||
    (accepted.length > 0 &&
      !savedCitationTemplateCompatible(draft, report.template)) ||
    (accepted.length > 0 &&
      report.capabilities.humanDecisions !== 'authenticated-operator-channel')
  )
    throw invalid();
  const claims = new Set<string>();
  const edits = accepted.flatMap((decision) => {
    const { previewId, claimId, evidenceId } = decision;
    const preview = report.previews.find(({ id }) => id === previewId);
    const finding = report.findings.find(({ gap }) => gap.id === claimId);
    const evidence = report.evidence.find(({ id }) => id === evidenceId);
    if (
      !preview ||
      !finding ||
      !evidence ||
      decision.actor !== savedBy ||
      decision.revision !== revision ||
      decision.generation !== report.generation ||
      claims.has(claimId)
    )
      throw invalid();
    claims.add(claimId);
    const expected = formatCitation(
      draft,
      finding.gap,
      evidence,
      report.template ?? undefined,
    );
    if (
      expected.status !== 'proposed' ||
      preview.id !== fingerprint([reviewId, report.generation, expected]) ||
      !isDeepStrictEqual(preview, { ...expected, id: preview.id })
    )
      throw invalid();
    return preview.edits;
  });
  const proposed = composeProposedSources(draft, edits);
  return sourceProposalZip(
    Object.fromEntries(
      Object.entries(proposed).filter(
        ([file, text]) => draft.sources[file] !== text,
      ),
    ),
  );
}
