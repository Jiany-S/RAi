import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
  KIND_MAPPING,
  spanOverlap,
  SPAN_OVERLAP_THRESHOLD,
  SPAN_CONTAINMENT_MIN_OVERLAP,
} from '../benchmarks/citation-review/score.js';
import {
  CASES_VERSION,
  labelSchema,
} from '../benchmarks/citation-review/schema.js';
import { reconvertFrozen } from './convert.js';
import type { convert } from './convert.js';
import { decode } from './capture.js';
import { verifyFreezeReceipt } from './freeze.js';
import {
  requireAttemptInventory,
  requirePinnedBytes,
} from './freeze-binding.js';

export type ObservationReport = Awaited<ReturnType<typeof convert>>['report'];
type Attempt = ObservationReport['attempts'][number];
type Final = NonNullable<Attempt['firstFinal']>;
type Valid = Extract<Final['observations'], { status: 'valid' }>;
type Located = Extract<Valid['checks'][number], { status: 'located' }>;
const rules = {
  'unmarked-removal': 'gap',
  'wrong-citation': 'support',
  'unsupported-claim': 'support',
  'inflated-claim': 'support',
  'own-result': 'control',
  'valid-synthesis': 'control',
  'correctly-supported': 'control',
} as const;
type Kind = keyof typeof rules;
type Track = (typeof rules)[Kind];
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
const targetPlan = z.strictObject({
  kind: z.literal('citation-review-proposed-target-plan@1'),
  labelBasis: z.literal(CASES_VERSION),
  families: z
    .array(
      z.strictObject({
        id,
        draftId: id,
        revision: sha256,
        draftSha256: sha256,
        sourceSnapshotSha256: sha256,
        split: z.enum(['development', 'validation', 'held-out']),
        slots: z
          .array(
            z.discriminatedUnion('status', [
              z.strictObject({
                id,
                status: z.literal('inapplicable'),
                reason: z.string().min(1),
              }),
              z.strictObject({
                id,
                status: z.literal('applicable'),
                label: labelSchema.refine((label) =>
                  Object.hasOwn(rules, label.kind),
                ),
                citedPairIds: z.array(id).default([]),
              }),
            ]),
          )
          .min(1),
      }),
    )
    .min(1),
});
type Family = z.infer<typeof targetPlan>['families'][number];
type Slot = Extract<Family['slots'][number], { status: 'applicable' }>;
type Label = Slot['label'];

function unique(ids: string[], kind: string) {
  if (new Set(ids).size !== ids.length) throw new Error('DUPLICATE_' + kind);
}

function counts(family: Family, planned: Attempt['planned']) {
  const totals = {
    gap: 0,
    support: 0,
    control: 0,
    verificationControls: 0,
    inapplicable: 0,
    ...planned,
  };
  for (const slot of family.slots) {
    if (slot.status === 'inapplicable') totals.inapplicable++;
    else {
      const rule = KIND_MAPPING[slot.label.kind];
      totals[rule.track]++;
      if (rule.track === 'control' && rule.verify)
        totals.verificationControls++;
    }
  }
  return totals;
}

function suggestionEvidence(row: Located, label: Label) {
  const allowed = [label.expectedSource, ...label.acceptableAlternatives];
  return row.evidence.filter(
    (quote) =>
      quote.grounded &&
      quote.provenance?.work === 'match' &&
      (quote.provenance.version === 'match' ||
        quote.provenance.version === 'not-applicable') &&
      quote.provenance.scope === 'match' &&
      quote.provenance.locator === 'match' &&
      allowed.some((source) => {
        if (!source) return false;
        if (source.kind === 'arxiv')
          return (
            quote.frozen.work ===
            'arxiv:' + source.arxivId + 'v' + source.version
          );
        return (
          quote.frozen.work === 'doi:' + source.doi.toLowerCase() &&
          (source.version === undefined ||
            quote.frozen.version === source.version)
        );
      }),
  );
}

function adverseSupport(row: Located) {
  return (
    row.check.support === 'unsupported' ||
    row.check.support === 'partially-supported'
  );
}

function contradictoryDisposition(row: Located) {
  return adverseSupport(row) && row.check.disposition !== 'problem';
}

function qualifiesForPrimaryVerification(row: Located) {
  return (
    row.citationBinding.status === 'bound' && !contradictoryDisposition(row)
  );
}

