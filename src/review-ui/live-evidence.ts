import { z } from 'zod';
import { createCrossrefResolver } from '../connectors/crossref/index.js';
import { createArxivResolver } from '../connectors/arxiv/index.js';
import type { ResolvedRecord } from '../connectors/resolver.js';
import {
  assessSourceEvidence,
  candidateFromRecord,
  prepareSelectedSourceEvidence,
  sourceCandidateKey,
  workIdentifiers,
} from '../references/audit/evidence.js';
import type {
  EvidenceResult,
  SourceEvidence,
} from '../references/audit/evidence.js';
import { draftRevision, fingerprint } from '../references/audit/scan.js';
import type { Draft, Gap } from '../references/audit/scan.js';
import type {
  Observation,
  ResolutionCache,
} from '../references/resolution-contracts.js';
import { canonicalQuery } from '../references/resolution-contracts.js';
import { ReviewTransportError } from './contracts.js';
import { deterministicEvidencePort } from './service.js';
import type { EvidencePort } from './service.js';

// Keep the result below the owned review's 128 KB evidence response ceiling.
const maxDiscoveryCandidateBytes = 120_000;
const discoveryInput = z.strictObject({
  discoveryOnly: z.literal(true),
  searchTerms: z.string().trim().min(1).max(240),
});

function discoveryObservation(
  gap: Gap,
  record: ResolvedRecord,
  observationScope?: string,
): SourceEvidence {
  const { abstract, ...metadata } = record;
  const oversized = !!abstract && Buffer.byteLength(abstract, 'utf8') > 12_000;
  const text = !oversized && abstract?.trim() ? abstract : undefined;
  const original = candidateFromRecord(record);
  const work = workIdentifiers(original.reference);
  const inspectedWork = work.at(-1);
  return {
    id: fingerprint([
      'public-index-discovery@1',
      observationScope,
      gap.id,
      gap.revision,
      metadata,
      text,
    ]),
    revision: gap.revision,
    claimId: gap.id,
    original,
    record: metadata,
    identity: 'unverified',
    relevance: 'candidate',
    scope: text ? 'abstract-only' : 'none',
    support: 'not-assessed',
    chain: [],
    ...(text
      ? {
          inspectedText: text,
          ...(inspectedWork ? { inspectedWork } : {}),
          passage: { text, start: 0, end: text.length, locator: 'Abstract' },
        }
      : {}),
    limitations: [
      'discovery-observation',
      'identity-unconfirmed',
      'full-text-unavailable',
      ...(text
        ? []
        : [oversized ? 'evidence-too-large' : 'abstract-unavailable']),
    ],
  };
}

