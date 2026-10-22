import { expect, it, vi } from 'vitest';
import {
  authorIdSchema,
  authorWorksSchema,
  ResearcherBudget,
  buildResearcherQuery,
} from '../../src/connectors/researchers.js';
import { createOfflineResearcherProvider } from '../../src/connectors/openalex/researcher-offline.js';
import { createOpenAlexResearcherProvider } from '../../src/connectors/openalex/researcher-provider.js';
import {
  canonicalAuthorId,
  canonicalOrcid,
  contentHash,
} from '../../src/connectors/openalex/researcher-normalize.js';
import {
  fixture,
  context,
  query,
  page,
  work,
  author,
  authorId,
  asOf,
  since,
  publicProfile,
} from '../helpers/researchers.js';

it.each([
  'A101',
  'a101',
  'http://openalex.org/a101/',
  'https://openalex.org/A101',
])('canonicalizes author IDs without conflating names (%s)', (value) => {
  expect(canonicalAuthorId(value)).toBe(authorId);
  expect(authorIdSchema.safeParse(authorId).success).toBe(true);
});
it.each([
  'https://evil.example/A101',
  'https://openalex.org/A101?x=1',
  'A0',
  'W101',
  'https://openalex.org/A101/extra',
  'A' + '1'.repeat(300),
])('rejects unsafe author identities (%s)', (value) =>
  expect(canonicalAuthorId(value)).toBeUndefined(),
);
it.each([
  '0000-0002-1825-0097',
  'https://orcid.org/0000-0002-1825-0097',
  '0000-0001-5109-3700',
])('retains valid ORCIDs (%s)', (value) =>
  expect(canonicalOrcid(value)).toMatch(/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/),
);
it.each([
  '0000-0002-1825-0098',
  '0000-0000-0000-0000',
  'https://evil.example/0000-0002-1825-0097',
  null,
])('does not treat malformed ORCIDs as identity support (%s)', (value) =>
  expect(canonicalOrcid(value)).toBeUndefined(),
);

