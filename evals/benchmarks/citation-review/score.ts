import { workIdentifiers } from '../../../src/references/audit/evidence.js';
import type { Gap } from '../../../src/references/audit/scan.js';
import type { ReviewSessions } from '../../../src/review-ui/service.js';
import type { CitationReviewCase, CitationReviewLabels } from './schema.js';

export const SCORE_VERSION = 'citation-review-score@1';
export const SPAN_OVERLAP_THRESHOLD = 0.5;
export const SPAN_CONTAINMENT_MIN_OVERLAP = 0.25;

type Report = ReturnType<ReviewSessions['report']>;
type Evidence = Report['evidence'][number];
type Label = CitationReviewLabels['labels'][number];
type LabelKind = Label['kind'];
type FindingKind = Gap['kind'];
type Source = NonNullable<Label['expectedSource']>;

export interface ClaimSpan {
  file: string;
  start: number;
  end: number;
}

export interface VerificationRecord extends ClaimSpan {
  claim: string;
  citedKey: string;
  support: Evidence['support'];
  identity: Evidence['identity'];
  scope: Evidence['scope'];
  citationVerdict?: 'appropriate' | 'wrong-work' | 'unsure';
}

export interface RunRecord {
  condition: 'generic' | 'rai';
  reason: string;
  report: Report;
  verification?: readonly VerificationRecord[];
  usage: { inputTokens: number; outputTokens: number };
  usd: number | null;
  elapsedMs: number;
  toolCalls: number;
  toolErrors: number;
}

export interface CaseRun {
  reviewCase: CitationReviewCase;
  labels: CitationReviewLabels;
  run: RunRecord;
}

type KindRule =
  | { track: 'gap'; findings: readonly FindingKind[] }
  | {
      track: 'support';
      correct: 'wrong-work' | 'unsupported' | 'partially-supported';
    }
  | { track: 'control'; verify: boolean };

const gaps = ['uncited-claim', 'possible-omission'] as const;
const credit = ['missing-credit', 'original-attribution'] as const;
const findingKindGroups = {
  uncitedClaimOrPossibleOmission: gaps,
  missingCreditOrOriginalAttribution: credit,
  partialClaim: ['partial-claim'],
} satisfies Record<string, readonly FindingKind[]>;

const gapLabelKinds = [
  'natural-gap',
  'unmarked-removal',
  'attribution-error',
  'secondary-credit',
] as const;

export const KIND_MAPPING: Readonly<Record<LabelKind, KindRule>> = {
  'natural-gap': { track: 'gap', findings: gaps },
  'unmarked-removal': { track: 'gap', findings: gaps },
  'attribution-error': { track: 'gap', findings: credit },
  'secondary-credit': { track: 'gap', findings: credit },
  'wrong-citation': { track: 'support', correct: 'wrong-work' },
  'unsupported-claim': { track: 'support', correct: 'unsupported' },
  'inflated-claim': { track: 'support', correct: 'partially-supported' },
  'own-result': { track: 'control', verify: false },
  'common-knowledge': { track: 'control', verify: false },
  'nearby-attribution': { track: 'control', verify: false },
  'valid-synthesis': { track: 'control', verify: true },
  'correctly-supported': { track: 'control', verify: true },
};

/** Eligible half-open spans are ranked by intersection over union, including contained spans. */
export function spanOverlap(
  left: ClaimSpan,
  right: ClaimSpan,
  overlapThreshold = SPAN_OVERLAP_THRESHOLD,
): number | null {
  if (
    left.file !== right.file ||
    left.end <= left.start ||
    right.end <= right.start
  )
    return null;
  const intersection =
    Math.min(left.end, right.end) - Math.max(left.start, right.start);
  if (intersection <= 0) return null;
  const overlap =
    intersection /
    (Math.max(left.end, right.end) - Math.min(left.start, right.start));
  const contained =
    intersection === Math.min(left.end - left.start, right.end - right.start);
  const minimum = contained ? SPAN_CONTAINMENT_MIN_OVERLAP : overlapThreshold;
  return overlap >= minimum ? overlap : null;
}

