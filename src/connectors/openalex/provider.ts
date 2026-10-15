import { z } from 'zod';
import { setTimeout as delay } from 'node:timers/promises';
import { ApplicationError } from '../../domain/errors.js';
import type { PaperProvider, PaperSearchResult } from '../papers.js';
import { paperSearchSchema, checkCancellation } from '../papers.js';
import { validated } from '../../domain/project-profile/service.js';
import { normalizeWork } from './normalize.js';

const optionsSchema = z.strictObject({
  apiKey: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .regex(/^[A-Za-z0-9._-]+$/)
    .optional(),
  maxPages: z.number().int().min(1).max(5).default(3),
  maxRetries: z.number().int().min(0).max(5).default(2),
  requestTimeoutMs: z.number().int().min(10).max(30000).default(5000),
  timeoutMs: z.number().int().min(10).max(30000).default(10000),
  maxRetryDelayMs: z.number().int().min(0).max(10000).default(2000),
});
const pageSchema = z.object({
  results: z.array(z.unknown()).max(100),
  meta: z.object({
    next_cursor: z.string().min(1).max(4096).nullable(),
    cost_usd: z.number().finite().nonnegative().optional(),
  }),
});
type Options = z.input<typeof optionsSchema>;
type Fetch = (url: URL, init: RequestInit) => Promise<Response>;

/** Also bounds injected/noncooperative transports and stream reads; late rejection is observed. */
async function interrupted<T>(
  work: () => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  signal.throwIfAborted();
  let abort!: () => void;
  const cancellation = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([
      cancellation,
      Promise.resolve().then(() => {
        signal.throwIfAborted();
        return work();
      }),
    ]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

async function readPage(response: Response, signal: AbortSignal) {
  if (!response.body) throw new ApplicationError('OUTPUT_INVALID');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await interrupted(() => reader.read(), signal);
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 2_000_000) throw new ApplicationError('OUTPUT_INVALID');
      chunks.push(chunk.value);
    }
    let raw: unknown;
    try {
      raw = JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
      );
    } catch {
      throw new ApplicationError('OUTPUT_INVALID');
    }
    const result = pageSchema.safeParse(raw);
    if (!result.success) throw new ApplicationError('OUTPUT_INVALID');
    return result.data;
  } finally {
    void reader.cancel().catch(() => {});
  }
}

/** Never shorten a provider's Retry-After to fit the local budget. */
function retryDelay(value: string | null, retries: number): number {
  if (value !== null) {
    if (/^\d+(?:\.\d+)?$/.test(value.trim())) return Number(value) * 1000;
    if (
      /^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)
    ) {
      const date = Date.parse(value);
      if (Number.isFinite(date)) return Math.max(0, date - Date.now());
    }
  }
  return 250 * 2 ** retries;
}

