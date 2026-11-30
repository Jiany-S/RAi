import { z } from 'zod';

const scalarText = (value: string) =>
  !/[\u0000-\u001f\u007f]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
    value,
  );

/** Literal topical terms, never a provider query language or a source verdict. */
export const scholarlySearchSchema = z.strictObject({
  terms: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(80)
        .refine(scalarText)
        .refine((value) => !!value.replace(/["\\]/gu, ' ').trim()),
    )
    .min(1)
    .max(6)
    .refine((terms) => terms.join(' ').length <= 240)
    .describe(
      'One to six literal words or phrases; no raw provider query DSL.',
    ),
  beforeYear: z
    .int()
    .min(1001)
    .max(9999)
    .optional()
    .describe(
      'Exclusive year cutoff: publication date at Crossref, first submission at arXiv. This does not date the inspected revision.',
    ),
  limit: z.int().min(1).max(5).default(5),
});

export type ScholarlySearchInput = z.input<typeof scholarlySearchSchema>;
