/**
 * LOCAL deterministic Scout baseline for issue #24 (SC8): `scout-deterministic@1`.
 *
 * A fixed investigation on the same inputs, tools, evidence store and budgets the adaptive Scout
 * gets: one search using every project keyword and method, then author detail and one page of works
 * for the first three discovered authors in provider order, then the shared ranking in `decide.ts`.
 * It makes no model calls, takes time only from the injected clock inside the ledger, and checks the
 * abort signal between every step. It is a comparator, not an "agentic" strategy.
 */
import { ApplicationError } from '../../domain/errors.js';
import type { Project } from '../../domain/project-profile/contracts.js';
import {
  assessFit,
  assessIdentity,
  assessStaleness,
  resolvePriorContact,
  type UserContactFact,
} from './assess.js';
import {
  terminalFor,
  type BudgetLedger,
  type UsageSnapshot,
} from './budget.js';
import {
  authorWorksSchema,
  researcherSchema,
  type AbstainReason,
  type AuthorWorks,
  type ConsideredCandidate,
  type EscalateReason,
  type Evidence,
  type Recommendation,
  type Researcher,
  type RunStatus,
  type StopReason,
} from './contracts.js';
import { workWindow } from './dates.js';
import { decide, type InspectedCandidate } from './decide.js';
import { createEvidenceStore } from './evidence.js';
import { buildAuthorQuery } from './query.js';
import { AttemptRefused, type ScoutTools } from './tools.js';

export const DETERMINISTIC_STRATEGY = {
  id: 'scout-deterministic',
  version: '1',
} as const;

export interface ScoutRunResult {
  readonly strategy: { readonly id: string; readonly version: string };
  /** A persisted terminal state: one of the four returned states or a failure state. */
  readonly status: Exclude<RunStatus, 'running'>;
  readonly stopReason: StopReason;
  readonly reason?: AbstainReason | EscalateReason;
  /** Typed error for failure states; budget exhaustion is `BUDGET_EXHAUSTED`. */
  readonly errorCode?: string;
  /** Empty for every failure state: investigated candidates stay in `considered` for audit only. */
  readonly recommendations: readonly Recommendation[];
  readonly considered: readonly ConsideredCandidate[];
  readonly evidence: readonly Evidence[];
  readonly warnings: readonly string[];
  readonly usage: UsageSnapshot;
}

export interface BaselineInput {
  readonly project: Project;
  readonly tools: ScoutTools;
  readonly ledger: BudgetLedger;
  /** Frozen run date (UTC run start or fixture date) as YYYY-MM-DD, and its ISO timestamp. */
  readonly asOf: string;
  readonly observedAt: string;
  readonly signal: AbortSignal;
  readonly limit?: number;
  readonly userContactFacts?: readonly UserContactFact[];
}

