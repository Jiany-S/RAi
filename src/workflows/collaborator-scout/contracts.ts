/**
 * LOCAL Scout types for issue #24 (S2-03).
 *
 * The strict public researcher boundary is consumed by `provider.ts`. This local projection also
 * accepts run-local evidence references and optional exact source dates for injected development
 * tools; it preserves every provider field used by the core. Canonical author IDs are shared.
 * Reconcile the aggregate usage snapshot with #22's `ScoutUsageV1` and persisted run record.
 * Nothing here edits `src/workflows/contracts.ts`; shared names are imported from it unchanged.
 * Vocabulary follows `docs/history/platform/sprint-2.md`.
 */
import { z } from 'zod';
import {
  paperSchema,
  retrievalStatusSchema,
  untrustedTextSchema,
  usageSchema,
} from '../common.js';
import { sourceSchema } from '../../domain/project-profile/contracts.js';
import { authorIdSchema as canonicalAuthorIdSchema } from '../../connectors/researchers.js';

/** Initial server ceilings from docs/history/platform/sprint-2.md ("Deadlines, attempts and usage"). */
export const SCOUT_CEILINGS = {
  returnedAuthors: 10,
  inspectedCandidates: 3,
  worksPerCandidate: 5,
  recommendations: 3,
  httpAttempts: 10,
  modelInvocations: 8,
  combinedAttempts: 18,
  tokens: 8000,
  /** USD 0.10, held as integer micro-USD so budget arithmetic is exact. */
  spendMicroUsd: 100_000,
  httpCallTimeoutMs: 5000,
  modelCallTimeoutMs: 15_000,
  /** The works window defaults to five years ending on `asOf`, bounded to ten. */
  defaultWindowYears: 5,
  maxWindowYears: 10,
} as const;
export type ScoutCeilings = {
  -readonly [K in keyof typeof SCOUT_CEILINGS]: number;
};

export const ABSTAIN_REASONS = [
  'NO_CANDIDATES',
  'INSUFFICIENT_EVIDENCE',
  'NO_SUPPORTED_FIT',
] as const;
export const ESCALATE_REASONS = [
  'AMBIGUOUS_IDENTITY',
  'CONFLICTING_EVIDENCE',
  'STALE_EVIDENCE',
  'CONTACT_CONSTRAINT',
] as const;
export const abstainReasonSchema = z.enum(ABSTAIN_REASONS);
export const escalateReasonSchema = z.enum(ESCALATE_REASONS);
export type AbstainReason = z.infer<typeof abstainReasonSchema>;
export type EscalateReason = z.infer<typeof escalateReasonSchema>;

/** States a successful Scout response can carry. */
export const returnedStateSchema = z.enum([
  'completed',
  'partial',
  'abstained',
  'escalated',
]);
/** Persisted run states: `running` first, then exactly one terminal state that is never overwritten. */
export const FAILURE_STATES = [
  'failed',
  'cancelled',
  'timed_out',
  'budget_exhausted',
  'stale_project',
] as const;
export const runStatusSchema = z.enum([
  'running',
  'completed',
  'partial',
  'abstained',
  'escalated',
  ...FAILURE_STATES,
]);
export const failureStateSchema = z.enum(FAILURE_STATES);
export type ReturnedState = z.infer<typeof returnedStateSchema>;
export type RunStatus = z.infer<typeof runStatusSchema>;
export type FailureState = z.infer<typeof failureStateSchema>;
export const isTerminal = (status: RunStatus): boolean => status !== 'running';
/** Budget exhaustion is a typed failure, never successful partial completion. */
export const BUDGET_EXHAUSTED_CODE = 'BUDGET_EXHAUSTED' as const;