function matchSpans<T extends ClaimSpan>(
  records: readonly T[],
  labels: readonly Label[],
  compatible: (record: T, label: Label) => boolean,
  overlapThreshold: number,
) {
  const edges: { record: T; label: Label; overlap: number }[] = [];
  for (const record of records) {
    for (const label of labels) {
      if (!compatible(record, label)) continue;
      const overlap = spanOverlap(record, label, overlapThreshold);
      if (overlap !== null) edges.push({ record, label, overlap });
    }
  }
  // Stable sort breaks equal-overlap ties by record order, then label order.
  edges.sort((left, right) => right.overlap - left.overlap);
  const byRecord = new Map<T, Label>();
  const byLabel = new Map<Label, T>();
  for (const { record, label } of edges) {
    if (byRecord.has(record) || byLabel.has(label)) continue;
    byRecord.set(record, label);
    byLabel.set(label, record);
  }
  return { byRecord, byLabel };
}

function supportsControl(label: Label) {
  const rule = KIND_MAPPING[label.kind];
  return rule.track === 'control' && rule.verify;
}

function keyedVerification(record: VerificationRecord, label: Label) {
  return label.citedKeys?.includes(record.citedKey) === true;
}

function kindCorrect(finding: Gap, label: Label) {
  const rule = KIND_MAPPING[label.kind];
  return rule.track === 'gap' && rule.findings.includes(finding.kind);
}

function verificationOutcome(
  label: Label,
  record: VerificationRecord | undefined,
) {
  const rule = KIND_MAPPING[label.kind];
  if (!record || rule.track !== 'support') return 'unchecked';
  const { support, citationVerdict } = record;
  if (rule.correct === 'wrong-work') {
    if (citationVerdict === 'wrong-work') return 'correct';
    if (support === 'unsupported') return 'support-only';
  } else if (support === rule.correct) {
    return 'correct';
  } else if (support === 'unsupported' || support === 'partially-supported') {
    return 'detected';
  }
  if (support === 'not-enough-evidence' || support === 'not-assessed')
    return support;
  return 'disagreed';
}

function onlyDisputed<T extends ClaimSpan>(
  record: T,
  primary: readonly Label[],
  disputed: readonly Label[],
  compatible: (record: T, label: Label) => boolean,
  overlapThreshold: number,
) {
  const hits = (label: Label) =>
    compatible(record, label) &&
    spanOverlap(record, label, overlapThreshold) !== null;
  return disputed.some(hits) && !primary.some(hits);
}

function matchesSource(evidence: Evidence, source: Source) {
  if (!evidence.record) return false;
  const identifiers = workIdentifiers(evidence.record);
  if (source.kind === 'doi') {
    // The report supplies a DOI but no independent version qualifier for it.
    return (
      source.version === undefined &&
      identifiers.includes('doi:' + source.doi.toLowerCase())
    );
  }
  const base = 'arxiv:' + source.arxivId.toLowerCase();
  const version = base + 'v' + source.version;
  if (identifiers.includes(version)) return true;
  // Selected passages can bind an exact version of an otherwise unversioned record.
  return (
    identifiers.includes(base) &&
    !identifiers.some((id) => id.startsWith(base + 'v')) &&
    evidence.inspectedWork?.toLowerCase() === version
  );
}

function previewOutcome(
  label: Label | undefined,
  evidence: Evidence | undefined,
) {
  if (!label || KIND_MAPPING[label.kind].track !== 'gap' || !evidence)
    return 'uncredited';
  if (
    evidence.identity !== 'verified' ||
    evidence.support !== 'supported' ||
    evidence.scope === 'none'
  )
    return 'uncredited';
  if (label.expectedSource && matchesSource(evidence, label.expectedSource))
    return 'exact';
  return label.acceptableAlternatives.some((source) =>
    matchesSource(evidence, source),
  )
    ? 'alternative'
    : 'uncredited';
}

const identityStates = ['verified', 'ambiguous', 'unverified'] as const;

