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
  requestsPerPaper: 400,
  requestsPerIndex: 150,
  inFlightPerIndex: 1,
  tokens: 0,
  usd: 0,
  seconds: 600,
} as const;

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
  let refused = false;
  const deny = () => {
    refused = true;
    return unreachable('budget');
  };
  const withinDeadline = () => now() < deadline;
  return {
    withinDeadline,
    deny,
    request(query: ResolverQuery, resolve: Resolver) {
      const { index } = query;
      if (!resolverIndexes.includes(index) || !withinDeadline())
        return Promise.resolve(deny());
      const next = (queues.get(index) ?? Promise.resolve()).then(async () => {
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
      });
      queues.set(index, next);
      return next;
    },
    allowModelUse(tokens: number, usd: number): boolean {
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
      return refused || !withinDeadline();
    },
  };
}
export type PaperBudget = ReturnType<typeof createPaperBudget>;
