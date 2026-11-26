import { setTimeout } from 'node:timers/promises';
import {
  diagnosticHeaders,
  openAlexHeaders,
  openAlexKey,
  publicMetadataPayload,
  publicQueryUrl,
  redactCredential,
} from '../../../benchmarks/reference-check/run/auth.js';
import {
  resolverResponseSchema,
  unreachable,
  type Resolver,
  type ResolverIndex,
  type ResolverQuery,
} from '../../../benchmarks/reference-check/run/types.js';
import type { Query } from '../input.js';

const hosts = {
  crossref: 'api.crossref.org',
  openalex: 'api.openalex.org',
  arxiv: 'export.arxiv.org',
  dblp: 'dblp.org',
  'semantic-scholar': 'api.semanticscholar.org',
} satisfies Record<ResolverIndex, string>;

function atom(text: string) {
  if (!/<feed(?:\s|>)/.test(text)) return null;
  const entries = [
    ...text.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/g),
  ].map(([, entry]) => {
    const field = (tag: string) =>
      (
        new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>').exec(
          entry!,
        )?.[1] ?? ''
      )
        .replace(
          /&(?:amp|lt|gt|quot|apos);/g,
          (entity) =>
            ({
              '&amp;': '&',
              '&lt;': '<',
              '&gt;': '>',
              '&quot;': '"',
              '&apos;': "'",
            })[entity] ?? entity,
        )
        .replace(/\s+/g, ' ')
        .trim();
    return {
      id: field('id'),
      title: field('title'),
      published: field('published'),
      summary: field('summary'),
    };
  });
  if (entries.some(({ id }) => !/^https?:\/\/arxiv\.org\/abs\//.test(id)))
    return null;
  return { entries };
}

function retryDelay(header: string | null): number {
  if (!header) return 0;
  const delay = /^\d+$/.test(header)
    ? Number(header) * 1000
    : Date.parse(header) - Date.now();
  return Number.isNaN(delay) ? 0 : Math.max(0, Math.min(delay, 30_000));
}

export function publicMetadata(
  fetcher = fetch,
  now = () => performance.now(),
  sleep: (delay: number, signal: AbortSignal) => Promise<void> = (
    delay,
    signal,
  ) => setTimeout(delay, undefined, { signal }),
  apiKey = openAlexKey(),
) {
  const requests = new Map<string, number>();
  const last = new Map<string, number>();
  const refusals = new Map<string, number>();
  const statuses = new Map<string, number>();
  const limited: {
    host: string;
    headers: Record<string, string>;
    body: string;
  }[] = [];
  const outcomes = new WeakMap<
    ResolverQuery,
    { status: number; retryAfter: number | null }
  >();
  const retryAt = new WeakMap<ResolverQuery, number>();
  let semanticScholarLimited = false;
  let stopped = false;
  const resolver: Resolver = async (query, signal) => {
    const url = publicQueryUrl(query.url);
    if (
      url.host !== hosts[query.index] ||
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      query.method === 'POST'
    )
      throw new Error('UNEXPECTED_METADATA_ENDPOINT');
    const host = url.host;
    const pacing =
      query.index === 'arxiv'
        ? url.searchParams.has('search_query')
          ? 5000
          : 3000
        : 1000;
    if (
      stopped ||
      (query.index === 'semantic-scholar' && semanticScholarLimited)
    )
      return unreachable('upstream');
    const delay =
      Math.max(
        (last.get(host) ?? -Infinity) + pacing,
        retryAt.get(query) ?? -Infinity,
      ) - now();
    if (delay > 0) await sleep(Math.ceil(delay), signal);
    last.set(host, now());
    requests.set(host, (requests.get(host) ?? 0) + 1);
    const response = await fetcher(url, {
      signal,
      redirect: 'error',
      headers: {
        accept: 'application/json',
        ...(query.index === 'openalex' ? openAlexHeaders(apiKey) : {}),
      },
    });
    const status = host + ':' + response.status;
    statuses.set(status, (statuses.get(status) ?? 0) + 1);
    const retryAfter = response.headers.get('retry-after');
    outcomes.set(query, {
      status: response.status,
      retryAfter: retryAfter === null ? null : retryDelay(retryAfter),
    });
    if (response.status === 429) {
      const body = redactCredential(
        await response.text().catch(() => ''),
        apiKey,
      );
      limited.push({
        host,
        headers: diagnosticHeaders(response.headers, apiKey),
        body: [...body].slice(0, 200).join(''),
      });
    } else if (!response.ok) await response.body?.cancel().catch(() => {});
    if (response.status === 404) return { status: 'not-found' };
    if (!response.ok) return unreachable('upstream');
    const payload: unknown =
      query.index === 'arxiv'
        ? atom(await response.text())
        : await response.json();
    if (query.index === 'arxiv' && payload === null)
      return unreachable('upstream');
    const parsed = resolverResponseSchema.safeParse({
      status: 'found',
      payload,
    });
    return parsed.success && parsed.data.status === 'found'
      ? {
          status: 'found',
          payload: publicMetadataPayload(parsed.data.payload, apiKey),
        }
      : unreachable('upstream');
  };
  return {
    resolver,
    openAlexAuthenticated: Boolean(apiKey),
    rateLimits: () => structuredClone(limited),
    async request(query: ResolverQuery, guarded: Query) {
      let response = await guarded(query);
      const takeOutcome = () => {
        const outcome = outcomes.get(query);
        outcomes.delete(query);
        return outcome;
      };
      const initial = takeOutcome();
      if (!initial) return response; // A cache hit or a refusal before HTTP.
      let status = initial.status;
      const arxivBackoff =
        query.index === 'arxiv' &&
        status === 429 &&
        initial.retryAfter === null;
      const delays = arxivBackoff
        ? [30_000, 120_000]
        : status === 429 || status === 503
          ? [initial.retryAfter ?? 0]
          : [];
      let delayFromHeader: number | null = null;
      try {
        for (const delay of delays) {
          retryAt.set(query, now() + (delayFromHeader ?? delay));
          response = await guarded(query);
          const retried = takeOutcome();
          if (!retried) break;
          status = retried.status;
          if (status !== 429) break;
          delayFromHeader = retried.retryAfter;
        }
      } finally {
        retryAt.delete(query);
        outcomes.delete(query);
      }
      const host = new URL(query.url).host;
      if (query.index === 'semantic-scholar' && status === 429) {
        semanticScholarLimited = true;
        return response;
      }
      const consecutive = [401, 403, 429, 503].includes(status)
        ? (refusals.get(host) ?? 0) + 1
        : 0;
      refusals.set(host, consecutive);
      if (consecutive >= 2) {
        stopped = true;
        throw new Error('METADATA_REFUSED_TWICE');
      }
      return response;
    },
    counts: () => ({
      requests: Object.fromEntries(requests),
      statuses: Object.fromEntries(statuses),
    }),
  };
}
