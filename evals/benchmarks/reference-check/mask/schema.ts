import { z } from 'zod';
import { goldManifestSchema, locationSchema } from '../schema.js';

export const MASK_SCHEMA_VERSION = 'reference-check-mask@2';
export const maskModeSchema = z.enum(['silent', 'control']);

const text = z.string().min(1);
const year = z.number().int().positive().safe();
const count = z.number().int().nonnegative().safe();
const occurrenceSchema = locationSchema.extend({ sentence: text });
const maskTargetSchema = z.strictObject({
  id: text,
  work: z.strictObject({
    doi: text.nullable(),
    arxivId: text.nullable(),
    title: text,
    year: year.nullable(),
    authors: z.array(text),
  }),
  claim: occurrenceSchema.extend({ paragraphId: text }),
  occurrences: z.array(occurrenceSchema).min(1, 'MISSING_OCCURRENCES'),
  precheck: z.strictObject({
    soleKeyInCommand: z.boolean(),
    otherCitesInSentence: count,
    otherCitesInParagraph: count,
  }),
  adjudication: z.strictObject({
    status: z.enum(['genuine-gap', 'support-remains', 'ambiguous', 'pending']),
    originalQuestionable: z.boolean(),
    annotators: z.array(text),
    kappaSample: z.boolean(),
  }),
  intent: z.enum(['method', 'dataset', 'background', 'comparison', 'unknown']),
  popularity: z.enum(['low', 'mid', 'high', 'unknown']),
});

export const maskGoldSchema = z
  .strictObject({
    schemaVersion: z.literal(MASK_SCHEMA_VERSION),
    paper: goldManifestSchema.shape.paper,
    seed: goldManifestSchema.shape.seed,
    mode: maskModeSchema,
    targets: z.array(maskTargetSchema),
  })
  .superRefine(({ mode, targets }, ctx) => {
    if (mode === 'control' && targets.length > 0)
      ctx.addIssue({
        code: 'custom',
        path: ['targets'],
        message: 'CONTROL_HAS_TARGETS',
      });
    const ids = new Set<string>();
    for (const [index, target] of targets.entries()) {
      if (ids.has(target.id))
        ctx.addIssue({
          code: 'custom',
          path: ['targets', index, 'id'],
          message: `DUPLICATE_TARGET_ID ${target.id}`,
        });
      ids.add(target.id);
    }
  });
export type MaskGold = z.infer<typeof maskGoldSchema>;

/** Validate the final held-out mask gold after adjudication in EV-10. */
export const heldOutMaskGoldAtFreezeSchema = maskGoldSchema.superRefine(
  ({ targets }, ctx) => {
    for (const [index, { adjudication }] of targets.entries()) {
      const { status, annotators, kappaSample } = adjudication;
      if (status === 'pending')
        ctx.addIssue({
          code: 'custom',
          path: ['targets', index, 'adjudication', 'status'],
          message: 'PENDING_HELD_OUT_TARGET',
        });
      else if (annotators.length === 0)
        ctx.addIssue({
          code: 'custom',
          path: ['targets', index, 'adjudication', 'annotators'],
          message: 'UNANNOTATED_TARGET',
        });
      if (kappaSample && new Set(annotators).size < 2)
        ctx.addIssue({
          code: 'custom',
          path: ['targets', index, 'adjudication', 'annotators'],
          message: 'KAPPA_NEEDS_TWO',
        });
    }
  },
);