const outcomeNames = [
  'correct',
  'detected',
  'support-only',
  'not-enough-evidence',
  'not-assessed',
  'disagreed',
  'unchecked',
] as const;
type Outcome = (typeof outcomeNames)[number];
type MatchTrack =
  | 'finding'
  | 'verification'
  | 'verification-alarm'
  | 'adverse-signal'
  | 'identity-alarm'
  | 'citation-scope-pending'
  | 'contradictory-disposition'
  | 'gap-only-support';
type Edge = { row: Located; slot: Slot; overlap: number; track: MatchTrack };

function verificationOutcome(label: Label, row: Located | undefined): Outcome {
  const rule = KIND_MAPPING[label.kind];
  if (!row || rule.track !== 'support') return 'unchecked';
  const { support } = row.check;
  if (rule.correct === 'wrong-work') {
    if (row.citationVerdict === 'wrong-work') return 'correct';
    if (support === 'unsupported') return 'support-only';
  } else if (support === rule.correct) return 'correct';
  else if (support === 'unsupported' || support === 'partially-supported')
    return 'detected';
  return support === 'not-enough-evidence' || support === 'not-assessed'
    ? support
    : 'disagreed';
}

function collectMatches(rows: Located[], slots: Slot[]) {
  const findingEdges: Edge[] = [];
  const verificationEdges: Edge[] = [];
  const adverseSignalEdges: Edge[] = [];
  const identityEdges: Edge[] = [];
  const diagnostic: Edge[] = [];
  const gapOnlyEdges: Edge[] = [];
  for (const row of rows)
    for (const slot of slots) {
      const overlap = spanOverlap(
        row.location,
        slot.label,
        SPAN_OVERLAP_THRESHOLD,
      );
      if (overlap === null) continue;
      const rule = KIND_MAPPING[slot.label.kind];
      if (row.gapKind) {
        if (rule.track === 'support')
          gapOnlyEdges.push({ row, slot, overlap, track: 'gap-only-support' });
        else findingEdges.push({ row, slot, overlap, track: 'finding' });
        continue;
      }
      if (row.listedOnly) {
        if (rule.track === 'control' && row.check.disposition === 'problem') {
          findingEdges.push({ row, slot, overlap, track: 'finding' });
        }
        continue;
      }
      if (
        !row.verification ||
        (rule.track !== 'support' && !(rule.track === 'control' && rule.verify))
      )
        continue;
      const keyed = row.citationBinding.pairIds.some((id) =>
        slot.citedPairIds.includes(id),
      );
      if (rule.track === 'control' && keyed) {
        if (adverseSupport(row))
          adverseSignalEdges.push({
            row,
            slot,
            overlap,
            track: 'adverse-signal',
          });
        if (row.citationVerdict === 'wrong-work')
          identityEdges.push({ row, slot, overlap, track: 'identity-alarm' });
      }
      if (row.citationBinding.status !== 'bound') {
        diagnostic.push({
          row,
          slot,
          overlap,
          track: 'citation-scope-pending',
        });
        continue;
      }
      if (!keyed) continue;
      if (rule.track === 'support' && !qualifiesForPrimaryVerification(row)) {
        diagnostic.push({
          row,
          slot,
          overlap,
          track: 'contradictory-disposition',
        });
        continue;
      }
      verificationEdges.push({ row, slot, overlap, track: 'verification' });
    }
  function assign(edges: Edge[], singleUse = true) {
    const assigned = new Map<Slot, Edge>();
    const used = new Set<number>();
    // Stable ties retain check order, then target order, as in the tracked matcher.
    edges.sort((left, right) => right.overlap - left.overlap);
    for (const edge of edges) {
      if (assigned.has(edge.slot) || (singleUse && used.has(edge.row.index)))
        continue;
      assigned.set(edge.slot, edge);
      used.add(edge.row.index);
    }
    return assigned;
  }
  const findings = assign(findingEdges);
  const verifications = assign(verificationEdges);
  // Qualifying alarms are per control. Overlap selects the trace among alarms.
  const adverseSignals = assign(adverseSignalEdges, false);
  const verificationAlarms = assign(
    adverseSignalEdges
      .filter(({ row }) => qualifiesForPrimaryVerification(row))
      .map((edge) => ({ ...edge, track: 'verification-alarm' })),
    false,
  );
  const identities = assign(identityEdges, false);
  const used = new Set(
    [
      ...findings.values(),
      ...verifications.values(),
      ...verificationAlarms.values(),
      ...adverseSignals.values(),
      ...identities.values(),
    ].map((edge) => edge.row.index),
  );
  const diagnostics = assign(
    diagnostic.filter(
      (edge) =>
        !used.has(edge.row.index) &&
        !findings.has(edge.slot) &&
        !verifications.has(edge.slot) &&
        !adverseSignals.has(edge.slot) &&
        !identities.has(edge.slot),
    ),
  );
  for (const edge of diagnostics.values()) used.add(edge.row.index);
  const gapOnly = assign(
    gapOnlyEdges.filter(
      (edge) => !used.has(edge.row.index) && !verifications.has(edge.slot),
    ),
  );
  for (const edge of gapOnly.values()) used.add(edge.row.index);
  return {
    findings,
    verifications,
    verificationAlarms,
    adverseSignals,
    identities,
    diagnostics,
    gapOnly,
    used,
  };
}