it('normalizes an explicit offline workflow with hash-linked evidence and zero real network calls', async () => {
  const provider = createOfflineResearcherProvider(fixture());
  const ctx = context();
  const found = await provider.searchAuthors(ctx, {
    query: query(),
    limit: 10,
  });
  expect(found.mode).toBe('offline');
  expect(found.researchers).toHaveLength(5);
  expect(found.attempts).toEqual({
    http: 1,
    networkRequests: 0,
    retries: 0,
    pages: 1,
  });
  const inspected = await provider.getAuthor(ctx, { authorId });
  expect(inspected.researcher.identity.status).toBe('unverified');
  expect(inspected.researcher.affiliations[0]).toMatchObject({
    years: [2021, 2022, 2023],
    observedOn: asOf,
  });
  expect(inspected.researcher.expertise).toEqual([]);
  const result = await provider.listAuthorWorks(ctx, {
    authorId,
    since,
    asOf,
    limit: 5,
  });
  expect(authorWorksSchema.safeParse(result).success).toBe(true);
  expect(result.works.map((item) => item.paper.id)).toEqual([
    'https://openalex.org/W101',
    'https://openalex.org/W107',
  ]);
  expect(result.publicationDates).toEqual({
    'https://openalex.org/W101': '2025-03-14',
  });
  expect(result.works[1]).not.toHaveProperty('publicationDate');
  expect(result.identity.status).toBe('supported');
  expect(result.expertise).toEqual([
    {
      topic: expect.objectContaining({
        trust: 'untrusted',
        text: 'Graph learning',
      }),
      evidenceIds: expect.any(Array),
    },
  ]);
  const evidence = new Map(
    [...found.evidence, ...inspected.evidence, ...result.evidence].map(
      (item) => [item.id, item],
    ),
  );
  for (const item of [
    ...result.identity.evidenceIds,
    ...result.expertise.flatMap((signal) => signal.evidenceIds),
    ...inspected.researcher.affiliations.map(
      (affiliation) => affiliation.evidenceId,
    ),
  ]) {
    expect(evidence.has(item)).toBe(true);
    expect(evidence.get(item)?.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(evidence.get(item)?.source.kind).toBe('fixture');
  }
  expect(ctx.budget.attempts).toHaveLength(3);
  expect(
    ctx.budget.attempts.every(
      (attempt) => !attempt.network && attempt.outcome === 'success',
    ),
  ).toBe(true);
  expect(result.usage).toEqual({
    provider: 'offline_fixture',
    retries: 0,
    costUsd: 0,
  });
});

it('never merges same-name people or resolves their ambiguity by refetching a profile', async () => {
  const provider = createOfflineResearcherProvider(fixture());
  const ctx = context();
  const result = await provider.searchAuthors(ctx, {
    query: query(),
    limit: 10,
  });
  const alex = result.researchers.filter(
    (researcher) => researcher.displayName.text === 'Alex Kim',
  );
  expect(alex.map((researcher) => researcher.id)).toEqual([
    'https://openalex.org/A102',
    'https://openalex.org/A103',
  ]);
  expect(new Set(alex.map((researcher) => researcher.orcid)).size).toBe(2);
  expect(
    alex.every((researcher) => researcher.identity.status === 'ambiguous'),
  ).toBe(true);
  const inspected = await provider.getAuthor(ctx, { authorId: alex[0]!.id });
  expect(inspected.researcher.identity.status).toBe('ambiguous');
  const works = await provider.listAuthorWorks(ctx, {
    authorId: alex[0]!.id,
    since,
    asOf,
  });
  expect(works.identity.status).toBe('ambiguous');
  expect(works.identity.reasons).not.toContain(
    'orcid_mismatch_between_record_and_works',
  );
});

it('keeps ORCID contradictions and rejects author/work mismatches despite an API filter', async () => {
  const provider = createOfflineResearcherProvider(fixture());
  const ctx = context();
  await provider.searchAuthors(ctx, { query: query() });
  const id = 'https://openalex.org/A105';
  await provider.getAuthor(ctx, { authorId: id });
  const result = await provider.listAuthorWorks(ctx, {
    authorId: id,
    since,
    asOf,
  });
  expect(result.identity.status).toBe('conflicting');
  expect(result.identity.reasons).toEqual(
    expect.arrayContaining([
      'orcid_mismatch_between_record_and_works',
      'author_work_mismatch',
    ]),
  );
  expect(result.works.map((item) => item.paper.id)).toEqual([
    'https://openalex.org/W105',
  ]);
  expect(
    result.evidence.filter((item) => item.kind === 'identity_assessment'),
  ).toHaveLength(2);
});

it('treats missing identifiers and dates as unknown and keeps instruction-like content untrusted', async () => {
  const provider = createOfflineResearcherProvider(fixture());
  const ctx = context();
  await provider.searchAuthors(ctx, { query: query() });
  const id = 'https://openalex.org/A104';
  const result = await provider.getAuthor(ctx, { authorId: id });
  expect(result.researcher).not.toHaveProperty('orcid');
  expect(result.researcher.affiliations).toEqual([]);
  const works = await provider.listAuthorWorks(ctx, {
    authorId: id,
    since,
    asOf,
  });
  expect(works.identity.status).toBe('unverified');
  expect(works.works[0]!.paper.title).toMatchObject({
    trust: 'untrusted',
    text: expect.stringContaining('email private'),
  });
  expect(works.works[0]).not.toHaveProperty('publicationDate');
  expect(works.publicationDates).toEqual({});
  expect(works.retrieval.warnings).toContain('INCOMPLETE_METADATA');
});

it('retains stale source years and exact source dates independently of retrieval time', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(page([work()]))
    .mockResolvedValueOnce(
      Response.json(
        author(authorId, {
          affiliations: [
            { institution: { display_name: 'Historical Lab' }, years: [1999] },
          ],
        }),
      ),
    )
    .mockResolvedValueOnce(
      page([work('W101', authorId, { publication_date: '2021-10-21' })]),
    );
  const provider = createOpenAlexResearcherProvider({}, { fetch: request });
  const ctx = context();
  await provider.searchAuthors(ctx, { query: query() });
  const inspected = await provider.getAuthor(ctx, { authorId });
  expect(inspected.researcher.affiliations[0]!.years).toEqual([1999]);
  expect(inspected.researcher.affiliations[0]!.observedOn).toBe(
    new Date().toISOString().slice(0, 10),
  );
  const result = await provider.listAuthorWorks(ctx, { authorId, since, asOf });
  expect(
    result.evidence.find((item) => item.kind === 'retrieved_claim')!.sourceDate,
  ).toBe('2021-10-21');
});

