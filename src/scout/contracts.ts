import { createHash } from 'node:crypto';
import { z } from 'zod';
import { canonicalJson } from '../workflows/collaborator-scout/observation.js';
import { scoutUsageSchema } from '../observability/scout-usage.js';
import {
  recommendationSchema,
  consideredCandidateSchema,
  runStatusSchema,
  stopReasonSchema,
  evidenceSchema,
  SCOUT_CEILINGS,
} from '../workflows/collaborator-scout/contracts.js';

export const publicVersion = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,255}$/);
export const contentHashSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const scoutInputSchema = z.strictObject({
  projectId: z.uuid(),
  expectedProjectVersion: z.number().int().positive(),
  mode: z.enum(['offline', 'live']),
  strategy: z.enum(['deterministic', 'pretrained']),
  limit: z.number().int().min(1).max(3).default(3),
  budgets: z
    .strictObject({
      httpAttempts: z.number().int().min(0).max(10).optional(),
      modelInvocations: z.number().int().min(0).max(8).optional(),
      combinedAttempts: z.number().int().min(0).max(18).optional(),
      tokens: z.number().int().min(0).max(8000).optional(),
      spendMicroUsd: z.number().int().min(0).max(100000).optional(),
    })
    .optional(),
});
export const storedRecommendationSchema = recommendationSchema
  .omit({ explanation: true })
  .extend({ contentHash: contentHashSchema });
export const sourceEvidenceSchema = evidenceSchema.omit({ claim: true });
export const scoutOutputSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    runId: z.uuid(),
    projectId: z.uuid(),
    projectVersion: z.number().int().positive(),
    mode: scoutInputSchema.shape.mode,
    strategy: scoutInputSchema.shape.strategy,
    executionMode: z.enum(['offline', 'live', 'offline_replay']),
    status: runStatusSchema.exclude(['running']),
    stopReason: stopReasonSchema,
    errorCode: z
      .string()
      .regex(/^[A-Z_]{1,64}$/)
      .optional(),
    recommendations: z
      .array(storedRecommendationSchema)
      .max(SCOUT_CEILINGS.recommendations),
    considered: z.array(consideredCandidateSchema).max(10),
    evidence: z.array(sourceEvidenceSchema).max(256),
    usage: scoutUsageSchema,
    contentHash: contentHashSchema,
    durable: z.literal(true),
    stale: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const recommendations = v.recommendations;
    const evidenceIds = new Set(v.evidence.map((e) => e.id));
    const eligible = v.considered.filter(
      (c) =>
        c.inspected &&
        c.identity === 'supported' &&
        c.priorContact !== 'excluded_by_user',
    );
    if (
      (['completed', 'partial'].includes(v.status)
        ? recommendations.length === 0
        : recommendations.length !== 0) ||
      new Set(recommendations.map((r) => r.id)).size !==
        recommendations.length ||
      new Set(recommendations.map((r) => r.researcherId)).size !==
        recommendations.length ||
      new Set(v.considered.map((c) => c.researcherId)).size !==
        v.considered.length ||
      evidenceIds.size !== v.evidence.length ||
      recommendations.some(
        (r, i) =>
          r.rank !== i + 1 ||
          !eligible.some((c) => c.researcherId === r.researcherId) ||
          r.evidenceIds.some((id) => !evidenceIds.has(id)) ||
          r.contentHash !==
            hashRecord(
              Object.fromEntries(
                Object.entries(r).filter(([key]) => key !== 'contentHash'),
              ),
            ),
      ) ||
      v.contentHash !== recommendationSetHash(recommendations)
    )
      ctx.addIssue({ code: 'custom', message: 'INVALID_SCOUT_RESULT_BINDING' });
  });
export type ScoutOutput = z.infer<typeof scoutOutputSchema>;
export const scoutRefSchema = z.strictObject({
  projectId: z.uuid(),
  runId: z.uuid(),
});
export const provenanceSchema = z.enum([
  'human_acknowledged',
  'synthetic_fixture',
]);
export const presentationSchema = scoutRefSchema
  .extend({
    eventId: z.uuid(),
    expectedProjectVersion: z.number().int().positive(),
    recommendationIds: z
      .array(z.string().regex(/^R-\d{1,3}$/))
      .min(1)
      .max(3),
    contentHash: contentHashSchema,
    acknowledged: z.literal(true),
    provenance: provenanceSchema,
  })
  .refine(
    (v) => new Set(v.recommendationIds).size === v.recommendationIds.length,
  );