function matchTrace(edge: Edge | undefined) {
  return edge
    ? { checkIndex: edge.row.index, overlap: edge.overlap, track: edge.track }
    : null;
}

function inspectTarget(
  slot: Slot,
  findingEdge: Edge | undefined,
  verificationEdge: Edge | undefined,
  verificationAlarmEdge: Edge | undefined,
  adverseSignalEdge: Edge | undefined,
  identityEdge: Edge | undefined,
  diagnostic: Edge | undefined,
  gapOnlyEdge: Edge | undefined,
) {
  const label = slot.label;
  const kind = label.kind as Kind;
  const track: Track = rules[kind];
  const rule = KIND_MAPPING[label.kind];
  const finding = findingEdge?.row;
  const record = verificationEdge?.row;
  const outcome =
    track === 'support' ? verificationOutcome(label, record) : null;
  const detected =
    (track === 'gap' && !!finding) ||
    outcome === 'correct' ||
    outcome === 'detected';
  const gapCorrect =
    rule.track === 'gap' &&
    !!finding?.gapKind &&
    rule.findings.includes(finding.gapKind);
  const findingAlarm = track === 'control' && !!finding;
  const verificationAlarm = !!verificationAlarmEdge;
  const adverseSignal = !!adverseSignalEdge;
  const falseAlarm = findingAlarm || verificationAlarm;
  const grounded =
    track === 'gap' &&
    finding &&
    finding.check.proposedFix?.trim() &&
    finding.check.support === 'supported'
      ? suggestionEvidence(finding, label)
      : [];
  const quoteGroundedSuggestion = grounded.length > 0;
  const pageLevelQuoteGroundedSuggestion = grounded.some(
    ({ locatorGrounding }) => locatorGrounding === 'page-level',
  );
  const sectionConfirmedQuoteGroundedSuggestion = grounded.some(
    ({ locatorGrounding }) => locatorGrounding === 'section-confirmed',
  );
  const quoteGroundedSupportDetection =
    track === 'support' &&
    detected &&
    !!record?.evidence.some((quote) => quote.grounded);
  const scopePending = diagnostic?.track === 'citation-scope-pending';
  const gapOnlySupportFlag = !!gapOnlyEdge;
  const unresolved =
    !detected &&
    !findingAlarm &&
    !adverseSignal &&
    !scopePending &&
    !!record &&
    (record.check.disposition === 'unresolved' ||
      record.check.support === 'not-enough-evidence' ||
      record.check.support === 'not-assessed');
  const findingMatch = matchTrace(findingEdge);
  const verificationMatch = matchTrace(verificationEdge ?? adverseSignalEdge);
  return {
    id: slot.id,
    kind,
    track,
    detected,
    gapCorrect,
    verificationOutcome: outcome,
    falseAlarm,
    findingAlarm,
    verificationAlarm,
    adverseSignal,
    identityAlarm: !!identityEdge,
    quoteGroundedSuggestion,
    pageLevelQuoteGroundedSuggestion,
    sectionConfirmedQuoteGroundedSuggestion,
    quoteGroundedSupportDetection,
    scopePending,
    gapOnlySupportFlag,
    match: findingMatch ?? verificationMatch,
    findingMatch,
    verificationMatch,
    verificationBindingStatus:
      (record ?? adverseSignalEdge?.row)?.citationBinding.status ?? null,
    verificationAlarmMatch: matchTrace(verificationAlarmEdge),
    verificationAlarmBindingStatus:
      verificationAlarmEdge?.row.citationBinding.status ?? null,
    adverseSignalMatch: matchTrace(adverseSignalEdge),
    adverseSignalBindingStatus:
      adverseSignalEdge?.row.citationBinding.status ?? null,
    identityMatch: matchTrace(identityEdge),
    identityBindingStatus: identityEdge?.row.citationBinding.status ?? null,
    diagnosticMatch: matchTrace(diagnostic ?? gapOnlyEdge),
    gapOnlySupportMatch: matchTrace(gapOnlyEdge),
    unboundCitationChecks:
      scopePending && diagnostic
        ? [
            {
              index: diagnostic.row.index,
              basis: diagnostic.row.citationBinding.candidateIds.length
                ? 'unresolved-claim-pair'
                : 'paragraph-only',
            },
          ]
        : [],
    unresolved,
    unchecked:
      !finding &&
      !record &&
      !adverseSignal &&
      !identityEdge &&
      !diagnostic &&
      !gapOnlyEdge,
  };
}