/** Resolves when the promise settles, or rejects as soon as the signal aborts (even if the tool ignores it). */
export function raceAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  if (signal.aborted)
    return Promise.reject(new ApplicationError('OPERATION_CANCELLED'));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new ApplicationError('OPERATION_CANCELLED'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

type StepFailure =
  | {
      kind: 'terminal';
      status: Exclude<RunStatus, 'running'>;
      stopReason: StopReason;
      errorCode: string;
    }
  | { kind: 'tool'; code: string };

/** Maps a thrown error to either a run-ending condition or a recoverable tool failure. */
export function classifyFailure(
  error: unknown,
  ledger: BudgetLedger,
  signal: AbortSignal,
): StepFailure {
  if (
    signal.aborted ||
    (error instanceof ApplicationError && error.code === 'OPERATION_CANCELLED')
  )
    return {
      kind: 'terminal',
      status: 'cancelled',
      stopReason: 'cancelled',
      errorCode: 'OPERATION_CANCELLED',
    };
  const refusal = ledger.snapshot().firstRefusal;
  if (error instanceof AttemptRefused || refusal) {
    const status = terminalFor(refusal ?? 'HTTP_ATTEMPTS');
    return {
      kind: 'terminal',
      status,
      stopReason:
        status === 'timed_out'
          ? 'timed_out'
          : status === 'failed'
            ? 'tool_failure'
            : 'budget_exhausted',
      errorCode:
        status === 'timed_out'
          ? 'OPERATION_TIMEOUT'
          : status === 'failed'
            ? 'PROVIDER_UNAVAILABLE'
            : 'BUDGET_EXHAUSTED',
    };
  }
  if (error instanceof ApplicationError && error.code === 'OPERATION_TIMEOUT')
    return {
      kind: 'terminal',
      status: 'timed_out',
      stopReason: 'timed_out',
      errorCode: 'OPERATION_TIMEOUT',
    };
  return {
    kind: 'tool',
    code:
      error instanceof ApplicationError ? error.code : 'PROVIDER_UNAVAILABLE',
  };
}

export function runDeterministicBaseline(
  input: BaselineInput,
): Promise<ScoutRunResult> {
  return runBaseline(input);
}

async function runBaseline(input: BaselineInput): Promise<ScoutRunResult> {
  const { project, tools, ledger, signal } = input;
  const store = createEvidenceStore();
  const window = workWindow(input.asOf);
  const discovered: Researcher[] = [];
  const inspected: InspectedCandidate[] = [];
  const considered: ConsideredCandidate[] = [];
  const contact = input.userContactFacts ?? [];
  const toolContext = { signal };
  const gate = ledger.httpGate();

  const finish = (
    status: Exclude<RunStatus, 'running'>,
    stopReason: StopReason,
    extra: {
      reason?: AbstainReason | EscalateReason;
      errorCode?: string;
      recommendations?: Recommendation[];
      considered?: ConsideredCandidate[];
      warnings?: string[];
    } = {},
  ): ScoutRunResult => ({
    strategy: DETERMINISTIC_STRATEGY,
    status,
    stopReason,
    ...(extra.reason ? { reason: extra.reason } : {}),
    ...(extra.errorCode ? { errorCode: extra.errorCode } : {}),
    // A failed, cancelled or exhausted run never returns candidates as a fresh successful result.
    recommendations:
      status === 'completed' || status === 'partial'
        ? (extra.recommendations ?? [])
        : [],
    considered: extra.considered ?? considered,
    evidence: store.list(),
    warnings: extra.warnings ?? [],
    usage: ledger.snapshot(),
  });
  const failed = (failure: StepFailure & { kind: 'terminal' }) =>
    finish(failure.status, failure.stopReason, {
      errorCode: failure.errorCode,
      considered: auditList(),
    });
  const auditList = (): ConsideredCandidate[] => [
    ...discovered
      .filter((r) => !inspected.some((c) => c.researcher.id === r.id))
      .map((r) => ({
        researcherId: r.id,
        inspected: false,
        identity: r.identity.status,
        priorContact: 'unknown' as const,
        reason: 'not_inspected' as const,
      })),
    ...inspected.map((c) => ({
      researcherId: c.researcher.id,
      inspected: true,
      identity: c.identity.status,
      priorContact: c.prior.value,
    })),
  ];

  try {
    signal.throwIfAborted();
  } catch {
    return finish('cancelled', 'cancelled', {
      errorCode: 'OPERATION_CANCELLED',
    });
  }

  // 1. One search using every keyword and method (the query builder bounds and normalizes it).
  const query = buildAuthorQuery(project, {
    keywordIndexes: project.keywords.map((_, i) => i),
    methodIndexes: project.methods.map((_, i) => i),
  });
  if (!query.ok)
    return finish('failed', 'tool_failure', { errorCode: 'INVALID_INPUT' });
  try {
    const found = await raceAbort(
      tools.searchAuthors(toolContext, {
        query: query.query,
        limit: ledger.limits.returnedAuthors,
        gate,
      }),
      signal,
    );
    const seen = new Set<string>();
    for (const raw of found.authors) {
      const parsed = researcherSchema.safeParse(raw);
      if (!parsed.success || seen.has(parsed.data.id)) continue;
      seen.add(parsed.data.id);
      discovered.push(parsed.data);
    }
    discovered.splice(ledger.admitAuthors(discovered.length));
  } catch (error) {
    const failure = classifyFailure(error, ledger, signal);
    return failure.kind === 'terminal'
      ? failed(failure)
      : finish('failed', 'tool_failure', { errorCode: failure.code });
  }

  // 2. Fixed investigation: author detail and one page of works for the first three authors.
  let incomplete = false;
  for (const candidate of discovered.slice(
    0,
    ledger.limits.inspectedCandidates,
  )) {
    if (!ledger.reserveInspection(candidate.id).ok) break;
    let researcher: Researcher = candidate;
    let works: AuthorWorks | undefined;
    let toolFailed = false;
    try {
      signal.throwIfAborted();
      const detail = await raceAbort(
        tools.getAuthor(toolContext, { authorId: candidate.id, gate }),
        signal,
      );
      const parsed = researcherSchema.safeParse(detail.author);
      if (parsed.success && parsed.data.id === candidate.id)
        researcher = parsed.data;
      else throw new ApplicationError('OUTPUT_INVALID');
      signal.throwIfAborted();
      const result = await raceAbort(
        tools.listAuthorWorks(toolContext, {
          authorId: candidate.id,
          since: window.start,
          limit: ledger.limits.worksPerCandidate,
          gate,
        }),
        signal,
      );
      const checked = authorWorksSchema.safeParse(result);
      if (!checked.success || checked.data.authorId !== candidate.id)
        throw new ApplicationError('OUTPUT_INVALID');
      works = checked.data;
      if (!ledger.reserveWorks(candidate.id, works.works.length).ok)
        works = {
          ...works,
          works: works.works.slice(0, ledger.limits.worksPerCandidate),
        };
    } catch (error) {
      const failure = classifyFailure(error, ledger, signal);
      if (failure.kind === 'terminal') {
        inspected.push(buildCandidate(researcher, works, true, true));
        return failed(failure);
      }
      toolFailed = true;
    }
    if (works?.retrieval.status === 'partial') incomplete = true;
    if (toolFailed) incomplete = true;
    inspected.push(
      buildCandidate(
        researcher,
        works,
        toolFailed || works?.retrieval.status === 'partial',
        toolFailed,
      ),
    );
  }

  function buildCandidate(
    researcher: Researcher,
    works: AuthorWorks | undefined,
    isIncomplete: boolean,
    toolFailed: boolean,
  ): InspectedCandidate {
    const identity = assessIdentity({ researcher, works, others: discovered });
    const owned = (works?.works ?? []).filter((w) =>
      w.authorIds.includes(researcher.id),
    );
    const workEvidence = owned.map((w) =>
      store.add({
        kind: 'retrieved_claim',
        claim: `Work ${w.paper.id} is listed with authorship ${w.authorIds.join(', ')}.`,
        authorIds: w.authorIds,
        workIds: [w.paper.id],
        source: w.paper.sources[0]!,
        observedAt: input.observedAt,
        ...(w.publicationDate ? { sourceDate: w.publicationDate } : {}),
      }),
    );
    for (const a of researcher.affiliations)
      store.add({
        kind: 'retrieved_claim',
        claim: `${researcher.displayName.text} was recorded at ${a.name.text} on ${a.observedOn}.`,
        authorIds: [researcher.id],
        source: researcher.sources[0]!,
        observedAt: input.observedAt,
        sourceDate: a.observedOn,
        subject: {
          key: `affiliation:${researcher.id}:${a.observedOn.slice(0, 7)}`,
          value: a.name.text,
        },
      });
    const base = workEvidence.map((e) => e.id);
    const identityEvidence = store.add({
      kind: 'identity_assessment',
      claim: `Identity ${identity.status} for ${researcher.id}: ${identity.reasons.join(', ') || 'no flags'}.`,
      authorIds: [researcher.id],
      source: researcher.sources[0]!,
      observedAt: input.observedAt,
      derivedFrom: base,
    });
    const fit = assessFit({ project, works: owned });
    const fitEvidence =
      base.length > 0 && fit.class !== 'unsupported'
        ? store.add({
            kind: 'inferred_fit',
            claim: `Fit ${fit.class} for ${researcher.id}: topic ${fit.matchedTopicTerms.join(' ') || '-'}; capability ${fit.matchedCapabilityTerms.join(' ') || '-'}.`,
            authorIds: [researcher.id],
            source: researcher.sources[0]!,
            observedAt: input.observedAt,
            derivedFrom: base,
          })
        : undefined;
    const contradicted = store
      .contradictions()
      .some((group) =>
        group.evidenceIds.some((id) => store.concerns(id, researcher.id)),
      );
    return {
      researcher,
      identity,
      fit,
      staleness: assessStaleness({
        affiliations: researcher.affiliations,
        works: owned.map((w) =>
          w.publicationDate ? { publicationDate: w.publicationDate } : {},
        ),
        window,
      }),
      prior: resolvePriorContact(contact, researcher),
      incomplete: isIncomplete,
      toolFailed,
      identityEvidenceId: identityEvidence.id,
      ...(fitEvidence ? { fitEvidenceId: fitEvidence.id } : {}),
      workEvidenceIds: base,
      contradicted,
    };
  }

  // 3. Rank and choose the terminal outcome with the shared logic.
  const decision = decide({
    project,
    discovered,
    inspected,
    limit: ledger.recommendationLimit(input.limit),
    retrievalIncomplete: incomplete,
  });
  const v = decision.verdict;
  if (v.kind === 'recommend')
    return finish(v.partial ? 'partial' : 'completed', 'adequate_support', {
      recommendations: v.recommendations,
      considered: decision.considered,
      warnings: decision.warnings,
    });
  return finish(
    v.kind === 'abstain' ? 'abstained' : 'escalated',
    v.stopReason,
    {
      reason: v.reason,
      considered: decision.considered,
      warnings: decision.warnings,
    },
  );
}
