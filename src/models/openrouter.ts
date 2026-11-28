import { z } from 'zod';
import { isDeepStrictEqual } from 'node:util';
import type { CompletionResult, ModelAdapter, ModelTier } from './contracts.js';
import type { ProjectSpendLedger } from './project-spend.js';

export const OPENROUTER_INPUT_TOKEN_CEILING = 100_000;
export const OPENROUTER_MAX_BODY_BYTES = 64_000;

const count = z.number().int().nonnegative().safe();
const selectionSchema = z.strictObject({
  // Disallow auto routers, presets and dynamic model-variant routing.
  model: z
    .string()
    .regex(/^[a-z0-9-]+\/[a-zA-Z0-9._-]+$/)
    .max(200)
    .refine((value) => !value.startsWith('openrouter/')),
  provider: z.string().regex(/^[a-zA-Z0-9._/-]{1,150}$/),
  inputUsdPerMillionTokens: z.number().finite().positive().max(1000),
  outputUsdPerMillionTokens: z.number().finite().positive().max(1000),
  // Reserve a whole short-context allowance, never a token heuristic/cache hit.
  inputTokenCeiling: z.literal(OPENROUTER_INPUT_TOKEN_CEILING),
});
export type OpenRouterModelSelection = z.infer<typeof selectionSchema>;
export interface OpenRouterConfiguration {
  models: Record<ModelTier, OpenRouterModelSelection>;
}
const configurationSchema = z.strictObject({
  models: z.strictObject({
    small: selectionSchema,
    mid: selectionSchema,
    flagship: selectionSchema,
  }),
});
const requestSchema = z.object({
  tier: z.enum(['small', 'mid', 'flagship']),
  system: z.string().max(OPENROUTER_MAX_BODY_BYTES),
  messages: z
    .array(
      z.strictObject({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(OPENROUTER_MAX_BODY_BYTES),
      }),
    )
    .min(1)
    .max(100),
  jsonSchema: z.record(z.string(), z.unknown()).optional(),
  maxOutputTokens: z.number().int().min(16).max(16_384),
});
const usageSchema = z
  .object({
    prompt_tokens: count,
    completion_tokens: count,
    total_tokens: count,
    cost: z.number().finite().nonnegative().max(100_000),
    is_byok: z.boolean().optional(),
    prompt_tokens_details: z
      .object({ cached_tokens: count.optional() })
      .optional(),
  })
  .refine(
    (value) =>
      value.total_tokens === value.prompt_tokens + value.completion_tokens,
  )
  .refine(
    (value) =>
      (value.prompt_tokens_details?.cached_tokens ?? 0) <= value.prompt_tokens,
  );
const responseSchema = z.object({
  model: z.string(),
  choices: z
    .array(
      z.object({
        finish_reason: z.literal('stop'),
        message: z.object({
          role: z.literal('assistant'),
          content: z.string().min(1).max(1_000_000),
          refusal: z.null().optional(),
          tool_calls: z.array(z.unknown()).max(0).optional(),
        }),
      }),
    )
    .length(1),
});
const failure = (
  reason: Extract<CompletionResult, { status: 'unavailable' }>['reason'],
): CompletionResult => ({ status: 'unavailable', reason });

async function interrupted<T>(
  action: () => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  signal.throwIfAborted();
  let abort!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(new Error('OPENROUTER_STOPPED'));
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([
      cancelled,
      Promise.resolve().then(() => {
        signal.throwIfAborted();
        return action();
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
  if (!response.body) throw new Error('OPENROUTER_INVALID_RESPONSE');
  const reader = response.body.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const chunk = await interrupted(() => reader.read(), signal);
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 2_000_000) throw new Error('OPENROUTER_RESPONSE_TOO_LARGE');
      chunks.push(chunk.value);
    }
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
    );
  } finally {
    void reader.cancel().catch(() => {});
  }
}

/**
 * Text-only, single-attempt OpenRouter boundary; no network work on construction.
 * Supply verified price ceilings and an account without BYOK or paid plugins.
 * Prices are routing ceilings, not a guarantee against upstream billing changes.
 * completion_tokens includes billed reasoning tokens per OpenRouter accounting.
 * Cost comes from usage.cost; no guessed actual cost, cache discount or free retry.
 * maxBodyBytes bounds the encoded request (default 32,000). Raising it is an
 * explicit per-call cost choice; the reservation still uses the full token ceiling.
 * The hard 64,000-byte ceiling leaves 36,000 tokens for provider framing under
 * a conservative one-token-per-byte assumption. This is an admission policy,
 * not a universal tokenizer or upstream billing guarantee.
 */
