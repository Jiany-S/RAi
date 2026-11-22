import {
  brierScore,
  expectedCalibrationError,
  type Prediction,
} from '../../../metrics/calibration.js';
import type { ItemKind, RunUsage } from '../schema.js';
import {
  e2Kinds,
  flaggedAt,
  isControl,
  isError,
  rightAt,
  type ScoredItem,
} from './match.js';

// Metrics over pooled scored items. Every function here is pure.

export const ratio = (num: number, den: number): number | null =>
  den === 0 ? null : num / den;

export const recallGroups = [
  'E1',
  ...e2Kinds,
  'E2',
  'E3',
  'E4',
  'all',
] as const;
export type RecallGroup = (typeof recallGroups)[number];
export const repairGroups = [...recallGroups, 'repair-target'] as const;
export type RepairGroup = (typeof repairGroups)[number];
export const repairOverall: RepairGroup = 'all';

/** Which kinds a group covers. 'all' means every error kind (plus repair targets for repair). */
export function inGroup(
  kind: ItemKind,
  group: RepairGroup,
  forRepair = false,
): boolean {
  if (group === 'all')
    return isError(kind) || (forRepair && kind === 'repair-target');
  if (group === 'E2') return (e2Kinds as readonly ItemKind[]).includes(kind);
  return kind === group;
}

export interface Counts {
  num: number;
  den: number;
}
export const rate = ({ num, den }: Counts): number | null => ratio(num, den);

const count = (
  items: readonly ScoredItem[],
  test: (item: ScoredItem) => boolean,
) => items.filter(test).length;

export interface RecallValue {
  right: number | null;
  any: number | null;
}
export interface FalseAlarm {
  control: number | null;
  hardControl: number | null;
  allControls: number | null;
}
export interface RepairValue {
  all: number | null;
  flagged: number | null;
}
export interface FixedRecall {
  target: number;
  reachable: boolean;
  threshold: number | null;
  recall: number | null;
  falseAlarm: number | null;
}
export interface RunMetrics {
  recall: Record<RecallGroup, RecallValue>;
  falseAlarm: FalseAlarm;
  fixedRecall: FixedRecall;
  repair: Record<RepairGroup, RepairValue>;
  coverage: number | null;
  calibration: { ece: number | null; brier: number | null; n: number };
}

/** All-error right-label recall at a threshold, as counts. */
export function recallCounts(
  items: readonly ScoredItem[],
  threshold = 0,
): Counts {
  const errors = items.filter((item) => isError(item.kind));
  return {
    num: count(errors, (item) => rightAt(item, threshold)),
    den: errors.length,
  };
}

/** Share of `control` items flagged with any label, as counts. */
export function falseAlarmCounts(
  items: readonly ScoredItem[],
  threshold = 0,
  kinds: readonly ItemKind[] = ['control'],
): Counts {
  const controls = items.filter((item) => kinds.includes(item.kind));
  return {
    num: count(controls, (item) => flaggedAt(item, threshold)),
    den: controls.length,
  };
}

/** Overall repair accuracy (every error kind and repair targets), as counts. */
export function repairCounts(items: readonly ScoredItem[]): Counts {
  const scored = items.filter((item) => inGroup(item.kind, 'all', true));
  return {
    num: count(scored, (item) => item.repair === true),
    den: scored.length,
  };
}

/**
 * Lowest control false-alarm rate among thresholds whose all-error recall is
 * at least the target. Candidate thresholds are the distinct probabilities of
 * flagged items plus +Infinity (only probability-free verdicts flagged).
 * Ties go to higher recall, then to the higher threshold.
 */
export function falseAlarmAtRecall(
  items: readonly ScoredItem[],
  target: number,
): FixedRecall {
  const thresholds = [
    ...new Set(
      items
        .filter((item) => item.flagged && item.probability !== null)
        .map((item) => item.probability!),
    ),
    Number.POSITIVE_INFINITY,
  ].sort((a, b) => a - b);
  let chosen: { threshold: number; recall: number; falseAlarm: number } | null =
    null;
  for (const threshold of thresholds) {
    const recall = rate(recallCounts(items, threshold));
    const falseAlarm = rate(falseAlarmCounts(items, threshold));
    if (recall === null || falseAlarm === null || recall < target - 1e-12)
      continue;
    if (
      chosen === null ||
      falseAlarm < chosen.falseAlarm ||
      (falseAlarm === chosen.falseAlarm && recall >= chosen.recall)
    )
      chosen = { threshold, recall, falseAlarm };
  }
  return chosen
    ? {
        target,
        reachable: true,
        threshold: Number.isFinite(chosen.threshold) ? chosen.threshold : null,
        recall: chosen.recall,
        falseAlarm: chosen.falseAlarm,
      }
    : {
        target,
        reachable: false,
        threshold: null,
        recall: null,
        falseAlarm: null,
      };
}

