import { z } from 'zod';
import {
  CASES_VERSION,
  labelSchema,
} from '../benchmarks/citation-review/schema.js';

export const rules = {
  'unmarked-removal': 'gap',
  'wrong-citation': 'support',
  'unsupported-claim': 'support',
  'inflated-claim': 'support',
  'own-result': 'control',
  'valid-synthesis': 'control',
  'correctly-supported': 'control',
} as const;
export type Kind = keyof typeof rules;
export type Track = (typeof rules)[Kind];
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
export const targetPlan = z.strictObject({
  kind: z.literal('citation-review-proposed-target-plan@1'),
  labelBasis: z.literal(CASES_VERSION),
  families: z
    .array(
      z.strictObject({
        id,
        draftId: id,
        revision: sha256,
        draftSha256: sha256,
        sourceSnapshotSha256: sha256,
        split: z.enum(['development', 'validation', 'held-out']),
        slots: z
          .array(
            z.discriminatedUnion('status', [
              z.strictObject({
                id,
                status: z.literal('inapplicable'),
                reason: z.string().min(1),
              }),
              z.strictObject({
                id,
                status: z.literal('applicable'),
                label: labelSchema.refine((label) =>
                  Object.hasOwn(rules, label.kind),
                ),
                citedPairIds: z.array(id).default([]),
              }),
            ]),
          )
          .min(1),
      }),
    )
    .min(1),
});
export type Family = z.infer<typeof targetPlan>['families'][number];
export type Slot = Extract<Family['slots'][number], { status: 'applicable' }>;
export type Label = Slot['label'];
