import type { Additions } from '../../benchmarks/reference-check/additions/schema.js';
import { budgetProfile } from '../../benchmarks/reference-check/run/budget.js';
import { openAlex, openAlexId } from './http/openalex.js';
import type { Query, Reference } from './input.js';

const OPENALEX_RETRY_RESERVE = 25;
const MAX_CANDIDATES = 100;

export interface Candidate {
  work: Additions['paperWide'][number]['work'];
  count: number;
  citedBy: number;
}

export async function cocitation(
  references: readonly Reference[],
  request: Query,
): Promise<Candidate[]> {
  const remaining = new Map<string, string[]>();
  const counts = new Map<string, number>();
  for (const reference of references) {
    const seed = await openAlex(request, reference);
    const id = seed && openAlexId(seed.id);
    if (id && !remaining.has(id))
      remaining.set(id, seed.referenced_works ?? []);
  }
  for (const related of remaining.values()) {
    for (const id of new Set(related.map(openAlexId))) {
      if (id && !remaining.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  const ranked = [...counts].sort(
    ([a, av], [b, bv]) => bv - av || a.localeCompare(b),
  );
  const candidates: Candidate[] = [];
  // Use the same candidate cutoff in cold and replay, leaving room for live retries.
  const limit = Math.max(
    0,
    Math.min(
      MAX_CANDIDATES,
      budgetProfile.requestsPerIndex -
        references.length -
        OPENALEX_RETRY_RESERVE,
    ),
  );
  for (const [id, count] of ranked.slice(0, limit)) {
    const record = await openAlex(request, id);
    if (!record) continue;
    const title = record.display_name?.trim();
    if (!title) continue;
    candidates.push({
      work: {
        title,
        ...(record.doi
          ? { doi: record.doi.replace(/^https?:\/\/doi\.org\//i, '') }
          : {}),
        ...(record.publication_year ? { year: record.publication_year } : {}),
      },
      count,
      citedBy: record.cited_by_count ?? 0,
    });
  }
  return candidates;
}

export function rank(
  candidates: readonly Candidate[],
  score: 'count' | 'citedBy',
): Additions['paperWide'] {
  return candidates.map((candidate, index) => ({
    rank: index + 1,
    work: candidate.work,
    score: candidate[score],
  }));
}
