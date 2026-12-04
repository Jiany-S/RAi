import { nativeDownloadLabel } from '../citation-projects/review-output-copy.js';
import type { ReviewPanel } from './contracts.js';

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
  const quantity = `${assessed} of ${total} ${unit}`;
  const selectedFiles = panel.manuscript.origin?.scope === 'selected-files';
  const scope = selectedFiles
    ? 'Scope: Available text from only the files you supplied.'
    : panel.state === 'partial'
      ? 'Scope: Available text only.'
      : undefined;
  const inspection =
    panel.state === 'reviewing' || panel.state === 'preparing'
      ? `${quantity} inspected so far. Inspection is still running.`
      : total > 0 && assessed === total
        ? `All available text inspected (${quantity})`
        : `${quantity} inspected`;

  const { accepted, rejected, unresolved, pending } = panel.counts;
  const decisionHeadline =
    pending === 1
      ? '1 finding needs your decision'
      : pending > 1
        ? `${pending} findings need your decision`
        : accepted + rejected + unresolved > 0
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
      ? 'Access blocked. Check your RAi connection in ChatGPT.'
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
