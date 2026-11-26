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
  evidence: z.array(z.strictObject({ quote: text, source: text })),
});
const gapSchema = z.strictObject({
  location: locationSchema,
  claimSpan: z.string().nullable(),
  suggestions: z.array(suggestionSchema).max(5),
  insertion: z
    .strictObject({
      citeKey: citeKeySchema,
      bibEntry: text,
      position: locationSchema,
    })
    .nullable(),
});

export const additionsSchema = z.strictObject({
  schemaVersion: z.literal(ADDITIONS_SCHEMA_VERSION),
  system: systemVerdictsSchema.shape.system,
  paper: systemVerdictsSchema.shape.paper,
  mode: maskModeSchema,
  run: systemVerdictsSchema.shape.run,
  gaps: z.array(gapSchema),
  // Paper-wide suggestions contribute to retrieval only.
  paperWide: z.array(rankedWorkSchema).max(100),
  usage: runUsageSchema,
});
export type Additions = z.infer<typeof additionsSchema>;
