import { z } from 'zod';
import type {
  ReferenceResolver,
  ResolvedRecord,
  ResolverOptions,
  ResolverResult,
} from '../resolver.js';
import { reconstructAbstract } from './normalize.js';
import { createResolverTransport } from './resolver-http.js';
import type { TransportOptions } from './resolver-http.js';
import { createDiskOpenAlexBudget } from './budget.js';
import type { OpenAlexBudget } from './budget.js';

const text = z.string().min(1).max(4096);
const locationSchema = z.object({
  landing_page_url: z.string().max(4096).nullish(),
  pdf_url: z.string().max(4096).nullish(),
  version: z
    .enum(['publishedVersion', 'acceptedVersion', 'submittedVersion'])
    .nullish(),
  source: z.object({ display_name: text.nullish() }).nullish(),
});
const workSchema = z.object({
  id: z.string().regex(/^https:\/\/openalex.org\/W[1-9]\d*$/),
  title: text.nullish(),
  display_name: text.nullish(),
  authorships: z
    .array(z.object({ author: z.object({ display_name: text }) }))
    .max(1000)
    .nullish(),
  publication_year: z.number().int().min(1).max(9999).nullish(),
  doi: z.string().max(2048).nullish(),
  type: text,
  primary_location: locationSchema.nullish(),
  locations: z.array(locationSchema).max(1000).nullish(),
  is_retracted: z.boolean().nullish(),
  abstract_inverted_index: z.unknown().optional(),
});
export interface OpenAlexRecord extends ResolvedRecord {
  locations: {
    landingPageUrl: string | null;
    pdfUrl: string | null;
    version: string | null;
    venue: string | null;
  }[];
  isRetracted: boolean | null;
  abstract: string | null;
}
type Result =
  | Exclude<ResolverResult, { status: 'found' }>
  | { status: 'found'; records: OpenAlexRecord[] };
