import { expect, it } from 'vitest';
import { validateReview } from '../../src/domain/approvals/validate.js';
import type {
  DraftRecord,
  ProofRecord,
  ReviewRequest,
} from '../../src/domain/approvals/validate.js';
import { ApplicationError } from '../../src/domain/errors.js';
import { alice, bob } from '../helpers/platform.js';
import { projectId } from '../helpers/inbox.js';

const now = new Date('2026-10-12T12:00:00Z');
const later = new Date(now.getTime() + 60_000);
const earlier = new Date(now.getTime() - 60_000);
const hash = 'a'.repeat(64);
const draftId = '40000000-0000-4000-8000-000000000001';
const decisionId = '50000000-0000-4000-8000-000000000001';

type Scenario = {
  proof: ProofRecord;
  draft: DraftRecord;
  project: { id: string; ownerId: string; version: number };
  request: ReviewRequest;
};
function ok(): Scenario {
  return {
    proof: {
      ownerId: alice.subject,
      projectId,
      draftId,
      projectVersion: 3,
      contentHash: hash,
      expiresAt: later,
      consumedAt: null,
    },
    draft: {
      id: draftId,
      projectId,
      projectVersion: 3,
      contentHash: hash,
      status: 'pending_review',
      expiresAt: later,
      decisionId: null,
    },
    project: { id: projectId, ownerId: alice.subject, version: 3 },
    request: {
      projectId,
      draftId,
      expectedProjectVersion: 3,
      contentHash: hash,
      decisionId,
      decision: 'approve',
      humanReviewToken: 'x'.repeat(43),
    },
  };
}
const other = '60000000-0000-4000-8000-000000000009';
const run = (s: Scenario, actor = alice) =>
  validateReview({ ...s, actor, now });

it('accepts a fully matching, unexpired, unused review', () => {
  expect(run(ok())).toBe('ok');
});

it('accepts a rejection decision the same way', () => {
  const s = ok();
  s.request.decision = 'reject';
  expect(run(s)).toBe('ok');
});

const invalidCases: [string, (s: Scenario) => void][] = [
  ['proof owner differs from actor', (s) => (s.proof.ownerId = bob.subject)],
  [
    'project owner differs from actor',
    (s) => (s.project.ownerId = bob.subject),
  ],
  ['proof project differs from request', (s) => (s.proof.projectId = other)],
  ['draft project differs from request', (s) => (s.draft.projectId = other)],
  ['loaded project differs from request', (s) => (s.project.id = other)],
  ['proof draft differs from request', (s) => (s.proof.draftId = other)],
  ['loaded draft differs from request', (s) => (s.draft.id = other)],
  ['proof version differs from request', (s) => (s.proof.projectVersion = 2)],
  ['project version moved on (stale)', (s) => (s.project.version = 4)],
  ['draft version differs from request', (s) => (s.draft.projectVersion = 2)],
  [
    'request version differs from all',
    (s) => (s.request.expectedProjectVersion = 9),
  ],
  ['proof content hash differs', (s) => (s.proof.contentHash = 'b'.repeat(64))],
  ['draft content hash differs', (s) => (s.draft.contentHash = 'b'.repeat(64))],
  [
    'request content hash differs',
    (s) => (s.request.contentHash = 'b'.repeat(64)),
  ],
  ['proof expired', (s) => (s.proof.expiresAt = earlier)],
  ['proof expires exactly now', (s) => (s.proof.expiresAt = now)],
  ['draft expired', (s) => (s.draft.expiresAt = earlier)],
  ['draft already approved', (s) => (s.draft.status = 'approved')],
  ['draft already rejected', (s) => (s.draft.status = 'rejected')],
  ['draft status expired', (s) => (s.draft.status = 'expired')],
];
it.each(invalidCases)('is APPROVAL_INVALID when %s', (_name, mutate) => {
  const s = ok();
  mutate(s);
  const result = run(s);
  expect(result).toBeInstanceOf(ApplicationError);
  expect((result as ApplicationError).code).toBe('APPROVAL_INVALID');
});

it('is APPROVAL_INVALID when the actor is not the proof owner', () => {
  const result = run(ok(), bob);
  expect((result as ApplicationError).code).toBe('APPROVAL_INVALID');
});

it('is APPROVAL_REPLAYED when the proof was already consumed', () => {
  const s = ok();
  s.proof.consumedAt = earlier;
  expect((run(s) as ApplicationError).code).toBe('APPROVAL_REPLAYED');
});

it('is APPROVAL_REPLAYED when the decision id was already used on the draft', () => {
  const s = ok();
  s.draft.decisionId = decisionId;
  s.draft.status = 'approved';
  expect((run(s) as ApplicationError).code).toBe('APPROVAL_REPLAYED');
});

it('reports replay before expiry for a consumed, expired proof', () => {
  const s = ok();
  s.proof.consumedAt = earlier;
  s.proof.expiresAt = earlier;
  expect((run(s) as ApplicationError).code).toBe('APPROVAL_REPLAYED');
});

it('does not reveal replay state to a mismatched actor', () => {
  const s = ok();
  s.proof.consumedAt = earlier;
  expect((run(s, bob) as ApplicationError).code).toBe('APPROVAL_INVALID');
});

it('treats a different decision id on an already-decided draft as invalid, not replayed', () => {
  const s = ok();
  s.draft.decisionId = other;
  s.draft.status = 'rejected';
  expect((run(s) as ApplicationError).code).toBe('APPROVAL_INVALID');
});

it('uses the injected clock rather than the system time', () => {
  const s = ok();
  const result = validateReview({
    ...s,
    actor: alice,
    now: new Date(later.getTime() + 1),
  });
  expect((result as ApplicationError).code).toBe('APPROVAL_INVALID');
});
