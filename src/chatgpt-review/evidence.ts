import { createCrossrefResolver } from '../connectors/crossref/index.js';
import { createArxivResolver } from '../connectors/arxiv/index.js';
import type { ResolvedRecord } from '../connectors/resolver.js';
import type { ChatEvidencePort } from './service.js';
import type { PreparedSource } from './preparation.js';
import { digest } from './preparation.js';

/** Explicitly enabled public scholarly metadata/abstract retrieval. No model or arbitrary URL fetch. */
export function createPublicChatEvidence(
  options: { fetch?: typeof fetch; maxRequests?: number } = {},
): ChatEvidencePort {
  const maximum = options.maxRequests ?? 60;
  let requests = 0;
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > 250)
    throw Error('INVALID_PUBLIC_INDEX_BUDGET');
  const transport = options.fetch ?? fetch;
  const bounded: typeof fetch = async (input, init) => {
    if (requests >= maximum) throw Error('PUBLIC_INDEX_REQUEST_LIMIT');
    requests++;
    return transport(input, init);
  };
  const resolvers = [
    createCrossrefResolver({ fetch: bounded }),
    createArxivResolver({ fetch: bounded }),
  ];
  return {
    async search(terms, signal) {
      const records: ResolvedRecord[] = [];
      for (const resolver of resolvers) {
        if (signal.aborted) break;
        const result = await resolver.lookupByEntry(
          { title: terms },
          { signal },
        );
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
      return records.map((record): PreparedSource => ({
        id: 'public-' + digest([record.doi, record.arxivId, record.abstract]),
        title: record.title,
        work: record.doi ? 'doi:' + record.doi : 'arxiv:' + record.arxivId,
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
      }));
    },
  };
}