it('keeps topics/citation counts out of expertise until fetched authored work evidence exists', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(page([work()]))
    .mockResolvedValueOnce(
      Response.json(
        author(authorId, {
          cited_by_count: 99999,
          topics: [{ display_name: 'Invented Authority' }],
        }),
      ),
    );
  const provider = createOpenAlexResearcherProvider({}, { fetch: request });
  const ctx = context();
  await provider.searchAuthors(ctx, { query: query() });
  const result = await provider.getAuthor(ctx, { authorId });
  expect(result.researcher.expertise).toEqual([]);
  expect(result.researcher.identity.status).toBe('unverified');
});

it('keeps live/offline provenance distinct and unknown live cost absent', async () => {
  const request = vi.fn().mockResolvedValue(page([work()]));
  const result = await createOpenAlexResearcherProvider(
    {},
    { fetch: request },
  ).searchAuthors(context(), { query: query() });
  expect(result.mode).toBe('live');
  expect(result.usage).toEqual({ provider: 'openalex', retries: 0 });
  expect(result.attempts.networkRequests).toBe(1);
  expect(
    result.evidence.every(
      (item) =>
        item.source.kind === 'openalex' &&
        item.source.url?.startsWith('https://openalex.org/W'),
    ),
  ).toBe(true);
  expect(request.mock.calls[0]![0].pathname).toBe('/works');
});

it('hashes source content deterministically regardless of object key insertion order', () => {
  expect(contentHash({ b: 2, a: { c: 3 } })).toBe(
    contentHash({ a: { c: 3 }, b: 2 }),
  );
  expect(contentHash({ a: 1 })).not.toBe(contentHash({ a: 2 }));
});

it('bounds query length, normalizes deterministically, and does not mutate caller data', () => {
  const profile = structuredClone(publicProfile);
  profile.keywords[0]!.text = 'Graph '.repeat(40) + 'x'.repeat(198);
  const built = buildResearcherQuery(profile, {
    keywordIndexes: [0],
    methodIndexes: [0],
  });
  expect(built.text).toBe('graph');
  expect(built.text.length).toBeLessThanOrEqual(200);
  expect(profile.keywords[0]!.text).toContain('Graph');
  expect(Object.isFrozen(built)).toBe(true);
});

it('freezes the default five-year window and handles leap-day lower bounds', () => {
  const budget = new ResearcherBudget(10, { asOf: '2024-02-29' });
  expect(budget.since).toBe('2019-02-28');
  expect(budget.asOf).toBe('2024-02-29');
});

it('returns self-contained evidence references after inspecting ambiguous candidates and repeated work calls', async () => {
  const provider = createOfflineResearcherProvider(fixture());
  const ctx = context();
  await provider.searchAuthors(ctx, { query: query() });
  const result = await provider.getAuthor(ctx, {
    authorId: 'https://openalex.org/A102',
  });
  expect(
    result.researcher.identity.evidenceIds.every((id) =>
      result.evidence.some((item) => item.id === id),
    ),
  ).toBe(true);
  const first = await provider.listAuthorWorks(ctx, {
    authorId: 'https://openalex.org/A102',
    since,
    asOf,
  });
  expect(
    first.identity.evidenceIds.every((id) =>
      first.evidence.some((item) => item.id === id),
    ),
  ).toBe(true);
});

