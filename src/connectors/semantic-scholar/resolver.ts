import { z } from 'zod';
import type {
  ReferenceResolver,
  ResolvedRecord,
  ResolverResult,
} from '../resolver.js';
import { normalizeDoi, normalizeArxivId } from '../openalex/resolver.js';
import { createResolverTransport } from '../openalex/resolver-http.js';
import type { TransportOptions } from '../openalex/resolver-http.js';

const text = z.string().min(1).max(4096);
const paperSchema = z.object({
  paperId: z.string().regex(/^[a-f0-9]{40}$/i),
  title: text,
  authors: z
    .array(z.object({ name: text }))
    .max(1000)
    .nullish(),
  year: z.number().int().min(1).max(9999).nullish(),
  venue: z.string().max(4096).nullish(),
  publicationVenue: z.object({ name: text }).nullish(),
  publicationTypes: z.array(text).max(50).nullish(),
  externalIds: z
    .object({ DOI: z.string().max(2048).optional(), ArXiv: text.optional() })
    .nullish(),
  publicationDate: z.iso.date().nullish(),
  abstract: z.string().max(100000).nullish(),
});
export interface SemanticScholarRecord extends ResolvedRecord {
  abstract: string | null;
  publicationDate: string | null;
  publicationTypes: string[];
}
const fields =
  'title,authors,year,venue,publicationVenue,publicationTypes,externalIds,publicationDate,abstract';
const unavailable = (
  reason: Extract<ResolverResult, { status: 'unreachable' }>['reason'],
): ResolverResult => ({ status: 'unreachable', reason });
export function createSemanticScholarResolver(
  options: TransportOptions & { env?: NodeJS.ProcessEnv } = {},
): ReferenceResolver {
  const apiKey = (options.env ?? process.env).SEMANTIC_SCHOLAR_API_KEY?.trim();
  if (apiKey && !/^[\x21-\x7e]{1,512}$/.test(apiKey))
    throw new Error('INVALID_SEMANTIC_SCHOLAR_KEY');
  const request = createResolverTransport(
    'https://api.semanticscholar.org',
    // The introductory key limit is cumulative across endpoints. Leave
    // headroom below one request/second, including retries.
    1250,
    options,
  );
  const now = options.now ?? Date.now;
  async function lookup(
    path: string,
    title: string | undefined,
    signal?: AbortSignal,
  ): Promise<ResolverResult> {
    const url = new URL('https://api.semanticscholar.org/graph/v1/' + path);
    url.searchParams.set('fields', fields);
    if (title) url.searchParams.set('query', title);
    const result = await request(
      url,
      apiKey ? { 'x-api-key': apiKey } : {},
      signal,
    );
    if (result.status !== 'ok') return result;
    try {
      const raw = title
        ? z.object({ data: z.array(z.unknown()).max(1) }).parse(result.value)
            .data
        : [result.value];
      const records = raw.map((value): SemanticScholarRecord => {
        const paper = paperSchema.parse(value);
        const doi = paper.externalIds?.DOI
          ? normalizeDoi(paper.externalIds.DOI)
          : null;
        const arxivId = paper.externalIds?.ArXiv
          ? normalizeArxivId(paper.externalIds.ArXiv)
          : null;
        if (
          (paper.externalIds?.DOI && !doi) ||
          (paper.externalIds?.ArXiv && !arxivId)
        )
          throw new Error('INVALID_RESPONSE');
        return {
          title: paper.title,
          authors: (paper.authors ?? []).map((a) => a.name),
          year: paper.year ?? null,
          venue: paper.publicationVenue?.name ?? (paper.venue || null),
          type: paper.publicationTypes?.[0] ?? 'unknown',
          doi,
          arxivId,
          source: 'semantic-scholar',
          sourceUrl: 'https://www.semanticscholar.org/paper/' + paper.paperId,
          retrievedAt: new Date(now()).toISOString(),
          abstract: paper.abstract ?? null,
          publicationDate: paper.publicationDate ?? null,
          publicationTypes: paper.publicationTypes ?? [],
        };
      });
      return records.length
        ? { status: 'found', records }
        : { status: 'not-found' };
    } catch {
      return unavailable('invalid-response');
    }
  }
  return {
    async lookupById(input, settings = {}) {
      if (
        !z
          .strictObject({
            doi: z.string().max(2048).optional(),
            arxivId: text.optional(),
          })
          .safeParse(input).success
      )
        return unavailable('invalid-input');
      const doi = input.doi ? normalizeDoi(input.doi) : null;
      const arxiv = input.arxivId ? normalizeArxivId(input.arxivId) : null;
      if ((input.doi && !doi) || (input.arxivId && !arxiv) || (!doi && !arxiv))
        return unavailable('invalid-input');
      return lookup(
        'paper/' +
          (doi
            ? 'DOI:' + encodeURIComponent(doi)
            : 'ARXIV:' + encodeURIComponent(arxiv!)),
        undefined,
        settings.signal,
      );
    },
    async lookupByEntry(input, settings = {}) {
      const parsed = z
        .strictObject({
          title: text,
          authors: z.array(text).max(100).optional(),
          year: z.number().int().min(1).max(9999).optional(),
          venue: text.optional(),
        })
        .safeParse(input);
      if (!parsed.success) return unavailable('invalid-input');
      return lookup('paper/search/match', parsed.data.title, settings.signal);
    },
  };
}
