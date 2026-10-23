import { z } from 'zod';
import { ApplicationError } from '../domain/errors.js';
import { sourceSchema } from '../domain/project-profile/contracts.js';
import type { Project } from '../domain/project-profile/contracts.js';
import { validated } from '../domain/project-profile/service.js';
import {
  paperSchema,
  retrievalStatusSchema,
  untrustedTextSchema,
  usageSchema,
} from '../workflows/contracts.js';
import { normalizeTerms } from '../workflows/research-radar/text.js';

export const RESEARCHER_LIMITS = {
  authors: 10,
  candidates: 3,
  works: 5,
  attempts: 10,
  requestTimeoutMs: 5000,
} as const;
export const authorIdSchema = z
  .string()
  .max(256)
  .regex(/^https:\/\/openalex\.org\/A[1-9][0-9]*$/);
export const evidenceIdSchema = z.string().regex(/^E-[a-f0-9]{64}$/);
export const orcidSchema = z.string().regex(/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/);
export const identityReasonSchema = z.enum([
  'same_display_name',
  'no_orcid',
  'no_affiliation',
  'orcid_mismatch_between_record_and_works',
  'author_work_mismatch',
  'conflicting_author_record',
]);
export const researcherSchema = z.strictObject({
  id: authorIdSchema,
  displayName: untrustedTextSchema,
  orcid: orcidSchema.optional(),
  sources: z.array(sourceSchema).min(1).max(20),
  identity: z.strictObject({
    status: z.enum(['unverified', 'supported', 'ambiguous', 'conflicting']),
    candidateIds: z.array(authorIdSchema).max(10).optional(),
    reasons: z.array(identityReasonSchema).max(6),
    evidenceIds: z.array(evidenceIdSchema).max(10),
  }),
  affiliations: z
    .array(
      z.strictObject({
        name: untrustedTextSchema,
        institutionId: z.string().max(256).optional(),
        years: z.array(z.number().int().min(1).max(9999)).max(100),
        observedOn: z.iso.date(),
        evidenceId: evidenceIdSchema,
      }),
    )
    .max(10),
  expertise: z
    .array(
      z.strictObject({
        topic: untrustedTextSchema,
        evidenceIds: z.array(evidenceIdSchema).min(1).max(10),
      }),
    )
    .max(20),
});
export const evidenceSchema = z.strictObject({
  id: evidenceIdSchema,
  kind: z.enum(['retrieved_claim', 'identity_assessment', 'inferred_fit']),
  claim: untrustedTextSchema,
  authorIds: z.array(authorIdSchema).max(20),
  workIds: z.array(z.string().min(1).max(256)).max(20),
  source: sourceSchema,
  observedAt: z.iso.datetime(),
  sourceDate: z.iso.date().optional(),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
});
export const attemptsSchema = z.strictObject({
  http: z.number().int().min(0).max(10),
  networkRequests: z.number().int().min(0).max(10),
  retries: z.number().int().min(0).max(5),
  pages: z.number().int().min(0).max(10),
});
const resultFields = {
  mode: z.enum(['offline', 'live']),
  evidence: z.array(evidenceSchema).max(100),
  retrieval: retrievalStatusSchema,
  attempts: attemptsSchema,
  usage: usageSchema,
};
export const authorSearchResultSchema = z.strictObject({
  ...resultFields,
  researchers: z.array(researcherSchema).max(10),
});
export const authorResultSchema = z.strictObject({
  ...resultFields,
  researcher: researcherSchema,
});
export const authorWorksSchema = z.strictObject({
  ...resultFields,
  authorId: authorIdSchema,
  works: z
    .array(
      z.strictObject({
        paper: paperSchema,
        authorIds: z.array(authorIdSchema).min(1).max(1000),
        publicationDate: z.iso.date().optional(),
        authorOrcids: z.record(authorIdSchema, orcidSchema).optional(),
      }),
    )
    .max(5),
  publicationDates: z.record(z.string(), z.iso.date()),
  /** Assessments are explicit; retrieved works never silently verify an identity. */
  identity: researcherSchema.shape.identity,
  expertise: researcherSchema.shape.expertise,
});
export type Researcher = z.infer<typeof researcherSchema>;
export type Evidence = z.infer<typeof evidenceSchema>;
export type AuthorSearchResult = z.infer<typeof authorSearchResultSchema>;
export type AuthorResult = z.infer<typeof authorResultSchema>;
export type AuthorWorks = z.infer<typeof authorWorksSchema>;
export type ResearcherWarning = z.infer<
  typeof retrievalStatusSchema
