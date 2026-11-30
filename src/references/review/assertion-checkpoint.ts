import { fingerprint } from '../audit/scan.js';
import { PARAGRAPH_WORKFLOW_VERSION } from './assertion-workflow.js';
import type { AssertionWorkflowSnapshot } from './assertion-workflow.js';

export const ASSERTION_CHECKPOINT_VERSION = 'rai-assertion-checkpoint@1';

/** A bounded navigation view of retained state, never evidence or permission. */
export function assertionReviewCheckpoint(
  snapshot: AssertionWorkflowSnapshot,
  requested?: { assertionId?: string; inquiryId?: string },
) {
  const assertions = snapshot.inventories.flatMap((item) => item.bindings);
  const assessed = new Set(
    snapshot.decisions.map((item) => item.proposal.assertionId),
  );
  const nextAssertion = assertions.find((item) => !assessed.has(item.id));
  const nextParagraph = snapshot.paragraphs.find(
    (paragraph) =>
      !snapshot.inventories.some(
        (item) => item.paragraphId === paragraph.id && item.declaredComplete,
      ),
  );
  const requestedId =
    requested?.assertionId ??
    snapshot.inquiries.find((item) => item.id === requested?.inquiryId)
      ?.assertionId;
  const hasRequest =
    requested?.assertionId !== undefined || requested?.inquiryId !== undefined;
  const selected = hasRequest
    ? assertions.find((item) => item.id === requestedId)
    : (nextAssertion ??
      assertions.find((item) =>
        snapshot.reconciliation.unresolvedAssertionIds.includes(item.id),
      ));
  const inquiries = snapshot.inquiries.filter(
    (item) => item.assertionId === selected?.id,
  );
  const inquiry = inquiries.at(-1);
  const decision = snapshot.decisions.find(
    (item) => item.proposal.assertionId === selected?.id,
  );
  const sharedReceiptIds =
    snapshot.version === PARAGRAPH_WORKFLOW_VERSION
      ? new Set([
          ...(decision?.proposal.parts.flatMap((p) =>
            p.evidence.map((e) => e.receiptId),
          ) ?? []),
          ...(decision?.proposal.credit.grounds.flatMap((g) =>
            g.kind === 'source' ? [g.receiptId] : [],
          ) ?? []),
        ])
      : new Set<string>();
  const evidence = snapshot.receipts.filter(
    (item) =>
      item.assertionId === selected?.id || sharedReceiptIds.has(item.id),
  );
  const latestEvidence = evidence.at(-1);
  const sourceBudgetRemains =
    snapshot.usage.sourceCalls < snapshot.limits.maxSourceCalls &&
    snapshot.usage.evidenceBytes < snapshot.limits.maxEvidenceBytes;
  const steps: string[] = [];
  const paragraphMode = snapshot.version === PARAGRAPH_WORKFLOW_VERSION;
  if (snapshot.sourceCallInProgress) steps.push('wait-for-source');
  else if (paragraphMode) {
    if (nextParagraph)
      steps.push(
        ...(sourceBudgetRemains ? ['inspect-as-needed'] : []),
        'submit-paragraph',
      );
    else steps.push('reconcile-report');
  } else if (decision) steps.push('read-assessment');
  else if (selected) {
    const pending = inquiries.some(
      (item) => item.state === 'open' || item.state === 'evidence-ready',
    );
    if (
      !pending &&
      inquiries.length < snapshot.limits.maxQuestionsPerAssertion &&
      snapshot.inquiries.length < snapshot.limits.maxInquiries
    )
      steps.push('open-inquiry');
    if (
      inquiry &&
      (inquiry.state === 'open' || inquiry.state === 'evidence-ready') &&
      inquiry.calls < snapshot.limits.maxCallsPerInquiry &&
      sourceBudgetRemains
    )
      steps.push('acquire-evidence');
    if (inquiry) steps.push('record-assessment');
    if (!steps.length) steps.push('report-unassessed');
  } else if (hasRequest) steps.push('select-current-assertion');
  else if (nextParagraph) steps.push('declare-inventory');
  else steps.push('reconcile-report');

  return {
    version:
      ASSERTION_CHECKPOINT_VERSION as typeof ASSERTION_CHECKPOINT_VERSION,
    workflowVersion: snapshot.version,
    reviewId: snapshot.reviewId,
    revision: snapshot.revision,
    generation: snapshot.generation,
    sourceCatalogSha256: fingerprint(snapshot.sourceCatalog),
    authority: 'navigation-only' as const,
    sourceCallInProgress: snapshot.sourceCallInProgress,
    accounting: {
      status: snapshot.reconciliation.status,
      totalParagraphs: snapshot.reconciliation.totalParagraphs,
      issuedParagraphs: snapshot.paragraphs.length,
      declaredCompleteParagraphs:
        snapshot.reconciliation.declaredCompleteParagraphs,
      declaredAssertions: assertions.length,
      assessedAssertions: snapshot.decisions.length,
      unassessedAssertions:
        snapshot.reconciliation.unassessedAssertionIds.length,
      unknownMaterialParts:
        snapshot.reconciliation.unknownMaterialPartIds.length,
      unresolvedAssertions:
        snapshot.reconciliation.unresolvedAssertionIds.length,
      semanticCompleteness: snapshot.reconciliation.semanticCompleteness,
    },
    remaining: {
      sourceCalls: Math.max(
        0,
        snapshot.limits.maxSourceCalls - snapshot.usage.sourceCalls,
      ),
      evidenceBytes: Math.max(
        0,
        snapshot.limits.maxEvidenceBytes - snapshot.usage.evidenceBytes,
      ),
      retainedBytes: Math.max(
        0,
        snapshot.limits.maxRetainedBytes - snapshot.usage.retainedBytes,
      ),
    },
    nextParagraph: nextParagraph
      ? {
          id: nextParagraph.id,
          offset: snapshot.paragraphs.indexOf(nextParagraph),
        }
      : null,
    nextUnassessedAssertion: nextAssertion
      ? { id: nextAssertion.id, offset: assertions.indexOf(nextAssertion) }
      : null,
    focusSelection: hasRequest
      ? selected
        ? 'requested'
        : 'requested-not-found'
      : selected
        ? 'next-outstanding'
        : 'none',
    focus: selected
      ? {
          assertionId: selected.id,
          key: selected.key,
          paragraphId: selected.paragraphId,
          paragraphOffset: snapshot.paragraphs.findIndex(
            (item) => item.id === selected.paragraphId,
          ),
          assertionOffset: assertions.indexOf(selected),
          assessmentOffset: decision
            ? snapshot.decisions.indexOf(decision)
            : null,
          terminal: decision !== undefined,
          parts: selected.parts.map((part) => ({
            partId: part.id,
            key: part.key,
            material: part.material,
            assessment:
              decision?.proposal.parts.find((item) => item.partId === part.id)
                ?.status ?? 'unassessed',
          })),
          inquiry: inquiry
            ? {
                id: inquiry.id,
                offset: snapshot.inquiries.indexOf(inquiry),
                state: inquiry.state,
                question: inquiry.question,
                stopCondition: inquiry.stopCondition,
                stopReason: inquiry.stopReason,
                remainingCalls: Math.max(
                  0,
                  snapshot.limits.maxCallsPerInquiry - inquiry.calls,
                ),
              }
            : null,
          evidenceCount: evidence.length,
          latestEvidence: latestEvidence
            ? {
                receiptId: latestEvidence.id,
                inquiryId: latestEvidence.inquiryId,
                offset: snapshot.receipts.indexOf(latestEvidence),
                status: latestEvidence.status,
                windowIds: latestEvidence.windows.map((item) => item.id),
              }
            : null,
        }
      : null,
    suggestedOperations: steps,
    ...(paragraphMode
      ? {
          reviewEvidence: {
            retainedReceipts: snapshot.receipts.length,
            latest: snapshot.receipts.length
              ? {
                  receiptId: snapshot.receipts.at(-1)!.id,
                  offset: snapshot.receipts.length - 1,
                  windowIds: snapshot.receipts.at(-1)!.windows.map((w) => w.id),
                }
              : null,
          },
        }
      : {}),
    semanticCompleteness: 'unverified' as const,
    researcherAcceptance: snapshot.researcherAcceptance,
  };
}

export type AssertionReviewCheckpoint = ReturnType<
  typeof assertionReviewCheckpoint
>;
