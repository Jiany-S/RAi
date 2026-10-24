import { readFileSync, statSync } from 'node:fs';
import { z } from 'zod';
import { ApplicationError } from '../domain/errors.js';
import type { RateTable } from '../workflows/collaborator-scout/budget.js';
import { hashRecord } from './contracts.js';
const rate = z.strictObject({
  provider: z.enum(['pretrained', 'openalex']),
  modelId: z.string().min(1).max(256).optional(),
  sourceUrl: z.url(),
  effectiveAt: z.iso.datetime(),
  verifiedAt: z.iso.datetime(),
  inputUsdPerMillionTokens: z
    .number()
    .finite()
    .nonnegative()
    .max(1000000)
    .optional(),
  outputUsdPerMillionTokens: z
    .number()
    .finite()
    .nonnegative()
    .max(1000000)
    .optional(),
  requestUsdUpperBound: z.number().finite().nonnegative().max(1).optional(),
  inputTokenBound: z.literal('utf8-bytes-plus-128@1').optional(),
});
export const operatorPricingSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    version: z.string().regex(/^[A-Za-z0-9._-]{1,80}$/),
    recordedAt: z.iso.datetime(),
    currency: z.literal('USD'),
    rates: z.array(rate).min(1).max(20),
  })
  .superRefine((m, ctx) => {
    const now = Date.now(),
      seen = new Set<string>();
    for (const r of m.rates) {
      const key = JSON.stringify([r.provider, r.modelId]);
      if (
        seen.has(key) ||
        Date.parse(r.effectiveAt) > now ||
        Date.parse(r.verifiedAt) > now ||
        Date.parse(m.recordedAt) > now ||
        (r.provider === 'pretrained'
          ? !r.modelId ||
            r.inputUsdPerMillionTokens === undefined ||
            r.outputUsdPerMillionTokens === undefined ||
            r.inputTokenBound === undefined ||
            r.requestUsdUpperBound !== undefined
          : r.modelId !== undefined ||
            r.requestUsdUpperBound === undefined ||
            r.inputUsdPerMillionTokens !== undefined ||
            r.outputUsdPerMillionTokens !== undefined)
      )
        ctx.addIssue({ code: 'custom', message: 'INVALID_RATE' });
      seen.add(key);
    }
  });
export function parseOperatorPricing(
  raw: unknown,
  modelId?: string,
): RateTable {
  const result = operatorPricingSchema.safeParse(raw);
  if (!result.success) throw new ApplicationError('INVALID_INPUT');
  const m = result.data,
    model = m.rates.find(
      (r) => r.provider === 'pretrained' && r.modelId === modelId,
    ),
    http = m.rates.find((r) => r.provider === 'openalex');
  if (modelId && !model) throw new ApplicationError('PROVIDER_UNAVAILABLE');
  return {
    version: m.version,
    sha256: hashRecord(m),
    ...(model
      ? {
          model: {
            modelId: model.modelId!,
            inputTokenBound: model.inputTokenBound!,
            inputUsdPerMillionTokens: model.inputUsdPerMillionTokens!,
            outputUsdPerMillionTokens: model.outputUsdPerMillionTokens!,
          },
        }
      : {}),
    ...(http ? { requestUsdUpperBound: http.requestUsdUpperBound! } : {}),
  };
}
export function loadOperatorPricing(
  file: string | undefined,
  modelId?: string,
): RateTable | undefined {
  if (!file) return undefined;
  try {
    if (statSync(file).size > 65536) throw new Error();
    return parseOperatorPricing(
      JSON.parse(readFileSync(file, 'utf8')),
      modelId,
    );
  } catch (error) {
    if (error instanceof ApplicationError) throw error;
    throw new ApplicationError('INVALID_INPUT');
  }
}