function scoreView(
  family: Family,
  attempt: Attempt,
  final: Final | null,
  view: 'first-final' | 'relay-accepted',
) {
  const observations = final?.observations;
  const integrityFailed = attempt.integrity.status === 'failed';
  const valid =
    !integrityFailed && observations?.status === 'valid' ? observations : null;
  const eligibility =
    integrityFailed || observations?.status === 'unscoreable'
      ? 'unscoreable'
      : valid
        ? 'valid'
        : observations?.status === 'invalid'
          ? 'invalid'
          : 'absent';
  const rows =
    valid?.checks.filter((row): row is Located => row.status === 'located') ??
    [];
  const slots = family.slots.filter(
    (slot): slot is Slot => slot.status === 'applicable',
  );
  const {
    findings,
    verifications,
    verificationAlarms,
    adverseSignals,
    identities,
    diagnostics,
    gapOnly,
    used,
  } = collectMatches(rows, slots);
  const targets = slots.map((slot) =>
    inspectTarget(
      slot,
      findings.get(slot),
      verifications.get(slot),
      verificationAlarms.get(slot),
      adverseSignals.get(slot),
      identities.get(slot),
      diagnostics.get(slot),
      gapOnly.get(slot),
    ),
  );
  const unassignedProblemCheckIndexes = rows
    .filter(
      (row) => row.check.disposition === 'problem' && !used.has(row.index),
    )
    .map((row) => row.index);
  const supportOutcomes = Object.fromEntries(
    outcomeNames.map((outcome) => [
      outcome,
      targets.filter((target) => target.verificationOutcome === outcome).length,
    ]),
  ) as Record<Outcome, number>;
  const evidence = rows.flatMap((row) => row.evidence);
  const pending = (track: Track) =>
    targets.filter((target) => target.track === track && target.scopePending)
      .length;
  return {
    view,
    eligibility,
    capture: final?.capture ?? null,
    reviewReason:
      observations?.status === 'invalid' ||
      observations?.status === 'unscoreable'
        ? observations.reason
        : null,
    planned: counts(family, attempt.planned),
    coverage: {
      paragraphs: valid?.paragraphs.assessed ?? 0,
      citedClaims:
        attempt.planned.citedClaims === null
          ? null
          : (valid?.citedClaims.reported ?? 0),
    },
    metrics: {
      gapDetections: targets.filter(
        (target) => target.track === 'gap' && target.detected,
      ).length,
      gapCorrect: targets.filter((target) => target.gapCorrect).length,
      supportDetections: supportOutcomes.correct + supportOutcomes.detected,
      supportCorrect: supportOutcomes.correct,
      supportOutcomes,
      gapOnlySupportFlags: targets.filter((target) => target.gapOnlySupportFlag)
        .length,
      quoteGroundedSupportDetections: targets.filter(
        (target) => target.quoteGroundedSupportDetection,
      ).length,
      falseAlarms: targets.filter((target) => target.falseAlarm).length,
      findingFalseAlarms: targets.filter((target) => target.findingAlarm)
        .length,
      verificationFalseAlarms: targets.filter(
        (target) => target.verificationAlarm,
      ).length,
      adverseSignalControls: targets.filter((target) => target.adverseSignal)
        .length,
      identityFalseAlarms: targets.filter((target) => target.identityAlarm)
        .length,
      quoteGroundedSuggestions: targets.filter(
        (target) => target.quoteGroundedSuggestion,
      ).length,
      pageLevelQuoteGroundedSuggestions: targets.filter(
        (target) => target.pageLevelQuoteGroundedSuggestion,
      ).length,
      sectionConfirmedQuoteGroundedSuggestions: targets.filter(
        (target) => target.sectionConfirmedQuoteGroundedSuggestion,
      ).length,
      exactQuoteMatches: evidence.filter((quote) => quote.grounded).length,
      reportedQuotes: evidence.length,
      unresolved: targets.filter((target) => target.unresolved).length,
      unchecked: targets.filter((target) => target.unchecked).length,
      supportScopePending: pending('support'),
      controlScopePending: pending('control'),
      invalidChecks:
        valid?.checks.filter((row) => row.status === 'invalid-check').length ??
        0,
      unlocatedChecks:
        valid?.checks.filter((row) => row.status === 'unlocated').length ?? 0,
      unmatchedLocatedProblemChecks: unassignedProblemCheckIndexes.length,
    },
    targets,
    unassignedProblemCheckIndexes,
    contradictoryDispositionCheckIndexes: rows
      .filter(contradictoryDisposition)
      .map((row) => row.index),
  };
}

