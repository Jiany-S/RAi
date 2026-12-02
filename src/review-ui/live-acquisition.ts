import { createArxivResolver } from '../connectors/arxiv/index.js';
import { createCrossrefResolver } from '../connectors/crossref/index.js';
import { createSourceAcquisition } from '../references/retrieval/source-acquisition.js';
import type { SourceAcquisitionOptions } from '../references/retrieval/source-acquisition.js';

/** Explicit anonymous public metadata only; not a hosted grant or model service. */
export function createPublicSourceAcquisition(
  options: Omit<SourceAcquisitionOptions, 'discovery' | 'resolvers'> & {
    fetch?: typeof fetch;
    maxRequests?: number;
  },
) {
  const maxRequests = options.maxRequests ?? 100;
  if (!Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > 250)
    throw new Error('INVALID_PUBLIC_ACQUISITION_BUDGET');
  const transport = options.fetch ?? fetch;
  let requests = 0,
    budgetRefusals = 0,
    scopeRefusals = 0;
  const boundedFetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      !['api.crossref.org', 'export.arxiv.org'].includes(url.hostname)
    ) {
      scopeRefusals++;
      throw new Error('PUBLIC_ACQUISITION_SCOPE_LIMIT');
    }
    if (init?.signal?.aborted) throw new Error('PUBLIC_ACQUISITION_CANCELLED');
    if (requests >= maxRequests) {
      budgetRefusals++;
      throw new Error('PUBLIC_ACQUISITION_REQUEST_LIMIT');
    }
    // Count actual dispatch attempts, including provider retries. Cached and
    // read-only operations never consult this network fence.
    requests++;
    return transport(input, { ...init, redirect: 'error' });
  };
  const crossref = createCrossrefResolver({ fetch: boundedFetch });
  const arxiv = createArxivResolver({ fetch: boundedFetch });
  const acquisition = createSourceAcquisition({
    id: options.id,
    revision: options.revision,
    generation: options.generation,
    scopeId: options.scopeId,
    ...(options.current ? { current: options.current } : {}),
    ...(options.limits ? { limits: options.limits } : {}),
    discovery: { crossref, arxiv },
    resolvers: { crossref, arxiv },
  });
  return {
    ...acquisition,
    usage: () => ({
      requests,
      maxRequests,
      httpDispatches: requests,
      maxHttpDispatches: maxRequests,
      budgetRefusals,
      scopeRefusals,
    }),
  };
}
