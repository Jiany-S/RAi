/**
 * LOCAL tool interface for issue #24. It stands in for the #23 `ResearcherProvider` until that lands
 * (`searchAuthors`, `getAuthor`, `listAuthorWorks`). Reconcile the method signatures with Amir's
 * interface; the budget gate and attempt reporting below are the contract from docs/sprint-2.md.
 *
 * Providers must reserve an attempt through the gate before EVERY outbound HTTP request (first
 * requests, pages and retries) and report attempts even on failure.
 */
import type { BudgetLedger } from './budget.js';
import type { AuthorWorks, Researcher } from './contracts.js';
import type { z } from 'zod';
import type { retrievalStatusSchema } from '../contracts.js';

export type HttpGate = ReturnType<BudgetLedger['httpGate']>;
export type RetrievalStatus = z.infer<typeof retrievalStatusSchema>;
export interface ToolContext {
  readonly signal: AbortSignal;
}

export interface SearchAuthorsResult {
  readonly authors: readonly Researcher[];
  readonly retrieval: RetrievalStatus;
}
export interface GetAuthorResult {
  readonly author: Researcher;
  readonly retrieval: RetrievalStatus;
}

export interface ScoutTools {
  searchAuthors(
    context: ToolContext,
    input: { query: string; limit: number; gate: HttpGate },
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