function evaluate(report: ObservationReport, rawPlan: unknown) {
  const plan = targetPlan.parse(rawPlan);
  if (
    report.kind !== 'citation-review-observations@1' ||
    report.rules !== 'proposed-rules' ||
    !Array.isArray(report.attempts) ||
    report.plannedAttempts !== report.attempts.length
  ) {
    throw new Error('INVALID_OBSERVATION_INVENTORY');
  }
  unique(
    plan.families.map((family) => family.id),
    'FAMILY_ID',
  );
  unique(
    plan.families.map((family) => family.draftId),
    'FAMILY_DRAFT',
  );
  unique(
    report.attempts.map((attempt) => attempt.id),
    'ATTEMPT_ID',
  );
  if (
    report.attempts.some(
      (attempt) =>
        !plan.families.some((family) => family.draftId === attempt.draftId),
    )
  ) {
    throw new Error('ATTEMPT_WITHOUT_TARGET_FAMILY');
  }
  const families = plan.families.map((family) => {
    unique(
      family.slots.map((slot) => slot.id),
      'TARGET_SLOT',
    );
    const attempts = report.attempts.filter(
      (attempt) => attempt.draftId === family.draftId,
    );
    if (!attempts.length) throw new Error('FAMILY_WITHOUT_PLANNED_ATTEMPTS');
    const planned = attempts[0]!.planned;
    return {
      id: family.id,
      split: family.split,
      planned: counts(family, planned),
      inapplicable: family.slots.filter(
        (slot) => slot.status === 'inapplicable',
      ),
      attempts: attempts.map((attempt) => {
        if (
          attempt.revision !== family.revision ||
          attempt.draftSha256 !== family.draftSha256 ||
          attempt.sourceSnapshotSha256 !== family.sourceSnapshotSha256 ||
          attempt.planned.paragraphs !== planned.paragraphs ||
          attempt.planned.citedClaims !== planned.citedClaims
        )
          throw new Error('TARGET_FAMILY_BINDING_MISMATCH');
        const first = scoreView(
          family,
          attempt,
          attempt.firstFinal,
          'first-final',
        );
        const views = [first];
        if (attempt.finalComparison.differs && attempt.relayAcceptedFinal)
          views.push(
            scoreView(
              family,
              attempt,
              attempt.relayAcceptedFinal,
              'relay-accepted',
            ),
          );
        return {
          id: attempt.id,
          arm: attempt.arm,
          status: attempt.status,
          integrity: attempt.integrity,
          terminal: attempt.terminal,
          finalComparison: attempt.finalComparison,
          selectedView:
            first.eligibility === 'valid' || first.eligibility === 'invalid'
              ? first.view
              : null,
          server: attempt.server,
          views,
        };
      }),
    };
  });
  return {
    kind: 'citation-review-proposed-scores@1' as const,
    rules: 'proposed-rules' as const,
    citationScopeRule: 'undecided' as const,
    semanticClaimSupport: 'pending' as const,
    controlAlarmRule: {
      status: 'proposed' as const,
      primary: 'coherent-fully-bound' as const,
      broader: 'matched-adverse-signal' as const,
    },
    overlap: {
      standard: SPAN_OVERLAP_THRESHOLD,
      containment: SPAN_CONTAINMENT_MIN_OVERLAP,
    },
    plannedAttempts: report.plannedAttempts,
    families,
  };
}

