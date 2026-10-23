import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { ApplicationError, safeError } from '../../domain/errors.js';
import { profileSchema } from '../../domain/project-profile/contracts.js';
import { validated } from '../../domain/project-profile/service.js';
import {
  ResearcherBudget,
  ResearcherBudgetError,
  buildResearcherQuery,
  type ResearcherHttpGate,
  type ResearcherHttpTicket,
} from '../researchers.js';
import { createOpenAlexResearcherProvider } from './researcher-provider.js';
import {
  createOfflineResearcherProvider,
  researcherFixtureSchema,
} from './researcher-offline.js';

/** Anonymous-only smoke probe: no key/env loading, no paid account, no pagination/retries.
 * Official basic/search requests cost at most $0.001 each on 2026-10-22; reserving that
 * bound for all seven possible calls is deliberately conservative. See acceptance doc.
 * Paid application use must inject Scout's operator-priced gate instead.
 */
function anonymousGate(): ResearcherHttpGate {
  let nextId = 0;
  const unsettled = new Set<number>();
  return {
    reserve(purpose) {
      if (nextId >= 7) return null;
      const ticket: ResearcherHttpTicket = {
        id: ++nextId,
        purpose,
        timeoutMs: 5000,
      };
      unsettled.add(ticket.id);
      return ticket;
    },
    settle(ticket) {
      if (!unsettled.delete(ticket.id))
        throw new ApplicationError('INTERNAL_ERROR');
      // Unknown measured cost never releases the conservative per-call reservation.
    },
    remaining: () => 7 - nextId,
  };
}
const indexes = (value: string | undefined): number[] => {
  if (value === '-') return [];
  if (!value || !/^\d+(?:,\d+)*$/.test(value))
    throw new ApplicationError('INVALID_INPUT');
  return value.split(',').map(Number);
};
async function main() {
  const [
    mode,
    profilePath,
    keywordIndexes,
    methodIndexes,
    rawLimit = '3',
    ...extra
  ] = process.argv.slice(2);
  if (
    extra.length ||
    (mode !== '--offline' && mode !== '--live') ||
    (mode === '--offline' && profilePath !== undefined)
  )
    throw new ApplicationError('INVALID_INPUT');
  const fixture =
    mode === '--offline'
      ? validated(
          researcherFixtureSchema,
          JSON.parse(
            await readFile('evals/fixtures/researchers-synthetic.json', 'utf8'),
          ),
        )
      : undefined;
  const source = {
    kind: 'manual' as const,
    reference: 'researchers-cli-synthetic-profile',
    recordedAt: '2026-10-21T12:00:00.000Z',
  };
  const profile = fixture
    ? {
        keywords: [{ text: 'graph learning', source }],
        methods: [{ text: 'microscopy', source }],
      }
    : validated(
        profileSchema,
        JSON.parse(await readFile(profilePath ?? '', 'utf8')),
      );
  const query = buildResearcherQuery(
    profile,
    fixture
      ? { keywordIndexes: [0], methodIndexes: [0] }
      : {
          keywordIndexes: indexes(keywordIndexes),
          methodIndexes: indexes(methodIndexes),
        },
  );
  const limit = fixture
    ? 5
    : validated(z.coerce.number().int().min(1).max(3), rawLimit);
  const controller = new AbortController();
  const abort = () => controller.abort();
  process.once('SIGINT', abort);
  process.once('SIGTERM', abort);
  const budget = new ResearcherBudget(fixture ? 10 : 7, {
    asOf:
      fixture?.recordedAt.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
    ...(fixture ? {} : { gate: anonymousGate() }),
  });
  const context = {
    signal: controller.signal,
    deadlineAt: Date.now() + 60_000,
    budget,
  };
  try {
    const provider = fixture
      ? createOfflineResearcherProvider(fixture)
      : createOpenAlexResearcherProvider({ maxPages: 1, maxRetries: 0 });
    const discovery = await provider.searchAuthors(context, { query, limit });
    const investigations = [];
    for (const candidate of discovery.researchers.slice(0, 3)) {
      const author = await provider.getAuthor(context, {
        authorId: candidate.id,
      });
      const works = await provider.listAuthorWorks(context, {
        authorId: candidate.id,
        since: budget.since,
        asOf: budget.asOf,
        limit: 5,
      });
      investigations.push({ author, works });
    }
    const partial =
      discovery.retrieval.status === 'partial' ||
      investigations.some(
        (item) =>
          item.author.retrieval.status === 'partial' ||
          item.works.retrieval.status === 'partial',
      );
    process.stdout.write(
      JSON.stringify(
        {
          status: partial ? 'partial' : 'complete',
          mode: provider.mode,
          asOf: budget.asOf,
          discovery,
          investigations,
          accounting: {
            attempts: budget.attempts,
            networkRequests: budget.attempts.filter(
              (attempt) => attempt.network,
            ).length,
            ...(fixture
              ? { syntheticCostUsd: 0 }
              : {
                  anonymous: true,
                  conservativeUsageUsdUpperBound: 0.007,
                  pricingVerifiedOn: '2026-10-22',
                  pricingSource:
                    'https://help.openalex.org/access/example-costs/',
                }),
          },
        },
        null,
        2,
      ) + '\n',
    );
    if (partial) process.exitCode = 2;
  } catch (error) {
    process.stderr.write(
      JSON.stringify({
        status: 'error',
        code:
          error instanceof ResearcherBudgetError
            ? error.code
            : safeError(error).code,
        consumedAttempts: budget.attempts.length,
        networkRequests: budget.attempts.filter((attempt) => attempt.network)
          .length,
      }) + '\n',
    );
    process.exitCode = 1;
  } finally {
    process.off('SIGINT', abort);
    process.off('SIGTERM', abort);
  }
}
main().catch((error: unknown) => {
  process.stderr.write(
    JSON.stringify({
      status: 'error',
      code: error instanceof ApplicationError ? error.code : 'INVALID_INPUT',
    }) + '\n',
  );
  process.exitCode = 1;
});