>['warnings'][number];

const selectionSchema = z
  .strictObject({
    keywordIndexes: z.array(z.number().int().min(0).max(49)).max(50),
    methodIndexes: z.array(z.number().int().min(0).max(19)).max(20),
  })
  .refine(
    (value) => value.keywordIndexes.length + value.methodIndexes.length > 0,
  );
const publicQueries = new WeakSet<object>();
export type ResearcherQuery = Readonly<{ text: string }>;
/** Called by core only after loading the owned profile; model actions supply indexes, never text. */
export function buildResearcherQuery(
  project: Pick<Project, 'keywords' | 'methods'>,
  rawSelection: z.input<typeof selectionSchema>,
): ResearcherQuery {
  const selection = validated(selectionSchema, rawSelection);
  const selected: string[] = [];
  for (const [field, indexes] of [
    ['keywords', selection.keywordIndexes],
    ['methods', selection.methodIndexes],
  ] as const) {
    for (const index of indexes) {
      const fact = project[field][index];
      if (!fact || typeof fact.text !== 'string' || fact.text.length > 4000)
        throw new ApplicationError('INVALID_INPUT');
      selected.push(fact.text);
    }
  }
  let text = '';
  for (const term of normalizeTerms(selected.join(' '))) {
    const next = text ? `${text} ${term}` : term;
    if (next.length > 200) break;
    text = next;
  }
  if (!text) throw new ApplicationError('INVALID_INPUT');
  const query = Object.freeze({ text });
  publicQueries.add(query);
  return query;
}
export const searchAuthorsSchema = z.strictObject({
  query: z.custom<ResearcherQuery>(
    (value) =>
      typeof value === 'object' && value !== null && publicQueries.has(value),
  ),
  limit: z.number().int().min(1).max(10).default(10),
});
export const getAuthorSchema = z.strictObject({ authorId: authorIdSchema });
export const listAuthorWorksSchema = getAuthorSchema
  .extend({
    since: z.iso.date(),
    asOf: z.iso.date(),
    limit: z.number().int().min(1).max(5).default(5),
  })
  .refine(
    (value) =>
      value.since <= value.asOf &&
      Date.parse(value.asOf) - Date.parse(value.since) <= 366 * 10 * 86400000,
  );

