import type { z } from 'zod';
import {
  ResearcherBudget,
  authorResultSchema,
  authorSearchResultSchema,
  authorWorksSchema,
  buildResearcherQuery,
  type ResearcherProvider,
} from '../../connectors/researchers.js';
import { ApplicationError } from '../../domain/errors.js';
import type { Project } from '../../domain/project-profile/contracts.js';
import type { BudgetLedger } from './budget.js';
import { researcherSchema, type Researcher } from './contracts.js';
import type { ScoutTools } from './tools.js';

/** Narrow adapter: public provider DTOs are validated before entering the Scout core. */
export function createResearcherScoutTools(options: {
  provider: ResearcherProvider;
  project: Project;
  ledger: BudgetLedger;
  asOf: string;
  since: string;
  signal: AbortSignal;
}): ScoutTools {
  const { provider, project, ledger, signal } = options;
  const budget = new ResearcherBudget(ledger.limits.httpAttempts, {
    gate: ledger.httpGate(),
    asOf: options.asOf,
    since: options.since,
  });
  const calls: NonNullable<ScoutTools['providerCalls']>[number][] = [];
  const contextFor = (callSignal: AbortSignal) => ({
    signal: AbortSignal.any([signal, callSignal]),
    deadlineAt: ledger.deadlineAtMs,
    budget,
  });
  async function call<
    T extends {
      mode: 'offline' | 'live';
      retrieval: z.infer<typeof authorResultSchema>['retrieval'];
      attempts: z.infer<typeof authorResultSchema>['attempts'];
      usage: z.infer<typeof authorResultSchema>['usage'];
      evidence: z.infer<typeof authorResultSchema>['evidence'];
    },
  >(operation: () => Promise<unknown>, schema: z.ZodType<T>): Promise<T> {
    const start = budget.attempts.length;
    try {
      const result = schema.safeParse(await operation());
      if (!result.success) throw new ApplicationError('OUTPUT_INVALID');
      if (result.data.mode !== provider.mode)
        throw new ApplicationError('OUTPUT_INVALID');
      const attempts = budget.attempts.slice(start);
      if (
        result.data.usage.provider !==
          (provider.mode === 'offline' ? 'offline_fixture' : 'openalex') ||
        result.data.attempts.http !== attempts.length ||
        result.data.attempts.networkRequests !==
          attempts.filter((attempt) => attempt.network).length ||
        result.data.attempts.retries !==
          attempts.filter((attempt) => attempt.retry > 0).length
      )
        throw new ApplicationError('OUTPUT_INVALID');
      calls.push({
        mode: result.data.mode,
        attempts: result.data.attempts,
        usage: result.data.usage,
        retrieval: result.data.retrieval,
      });
      return result.data;
    } finally {
      ledger.recordNetworkRequests(
        budget.attempts.slice(start).filter((attempt) => attempt.network)
          .length,
      );
    }
  }
  return {
    providerCalls: calls,
    async searchAuthors(callContext, input) {
      if (!input.keywordIndexes || !input.methodIndexes)
        throw new ApplicationError('INVALID_INPUT');
      const query = buildResearcherQuery(project, {
        keywordIndexes: [...input.keywordIndexes].sort((a, b) => a - b),
        methodIndexes: [...input.methodIndexes].sort((a, b) => a - b),
      });
      const result = await call(
        () =>
          provider.searchAuthors(contextFor(callContext.signal), {
            query,
            limit: input.limit,
          }),
        authorSearchResultSchema,
      );
      return {
        authors: result.researchers,
        evidence: result.evidence,
        retrieval: result.retrieval,
      };
    },
    async getAuthor(callContext, input) {
      const result = await call(
        () =>
          provider.getAuthor(contextFor(callContext.signal), {
            authorId: input.authorId,
          }),
        authorResultSchema,
      );
      return {
        author: result.researcher,
        evidence: result.evidence,
        retrieval: result.retrieval,
      };
    },
    async listAuthorWorks(callContext, input) {
      return call(
        () =>
          provider.listAuthorWorks(contextFor(callContext.signal), {
            authorId: input.authorId,
            since: input.since,
            asOf: options.asOf,
            limit: input.limit,
          }),
        authorWorksSchema,
      );
    },
  };
}

/** Provider uncertainty is monotonic throughout a run, including later search and works results. */
export function mergeResearcher(
  previous: Researcher,
  next: Researcher,
): Researcher {
  const priority = {
    unverified: 0,
    supported: 1,
    ambiguous: 2,
    conflicting: 3,
  };
  const identity =
    priority[previous.identity.status] > priority[next.identity.status]
      ? previous.identity
      : next.identity;
  return researcherSchema.parse({
    ...next,
    identity: {
      ...identity,
      reasons: [
        ...new Set([
          ...(previous.identity.reasons ?? []),
          ...(next.identity.reasons ?? []),
        ]),
      ],
      evidenceIds: [
        ...new Set([
          ...previous.identity.evidenceIds,
          ...next.identity.evidenceIds,
        ]),
      ].slice(0, 10),
      candidateIds: [
        ...new Set([
          ...(previous.identity.candidateIds ?? []),
          ...(next.identity.candidateIds ?? []),
        ]),
      ].slice(0, 10),
    },
  });
}
