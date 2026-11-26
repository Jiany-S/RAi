import { z } from 'zod';
import type { Query, Reference } from '../input.js';

const workSchema = z.object({
  DOI: z.string().optional(),
  title: z.array(z.string()).optional(),
  author: z
    .array(
      z.object({ given: z.string().optional(), family: z.string().optional() }),
    )
    .optional(),
  issued: z.object({ 'date-parts': z.array(z.array(z.number())) }).optional(),
  'container-title': z.array(z.string()).optional(),
});

export async function crossref(reference: Reference, request: Query) {
  if (!reference.doi && !reference.title)
    return { status: 'unreachable' as const, reason: 'upstream' as const };
  const url = new URL('https://api.crossref.org/works');
  if (reference.doi)
    url.pathname +=
      '/' + reference.doi.split('/').map(encodeURIComponent).join('/');
  else {
    url.searchParams.set('query.bibliographic', reference.title.slice(0, 400));
    url.searchParams.set('rows', '1');
  }
  const result = await request({ index: 'crossref', url: url.href });
  if (result.status !== 'found') return result;
  const response = z.object({ message: z.unknown() }).safeParse(result.payload);
  if (!response.success)
    return { status: 'unreachable' as const, reason: 'upstream' as const };
  const hit = reference.doi
    ? workSchema.safeParse(response.data.message)
    : z.object({ items: z.array(workSchema) }).safeParse(response.data.message);
  if (!hit.success)
    return { status: 'unreachable' as const, reason: 'upstream' as const };
  const work = 'items' in hit.data ? hit.data.items[0] : hit.data;
  return work
    ? { status: 'found' as const, work }
    : { status: 'not-found' as const };
}