export interface OpenAlexResolver extends ReferenceResolver {
  lookupById: (
    input: { doi?: string; arxivId?: string },
    options?: ResolverOptions,
  ) => Promise<Result>;
  lookupByEntry: (
    input: Parameters<ReferenceResolver['lookupByEntry']>[0],
    options?: ResolverOptions,
  ) => Promise<Result>;
  lookupByOpenAlexId: (
    id: string,
    options?: ResolverOptions,
  ) => Promise<Result>;
  budget: () => {
    day: string;
    spentUsd: number;
    limitUsd: number;
    available: boolean;
  };
}
const unavailable = (
  reason: Extract<ResolverResult, { status: 'unreachable' }>['reason'],
): Result => ({ status: 'unreachable', reason });
export function normalizeDoi(raw: string): string | null {
  const value = raw
    .trim()
    .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '')
    .toLowerCase();
  if (
    value.length > 2048 ||
    !/^10\.\d{4,9}\/[^\s?#\\\x00-\x1f\x7f]+$/i.test(value) ||
    value.split('/').some((p) => ['.', '..'].includes(p.replace(/%2e/gi, '.')))
  )
    return null;
  return value;
}
export function normalizeArxivId(raw: string): string | null {
  const value = raw
    .trim()
    .replace(/^https?:\/\/(?:www\.)?arxiv.org\/(?:abs|pdf)\//i, '')
    .replace(/^arxiv:/i, '')
    .replace(/\.pdf$/i, '')
    .replace(/v\d+$/i, '');
  return /^(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})$/.test(value)
    ? value
    : null;
}
function arxivFromUrl(raw: string | null | undefined) {
  if (!raw || !/^https?:\/\/(?:www\.)?arxiv.org\/(?:abs|pdf)\//i.test(raw))
    return null;
  return normalizeArxivId(raw);
}
export function createOpenAlexResolver(
  options: TransportOptions & {
    env?: NodeJS.ProcessEnv;
    dailyBudgetUsd?: number;
    budgetStore?: OpenAlexBudget;
    budgetDirectory?: string;
  } = {},
): OpenAlexResolver {
  const apiKey = (options.env ?? process.env).OPENALEX_API_KEY?.trim();
  if (apiKey && !/^[A-Za-z0-9._-]{1,512}$/.test(apiKey))
    throw new Error('INVALID_OPENALEX_KEY');
  const limit = options.dailyBudgetUsd ?? (apiKey ? 1 : 0.1);
  if (!Number.isFinite(limit) || limit < 0 || limit > (apiKey ? 1 : 0.1))
    throw new Error('INVALID_OPENALEX_BUDGET');
  const limitUnits = Math.floor(limit * 1_000_000);
  const now = options.now ?? Date.now;
  const budgetStore =
    options.budgetStore ??
    createDiskOpenAlexBudget(
      options.budgetDirectory ?? '.tools/reference-check/openalex-budget',
      apiKey ?? 'anonymous',
    );
  let available = true;
  let day = '',
    spent = 0;
  const refreshDay = () => {
    const current = new Date(now()).toISOString().slice(0, 10);
    if (current !== day) {
      day = current;
      spent = 0;
    }
  };
  const request = createResolverTransport(
    'https://api.openalex.org',
    100,
    options,
  );
  async function lookup(
    url: URL,
    search: boolean,
    signal?: AbortSignal,
  ): Promise<Result> {
    const result = await request(
      url,
      apiKey ? { authorization: 'Bearer ' + apiKey } : {},
      signal,
      async (reservationSignal) => {
        refreshDay();
        if (!search) return true;
        try {
          const reservation = await budgetStore.reserve(
            day,
            1000,
            limitUnits,
            reservationSignal,
          );
          spent = reservation.spent;
          available = true;
          return reservation.allowed;
        } catch {
          available = false;
          return false;
        }
      },
    );
    if (result.status !== 'ok') return result;
    try {
      const raw = search
        ? z.object({ results: z.array(z.unknown()).max(5) }).parse(result.value)
            .results
        : [result.value];
      const records = raw.map((item): OpenAlexRecord => {
        const work = workSchema.parse(item);
        const title = work.title ?? work.display_name;
        if (!title) throw new Error('INVALID_RESPONSE');
        const locations = (work.locations ?? []).map((location) => ({
          landingPageUrl: location.landing_page_url ?? null,
          pdfUrl: location.pdf_url ?? null,
          version: location.version ?? null,
          venue: location.source?.display_name ?? null,
        }));
        const doi = work.doi ? normalizeDoi(work.doi) : null;
        if (work.doi && !doi) throw new Error('INVALID_RESPONSE');
        return {
          title,
          authors: (work.authorships ?? []).map((a) => a.author.display_name),
          year: work.publication_year ?? null,
          venue: work.primary_location?.source?.display_name ?? null,
          type: work.type,
          doi,
          arxivId:
            locations
              .map(
                (l) => arxivFromUrl(l.landingPageUrl) ?? arxivFromUrl(l.pdfUrl),
              )
              .find(Boolean) ?? null,
          source: 'openalex',
          sourceUrl: work.id,
          retrievedAt: new Date(now()).toISOString(),
          locations,
          isRetracted: work.is_retracted ?? null,
          abstract: reconstructAbstract(work.abstract_inverted_index) ?? null,
        };
      });
      return records.length
        ? { status: 'found', records }
        : { status: 'not-found' };
    } catch {
      return unavailable('invalid-response');
    }
  }
  return {
    async lookupById(input, settings = {}) {
      if (
        !z
          .strictObject({
            doi: z.string().max(2048).optional(),
            arxivId: text.optional(),
          })
          .safeParse(input).success
      )
        return unavailable('invalid-input');
      if (!input.doi)
        return unavailable(input.arxivId ? 'unsupported-id' : 'invalid-input');
      const doi = normalizeDoi(input.doi);
      if (!doi) return unavailable('invalid-input');
      return lookup(
        new URL(
          'https://api.openalex.org/works/doi:' + encodeURIComponent(doi),
        ),
        false,
        settings.signal,
      );
    },
    async lookupByOpenAlexId(id, settings = {}) {
      const match = /^(?:https:\/\/openalex.org\/)?(W[1-9]\d*)$/i.exec(id);
      if (!match || id.length > 256) return unavailable('invalid-input');
      return lookup(
        new URL('https://api.openalex.org/works/' + match[1]!.toUpperCase()),
        false,
        settings.signal,
      );
    },
    async lookupByEntry(input, settings = {}) {
      const parsed = z
        .strictObject({
          title: text,
          authors: z.array(text).max(100).optional(),
          year: z.number().int().min(1).max(9999).optional(),
          venue: text.optional(),
        })
        .safeParse(input);
      if (!parsed.success) return unavailable('invalid-input');
      const url = new URL('https://api.openalex.org/works');
      url.searchParams.set('filter', 'title.search:' + parsed.data.title);
      url.searchParams.set('per_page', '5');
      return lookup(url, true, settings.signal);
    },
    budget() {
      refreshDay();
      return {
        day,
        spentUsd: spent / 1_000_000,
        limitUsd: limitUnits / 1_000_000,
        available,
      };
    },
  };
}
