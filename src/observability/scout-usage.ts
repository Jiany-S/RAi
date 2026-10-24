import { z } from 'zod';

const id = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$/);
const amount = z
  .number()
  .finite()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER / 32);
export const scoutAttemptSchema = z.strictObject({
  id: z.number().int().min(1).max(18),
  operationId: id,
  kind: z.enum(['http', 'model']),
  provider: z.enum([
    'openalex',
    'offline_fixture',
    'pretrained',
    'offline_replay',
    'unknown',
  ]),
  modelId: id.optional(),
  retryOrdinal: z.number().int().min(0).max(9),
  networkRequests: z.union([z.literal(0), z.literal(1)]).nullable(),
  outcome: z.enum([
    'pending',
    'success',
    'failure',
    'cancelled',
    'invalid_output',
  ]),
  durationMs: amount,
  inputTokens: amount.int().optional(),
  outputTokens: amount.int().optional(),
  costUsd: amount.optional(),
  tokenProvenance: z.enum(['measured', 'estimated', 'synthetic', 'unknown']),
  costProvenance: z.enum(['measured', 'estimated', 'synthetic', 'unknown']),
});
export type ScoutAttempt = z.infer<typeof scoutAttemptSchema>;
const total = z.strictObject({
  knownValue: amount,
  value: amount.optional(),
  unknownCount: z.number().int().min(0).max(18),
  provenance: z.enum([
    'measured',
    'estimated',
    'synthetic',
    'mixed',
    'unknown',
  ]),
});
const aggregate = z.strictObject({
  inputTokens: total,
  outputTokens: total,
  costUsd: total,
});
export const scoutUsageSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    attempts: z.array(scoutAttemptSchema).max(18),
    totals: aggregate,
    providers: z
      .array(
        aggregate.extend({
          provider: scoutAttemptSchema.shape.provider,
          modelId: id.optional(),
        }),
      )
      .max(18),
    httpAttempts: z.number().int().min(0).max(10),
    modelAttempts: z.number().int().min(0).max(8),
    retries: z.number().int().min(0).max(16),
    pricingVersion: id.nullable(),
    pricingSha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable(),
    reservedBudget: z.strictObject({ tokens: amount.int(), costUsd: amount }),
  })
  .superRefine((v, ctx) => {
    if (
      v.attempts.length !== v.httpAttempts + v.modelAttempts ||
      new Set(v.attempts.map((a) => a.id)).size !== v.attempts.length ||
      v.attempts.some((a) => a.outcome === 'pending')
    )
      ctx.addIssue({ code: 'custom', message: 'INCOMPLETE_ATTEMPTS' });
    if (
      v.httpAttempts !== v.attempts.filter((a) => a.kind === 'http').length ||
      v.modelAttempts !== v.attempts.filter((a) => a.kind === 'model').length ||
      v.retries !== v.attempts.filter((a) => a.retryOrdinal > 0).length ||
      JSON.stringify(v.totals) !== JSON.stringify(summarize(v.attempts))
    )
      ctx.addIssue({ code: 'custom', message: 'INVALID_AGGREGATE' });
    const seen = new Map<string, number>();
    for (const a of v.attempts) {
      const prior = seen.get(a.operationId);
      if (
        a.retryOrdinal !== (prior === undefined ? 0 : prior + 1) ||
        (a.kind === 'http' &&
          (a.inputTokens !== undefined || a.outputTokens !== undefined)) ||
        (['offline_replay', 'offline_fixture'].includes(a.provider) &&
          a.networkRequests !== 0) ||
        (a.networkRequests === 1 &&
          (a.tokenProvenance === 'synthetic' ||
            a.costProvenance === 'synthetic')) ||
        (a.costProvenance === 'estimated' &&
          (!v.pricingVersion || !v.pricingSha256)) ||
        (a.costUsd !== undefined && a.costProvenance === 'unknown')
      )
        ctx.addIssue({ code: 'custom', message: 'INVALID_ATTEMPT' });
      seen.set(a.operationId, a.retryOrdinal);
    }
  });
export type ScoutUsageV1 = z.infer<typeof scoutUsageSchema>;

function summarize(attempts: readonly ScoutAttempt[]) {
  const field = (key: 'inputTokens' | 'outputTokens' | 'costUsd') => {
    const relevant =
      key === 'costUsd' ? attempts : attempts.filter((a) => a.kind === 'model');
    const unknownCount = relevant.filter((a) => a[key] === undefined).length;
    const knownValue = relevant.reduce((s, a) => s + (a[key] ?? 0), 0);
    const p = new Set(
      relevant.flatMap((a) =>
        a[key] === undefined
          ? []
          : [key === 'costUsd' ? a.costProvenance : a.tokenProvenance],
      ),
    );
    return {
      knownValue,
      ...(unknownCount ? {} : { value: knownValue }),
      unknownCount,
      provenance: unknownCount
        ? ('unknown' as const)
        : p.size > 1
          ? ('mixed' as const)
          : ([...p][0] ?? ('measured' as const)),
    };
  };
  return {
    inputTokens: field('inputTokens'),
    outputTokens: field('outputTokens'),
    costUsd: field('costUsd'),
  };
}
export function buildScoutUsage(
  attempts: readonly ScoutAttempt[],
  pricing: { version: string | null; sha256: string | null },
  reserved: { tokens: number; costUsd: number },
): ScoutUsageV1 {
  const groups = new Map<string, ScoutAttempt[]>();
  for (const a of attempts) {
    const key = JSON.stringify([a.provider, a.modelId]);
    const group = groups.get(key) ?? [];
    group.push(a);
    groups.set(key, group);
  }
  return scoutUsageSchema.parse({
    schemaVersion: 1,
    attempts,
    totals: summarize(attempts),
    providers: [...groups.values()].map((group) => ({
      provider: group[0]!.provider,
      ...(group[0]!.modelId ? { modelId: group[0]!.modelId } : {}),
      ...summarize(group),
    })),
    httpAttempts: attempts.filter((a) => a.kind === 'http').length,
    modelAttempts: attempts.filter((a) => a.kind === 'model').length,
    retries: attempts.filter((a) => a.retryOrdinal > 0).length,
    pricingVersion: pricing.version,
    pricingSha256: pricing.sha256,
    reservedBudget: reserved,
  });
}
