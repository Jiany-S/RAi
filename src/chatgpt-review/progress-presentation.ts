import { nativeDownloadLabel } from '../citation-projects/review-output-copy.js';
import { uncheckedEvidenceFindings, type ReviewPanel } from './contracts.js';
import { preparedCoverage } from './presentation.js';

interface ProgressContext {
  snapshotOnly: boolean;
  snapshotCheckFailed?: boolean;
  blocked: 'stale' | 'auth' | null;
}

const saveLabels = {
  saved: 'Saved',
  saving: 'Saving…',
  failed: 'Not saved',
} as const;

export function presentReviewProgress(
  panel: ReviewPanel,
  context: ProgressContext,
) {
  const { assessed, total, unit } = panel.progress;
  const coverage = preparedCoverage(panel.progress);
  const availableTotal = coverage.prepared ?? total;
  const quantity = `${assessed} of ${availableTotal} ${coverage.unavailable ? 'available ' : ''}${unit}`;
  const selectedFiles = panel.manuscript.origin?.scope === 'selected-files';
  const selectedScope = selectedFiles
    ? 'Scope: Available text from only the files you supplied.'
    : panel.state === 'partial'
      ? 'Scope: Available text only.'
      : undefined;
  const unavailable = coverage.unavailable
    ? `${coverage.unavailable} ${coverage.unavailable === 1 ? unit.replace(/s$/u, '') : unit} ${coverage.unavailable === 1 ? 'was' : 'were'} not available to this review. See the scope limits below.`
    : undefined;
  const scope =
    [selectedScope, unavailable].filter(Boolean).join(' ') || undefined;
  const completed =
    coverage.checked &&
    context.snapshotOnly === false &&
    context.snapshotCheckFailed !== true &&
    context.blocked === null &&
    (panel.state === 'ready' || panel.state === 'partial');
  const inspection =
    panel.state === 'reviewing' || panel.state === 'preparing'
      ? `${quantity} inspected so far. Inspection is still running.`
      : completed
        ? `All available text inspected (${quantity})`
        : `${quantity} inspected`;

  const { accepted, rejected, unresolved, pending } = panel.counts;
  const unchecked = uncheckedEvidenceFindings(panel).length;
  const decisionHeadline =
    unchecked > 0
      ? `${unchecked} citation ${unchecked === 1 ? 'concern still needs' : 'concerns still need'} source checks`
      : pending === 1
        ? '1 finding needs your decision'
        : pending > 1
          ? `${pending} findings need your decision`
          : unresolved === 1
            ? '1 finding needs follow-up'
            : unresolved > 1
              ? `${unresolved} findings need follow-up`
              : accepted + rejected > 0
                ? 'No decisions left'
                : 'No concerns were recorded in the text inspected';

  const sourceStale = context.blocked === 'stale' || panel.state === 'stale';
  const snapshotStatus = context.snapshotCheckFailed
    ? 'latest status unavailable'
    : 'checking latest';
  const saved = saveLabels[panel.saved.state];
  const saveStatus = context.snapshotOnly
    ? panel.saved.state === 'saved'
      ? `Saved snapshot – ${snapshotStatus}`
      : `${saved} · Earlier snapshot – ${snapshotStatus}`
    : saved;
  const saveSource = [
    saveStatus,
    sourceStale
      ? 'Source is stale. The manuscript or supporting papers changed.'
      : undefined,
    context.blocked === 'auth'
      ? 'Access blocked. Check your RAi connection in this app.'
      : undefined,
  ]
    .filter(Boolean)
    .join(' · ');

  const outputs = panel.exports.map((item) => {
    const label = nativeDownloadLabel(
      item.kind,
      panel.manuscript.format,
    ).replace(/^Download /u, '');
    if (item.available) return `Ready: ${label}`;
    const reason =
      item.reason ||
      (panel.manuscript.format === 'latex' &&
      accepted === 0 &&
      (item.kind === 'accepted-source-zip' ||
        item.kind === 'corrected-project-zip')
        ? 'Accept a supported source edit first.'
        : '');
    return `Unavailable: ${label}${reason ? ' — ' + reason : ''}`;
  });

  return {
    text: {
      headline: inspection,
      scope,
      progressLabel: `Text inspected: ${quantity}`,
    },
    decisions: {
      headline: decisionHeadline,
      counts: `${accepted} accepted · ${rejected} rejected · ${unresolved} marked unresolved`,
    },
    outputs: {
      heading:
        context.snapshotOnly || context.blocked || sourceStale
          ? 'Outputs in this snapshot'
          : 'Outputs',
      lines: outputs.length ? outputs : ['No outputs listed.'],
    },
    saveSource,
    sourceStale,
  };
}
