/**
 * LOCAL deterministic identity, fit, staleness and prior-contact assessment for issue #24 (SC7).
 *
 * Pure functions over already-fetched data. Rules that matter:
 *  - A display name never establishes or merges identity. ORCIDs, author IDs and authorship links do.
 *  - Works listed under an author whose authorship does not include that author are excluded.
 *  - Topic similarity and complementary capability are separate; citation counts are not an input.
 *  - Recency is proven only by dated evidence inside the window; a missing date proves nothing.
 *  - A prior-contact fact applies to a candidate only through a matching ORCID or author ID.
 */
import { normalizeTerms } from '../research-radar/text.js';
import type { Project } from '../../domain/project-profile/contracts.js';
import type { SourceReference } from '../../domain/project-profile/contracts.js';
import type {
  AuthorWorks,
  FitClass,
  IdentityReason,
  IdentityStatus,
  PriorContact,
  Researcher,
} from './contracts.js';
import { isIsoDate, isWithinWindow } from './dates.js';

/** Normalized display name used only to FIND other records to flag, never to merge them. */
export function normalizeName(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(' ');
}

export interface IdentityAssessment {
  readonly status: IdentityStatus;
  readonly reasons: readonly IdentityReason[];
  /** Works that list the researcher among their authors. */
  readonly matchedWorkIds: readonly string[];
  /** Returned works that do not list the researcher: excluded as evidence. */
  readonly mismatchedWorkIds: readonly string[];
  /** Other records sharing the normalized display name. A flag, never a merge. */
  readonly sameNameIds: readonly string[];
  readonly uncertainty: readonly 'same_display_name_ambiguity'[];
}

export function assessIdentity(input: {
  researcher: Researcher;
  works?: AuthorWorks | undefined;
  /** Other researcher records seen in this run's discovery results. */
  others: readonly Researcher[];
}): IdentityAssessment {
  const { researcher } = input;
  const name = normalizeName(researcher.displayName.text);
  const sameName = input.others.filter(
    (other) =>
      other.id !== researcher.id &&
      normalizeName(other.displayName.text) === name,
  );
  const works = input.works?.works ?? [];
  const matched = works.filter((w) => w.authorIds.includes(researcher.id));
  const mismatched = works.filter((w) => !w.authorIds.includes(researcher.id));
  const reasons = new Set<IdentityReason>(researcher.identity.reasons ?? []);
  if (mismatched.length > 0) reasons.add('author_work_mismatch');
  if (!researcher.orcid) reasons.add('no_orcid');
  if (researcher.affiliations.length === 0) reasons.add('no_affiliation');
  if (sameName.length > 0) reasons.add('same_display_name');

  const sameNameIds = new Set(sameName.map((other) => other.id));
  const orcidMismatch =
    researcher.orcid !== undefined &&
    matched.some(
      (work) =>
        work.authorOrcids?.[researcher.id] !== undefined &&
        work.authorOrcids[researcher.id] !== researcher.orcid,
    );
  const conflicting =
    researcher.identity.status === 'conflicting' ||
    input.works?.identity?.status === 'conflicting' ||
    orcidMismatch;
  if (orcidMismatch) reasons.add('orcid_mismatch_between_record_and_works');
  if (researcher.identity.status === 'conflicting')
    reasons.add('conflicting_author_record');
  const affiliationDates = researcher.affiliations.flatMap((a) =>
    a.sourceDate && isIsoDate(a.sourceDate) ? [a.sourceDate.slice(0, 7)] : [],
  );
  if (affiliationDates.length > new Set(affiliationDates).size)
    reasons.add('overlapping_affiliations');

  let status: IdentityStatus;
  if (conflicting) status = 'conflicting';
  else if (
    researcher.identity.status === 'ambiguous' ||
    input.works?.identity?.status === 'ambiguous'
  )
    status = 'ambiguous';
  else if (
    researcher.orcid !== undefined &&
    matched.some(
      (work) => work.authorOrcids?.[researcher.id] === researcher.orcid,
    )
  )
    status = 'supported';
  else if (sameName.length > 0) status = 'ambiguous';
  else status = 'unverified';
  return {
    status,
    reasons: [...reasons],
    matchedWorkIds: matched.map((w) => w.paper.id),
    mismatchedWorkIds: mismatched.map((w) => w.paper.id),
    sameNameIds: [...sameNameIds],
    uncertainty: sameName.length > 0 ? ['same_display_name_ambiguity'] : [],
  };
}

export interface FitAssessment {
  readonly class: FitClass;
  /** Share of the project's keyword/method terms found in the works. */
  readonly topicSimilarity: number;
  /** Share of the project's wanted-capability terms (aims not already covered) found in the works. */
  readonly complementarity: number;
  readonly topicWorkIds: readonly string[];
  readonly capabilityWorkIds: readonly string[];
  readonly matchedTopicTerms: readonly string[];
  readonly matchedCapabilityTerms: readonly string[];
}

/** Terms the project already works on (keywords and methods) and the capability it still wants. */
export function projectTerms(
  project: Pick<Project, 'keywords' | 'methods' | 'aims'>,
): {
  topic: string[];
  capability: string[];
} {
  const topic = normalizeTerms(
    [...project.keywords, ...project.methods].map((f) => f.text).join(' '),
  );
  const known = new Set(topic);
  const capability = normalizeTerms(
    project.aims.map((f) => f.text).join(' '),
  ).filter((t) => !known.has(t));
  return { topic, capability };
}

