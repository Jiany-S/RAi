import type { ResolverQuery } from './types.js';

export const OPENALEX_WORK_FIELDS =
  'id,doi,display_name,publication_year,cited_by_count,referenced_works';

export const normalizeDoi = (value: string) =>
  value
    .trim()
    .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '')
    .toLowerCase();

type BatchIndex = 'openalex' | 'crossref' | 'arxiv';

export function identifierBatches(
  index: BatchIndex,
  identifiers: readonly string[],
) {
  const unique = [...new Set(identifiers)].sort();
  const batches: { identifiers: string[]; query: ResolverQuery }[] = [];
  for (let i = 0; i < unique.length; i += 50) {
    const group = unique.slice(i, i + 50);
    const count = String(group.length);
    let url: URL;
    if (index === 'openalex') {
      url = new URL('https://api.openalex.org/works');
      url.searchParams.set(
        'filter',
        'doi:' + group.map((doi) => 'https://doi.org/' + doi).join('|'),
      );
      url.searchParams.set('per_page', count);
      url.searchParams.set('select', OPENALEX_WORK_FIELDS);
    } else if (index === 'arxiv') {
      url = new URL('https://export.arxiv.org/api/query');
      url.searchParams.set('id_list', group.join(','));
      url.searchParams.set('max_results', count);
    } else {
      url = new URL('https://api.crossref.org/works');
      url.searchParams.set(
        'filter',
        group.map((doi) => 'doi:' + doi).join(','),
      );
      url.searchParams.set('rows', count);
    }
    batches.push({ identifiers: group, query: { index, url: url.href } });
  }
  return batches;
}
