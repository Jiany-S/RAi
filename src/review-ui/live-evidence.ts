import { createCrossrefResolver } from '../connectors/crossref/index.js';
import { createArxivResolver } from '../connectors/arxiv/index.js';
import type { ResolvedRecord } from '../connectors/resolver.js';
import {
  assessSourceEvidence,
  candidateFromRecord,
  sourceCandidateKey,
} from '../references/audit/evidence.js';
import type { Candidate } from '../references/audit/evidence.js';
import type {
  Observation,
  ResolutionCache,
} from '../references/resolution-contracts.js';
import { canonicalQuery } from '../references/resolution-contracts.js';
import { deterministicEvidencePort } from './service.js';
import type { EvidencePort } from './service.js';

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
  async function discoverCandidates(
    terms: string,
    signal: AbortSignal,
    partial: () => void,
  ) {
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
    const candidates: Candidate[] = [];
    const seen = new Set<string>();
    // Interleave indexes rather than allowing one index to occupy every slot.
    for (let row = 0; row < 5 && candidates.length < 5; row++) {
      for (const list of lists) {
        const record = list[row];
        if (!record) continue;
        const prepared = candidateFromRecord(record);
        const key = sourceCandidateKey(prepared);
        if (!seen.has(key) && candidates.length < 5) {
          seen.add(key);
          candidates.push(prepared);
        }
      }
    }
    if (unavailable) partial();
    if (!candidates.length && unavailable)
      throw new Error('PUBLIC_INDEX_UNAVAILABLE');
    return candidates;
  }
  return {
    assess: assessSourceEvidence,
    async prepare(...args: Parameters<EvidencePort['prepare']>) {
      let partialDiscovery = false;
      const port = deterministicEvidencePort({
        resolution,
        discover: (terms, signal) =>
          discoverCandidates(terms, signal, () => {
            partialDiscovery = true;
          }),
      });
      const result = await port.prepare(...args);
      const status: typeof result.status = partialDiscovery
        ? 'partial'
        : result.status;
      return {
        ...result,
        status,
        limitations: [
          ...new Set([
            ...result.limitations,
            ...(partialDiscovery ? ['partial-discovery'] : []),
          ]),
        ],
        sourceUsage: { totalRequests: requests, maxRequests },
      };
    },
    usage: () => ({
      requests,
      maxRequests,
      cachedObservations: observations.size,
    }),
  };
}