export function calibrationPredictions(
  items: readonly ScoredItem[],
): Prediction[] {
  return items
    .filter(
      (item) =>
        (isError(item.kind) || isControl(item.kind)) &&
        item.calibration !== null,
    )
    .map((item) => ({
      probability: item.calibration!,
      outcome: isError(item.kind) ? 1 : 0,
    }));
}

/** Metrics for one run, with items pooled across every paper in the run. */
export function runMetrics(
  items: readonly ScoredItem[],
  targetRecall: number,
): RunMetrics {
  const recall = Object.fromEntries(
    recallGroups.map((group) => {
      const of = items.filter((item) => inGroup(item.kind, group));
      return [
        group,
        {
          right: ratio(
            count(of, (item) => rightAt(item, 0)),
            of.length,
          ),
          any: ratio(
            count(of, (item) => flaggedAt(item, 0)),
            of.length,
          ),
        },
      ];
    }),
  ) as Record<RecallGroup, RecallValue>;
  const repair = Object.fromEntries(
    repairGroups.map((group) => {
      const of = items.filter((item) => inGroup(item.kind, group, true));
      const flagged = of.filter((item) => flaggedAt(item, 0));
      return [
        group,
        {
          all: ratio(
            count(of, (item) => item.repair === true),
            of.length,
          ),
          flagged: ratio(
            count(flagged, (item) => item.repair === true),
            flagged.length,
          ),
        },
      ];
    }),
  ) as Record<RepairGroup, RepairValue>;
  const predictions = calibrationPredictions(items);
  return {
    recall,
    falseAlarm: {
      control: rate(falseAlarmCounts(items)),
      hardControl: rate(falseAlarmCounts(items, 0, ['hard-control'])),
      allControls: rate(
        falseAlarmCounts(items, 0, ['control', 'hard-control']),
      ),
    },
    fixedRecall: falseAlarmAtRecall(items, targetRecall),
    repair,
    coverage: ratio(
      count(items, (item) => item.covered),
      items.length,
    ),
    calibration: {
      ece: expectedCalibrationError(predictions, 15),
      brier: brierScore(predictions),
      n: predictions.length,
    },
  };
}

/** Mean of the known values; null when none is known. */
export function mean(values: readonly (number | null)[]): number | null {
  const known = values.filter((value): value is number => value !== null);
  return known.length === 0
    ? null
    : known.reduce((sum, value) => sum + value, 0) / known.length;
}

/** Mean of the values, or null (unknown) as soon as any value is unknown. */
export function strictMean(values: readonly (number | null)[]): number | null {
  if (values.length === 0 || values.some((value) => value === null))
    return null;
  return mean(values);
}

