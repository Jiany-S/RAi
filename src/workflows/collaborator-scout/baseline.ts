/**
 * LOCAL deterministic Scout baseline for issue #24 (SC8): `scout-deterministic@1`.
 *
 * A fixed investigation on the same inputs, tools, evidence store and budgets the adaptive Scout
 * gets: one search using every project keyword and method, then author detail and one page of works
 * for the first three discovered authors in provider order, then the shared ranking in `decide.ts`.
 * It makes no model calls, takes time only from the injected clock inside the ledger, and checks the
 * abort signal between every step. It is a comparator, not an "agentic" strategy.
 */
import {
  ResearcherBudgetError,
  type ResearcherProvider,
} from '../../connectors/researchers.js';
import { createResearcherScoutTools, mergeResearcher } from './provider.js';
import { searchResult, detailResult, worksResult } from './results.js';
import { withRunDeadline, raceSignal, abortError } from './runtime.js';
import { ApplicationError } from '../../domain/errors.js';
import type { Project } from '../../domain/project-profile/contracts.js';
import type { UserContactFact } from './assess.js';
import {
  terminalFor,
  type BudgetLedger,
  type UsageSnapshot,
} from './budget.js';
import {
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
import { buildInspectedCandidate } from './candidate.js';
import { workWindow } from './dates.js';
import { decide, type InspectedCandidate } from './decide.js';
import { createEvidenceStore } from './evidence.js';
import { buildAuthorQuery } from './query.js';
import { AttemptRefused, boundScoutTools, type ScoutTools } from './tools.js';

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
  readonly providerCalls?: ScoutTools['providerCalls'];
}

export interface BaselineInput {
  readonly project: Project;
  readonly tools?: ScoutTools;
  readonly provider?: ResearcherProvider;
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
  return raceSignal(promise, signal);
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
    (signal.aborted && abortError(signal).code === 'OPERATION_TIMEOUT') ||
    (error instanceof ApplicationError && error.code === 'OPERATION_TIMEOUT')
  )
    return {
      kind: 'terminal',
      status: 'timed_out',
      stopReason: 'timed_out',
      errorCode: 'OPERATION_TIMEOUT',
    };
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
  if (
    error instanceof AttemptRefused ||
    error instanceof ResearcherBudgetError ||
    refusal
  ) {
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
  if (error instanceof ApplicationError && error.code === 'OUTPUT_INVALID')
    return {
      kind: 'terminal',
      status: 'failed',
      stopReason: 'tool_failure',
      errorCode: 'OUTPUT_INVALID',
    };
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
  return withRunDeadline(input.signal, input.ledger, async (signal) => {
    try {
      const outcome = await runFixedInvestigation({ ...input, signal });
      input.ledger.finalizePending(
        outcome.status === 'cancelled' ? 'cancelled' : 'failure',
      );
      return { ...outcome, usage: input.ledger.snapshot() };
    } catch (error) {
      const failure = classifyFailure(error, input.ledger, signal);
      input.ledger.finalizePending(signal.aborted ? 'cancelled' : 'failure');
      return {
        strategy: DETERMINISTIC_STRATEGY,
        status: failure.kind === 'terminal' ? failure.status : 'failed',
        stopReason:
          failure.kind === 'terminal' ? failure.stopReason : 'tool_failure',
        errorCode:
          failure.kind === 'terminal' ? failure.errorCode : failure.code,
        recommendations: [],
        considered: [],
        evidence: [],
        warnings: [],
        usage: input.ledger.snapshot(),
      };
    }
  });
}

/** Fixed retrieval and guarded ranking, without sealing the ledger. Evaluation's single-pass
 * comparator adds one model selection on this same ledger, then seals it. Callers enforce deadline. */
export async function runFixedInvestigation(
  input: BaselineInput,
): Promise<ScoutRunResult> {
  const { project, ledger, signal } = input;
  if (Boolean(input.tools) === Boolean(input.provider))
    throw new ApplicationError('INVALID_INPUT');
  const tools = boundScoutTools(
    input.tools ??
      createResearcherScoutTools({
        provider: input.provider!,
        project,
        ledger,
        asOf: input.asOf,
        since: workWindow(input.asOf).start,
        signal,
      }),
    ledger,
  );
  const warnings = new Set<string>();
  let incomplete = false;
  const store = createEvidenceStore();
  const window = workWindow(input.asOf);
  const discovered: Researcher[] = [];
  const inspected: InspectedCandidate[] = [];
  const considered: ConsideredCandidate[] = [];
  const contact = input.userContactFacts ?? [];
  const toolContext = { signal };
  const gate = ledger.httpGate();

  const buildCandidate = (
    researcher: Researcher,
    works: AuthorWorks | undefined,
    isIncomplete: boolean,
    toolFailed: boolean,
  ): InspectedCandidate =>
    buildInspectedCandidate({
      project,
      researcher,
      works,
      others: discovered,
      store,
      window,
      contact,
      observedAt: input.observedAt,
      incomplete: isIncomplete,
      toolFailed,
    });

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
    warnings: [...new Set([...warnings, ...(extra.warnings ?? [])])],
    usage: ledger.snapshot(),
    ...(tools.providerCalls
      ? { providerCalls: structuredClone(tools.providerCalls) }
      : {}),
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
    return failed(
      classifyFailure(abortError(signal), ledger, signal) as StepFailure & {
        kind: 'terminal';
      },
    );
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
        keywordIndexes: project.keywords.map((_, i) => i),
        methodIndexes: project.methods.map((_, i) => i),
      }),
      signal,
    );
    const checked = searchResult(found, store);
    incomplete ||= checked.retrieval.status === 'partial';
    checked.retrieval.warnings.forEach((warning) => warnings.add(warning));
    discovered.push(...checked.authors);
    discovered.splice(ledger.admitAuthors(discovered.length));
  } catch (error) {
    const failure = classifyFailure(error, ledger, signal);
    return failure.kind === 'terminal'
      ? failed(failure)
      : finish('failed', 'tool_failure', { errorCode: failure.code });
  }

  // 2. Fixed investigation: author detail and one page of works for the first three authors.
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
      const parsed = detailResult(detail, candidate.id, store);
      researcher = mergeResearcher(candidate, parsed.author);
      incomplete ||= parsed.retrieval.status === 'partial';
      parsed.retrieval.warnings.forEach((warning) => warnings.add(warning));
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
      const checked = worksResult(result, researcher, store);
      works = checked.works;
      researcher = checked.researcher;
      checked.works.retrieval.warnings.forEach((warning) =>
        warnings.add(warning),
      );
      if (
        works.works.length &&
        !ledger.reserveWorks(candidate.id, works.works.length).ok
      )
        throw new AttemptRefused();
    } catch (error) {
      const failure = classifyFailure(error, ledger, signal);
      if (failure.kind === 'terminal') {
        inspected.push(buildCandidate(researcher, works, true, true));
        return failed(failure);
      }
      if (failure.code === 'OUTPUT_INVALID')
        return finish('failed', 'tool_failure', {
          errorCode: 'OUTPUT_INVALID',
        });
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
