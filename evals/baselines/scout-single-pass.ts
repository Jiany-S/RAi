import { ApplicationError } from '../../src/domain/errors.js';
import {
  classifyFailure,
  runFixedInvestigation,
  type BaselineInput,
  type ScoutRunResult,
} from '../../src/workflows/collaborator-scout/baseline.js';
import {
  withRunDeadline,
  raceSignal,
} from '../../src/workflows/collaborator-scout/runtime.js';
import type { ScoutModel } from '../../src/workflows/collaborator-scout/model.js';
import {
  buildObservationBase,
  fitObservation,
  type ScoutObservation,
} from '../../src/workflows/collaborator-scout/observation.js';
import { workWindow } from '../../src/workflows/collaborator-scout/dates.js';

/** Evaluation-only comparator: fixed retrieval, one guarded model selection, no additional tools. */
export async function runSinglePass(
  input: BaselineInput & { model: ScoutModel },
): Promise<ScoutRunResult> {
  const outcome = await withRunDeadline(
    input.signal,
    input.ledger,
    async (signal) => {
      let fixed: ScoutRunResult | undefined;
      try {
        fixed = await runFixedInvestigation({ ...input, signal });
        if (
          !['completed', 'partial', 'abstained', 'escalated'].includes(
            fixed.status,
          )
        )
          return fixed;
        const b = input.ledger.snapshot();
        const observation: ScoutObservation = fitObservation(
          {
            schemaVersion: 1,
            step: 0,
            ...buildObservationBase({
              project: input.project,
              window: workWindow(input.asOf),
            }),
            budget: {
              httpLeft: 0,
              modelLeft: Math.min(
                1,
                input.ledger.limits.modelInvocations - b.model.attempts,
              ),
              tokensLeft:
                input.ledger.limits.tokens -
                b.tokens.knownTotal -
                b.tokens.unknownReserved,
              inspectedLeft: 0,
            },
            authors: fixed.considered.map((c) => ({
              id: c.researcherId,
              name: c.researcherId,
              inspected: c.inspected,
            })),
            inspected: fixed.considered
              .filter((c) => c.inspected)
              .map((c) => ({
                id: c.researcherId,
                identity: c.identity,
                reasons: c.reason ? [c.reason] : [],
                sameName: c.identity === 'ambiguous',
                prior: c.priorContact,
                ...(fixed!.recommendations.find(
                  (r) => r.researcherId === c.researcherId,
                )
                  ? {
                      fit: fixed!.recommendations.find(
                        (r) => r.researcherId === c.researcherId,
                      )!.fit.class,
                    }
                  : {}),
                affiliations: [],
                works: [],
                evidence:
                  fixed!.recommendations
                    .find((r) => r.researcherId === c.researcherId)
                    ?.evidenceIds.slice() ??
                  fixed!.evidence
                    .filter((e) => e.authorIds.includes(c.researcherId))
                    .map((e) => e.id),
              })),
            evidence: fixed.evidence.map((e) => ({
              id: e.id,
              kind: e.kind,
              claim: e.claim.text,
            })),
            history: [],
          },
          8192,
        );
        const { action } = await raceSignal(
          input.model.decide({ signal }, observation, input.ledger),
          signal,
        );
        input.model.assertFullyConsumed?.();
        if (action.action === 'finish') {
          const ids = new Set(action.recommendations.map((r) => r.authorId));
          if (
            ids.size !== action.recommendations.length ||
            action.recommendations.some((choice) => {
              const allowed = fixed!.recommendations.find(
                (r) => r.researcherId === choice.authorId,
              );
              return (
                !allowed ||
                choice.evidenceIds.some(
                  (id) =>
                    !allowed.evidenceIds.includes(id) ||
                    !fixed!.evidence
                      .find((e) => e.id === id)
                      ?.authorIds.includes(choice.authorId),
                ) ||
                !choice.evidenceIds.some((id) => {
                  const evidence = fixed!.evidence.find((e) => e.id === id);
                  return (
                    (evidence?.workIds.length ?? 0) > 0 ||
                    evidence?.kind === 'inferred_fit'
                  );
                })
              );
            })
          )
            throw new ApplicationError('OUTPUT_INVALID');
          fixed = {
            ...fixed,
            recommendations: action.recommendations.map((choice, i) => ({
              ...fixed!.recommendations.find(
                (r) => r.researcherId === choice.authorId,
              )!,
              rank: i + 1,
              id: `R-${i + 1}`,
            })),
          };
        } else if (
          action.action === 'abstain' ||
          action.action === 'escalate'
        ) {
          const reasons = {
            NO_CANDIDATES: 'no_candidates',
            INSUFFICIENT_EVIDENCE: 'insufficient_evidence',
            NO_SUPPORTED_FIT: 'no_supported_fit',
            AMBIGUOUS_IDENTITY: 'ambiguity_requires_human',
            CONFLICTING_EVIDENCE: 'ambiguity_requires_human',
            STALE_EVIDENCE: 'stale_evidence_only',
            CONTACT_CONSTRAINT: 'contact_constraint',
          } as const;
          fixed = {
            ...fixed,
            status: action.action === 'abstain' ? 'abstained' : 'escalated',
            stopReason: reasons[action.reason],
            reason: action.reason,
            recommendations: [],
          };
        } else throw new ApplicationError('OUTPUT_INVALID');
        return {
          ...fixed,
          strategy: { id: 'scout-single-pass', version: '1' },
          usage: input.ledger.snapshot(),
        };
      } catch (error) {
        const code =
          error instanceof ApplicationError
            ? error.code
            : 'PROVIDER_UNAVAILABLE';
        const failure = classifyFailure(error, input.ledger, signal);
        return {
          strategy: { id: 'scout-single-pass', version: '1' },
          status: failure.kind === 'terminal' ? failure.status : 'failed',
          stopReason:
            failure.kind === 'terminal'
              ? failure.stopReason
              : 'invalid_output_limit',
          errorCode: failure.kind === 'terminal' ? failure.errorCode : code,
          recommendations: [],
          considered: fixed?.considered ?? [],
          evidence: fixed?.evidence ?? [],
          warnings: [],
          usage: input.ledger.snapshot(),
        };
      } finally {
        input.ledger.finalizePending(signal.aborted ? 'cancelled' : 'failure');
      }
    },
  );
  return {
    ...outcome,
    strategy: { id: 'scout-single-pass', version: '1' },
    usage: input.ledger.snapshot(),
  };
}
