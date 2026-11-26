import { setTimeout } from 'node:timers/promises';
import {
  resolverResponseSchema,
  unreachable,
  type Resolver,
} from '../../../benchmarks/reference-check/run/types.js';

const hosts = { crossref: 'api.crossref.org', openalex: 'api.openalex.org' };

export function publicMetadata() {
  const requests = new Map<string, number>();
  const last = new Map<string, number>();
  const refusals = new Map<string, number>();
  const statuses = new Map<string, number>();
  let stopped = false;
  const resolver: Resolver = async (query, signal) => {
    const url = new URL(query.url);
    if (
      (query.index !== 'crossref' && query.index !== 'openalex') ||
      url.host !== hosts[query.index] ||
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      query.method === 'POST'
    )
      throw new Error('UNEXPECTED_METADATA_ENDPOINT');
    const host = url.host;
    if (stopped) return unreachable('upstream');
    const delay = (last.get(host) ?? -Infinity) + 1000 - performance.now();
    if (delay > 0) await setTimeout(Math.ceil(delay), undefined, { signal });
    last.set(host, performance.now());
    requests.set(host, (requests.get(host) ?? 0) + 1);
    const response = await fetch(url, {
      signal,
      redirect: 'error',
      headers: { accept: 'application/json' },
    });
    const status = host + ':' + response.status;
    statuses.set(status, (statuses.get(status) ?? 0) + 1);
    const consecutive = [401, 403, 429, 503].includes(response.status)
      ? (refusals.get(host) ?? 0) + 1
      : 0;
    refusals.set(host, consecutive);
    stopped = consecutive >= 2;
    if (response.status === 404) return { status: 'not-found' };
    if (!response.ok) return unreachable('upstream');
    const parsed = resolverResponseSchema.safeParse({
      status: 'found',
      payload: await response.json(),
    });
    return parsed.success ? parsed.data : unreachable('upstream');
  };
  return {
    resolver,
    assertAvailable() {
      if (stopped) throw new Error('METADATA_REFUSED_TWICE');
    },
    counts: () => ({
      requests: Object.fromEntries(requests),
      statuses: Object.fromEntries(statuses),
    }),
  };
}
