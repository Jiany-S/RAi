import { z } from 'zod';
import type { RequestContext } from '../domain/context.js';
import type { paperSchema, usageSchema } from '../workflows/contracts.js';
import { ApplicationError } from '../domain/errors.js';

export type Paper = z.infer<typeof paperSchema>;
export const paperSearchSchema = z.strictObject({
  query: z.string().trim().min(1).max(200),
  limit: z.number().int().min(1).max(50).default(10),
});
export type PaperSearchInput = z.input<typeof paperSearchSchema>;
export type PaperSearchContext = Pick<RequestContext, 'signal'>;
export type PaperSearchResult = {
  mode: 'live' | 'offline';
  status: 'complete' | 'partial';
  warnings: (
    | 'INVALID_RECORDS'
    | 'INCOMPLETE_METADATA'
    | 'PAGE_LIMIT'
    | 'RATE_LIMITED'
    | 'PROVIDER_UNAVAILABLE'
    | 'OUTPUT_INVALID'
  )[];
  papers: Paper[];
  // The existing Paper DTO exposes year only; exact dates stay in provider metadata.
  publicationDates: Record<string, string>;
  usage: z.infer<typeof usageSchema>;
  retrieval: {
    requests: number;
    pages: number;
    durationMs: number;
    duplicates: number;
    invalidRecords: number;
    incompleteRecords: number;
  };
};
export interface PaperProvider {
  readonly mode: 'live' | 'offline';
  search(
    context: PaperSearchContext,
    input: PaperSearchInput,
  ): Promise<PaperSearchResult>;
}

export function checkCancellation(signal: AbortSignal): void {
  if (signal.aborted) throw new ApplicationError('OPERATION_CANCELLED');
}
