import { normalizeText } from '../inject/metadata.js';
import { arxivId } from '../mask/select.js';
import { normalizeDoi, OPENALEX_WORK_FIELDS } from '../run/metadata-queries.js';
import {
  resolverIndexes,
  type JsonValue,
  type ResolverIndex,
  type ResolverQuery,
  type ResolverResponse,
} from '../run/types.js';

export interface Work {
  title: string;
  doi: string;
  arxiv: string | null;
}

export function applicableControlsIndexes(
  work: Work,
): readonly ResolverIndex[] {
  return work.arxiv || !work.doi
    ? ['crossref', 'openalex', 'arxiv']
    : ['crossref', 'openalex'];
}

export interface IndexedWork {
  title: string;
  doi: string;
  arxiv: string | null;
  published: string;
  publicationYear: number | null;
  publishedVersion: boolean;
}

type Outcome =
  | { status: 'not-found' | 'unreachable' }
  | { status: 'found'; work: IndexedWork };
const record = (raw: JsonValue | undefined): Record<string, JsonValue> =>
  raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
const text = (raw: JsonValue | undefined) =>
  typeof raw === 'string' ? raw.trim() : '';
const first = (raw: JsonValue | undefined) =>
  Array.isArray(raw) ? raw[0] : raw;
export const doiValue = normalizeDoi;
export const preprintDoi = (value: string) =>
  /^10\.48550\/arxiv\./i.test(value);
const doiPath = (value: string) =>
  value.split('/').map(encodeURIComponent).join('/');

export function queries(work: Work): ResolverQuery[] {
  const title = (work.title || work.doi || work.arxiv || '').slice(0, 400);
  if (!title) return [];
  const crossref = new URL('https://api.crossref.org/works');
  if (work.doi && !preprintDoi(work.doi))
    crossref.pathname += '/' + doiPath(work.doi);
  else {
    crossref.searchParams.set('query.bibliographic', title);
    crossref.searchParams.set('rows', '1');
  }
  const openalex = new URL('https://api.openalex.org/works');
  const doi = work.doi || (work.arxiv && '10.48550/arXiv.' + work.arxiv);
  if (doi) openalex.pathname += '/https://doi.org/' + doiPath(doi);
  else {
    openalex.searchParams.set('search', title);
    openalex.searchParams.set('per_page', '1');
  }
  openalex.searchParams.set('select', OPENALEX_WORK_FIELDS);
  const arxiv = new URL('https://export.arxiv.org/api/query');
  if (work.arxiv) arxiv.searchParams.set('id_list', work.arxiv);
  else
    arxiv.searchParams.set(
      'search_query',
      'ti:"' + title.replace(/["\\]/g, ' ') + '"',
    );
  arxiv.searchParams.set('max_results', '3');
  const dblp = new URL('https://dblp.org/search/publ/api');
  dblp.searchParams.set('q', title);
  dblp.searchParams.set('format', 'json');
  dblp.searchParams.set('h', '3');
  const semantic = new URL('https://api.semanticscholar.org/graph/v1/paper');
  if (work.doi || work.arxiv) {
    semantic.pathname += work.doi
      ? '/DOI:' + doiPath(work.doi)
      : '/ARXIV:' + encodeURIComponent(work.arxiv!);
  } else {
    semantic.pathname += '/search';
    semantic.searchParams.set('query', title);
    semantic.searchParams.set('limit', '3');
  }
  semantic.searchParams.set(
    'fields',
    'title,year,externalIds,publicationDate,venue',
  );
  const urls = [crossref, openalex, semantic, arxiv, dblp];
  return resolverIndexes.map((index, i) => ({ index, url: urls[i]!.href }));
}

function rows(
  index: ResolverIndex,
  body: JsonValue,
  query: ResolverQuery,
): JsonValue[] | undefined {
  const root = record(body);
  switch (index) {
    case 'crossref': {
      if (!('message' in root))
        return Object.keys(root).length ? undefined : [];
      const message = record(root.message);
      const parameters = new URL(query.url).searchParams;
      if (!parameters.has('query.bibliographic') && !parameters.has('filter'))
        return [message];
      return Array.isArray(message.items) ? message.items : undefined;
    }
    case 'openalex':
      return new URL(query.url).searchParams.has('search') ||
        new URL(query.url).searchParams.has('filter')
        ? Array.isArray(root.results)
          ? root.results
          : undefined
        : [body];
    case 'semantic-scholar':
      return new URL(query.url).searchParams.has('query')
        ? Array.isArray(root.data)
          ? root.data
          : undefined
        : [body];
    case 'arxiv':
      return Array.isArray(root.entries) ? root.entries : undefined;
    case 'dblp': {
      const hits = record(record(root.result).hits);
      if (Array.isArray(hits.hit))
        return hits.hit.map((hit) => record(hit).info ?? null);
      return hits['@total'] === '0' || hits['@total'] === 0 ? [] : undefined;
    }
  }
}

function normalize(raw: JsonValue): IndexedWork {
  const row = record(raw);
  const ids = record(row.externalIds);
  const issued = first(first(record(row.issued)['date-parts']));
  const year = Number(issued ?? row.publication_year ?? row.year ?? NaN);
  return {
    title: text(first(row.title)) || text(row.display_name),
    doi: doiValue(text(row.DOI ?? row.doi ?? ids.DOI)),
    arxiv: arxivId(text(ids.ArXiv ?? row.id ?? row.ee)),
    published: text(row.published ?? row.publicationDate),
    publicationYear: Number.isInteger(year) && year > 0 ? year : null,
    publishedVersion:
      [
        'journal-article',
        'proceedings-article',
        'book-chapter',
        'book',
      ].includes(text(row.type)) &&
      Boolean(text(first(row['container-title'])) || text(row.publisher)),
  };
}

export function similarTitle(left: string, right: string) {
  const words = (value: string) =>
    new Set(normalizeText(value).split(' ').filter(Boolean));
  const a = words(left);
  const b = words(right);
  const union = new Set([...a, ...b]).size;
  return (
    union > 0 && [...a].filter((word) => b.has(word)).length / union >= 0.9
  );
}

export function indexed(
  query: ResolverQuery,
  work: Work,
  response: ResolverResponse,
): Outcome {
  if (response.status !== 'found') return { status: response.status };
  const hits = rows(query.index, response.payload, query);
  if (!hits) return { status: 'unreachable' };
  const params = new URL(query.url).searchParams;
  const doiBatch = params.has('filter');
  const doi =
    work.doi ||
    (query.index === 'openalex' && work.arxiv
      ? '10.48550/arxiv.' + work.arxiv
      : '');
  const match = hits
    .map(normalize)
    .find((hit) =>
      doiBatch
        ? Boolean(doi && doi === hit.doi)
        : query.index === 'arxiv' && params.has('id_list')
          ? Boolean(work.arxiv && work.arxiv === hit.arxiv)
          : Boolean(doi && doi === hit.doi) ||
            Boolean(work.arxiv && work.arxiv === hit.arxiv) ||
            similarTitle(work.title, hit.title),
    );
  return match ? { status: 'found', work: match } : { status: 'not-found' };
}
