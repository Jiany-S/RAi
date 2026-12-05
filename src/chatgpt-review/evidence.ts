import { arxivPdfLimits, readArxivPdf, selectedArxivPdf } from './arxiv-pdf.js';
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
import {
  canonicalArxivWork,
  exactSourceQuery,
  exactSourceMatches,
} from './source-query.js';

import { publicEvidenceUrl } from '../references/audit/public-web-url.js';
import {
  createPublicWebSource,
  defaultPublicWebHosts,
  publicWebLimits,
  PublicWebSourceError,
} from './public-web-source.js';

/** Public indexes plus explicit PMLR and configured public webpage selection. */
export function createPublicChatEvidence(
  options: {
    fetch?: typeof fetch;
    maxRequests?: number;
    publicationFetcher?: SelectedFileFetcher;
    extractPublication?: typeof extractDocument;
    arxivPdfFetcher?: SelectedFileFetcher;
    publicWebHosts?: readonly string[];
    publicWebFetcher?: SelectedFileFetcher;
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
  const webHosts = new Set(options.publicWebHosts ?? defaultPublicWebHosts);
  const webDownload =
    options.publicWebFetcher ??
    createSelectedFileFetcher({
      allowedHosts: [...webHosts],
      maxBytes: publicWebLimits.maxBytes,
      timeoutMs: publicWebLimits.timeoutMs,
      accept: 'text/html',
    });
  const web = createPublicWebSource((url, signal, budget) => {
    reserve();
    return webDownload(url, signal, budget);
  });
  const arxivDownload =
    options.arxivPdfFetcher ??
    createSelectedFileFetcher({
      allowedHosts: ['arxiv.org'],
      maxBytes: arxivPdfLimits.maxBytes,
      timeoutMs: arxivPdfLimits.timeoutMs,
    });
  const search: ChatEvidencePort['search'] = async (terms, signal) => {
    if (canonicalPmlrUrl(terms)) return publication(terms, signal);
    const exact = exactSourceQuery(terms);
    const pdfUrl = selectedArxivPdf(terms);
    if (
      !exact &&
      /^https?:\/\//iu.test(terms) &&
      !/proceedings\.mlr\.press/iu.test(terms)
    ) {
      const url = publicEvidenceUrl(terms);
      if (!url || !webHosts.has(new URL(url).hostname))
        throw new PublicWebSourceError('WEB_SOURCE_URL_REFUSED');
      return web(url, signal);
    }
    if (
      !exact &&
      (/^https?:\/\//iu.test(terms) || /proceedings\.mlr\.press/iu.test(terms))
    )
      throw new PmlrSourceError('PMLR_URL_REFUSED');
    const records: ResolvedRecord[] = [];
    if (exact) {
      const resolver = resolvers[exact.kind === 'doi' ? 0 : 1]!;
      const result = await resolver.lookupById(
        exact.kind === 'doi'
          ? { doi: exact.doi }
          : { arxivId: pdfUrl ? canonicalArxivWork(exact.query) : exact.query },
        { signal },
      );
      if (result.status === 'found') {
        const matched = result.records.filter((record) =>
          exactSourceMatches(exact, record),
        );
        const pdfRecord = matched[0];
        if (pdfUrl && exact.kind === 'arxiv' && pdfRecord && !signal.aborted) {
          const {
            title,
            authors,
            year,
            venue,
            type,
            source,
            sourceUrl,
            retrievedAt,
          } = pdfRecord;
          const pages = await readArxivPdf(
            pdfUrl,
            {
              title,
              authors,
              year,
              venue,
              type,
              doi: null,
              arxivId: canonicalArxivWork(exact.query),
              source,
              sourceUrl,
              retrievedAt,
            },
            (url, caller, budget) => {
              reserve();
              return arxivDownload(url, caller, budget);
            },
            signal,
            options.extractPublication,
          );
          if (pages.length) return pages;
        }
        records.push(...matched.filter((record) => !!record.abstract?.trim()));
      }
    }
    if (!exact) {
      const lists = await Promise.all(
        resolvers.map(async (resolver, index) => {
          if (signal.aborted) return [];
          const result = await resolver.lookupByEntry(
            { title: terms },
            { signal },
          );
          if (result.status !== 'found' || signal.aborted) return [];
          const matches: ResolvedRecord[] = [];
          for (const candidate of result.records.slice(0, 3)) {
            if (signal.aborted) break;
            // An arXiv DOI is not an arXiv lookup key. Pin the observed revision.
            const query =
              index === 1
                ? exactSourceQuery(candidate.sourceUrl)
                : candidate.doi
                  ? exactSourceQuery(candidate.doi)
                  : undefined;
            if (
              !query ||
              query.kind !== (index === 1 ? 'arxiv' : 'doi') ||
              (query.kind === 'arxiv' && query.version === null) ||
              !exactSourceMatches(query, candidate)
            )
              continue;
            const verified = await resolver.lookupById(
              query.kind === 'arxiv'
                ? { arxivId: query.query }
                : { doi: query.doi },
              { signal },
            );
            if (verified.status !== 'found' || signal.aborted) continue;
            const match = verified.records.find((record) =>
              exactSourceMatches(query, record),
            );
            if (
              match?.abstract?.trim() &&
              !matches.some(
                (record) =>
                  record.doi === match.doi &&
                  record.arxivId === match.arxivId &&
                  record.sourceUrl === match.sourceUrl,
              )
            )
              matches.push(match);
          }
          return matches;
        }),
      );
      // Verify each provider's bounded candidates before sharing the return cap.
      for (let row = 0; row < 3 && records.length < 3; row++)
        for (const list of lists) {
          const record = list[row];
          if (record && records.length < 3) records.push(record);
        }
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
          ...(pdfUrl
            ? [
                'The exact arXiv PDF was unavailable or yielded no usable extracted text.',
              ]
            : []),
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