it('preserves a previous identity conflict across discovery and profile refetches', async () => {
  const provider = createOfflineResearcherProvider(fixture());
  const ctx = context();
  const id = 'https://openalex.org/A105';
  await provider.searchAuthors(ctx, { query: query() });
  await provider.getAuthor(ctx, { authorId: id });
  await provider.listAuthorWorks(ctx, { authorId: id, since, asOf });
  const rediscovery = await provider.searchAuthors(ctx, { query: query() });
  expect(
    rediscovery.researchers.find((item) => item.id === id)?.identity.status,
  ).toBe('conflicting');
  const refetched = await provider.getAuthor(ctx, { authorId: id });
  expect(refetched.researcher.identity.status).toBe('conflicting');
  expect(
    refetched.researcher.identity.evidenceIds.every((evidenceId) =>
      refetched.evidence.some((item) => item.id === evidenceId),
    ),
  ).toBe(true);
});

it('does not erase a conflicting identity when same-name evidence is later found', async () => {
  const raw = fixture();
  const byline = (
    raw.discoveryWorks[1] as {
      authorships: { author: { display_name: string } }[];
    }
  ).authorships;
  byline[0]!.author.display_name = 'Robin Saleh';
  const provider = createOfflineResearcherProvider(raw);
  const ctx = context();
  const id = 'https://openalex.org/A105';
  await provider.searchAuthors(ctx, { query: query() });
  await provider.getAuthor(ctx, { authorId: id });
  await provider.listAuthorWorks(ctx, { authorId: id, since, asOf });
  const result = await provider.searchAuthors(ctx, { query: query() });
  expect(
    result.researchers.find((item) => item.id === id)?.identity.status,
  ).toBe('conflicting');
});

it('marks contradictory byline ORCIDs for one canonical ID as conflicting during discovery', async () => {
  const request = vi.fn().mockResolvedValue(
    page([
      work(),
      work('W102', authorId, {
        authorships: [
          {
            author: {
              id: authorId,
              display_name: 'Mira Haddad',
              orcid: '0000-0001-5109-3700',
            },
          },
        ],
      }),
    ]),
  );
  const result = await createOpenAlexResearcherProvider(
    {},
    { fetch: request },
  ).searchAuthors(context(), { query: query() });
  expect(result.researchers).toHaveLength(1);
  expect(result.researchers[0]?.identity.status).toBe('conflicting');
  expect(result.researchers[0]?.identity.reasons).toContain(
    'conflicting_author_record',
  );
});

it('bounds the canonical URL length before constructing author provenance', async () => {
  const prefix = 'https://openalex.org/A';
  const allowed = 'A' + '1'.repeat(256 - prefix.length);
  const overlong = allowed + '1';
  expect(canonicalAuthorId(allowed)).toHaveLength(256);
  expect(canonicalAuthorId(overlong)).toBeUndefined();
  const request = vi
    .fn()
    .mockResolvedValue(page([work('W101', overlong), work('W102')]));
  const result = await createOpenAlexResearcherProvider(
    {},
    { fetch: request },
  ).searchAuthors(context(), { query: query() });
  expect(result.researchers.map((item) => item.id)).toEqual([authorId]);
  expect(result.retrieval.warnings).toContain('INVALID_RECORDS');
});

it('keeps a newly discovered same-name ambiguity through works and profile refetches', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(page([work()]))
    .mockResolvedValueOnce(Response.json(author()))
    .mockResolvedValueOnce(page([work()]))
    .mockResolvedValueOnce(
      page([
        work('W102', 'https://openalex.org/A102', {
          authorships: [
            {
              author: {
                id: 'A102',
                display_name: 'Mira Haddad',
                orcid: '0000-0001-5109-3700',
              },
            },
          ],
        }),
      ]),
    )
    .mockResolvedValueOnce(page([work('W103')]))
    .mockResolvedValueOnce(Response.json(author()));
  const provider = createOpenAlexResearcherProvider({}, { fetch: request });
  const ctx = context();
  await provider.searchAuthors(ctx, { query: query() });
  await provider.getAuthor(ctx, { authorId });
  expect(
    (await provider.listAuthorWorks(ctx, { authorId, since, asOf })).identity
      .status,
  ).toBe('supported');
  const discovered = await provider.searchAuthors(ctx, { query: query() });
  expect(discovered.researchers[0]?.identity.status).toBe('ambiguous');
  const works = await provider.listAuthorWorks(ctx, { authorId, since, asOf });
  expect(works.identity.status).toBe('ambiguous');
  expect(works.identity.reasons).toContain('same_display_name');
  expect(
    works.identity.evidenceIds.every((id) =>
      works.evidence.some((item) => item.id === id),
    ),
  ).toBe(true);
  expect(ctx.budget.inspectedAuthor(authorId).affiliations[0]?.years).toEqual([
    2021, 2022,
  ]);
  const refetched = await provider.getAuthor(ctx, { authorId });
  expect(refetched.researcher.identity.status).toBe('ambiguous');
});

