import { createCrossrefResolver } from '../connectors/crossref/index.js';
import {
  createArxivResolver,
  normalizeArxivId,
} from '../connectors/arxiv/index.js';
import type { ResolvedRecord } from '../connectors/resolver.js';
import type { ChatEvidencePort } from './service.js';
import type { PreparedSource } from './preparation.js';
import { digest } from './preparation.js';
import { canonicalPmlrUrl } from '../references/audit/bibliography-binding.js';
import {
  createPmlrSourceProvider,
  PmlrSourceError,
  PMLR_SOURCE_LIMITS,
} from './pmlr-source.js';
import { createSelectedFileFetcher } from '../citation-projects/file-fetch.js';
import type { SelectedFileFetcher } from '../citation-projects/file-fetch.js';
import type { extractDocument } from '../documents/extract.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { exactSourceQuery, exactSourceMatches } from './source-query.js';

/** Public indexes and explicit canonical PMLR publication selection. No model or arbitrary URL fetch. */
export function createPublicChatEvidence(
  options: {
    fetch?: typeof fetch;
    maxRequests?: number;
    publicationFetcher?: SelectedFileFetcher;
    extractPublication?: typeof extractDocument;
  } = {},
): ChatEvidencePort {
  const maximum = options.maxRequests ?? 60;
  // One search owns its dispatch ceiling; shared resolver instances retain their
  // provider pacing/queues without one researcher's usage exhausting everyone.
  const requestScope = new AsyncLocalStorage<{ requests: number }>();
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > 250)
    throw Error('INVALID_PUBLIC_INDEX_BUDGET');
  const transport = options.fetch ?? fetch;
  const reserve = () => {
    const scope = requestScope.getStore();
    if (!scope || scope.requests >= maximum)
      throw Error('PUBLIC_INDEX_REQUEST_LIMIT');
    scope.requests++;
  };
  const bounded: typeof fetch = async (input, init) => {
    reserve();
    return transport(input, init);
  };
  const resolvers = [
    createCrossrefResolver({ fetch: bounded }),
    createArxivResolver({ fetch: bounded }),
  ];
  const publicationDownload =
    options.publicationFetcher ??
    createSelectedFileFetcher({
      allowedHosts: ['proceedings.mlr.press'],
      maxBytes: PMLR_SOURCE_LIMITS.pdfBytes,
      timeoutMs: PMLR_SOURCE_LIMITS.deadlineMs,
    });
  const publication = createPmlrSourceProvider({
    fetchFile: async (url, signal, budget) => {
      reserve();
      return publicationDownload(url, signal, budget);
    },
    ...(options.extractPublication
      ? { extract: options.extractPublication }
      : {}),
  });
  const search: ChatEvidencePort['search'] = async (terms, signal) => {
    if (canonicalPmlrUrl(terms)) return publication(terms, signal);
    const exact = exactSourceQuery(terms);
    if (
      !exact &&
      (/^https?:\/\//iu.test(terms) || /proceedings\.mlr\.press/iu.test(terms))
    )
      throw new PmlrSourceError('PMLR_URL_REFUSED');
    const records: ResolvedRecord[] = [];
    if (exact) {
      const resolver = resolvers[exact.kind === 'doi' ? 0 : 1]!;
      const result = await resolver.lookupById(
        exact.kind === 'doi' ? { doi: exact.doi } : { arxivId: exact.query },
        { signal },
      );
      if (result.status === 'found')
        records.push(
          ...result.records.filter(
            (record) =>
              exactSourceMatches(exact, record) && !!record.abstract?.trim(),
          ),
        );
    }
    for (const resolver of exact ? [] : resolvers) {
      if (signal.aborted) break;
      const result = await resolver.lookupByEntry({ title: terms }, { signal });
      if (result.status !== 'found') continue;
      for (const candidate of result.records.slice(0, 3)) {
        const id = candidate.doi
          ? { doi: candidate.doi }
          : candidate.arxivId
            ? { arxivId: candidate.arxivId }
            : undefined;
        if (!id) continue;
        const verified = await resolver.lookupById(id, { signal });
        if (verified.status !== 'found') continue;
        const match = verified.records.find((r) =>
          candidate.doi
            ? r.doi?.toLowerCase() === candidate.doi.toLowerCase()
            : r.arxivId === candidate.arxivId,
        );
        if (
          match?.abstract?.trim() &&
          !records.some(
            (r) => r.doi === match.doi && r.arxivId === match.arxivId,
          )
        )
          records.push(match);
        if (records.length >= 3) break;
      }
      if (records.length >= 3) break;
    }
    return records.map((raw): PreparedSource => {
      // Keep the durable record contract; arXiv's resolver also returns revision history fields.
      const observed = raw.arxivId ? normalizeArxivId(raw.sourceUrl) : null;
      const record = {
        title: raw.title,
        authors: raw.authors,
        year: raw.year,
        venue: raw.venue,
        type: raw.type,
        doi: raw.doi,
        arxivId: raw.arxivId,
        source: raw.source,
        sourceUrl: raw.sourceUrl,
        retrievedAt: raw.retrievedAt,
        abstract: raw.abstract!,
        ...(observed?.version !== null && observed?.version !== undefined
          ? { version: observed.version }
          : {}),
      };
      return {
        id:
          'public-' +
          digest([
            record.doi,
            record.arxivId,
            record.sourceUrl,
            record.abstract,
          ]),
        title: record.title,
        work: record.arxivId
          ? 'arxiv:' + (observed?.query ?? record.arxivId)
          : 'doi:' + record.doi,
        text: record.abstract!,
        locator: {
          kind: 'web',
          url: record.sourceUrl,
          label: 'Public-index abstract',
        },
        access: 'abstract',
        record,
        identityOrigin: 'retrieved',
        limitations: [
          'Public-index metadata and abstract only; publisher full text was not inspected.',
          'Identifier matching establishes index consistency, not scientific truth or claim support.',
        ],
      };
    });
  };
  return {
    search: (terms, signal) =>
      requestScope.run({ requests: 0 }, () => search(terms, signal)),
  };
}
