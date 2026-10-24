/**
 * LOCAL adaptive Scout loop for issue #24 (SC11). Transport-independent: it does not touch
 * `WorkflowBindings`, the platform or composition (REST/MCP binding is #25).
 *
 * Each step: observe -> model decides -> strict parse -> server-side checks -> budget reservation ->
 * dispatch one tool -> record a safe step. The model can only pick from a closed action set, refer to
 * things already in the run, and narrow what the shared rules allow; it cannot widen limits, name an
 * arbitrary query, return an uninspected author, or bypass identity, fit or contact checks. Every
 * run ends in exactly one terminal state. Budget exhaustion, cancellation and timeouts are typed
 * failures that return no recommendations.
 */
import type { ResearcherProvider } from '../../connectors/researchers.js';
import { createResearcherScoutTools, mergeResearcher } from './provider.js';
import {
  searchResult,
  detailResult,
  worksResult,
  mergeWorks,
} from './results.js';
import { withRunDeadline, abortError } from './runtime.js';
import { ApplicationError } from '../../domain/errors.js';
import type { Project } from '../../domain/project-profile/contracts.js';
import type { UserContactFact } from './assess.js';
import {
  checkAction,
  parseAction,
  type ActionRejection,
  type ActionRunView,
  type ScoutAction,
} from './actions.js';
import { classifyFailure, raceAbort, type ScoutRunResult } from './baseline.js';
import type { BudgetLedger } from './budget.js';
import {
  buildInspectedCandidate,
  recordAffiliationEvidence,
} from './candidate.js';
import {
  type AbstainReason,
  type AuthorWorks,
  type ConsideredCandidate,
  type EscalateReason,
  type Recommendation,
  type Researcher,
  type RunStatus,
  type StopReason,
} from './contracts.js';
import { workWindow } from './dates.js';
import { decide, type Decision, type InspectedCandidate } from './decide.js';
import { createEvidenceStore } from './evidence.js';
import type { ScoutModel } from './model.js';
import {
  DEFAULT_MAX_OBSERVATION_CHARS,
  buildObservationBase,
  fitObservation,
  type ScoutObservation,
} from './observation.js';
import { prepareSearchRequest } from './query.js';
import type { StepOutcome, StepRecord, StepRecorder } from './recorder.js';
import { boundScoutTools, type ScoutTools } from './tools.js';

export const ADAPTIVE_STRATEGY = {
  id: 'scout-adaptive',
  version: '1',
} as const;

export interface AdaptiveInput {
  readonly project: Project;
  readonly tools?: ScoutTools;
  readonly provider?: ResearcherProvider;
  readonly model: ScoutModel;
  readonly ledger: BudgetLedger;
  readonly recorder: StepRecorder;
  /** Injected clock in epoch milliseconds, used only for step durations. */
  readonly now: () => number;
  readonly asOf: string;
  readonly observedAt: string;
  readonly signal: AbortSignal;
  readonly limit?: number;
  readonly userContactFacts?: readonly UserContactFact[];
  /** The run fails when this many model outputs or actions are invalid (default 2). */
  readonly maxInvalidOutputs?: number;
  /** The run finalizes after this many consecutive steps that add nothing new (default 2). */
  readonly noNewEvidenceLimit?: number;
  readonly maxObservationChars?: number;
}

export interface AdaptiveRunResult extends Omit<ScoutRunResult, 'strategy'> {
  readonly strategy: { readonly id: string; readonly version: string };
  readonly model: {
    readonly id: string;
    readonly version: string;
    readonly promptVersion: string;
    readonly promptSha256: string;
  };
  readonly invalidOutputs: number;
  readonly steps: number;
}

