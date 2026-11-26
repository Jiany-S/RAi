import { z } from 'zod';
import { maskModeSchema } from '../mask/schema.js';
import {
  citeKeySchema,
  locationSchema,
  runUsageSchema,
  systemVerdictsSchema,
} from '../schema.js';

export const ADDITIONS_SCHEMA_VERSION = 'reference-check-additions@1';

const text = z.string().min(1);
const workSchema = z.strictObject({
  doi: text.optional(),
  arxivId: text.optional(),
  title: text,
  authors: z.array(text).optional(),
  year: z.number().int().positive().safe().optional(),
});
const rankedWorkSchema = z.strictObject({
  rank: z.number().int().positive().safe(),
  work: workSchema,
  score: z.number().nullable(),
});
const suggestionSchema = rankedWorkSchema.extend({
  evidence: z
    .array(z.strictObject({ quote: text.max(2000), source: text }))
    .max(20),
});

function checkRanks(items: readonly { rank: number }[], ctx: z.RefinementCtx) {
  for (const [index, { rank }] of items.entries())
    if (rank !== index + 1)
      ctx.addIssue({
        code: 'custom',
        path: [index, 'rank'],
        message: 'RANK_NOT_SEQUENTIAL',
      });
}

const gapSchema = z.strictObject({
  location: locationSchema,
  claimSpan: z.string().nullable(),
  suggestions: z.array(suggestionSchema).max(5).superRefine(checkRanks),
  insertion: z
    .strictObject({
      citeKey: citeKeySchema,
      bibEntry: text,
      position: locationSchema,
    })
    .nullable(),
});

export const additionsSchema = z
  .strictObject({
    schemaVersion: z.literal(ADDITIONS_SCHEMA_VERSION),
    system: systemVerdictsSchema.shape.system,
    paper: systemVerdictsSchema.shape.paper,
    mode: maskModeSchema,
    run: systemVerdictsSchema.shape.run,
    gaps: z.array(gapSchema).max(2000),
    // Paper-wide suggestions contribute to retrieval only.
    paperWide: z.array(rankedWorkSchema).max(100).superRefine(checkRanks),
    usage: runUsageSchema,
  })
  .superRefine(({ gaps }, ctx) => {
    const locations = new Set<string>();
    for (const [index, { location }] of gaps.entries()) {
      const key = `${location.file}:${location.line}:${location.column}`;
      if (locations.has(key))
        ctx.addIssue({
          code: 'custom',
          path: ['gaps', index, 'location'],
          message: 'DUPLICATE_GAP_LOCATION',
        });
      locations.add(key);
    }
  });
export type Additions = z.infer<typeof additionsSchema>;