function observe(
  { reviewCase, labels, run }: CaseRun,
  includeDisputed: boolean,
  overlapThreshold: number,
) {
  if (reviewCase.caseId !== labels.caseId)
    throw new Error('SCORE_CASE_LABEL_MISMATCH');
  const disputed = labels.labels.filter(
    ({ adjudication }) => adjudication === 'disputed',
  );
  const primary = includeDisputed
    ? labels.labels
    : labels.labels.filter(({ adjudication }) => adjudication !== 'disputed');
  const excluded = includeDisputed ? [] : disputed;
  const gapLabels = primary.filter(
    ({ kind }) => KIND_MAPPING[kind].track === 'gap',
  );
  const supportLabels = primary.filter(
    ({ kind }) => KIND_MAPPING[kind].track === 'support',
  );
  const controls = primary.filter(
    ({ kind }) => KIND_MAPPING[kind].track === 'control',
  );
  const gapTargets = primary.filter(
    ({ kind }) => KIND_MAPPING[kind].track !== 'support',
  );
  const isVerificationTarget = (label: Label) =>
    KIND_MAPPING[label.kind].track === 'support' || supportsControl(label);
  const verificationTargets = primary.filter(isVerificationTarget);
  const excludedVerificationTargets = excluded.filter(isVerificationTarget);
  const excludedGapTargets = excluded.filter(
    ({ kind }) => KIND_MAPPING[kind].track !== 'support',
  );
  const findings = run.report.findings.map(({ gap }) => gap);
  const gapMatches = matchSpans(
    findings,
    gapTargets,
    () => true,
    overlapThreshold,
  );
  const verificationRecords = run.verification ?? [];
  const verificationMatches = matchSpans(
    verificationRecords,
    verificationTargets,
    keyedVerification,
    overlapThreshold,
  );
  // Unlabelled flags have no assigned ground truth, so they are excluded from false alarms.
  const unlabelledFlags = verificationRecords.filter(
    (record) =>
      (record.support === 'unsupported' ||
        record.support === 'partially-supported' ||
        record.citationVerdict === 'wrong-work') &&
      !verificationMatches.byRecord.has(record) &&
      !onlyDisputed(
        record,
        verificationTargets,
        excludedVerificationTargets,
        keyedVerification,
        overlapThreshold,
      ),
  ).length;
  const ignoredFindings = new Set(
    findings
      .filter(
        (finding) =>
          !gapMatches.byRecord.has(finding) &&
          onlyDisputed(
            finding,
            gapTargets,
            excludedGapTargets,
            () => true,
            overlapThreshold,
          ),
      )
      .map(({ id }) => id),
  );
  const evidenceByClaim = new Map<string, Evidence[]>();
  const evidenceById = new Map(
    run.report.evidence.map((evidence) => [evidence.id, evidence]),
  );
  for (const evidence of run.report.evidence) {
    if (evidence.revision !== run.report.revision) continue;
    const candidates = evidenceByClaim.get(evidence.claimId) ?? [];
    candidates.push(evidence);
    evidenceByClaim.set(evidence.claimId, candidates);
  }
  const failed =
    run.reason !== 'finished' ||
    run.report.coverage.status === 'partial' ||
    run.toolErrors > 0;
  const findingOutcomes = findings
    .filter(({ id }) => !ignoredFindings.has(id))
    .map((finding) => {
      const label = gapMatches.byRecord.get(finding);
      return {
        kind: finding.kind,
        detected:
          label !== undefined && KIND_MAPPING[label.kind].track === 'gap',
        correct: label !== undefined && kindCorrect(finding, label),
      };
    });
  const gapOutcomes = gapLabels.map((label) => {
    const finding = gapMatches.byLabel.get(label);
    const evidence = finding ? (evidenceByClaim.get(finding.id) ?? []) : [];
    return {
      kind: label.kind,
      failed,
      detected: finding !== undefined,
      correct: finding !== undefined && kindCorrect(finding, label),
      matched: finding !== undefined,
      evidence,
      identity:
        identityStates.find((state) =>
          evidence.some(({ identity }) => identity === state),
        ) ?? 'noEvidence',
    };
  });
  const supportOutcomes = supportLabels.map((label) => ({
    outcome: verificationOutcome(label, verificationMatches.byLabel.get(label)),
    kind: label.kind,
    failed,
  }));
  const controlOutcomes = controls.map((label) => {
    const support = verificationMatches.byLabel.get(label)?.support;
    const finding = gapMatches.byLabel.has(label);
    const verification =
      support === 'unsupported' || support === 'partially-supported';
    return {
      finding,
      verification,
      verificationEligible: supportsControl(label),
      falseAlarm: finding || verification,
    };
  });
  const labelByClaim = new Map(
    [...gapMatches.byRecord].map(([finding, label]) => [finding.id, label]),
  );
  const previewOutcomes = run.report.previews
    .filter(({ claimId }) => !ignoredFindings.has(claimId))
    .map((preview) => {
      const evidence = evidenceById.get(preview.evidenceId);
      return previewOutcome(
        labelByClaim.get(preview.claimId),
        evidence?.claimId === preview.claimId &&
          evidence.revision === run.report.revision
          ? evidence
          : undefined,
      );
    });
  return {
    family: reviewCase.paperFamilyId,
    run,
    failed,
    disputed: disputed.length,
    findingOutcomes,
    gapOutcomes,
    supportOutcomes,
    unlabelledFlags,
    controlOutcomes,
    previewOutcomes,
  };
}

