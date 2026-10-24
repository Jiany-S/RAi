/**
 * LOCAL shared candidate builder for issue #24. Used by the deterministic baseline and the adaptive
 * loop so both turn the same fetched data into the same assessments and evidence.
 */
import type { Project } from '../../domain/project-profile/contracts.js';
import {
  assessFit,
  assessIdentity,
  assessStaleness,
  resolvePriorContact,
  type UserContactFact,
} from './assess.js';
import type { AuthorWorks, Researcher } from './contracts.js';
import type { InspectedCandidate } from './decide.js';
import type { EvidenceStore } from './evidence.js';

/** Affiliation claims are evidence as soon as an author has been inspected. */
export function recordAffiliationEvidence(
  store: EvidenceStore,
  researcher: Researcher,
  observedAt: string,
): void {
  for (const a of researcher.affiliations)
    store.add({
      kind: 'retrieved_claim',
      claim: `${researcher.displayName.text.slice(0, 80)} was recorded at ${a.name.text.slice(0, 80)}; source date ${a.sourceDate ?? 'unknown'}, source years ${a.years?.join(', ') || 'unknown'}, observed on ${a.observedOn}.`,
      authorIds: [researcher.id],
      source: researcher.sources[0]!,
      observedAt,
      ...(a.sourceDate
        ? {
            sourceDate: a.sourceDate,
            subject: {
              key: `affiliation:${researcher.id}:${a.sourceDate.slice(0, 7)}`,
              value: a.name.text,
            },
          }
        : {}),
    });
}

export function buildInspectedCandidate(input: {
  project: Pick<Project, 'keywords' | 'methods' | 'aims'>;
  researcher: Researcher;
  works: AuthorWorks | undefined;
  /** Every researcher discovered in this run, used only to flag same-name records. */
  others: readonly Researcher[];
  store: EvidenceStore;
  window: { start: string; end: string };
  contact: readonly UserContactFact[];
  observedAt: string;
  incomplete: boolean;
  toolFailed: boolean;
}): InspectedCandidate {
  const { researcher, works, store, observedAt } = input;
  const identity = assessIdentity({ researcher, works, others: input.others });
  // Works listed under another author are never evidence for this candidate.
  const owned = (works?.works ?? []).filter((w) =>
    w.authorIds.includes(researcher.id),
  );
  const workEvidence = owned.map((w) =>
    store.add({
      kind: 'retrieved_claim',
      claim: `Work ${w.paper.id} lists candidate ${researcher.id} as an author.`,
      authorIds: [researcher.id],
      workIds: [w.paper.id],
      source: w.paper.sources[0]!,
      observedAt,
      ...(w.publicationDate ? { sourceDate: w.publicationDate } : {}),
    }),
  );
  recordAffiliationEvidence(store, researcher, observedAt);
  const base = workEvidence.map((e) => e.id);
  const identityEvidence = store.add({
    kind: 'identity_assessment',
    claim: `Identity ${identity.status} for ${researcher.id}: ${identity.reasons.join(', ') || 'no flags'}.`,
    authorIds: [researcher.id],
    source: researcher.sources[0]!,
    observedAt,
    derivedFrom: base,
  });
  const fit = assessFit({ project: input.project, works: owned });
  const fitEvidence =
    base.length > 0 && fit.class !== 'unsupported'
      ? store.add({
          kind: 'inferred_fit',
          // The complete term sets remain in the assessment. Evidence prose is a bounded summary.
          claim:
            `Fit ${fit.class} for ${researcher.id}: ${fit.matchedTopicTerms.length} topic and ${fit.matchedCapabilityTerms.length} capability terms; topic ${fit.matchedTopicTerms.join(' ') || '-'}; capability ${fit.matchedCapabilityTerms.join(' ') || '-'}.`.slice(
              0,
              1000,
            ),
          authorIds: [researcher.id],
          source: researcher.sources[0]!,
          observedAt,
          derivedFrom: base,
        })
      : undefined;
  const contradicted = store
    .contradictions()
    .some((group) =>
      group.evidenceIds.some((id) => store.concerns(id, researcher.id)),
    );
  return {
    researcher,
    identity,
    fit,
    staleness: assessStaleness({
      affiliations: researcher.affiliations,
      works: owned.map((w) =>
        w.publicationDate ? { publicationDate: w.publicationDate } : {},
      ),
      window: input.window,
    }),
    prior: resolvePriorContact(input.contact, researcher),
    incomplete: input.incomplete,
    toolFailed: input.toolFailed,
    identityEvidenceId: identityEvidence.id,
    ...(fitEvidence ? { fitEvidenceId: fitEvidence.id } : {}),
    workEvidenceIds: base,
    contradicted,
  };
}
