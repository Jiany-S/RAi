/**
 * Experimental paragraph-coverage transport for the local evaluation harness.
 * The caller supplies the current draft and the captured outbound request,
 * and remains responsible for ownership and source authorization.
 */

import { z } from 'zod';
import {
  draftRevision,
  fingerprint,
  prepareCitationParagraphs,
  type Draft,
  type PreparedParagraph,
} from '../../src/references/audit/scan.js';

const requestIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}(?![\s\S])/u;
const labelPattern = /^p[1-9][0-9]{0,2}(?![\s\S])/u;
const explicitText = (maxLength: number) =>
  z
    .string()
    .min(1)
    .max(maxLength)
    .refine((value) => value.trim().length > 0);

export const compactFinishSchema = z.strictObject({
  kind: z.literal('finish'),
  report: explicitText(120_000),
  coverage: z
    .array(
      z.strictObject({
        paragraphLabel: z.string().regex(labelPattern),
        assessment: z.enum(['no-issue-found', 'unresolved', 'finding']),
        note: explicitText(400),
      }),
    )
    .max(500),
});

type CanonicalPointer = Pick<
  PreparedParagraph,
  'id' | 'file' | 'start' | 'end'
>;
type CompactPointer = Omit<CanonicalPointer, 'id'> & { label: string };

interface Receipt {
  requestId: string;
  revision: string;
  nativePreparationSha256: string;
  compactIndexSha256: string;
}

interface IssuedCoverage {
  receipt: Receipt;
  canonicalIndex: readonly CanonicalPointer[];
  reviewer: { paragraphIndex: readonly CompactPointer[] };
}

/** Transport metadata kept by the host from the actual outbound request. */
export interface ObservedDispatch {
  receipt: Receipt;
  manuscript: Draft;
  paragraphIndex: readonly CompactPointer[];
}

export function issueCompactCoverage(
  draft: Draft,
  requestId: string,
): IssuedCoverage {
  if (!requestIdPattern.test(requestId)) throw new Error('INVALID_REQUEST_ID');

  const prepared = prepareCitationParagraphs(draft);
  const canonicalIndex = prepared.paragraphs.map(
    ({ id, file, start, end }) => ({
      id,
      file,
      start,
      end,
    }),
  );
  if (
    canonicalIndex.length === 0 ||
    canonicalIndex.length !== prepared.totalParagraphs ||
    new Set(canonicalIndex.map(({ id }) => id)).size !== canonicalIndex.length
  ) {
    throw new Error('INCOMPLETE_NATIVE_INDEX');
  }

  const paragraphIndex = canonicalIndex.map(({ file, start, end }, index) => ({
    label: 'p' + (index + 1),
    file,
    start,
    end,
  }));
  return {
    receipt: {
      requestId,
      revision: prepared.revision,
      nativePreparationSha256: fingerprint(prepared),
      compactIndexSha256: fingerprint(paragraphIndex),
    },
    canonicalIndex,
    reviewer: { paragraphIndex },
  };
}

export function admitCompactCoverage(
  currentDraft: Draft,
  issued: IssuedCoverage,
  dispatched: ObservedDispatch,
  proposal: unknown,
) {
  if (draftRevision(currentDraft) !== issued.receipt.revision) {
    return { status: 'rejected' as const, code: 'STALE_REVISION' };
  }
  if (!requestIdPattern.test(issued.receipt.requestId)) {
    return { status: 'rejected' as const, code: 'ALTERED_PREPARATION' };
  }

  const native = issueCompactCoverage(currentDraft, issued.receipt.requestId);
  if (fingerprint(issued) !== fingerprint(native)) {
    return { status: 'rejected' as const, code: 'ALTERED_PREPARATION' };
  }
  if (
    fingerprint(dispatched.receipt) !== fingerprint(native.receipt) ||
    draftRevision(dispatched.manuscript) !== native.receipt.revision ||
    fingerprint(dispatched.paragraphIndex) !== native.receipt.compactIndexSha256
  ) {
    return { status: 'rejected' as const, code: 'RESPONSE_BINDING_MISMATCH' };
  }

  const parsed = compactFinishSchema.safeParse(proposal);
  if (!parsed.success) {
    return { status: 'rejected' as const, code: 'INVALID_REPORT' };
  }
  const canonicalByLabel = new Map(
    native.reviewer.paragraphIndex.map(({ label }, index) => [
      label,
      native.canonicalIndex[index]!.id,
    ]),
  );
  const seen = new Set<string>();
  const coverage = [];
  for (const { paragraphLabel, assessment, note } of parsed.data.coverage) {
    const paragraphId = canonicalByLabel.get(paragraphLabel);
    if (!paragraphId)
      return { status: 'rejected' as const, code: 'UNKNOWN_LABEL' };
    if (seen.has(paragraphLabel)) {
      return { status: 'rejected' as const, code: 'DUPLICATE_LABEL' };
    }
    seen.add(paragraphLabel);
    coverage.push({ paragraphId, assessment, note });
  }
  if (seen.size !== canonicalByLabel.size) {
    return { status: 'rejected' as const, code: 'MISSING_LABELS' };
  }
  return {
    status: 'admitted' as const,
    result: { kind: parsed.data.kind, report: parsed.data.report, coverage },
  };
}