/** Closed stopping reasons; free text never appears here. */
export const stopReasonSchema = z.enum([
  'stale_project',
  'adequate_support',
  'repeated_no_new_evidence',
  'ambiguity_requires_human',
  'stale_evidence_only',
  'no_candidates',
  'insufficient_evidence',
  'no_supported_fit',
  'contact_constraint',
  'invalid_output_limit',
  'budget_exhausted',
  'cancelled',
  'timed_out',
  'tool_failure',
]);
export type StopReason = z.infer<typeof stopReasonSchema>;

export const priorContactValueSchema = z.enum([
  'contacted',
  'excluded_by_user',
  'unknown',
]);
export type PriorContactValue = z.infer<typeof priorContactValueSchema>;
/**
 * `contacted` and `excluded_by_user` need an authorized source reference (an explicit user fact or a
 * verified project/person association). `unknown` is the default and means nothing is known; absence
 * of evidence never becomes "not contacted".
 */
export const priorContactSchema = z
  .strictObject({
    value: priorContactValueSchema,
    source: sourceSchema.optional(),
  })
  .refine((value) => value.value === 'unknown' || value.source !== undefined, {
    message: 'contacted and excluded_by_user require a source reference',
  });
export type PriorContact = z.infer<typeof priorContactSchema>;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const authorIdSchema = canonicalAuthorIdSchema;
export const evidenceIdSchema = z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/);
export const orcidSchema = z.string().regex(/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/);

export const identityStatusSchema = z.enum([
  'unverified',
  'supported',
  'ambiguous',
  'conflicting',
]);
export type IdentityStatus = z.infer<typeof identityStatusSchema>;
export const IDENTITY_REASONS = [
  'same_display_name',
  'no_orcid',
  'no_affiliation',
  'orcid_mismatch_between_record_and_works',
  'overlapping_affiliations',
  'author_work_mismatch',
  'conflicting_author_record',
] as const;
export const identityReasonSchema = z.enum(IDENTITY_REASONS);
export type IdentityReason = z.infer<typeof identityReasonSchema>;

/** An author and what a provider says about them. A name or ID alone never verifies the person. */
export const researcherSchema = z.strictObject({
  id: authorIdSchema,
  displayName: untrustedTextSchema,
  orcid: orcidSchema.optional(),
  sources: z.array(sourceSchema).min(1).max(20),
  identity: z.strictObject({
    status: identityStatusSchema,
    candidateIds: z.array(authorIdSchema).max(10).optional(),
    reasons: z.array(identityReasonSchema).max(6).optional(),
    evidenceIds: z.array(evidenceIdSchema).max(10).default([]),
  }),
  affiliations: z
    .array(
      z.strictObject({
        name: untrustedTextSchema,
        /** Retrieval date; never used as the affiliation's source date. */
        observedOn: isoDate,
        institutionId: z.string().max(256).optional(),
        sourceDate: z.iso.date().optional(),
        /** Provider source years, retained without inventing exact dates. */
        years: z.array(z.number().int().min(1).max(9999)).max(100).optional(),
        evidenceId: evidenceIdSchema,
      }),
    )
    .max(10)
    .default([]),
  expertise: z
    .array(
      z.strictObject({
        topic: untrustedTextSchema,
        evidenceIds: z.array(evidenceIdSchema).max(10),
      }),
    )
    .max(20)
    .default([]),
});
export type Researcher = z.infer<typeof researcherSchema>;

