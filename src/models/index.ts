import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import type {
  CompletionResult,
  LedgerEntry,
  ModelTier,
  ModelUsage,
  ModelVendor,
  PaperModel,
} from './contracts.js';

const tiers = ['small', 'mid', 'flagship'] as const;
const count = z.number().int().nonnegative().safe();
const priceSchema = z
  .object({
    vendor: z.enum(['openai', 'anthropic']),
    model: z.string().min(1).max(200),
    input: z.number().positive().finite(),
    cached: z.number().nonnegative().finite(),
    output: z.number().positive().finite(),
    inputCeiling: z.literal(100000),
  })
  .refine((p) => p.cached <= p.input);
const pricesSchema = z.object({
  schemaVersion: z.literal(1),
  currency: z.literal('USD'),
  protocolDate: z.iso.date(),
  verifiedAt: z.iso.date(),
  models: z.array(priceSchema).min(1).max(1000),
});
type Price = z.infer<typeof priceSchema>;
export interface ModelConfiguration {
  vendor: ModelVendor;
  models: Record<ModelTier, string>;
  apiKeyVariable: string;
}
const configSchema = z.strictObject({
  vendor: z.enum(['openai', 'anthropic']),
  models: z.strictObject({
    small: z.string().min(1).max(200),
    mid: z.string().min(1).max(200),
    flagship: z.string().min(1).max(200),
  }),
  apiKeyVariable: z.string().regex(/^[A-Z][A-Z0-9_]{0,100}$/),
});
const requestSchema = z.object({
  tier: z.enum(tiers),
  system: z.string().max(32000),
  messages: z
    .array(
      z.strictObject({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(32000),
      }),
    )
    .min(1)
    .max(100),
  jsonSchema: z.record(z.string(), z.unknown()).optional(),
  maxOutputTokens: z.number().int().min(1).max(16384),
});
const usageSchema = z
  .strictObject({
    inputTokens: count,
    cachedInputTokens: count,
    outputTokens: count,
  })
  .refine((v) => v.cachedInputTokens <= v.inputTokens);