export function createOpenRouterModel(options: {
  configuration: OpenRouterConfiguration;
  apiKey: string;
  ledger: ProjectSpendLedger;
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxBodyBytes?: number;
}): ModelAdapter {
  const configuration = configurationSchema.safeParse(options.configuration);
  const timeoutMs = options.timeoutMs ?? 60_000;
  const maxBodyBytes = options.maxBodyBytes ?? 32_000;
  if (
    !Number.isInteger(maxBodyBytes) ||
    maxBodyBytes < 4_000 ||
    maxBodyBytes > OPENROUTER_MAX_BODY_BYTES ||
    !configuration.success ||
    typeof options.apiKey !== 'string' ||
    !/^[\x21-\x7e]{1,512}$/.test(options.apiKey) ||
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 300_000
  )
    throw new Error('INVALID_OPENROUTER_CONFIGURATION');
  const transport = options.fetch ?? fetch;
  return {
    async complete(raw) {
      if (raw.signal?.aborted) return failure('cancelled');
      const parsed = requestSchema.safeParse(raw);
      if (!parsed.success) return failure('invalid-input');
      const input = parsed.data;
      const selected = configuration.data.models[input.tier];
      let body: string;
      let structured: z.ZodType | undefined;
      try {
        if (input.jsonSchema) structured = z.fromJSONSchema(input.jsonSchema);
        body = JSON.stringify({
          model: selected.model,
          messages: [
            { role: 'system', content: input.system },
            ...input.messages,
          ],
          max_completion_tokens: input.maxOutputTokens,
          stream: false,
          provider: {
            only: [selected.provider],
            order: [selected.provider],
            allow_fallbacks: false,
            require_parameters: true,
            data_collection: 'deny',
            zdr: true,
            max_price: {
              prompt: selected.inputUsdPerMillionTokens,
              completion: selected.outputUsdPerMillionTokens,
              // The reservation accounts only for token charges.
              request: 0,
            },
          },
          ...(input.jsonSchema
            ? {
                response_format: {
                  type: 'json_schema',
                  json_schema: {
                    name: 'structured_response',
                    strict: true,
                    schema: input.jsonSchema,
                  },
                },
              }
            : {}),
        });
      } catch {
        return failure('invalid-input');
      }
      if (Buffer.byteLength(body) > maxBodyBytes)
        return failure('invalid-input');
      const reservationUsd =
        (selected.inputTokenCeiling * selected.inputUsdPerMillionTokens +
          input.maxOutputTokens * selected.outputUsdPerMillionTokens) /
        1_000_000;
      let reservation: string | null;
      try {
        reservation = await options.ledger.reserve(reservationUsd);
      } catch {
        return failure('configuration');
      }
      if (!reservation) return { status: 'budget-exhausted' };
      // Only this path confirms no transport invocation: release before dispatch.
      if (raw.signal?.aborted) {
        await options.ledger.releaseUndispatched(reservation).catch(() => {});
        return failure('cancelled');
      }
      const signal = AbortSignal.any([
        ...(raw.signal ? [raw.signal] : []),
        AbortSignal.timeout(timeoutMs),
      ]);
      let dispatchMarked = false;
      let transportInvoked = false;
      let settled = false;
      let responseReceived = false;
      try {
        await options.ledger.markDispatched(reservation);
        dispatchMarked = true;
        const response = await interrupted(() => {
          transportInvoked = true;
          return transport('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            redirect: 'error',
            signal,
            headers: {
              'content-type': 'application/json',
              authorization: 'Bearer ' + options.apiKey,
            },
            body,
          }).then((response) => {
            if (signal.aborted) void response.body?.cancel().catch(() => {});
            return response;
          });
        }, signal);
        responseReceived = true;
        if (!response.ok) {
          void response.body?.cancel().catch(() => {});
          return failure('provider-error');
        }
        const value = await readJson(response, signal);
        const charge = z
          .object({
            usage: z.object({
              cost: z.number().finite().nonnegative().max(100_000),
              is_byok: z.boolean().optional(),
            }),
          })
          .safeParse(value);
        if (!charge.success || charge.data.usage.is_byok === true)
          return failure('invalid-response');
        const envelope = z.object({ usage: usageSchema }).safeParse(value);
        if (!envelope.success) {
          await options.ledger.settle(
            reservation,
            charge.data.usage.cost,
            true,
          );
          settled = true;
          return failure('invalid-response');
        }
        const usage = envelope.data.usage;
        const breach =
          usage.prompt_tokens > selected.inputTokenCeiling ||
          usage.completion_tokens > input.maxOutputTokens;
        await options.ledger.settle(reservation, usage.cost, breach);
        settled = true;
        const result = responseSchema.safeParse(value);
        if (
          breach ||
          usage.cost > reservationUsd ||
          !result.success ||
          result.data.model !== selected.model
        )
          return failure('invalid-response');
        const text = result.data.choices[0]!.message.content;
        if (structured) {
          const json: unknown = JSON.parse(text);
          const checked = structured.safeParse(json);
          // JSON Schema defaults are annotations, not permission to fill in a
          // missing field. Reject coercion/stripping/defaulting by the converter.
          if (!checked.success || !isDeepStrictEqual(checked.data, json))
            return failure('invalid-response');
        }
        return {
          status: 'completed',
          model: selected.model,
          text,
          usd: usage.cost,
          usage: {
            inputTokens: usage.prompt_tokens,
            // Missing cache telemetry cannot establish a cache discount. Treat
            // all reported input tokens as uncached; actual USD is usage.cost.
            cachedInputTokens: usage.prompt_tokens_details?.cached_tokens ?? 0,
            outputTokens: usage.completion_tokens,
          },
        };
      } catch {
        return failure(
          raw.signal?.aborted
            ? 'cancelled'
            : signal.aborted
              ? 'timeout'
              : !dispatchMarked
                ? 'configuration'
                : responseReceived
                  ? 'invalid-response'
                  : 'provider-error',
        );
      } finally {
        if (!transportInvoked) {
          // A successful mark plus no function invocation establishes zero cost.
          // If marking failed, it may have persisted despite the error: the
          // reserved-only release rejects such an ambiguous dispatch state.
          if (dispatchMarked)
            await options.ledger.settle(reservation, 0).catch(() => {});
          else
            await options.ledger
              .releaseUndispatched(reservation)
              .catch(() => {});
        } else if (!settled)
          await options.ledger.markUncertain(reservation).catch(() => {});
      }
    },
  };
}
