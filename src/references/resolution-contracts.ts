import { z } from 'zod';
import type {
  ReferenceResolver,
  ResolverResult,
} from '../connectors/resolver.js';

export const indexNames = [
  'crossref',
  'openalex',
  'semantic-scholar',
  'arxiv',
  'dblp',
] as const;
export type IndexName = (typeof indexNames)[number];
const text = z.string().min(1).max(4096);
export const querySchema = z.discriminatedUnion('method', [
  z.strictObject({
    method: z.literal('id'),
    input: z.strictObject({
      doi: z.string().max(2048).optional(),
      arxivId: text.optional(),
    }),
  }),
  z.strictObject({
    method: z.literal('entry'),
    input: z.strictObject({
      title: text.optional(),
      authors: z.array(text).max(100).optional(),
      year: z.number().int().min(1).max(9999).optional(),
      venue: text.optional(),
    }),
  }),
]);
export type ResolutionQuery =
  | { method: 'id'; input: Parameters<ReferenceResolver['lookupById']>[0] }
  | {
      method: 'entry';
      input: Parameters<ReferenceResolver['lookupByEntry']>[0];
    };
export const resolverResultSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('found'),
    records: z
      .array(
        z
          .object({
            title: text,
            authors: z.array(text).max(1000),
            year: z.number().int().min(1).max(9999).nullable(),
            venue: text.nullable(),
            type: text,
            doi: z.string().max(2048).nullable(),
            arxivId: text.nullable(),
            source: text,
            sourceUrl: z.url({ protocol: /^https?$/ }).max(4096),
            retrievedAt: z.iso.datetime({ offset: true }),
            abstract: z.string().max(100000).nullable().optional(),
          })
          .passthrough(),
      )
      .min(1)
      .max(5),
  }),
  z.object({ status: z.literal('not-found') }),
  z.object({
    status: z.literal('unreachable'),
    reason: z.enum([
      'invalid-input',
      'unsupported-id',
      'timeout',
      'cancelled',
      'network',
      'rate-limited',
      'http-error',
      'invalid-response',
      'busy',
    ]),
  }),
]);
export interface Observation {
  retrievedAt: string;
  result: ResolverResult;
}
export interface ResolutionCache {
  read(
    index: IndexName,
    query: ResolutionQuery,
  ): Promise<Observation | undefined>;
  write(
    index: IndexName,
    query: ResolutionQuery,
    value: Observation,
  ): Promise<void>;
}
/** Stable field order and explicit bounds; no credentials or arbitrary query parameters. */
export function canonicalQuery(query: ResolutionQuery): string {
  const value = querySchema.parse(query);
  if (value.method === 'id')
    return JSON.stringify({
      method: value.method,
      input: { doi: value.input.doi, arxivId: value.input.arxivId },
    });
  return JSON.stringify({
    method: value.method,
    input: {
      title: value.input.title,
      authors: value.input.authors,
      year: value.input.year,
      venue: value.input.venue,
    },
  });
}
