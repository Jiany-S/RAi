import { z } from 'zod';
import {
  identifierBatches,
  normalizeDoi,
  OPENALEX_WORK_FIELDS,
} from '../../../benchmarks/reference-check/run/metadata-queries.js';
import type { Query, Reference } from '../input.js';
const workSchema = z.object({
  id: z.string(),
  doi: z.string().nullable().optional(),
  display_name: z.string().nullable().optional(),
  publication_year: z.number().int().positive().optional(),
  cited_by_count: z.number().int().nonnegative().optional(),
  referenced_works: z.array(z.string()).optional(),
});
const listSchema = z.object({ results: z.array(workSchema) });

export function openAlexId(value: string) {
  return /^(?:https:\/\/openalex\.org\/)?(W\d+)$/i
    .exec(value)?.[1]
    ?.toUpperCase();
}

export async function openAlex(request: Query, lookup: Reference | string) {
  const url = new URL('https://api.openalex.org/works');
  if (typeof lookup === 'string') {
    const id = openAlexId(lookup);
    if (!id) return;
    url.pathname += '/' + id;
  } else {
    const doi =
      lookup.doi || (lookup.arxiv && '10.48550/arXiv.' + lookup.arxiv);
    if (doi)
      url.pathname +=
        '/https://doi.org/' + doi.split('/').map(encodeURIComponent).join('/');
    else if (lookup.title) {
      url.searchParams.set('search', lookup.title.slice(0, 400));
      url.searchParams.set('per_page', '1');
    } else return;
  }
  url.searchParams.set('select', OPENALEX_WORK_FIELDS);
  const result = await request({ index: 'openalex', url: url.href });
  if (result.status !== 'found') return;
  const body = url.searchParams.has('search')
    ? listSchema.safeParse(result.payload).data?.results[0]
    : workSchema.safeParse(result.payload).data;
  return body;
}

export async function openAlexSeeds(
  request: Query,
  references: readonly Reference[],
) {
  const doiFor = (reference: Reference) =>
    normalizeDoi(
      reference.doi ||
        (reference.arxiv ? '10.48550/arxiv.' + reference.arxiv : ''),
    );
  const batchable = (id: string) => id && !/[,|]/.test(id);
  const ids = references.map(doiFor).filter(batchable);
  const found = new Map<string, z.infer<typeof workSchema>>();
  for (const { query, identifiers } of identifierBatches('openalex', ids)) {
    const response = await request(query);
    if (response.status !== 'found') continue;
    const rows = listSchema.safeParse(response.payload).data?.results ?? [];
    for (const row of rows) {
      const doi = row.doi && normalizeDoi(row.doi);
      if (doi && identifiers.includes(doi) && !found.has(doi))
        found.set(doi, row);
    }
  }
  const seeds = [];
  for (const reference of references) {
    const doi = doiFor(reference);
    const work = batchable(doi)
      ? found.get(doi)
      : await openAlex(request, reference);
    if (work) seeds.push(work);
  }
  return seeds;
}