export function strictMedian(
  values: readonly (number | null)[],
): number | null {
  if (values.length === 0 || values.some((value) => value === null))
    return null;
  const sorted = (values as number[]).slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export interface AveragedMetrics extends Omit<
  RunMetrics,
  'fixedRecall' | 'calibration'
> {
  runs: number;
  fixedRecall: FixedRecall & { runsReachable: number };
  calibration: { ece: number | null; brier: number | null; n: number };
}

/** Headline numbers: the mean of each per-run metric over the runs. */
export function averageRuns(runs: readonly RunMetrics[]): AveragedMetrics {
  if (runs.length === 0) throw new Error('NO_RUNS');
  const pick = <T>(f: (run: RunMetrics) => T) => runs.map(f);
  const reachable = runs.filter((run) => run.fixedRecall.reachable);
  const allReachable = reachable.length === runs.length;
  return {
    runs: runs.length,
    recall: Object.fromEntries(
      recallGroups.map((group) => [
        group,
        {
          right: mean(pick((run) => run.recall[group].right)),
          any: mean(pick((run) => run.recall[group].any)),
        },
      ]),
    ) as Record<RecallGroup, RecallValue>,
    falseAlarm: {
      control: mean(pick((run) => run.falseAlarm.control)),
      hardControl: mean(pick((run) => run.falseAlarm.hardControl)),
      allControls: mean(pick((run) => run.falseAlarm.allControls)),
    },
    fixedRecall: {
      target: runs[0]!.fixedRecall.target,
      reachable: allReachable,
      runsReachable: reachable.length,
      threshold: allReachable
        ? mean(reachable.map((run) => run.fixedRecall.threshold))
        : null,
      recall: allReachable
        ? mean(reachable.map((run) => run.fixedRecall.recall))
        : null,
      falseAlarm: allReachable
        ? mean(reachable.map((run) => run.fixedRecall.falseAlarm))
        : null,
    },
    repair: Object.fromEntries(
      repairGroups.map((group) => [
        group,
        {
          all: mean(pick((run) => run.repair[group].all)),
          flagged: mean(pick((run) => run.repair[group].flagged)),
        },
      ]),
    ) as Record<RepairGroup, RepairValue>,
    coverage: mean(pick((run) => run.coverage)),
    calibration: {
      ece: mean(pick((run) => run.calibration.ece)),
      brier: mean(pick((run) => run.calibration.brier)),
      n: Math.max(...pick((run) => run.calibration.n)),
    },
  };
}

export interface CostSummary {
  files: number;
  usdMean: number | null;
  usdMedian: number | null;
  secondsMean: number | null;
  secondsMedian: number | null;
  inputTokens: number | null;
  cachedInputTokens: number | null;
  outputTokens: number | null;
}

/** Per-paper cost; a missing output makes usage unknown for that paper/run. */
export function costSummary(usages: readonly (RunUsage | null)[]): CostSummary {
  const total = (values: (number | null)[]) =>
    values.length === 0 || values.some((value) => value === null)
      ? null
      : (values as number[]).reduce((sum, value) => sum + value, 0);
  return {
    files: usages.filter((usage) => usage !== null).length,
    usdMean: strictMean(usages.map((usage) => usage?.usd ?? null)),
    usdMedian: strictMedian(usages.map((usage) => usage?.usd ?? null)),
    secondsMean: strictMean(usages.map((usage) => usage?.seconds ?? null)),
    secondsMedian: strictMedian(usages.map((usage) => usage?.seconds ?? null)),
    inputTokens: total(usages.map((usage) => usage?.inputTokens ?? null)),
    cachedInputTokens: total(
      usages.map((usage) => usage?.cachedInputTokens ?? null),
    ),
    outputTokens: total(usages.map((usage) => usage?.outputTokens ?? null)),
  };
}

/** Cohen's kappa for two binary raters; null when chance agreement is 1. */
export function cohenKappa(
  a: readonly boolean[],
  b: readonly boolean[],
): number | null {
  if (a.length !== b.length) throw new Error('KAPPA_LENGTH_MISMATCH');
  if (a.length === 0) return null;
  const n = a.length;
  const observed = a.filter((value, i) => value === b[i]).length / n;
  const pa = a.filter(Boolean).length / n,
    pb = b.filter(Boolean).length / n;
  const chance = pa * pb + (1 - pa) * (1 - pb);
  return chance === 1 ? null : (observed - chance) / (1 - chance);
}

/** Flag decisions per item id for one run of one paper. */
export type Decisions = ReadonlyMap<string, boolean>;

export interface Agreement {
  /** Share of items with the same decision in every run; null with < 2 runs. */
  identical: number | null;
  /** Mean pairwise kappa over run pairs, items pooled across papers. */
  kappa: number | null;
  papers: number;
}

/**
 * Run-to-run agreement. `papers` maps a paper/view to its runs (run number to
 * decisions). Only papers with at least two runs take part.
 */
export function agreement(
  papers: ReadonlyMap<string, ReadonlyMap<number, Decisions>>,
): Agreement {
  let same = 0,
    total = 0,
    used = 0;
  const pairs = new Map<string, { a: boolean[]; b: boolean[] }>();
  for (const runs of papers.values()) {
    if (runs.size < 2) continue;
    used++;
    const numbers = [...runs.keys()].sort((x, y) => x - y);
    const first = runs.get(numbers[0]!)!;
    for (const id of first.keys()) {
      total++;
      if (numbers.every((n) => runs.get(n)!.get(id) === first.get(id))) same++;
    }
    for (let i = 0; i < numbers.length; i++)
      for (let j = i + 1; j < numbers.length; j++) {
        const key = `${numbers[i]}-${numbers[j]}`;
        const pair = pairs.get(key) ?? { a: [], b: [] };
        const x = runs.get(numbers[i]!)!,
          y = runs.get(numbers[j]!)!;
        for (const id of x.keys()) {
          pair.a.push(x.get(id)!);
          pair.b.push(y.get(id) ?? false);
        }
        pairs.set(key, pair);
      }
  }
  if (used === 0) return { identical: null, kappa: null, papers: 0 };
  return {
    identical: ratio(same, total),
    kappa: mean([...pairs.values()].map(({ a, b }) => cohenKappa(a, b))),
    papers: used,
  };
}

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Whether any fetched URL names the paper itself: arxiv.org/abs/<id> or
 * arxiv.org/pdf/<id>, or the bare ID followed by a version or the end of the
 * string. Case-insensitive. Fixture IDs never leak.
 */
export function leaks(
  paperId: string,
  fetchedUrls: readonly string[],
): boolean {
  if (paperId.startsWith('fixture-')) return false;
  const id = escapeRegExp(paperId);
  const pattern = new RegExp(
    String.raw`arxiv\.org/(?:abs|pdf)/${id}(?![0-9])|(?<![0-9.])${id}(?:v[0-9]+(?![0-9])|$)`,
    'i',
  );
  return fetchedUrls.some((url) => pattern.test(url));
}
