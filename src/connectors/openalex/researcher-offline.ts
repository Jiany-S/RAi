import { z } from 'zod';
import { ApplicationError } from '../../domain/errors.js';
import { validated } from '../../domain/project-profile/service.js';
import { authorIdSchema, type ResearcherProvider } from '../researchers.js';
import { checkResearcherContext } from './researcher-client.js';
import { createResearcherProvider } from './researcher-provider.js';

export const researcherFixtureSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    id: z.string().regex(/^[A-Za-z0-9._:-]{1,256}$/),
    recordedAt: z.iso.datetime(),
    discoveryWorks: z.array(z.unknown()).max(100),
    authors: z.record(authorIdSchema, z.unknown()),
    authorWorks: z.record(authorIdSchema, z.array(z.unknown()).max(100)),
  })
  .refine(
    (value) =>
      Object.keys(value.authors).length <= 10 &&
      Object.keys(value.authorWorks).length <= 10,
  );
export type ResearcherFixture = z.infer<typeof researcherFixtureSchema>;

/** Explicit supplied candidate set, not a relevance-quality benchmark or hidden live fallback. */
export function createOfflineResearcherProvider(
  rawFixture: ResearcherFixture,
): ResearcherProvider {
  const fixture = structuredClone(
    validated(researcherFixtureSchema, rawFixture),
  );
  // Bound fixtures before normalization too; the live client has the same body-size ceiling.
  if (Buffer.byteLength(JSON.stringify(fixture)) > 2_000_000)
    throw new ApplicationError('INVALID_INPUT');
  return createResearcherProvider(
    'offline',
    {
      maxPages: 1,
      async json(context, url) {
        checkResearcherContext(context);
        const attempt = context.budget.reserve(false, 0);
        attempt.costUsd = 0;
        try {
          if (url.pathname.startsWith('/authors/')) {
            const id = `https://openalex.org/${url.pathname.split('/').at(-1)!}`;
            if (!Object.hasOwn(fixture.authors, id))
              throw new ApplicationError('PROVIDER_UNAVAILABLE');
            attempt.outcome = 'success';
            attempt.costUsd = 0;
            return structuredClone(fixture.authors[id]);
          }
          const filter = url.searchParams.get('filter');
          const id = filter
            ? /^author\.id:(https:\/\/openalex\.org\/A[1-9][0-9]*),/.exec(
                filter,
              )?.[1]
            : undefined;
          const results = id ? fixture.authorWorks[id] : fixture.discoveryWorks;
          if (!results) throw new ApplicationError('PROVIDER_UNAVAILABLE');
          attempt.outcome = 'success';
          attempt.costUsd = 0;
          return {
            results: structuredClone(results),
            meta: { next_cursor: null },
          };
        } finally {
          if (attempt.outcome === 'pending') attempt.outcome = 'failed';
          context.budget.settle(attempt);
        }
      },
    },
    { id: fixture.id, recordedAt: fixture.recordedAt },
  );
}
