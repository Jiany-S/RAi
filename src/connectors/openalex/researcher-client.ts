import { z } from 'zod';
import { setTimeout as delay } from 'node:timers/promises';
import { ApplicationError } from '../../domain/errors.js';
import { validated } from '../../domain/project-profile/service.js';
import type { ResearcherContext } from '../researchers.js';
import { object } from './researcher-normalize.js';

export const researcherOptionsSchema = z.strictObject({
  apiKey: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .regex(/^[A-Za-z0-9._-]+$/)
    .optional(),
  maxPages: z.number().int().min(1).max(5).default(1),
  maxRetries: z.number().int().min(0).max(5).default(2),
  requestTimeoutMs: z.number().int().min(1).max(5000).default(5000),
  maxRetryDelayMs: z.number().int().min(0).max(2000).default(1000),
});
export type ResearcherOptions = z.input<typeof researcherOptionsSchema>;
export type ResearcherFetch = (
  url: URL,
  init: RequestInit,
) => Promise<Response>;
export function checkResearcherContext(context: ResearcherContext): void {
  if (context.signal.aborted) throw new ApplicationError('OPERATION_CANCELLED');
  if (!Number.isFinite(context.deadlineAt))
    throw new ApplicationError('INVALID_INPUT');
  if (Date.now() >= context.deadlineAt)
    throw new ApplicationError('OPERATION_TIMEOUT');
}
/** Bounds injected transports and body streams even if they ignore AbortSignal. */
async function interrupted<T>(
  work: () => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  signal.throwIfAborted();
  let abort!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([
      cancelled,
      Promise.resolve().then(() => {
        signal.throwIfAborted();
        return work();
      }),
    ]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}
async function readJson(
  response: Response,
  signal: AbortSignal,
): Promise<unknown> {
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
    try {
      return JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
      ) as unknown;
    } catch {
      throw new ApplicationError('OUTPUT_INVALID');
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}
function retryDelay(header: string | null, retry: number): number {
  if (header !== null) {
    if (/^\d+(?:\.\d+)?$/.test(header.trim())) return Number(header) * 1000;
    if (
      /^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(
        header,
      )
    ) {
      const parsed = Date.parse(header);
      if (Number.isFinite(parsed)) return Math.max(0, parsed - Date.now());
    }
  }
  return 250 * 2 ** retry;
}
export function createResearcherClient(
  options: ResearcherOptions = {},
  dependencies: { fetch?: ResearcherFetch } = {},
) {
  const config = validated(researcherOptionsSchema, options);
  const request = dependencies.fetch ?? fetch;
  return {
    maxPages: config.maxPages,
    async json(
      context: ResearcherContext,
      url: URL,
      retryAllowance: { remaining: number },
    ): Promise<unknown> {
      // URLs are constructed by provider methods, never accepted from provider/model text.
      if (
        url.origin !== 'https://api.openalex.org' ||
        !/^\/(?:works|authors\/A[1-9][0-9]*)$/.test(url.pathname)
      )
        throw new ApplicationError('INVALID_INPUT');
      let retry = 0;
      while (true) {
        checkResearcherContext(context);
        const timeoutMs = Math.min(
          config.requestTimeoutMs,
          context.deadlineAt - Date.now(),
        );
        if (timeoutMs <= 0) throw new ApplicationError('OPERATION_TIMEOUT');
        const cursor = url.searchParams.get('cursor');
        const attempt = context.budget.reserve(
          true,
          retry,
          cursor && cursor !== '*' ? 'page' : 'request',
          timeoutMs,
        );
        if (!Number.isFinite(attempt.timeoutMs) || attempt.timeoutMs <= 0) {
          attempt.outcome = 'failed';
          context.budget.settle(attempt);
          throw new ApplicationError('OPERATION_TIMEOUT');
        }
        const timeout = AbortSignal.timeout(
          Math.max(1, Math.floor(attempt.timeoutMs)),
        );
        const signal = AbortSignal.any([context.signal, timeout]);
        const started = performance.now();
        let waitMs = 0;
        let retryCode: 'RATE_LIMITED' | 'PROVIDER_UNAVAILABLE' =
          'PROVIDER_UNAVAILABLE';
        try {
          const response = await interrupted(
            () =>
              request(url, {
                signal,
                redirect: 'error',
                headers: {
                  Accept: 'application/json',
                  'User-Agent': 'RAi/0.1 (researcher-discovery)',
                  ...(config.apiKey
                    ? { Authorization: `Bearer ${config.apiKey}` }
                    : {}),
                },
              }),
            signal,
          );
          if (response.status === 200) {
            const value = await readJson(response, signal);
            const reportedCost = object(object(value)?.meta)?.cost_usd;
            if (
              typeof reportedCost === 'number' &&
              Number.isFinite(reportedCost) &&
              reportedCost >= 0 &&
              reportedCost <= Number.MAX_SAFE_INTEGER / 1_000_000
            )
              attempt.costUsd = reportedCost;
            attempt.outcome = 'success';
            return value;
          }
          void response.body?.cancel().catch(() => {});
          if (
            response.status !== 429 &&
            ![500, 502, 503, 504].includes(response.status)
          )
            throw new ApplicationError('PROVIDER_UNAVAILABLE');
          retryCode =
            response.status === 429 ? 'RATE_LIMITED' : 'PROVIDER_UNAVAILABLE';
          waitMs = retryDelay(response.headers.get('retry-after'), retry);
        } catch (error) {
          checkResearcherContext(context);
          if (timeout.aborted) throw new ApplicationError('OPERATION_TIMEOUT');
          if (error instanceof ApplicationError) throw error;
          waitMs = retryDelay(null, retry);
        } finally {
          if (attempt.outcome === 'pending')
            attempt.outcome = context.signal.aborted ? 'cancelled' : 'failed';
          attempt.durationMs = Math.max(0, performance.now() - started);
          context.budget.settle(attempt);
        }
        if (
          retry >= config.maxRetries ||
          retryAllowance.remaining === 0 ||
          waitMs > config.maxRetryDelayMs
        )
          throw new ApplicationError(retryCode);
        if (waitMs >= context.deadlineAt - Date.now())
          throw new ApplicationError('OPERATION_TIMEOUT');
        // Check before sleeping as well as at dispatch; no pointless backoff after exhaustion.
        if (context.budget.remaining === 0)
          context.budget.reserve(true, retry + 1);
        try {
          await delay(waitMs, undefined, { signal: context.signal });
        } catch {
          checkResearcherContext(context);
          throw new ApplicationError('OPERATION_CANCELLED');
        }
        retryAllowance.remaining--;
        retry++;
      }
    },
  };
}