export function createOpenAlexProvider(
  options: Options = {},
  dependencies: { fetch?: Fetch } = {},
): PaperProvider {
  const config = validated(optionsSchema, options);
  const request = dependencies.fetch ?? fetch;
  return {
    mode: 'live',
    async search(context, rawInput) {
      checkCancellation(context.signal);
      const input = validated(paperSearchSchema, rawInput);
      const started = performance.now();
      const timeout = AbortSignal.timeout(config.timeoutMs);
      const signal = AbortSignal.any([context.signal, timeout]);
      const papers: PaperSearchResult['papers'] = [];
      const publicationDates: Record<string, string> = {};
      const warnings = new Set<PaperSearchResult['warnings'][number]>();
      const seen = new Set<string>();
      const cursors = new Set<string>();
      let cursor = '*';
      let requests = 0,
        pages = 0,
        retries = 0,
        duplicates = 0,
        invalidRecords = 0,
        incompleteRecords = 0;
      let costUsd = 0,
        costKnown = true;
      try {
        while (papers.length < input.limit) {
          signal.throwIfAborted();
          if (pages >= config.maxPages) {
            warnings.add('PAGE_LIMIT');
            break;
          }
          if (cursors.has(cursor)) throw new ApplicationError('OUTPUT_INVALID');
          cursors.add(cursor);
          const url = new URL('https://api.openalex.org/works');
          url.searchParams.set('search', input.query);
          url.searchParams.set('per_page', String(input.limit));
          url.searchParams.set('cursor', cursor);
          url.searchParams.set(
            'select',
            'id,title,display_name,authorships,publication_date,publication_year,doi,abstract_inverted_index',
          );
          let page: z.infer<typeof pageSchema>;
          while (true) {
            signal.throwIfAborted();
            const attemptSignal = AbortSignal.any([
              signal,
              AbortSignal.timeout(config.requestTimeoutMs),
            ]);
            let waitMs: number;
            let retryError: 'RATE_LIMITED' | 'PROVIDER_UNAVAILABLE' =
              'PROVIDER_UNAVAILABLE';
            try {
              requests++;
              const response = await interrupted(
                () =>
                  request(url, {
                    signal: attemptSignal,
                    redirect: 'error',
                    headers: {
                      Accept: 'application/json',
                      'User-Agent': 'RAi/0.1 (research-paper-retrieval)',
                      ...(config.apiKey
                        ? { Authorization: 'Bearer ' + config.apiKey }
                        : {}),
                    },
                  }),
                attemptSignal,
              );
              if (response.status === 200) {
                page = await readPage(response, attemptSignal);
                break;
              }
              void response.body?.cancel().catch(() => {});
              if (
                response.status !== 429 &&
                ![500, 502, 503, 504].includes(response.status)
              )
                throw new ApplicationError('PROVIDER_UNAVAILABLE');
              retryError =
                response.status === 429
                  ? 'RATE_LIMITED'
                  : 'PROVIDER_UNAVAILABLE';
              waitMs = retryDelay(response.headers.get('retry-after'), retries);
            } catch (error) {
              signal.throwIfAborted();
              if (error instanceof ApplicationError) {
                if (error.code === 'OUTPUT_INVALID') costKnown = false;
                throw error;
              }
              // A lost response cannot supply measured usage.
              costKnown = false;
              waitMs = retryDelay(null, retries);
            }
            if (
              retries >= config.maxRetries ||
              waitMs > config.maxRetryDelayMs ||
              waitMs >= config.timeoutMs - (performance.now() - started)
            )
              throw new ApplicationError(retryError);
            await delay(waitMs, undefined, { signal });
            retries++;
          }
          pages++;
          if (page.meta.cost_usd === undefined) costKnown = false;
          else costUsd += page.meta.cost_usd;
          if (!Number.isFinite(costUsd)) costKnown = false;
          const recordedAt = new Date().toISOString();
          for (const raw of page.results) {
            const normalized = normalizeWork(raw, { mode: 'live', recordedAt });
            if (!normalized) {
              invalidRecords++;
              warnings.add('INVALID_RECORDS');
              continue;
            }
            if (normalized.incomplete) {
              incompleteRecords++;
              warnings.add('INCOMPLETE_METADATA');
            }
            if (seen.has(normalized.paper.id)) {
              duplicates++;
              continue;
            }
            seen.add(normalized.paper.id);
            papers.push(normalized.paper);
            if (normalized.publicationDate)
              publicationDates[normalized.paper.id] =
                normalized.publicationDate;
            if (papers.length >= input.limit) break;
          }
          if (page.meta.next_cursor === null || page.results.length === 0)
            break;
          cursor = page.meta.next_cursor;
        }
      } catch (error) {
        checkCancellation(context.signal);
        if (timeout.aborted) throw new ApplicationError('OPERATION_TIMEOUT');
        if (!(error instanceof ApplicationError))
          throw new ApplicationError('PROVIDER_UNAVAILABLE');
        if (papers.length === 0) throw error;
        if (
          error.code === 'RATE_LIMITED' ||
          error.code === 'PROVIDER_UNAVAILABLE' ||
          error.code === 'OUTPUT_INVALID'
        )
          warnings.add(error.code);
        else throw error;
      }
      checkCancellation(context.signal);
      if (timeout.aborted) throw new ApplicationError('OPERATION_TIMEOUT');
      return {
        mode: 'live',
        status: warnings.size ? 'partial' : 'complete',
        warnings: [...warnings],
        papers,
        publicationDates,
        usage: {
          provider: 'openalex',
          retries,
          ...(costKnown ? { costUsd } : {}),
        },
        retrieval: {
          requests,
          pages,
          durationMs: performance.now() - started,
          duplicates,
          invalidRecords,
          incompleteRecords,
        },
      };
    },
  };
}
