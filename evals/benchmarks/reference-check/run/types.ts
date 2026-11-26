import { z } from 'zod';

export const resolverIndexes = [
  'crossref',
  'openalex',
  'semantic-scholar',
  'arxiv',
  'dblp',
] as const;
export const resolverIndexSchema = z.enum(resolverIndexes);
export type ResolverIndex = z.infer<typeof resolverIndexSchema>;

export const unreachableReasons = [
  'budget',
  'not-in-snapshot',
  'blocked',
  'upstream',
] as const;
export const unreachableReasonSchema = z.enum(unreachableReasons);
export type UnreachableReason = z.infer<typeof unreachableReasonSchema>;

export const resolverResponseSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('found'), payload: z.json() }),
  z.strictObject({ status: z.literal('not-found') }),
  z.strictObject({
    status: z.literal('unreachable'),
    reason: unreachableReasonSchema,
  }),
]);
export type ResolverResponse = z.infer<typeof resolverResponseSchema>;
export type JsonValue = z.infer<ReturnType<typeof z.json>>;

export interface ResolverQuery {
  index: ResolverIndex;
  url: string;
  method?: 'GET' | 'POST';
  body?: JsonValue;
}

/** One call represents one HTTP attempt. Adapters route retries through it. */
export type Resolver = (
  query: ResolverQuery,
  signal: AbortSignal,
) => Promise<ResolverResponse>;

export const unreachable = (reason: UnreachableReason): ResolverResponse => ({
  status: 'unreachable',
  reason,
});