type Observation = ReturnType<typeof observe>;

function count(numerator: number, denominator: number) {
  return {
    numerator,
    denominator,
    value: denominator === 0 ? null : numerator / denominator,
  };
}

function rate<T>(items: readonly T[], predicate: (item: T) => boolean) {
  return count(items.filter(predicate).length, items.length);
}

function detectionRates(
  items: readonly { detected: boolean; correct: boolean }[],
) {
  return {
    detected: rate(items, ({ detected }) => detected),
    kindCorrect: rate(items, ({ correct }) => correct),
  };
}

function recallRate<T extends { failed: boolean }>(
  items: readonly T[],
  detected: (item: T) => boolean,
) {
  return {
    endToEnd: rate(items, (item) => !item.failed && detected(item)),
    observed: rate(items, detected),
  };
}

function recallRates(
  items: readonly { failed: boolean; detected: boolean; correct: boolean }[],
) {
  const detected = recallRate(items, (item) => item.detected);
  const kindCorrect = recallRate(items, (item) => item.correct);
  return {
    endToEnd: {
      detected: detected.endToEnd,
      kindCorrect: kindCorrect.endToEnd,
    },
    observed: {
      detected: detected.observed,
      kindCorrect: kindCorrect.observed,
    },
  };
}

function summarize(observations: readonly Observation[]) {
  const findings = observations.flatMap(
    ({ findingOutcomes }) => findingOutcomes,
  );
  const gaps = observations.flatMap(({ gapOutcomes }) => gapOutcomes);
  const support = observations.flatMap(
    ({ supportOutcomes }) => supportOutcomes,
  );
  const controls = observations.flatMap(
    ({ controlOutcomes }) => controlOutcomes,
  );
  const previews = observations.flatMap(
    ({ previewOutcomes }) => previewOutcomes,
  );
  const matched = gaps.filter(({ matched }) => matched);
  const evidence = matched.flatMap((item) => item.evidence);
  const known = observations.flatMap(({ run }) =>
    run.usd === null ? [] : [run.usd],
  );
  const sum = (value: (item: Observation) => number) =>
    observations.reduce((total, item) => total + value(item), 0);

  return {
    runs: observations.length,
    disputedLabels: sum(({ disputed }) => disputed),
    paragraphCoverage: count(
      sum(({ run }) => run.report.coverage.assessed),
      sum(({ run }) => run.report.coverage.total),
    ),
    gap: {
      precision: detectionRates(findings),
      precisionByFindingKind: Object.fromEntries(
        Object.entries(findingKindGroups).map(([name, kinds]) => [
          name,
          detectionRates(
            findings.filter(({ kind }) =>
              kinds.some((member) => member === kind),
            ),
          ),
        ]),
      ),
      recall: recallRates(gaps),
      recallByLabelType: Object.fromEntries(
        gapLabelKinds.map((kind) => [
          kind,
          recallRates(gaps.filter((outcome) => outcome.kind === kind)),
        ]),
      ),
      falseAlarms: rate(controls, ({ falseAlarm }) => falseAlarm),
      findingFalseAlarms: rate(controls, ({ finding }) => finding),
      verificationFalseAlarms: rate(
        controls.filter(({ verificationEligible }) => verificationEligible),
        ({ verification }) => verification,
      ),
    },
    sourceIdentity: {
      byMatchedFinding: {
        verified: rate(matched, ({ identity }) => identity === 'verified'),
        ambiguous: rate(matched, ({ identity }) => identity === 'ambiguous'),
        unverified: rate(matched, ({ identity }) => identity === 'unverified'),
        noEvidence: rate(matched, ({ identity }) => identity === 'noEvidence'),
      },
      byEvidenceRecord: {
        verified: rate(evidence, ({ identity }) => identity === 'verified'),
        ambiguous: rate(evidence, ({ identity }) => identity === 'ambiguous'),
        unverified: rate(evidence, ({ identity }) => identity === 'unverified'),
      },
    },
    claimCitationVerification: {
      detected: recallRate(
        support,
        ({ outcome }) => outcome === 'detected' || outcome === 'correct',
      ),
      kindCorrectAgreement: recallRate(
        support,
        ({ outcome }) => outcome === 'correct',
      ),
      unlabelledFlags: count(
        sum(({ unlabelledFlags }) => unlabelledFlags),
        sum(({ run }) => run.verification?.length ?? 0),
      ),
      wrongCitationSupportOnly: rate(
        support.filter(({ kind }) => kind === 'wrong-citation'),
        ({ outcome }) => outcome === 'support-only',
      ),
      notEnoughEvidence: rate(
        support,
        ({ outcome }) => outcome === 'not-enough-evidence',
      ),
      notAssessed: rate(support, ({ outcome }) => outcome === 'not-assessed'),
      unchecked: rate(support, ({ outcome }) => outcome === 'unchecked'),
    },
    supportedSuggestions: {
      precision: rate(
        previews,
        (outcome) => outcome === 'exact' || outcome === 'alternative',
      ),
      exactRecovery: rate(previews, (outcome) => outcome === 'exact'),
      acceptableAlternative: rate(
        previews,
        (outcome) => outcome === 'alternative',
      ),
    },
    failures: {
      failedRuns: rate(observations, ({ failed }) => failed),
      nonFinished: rate(observations, ({ run }) => run.reason !== 'finished'),
      partialCoverage: rate(
        observations,
        ({ run }) => run.report.coverage.status === 'partial',
      ),
      runsWithToolErrors: rate(observations, ({ run }) => run.toolErrors > 0),
      byReason: Object.fromEntries(
        [...new Set(observations.map(({ run }) => run.reason))]
          .sort()
          .map((reason) => [
            reason,
            rate(observations, ({ run }) => run.reason === reason),
          ]),
      ),
    },
    usage: {
      inputTokens: sum(({ run }) => run.usage.inputTokens),
      outputTokens: sum(({ run }) => run.usage.outputTokens),
      elapsedMs: sum(({ run }) => run.elapsedMs),
      toolCalls: sum(({ run }) => run.toolCalls),
      toolErrors: sum(({ run }) => run.toolErrors),
      usd: {
        knownTotal: known.length
          ? known.reduce((total, usd) => total + usd, 0)
          : null,
        knownRuns: known.length,
        unknownRuns: observations.length - known.length,
      },
    },
  };
}

