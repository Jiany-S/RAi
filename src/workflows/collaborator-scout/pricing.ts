import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ApplicationError } from '../../domain/errors.js';
import type { RateTable } from './budget.js';

export const pricingManifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  version: z.string().trim().min(1).max(80),
  model: z.strictObject({
    modelId: z.string().trim().min(1).max(256),
    inputTokenBound: z.literal('utf8-bytes-plus-128@1'),
    inputUsdPerMillionTokens: z.number().finite().min(0).max(1_000_000),
    outputUsdPerMillionTokens: z.number().finite().min(0).max(1_000_000),
  }),
  requestUsdUpperBound: z.number().finite().min(0).max(1).optional(),
});

/** Operator attests that this text-only model's tokenizer and framing satisfy the stated bound. */
export function parseScoutPricing(text: string, modelId: string): RateTable {
  try {
    if (Buffer.byteLength(text) > 65536) throw new Error();
    const manifest = pricingManifestSchema.parse(JSON.parse(text));
    if (manifest.model.modelId !== modelId) throw new Error();
    return {
      version: manifest.version,
      sha256: createHash('sha256')
        .update(text.replace(/\r\n/g, '\n'))
        .digest('hex'),
      model: manifest.model,
      ...(manifest.requestUsdUpperBound !== undefined
        ? { requestUsdUpperBound: manifest.requestUsdUpperBound }
        : {}),
    };
  } catch {
    throw new ApplicationError('INVALID_INPUT');
  }
}
export function loadScoutPricingFile(file: string, modelId: string): RateTable {
  try {
    if (!file.trim() || statSync(file).size > 65536) throw new Error();
    return parseScoutPricing(readFileSync(file, 'utf8'), modelId);
  } catch {
    throw new ApplicationError('INVALID_INPUT');
  }
}
