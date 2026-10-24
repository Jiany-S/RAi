/**
 * LOCAL shared decision logic for issue #24 (SC8, reused by the adaptive loop in SC11).
 *
 * Turns inspected candidates into ranked recommendations or a closed abstain/escalate outcome.
 * Pure and deterministic: stable ties by author ID, no clock, no randomness, no model.
 */
import type { Project } from '../../domain/project-profile/contracts.js';
import type {
  AbstainReason,
  ConsideredCandidate,
  EscalateReason,
  IdentityStatus,
  PriorContact,
  Recommendation,
  RejectionReason,
  Researcher,
  StopReason,
  UncertaintyCode,
} from './contracts.js';
import type {
  FitAssessment,
  IdentityAssessment,
  StalenessAssessment,
} from './assess.js';

export interface InspectedCandidate {
  readonly researcher: Researcher;
  readonly identity: IdentityAssessment;
  readonly fit: FitAssessment;
  readonly staleness: StalenessAssessment;
  readonly prior: PriorContact;
  /** True when a tool failed or retrieval was partial for this candidate. */
  readonly incomplete: boolean;
  readonly toolFailed: boolean;
  readonly identityEvidenceId: string;
  readonly fitEvidenceId?: string;
  readonly workEvidenceIds: readonly string[];
  /** Evidence about this candidate contradicts itself (for example overlapping affiliations). */
  readonly contradicted: boolean;
}

export type Verdict =
  | {
      readonly kind: 'recommend';
      readonly recommendations: Recommendation[];
      readonly partial: boolean;
    }
  | {
      readonly kind: 'abstain';
      readonly reason: AbstainReason;
      readonly stopReason: StopReason;
    }
  | {
      readonly kind: 'escalate';
      readonly reason: EscalateReason;
      readonly stopReason: StopReason;
    };

export interface Decision {
  readonly verdict: Verdict;
  readonly considered: ConsideredCandidate[];
  readonly warnings: string[];
}

function rejection(c: InspectedCandidate): RejectionReason | undefined {
  if (c.prior.value === 'excluded_by_user') return 'excluded_by_user';
  if (c.toolFailed && c.identity.matchedWorkIds.length === 0)
    return 'tool_failure';
  if (c.identity.status === 'conflicting' || c.contradicted)
    return 'identity_conflicting';
  if (c.staleness.staleOnly) return 'stale_evidence';
  if (c.identity.matchedWorkIds.length === 0) return 'insufficient_evidence';
  if (c.identity.status === 'ambiguous') return 'identity_ambiguous';
  if (c.identity.status === 'unverified') return 'identity_unverified';
  if (c.fit.class === 'unsupported') return 'no_supported_fit';
  return undefined;
}