const unknownRecord = z.record(z.string(), z.unknown());
const failure = (
  reason: Extract<CompletionResult, { status: 'unavailable' }>['reason'],
): CompletionResult => ({ status: 'unavailable', reason });
const dollars = (micro: number) => micro / 1_000_000;
const micros = (usd: number) => Math.ceil(usd * 1_000_000 - 1e-9);
function cost(price: Price, usage: ModelUsage) {
  return micros(
    ((usage.inputTokens - usage.cachedInputTokens) * price.input +
      usage.cachedInputTokens * price.cached +
      usage.outputTokens * price.output) /
      1_000_000,
  );
}
async function interrupted<T>(
  operation: () => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  signal.throwIfAborted();
  let abort!: () => void;
  const stopped = new Promise<never>((_, reject) => {
    abort = () => reject(new Error('STOPPED'));
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([
      stopped,
      Promise.resolve().then(() => {
        signal.throwIfAborted();
        return operation();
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
  if (!response.body) throw new Error('INVALID_RESPONSE');
  const reader = response.body.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const chunk = await interrupted(() => reader.read(), signal);
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 2_000_000) throw new Error('INVALID_RESPONSE');
      chunks.push(chunk.value);
    }
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
    );
  } finally {
    void reader.cancel().catch(() => {});
  }
}
function parseOpenAI(raw: unknown, schema: boolean) {
  const value = z
    .object({
      status: z.string(),
      model: z.string(),
      usage: z.object({
        input_tokens: count,
        output_tokens: count,
        input_tokens_details: z.object({ cached_tokens: count }),
      }),
      output: z
        .array(
          z.object({
            type: z.string(),
            content: z.array(unknownRecord).optional(),
          }),
        )
        .max(100),
    })
    .parse(raw);
  const text = value.output
    .filter((block) => block.type === 'message')
    .flatMap((block) => block.content ?? [])
    .filter((block) => block.type === 'output_text')
    .map((block) => z.string().parse(block.text))
    .join('');
  const refused = value.output.some((block) =>
    block.content?.some((c) => c.type === 'refusal'),
  );
  return {
    model: value.model,
    text,
    valid:
      value.status === 'completed' &&
      !refused &&
      Boolean(text) &&
      (!schema || isJson(text)),
    usage: usageSchema.parse({
      inputTokens: value.usage.input_tokens,
      cachedInputTokens: value.usage.input_tokens_details.cached_tokens,
      outputTokens: value.usage.output_tokens,
    }),
  };
}
function isJson(text: string) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}
function parseAnthropic(raw: unknown, schema: boolean) {
  const value = z
    .object({
      stop_reason: z.string(),
      model: z.string(),
      usage: z.object({
        input_tokens: count,
        output_tokens: count,
        cache_read_input_tokens: count.optional(),
        cache_creation_input_tokens: count.optional(),
      }),
      content: z.array(unknownRecord).max(100),
    })
    .parse(raw);
  const writes = value.usage.cache_creation_input_tokens ?? 0;
  if (writes !== 0) throw new Error('UNPRICED_CACHE_WRITES');
  const text = schema
    ? JSON.stringify(
        value.content.find(
          (c) => c.type === 'tool_use' && c.name === 'structured_response',
        )?.input,
      )
    : value.content
        .filter((c) => c.type === 'text')
        .map((c) => z.string().parse(c.text))
        .join('');
  const cached = value.usage.cache_read_input_tokens ?? 0;
  return {
    model: value.model,
    text: text ?? '',
    valid:
      value.stop_reason === (schema ? 'tool_use' : 'end_turn') &&
      Boolean(text) &&
      (!schema || isJson(text!)),
    usage: usageSchema.parse({
      inputTokens: value.usage.input_tokens + cached,
      cachedInputTokens: cached,
      outputTokens: value.usage.output_tokens,
    }),
  };
}
function bodyFor(
  vendor: ModelVendor,
  model: string,
  input: z.infer<typeof requestSchema>,
) {
  if (vendor === 'openai')
    return {
      model,
      instructions: input.system,
      input: input.messages,
      max_output_tokens: input.maxOutputTokens,
      store: false,
      service_tier: 'default',
      ...(input.jsonSchema
        ? {
            text: {
              format: {
                type: 'json_schema',
                name: 'structured_response',
                strict: true,
                schema: input.jsonSchema,
              },
            },
          }
        : {}),
    };
  return {
    model,
    system: input.system,
    messages: input.messages,
    max_tokens: input.maxOutputTokens,
    service_tier: 'standard_only',
    ...(input.jsonSchema
      ? {
          tools: [
            {
              name: 'structured_response',
              description:
                'Return the structured result. This tool is not executed.',
              input_schema: input.jsonSchema,
            },
          ],
          tool_choice: {
            type: 'tool',
            name: 'structured_response',
            disable_parallel_tool_use: true,
          },
        }
      : {}),
  };
}
/** One instance per paper. No network happens until complete is explicitly called. */
export async function createPaperModel(options: {
  configuration: ModelConfiguration;
  capUsd: number;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
  prices?: unknown;
  timeoutMs?: number;
}): Promise<PaperModel> {
  const config = configSchema.safeParse(options.configuration);
  if (
    !config.success ||
    !Number.isFinite(options.capUsd) ||
    options.capUsd < 0 ||
    options.capUsd > 1000
  )
    throw new Error('INVALID_MODEL_CONFIGURATION');
  const prices = pricesSchema.safeParse(
    options.prices ??
      JSON.parse(
        await readFile(
          new URL('../../src/models/prices.json', import.meta.url),
          'utf8',
        ),
      ),
  );
  if (!prices.success) throw new Error('INVALID_MODEL_PRICES');
  const seen = new Set<string>();
  for (const p of prices.data.models) {
    const key = p.vendor + ':' + p.model;
    if (seen.has(key)) throw new Error('DUPLICATE_MODEL_PRICE');
    seen.add(key);
  }
  const key = (options.env ?? process.env)[config.data.apiKeyVariable];
  if (!key || !/^[\x21-\x7e]{1,512}$/.test(key))
    throw new Error('MODEL_KEY_UNAVAILABLE');
  const selected = Object.fromEntries(
    tiers.map((tier) => {
      const price = prices.data.models.find(
        (p) =>
          p.vendor === config.data.vendor &&
          p.model === config.data.models[tier],
      );
      if (!price) throw new Error('MODEL_PRICE_UNAVAILABLE');
      return [tier, price];
    }),
  ) as Record<ModelTier, Price>;
  const timeout = options.timeoutMs ?? 60_000;
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 300_000)
    throw new Error('INVALID_MODEL_TIMEOUT');
  const cap = Math.floor(options.capUsd * 1_000_000),
    entries: LedgerEntry[] = [];
  let spent = 0,
    committed = 0,
    blocked = false,
    pending = 0;
  const request = options.fetch ?? fetch;
  return {
    ledger: () => ({
      entries: structuredClone(entries),
      spentUsd: dollars(spent),
      committedUsd: dollars(committed),
      capUsd: dollars(cap),
    }),
    async complete(raw) {
      if (raw.signal?.aborted) return failure('cancelled');
      const parsed = requestSchema.safeParse(raw);
      if (!parsed.success) return failure('invalid-input');
      let body: string;
      try {
        body = JSON.stringify(
          bodyFor(
            config.data.vendor,
            selected[parsed.data.tier].model,
            parsed.data,
          ),
        );
      } catch {
        return failure('invalid-input');
      }
      // A small text-only request, no retrieved/tool/image tokens. Reserve the entire
      // 100k short-context allowance, never a heuristic token estimate or a cache hit.
      if (Buffer.byteLength(body) > 32_000 || pending >= 32)
        return failure('invalid-input');
      const price = selected[parsed.data.tier];
      const reserve = cost(price, {
        inputTokens: price.inputCeiling,
        cachedInputTokens: 0,
        outputTokens: parsed.data.maxOutputTokens,
      });
      if (blocked || committed + reserve > cap)
        return { status: 'budget-exhausted' };
      committed += reserve;
      pending++;
      const entry: LedgerEntry = {
        sequence: entries.length + 1,
        tier: parsed.data.tier,
        vendor: config.data.vendor,
        model: price.model,
        status: 'unavailable',
        usage: null,
        usd: null,
        reservedUsd: dollars(reserve),
      };
      entries.push(entry);
      const signal = AbortSignal.any([
        ...(raw.signal ? [raw.signal] : []),
        AbortSignal.timeout(timeout),
      ]);
      const url =
        config.data.vendor === 'openai'
          ? 'https://api.openai.com/v1/responses'
          : 'https://api.anthropic.com/v1/messages';
      try {
        let response: Response;
        try {
          response = await interrupted(
            () =>
              request(url, {
                method: 'POST',
                redirect: 'error',
                signal,
                headers: {
                  'content-type': 'application/json',
                  ...(config.data.vendor === 'openai'
                    ? { authorization: 'Bearer ' + key }
                    : { 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
                },
                body,
              }).then((value) => {
                if (signal.aborted) void value.body?.cancel().catch(() => {});
                return value;
              }),
            signal,
          );
        } catch {
          blocked = true;
          return failure(
            raw.signal?.aborted
              ? 'cancelled'
              : signal.aborted
                ? 'timeout'
                : 'provider-error',
          );
        }
        if (!response.ok) {
          void response.body?.cancel().catch(() => {});
          blocked = true;
          return failure('provider-error');
        }
        try {
          const value = await readJson(response, signal);
          const decoded =
            config.data.vendor === 'openai'
              ? parseOpenAI(value, Boolean(parsed.data.jsonSchema))
              : parseAnthropic(value, Boolean(parsed.data.jsonSchema));
          if (decoded.model !== price.model) {
            blocked = true;
            return failure('invalid-response');
          }
          const usd = cost(price, decoded.usage);
          entry.usage = decoded.usage;
          entry.usd = dollars(usd);
          spent += usd;
          if (
            decoded.usage.inputTokens > price.inputCeiling ||
            decoded.usage.outputTokens > parsed.data.maxOutputTokens ||
            usd > reserve
          ) {
            committed += Math.max(0, usd - reserve);
            blocked = true;
            return failure('invalid-response');
          }
          committed += usd - reserve;
          if (!decoded.valid) return failure('invalid-response');
          entry.status = 'completed';
          return {
            status: 'completed',
            text: decoded.text,
            model: price.model,
            usage: decoded.usage,
            usd: dollars(usd),
          };
        } catch {
          blocked = true;
          return failure(
            raw.signal?.aborted
              ? 'cancelled'
              : signal.aborted
                ? 'timeout'
                : 'invalid-response',
          );
        }
      } finally {
        pending--;
      }
    },
  };
}
export function modelConfigurationFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): ModelConfiguration {
  const result = configSchema.safeParse({
    vendor: env.RC_MODEL_VENDOR,
    apiKeyVariable: env.RC_MODEL_API_KEY_VARIABLE,
    models: {
      small: env.RC_MODEL_SMALL,
      mid: env.RC_MODEL_MID,
      flagship: env.RC_MODEL_FLAGSHIP,
    },
  });
  if (!result.success) throw new Error('INVALID_MODEL_CONFIGURATION');
  return result.data;
}
