import { z } from 'zod';
import { ApplicationError } from '../../domain/errors.js';
import { validated } from '../../domain/project-profile/service.js';
import { normalizeWork } from './normalize.js';
import { externalText } from '../../security/input.js';
import {
  authorResultSchema,
  authorSearchResultSchema,
  authorWorksSchema,
  getAuthorSchema,
  listAuthorWorksSchema,
  searchAuthorsSchema,
  type Evidence,
  type Researcher,
  type ResearcherContext,
  type ResearcherProvider,
  type ResearcherWarning,
} from '../researchers.js';
import {
  createResearcherClient,
  checkResearcherContext,
  type ResearcherFetch,
  type ResearcherOptions,
} from './researcher-client.js';
import {
  canonicalAuthorId,
  canonicalOrcid,
  evidenceFor,
  markSameNames,
  normalizeResearcher,
  object,
  sourceFor,
  text,
  type Observation,
} from './researcher-normalize.js';

const pageSchema = z.object({
  results: z.array(z.unknown()).max(100),
  meta: z.object({ next_cursor: z.string().min(1).max(4096).nullable() }),
});
type Transport = {
  maxPages: number;
  json(
    context: ResearcherContext,
    url: URL,
    retries: { remaining: number },
  ): Promise<unknown>;
};
const WORK_SELECT =
  'id,title,display_name,authorships,publication_date,publication_year,doi,abstract_inverted_index,topics';