/** Existing `Paper` plus authorship relationships, retrieval status and attempt counters. */
export const authorWorksSchema = z.strictObject({
  authorId: authorIdSchema,
  mode: z.enum(['offline', 'live']),
  works: z
    .array(
      z.strictObject({
        paper: paperSchema,
        authorIds: z.array(authorIdSchema).min(1).max(1000),
        publicationDate: isoDate.optional(),
        /** Optional ORCIDs the provider reports for authors of this work, keyed by author ID. */
        authorOrcids: z.record(authorIdSchema, orcidSchema).optional(),
      }),
    )
    .max(SCOUT_CEILINGS.worksPerCandidate),
  retrieval: retrievalStatusSchema,
  attempts: z.strictObject({
    http: z.number().int().min(0).max(SCOUT_CEILINGS.httpAttempts),
    networkRequests: z
      .number()
      .int()
      .min(0)
      .max(SCOUT_CEILINGS.httpAttempts)
      .optional(),
    retries: z.number().int().min(0).max(SCOUT_CEILINGS.httpAttempts),
    pages: z.number().int().min(0).max(SCOUT_CEILINGS.httpAttempts),
  }),
  evidence: z
    .array(z.lazy(() => evidenceSchema))
    .max(100)
    .optional(),
  identity: researcherSchema.shape.identity.optional(),
  expertise: researcherSchema.shape.expertise.optional(),
  publicationDates: z.record(z.string(), z.iso.date()).optional(),
  usage: usageSchema.optional(),
});
export type AuthorWorks = z.infer<typeof authorWorksSchema>;

export const evidenceKindSchema = z.enum([
  'retrieved_claim',
  'identity_assessment',
  'inferred_fit',
]);
export type EvidenceKind = z.infer<typeof evidenceKindSchema>;
/** A bounded, resolvable reference to something fetched or derived in this run. */
export const evidenceSchema = z.strictObject({
  id: evidenceIdSchema,
  kind: evidenceKindSchema,
  claim: untrustedTextSchema,
  authorIds: z.array(authorIdSchema).max(20),
  workIds: z.array(z.string().min(1).max(256)).max(20),
  source: sourceSchema,
  observedAt: z.iso.datetime(),
  sourceDate: isoDate.optional(),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
});
export type Evidence = z.infer<typeof evidenceSchema>;

export const fitClassSchema = z.enum([
  'complementary',
  'similar',
  'unsupported',
]);
export type FitClass = z.infer<typeof fitClassSchema>;
export const UNCERTAINTY_CODES = [
  'same_display_name_ambiguity',
  'stale_evidence',
  'unknown_dates',
  'prior_contact_warning',
  'partial_retrieval',
] as const;
export const uncertaintySchema = z.enum(UNCERTAINTY_CODES);
export type UncertaintyCode = z.infer<typeof uncertaintySchema>;

/** Immutable, run-local. Candidate rankings (considered and rejected) are kept apart from this subset. */
export const recommendationSchema = z.strictObject({
  id: z.string().regex(/^R-\d{1,3}$/),
  researcherId: authorIdSchema,
  rank: z.number().int().min(1).max(SCOUT_CEILINGS.recommendations),
  score: z.number().finite(),
  fit: z.strictObject({
    class: fitClassSchema,
    topicSimilarity: z.number().min(0).max(1),
    complementarity: z.number().min(0).max(1),
  }),
  priorContact: priorContactValueSchema,
  explanation: untrustedTextSchema,
  evidenceIds: z.array(evidenceIdSchema).min(1).max(20),
  uncertainty: z.array(uncertaintySchema).max(5),
});
export type Recommendation = z.infer<typeof recommendationSchema>;

/** Safe, closed reasons for a candidate that was considered but not returned. */
export const REJECTION_REASONS = [
  'excluded_by_user',
  'identity_conflicting',
  'identity_unverified',
  'identity_ambiguous',
  'stale_evidence',
  'no_supported_fit',
  'insufficient_evidence',
  'not_inspected',
  'tool_failure',
  'below_cutoff',
] as const;
export const rejectionReasonSchema = z.enum(REJECTION_REASONS);
export type RejectionReason = z.infer<typeof rejectionReasonSchema>;
export const consideredCandidateSchema = z.strictObject({
  researcherId: authorIdSchema,
  inspected: z.boolean(),
  identity: identityStatusSchema,
  priorContact: priorContactValueSchema,
  reason: rejectionReasonSchema.optional(),
});
export type ConsideredCandidate = z.infer<typeof consideredCandidateSchema>;