export interface ScoreOptions {
  includeDisputed?: boolean;
  /** General overlap threshold. Containment uses its own fixed floor. */
  overlapThreshold?: number;
}

function checkedOverlapThreshold(threshold = SPAN_OVERLAP_THRESHOLD) {
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1)
    throw new Error('INVALID_SCORE_OVERLAP_THRESHOLD');
  return threshold;
}

export function scoreCitationReview(
  input: CaseRun,
  options: ScoreOptions = {},
) {
  const { reviewCase, run } = input;
  const overlapThreshold = checkedOverlapThreshold(options.overlapThreshold);
  return {
    schemaVersion: SCORE_VERSION,
    caseId: reviewCase.caseId,
    paperFamilyId: reviewCase.paperFamilyId,
    condition: run.condition,
    reason: run.reason,
    includesDisputed: options.includeDisputed ?? false,
    overlapThreshold,
    ...summarize([
      observe(input, options.includeDisputed ?? false, overlapThreshold),
    ]),
  };
}

const bootstrapMetrics = [
  'recall',
  'observedRecall',
  'precision',
  'falseAlarmRate',
] as const;
type BootstrapMetric = (typeof bootstrapMetrics)[number];
type Counts = ReturnType<typeof count>;
type FamilyMetrics = Record<BootstrapMetric, Counts>;

function familyCounts(observations: readonly Observation[]): FamilyMetrics {
  // Precision and recall estimates use kind-correct findings.
  const recall = recallRate(
    observations.flatMap(({ gapOutcomes }) => gapOutcomes),
    ({ correct }) => correct,
  );
  return {
    recall: recall.endToEnd,
    observedRecall: recall.observed,
    precision: rate(
      observations.flatMap(({ findingOutcomes }) => findingOutcomes),
      ({ correct }) => correct,
    ),
    falseAlarmRate: rate(
      observations.flatMap(({ controlOutcomes }) => controlOutcomes),
      ({ falseAlarm }) => falseAlarm,
    ),
  };
}

