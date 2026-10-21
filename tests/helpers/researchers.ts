import { readFileSync } from 'node:fs';
import {
  ResearcherBudget,
  buildResearcherQuery,
  type ResearcherContext,
  type ResearcherHttpGate,
} from '../../src/connectors/researchers.js';
import { researcherFixtureSchema } from '../../src/connectors/openalex/researcher-offline.js';

export const fixture = () =>
  researcherFixtureSchema.parse(
    JSON.parse(
      readFileSync(
        new URL(
          '../../evals/fixtures/researchers-synthetic.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  );
export const asOf = '2026-10-21';
export const authorId = 'https://openalex.org/A101';
export const since = '2021-10-21';
export const source = {
  kind: 'manual' as const,
  reference: 'synthetic-profile',
  recordedAt: '2026-10-21T12:00:00.000Z',
};
export const publicProfile = {
  keywords: [{ text: 'Graph Learning', source }],
  methods: [{ text: 'Microscopy', source }],
};
export const query = () =>
  buildResearcherQuery(publicProfile, {
    keywordIndexes: [0],
    methodIndexes: [0],
  });
export function context(
  limit = 10,
  gate?: ResearcherHttpGate,
): ResearcherContext {
  return {
    signal: new AbortController().signal,
    deadlineAt: Date.now() + 30_000,
    budget: new ResearcherBudget(limit, { asOf, ...(gate ? { gate } : {}) }),
  };
}
export function page(
  results: unknown[],
  next: string | null = null,
  cost?: number,
): Response {
  return Response.json({
    results,
    meta: {
      next_cursor: next,
      ...(cost !== undefined ? { cost_usd: cost } : {}),
    },
  });
}
export function work(
  id = 'W101',
  idAuthor = authorId,
  extra: Record<string, unknown> = {},
) {
  return {
    id,
    title: 'Graph learning research',
    publication_date: '2025-03-14',
    authorships: [
      {
        author: {
          id: idAuthor,
          display_name: 'Mira Haddad',
          orcid: '0000-0002-1825-0097',
        },
      },
    ],
    ...extra,
  };
}
export function author(id = authorId, extra: Record<string, unknown> = {}) {
  return {
    id,
    display_name: 'Mira Haddad',
    orcid: '0000-0002-1825-0097',
    affiliations: [
      { institution: { display_name: 'Synthetic Lab' }, years: [2021, 2022] },
    ],
    ...extra,
  };
}