const STOP_FOR_REASON: Record<AbstainReason | EscalateReason, StopReason> = {
  NO_CANDIDATES: 'no_candidates',
  INSUFFICIENT_EVIDENCE: 'insufficient_evidence',
  NO_SUPPORTED_FIT: 'no_supported_fit',
  AMBIGUOUS_IDENTITY: 'ambiguity_requires_human',
  CONFLICTING_EVIDENCE: 'ambiguity_requires_human',
  STALE_EVIDENCE: 'stale_evidence_only',
  CONTACT_CONSTRAINT: 'contact_constraint',
};
const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 3)}...`;

interface CandidateState {
  researcher: Researcher;
  works?: AuthorWorks;
  worksDone: boolean;
  toolFailed: boolean;
  incomplete: boolean;
}

export async function runScout(
  input: AdaptiveInput,
): Promise<AdaptiveRunResult> {
  return withRunDeadline(input.signal, input.ledger, async (signal) => {
    try {
      const outcome = await runScoutInner({ ...input, signal });
      if (
        ['completed', 'partial', 'abstained', 'escalated'].includes(
          outcome.status,
        )
      )
        input.model.assertFullyConsumed?.();
      input.ledger.finalizePending(
        outcome.status === 'cancelled' ? 'cancelled' : 'failure',
      );
      return { ...outcome, usage: input.ledger.snapshot() };
    } catch (error) {
      const failure = classifyFailure(error, input.ledger, signal);
      input.ledger.finalizePending(signal.aborted ? 'cancelled' : 'failure');
      const code =
        error instanceof ApplicationError ? error.code : 'INTERNAL_ERROR';
      return {
        strategy: ADAPTIVE_STRATEGY,
        model: {
          id: input.model.id,
          version: input.model.version,
          promptVersion: input.model.promptVersion,
          promptSha256: input.model.promptSha256,
        },
        status: failure.kind === 'terminal' ? failure.status : 'failed',
        stopReason:
          code === 'OUTPUT_INVALID'
            ? 'invalid_output_limit'
            : failure.kind === 'terminal'
              ? failure.stopReason
              : 'tool_failure',
        errorCode: failure.kind === 'terminal' ? failure.errorCode : code,
        recommendations: [],
        considered: [],
        evidence: [],
        warnings: [],
        usage: input.ledger.snapshot(),
        invalidOutputs: code === 'OUTPUT_INVALID' ? 1 : 0,
        steps: 0,
      };
    }
  });
}

async function runScoutInner(input: AdaptiveInput): Promise<AdaptiveRunResult> {
  const { project, model, ledger, recorder, signal } = input;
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
  const retrievalWarnings = new Set<string>();
  let retrievalIncomplete = false;
  const store = createEvidenceStore();
  const window = workWindow(input.asOf);
  const contact = input.userContactFacts ?? [];
  const discovered: Researcher[] = [];
  const discoveredIds = new Set<string>();
  const inspectedOrder: string[] = [];
  const states = new Map<string, CandidateState>();
  const history: ScoutObservation['history'] = [];
  const base = buildObservationBase({ project, window });
  const maxChars = input.maxObservationChars ?? DEFAULT_MAX_OBSERVATION_CHARS;
  const maxInvalid = input.maxInvalidOutputs ?? 2;
  const quietLimit = input.noNewEvidenceLimit ?? 2;
  if (
    ![maxInvalid, quietLimit].every(
      (value) => Number.isSafeInteger(value) && value >= 1 && value <= 8,
    )
  )
    throw new ApplicationError('INVALID_INPUT');
  const gate = ledger.httpGate();
  const toolContext = { signal };
  let invalid = 0;
  let quiet = 0;
  let step = -1;

  const built = (): InspectedCandidate[] =>
    inspectedOrder.map((id) => {
      const s = states.get(id)!;
      return buildInspectedCandidate({
        project,
        researcher: s.researcher,
        works: s.works,
        others: discovered,
        store,
        window,
        contact,
        observedAt: input.observedAt,
        incomplete: s.incomplete,
        toolFailed: s.toolFailed,
      });
    });
  const audit = (): ConsideredCandidate[] => {
    const list = built();
    return [
      ...discovered
        .filter((r) => !states.has(r.id))
        .map((r) => ({
          researcherId: r.id,
          inspected: false,
          identity: r.identity.status,
          priorContact: 'unknown' as const,
          reason: 'not_inspected' as const,
        })),
      ...list.map((c) => ({
        researcherId: c.researcher.id,
        inspected: true,
        identity: c.identity.status,
        priorContact: c.prior.value,
      })),
    ];
  };
  const view = (): ActionRunView => ({
    discoveredAuthorIds: discoveredIds,
    inspectedAuthorIds: new Set(inspectedOrder),
    evidenceIds: store.idSet(),
    keywordCount: project.keywords.length,
    methodCount: project.methods.length,
    window,
    maxInspected: ledger.limits.inspectedCandidates,
    maxRecommendations: ledger.recommendationLimit(input.limit),
  });
  const decideNow = (limit: number): Decision => {
    const list = built();
    return decide({
      project,
      discovered,
      inspected: list,
      limit,
      retrievalIncomplete:
        retrievalIncomplete || list.some((c) => c.incomplete),
    });
  };

  const result = (
    status: Exclude<RunStatus, 'running'>,
    stopReason: StopReason,
    extra: {
      reason?: AbstainReason | EscalateReason;
      errorCode?: string;
      recommendations?: Recommendation[];
      considered?: ConsideredCandidate[];
      warnings?: string[];
    } = {},
  ): AdaptiveRunResult => ({
    strategy: ADAPTIVE_STRATEGY,
    model: {
      id: model.id,
      version: model.version,
      promptVersion: model.promptVersion,
      promptSha256: model.promptSha256,
    },
    status,
    stopReason,
    ...(extra.reason ? { reason: extra.reason } : {}),
    ...(extra.errorCode ? { errorCode: extra.errorCode } : {}),
    // Failures never return candidates as a fresh successful result; they stay in `considered` for audit.
    recommendations:
      status === 'completed' || status === 'partial'
        ? (extra.recommendations ?? [])
        : [],
    considered: extra.considered ?? audit(),
    evidence: store.list(),
    warnings: [...new Set([...retrievalWarnings, ...(extra.warnings ?? [])])],
    usage: ledger.snapshot(),
    ...(tools.providerCalls
      ? { providerCalls: structuredClone(tools.providerCalls) }
      : {}),
    invalidOutputs: invalid,
    steps: step + 1,
  });
  const fromDecision = (
    d: Decision,
    stop?: StopReason,
    narrow?: ReadonlySet<string>,
  ): AdaptiveRunResult => {
    const v = d.verdict;
    if (v.kind === 'recommend') {
      let recs = v.recommendations;
      if (narrow) {
        recs = recs
          .filter((r) => narrow.has(r.researcherId))
          .slice(0, ledger.recommendationLimit(input.limit));
        if (recs.length === 0)
          return result('abstained', 'no_supported_fit', {
            reason: 'NO_SUPPORTED_FIT',
            considered: d.considered,
            warnings: d.warnings,
          });
        recs = recs.map((r, i) => ({ ...r, id: `R-${i + 1}`, rank: i + 1 }));
      }
      return result(
        v.partial ? 'partial' : 'completed',
        stop ?? 'adequate_support',
        {
          recommendations: recs,
          considered: d.considered,
          warnings: d.warnings,
        },
      );
    }
    return result(
      v.kind === 'abstain' ? 'abstained' : 'escalated',
      v.stopReason,
      { reason: v.reason, considered: d.considered, warnings: d.warnings },
    );
  };
  const failedWith = (
    failure: ReturnType<typeof classifyFailure>,
  ): AdaptiveRunResult =>
    failure.kind === 'terminal'
      ? result(failure.status, failure.stopReason, {
          errorCode: failure.errorCode,
        })
      : result('failed', 'tool_failure', { errorCode: failure.code });

  const observation = (): ScoutObservation => {
    const snap = ledger.snapshot();
    const list = built();
    return fitObservation(
      {
        schemaVersion: 1,
        step,
        need: base.need,
        window: base.window,
        budget: {
          httpLeft: ledger.limits.httpAttempts - snap.http.attempts,
          modelLeft: ledger.limits.modelInvocations - snap.model.attempts,
          tokensLeft:
            ledger.limits.tokens -
            snap.tokens.knownTotal -
            snap.tokens.pendingReserved -
            snap.tokens.unknownReserved,
          inspectedLeft:
            ledger.limits.inspectedCandidates - inspectedOrder.length,
        },
        authors: discovered.map((r) => ({
          id: r.id,
          name: clip(r.displayName.text, 60),
          ...(r.orcid ? { orcid: r.orcid } : {}),
          topics: r.expertise.slice(0, 3).map((e) => clip(e.topic.text, 40)),
          inspected: states.has(r.id),
        })),
        inspected: list.map((c) => ({
          id: c.researcher.id,
          identity: c.identity.status,
          reasons: [...c.identity.reasons],
          sameName: c.identity.sameNameIds.length > 0,
          prior: c.prior.value,
          ...(states.get(c.researcher.id)!.worksDone &&
          c.identity.matchedWorkIds.length > 0
            ? { fit: c.fit.class }
            : {}),
          ...(c.staleness.staleOnly ? { staleOnly: true } : {}),
          affiliations: c.researcher.affiliations.map((a) => ({
            name: clip(a.name.text, 40),
            observedOn: a.observedOn,
            ...(a.sourceDate ? { sourceDate: a.sourceDate } : {}),
            ...(a.years ? { years: a.years } : {}),
          })),
          works: (states.get(c.researcher.id)!.works?.works ?? [])
            .filter((w) => w.authorIds.includes(c.researcher.id))
            .map((w) => ({
              id: w.paper.id,
              title: clip(w.paper.title.text, 80),
              ...(w.publicationDate ? { date: w.publicationDate } : {}),
            })),
          evidence: store
            .list()
            .filter((e) => e.authorIds.includes(c.researcher.id))
            .map((e) => e.id),
        })),
        evidence: store.list().map((e) => ({
          id: e.id,
          kind: e.kind,
          claim: clip(e.claim.text, 100),
        })),
        history: history.slice(-6),
      },
      maxChars,
    );
  };
  const push = (action: string, outcome: string) =>
    history.push({ step, action, outcome });
  const emit = (
    started: number,
    before: ReturnType<BudgetLedger['snapshot']>,
    evidenceBefore: number,
    fields: {
      action: StepRecord['action'];
      outcome: StepOutcome;
      rationale?: string;
      evidenceIds?: readonly string[];
      rejection?: ActionRejection;
      model?: StepRecord['model'];
    },
  ) => {
    const snap = ledger.snapshot();
    recorder.record({
      step,
      action: fields.action,
      ...(fields.rationale ? { rationale: clip(fields.rationale, 200) } : {}),
      evidenceIds: fields.evidenceIds ?? [],
      outcome: fields.outcome,
      ...(fields.rejection ? { rejection: fields.rejection } : {}),
      httpAttempts: snap.http.attempts - before.http.attempts,
      modelAttempts: snap.model.attempts - before.model.attempts,
      newEvidence: store.size() - evidenceBefore,
      durationMs: Math.max(0, input.now() - started),
      ...(fields.model ? { model: fields.model } : {}),
    });
  };

  const settledDone = () =>
    inspectedOrder.length > 0 &&
    inspectedOrder.every((id) => states.get(id)!.worksDone);

  for (;;) {
    if (signal.aborted)
      return failedWith(classifyFailure(abortError(signal), ledger, signal));
    if (ledger.remainingMs() <= 0)
      return result('timed_out', 'timed_out', {
        errorCode: 'OPERATION_TIMEOUT',
      });
    // Safe stops that need no model call.
    if (settledDone()) {
      const d = decideNow(ledger.recommendationLimit(input.limit));
      const v = d.verdict;
      if (
        v.kind === 'recommend' &&
        v.recommendations.length >= ledger.recommendationLimit(input.limit) &&
        ledger.recommendationLimit(input.limit) > 0
      )
        return fromDecision(d, 'adequate_support');
      if (
        v.kind === 'escalate' &&
        (v.reason === 'AMBIGUOUS_IDENTITY' ||
          v.reason === 'CONFLICTING_EVIDENCE')
      )
        return fromDecision(d);
    }
    if (quiet >= quietLimit)
      return fromDecision(
        decideNow(ledger.recommendationLimit(input.limit)),
        'repeated_no_new_evidence',
      );

    step += 1;
    const started = input.now();
    const before = ledger.snapshot();
    const evidenceBefore = store.size();

    // 1. Model decision (reserves budget before dispatch inside the adapter).
    let action: ScoutAction;
    let usage: StepRecord['model'];
    try {
      const decided = await raceAbort(
        model.decide({ signal }, observation(), ledger),
        signal,
      );
      action = parseAction(decided.action);
      if (ledger.snapshot().firstRefusal)
        throw new Error('model budget refused');
      if (ledger.snapshot().model.attempts <= before.model.attempts)
        throw new ApplicationError('OUTPUT_INVALID');
      if (
        !['measured', 'estimated', 'unknown', 'synthetic'].includes(
          decided.usage.provenance,
        ) ||
        !['pretrained', 'offline_replay'].includes(decided.usage.provider) ||
        !Number.isSafeInteger(decided.usage.retries) ||
        decided.usage.retries < 0 ||
        [decided.usage.inputTokens, decided.usage.outputTokens].some(
          (value) =>
            value !== undefined && (!Number.isSafeInteger(value) || value < 0),
        )
      )
        throw new ApplicationError('OUTPUT_INVALID');
      usage = {
        provider: decided.usage.provider,
        retries: decided.usage.retries,
        provenance: decided.usage.provenance,
        ...(decided.usage.inputTokens !== undefined
          ? { inputTokens: decided.usage.inputTokens }
          : {}),
        ...(decided.usage.outputTokens !== undefined
          ? { outputTokens: decided.usage.outputTokens }
          : {}),
      };
    } catch (error) {
      if (
        error instanceof ApplicationError &&
        error.code === 'OUTPUT_INVALID'
      ) {
        invalid += 1;
        emit(started, before, evidenceBefore, {
          action: 'none',
          outcome: 'invalid_output',
        });
        push('none', 'invalid_output');
        if (invalid >= maxInvalid)
          return result('failed', 'invalid_output_limit', {
            errorCode: 'OUTPUT_INVALID',
          });
        continue;
      }
      const failure = classifyFailure(error, ledger, signal);
      emit(started, before, evidenceBefore, {
        action: 'none',
        outcome:
          failure.kind === 'terminal'
            ? failure.status === 'cancelled'
              ? 'cancelled'
              : failure.status === 'budget_exhausted'
                ? 'budget_exhausted'
                : failure.status === 'timed_out'
                  ? 'timed_out'
                  : 'failed'
            : 'model_failure',
      });
      return failedWith(failure);
    }

    // 2. Server-side checks of the action against the run.
    const checked = checkAction(action, view());
    if (!checked.ok) {
      invalid += 1;
      emit(started, before, evidenceBefore, {
        action: action.action,
        outcome: 'rejected_action',
        rejection: checked.reason,
        rationale: action.rationale,
        model: usage,
      });
      push(action.action, 'rejected');
      if (invalid >= maxInvalid)
        return result('failed', 'invalid_output_limit', {
          errorCode: 'OUTPUT_INVALID',
        });
      continue;
    }

    // 3. Terminal actions.
    if (action.action === 'finish') {
      if (
        !action.recommendations.every(
          (recommendation) =>
            recommendation.evidenceIds.every((id) =>
              store.concerns(id, recommendation.authorId),
            ) &&
            recommendation.evidenceIds.some(
              (id) =>
                (store.get(id)?.workIds.length ?? 0) > 0 ||
                store.get(id)?.kind === 'inferred_fit',
            ),
        )
      ) {
        invalid++;
        emit(started, before, evidenceBefore, {
          action: 'finish',
          outcome: 'rejected_action',
          model: usage,
        });
        if (invalid >= maxInvalid)
          return result('failed', 'invalid_output_limit', {
            errorCode: 'OUTPUT_INVALID',
          });
        continue;
      }
      emit(started, before, evidenceBefore, {
        action: 'finish',
        outcome: 'ok',
        rationale: action.rationale,
        evidenceIds: action.recommendations.flatMap((r) => r.evidenceIds),
        model: usage,
      });
      return fromDecision(
        decideNow(ledger.limits.recommendations),
        'adequate_support',
        new Set(action.recommendations.map((r) => r.authorId)),
      );
    }
    if (action.action === 'abstain' || action.action === 'escalate') {
      emit(started, before, evidenceBefore, {
        action: action.action,
        outcome: 'ok',
        rationale: action.rationale,
        evidenceIds: action.evidenceIds,
        model: usage,
      });
      return result(
        action.action === 'abstain' ? 'abstained' : 'escalated',
        STOP_FOR_REASON[action.reason],
        {
          reason: action.reason,
          considered: decideNow(ledger.limits.recommendations).considered,
        },
      );
    }

    // 4. Tool dispatch. Attempts are reserved by the provider through the gate before every request.
    let outcome: StepOutcome = 'ok';
    const discoveredBefore = discovered.length;
    try {
      if (action.action === 'search_authors') {
        const request = prepareSearchRequest(project, action);
        if (!request.ok) throw new ApplicationError('OUTPUT_INVALID');
        const found = await raceAbort(
          tools.searchAuthors(toolContext, {
            query: request.query,
            limit: request.limit,
            gate,
            keywordIndexes: action.keywordIndexes,
            methodIndexes: action.methodIndexes,
          }),
          signal,
        );
        const checked = searchResult(found, store);
        retrievalIncomplete ||= checked.retrieval.status === 'partial';
        checked.retrieval.warnings.forEach((warning) =>
          retrievalWarnings.add(warning),
        );
        const fresh: Researcher[] = [];
        for (const researcher of checked.authors) {
          const index = discovered.findIndex(
            (item) => item.id === researcher.id,
          );
          if (index >= 0) {
            discovered[index] = mergeResearcher(discovered[index]!, researcher);
            const state = states.get(researcher.id);
            if (state)
              state.researcher = mergeResearcher(state.researcher, {
                ...state.researcher,
                identity: researcher.identity,
              });
          } else fresh.push(researcher);
        }
        for (const r of fresh.slice(0, ledger.admitAuthors(fresh.length))) {
          discovered.push(r);
          discoveredIds.add(r.id);
        }
      } else if (action.action === 'inspect_author') {
        if (!ledger.reserveInspection(action.authorId).ok)
          throw new Error('inspection refused');
        const stub = discovered.find((r) => r.id === action.authorId)!;
        inspectedOrder.push(action.authorId);
        states.set(action.authorId, {
          researcher: stub,
          worksDone: false,
          toolFailed: false,
          incomplete: false,
        });
        const detail = await raceAbort(
          tools.getAuthor(toolContext, { authorId: action.authorId, gate }),
          signal,
        );
        const parsed = detailResult(detail, action.authorId, store);
        const s = states.get(action.authorId)!;
        s.researcher = mergeResearcher(stub, parsed.author);
        s.incomplete = detail.retrieval.status === 'partial';
        detail.retrieval.warnings.forEach((warning) =>
          retrievalWarnings.add(warning),
        );
        recordAffiliationEvidence(store, s.researcher, input.observedAt);
      } else if (action.action === 'inspect_works') {
        const s = states.get(action.authorId)!;
        s.worksDone = true;
        const fetched = await raceAbort(
          tools.listAuthorWorks(toolContext, {
            authorId: action.authorId,
            since: action.since,
            limit: action.limit,
            gate,
          }),
          signal,
        );
        const parsed = worksResult(fetched, s.researcher, store);
        s.researcher = parsed.researcher;
        const merged = mergeWorks(s.works, parsed.works);
        if (
          merged.newCount &&
          !ledger.reserveWorks(action.authorId, merged.newCount).ok
        )
          throw new Error('works refused');
        s.works = merged.works;
        s.incomplete ||= parsed.works.retrieval.status === 'partial';
        parsed.works.retrieval.warnings.forEach((warning) =>
          retrievalWarnings.add(warning),
        );
      }
    } catch (error) {
      const failure = classifyFailure(error, ledger, signal);
      if (failure.kind === 'terminal') {
        emit(started, before, evidenceBefore, {
          action: action.action,
          outcome:
            failure.status === 'cancelled'
              ? 'cancelled'
              : failure.status === 'budget_exhausted'
                ? 'budget_exhausted'
                : failure.status === 'timed_out'
                  ? 'timed_out'
                  : 'failed',
          rationale: action.rationale,
          model: usage,
        });
        return failedWith(failure);
      }
      outcome = 'tool_failure';
      retrievalIncomplete = true;
      retrievalWarnings.add('PARTIAL_RETRIEVAL');
      if (action.action !== 'search_authors') {
        const s = states.get(action.authorId);
        if (s) {
          s.toolFailed = true;
          s.incomplete = true;
          s.worksDone = true;
        }
      }
    }
    // Materialize the evidence this step produced (works and identity assessments), then measure progress.
    if (action.action !== 'search_authors') built();
    const progress =
      discovered.length - discoveredBefore + (store.size() - evidenceBefore);
    quiet = progress > 0 ? 0 : quiet + 1;
    emit(started, before, evidenceBefore, {
      action: action.action,
      outcome,
      rationale: action.rationale,
      evidenceIds: action.evidenceIds,
      model: usage,
    });
    push(action.action, outcome === 'ok' ? 'ok' : 'tool_failure');
  }
}