const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 3)}...`;
const fixed = (value: number) => Math.round(value * 1000) / 1000;

function explain(c: InspectedCandidate): string {
  const parts: string[] = [];
  if (c.fit.class === 'complementary')
    parts.push(
      `Complementary: inspected works cover wanted-capability terms (${c.fit.matchedCapabilityTerms.join(', ')})`,
    );
  else
    parts.push(
      'Similar: inspected works overlap the project topic but add no wanted capability',
    );
  parts.push(
    `topic terms matched: ${c.fit.matchedTopicTerms.join(', ') || 'none'}`,
  );
  if (c.identity.uncertainty.length)
    parts.push('another record shares this display name');
  if (c.prior.value === 'contacted')
    parts.push('prior contact is recorded: review before any outreach');
  return clip(`${parts.join('; ')}.`, 500);
}

/** Rank eligible candidates: complementary first, then by capability and topic scores, then by ID. */
function rankKey(c: InspectedCandidate): [number, number, number] {
  return [
    c.fit.class === 'complementary' ? 0 : 1,
    -c.fit.complementarity,
    -c.fit.topicSimilarity,
  ];
}

export function decide(input: {
  project: Pick<Project, 'keywords' | 'methods' | 'aims'>;
  /** Everything discovered, in provider order, with whether it was inspected. */
  discovered: readonly Researcher[];
  inspected: readonly InspectedCandidate[];
  limit: number;
  /** Retrieval problems anywhere in the run (partial pages, failed tools). */
  retrievalIncomplete: boolean;
}): Decision {
  const considered: ConsideredCandidate[] = [];
  const inspectedIds = new Set(input.inspected.map((c) => c.researcher.id));
  for (const r of input.discovered)
    if (!inspectedIds.has(r.id))
      considered.push({
        researcherId: r.id,
        inspected: false,
        identity: r.identity.status as IdentityStatus,
        priorContact: 'unknown',
        reason: 'not_inspected',
      });
  const eligible: InspectedCandidate[] = [];
  const reasons = new Map<string, RejectionReason>();
  for (const c of input.inspected) {
    const reason = rejection(c);
    if (reason) reasons.set(c.researcher.id, reason);
    else eligible.push(c);
  }
  const warnings = [
    ...new Set(
      input.inspected.flatMap((c) =>
        c.incomplete ? ['PARTIAL_RETRIEVAL'] : [],
      ),
    ),
  ];

  const sorted = [...eligible].sort((a, b) => {
    const ka = rankKey(a);
    const kb = rankKey(b);
    for (let i = 0; i < ka.length; i++)
      if (ka[i] !== kb[i]) return ka[i]! - kb[i]!;
    return a.researcher.id < b.researcher.id
      ? -1
      : a.researcher.id > b.researcher.id
        ? 1
        : 0;
  });
  const chosen = sorted.slice(0, Math.max(0, input.limit));
  const chosenIds = new Set(chosen.map((c) => c.researcher.id));
  for (const c of input.inspected)
    considered.push({
      researcherId: c.researcher.id,
      inspected: true,
      identity: c.identity.status,
      priorContact: c.prior.value,
      ...(reasons.has(c.researcher.id)
        ? { reason: reasons.get(c.researcher.id)! }
        : chosenIds.has(c.researcher.id)
          ? {}
          : { reason: 'below_cutoff' as const }),
    });

  if (chosen.length > 0) {
    const recommendations: Recommendation[] = chosen.map((c, index) => {
      const uncertainty: UncertaintyCode[] = [];
      if (c.identity.uncertainty.length)
        uncertainty.push('same_display_name_ambiguity');
      if (c.prior.value === 'contacted')
        uncertainty.push('prior_contact_warning');
      if (c.incomplete) uncertainty.push('partial_retrieval');
      if (c.staleness.undatedItems > 0 && c.staleness.recentItems === 0)
        uncertainty.push('unknown_dates');
      return {
        id: `R-${index + 1}`,
        researcherId: c.researcher.id,
        rank: index + 1,
        score: fixed(
          (c.fit.class === 'complementary' ? 2 : 1) +
            c.fit.complementarity +
            c.fit.topicSimilarity,
        ),
        fit: {
          class: c.fit.class,
          topicSimilarity: fixed(c.fit.topicSimilarity),
          complementarity: fixed(c.fit.complementarity),
        },
        priorContact: c.prior.value,
        explanation: {
          trust: 'untrusted',
          text: explain(c),
          source: 'scout:deterministic',
        },
        evidenceIds: [
          c.identityEvidenceId,
          ...(c.fitEvidenceId ? [c.fitEvidenceId] : []),
          ...c.workEvidenceIds,
        ].slice(0, 20),
        uncertainty,
      };
    });
    // Partial only when retrieval was incomplete and independently supported recommendations remain.
    return {
      verdict: {
        kind: 'recommend',
        recommendations,
        partial: input.retrievalIncomplete,
      },
      considered,
      warnings,
    };
  }

  const has = (reason: RejectionReason) =>
    [...reasons.values()].includes(reason);
  const excludedFit = input.inspected.some(
    (c) =>
      c.prior.value === 'excluded_by_user' &&
      c.identity.matchedWorkIds.length > 0 &&
      c.fit.class !== 'unsupported',
  );
  if (input.discovered.length === 0)
    return {
      verdict: {
        kind: 'abstain',
        reason: 'NO_CANDIDATES',
        stopReason: 'no_candidates',
      },
      considered,
      warnings,
    };
  if (has('identity_conflicting'))
    return {
      verdict: {
        kind: 'escalate',
        reason: 'CONFLICTING_EVIDENCE',
        stopReason: 'ambiguity_requires_human',
      },
      considered,
      warnings,
    };
  if (has('identity_ambiguous'))
    return {
      verdict: {
        kind: 'escalate',
        reason: 'AMBIGUOUS_IDENTITY',
        stopReason: 'ambiguity_requires_human',
      },
      considered,
      warnings,
    };
  if (has('stale_evidence'))
    return {
      verdict: {
        kind: 'escalate',
        reason: 'STALE_EVIDENCE',
        stopReason: 'stale_evidence_only',
      },
      considered,
      warnings,
    };
  if (excludedFit)
    return {
      verdict: {
        kind: 'escalate',
        reason: 'CONTACT_CONSTRAINT',
        stopReason: 'contact_constraint',
      },
      considered,
      warnings,
    };
  if (
    has('identity_unverified') ||
    has('insufficient_evidence') ||
    has('tool_failure') ||
    input.inspected.length === 0
  )
    return {
      verdict: {
        kind: 'abstain',
        reason: 'INSUFFICIENT_EVIDENCE',
        stopReason: 'repeated_no_new_evidence',
      },
      considered,
      warnings,
    };
  return {
    verdict: {
      kind: 'abstain',
      reason: 'NO_SUPPORTED_FIT',
      stopReason: 'no_supported_fit',
    },
    considered,
    warnings,
  };
}
