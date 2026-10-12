import type { z } from 'zod';
import type { Actor } from '../context.js';
import { ApplicationError } from '../errors.js';
import type { Project } from '../project-profile/contracts.js';
import type { workflowInputs } from '../../workflows/contracts.js';

export type ReviewRequest = z.infer<typeof workflowInputs.reviewDraft>;
export interface DraftRecord {
  id: string;
  projectId: string;
  projectVersion: number;
  contentHash: string;
  status: 'pending_review' | 'approved' | 'rejected' | 'expired';
  expiresAt: Date;
  /** Set once a decision has been recorded for this draft. */
  decisionId?: string | null;
}
export interface ProofRecord {
  ownerId: string;
  projectId: string;
  draftId: string;
  projectVersion: number;
  contentHash: string;
  expiresAt: Date;
  /** Set when the proof has been consumed by a decision. */
  consumedAt?: Date | null;
}

/**
 * Pure decision over already-loaded rows (the caller locks them in a transaction and consumes
 * the proof on 'ok'). Binding mismatches are checked first so that a wrong actor, project, draft,
 * version or content never learns whether the proof was used; replay is checked before expiry.
 */
export function validateReview(input: {
  proof: ProofRecord;
  draft: DraftRecord;
  project: Pick<Project, 'id' | 'ownerId' | 'version'>;
  request: ReviewRequest;
  actor: Actor;
  now: Date;
}): 'ok' | ApplicationError {
  const { proof, draft, project, request, actor, now } = input;
  const invalid =
    proof.ownerId !== actor.subject ||
    project.ownerId !== actor.subject ||
    proof.projectId !== request.projectId ||
    draft.projectId !== request.projectId ||
    project.id !== request.projectId ||
    proof.draftId !== request.draftId ||
    draft.id !== request.draftId ||
    proof.projectVersion !== request.expectedProjectVersion ||
    project.version !== request.expectedProjectVersion ||
    draft.projectVersion !== request.expectedProjectVersion ||
    proof.contentHash !== request.contentHash ||
    draft.contentHash !== request.contentHash;
  if (invalid) return new ApplicationError('APPROVAL_INVALID');
  if (proof.consumedAt != null || draft.decisionId === request.decisionId)
    return new ApplicationError('APPROVAL_REPLAYED');
  if (
    proof.expiresAt.getTime() <= now.getTime() ||
    draft.expiresAt.getTime() <= now.getTime() ||
    draft.status !== 'pending_review'
  )
    return new ApplicationError('APPROVAL_INVALID');
  return 'ok';
}