it('keeps same-ID ORCID conflict discovered after inspection through later works and profile fetches', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(page([work()]))
    .mockResolvedValueOnce(Response.json(author()))
    .mockResolvedValueOnce(page([work()]))
    .mockResolvedValueOnce(
      page([
        work('W102', authorId, {
          authorships: [
            {
              author: {
                id: authorId,
                display_name: 'Mira Haddad',
                orcid: '0000-0001-5109-3700',
              },
            },
          ],
        }),
      ]),
    )
    .mockResolvedValueOnce(page([work('W103')]))
    .mockResolvedValueOnce(Response.json(author()));
  const provider = createOpenAlexResearcherProvider({}, { fetch: request });
  const ctx = context();
  await provider.searchAuthors(ctx, { query: query() });
  await provider.getAuthor(ctx, { authorId });
  await provider.listAuthorWorks(ctx, { authorId, since, asOf });
  const discovered = await provider.searchAuthors(ctx, { query: query() });
  expect(discovered.researchers[0]?.identity.status).toBe('conflicting');
  const works = await provider.listAuthorWorks(ctx, { authorId, since, asOf });
  expect(works.identity.status).toBe('conflicting');
  expect(works.identity.reasons).toContain('conflicting_author_record');
  expect(ctx.budget.inspectedAuthor(authorId).affiliations[0]?.years).toEqual([
    2021, 2022,
  ]);
  expect(
    (await provider.getAuthor(ctx, { authorId })).researcher.identity.status,
  ).toBe('conflicting');
});

it.each([2030, 2010])(
  'does not admit or corroborate a certainly out-of-window year-only work (%d)',
  async (year) => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(page([work()]))
      .mockResolvedValueOnce(Response.json(author()))
      .mockResolvedValueOnce(
        page([
          work('W303', authorId, {
            publication_date: null,
            publication_year: year,
          }),
        ]),
      );
    const provider = createOpenAlexResearcherProvider({}, { fetch: request });
    const ctx = context();
    await provider.searchAuthors(ctx, { query: query() });
    await provider.getAuthor(ctx, { authorId });
    const result = await provider.listAuthorWorks(ctx, {
      authorId,
      since,
      asOf,
    });
    expect(result.works).toEqual([]);
    expect(result.publicationDates).toEqual({});
    expect(result.identity.status).toBe('unverified');
    expect(result.retrieval.warnings).toContain('INCOMPLETE_METADATA');
  },
);

it('retains fetched ORCID after an identifier-poor rediscovery and detects later contradictory byline', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(page([work()]))
    .mockResolvedValueOnce(Response.json(author()))
    .mockResolvedValueOnce(
      page([
        work('W102', authorId, {
          authorships: [
            { author: { id: authorId, display_name: 'Mira Haddad' } },
          ],
        }),
      ]),
    )
    .mockResolvedValueOnce(
      page([
        work('W103', authorId, {
          authorships: [
            {
              author: {
                id: authorId,
                display_name: 'Mira Haddad',
                orcid: '0000-0001-5109-3700',
              },
            },
          ],
        }),
      ]),
    );
  const provider = createOpenAlexResearcherProvider({}, { fetch: request });
  const ctx = context();
  await provider.searchAuthors(ctx, { query: query() });
  await provider.getAuthor(ctx, { authorId });
  await provider.searchAuthors(ctx, { query: query() });
  expect(ctx.budget.discoveredAuthor(authorId).orcid).toBe(
    '0000-0002-1825-0097',
  );
  const result = await provider.searchAuthors(ctx, { query: query() });
  expect(result.researchers[0]?.identity.status).toBe('conflicting');
});