/** Explicit public-metadata access; no model, arbitrary URL, or full-text download. */
export function createPublicIndexEvidence(
  options: {
    fetch?: typeof fetch;
    maxRequests?: number;
  } = {},
) {
  const maxRequests = options.maxRequests ?? 100;
  if (!Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > 250)
    throw new Error('INVALID_PUBLIC_INDEX_BUDGET');
  const transport = options.fetch ?? fetch;
  let requests = 0;
  const boundedFetch: typeof fetch = async (input, init) => {
    if (requests >= maxRequests) throw new Error('PUBLIC_INDEX_REQUEST_LIMIT');
    requests++;
    return transport(input, init);
  };
  const crossref = createCrossrefResolver({ fetch: boundedFetch });
  const arxiv = createArxivResolver({ fetch: boundedFetch });
  const observations = new Map<string, Observation>();
  const cache: ResolutionCache = {
    async read(index, query) {
      const key = index + ':' + canonicalQuery(query);
      const value = observations.get(key);
      if (value) {
        observations.delete(key);
        observations.set(key, value);
      }
      return value ? structuredClone(value) : undefined;
    },
    async write(index, query, value) {
      // Transient outages and request-budget failures must remain retryable.
      if (value.result.status === 'unreachable') return;
      // Bound both individual records and aggregate process-local cache memory.
      if (Buffer.byteLength(JSON.stringify(value), 'utf8') > 128_000) return;
      const key = index + ':' + canonicalQuery(query);
      observations.delete(key);
      observations.set(key, structuredClone(value));
      if (observations.size > 64)
        observations.delete(observations.keys().next().value!);
    },
  };
  const resolution = { resolvers: { crossref, arxiv }, cache };
  async function discoverRecords(terms: string, signal: AbortSignal) {
    const results = await Promise.allSettled([
      crossref.lookupByEntry({ title: terms }, { signal }),
      arxiv.lookupByEntry({ title: terms }, { signal }),
    ]);
    const lists: ResolvedRecord[][] = [];
    let unavailable = false;
    for (const result of results) {
      if (
        result.status === 'rejected' ||
        result.value.status === 'unreachable'
      ) {
        unavailable = true;
        lists.push([]);
      } else
        lists.push(result.value.status === 'found' ? result.value.records : []);
    }
    const records: ResolvedRecord[] = [];
    const seen = new Set<string>();
    // Interleave indexes rather than allowing one index to occupy every slot.
    for (let row = 0; row < 5 && records.length < 5; row++) {
      for (const list of lists) {
        const record = list[row];
        if (!record) continue;
        const key = sourceCandidateKey(candidateFromRecord(record));
        if (!seen.has(key) && records.length < 5) {
          seen.add(key);
          records.push(record);
        }
      }
    }
    return { records, unavailable };
  }

  function withUsage(result: EvidenceResult, partialDiscovery = false) {
    return {
      ...result,
      status: partialDiscovery ? ('partial' as const) : result.status,
      limitations: [
        ...new Set([
          ...result.limitations,
          ...(partialDiscovery ? ['partial-discovery'] : []),
        ]),
      ],
      sourceUsage: { totalRequests: requests, maxRequests },
    };
  }

  return {
    assess: assessSourceEvidence,
    async prepare(...args: Parameters<EvidencePort['prepare']>) {
      const [draft, gap, input, signal, observationScope] = args;
      const discovery = discoveryInput.safeParse(input);
      if (discovery.success) {
        if (
          draftRevision(draft) !== gap.revision ||
          draft.sources[gap.file]?.slice(gap.start, gap.end) !== gap.claim
        )
          return withUsage({
            status: 'partial',
            candidates: [],
            limitations: ['stale-claim'],
          });
        if (signal.aborted)
          return withUsage({
            status: 'partial',
            candidates: [],
            limitations: ['stopped'],
          });
        if (requests >= maxRequests)
          return withUsage({
            status: 'partial',
            candidates: [],
            limitations: ['discovery-only', 'public-index-budget-exhausted'],
          });
        const { records, unavailable } = await discoverRecords(
          discovery.data.searchTerms,
          signal,
        );
        if (signal.aborted)
          return withUsage({
            status: 'partial',
            candidates: [],
            limitations: ['stopped'],
          });
        const candidates: SourceEvidence[] = [];
        let bytes = 0;
        for (const record of records) {
          const observation = discoveryObservation(
            gap,
            record,
            observationScope,
          );
          const size =
            Buffer.byteLength(JSON.stringify(observation), 'utf8') + 1;
          if (bytes + size > maxDiscoveryCandidateBytes) continue;
          candidates.push(observation);
          bytes += size;
        }
        return withUsage(
          {
            status: 'partial',
            candidates,
            limitations: [
              'discovery-only',
              ...(candidates.length ? ['candidate-selection-required'] : []),
              ...(records.length > candidates.length
                ? ['discovery-result-limit']
                : []),
              ...(!records.length && unavailable
                ? ['discovery-unavailable']
                : []),
              ...(unavailable && requests >= maxRequests
                ? ['public-index-budget-exhausted']
                : []),
            ],
          },
          unavailable,
        );
      }

      let partialDiscovery = false;
      const port = deterministicEvidencePort({
        resolution,
        async discover(terms, signal) {
          const { records, unavailable } = await discoverRecords(terms, signal);
          partialDiscovery = unavailable;
          if (!records.length && unavailable)
            throw new Error('PUBLIC_INDEX_UNAVAILABLE');
          return records.map(candidateFromRecord);
        },
      });
      return withUsage(await port.prepare(...args), partialDiscovery);
    },
    async prepareSelected(
      draft: Draft,
      gap: Gap,
      candidate: SourceEvidence,
      signal: AbortSignal,
    ) {
      if (
        candidate.revision !== gap.revision ||
        candidate.claimId !== gap.id ||
        candidate.identity !== 'unverified' ||
        !candidate.limitations.includes('discovery-observation')
      )
        throw new ReviewTransportError('INVALID_INPUT');
      return withUsage(
        await prepareSelectedSourceEvidence(
          draft,
          gap,
          candidate.original,
          resolution,
          signal,
        ),
      );
    },
    usage: () => ({
      requests,
      maxRequests,
      cachedObservations: observations.size,
    }),
  };
}
