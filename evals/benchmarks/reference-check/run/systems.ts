import { z } from 'zod';
import { systemVerdictsSchema } from '../schema.js';

export const BUDGET_PROFILE_ID = 'evaluations/reference-check-budget@1';

/**
 * A registered system and the settings used by its evaluated runs.
 *
 * For E3 scoring, a misplaced verdict must carry the citation key's
 * position or the command's position when the key occurs once in that
 * command.
 */
export const systemSpecSchema = systemVerdictsSchema.shape.system.extend({
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  scoreType: z.enum(['probability', 'score', 'none']),
  budgetProfile: z.literal(BUDGET_PROFILE_ID),
  cacheMode: z.enum(['cold', 'replay']),
  outputs: z
    .array(z.enum(['verdicts', 'additions']))
    .min(1)
    .max(2)
    .refine((outputs) => new Set(outputs).size === outputs.length, {
      message: 'DUPLICATE_OUTPUT_KIND',
    }),
});
export type SystemSpec = z.infer<typeof systemSpecSchema>;

export const systemsSchema = z
  .array(systemSpecSchema)
  .superRefine((systems, ctx) => {
    const names = new Set<string>();
    for (const [index, { name }] of systems.entries()) {
      if (names.has(name))
        ctx.addIssue({
          code: 'custom',
          path: [index, 'name'],
          message: 'DUPLICATE_SYSTEM_NAME',
        });
      names.add(name);
    }
  });
