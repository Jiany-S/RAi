import { BUDGET_PROFILE_ID } from './systems.js';
import {
  resolverIndexes,
  unreachable,
  type Resolver,
  type ResolverIndex,
  type ResolverQuery,
} from './types.js';

export const budgetProfile = {
  id: BUDGET_PROFILE_ID,
  indexes: resolverIndexes,
  requestsPerPaper: 1500,
  requestsPerIndex: 600,
  inFlightPerIndex: 1,
  tokens: 0,
  usd: 0,
  seconds: 3600,
} as const;

export const LEGACY_BUDGET_PROFILE_ID = 'evaluations/reference-check-budget@1';
export type BudgetProfileId =
  typeof BUDGET_PROFILE_ID | typeof LEGACY_BUDGET_PROFILE_ID;

/** Attribute usage from legacy artifacts to their original deadline. */
export function usageExceedsBudget(
  usage: {
    seconds: number;
    usd: number | null;
    inputTokens: number | null;
    cachedInputTokens: number | null;
    outputTokens: number | null;
  },
  profile: BudgetProfileId = BUDGET_PROFILE_ID,
) {
  const seconds =
    profile === LEGACY_BUDGET_PROFILE_ID ? 600 : budgetProfile.seconds;
  return (
    usage.seconds > seconds ||
    (usage.usd ?? 0) > budgetProfile.usd ||
    [usage.inputTokens, usage.cachedInputTokens, usage.outputTokens].some(
      (tokens) => (tokens ?? 0) > budgetProfile.tokens,
    )
  );
}

export function createPaperBudget(now = () => performance.now()) {
  const deadline = now() + budgetProfile.seconds * 1000;
  const requests: Record<ResolverIndex, number> = {
    crossref: 0,
    openalex: 0,
    'semantic-scholar': 0,
    arxiv: 0,
    dblp: 0,
  };
  const queues = new Map<ResolverIndex, Promise<unknown>>();
  let total = 0;
  let pending = 0;
  let finishedAt: number | undefined;
  let exhausted = false;
  const deny = () => {
    exhausted = true;
    return unreachable('budget');
  };
  const withinDeadline = () => now() < deadline;
  const assertOpen = () => {
    if (finishedAt !== undefined) throw new Error('RUN_ALREADY_FINISHED');
  };
  return {
    withinDeadline,
    assertOpen,
    finish() {
      if (pending > 0) throw new Error('RUN_IN_PROGRESS');
      finishedAt ??= now();
    },
    request(query: ResolverQuery, resolve: Resolver) {
      assertOpen();
      const { index } = query;
      if (!resolverIndexes.includes(index) || !withinDeadline())
        return Promise.resolve(deny());
      pending++;
      const next = (queues.get(index) ?? Promise.resolve())
        .then(async () => {
          const remaining = deadline - now();
          if (
            remaining <= 0 ||
            total >= budgetProfile.requestsPerPaper ||
            requests[index] >= budgetProfile.requestsPerIndex
          )
            return deny();
          requests[index]++;
          total++;
          const controller = new AbortController();
          let timer: ReturnType<typeof setTimeout> | undefined;
          const expiry = new Promise<ReturnType<typeof deny>>((finish) => {
            timer = setTimeout(() => {
              finish(deny());
              controller.abort();
            }, remaining);
          });
          try {
            const response = await Promise.race([
              expiry,
              Promise.resolve().then(() => resolve(query, controller.signal)),
            ]);
            return withinDeadline() ? response : deny();
          } catch {
            return withinDeadline() ? unreachable('upstream') : deny();
          } finally {
            clearTimeout(timer);
          }
        })
        .finally(() => {
          pending--;
        });
      queues.set(index, next);
      return next;
    },
    allowModelUse(tokens: number, usd: number): boolean {
      assertOpen();
      if (
        withinDeadline() &&
        tokens === budgetProfile.tokens &&
        usd === budgetProfile.usd
      )
        return true;
      deny();
      return false;
    },
    get requests() {
      return { ...requests };
    },
    get overBudget() {
      if (finishedAt === undefined) throw new Error('RUN_NOT_FINISHED');
      return finishedAt > deadline;
    },
    get budgetExhausted() {
      return exhausted;
    },
  };
}
export type PaperBudget = ReturnType<typeof createPaperBudget>;