export function score(report: ObservationReport, targets: unknown) {
  return {
    ...evaluate(report, targets),
    mode: 'diagnostic' as const,
    freezeSha256: null,
  };
}

export async function scoreFrozen(
  report: ObservationReport,
  targetBytes: Buffer,
  freezeDirectory: string,
  root?: Parameters<typeof verifyFreezeReceipt>[1],
  environment?: Parameters<typeof verifyFreezeReceipt>[2],
) {
  const frozen = await verifyFreezeReceipt(freezeDirectory, root, environment);
  const { manifest, sha256 } = frozen;
  requireAttemptInventory(manifest.recipe.attempts, report.attempts);
  const inputs = manifest.scoringInputs;
  if (
    report.freezeSha256 !== sha256 ||
    report.mode !== manifest.mode ||
    report.plan.sha256 !== inputs.operatorPlan.sha256 ||
    report.plan.bytes !== inputs.operatorPlan.bytes
  ) {
    throw new Error('FROZEN_OBSERVATION_RECEIPT');
  }
  requirePinnedBytes(targetBytes, inputs.targets, 'TARGET_PLAN');
  const targets = targetPlan.parse(JSON.parse(decode(targetBytes)));
  for (const row of report.attempts) {
    const family = inputs.families.find(({ id }) => id === row.draftId)!;
    if (
      row.revision !== family.revision ||
      row.draftSha256 !== family.draftSha256 ||
      row.sourceSnapshotSha256 !== family.sourceSnapshotSha256 ||
      row.paragraphInventorySha256 !==
        manifest.families.find(({ id }) => id === row.draftId)?.inventory
          .sha256 ||
      row.citedPairsSha256 !== family.citedPairsSha256 ||
      row.planned.citedClaims !== family.citedPairIds.length
    )
      throw new Error('FROZEN_OBSERVATION_BINDING');
    for (const final of [row.firstFinal, row.relayAcceptedFinal]) {
      const view = final?.observations;
      if (view?.status !== 'valid') continue;
      const ids = [
        ...view.citedClaims.reportedPairIds,
        ...view.checks.flatMap((check) =>
          check.status === 'located'
            ? [
                ...check.citationBinding.pairIds,
                ...check.citationBinding.candidateIds,
              ]
            : [],
        ),
      ];
      if (
        view.citedClaims.planned !== family.citedPairIds.length ||
        ids.some((id) => !family.citedPairIds.includes(id))
      ) {
        throw new Error('FROZEN_OBSERVATION_CITED_PAIRS');
      }
    }
  }
  for (const family of targets.families) {
    const bound = inputs.families.find(({ id }) => id === family.draftId);
    if (
      !bound ||
      family.id !== bound.id ||
      family.slots.some(
        (slot) =>
          slot.status === 'applicable' &&
          slot.citedPairIds.some((id) => !bound.citedPairIds.includes(id)),
      )
    )
      throw new Error('FROZEN_TARGET_CITED_PAIRS');
  }
  const reconverted = await reconvertFrozen(frozen, root);
  // Compare the serialized representation because observations can also arrive from JSON.
  if (
    !isDeepStrictEqual(
      JSON.parse(JSON.stringify(report)),
      JSON.parse(JSON.stringify(reconverted)),
    )
  ) {
    throw new Error('FROZEN_OBSERVATIONS_DIFFER_FROM_CAPTURES');
  }
  return {
    ...evaluate(reconverted, targets),
    mode: manifest.mode,
    freezeSha256: sha256,
  };
}

export type ScoreReport =
  ReturnType<typeof score> | Awaited<ReturnType<typeof scoreFrozen>>;
