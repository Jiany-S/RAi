import { ApplicationError } from '../../domain/errors.js';
import type {
  Project,
  SourceReference,
} from '../../domain/project-profile/contracts.js';
import type { Paper } from '../../connectors/papers.js';
import { workflowOutputs } from '../contracts.js';
import type { WorkflowOutput } from '../contracts.js';
import { normalizeTerms } from './text.js';

export const RADAR_STRATEGY_VERSION = 'radar-keyword@1';

export type ProfileField = 'keyword' | 'method' | 'aim';
type ProfileFact = Project['keywords'][number];
export type ProfileTerm = {
  term: string;
  weight: number;
  field: ProfileField;
  fact: ProfileFact;
};
export type PaperMatch = {
  term: string;
  field: ProfileField;
  fact: ProfileFact;
  inTitle: boolean;
  inAbstract: boolean;
};
export type Recommendation = WorkflowOutput<'radar'>['recommendations'][number];
type RankableProject = Pick<Project, 'keywords' | 'methods' | 'aims'>;

const FIELD_WEIGHT: Record<ProfileField, number> = {
  keyword: 3,
  method: 2,
  aim: 1,
};
const TITLE_MULTIPLIER = 2;
const ABSTRACT_MULTIPLIER = 1;
const MAX_EVIDENCE = 50;
const MAX_EXPLANATION_LENGTH = 500;
const recommendationSchema =
  workflowOutputs.radar.shape.recommendations.element;

/** Highest-weight field wins when a term appears in several; order is keywords, methods, aims. */
export function buildProfileTerms(project: RankableProject): ProfileTerm[] {
  const seen = new Set<string>();
  const terms: ProfileTerm[] = [];
  for (const [field, facts] of [
    ['keyword', project.keywords],
    ['method', project.methods],
    ['aim', project.aims],
  ] as const)
    for (const fact of facts)
      for (const term of normalizeTerms(fact.text)) {
        if (seen.has(term)) continue;
        seen.add(term);
        terms.push({ term, weight: FIELD_WEIGHT[field], field, fact });
      }
  return terms;
}

/** Pure and deterministic. Paper text is data: it is only tokenized, never interpreted. */
export function scorePaper(
  paper: Paper,
  profileTerms: readonly ProfileTerm[],
): { score: number; matches: PaperMatch[] } {
  const title = new Set(normalizeTerms(paper.title.text));
  const abstract = new Set(normalizeTerms(paper.abstract?.text ?? ''));
  let score = 0;
  const matches: PaperMatch[] = [];
  for (const { term, weight, field, fact } of profileTerms) {
    const inTitle = title.has(term);
    const inAbstract = abstract.has(term);
    if (!inTitle && !inAbstract) continue;
    score +=
      weight *
      ((inTitle ? TITLE_MULTIPLIER : 0) +
        (inAbstract ? ABSTRACT_MULTIPLIER : 0));
    matches.push({ term, field, fact, inTitle, inAbstract });
  }
  return { score, matches };
}

function describeMatches(matches: readonly PaperMatch[]): string {
  const groups = (['keyword', 'method', 'aim'] as const)
    .map((field) => ({
      field,
      terms: matches.filter((match) => match.field === field),
    }))
    .filter((group) => group.terms.length > 0)
    .map(
      ({ field, terms }) =>
        `${field}: ${terms
          .map(
            (m) =>
              `${m.term} (${[m.inTitle && 'title', m.inAbstract && 'abstract'].filter(Boolean).join('+')})`,
          )
          .join(', ')}`,
    );
  const text = `Keyword overlap with project profile; ${groups.join('; ')}.`;
  return text.length <= MAX_EXPLANATION_LENGTH
    ? text
    : `${text.slice(0, MAX_EXPLANATION_LENGTH - 3)}...`;
}

function stableKey(source: SourceReference): string {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(source).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    ),
  );
}

function buildEvidence(
  paper: Paper,
  matches: readonly PaperMatch[],
): SourceReference[] {
  const seen = new Set<string>();
  const evidence: SourceReference[] = [];
  for (const source of [
    ...paper.sources,
    ...matches.map((match) => match.fact.source),
  ]) {
    const key = stableKey(source);
    if (seen.has(key)) continue;
    seen.add(key);
    evidence.push(source);
  }
  return evidence.slice(0, MAX_EVIDENCE);
}

/** Pure ranking: score desc, then paper id asc. Zero-score papers are dropped. No clock, no I/O. */
export function rankPapers(
  papers: readonly Paper[],
  project: RankableProject,
  limit: number,
): Recommendation[] {
  const profileTerms = buildProfileTerms(project);
  // A repeated paper id is one paper: keep the first occurrence so it cannot be recommended twice.
  const seen = new Set<string>();
  const unique = papers.filter((paper) => {
    if (seen.has(paper.id)) return false;
    seen.add(paper.id);
    return true;
  });
  return unique
    .map((paper) => ({ paper, ...scorePaper(paper, profileTerms) }))
    .filter((entry) => entry.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.paper.id < b.paper.id ? -1 : a.paper.id > b.paper.id ? 1 : 0),
    )
    .slice(0, limit)
    .map(({ paper, score, matches }) => {
      const parsed = recommendationSchema.safeParse({
        paper,
        score,
        explanation: {
          trust: 'untrusted',
          text: describeMatches(matches),
          source: RADAR_STRATEGY_VERSION,
        },
        evidence: buildEvidence(paper, matches),
      });
      if (!parsed.success) throw new ApplicationError('OUTPUT_INVALID');
      return parsed.data;
    });
}