export const feedbackSchema = scoutRefSchema
  .extend({
    eventId: z.uuid(),
    expectedProjectVersion: z.number().int().positive(),
    exposureId: z.uuid(),
    recommendationId: z.string().regex(/^R-\d{1,3}$/),
    otherRecommendationId: z
      .string()
      .regex(/^R-\d{1,3}$/)
      .optional(),
    kind: z.enum(['rating', 'correction', 'rejection', 'preference']),
    rating: z.number().int().min(0).max(4).optional(),
    correction: z.string().trim().min(1).max(500).optional(),
    rejection: z
      .enum(['identity', 'fit', 'stale_evidence', 'prior_contact', 'other'])
      .optional(),
    rubricVersion: publicVersion,
    provenance: provenanceSchema,
  })
  .superRefine((v, ctx) => {
    const fields = [
      'rating',
      'correction',
      'rejection',
      'otherRecommendationId',
    ] as const;
    const expected = {
      rating: 'rating',
      correction: 'correction',
      rejection: 'rejection',
      preference: 'otherRecommendationId',
    }[v.kind];
    if (
      fields.some((k) => (k === expected) !== (v[k] !== undefined)) ||
      v.otherRecommendationId === v.recommendationId
    )
      ctx.addIssue({ code: 'custom', message: 'INVALID_FEEDBACK' });
  });
export const eventReceiptSchema = z.strictObject({
  eventId: z.uuid(),
  recorded: z.literal(true),
});
export const runMetadataSchema = z.strictObject({
  schemaVersion: z.literal(1),
  mode: scoutInputSchema.shape.mode,
  strategy: scoutInputSchema.shape.strategy,
  executionMode: scoutOutputSchema.shape.executionMode,
  strategyVersion: publicVersion,
  toolVersion: publicVersion,
  modelId: publicVersion.optional(),
  modelVersion: publicVersion.optional(),
  promptVersion: publicVersion.optional(),
  promptSha256: contentHashSchema.optional(),
  configurationSha256: contentHashSchema,
  pricingVersion: publicVersion.nullable(),
  pricingSha256: contentHashSchema.nullable(),
  requestedBudgets: scoutInputSchema.shape.budgets,
  effectiveBudgets: z.strictObject({
    returnedAuthors: z.number().int().min(0).max(10),
    inspectedCandidates: z.number().int().min(0).max(3),
    worksPerCandidate: z.number().int().min(0).max(5),
    recommendations: z.number().int().min(0).max(3),
    httpAttempts: z.number().int().min(0).max(10),
    modelInvocations: z.number().int().min(0).max(8),
    combinedAttempts: z.number().int().min(0).max(18),
    tokens: z.number().int().min(0).max(8000),
    spendMicroUsd: z.number().int().min(0).max(100000),
  }),
});
export const storedStepSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    recordedAt: z.iso.datetime(),
    sequence: z.number().int().min(0).max(31),
    parentSequence: z.number().int().min(0).max(30).nullable(),
    action: z.enum([
      'search_authors',
      'inspect_author',
      'inspect_works',
      'finish',
      'abstain',
      'escalate',
      'none',
    ]),
    outcome: z.enum([
      'ok',
      'rejected_action',
      'invalid_output',
      'tool_failure',
      'model_failure',
      'cancelled',
      'budget_exhausted',
      'timed_out',
      'failed',
    ]),
    evidenceIds: z
      .array(z.string().min(1).max(80))
      .max(20 * SCOUT_CEILINGS.recommendations),
    httpAttempts: z.number().int().min(0).max(10),
    modelAttempts: z.number().int().min(0).max(8),
    durationMs: z.number().finite().nonnegative(),
    selectionPropensity: z.number().min(0).max(1).nullable(),
    selectionPolicy: publicVersion.nullable(),
  })
  .refine(
    (v) => (v.selectionPropensity === null) === (v.selectionPolicy === null),
  );
export const scoutRunViewSchema = z.strictObject({
  schemaVersion: z.literal(1),
  runId: z.uuid(),
  projectId: z.uuid(),
  projectVersion: z.number().int().positive(),
  status: runStatusSchema,
  stale: z.boolean(),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  metadata: runMetadataSchema,
  output: scoutOutputSchema.nullable(),
  steps: z.array(storedStepSchema).max(32),
  responses: z.array(z.record(z.string(), z.unknown())).max(128),
  exposures: z.array(z.record(z.string(), z.unknown())).max(128),
  feedback: z.array(z.record(z.string(), z.unknown())).max(128),
  outcomes: z.array(z.record(z.string(), z.unknown())).max(128),
});
export type ScoutRunView = z.infer<typeof scoutRunViewSchema>;
export const deleteReceiptSchema = z.strictObject({ deleted: z.literal(true) });
export const outcomeSchema = scoutRefSchema.extend({
  eventId: z.uuid(),
  taskVersion: publicVersion,
  result: z.enum(['succeeded', 'failed', 'inconclusive']),
  evidenceReferences: z.array(z.string().min(1).max(256)).min(1).max(10),
  verifierType: z.enum(['human', 'external_system', 'synthetic_fixture']),
});
export function hashRecord(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}
export function recommendationSetHash(
  rows: readonly z.infer<typeof storedRecommendationSchema>[],
) {
  return hashRecord(rows);
}