export function assessFit(input: {
  project: Pick<Project, 'keywords' | 'methods' | 'aims'>;
  /** Only works that belong to the candidate (mismatched works are never passed in). */
  works: readonly { paper: AuthorWorks['works'][number]['paper'] }[];
}): FitAssessment {
  const { topic, capability } = projectTerms(input.project);
  const topicHit = new Set<string>();
  const capabilityHit = new Set<string>();
  const topicWorks: string[] = [];
  const capabilityWorks: string[] = [];
  for (const { paper } of input.works) {
    const terms = new Set(
      normalizeTerms(`${paper.title.text} ${paper.abstract?.text ?? ''}`),
    );
    const t = topic.filter((term) => terms.has(term));
    const c = capability.filter((term) => terms.has(term));
    t.forEach((term) => topicHit.add(term));
    c.forEach((term) => capabilityHit.add(term));
    if (t.length > 0) topicWorks.push(paper.id);
    if (c.length > 0) capabilityWorks.push(paper.id);
  }
  const topicSimilarity = topic.length ? topicHit.size / topic.length : 0;
  const complementarity = capability.length
    ? capabilityHit.size / capability.length
    : 0;
  // Complementary needs the wanted capability AND some relevance to the project's own topic.
  const fitClass: FitClass =
    complementarity > 0 && topicSimilarity > 0
      ? 'complementary'
      : topicSimilarity > 0
        ? 'similar'
        : 'unsupported';
  return {
    class: fitClass,
    topicSimilarity,
    complementarity,
    topicWorkIds: topicWorks,
    capabilityWorkIds: capabilityWorks,
    matchedTopicTerms: topic.filter((term) => topicHit.has(term)),
    matchedCapabilityTerms: capability.filter((term) =>
      capabilityHit.has(term),
    ),
  };
}

export interface StalenessAssessment {
  readonly datedItems: number;
  readonly recentItems: number;
  readonly staleItems: number;
  readonly undatedItems: number;
  /** Dated after the run's `asOf`: ignored, since it cannot prove recency. */
  readonly futureDatedItems: number;
  /** True only when there is dated evidence and none of it is inside the window. */
  readonly staleOnly: boolean;
  /** True when no item carries a usable date, so recency is unknown rather than stale. */
  readonly recencyUnknown: boolean;
}

export function assessStaleness(input: {
  affiliations: readonly {
    observedOn: string;
    sourceDate?: string | undefined;
    years?: readonly number[] | undefined;
  }[];
  works: readonly { publicationDate?: string | undefined }[];
  window: { start: string; end: string };
}): StalenessAssessment {
  // A source year denotes an interval, not an invented day. Boundary-year
  // intervals cannot establish recency at the frozen start/end dates.
  const affiliations = input.affiliations.map((affiliation) => {
    if (affiliation.sourceDate !== undefined) return affiliation.sourceDate;
    const years = affiliation.years ?? [];
    if (
      !years.length ||
      years.some((year) => !Number.isInteger(year) || year < 1 || year > 9999)
    )
      return undefined;
    const intervals = years.map((year) => ({
      start: String(year).padStart(4, '0') + '-01-01',
      end: String(year).padStart(4, '0') + '-12-31',
    }));
    const recent = intervals.find(
      (period) =>
        period.start >= input.window.start && period.end <= input.window.end,
    );
    if (recent) return recent.start;
    if (
      intervals.some(
        (period) =>
          period.end >= input.window.start && period.start <= input.window.end,
      )
    )
      return undefined;
    const stale = intervals.find((period) => period.end < input.window.start);
    return stale?.end ?? intervals[0]!.start;
  });
  const dates: (string | undefined)[] = [
    ...affiliations,
    ...input.works.map((w) => w.publicationDate),
  ];
  let recent = 0;
  let stale = 0;
  let undated = 0;
  let future = 0;
  for (const date of dates) {
    if (date === undefined || !isIsoDate(date)) undated += 1;
    else if (date > input.window.end) future += 1;
    else if (isWithinWindow(date, input.window)) recent += 1;
    else stale += 1;
  }
  const dated = recent + stale;
  return {
    datedItems: dated,
    recentItems: recent,
    staleItems: stale,
    undatedItems: undated,
    futureDatedItems: future,
    staleOnly: dated > 0 && recent === 0,
    recencyUnknown: dated === 0,
  };
}

/** An explicit user fact about prior contact. Absent facts leave every candidate `unknown`. */
export interface UserContactFact {
  readonly value: 'contacted' | 'excluded_by_user';
  readonly source: SourceReference;
  readonly orcid?: string;
  readonly authorId?: string;
  /** Kept for display only: a name never matches a candidate. */
  readonly displayName?: string;
}

/**
 * Explicit exclusion wins over `contacted`. A fact applies only through ORCID or author ID, so a
 * same-name person is left `unknown`. EML imports and the absence of a match never establish contact.
 */
export function resolvePriorContact(
  facts: readonly UserContactFact[],
  researcher: Pick<Researcher, 'id' | 'orcid'>,
): PriorContact {
  const applies = (fact: UserContactFact) =>
    (fact.authorId !== undefined && fact.authorId === researcher.id) ||
    (fact.orcid !== undefined &&
      researcher.orcid !== undefined &&
      fact.orcid === researcher.orcid);
  const excluded = facts.find(
    (fact) => fact.value === 'excluded_by_user' && applies(fact),
  );
  if (excluded) return { value: 'excluded_by_user', source: excluded.source };
  const contacted = facts.find(
    (fact) => fact.value === 'contacted' && applies(fact),
  );
  if (contacted) return { value: 'contacted', source: contacted.source };
  return { value: 'unknown' };
}