function pooled(families: readonly FamilyMetrics[], metric: BootstrapMetric) {
  let numerator = 0;
  let denominator = 0;
  for (const family of families) {
    numerator += family[metric].numerator;
    denominator += family[metric].denominator;
  }
  return count(numerator, denominator).value;
}

function percentile(values: readonly number[], probability: number) {
  if (!values.length) return null;
  const index = (values.length - 1) * probability;
  const low = values[Math.floor(index)]!;
  const high = values[Math.ceil(index)]!;
  return low + (high - low) * (index % 1);
}

function bootstrap<T>(
  families: readonly T[],
  estimate: (sample: readonly T[], metric: BootstrapMetric) => number | null,
  seed: number,
  resamples: number,
) {
  let state = seed >>> 0;
  const result = {
    recall: [] as number[],
    observedRecall: [] as number[],
    precision: [] as number[],
    falseAlarmRate: [] as number[],
  };
  if (families.length) {
    for (let iteration = 0; iteration < resamples; iteration++) {
      const draw = families.map(() => {
        state = (Math.imul(1664525, state) + 1013904223) >>> 0;
        return families[Math.floor((state / 2 ** 32) * families.length)]!;
      });
      for (const metric of bootstrapMetrics) {
        const value = estimate(draw, metric);
        if (value !== null) result[metric].push(value);
      }
    }
  }
  const interval = (metric: BootstrapMetric) => {
    const values = result[metric].sort((left, right) => left - right);
    return {
      estimate: estimate(families, metric),
      lower: percentile(values, 0.025),
      upper: percentile(values, 0.975),
      validResamples: values.length,
    };
  };
  return {
    paperFamilies: families.length,
    sampleNote: families.length < 10 ? 'small sample' : null,
    seed,
    resamples,
    recall: interval('recall'),
    observedRecall: interval('observedRecall'),
    precision: interval('precision'),
    falseAlarmRate: interval('falseAlarmRate'),
  };
}

export interface AggregateOptions extends ScoreOptions {
  seed?: number;
  resamples?: number;
  /** Optional pairing gate verified by the artifact caller; never filters condition totals. */
  pairedPaperFamilies?: ReadonlySet<string>;
}

export function aggregateCitationReview(
  inputs: readonly CaseRun[],
  options: AggregateOptions = {},
) {
  const { includeDisputed = false, seed = 145, resamples = 2_000 } = options;
  if (
    !Number.isSafeInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff ||
    !Number.isSafeInteger(resamples) ||
    resamples < 1
  )
    throw new Error('INVALID_SCORE_BOOTSTRAP_OPTIONS');

  const overlapThreshold = checkedOverlapThreshold(options.overlapThreshold);
  const observations = inputs.map((input) =>
    observe(input, includeDisputed, overlapThreshold),
  );
  function condition(name: RunRecord['condition']) {
    const rows = observations.filter(({ run }) => run.condition === name);
    const grouped = new Map<string, Observation[]>();
    for (const row of rows) {
      const family = grouped.get(row.family);
      if (family) family.push(row);
      else grouped.set(row.family, [row]);
    }
    const families = new Map(
      [...grouped.keys()]
        .sort()
        .map((id) => [id, familyCounts(grouped.get(id)!)]),
    );
    return {
      families,
      result: {
        ...summarize(rows),
        bootstrap: bootstrap([...families.values()], pooled, seed, resamples),
      },
    };
  }
  const generic = condition('generic');
  const rai = condition('rai');
  const paired = [...generic.families.keys()].flatMap((family) => {
    if (options.pairedPaperFamilies && !options.pairedPaperFamilies.has(family))
      return [];
    const onRai = rai.families.get(family);
    return onRai
      ? [{ generic: generic.families.get(family)!, rai: onRai }]
      : [];
  });
  return {
    schemaVersion: SCORE_VERSION,
    includesDisputed: includeDisputed,
    overlapThreshold,
    conditions: { generic: generic.result, rai: rai.result },
    pairedRaiMinusGeneric: bootstrap(
      paired,
      (sample, metric) => {
        const raiValue = pooled(
          sample.map((pair) => pair.rai),
          metric,
        );
        const genericValue = pooled(
          sample.map((pair) => pair.generic),
          metric,
        );
        return raiValue === null || genericValue === null
          ? null
          : raiValue - genericValue;
      },
      seed,
      resamples,
    ),
  };
}
