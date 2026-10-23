/**
 * Injected Scout tool seam for issue #24. `provider.ts` adapts the merged researcher boundary while
 * tests may supply deterministic tools. Only core-owned keyword/method indexes build public queries.
 *
 * Providers must reserve an attempt through the gate before EVERY outbound HTTP request (first
 * requests, pages and retries) and report attempts even on failure.
 */
import type { BudgetLedger } from './budget.js';
import type { AuthorWorks, Researcher } from './contracts.js';
import type { z } from 'zod';
import type { retrievalStatusSchema } from '../contracts.js';
import type { Evidence } from './contracts.js';
import { ApplicationError } from '../../domain/errors.js';
import { raceSignal } from './runtime.js';

export type HttpGate = ReturnType<BudgetLedger['httpGate']>;
export type RetrievalStatus = z.infer<typeof retrievalStatusSchema>;
export interface ToolContext {
  readonly signal: AbortSignal;
}

export interface SearchAuthorsResult {
  readonly authors: readonly Researcher[];
  readonly retrieval: RetrievalStatus;
  readonly evidence?: readonly Evidence[];
}
export interface GetAuthorResult {
  readonly author: Researcher;
  readonly retrieval: RetrievalStatus;
  readonly evidence?: readonly Evidence[];
}

export interface ScoutTools {
  readonly providerCalls?: readonly {
    mode: 'offline' | 'live';
    attempts: {
      http: number;
      networkRequests: number;
      retries: number;
      pages: number;
    };
    usage: {
      provider: string;
      retries: number;
      inputTokens?: number | undefined;
      outputTokens?: number | undefined;
      costUsd?: number | undefined;
    };
    retrieval: RetrievalStatus;
  }[];
  searchAuthors(
    context: ToolContext,
    input: {
      query: string;
      limit: number;
      gate: HttpGate;
      keywordIndexes?: readonly number[];
      methodIndexes?: readonly number[];
    },
  ): Promise<SearchAuthorsResult>;
  getAuthor(
    context: ToolContext,
    input: { authorId: string; gate: HttpGate },
  ): Promise<GetAuthorResult>;
  listAuthorWorks(
    context: ToolContext,
    input: { authorId: string; since: string; limit: number; gate: HttpGate },
  ): Promise<AuthorWorks>;
}

/** Thrown by a provider when the gate refuses an attempt; the core reads the ledger for the reason. */
export class AttemptRefused extends Error {
  constructor() {
    super('ATTEMPT_REFUSED');
    this.name = 'AttemptRefused';
  }
}

/** Bound delegates by the fixed run signal. The provider enforces each HTTP ticket's 5 s cap. */
export function boundScoutTools(
  tools: ScoutTools,
  ledger: BudgetLedger,
): ScoutTools {
  async function invoke<T>(
    context: ToolContext,
    operation: (context: ToolContext) => Promise<T>,
  ): Promise<T> {
    if (ledger.remainingMs() <= 0)
      throw new ApplicationError('OPERATION_TIMEOUT');
    const output = await raceSignal(operation(context), context.signal);
    if (ledger.snapshot().firstRefusal) throw new AttemptRefused();
    return output;
  }
  return {
    ...(tools.providerCalls ? { providerCalls: tools.providerCalls } : {}),
    searchAuthors: (context, input) =>
      invoke(context, (derived) => tools.searchAuthors(derived, input)),
    getAuthor: (context, input) =>
      invoke(context, (derived) => tools.getAuthor(derived, input)),
    listAuthorWorks: (context, input) =>
      invoke(context, (derived) => tools.listAuthorWorks(derived, input)),
  };
}
