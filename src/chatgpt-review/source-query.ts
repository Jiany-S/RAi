import { normalizeArxivId } from '../connectors/arxiv/index.js';
import { normalizeDoi } from '../connectors/dblp/query.js';
import type { ResolvedRecord } from '../connectors/resolver.js';

export type ExactSourceQuery =
  | { kind: 'doi'; doi: string }
  | ({ kind: 'arxiv' } & NonNullable<ReturnType<typeof normalizeArxivId>>);

/** Parse identifiers only; URLs are never fetched or followed here. */
export function exactSourceQuery(terms: string): ExactSourceQuery | undefined {
  const arxiv = normalizeArxivId(terms);
  if (arxiv) return { kind: 'arxiv', ...arxiv };
  const doi = normalizeDoi(terms);
  if (doi) return { kind: 'doi', doi: doi.toLowerCase() };
  return undefined;
}

/** Remove the optional legacy subject class while retaining the exact version. */
export const canonicalArxivWork = (id: string) =>
  id.replace(/\.[A-Z]{2}(?=\/)/u, '');
export function exactSourceMatches(
  query: ExactSourceQuery,
  record: ResolvedRecord | undefined,
): boolean {
  if (!record) return false;
  if (query.kind === 'doi')
    return (
      !!record.doi && normalizeDoi(record.doi)?.toLowerCase() === query.doi
    );
  const id = record.arxivId && normalizeArxivId(record.arxivId);
  const observed = normalizeArxivId(record.sourceUrl);
  if (
    !id ||
    !observed ||
    canonicalArxivWork(id.id) !== canonicalArxivWork(query.id) ||
    canonicalArxivWork(observed.id) !== canonicalArxivWork(query.id)
  )
    return false;
  // ResolvedRecord permits structural arXiv extensions. Candidate normalization
  // also reads this supplied version, so it cannot contradict either identifier.
  const suppliedVersion = 'version' in record ? record.version : undefined;
  if (
    suppliedVersion !== undefined &&
    suppliedVersion !== null &&
    (typeof suppliedVersion !== 'number' ||
      !Number.isInteger(suppliedVersion) ||
      suppliedVersion < 1 ||
      suppliedVersion > 99999)
  )
    return false;
  const versions = [id.version, observed.version, suppliedVersion].filter(
    (version): version is number => typeof version === 'number',
  );
  return (
    versions.every((version) => version === versions[0]) &&
    (query.version === null || observed.version === query.version)
  );
}

const words = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** A complete phrase may reuse text; one common word cannot intercept another query. */
export function cachedSourceMatches(
  terms: string,
  source: { title: string; text: string; record?: ResolvedRecord },
): boolean {
  const exact = exactSourceQuery(terms);
  if (exact) {
    // An unversioned arXiv request means a fresh index lookup, not a cached old revision.
    if (exact.kind === 'arxiv' && exact.version === null) return false;
    return exactSourceMatches(exact, source.record);
  }
  if (/^https?:\/\//iu.test(terms)) return false;
  const query = words(terms);
  return (
    !!query &&
    [source.title, source.text].some((value) =>
      (' ' + words(value) + ' ').includes(' ' + query + ' '),
    )
  );
}
