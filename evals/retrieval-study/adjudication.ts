import { z } from 'zod';
import { digest } from './study-pins.js';
import type { Family } from './target-plan.js';

const text = z.string().trim().min(1);
const annotation = z.strictObject({
  annotatorId: text,
  position: text,
  inspected: z
    .array(
      z.strictObject({
        artifact: text,
        scope: text,
        limitations: z.array(text),
      }),
    )
    .min(1),
});
const entry = z.strictObject({
  slotId: text,
  ruling: text,
  annotations: z
    .array(annotation)
    .min(2)
    .refine(
      (rows) =>
        new Set(rows.map(({ annotatorId }) => annotatorId.toLowerCase()))
          .size === rows.length,
      'Annotator identities must be distinct',
    ),
  disputes: z.array(
    z.strictObject({
      issue: text,
      disposition: text,
    }),
  ),
});

export const adjudicationSchema = z.strictObject({
  kind: z.literal('citation-review-adjudication@1'),
  familyId: z.literal('paper-01'),
  targetPlanSha256: digest,
  entries: z.array(entry),
});

export function verifyAdjudication(
  record: z.infer<typeof adjudicationSchema>,
  plan: { families: Family[] },
  sha256: string,
) {
  if (record.targetPlanSha256 !== sha256)
    throw new Error('MEASURED_ADJUDICATION_TARGET_DRIFT');
  const [family] = plan.families;
  if (
    plan.families.length !== 1 ||
    family?.id !== record.familyId ||
    family.draftId !== record.familyId ||
    family.split !== 'development'
  )
    throw new Error('MEASURED_ADJUDICATION_FAMILY');
  const slots = new Set(
    family.slots
      .filter(({ status }) => status === 'applicable')
      .map(({ id }) => id),
  );
  if (
    new Set(family.slots.map(({ id }) => id)).size !== family.slots.length ||
    !slots.size ||
    record.entries.length !== slots.size ||
    !record.entries.every(({ slotId }) => slots.delete(slotId))
  )
    throw new Error('MEASURED_ADJUDICATION_COVERAGE');
}
