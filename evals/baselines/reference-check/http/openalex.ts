import { z } from 'zod';
import type { Query, Reference } from '../input.js';
const workSchema = z.object({
  id: z.string(),
  doi: z.string().nullable().optional(),
  display_name: z.string().nullable().optional(),
  publication_year: z.number().int().positive().optional(),
  cited_by_count: z.number().int().nonnegative().optional(),
  referenced_works: z.array(z.string()).optional(),
});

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
  url.searchParams.set(
    'select',
    'id,doi,display_name,publication_year,cited_by_count,referenced_works',
  );
  const result = await request({ index: 'openalex', url: url.href });
  if (result.status !== 'found') return;
  const body = url.searchParams.has('search')
    ? z.object({ results: z.array(workSchema) }).safeParse(result.payload).data
        ?.results[0]
    : workSchema.safeParse(result.payload).data;
  return body;
}
