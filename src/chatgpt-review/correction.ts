import type { ReviewFinding } from './contracts.js';

export const unchangedCorrectionReason =
  'The proposed wording is unchanged; no correction is available.';
export const missingSourceChangeReason =
  'No source edit is available for this finding.';

export function hasSourceChange(
  edits: readonly { before: string; after: string }[] | undefined,
): boolean {
  return edits?.some((edit) => edit.before !== edit.after) ?? false;
}

/** Availability of a real change is separate from evidence/acceptance eligibility. */
export function hasCorrection(
  proposal: ReviewFinding['proposal'],
  format: 'pdf' | 'latex',
): boolean {
  if (!proposal) return false;
  return format === 'latex'
    ? hasSourceChange(proposal.edits)
    : proposal.before !== proposal.after;
}
