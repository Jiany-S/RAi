import { z } from 'zod';
import {
  sourceSchema,
  httpUrlSchema,
} from '../domain/project-profile/contracts.js';

export const untrustedTextSchema = z.strictObject({
  trust: z.literal('untrusted'),
  text: z.string().max(100_000),
  source: z.string().min(1).max(256),
});
export const usageSchema = z.strictObject({
  provider: z.enum([
    'openalex',
    'pretrained',
    'offline_fixture',
    'offline_template',
    'deterministic_eml',
    'internal_review',
  ]),
  model: z.string().max(128).optional(),
  retries: z.number().int().min(0).max(5),
  inputTokens: z.number().int().nonnegative().optional(),
  outputTokens: z.number().int().nonnegative().optional(),
  costUsd: z.number().nonnegative().optional(),
});
export const paperSchema = z.strictObject({
  id: z.string().min(1).max(256),
  title: untrustedTextSchema,
  abstract: untrustedTextSchema.optional(),
  authors: z.array(z.string().max(256)).max(1000),
  year: z.number().int().optional(),
  doi: httpUrlSchema.optional(),
  url: httpUrlSchema,
  sources: z.array(sourceSchema).min(1).max(20),
});
export const retrievalStatusSchema = z
  .strictObject({
    status: z.enum(['complete', 'partial']),
    warnings: z
      .array(
        z.enum([
          'INVALID_RECORDS',
          'INCOMPLETE_METADATA',
          'PAGE_LIMIT',
          'RATE_LIMITED',
          'PROVIDER_UNAVAILABLE',
          'OUTPUT_INVALID',
        ]),
      )
      .max(6),
  })
  .refine((value) =>
    value.status === 'complete'
      ? value.warnings.length === 0
      : value.warnings.length > 0,
  );
export const emailSchema = z.strictObject({
  id: z.uuid(),
  subject: untrustedTextSchema,
  body: untrustedTextSchema,
  source: sourceSchema,
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
});