export class ResearcherBudgetError extends Error {
  readonly code = 'BUDGET_EXHAUSTED' as const;
  constructor() {
    super('BUDGET_EXHAUSTED');
    this.name = 'ResearcherBudgetError';
  }
}
export type ResearcherAttempt = {
  network: boolean;
  retry: number;
  purpose: 'request' | 'page' | 'retry';
  timeoutMs: number;
  outcome: 'pending' | 'success' | 'failed' | 'cancelled';
  durationMs: number;
  costUsd?: number;
};
/** Structurally compatible with Scout's central HttpGate; no workflow dependency. */
export type ResearcherHttpTicket = {
  readonly id: number;
  readonly purpose: 'request' | 'page' | 'retry';
  readonly timeoutMs: number;
};
export interface ResearcherHttpGate {
  reserve(
    purpose: ResearcherHttpTicket['purpose'],
  ): ResearcherHttpTicket | null;
  settle(
    ticket: ResearcherHttpTicket,
    settlement: {
      outcome: 'success' | 'failure' | 'cancelled';
      billedMicroUsd?: number;
    },
  ): void;
  remaining(): number;
}
function yearsBefore(date: string, years: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  const year = value.getUTCFullYear() - years;
  const day = Math.min(
    value.getUTCDate(),
    new Date(Date.UTC(year, value.getUTCMonth() + 1, 0)).getUTCDate(),
  );
  return new Date(Date.UTC(year, value.getUTCMonth(), day))
    .toISOString()
    .slice(0, 10);
}
/** One instance per run, shared by every call/page/retry. Reservations are never refunded. */
export class ResearcherBudget {
  private readonly records: ResearcherAttempt[] = [];
  private readonly tickets = new Map<ResearcherAttempt, ResearcherHttpTicket>();
  private readonly discovered = new Map<string, Researcher>();
  private readonly inspected = new Map<string, Researcher | undefined>();
  private readonly workIds = new Map<string, Set<string>>();
  private readonly workDois = new Map<string, Set<string>>();
  private readonly evidence = new Map<string, Evidence>();
  readonly limit: number;
  readonly asOf: string;
  readonly since: string;
  constructor(
    limit = 10,
    private readonly options: {
      gate?: ResearcherHttpGate;
      asOf?: string;
      since?: string;
    } = {},
  ) {
    this.limit = validated(z.number().int().min(0).max(10), limit);
    this.asOf = validated(
      z.iso.date(),
      options.asOf ?? new Date().toISOString().slice(0, 10),
    );
    this.since = validated(
      z.iso.date(),
      options.since ?? yearsBefore(this.asOf, 5),
    );
    if (
      this.asOf > new Date().toISOString().slice(0, 10) ||
      this.since > this.asOf ||
      this.since < yearsBefore(this.asOf, 10)
    )
      throw new ApplicationError('INVALID_INPUT');
  }
  get attempts(): readonly ResearcherAttempt[] {
    return structuredClone(this.records);
  }
  get remaining(): number {
    return this.limit - this.records.length;
  }
  recordEvidence(evidence: Evidence[]): void {
    for (const item of evidence)
      this.evidence.set(item.id, structuredClone(item));
  }
  resolveEvidence(ids: string[]): Evidence[] {
    return [...new Set(ids)].map((id) => {
      const item = this.evidence.get(id);
      if (!item) throw new ApplicationError('OUTPUT_INVALID');
      return structuredClone(item);
    });
  }
  reserve(
    network: boolean,
    retry: number,
    purpose: ResearcherHttpTicket['purpose'] = 'request',
    timeoutMs = 5000,
  ): ResearcherAttempt {
    if (!this.remaining) throw new ResearcherBudgetError();
    const effectivePurpose = retry > 0 ? 'retry' : purpose;
    const gate = this.options.gate;
    const ticket = gate?.reserve(effectivePurpose);
    if (gate && !ticket) throw new ResearcherBudgetError();
    const attempt: ResearcherAttempt = {
      network,
      retry,
      purpose: effectivePurpose,
      timeoutMs: Math.min(5000, timeoutMs, ticket?.timeoutMs ?? 5000),
      outcome: 'pending',
      durationMs: 0,
    };
    this.records.push(attempt);
    if (ticket) this.tickets.set(attempt, ticket);
    return attempt;
  }
  settle(attempt: ResearcherAttempt): void {
    const ticket = this.tickets.get(attempt);
    if (!ticket) return;
    this.tickets.delete(attempt);
    const cost =
      attempt.costUsd === undefined
        ? undefined
        : Math.ceil(attempt.costUsd * 1_000_000);
    this.options.gate!.settle(ticket, {
      outcome:
        attempt.outcome === 'success'
          ? 'success'
          : attempt.outcome === 'cancelled'
            ? 'cancelled'
            : 'failure',
      ...(cost !== undefined && Number.isSafeInteger(cost)
        ? { billedMicroUsd: cost }
        : {}),
    });
  }
  discover(researchers: Researcher[]): Researcher[] {
    return researchers.filter((researcher) => {
      if (this.discovered.has(researcher.id)) return true;
      if (this.discovered.size >= 10) return false;
      this.discovered.set(researcher.id, structuredClone(researcher));
      return true;
    });
  }
  requireDiscovered(id: string): void {
    if (!this.discovered.has(id)) throw new ApplicationError('INVALID_INPUT');
  }
  discoveredAuthor(id: string): Researcher {
    this.requireDiscovered(id);
    return structuredClone(this.discovered.get(id)!);
  }
  discoveredAuthors(): Researcher[] {
    return structuredClone([...this.discovered.values()]);
  }
  updateDiscovered(researcher: Researcher): void {
    const previous = this.discovered.get(researcher.id);
    if (!previous) return;
    const inspected = this.inspected.get(researcher.id);
    const priority = {
      unverified: 0,
      supported: 1,
      ambiguous: 2,
      conflicting: 3,
    } as const;
    const merge = (
      left: Researcher['identity'],
      right: Researcher['identity'],
    ): Researcher['identity'] => {
      const [stronger, other] =
        priority[left.status] > priority[right.status]
          ? [left, right]
          : [right, left];
      const candidateIds = [
        ...new Set([
          ...(stronger.candidateIds ?? []),
          ...(other.candidateIds ?? []),
        ]),
      ].slice(0, 10);
      return {
        status: stronger.status,
        reasons: [...new Set([...stronger.reasons, ...other.reasons])],
        evidenceIds: [
          ...new Set([...stronger.evidenceIds, ...other.evidenceIds]),
        ].slice(0, 10),
        ...(candidateIds.length ? { candidateIds } : {}),
      };
    };
    const identity = merge(
      inspected?.identity ?? previous.identity,
      merge(previous.identity, researcher.identity),
    );
    researcher.identity = structuredClone(identity);
    this.discovered.set(
      researcher.id,
      structuredClone({ ...(inspected ?? researcher), identity }),
    );
    // Discovery adds identity evidence, but must not replace fetched profile fields.
    if (inspected)
      this.inspected.set(
        researcher.id,
        structuredClone({ ...inspected, identity }),
      );
  }
  inspect(id: string): void {
    this.requireDiscovered(id);
    if (!this.inspected.has(id) && this.inspected.size >= 3)
      throw new ResearcherBudgetError();
    // Reserve candidate slots before dispatch, including failed inspections.
    if (!this.inspected.has(id)) this.inspected.set(id, undefined);
  }
  remember(researcher: Researcher): void {
    this.inspected.set(researcher.id, structuredClone(researcher));
    this.updateDiscovered(researcher);
  }
  inspectedAuthor(id: string): Researcher {
    const researcher = this.inspected.get(id);
    if (!researcher) throw new ApplicationError('INVALID_INPUT');
    return structuredClone(researcher);
  }
  admitWork(authorId: string, workId: string, doi?: string): boolean {
    const ids = this.workIds.get(authorId) ?? new Set<string>();
    const dois = this.workDois.get(authorId) ?? new Set<string>();
    if (ids.has(workId) || (doi && dois.has(doi))) return false;
    if (ids.size >= 5) throw new ResearcherBudgetError();
    ids.add(workId);
    if (doi) dois.add(doi);
    this.workIds.set(authorId, ids);
    this.workDois.set(authorId, dois);
    return true;
  }
}
export type ResearcherContext = {
  signal: AbortSignal;
  deadlineAt: number;
  budget: ResearcherBudget;
};
export interface ResearcherProvider {
  readonly mode: 'live' | 'offline';
  searchAuthors(
    context: ResearcherContext,
    input: z.input<typeof searchAuthorsSchema>,
  ): Promise<AuthorSearchResult>;
  getAuthor(
    context: ResearcherContext,
    input: z.input<typeof getAuthorSchema>,
  ): Promise<AuthorResult>;
  listAuthorWorks(
    context: ResearcherContext,
    input: z.input<typeof listAuthorWorksSchema>,
  ): Promise<AuthorWorks>;
}