function parsePage(raw: unknown) {
  const result = pageSchema.safeParse(raw);
  if (!result.success) throw new ApplicationError('OUTPUT_INVALID');
  return result.data;
}
function researcherReferences(
  researcher: Pick<Researcher, 'identity' | 'affiliations' | 'expertise'>,
): string[] {
  return [
    ...researcher.identity.evidenceIds,
    ...researcher.affiliations.map((item) => item.evidenceId),
    ...researcher.expertise.flatMap((item) => item.evidenceIds),
  ];
}
function resultFields(
  context: ResearcherContext,
  start: number,
  mode: 'live' | 'offline',
  pages: number,
  warnings: Set<ResearcherWarning>,
  evidence: Evidence[],
  references: string[] = [],
) {
  checkResearcherContext(context);
  const attempts = context.budget.attempts.slice(start);
  const costs = attempts.map((attempt) => attempt.costUsd);
  const cost = costs.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const retries = attempts.filter((attempt) => attempt.retry > 0).length;
  context.budget.recordEvidence(evidence);
  return {
    mode,
    evidence: [
      ...new Map(
        [...evidence, ...context.budget.resolveEvidence(references)].map(
          (item) => [item.id, item],
        ),
      ).values(),
    ],
    retrieval: {
      status: warnings.size ? ('partial' as const) : ('complete' as const),
      warnings: [...warnings],
    },
    attempts: {
      http: attempts.length,
      networkRequests: attempts.filter((attempt) => attempt.network).length,
      retries,
      pages,
    },
    usage: {
      provider:
        mode === 'live' ? ('openalex' as const) : ('offline_fixture' as const),
      retries,
      ...(mode === 'offline'
        ? { costUsd: 0 }
        : costs.every((value) => value !== undefined) && Number.isFinite(cost)
          ? { costUsd: cost }
          : {}),
    },
  };
}
function recoverable(
  error: unknown,
  warnings: Set<ResearcherWarning>,
): boolean {
  if (
    error instanceof ApplicationError &&
    ['RATE_LIMITED', 'PROVIDER_UNAVAILABLE', 'OUTPUT_INVALID'].includes(
      error.code,
    )
  ) {
    warnings.add(error.code as ResearcherWarning);
    return true;
  }
  return false;
}
/** Reuses the Paper normalizer and the bounded OpenAlex transport pattern without changing Radar. */
export function createOpenAlexResearcherProvider(
  options: ResearcherOptions = {},
  dependencies: { fetch?: ResearcherFetch } = {},
): ResearcherProvider {
  return createResearcherProvider(
    'live',
    createResearcherClient(options, dependencies),
  );
}
export function createResearcherProvider(
  mode: 'live' | 'offline',
  transport: Transport,
  fixture?: { id: string; recordedAt: string },
): ResearcherProvider {
  const observation = (): Observation => ({
    mode,
    recordedAt: fixture?.recordedAt ?? new Date().toISOString(),
    ...(fixture ? { fixtureId: fixture.id } : {}),
  });
  return {
    mode,
    async searchAuthors(context, rawInput) {
      checkResearcherContext(context);
      const input = validated(searchAuthorsSchema, rawInput);
      const start = context.budget.attempts.length;
      const researchers: Researcher[] = [];
      const evidence: Evidence[] = [];
      const warnings = new Set<ResearcherWarning>();
      const seen = new Set<string>();
      const cursors = new Set<string>();
      let cursor = '*',
        pages = 0;
      const retries = { remaining: 5 };
      try {
        while (researchers.length < input.limit) {
          checkResearcherContext(context);
          if (pages >= transport.maxPages) {
            warnings.add('PAGE_LIMIT');
            break;
          }
          if (cursors.has(cursor)) throw new ApplicationError('OUTPUT_INVALID');
          cursors.add(cursor);
          const url = new URL('https://api.openalex.org/works');
          url.searchParams.set('search', input.query.text);
          url.searchParams.set('per_page', String(input.limit));
          url.searchParams.set('cursor', cursor);
          url.searchParams.set('select', WORK_SELECT);
          const page = parsePage(await transport.json(context, url, retries));
          pages++;
          const observed = observation();
          for (const raw of page.results) {
            const normalized = normalizeWork(raw, observed);
            const work = object(raw);
            if (
              !normalized ||
              !Array.isArray(work?.authorships) ||
              work.authorships.length > 1000
            ) {
              warnings.add('INVALID_RECORDS');
              continue;
            }
            if (normalized.incomplete) warnings.add('INCOMPLETE_METADATA');
            for (const rawAuthorship of work.authorships) {
              const author = object(object(rawAuthorship)?.author);
              const source = sourceFor(
                normalized.paper.id,
                observed,
                'authorships',
              );
              const authorRecord = normalizeResearcher(
                author,
                observed,
                source,
              );
              if (!authorRecord) {
                warnings.add('INVALID_RECORDS');
                continue;
              }
              const previous =
                researchers.find(
                  (candidate) => candidate.id === authorRecord.researcher.id,
                ) ??
                context.budget
                  .discoveredAuthors()
                  .find(
                    (candidate) => candidate.id === authorRecord.researcher.id,
                  );
              if (
                previous &&
                previous.orcid &&
                authorRecord.researcher.orcid &&
                previous.orcid !== authorRecord.researcher.orcid
              ) {
                const conflict = evidenceFor(
                  {
                    previous: previous.orcid,
                    byline: authorRecord.researcher.orcid,
                  },
                  'Fetched bylines for one OpenAlex author ID report conflicting ORCIDs.',
                  source,
                  [previous.id],
                  [normalized.paper.id],
                  'identity_assessment',
                );
                evidence.push(conflict);
                previous.identity.status = 'conflicting';
                if (
                  !previous.identity.reasons.includes(
                    'conflicting_author_record',
                  )
                )
                  previous.identity.reasons.push('conflicting_author_record');
                previous.identity.evidenceIds = [
                  ...previous.identity.evidenceIds,
                  conflict.id,
                ].slice(-10);
                context.budget.updateDiscovered(previous);
              }
              if (seen.has(authorRecord.researcher.id)) continue;
              if (previous && previous.identity.status !== 'unverified')
                authorRecord.researcher.identity = structuredClone(
                  previous.identity,
                );
              seen.add(authorRecord.researcher.id);
              if (authorRecord.incomplete) warnings.add('INCOMPLETE_METADATA');
              const authorshipEvidence = evidenceFor(
                raw,
                `OpenAlex lists ${authorRecord.researcher.displayName.text} as an author of ${normalized.paper.title.text}.`,
                source,
                [authorRecord.researcher.id],
                [normalized.paper.id],
                'retrieved_claim',
                normalized.publicationDate,
              );
              authorRecord.evidence.push(authorshipEvidence);
              authorRecord.researcher.identity.evidenceIds.push(
                authorshipEvidence.id,
              );
              evidence.push(...authorRecord.evidence);
              researchers.push(authorRecord.researcher);
              if (researchers.length >= input.limit) break;
            }
            if (researchers.length >= input.limit) break;
          }
          if (!page.meta.next_cursor || page.results.length === 0) break;
          cursor = page.meta.next_cursor;
        }
      } catch (error) {
        if (!researchers.length || !recoverable(error, warnings)) throw error;
      }
      const allowed = context.budget.discover(researchers);
      const allCandidates = new Map(
        context.budget
          .discoveredAuthors()
          .map((researcher) => [researcher.id, researcher]),
      );
      for (const researcher of allowed)
        allCandidates.set(researcher.id, researcher);
      markSameNames([...allCandidates.values()], evidence);
      for (const candidate of allCandidates.values())
        context.budget.updateDiscovered(candidate);
      if (allowed.length < researchers.length) warnings.add('PAGE_LIMIT');
      return authorSearchResultSchema.parse({
        ...resultFields(
          context,
          start,
          mode,
          pages,
          warnings,
          evidence,
          allowed.flatMap(researcherReferences),
        ),
        researchers: allowed,
      });
    },
    async getAuthor(context, rawInput) {
      checkResearcherContext(context);
      const input = validated(getAuthorSchema, rawInput);
      context.budget.inspect(input.authorId);
      const previous = context.budget.discoveredAuthor(input.authorId);
      const start = context.budget.attempts.length;
      const url = new URL(
        `https://api.openalex.org/authors/${input.authorId.split('/').at(-1)!}`,
      );
      url.searchParams.set('select', 'id,display_name,orcid,affiliations');
      const normalized = normalizeResearcher(
        await transport.json(context, url, { remaining: 5 }),
        observation(),
      );
      if (!normalized || normalized.researcher.id !== input.authorId)
        throw new ApplicationError('OUTPUT_INVALID');
      const { researcher, evidence } = normalized;
      const warnings = new Set<ResearcherWarning>(
        normalized.incomplete ? ['INCOMPLETE_METADATA'] : [],
      );
      if (
        previous.identity.status === 'ambiguous' ||
        previous.identity.status === 'conflicting'
      ) {
        const assessment = evidenceFor(
          previous.identity,
          'Earlier fetched identity evidence remains unresolved; fetching this profile does not erase prior ambiguity or conflict.',
          researcher.sources[0]!,
          previous.identity.candidateIds ?? [researcher.id],
          [],
          'identity_assessment',
        );
        evidence.push(assessment);
        researcher.identity = {
          ...previous.identity,
          evidenceIds: [...researcher.identity.evidenceIds, assessment.id],
        };
      }
      if (
        previous.orcid &&
        researcher.orcid &&
        previous.orcid !== researcher.orcid
      ) {
        const assessment = evidenceFor(
          { discovered: previous.orcid, fetched: researcher.orcid },
          'The discovered byline and fetched author profile report conflicting ORCIDs.',
          researcher.sources[0]!,
          [researcher.id],
          [],
          'identity_assessment',
        );
        evidence.push(assessment);
        researcher.identity = {
          status: 'conflicting',
          reasons: ['conflicting_author_record'],
          evidenceIds: [...researcher.identity.evidenceIds, assessment.id],
        };
      }
      context.budget.remember(researcher);
      return authorResultSchema.parse({
        ...resultFields(
          context,
          start,
          mode,
          1,
          warnings,
          evidence,
          researcherReferences(researcher),
        ),
        researcher,
      });
    },
    async listAuthorWorks(context, rawInput) {
      checkResearcherContext(context);
      const input = validated(listAuthorWorksSchema, rawInput);
      if (
        input.asOf !== context.budget.asOf ||
        input.since < context.budget.since
      )
        throw new ApplicationError('INVALID_INPUT');
      const researcher = context.budget.inspectedAuthor(input.authorId);
      const start = context.budget.attempts.length;
      const works: z.infer<typeof authorWorksSchema>['works'] = [];
      const publicationDates: Record<string, string> = {};
      const evidence: Evidence[] = [];
      const warnings = new Set<ResearcherWarning>();
      const seenIds = new Set<string>(),
        seenDois = new Set<string>(),
        cursors = new Set<string>();
      const identity = structuredClone(researcher.identity);
      const expertise: Researcher['expertise'] = structuredClone(
        researcher.expertise,
      );
      let corroborated = false;
      let cursor = '*',
        pages = 0;
      const retries = { remaining: 5 };
      const conflict = (
        raw: unknown,
        reason:
          'author_work_mismatch' | 'orcid_mismatch_between_record_and_works',
        source: Evidence['source'],
        workId: string,
      ) => {
        warnings.add('INCOMPLETE_METADATA');
        if (identity.reasons.includes(reason)) {
          identity.status = 'conflicting';
          return;
        }
        const assessment = evidenceFor(
          raw,
          reason === 'author_work_mismatch'
            ? 'The fetched work does not list the requested OpenAlex author ID.'
            : 'The author profile and work byline report conflicting ORCIDs.',
          source,
          [input.authorId],
          [workId],
          'identity_assessment',
        );
        evidence.push(assessment);
        identity.status = 'conflicting';
        if (!identity.reasons.includes(reason)) identity.reasons.push(reason);
        identity.evidenceIds = [...identity.evidenceIds, assessment.id].slice(
          -10,
        );
        warnings.add('INCOMPLETE_METADATA');
      };
      try {
        while (works.length < input.limit) {
          checkResearcherContext(context);
          if (pages >= transport.maxPages) {
            warnings.add('PAGE_LIMIT');
            break;
          }
          if (cursors.has(cursor)) throw new ApplicationError('OUTPUT_INVALID');
          cursors.add(cursor);
          const url = new URL('https://api.openalex.org/works');
          url.searchParams.set(
            'filter',
            `author.id:${input.authorId},from_publication_date:${input.since},to_publication_date:${input.asOf}`,
          );
          url.searchParams.set('sort', 'publication_date:desc');
          url.searchParams.set('per_page', String(input.limit));
          url.searchParams.set('cursor', cursor);
          url.searchParams.set('select', WORK_SELECT);
          const page = parsePage(await transport.json(context, url, retries));
          pages++;
          const observed = observation();
          for (const raw of page.results) {
            const normalized = normalizeWork(raw, observed);
            const rawWork = object(raw);
            if (
              !normalized ||
              !Array.isArray(rawWork?.authorships) ||
              rawWork.authorships.length > 1000
            ) {
              warnings.add('INVALID_RECORDS');
              continue;
            }
            const { paper, publicationDate } = normalized;
            if (normalized.incomplete || !publicationDate)
              warnings.add('INCOMPLETE_METADATA');
            const source = sourceFor(paper.id, observed, 'authorships');
            const authorIds: string[] = [];
            const authorOrcids: Record<string, string> = {};
            let recordCorroborated = false;
            for (const byline of rawWork.authorships) {
              const author = object(object(byline)?.author);
              const id = canonicalAuthorId(author?.id);
              if (!id) {
                warnings.add('INCOMPLETE_METADATA');
                continue;
              }
              authorIds.push(id);
              const orcid = canonicalOrcid(author?.orcid);
              if (orcid) authorOrcids[id] = orcid;
              else if (author?.orcid != null)
                warnings.add('INCOMPLETE_METADATA');
              if (id === input.authorId && researcher.orcid && orcid) {
                if (orcid !== researcher.orcid)
                  conflict(
                    byline,
                    'orcid_mismatch_between_record_and_works',
                    source,
                    paper.id,
                  );
                else recordCorroborated = true;
              }
            }
            if (!authorIds.includes(input.authorId)) {
              conflict(
                rawWork.authorships,
                'author_work_mismatch',
                source,
                paper.id,
              );
              continue;
            }
            if (
              publicationDate &&
              (publicationDate < input.since || publicationDate > input.asOf)
            ) {
              warnings.add('INCOMPLETE_METADATA');
              continue;
            }
            if (
              !publicationDate &&
              paper.year !== undefined &&
              (paper.year < Number(input.since.slice(0, 4)) ||
                paper.year > Number(input.asOf.slice(0, 4)))
            ) {
              warnings.add('INCOMPLETE_METADATA');
              continue;
            }
            if (seenIds.has(paper.id) || (paper.doi && seenDois.has(paper.doi)))
              continue;
            if (!context.budget.admitWork(input.authorId, paper.id, paper.doi))
              continue;
            if (recordCorroborated) corroborated = true;
            seenIds.add(paper.id);
            if (paper.doi) seenDois.add(paper.doi);
            const authorshipEvidence = evidenceFor(
              raw,
              `OpenAlex lists ${researcher.displayName.text} as an author of ${paper.title.text}; source-reported authorship is not independent identity verification.`,
              source,
              [input.authorId],
              [paper.id],
              'retrieved_claim',
              publicationDate,
            );
            evidence.push(authorshipEvidence);
            // Expertise signals describe a fetched authored publication; counts/profile topic lists are unused.
            if (Array.isArray(rawWork.topics) && rawWork.topics.length <= 100) {
              for (const topic of rawWork.topics) {
                const name = text(object(topic)?.display_name, 100);
                if (
                  !name ||
                  expertise.some((signal) => signal.topic.text === name) ||
                  expertise.length >= 20
                )
                  continue;
                const topicEvidence = evidenceFor(
                  raw,
                  `OpenAlex assigns the topic ${name} to the fetched authored work ${paper.title.text}; this is a publication-topic signal, not verified personal expertise.`,
                  sourceFor(paper.id, observed, 'topics'),
                  [input.authorId],
                  [paper.id],
                  'retrieved_claim',
                  publicationDate,
                );
                evidence.push(topicEvidence);
                expertise.push({
                  topic: externalText(name, source.reference.slice(0, 256)),
                  evidenceIds: [authorshipEvidence.id, topicEvidence.id],
                });
              }
            }
            works.push({
              paper,
              authorIds: [...new Set(authorIds)],
              ...(publicationDate ? { publicationDate } : {}),
              ...(Object.keys(authorOrcids).length ? { authorOrcids } : {}),
            });
            if (publicationDate) publicationDates[paper.id] = publicationDate;
            if (works.length >= input.limit) break;
          }
          if (!page.meta.next_cursor || page.results.length === 0) break;
          cursor = page.meta.next_cursor;
        }
      } catch (error) {
        if (!works.length || !recoverable(error, warnings)) throw error;
      }
      if (corroborated && identity.status === 'unverified') {
        const assessment = evidenceFor(
          {
            authorId: input.authorId,
            orcid: researcher.orcid,
            workIds: works.map((work) => work.paper.id),
          },
          'Fetched author and work records corroborate this OpenAlex ID and ORCID within the same provider. Independent identity verification remains unavailable.',
          researcher.sources[0]!,
          [input.authorId],
          works.map((work) => work.paper.id),
          'identity_assessment',
        );
        evidence.push(assessment);
        identity.status = 'supported';
        identity.evidenceIds = [...identity.evidenceIds, assessment.id].slice(
          -10,
        );
      }
      context.budget.remember({ ...researcher, identity, expertise });
      return authorWorksSchema.parse({
        ...resultFields(
          context,
          start,
          mode,
          pages,
          warnings,
          evidence,
          researcherReferences({ identity, expertise, affiliations: [] }),
        ),
        authorId: input.authorId,
        works,
        publicationDates,
        identity,
        expertise,
      });
    },
  };
}
