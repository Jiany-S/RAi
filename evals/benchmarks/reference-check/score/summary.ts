import type { Citation } from '../../../../src/references/latex/index.js';
import { budgetProfile } from '../run/budget.js';
import type { RunIdentity, RunLog } from '../run/log.js';
import {
  chooseOperatingThresholds,
  cutoffOf,
  decisionRates,
  hasScores,
  TARGET_RECALL,
  type OperatingThreshold,
  type ScoreType,
  type Thresholds,
} from '../run/thresholds.js';
import {
  resolverIndexes,
  unreachableReasons,
  type UnreachableReason,
} from '../run/types.js';
import type { GoldManifest, ItemKind, SystemVerdicts } from '../schema.js';
import {
  DEFAULT_BOOTSTRAP_SEED,
  DEFAULT_RESAMPLES,
  pairedBootstrap,
  pairedPower,
  paperBootstrap,
  type BootstrapInterval,
  type PairedPaper,
  type PowerNote,
} from './bootstrap.js';
import {
  flaggedAt,
  isError,
  matchRun,
  rightAt,
  type ScoredItem,
} from './match.js';
import {
  agreement,
  averageRuns,
  costSummary,
  falseAlarmAtRecall,
  falseAlarmCounts,
  inGroup,
  mean,
  ratio,
  recallCounts,
  recallGroups,
  repairCounts,
  repairGroups,
  runMetrics,
  type Agreement,
  type AveragedMetrics,
  type CostSummary,
  type Counts,
  type Decisions,
} from './metrics.js';

// Turns validated gold manifests and verdict files into the report. Pure.

export const DEFAULT_TARGET_RECALL = 0.5;

export interface Issue {
  file: string;
  problem: string;
}

export interface SystemSummary {
  name: string;
  files: number;
  papers: number;
  missingOutputs: number;
  unmatchedVerdicts: number;
  metrics: AveragedMetrics;
  controlStrata?: Record<string, Counts>;
  scoreType?: ScoreType;
  estimands?: ReturnType<typeof measureFalseAlarms>;
  cost: CostSummary;
  agreement: Agreement;
  leak: { rate: number | null; leaked: number | null; files: number };
  failures: {
    unresolved: number;
    skipped: number;
    requests: RunLog['requests'] | null;
    unreachable: Record<UnreachableReason, number> | null;
    blocked: number | null;
    budgetExhausted: number | null;
    overBudget: number | null;
    equalBudgetEligible: boolean | null;
  };
  cache: CacheProvenance[] | null;
}

type CacheProvenance = Pick<
  RunLog,
  'cacheMode' | 'snapshotHash' | 'captureWindow' | 'snapshotOutages'
>;

const runKey = ({ paper, run }: RunIdentity) => `${paper.id}:${run}`;

function exceedsBudget({
  seconds,
  usd,
  inputTokens,
  cachedInputTokens,
  outputTokens,
}: SystemVerdicts['usage']) {
  return (
    seconds > budgetProfile.seconds ||
    (usd ?? 0) > budgetProfile.usd ||
    [inputTokens, cachedInputTokens, outputTokens].some(
      (tokens) => (tokens ?? 0) > budgetProfile.tokens,
    )
  );
}

export const headlineMetrics = [
  'all-error recall',
  'false-alarm rate',
  'repair accuracy',
] as const;
export type HeadlineMetric = (typeof headlineMetrics)[number];

export interface BootstrapRow {
  system: string;
  metric: HeadlineMetric;
  interval: BootstrapInterval;
}

export interface Report {
  view: GoldManifest['view'];
  split: string | null;
  papers: string[];
  items: Partial<Record<ItemKind, number>>;
  groupSizes: Record<string, number>;
  reference: string | null;
  targetRecall: number;
  targetSource: string;
  systems: SystemSummary[];
  bootstrap: {
    seed: number;
    resamples: number;
    rows: BootstrapRow[];
  } | null;
  issues: Issue[];
  thresholds?: Thresholds;
  freezeHash?: string;
  power?: PowerRow[];
  estimandComparisons?: {
    system: string;
    metric: string;
    interval: BootstrapInterval;
  }[];
}

export interface PowerRow {
  system: string;
  reference: string;
  metric: string;
  note: PowerNote;
}

export interface SummaryInput {
  view: GoldManifest['view'];
  split: string | null;
  golds: readonly GoldManifest[];
  citationsByPaper?: ReadonlyMap<string, readonly Citation[]>;
  /** Verdict files already validated and checked to have a gold manifest. */
  runs: readonly SystemVerdicts[];
  runLogs?: readonly RunLog[];
  reference?: string | null;
  seed?: number;
  resamples?: number;
  issues?: readonly Issue[];
  scoreTypes?: ReadonlyMap<string, ScoreType>;
  thresholds?: Thresholds;
  selectThresholds?: boolean;
  freezeHash?: string;
}

interface SystemRuns {
  name: string;
  files: SystemVerdicts[];
  logs: RunLog[];
  /** Per paper, per run number: scored items. */
  byPaper: Map<string, Map<number, ScoredItem[]>>;
  missingOutputs: number;
  unmatchedVerdicts: number;
}

function collect(
  golds: ReadonlyMap<string, GoldManifest>,
  runs: readonly SystemVerdicts[],
  citationsByPaper: SummaryInput['citationsByPaper'],
  logs: readonly RunLog[],
): SystemRuns[] {
  const systems = new Map<string, SystemRuns>();
  const getSystem = (name: string) => {
    const system: SystemRuns = systems.get(name) ?? {
      name,
      files: [],
      logs: [],
      byPaper: new Map(),
      missingOutputs: 0,
      unmatchedVerdicts: 0,
    };
    systems.set(name, system);
    return system;
  };
  for (const log of logs) getSystem(log.system.name).logs.push(log);
  for (const file of runs) {
    const gold = golds.get(file.paper.id);
    if (!gold) throw new Error(`NO_GOLD_FOR ${file.paper.id}`);
    const system = getSystem(file.system.name);
    const matched = matchRun(gold, file, citationsByPaper?.get(file.paper.id));
    system.files.push(file);
    system.unmatchedVerdicts += matched.unmatchedVerdicts;
    const paper =
      system.byPaper.get(file.paper.id) ?? new Map<number, ScoredItem[]>();
    if (paper.has(file.run)) throw new Error(`DUPLICATE_RUN ${file.run}`);
    paper.set(file.run, matched.items);
    system.byPaper.set(file.paper.id, paper);
  }
  return [...systems.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Complete an observed run with uncovered items for every absent paper. */
function includeMissingOutputs(
  system: SystemRuns,
  golds: ReadonlyMap<string, GoldManifest>,
  papers: readonly string[],
  issues: Issue[],
) {
  const runNumbers = [
    ...new Set([...system.files, ...system.logs].map((file) => file.run)),
  ].sort((a, b) => a - b);
  for (const paper of papers) {
    const gold = golds.get(paper)!;
    const runs = system.byPaper.get(paper) ?? new Map<number, ScoredItem[]>();
    for (const run of runNumbers) {
      if (runs.has(run)) continue;
      runs.set(run, matchRun(gold, { references: [] }).items);
      system.missingOutputs++;
      issues.push({
        file: `${system.name}/${paper}/${gold.view}/run-${run}.json`,
        problem:
          'missing verdict output; scored as uncovered with unknown usage',
      });
    }
    system.byPaper.set(paper, runs);
  }
}

/** Items of each run number, pooled across papers. */
function pooledRuns(system: SystemRuns): ScoredItem[][] {
  const byRun = new Map<number, ScoredItem[]>();
  for (const runs of system.byPaper.values())
    for (const [run, items] of runs)
      byRun.set(run, [...(byRun.get(run) ?? []), ...items]);
  return [...byRun.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, items]) => items);
}

export function measureFalseAlarms(
  papers: readonly (readonly ScoredItem[])[],
  scoreType: ScoreType,
  point?: OperatingThreshold,
  bootstrap: { seed?: number; resamples?: number } = {},
) {
  const items = papers.flat();
  const scored = hasScores(scoreType, items);
  const cutoff = point ? cutoffOf(point) : scored ? null : 0;
  const measure = (
    estimate: (items: readonly ScoredItem[]) => {
      recall: number | null;
      falseAlarm: number | null;
    },
  ) => ({
    ...estimate(items),
    interval: paperBootstrap(
      papers,
      (sample) => estimate(sample.flat()).falseAlarm,
      bootstrap,
    ),
  });
  return {
    threshold: point?.status ?? (scored ? 'not frozen' : 'single'),
    cutoff: cutoff === Infinity ? null : cutoff,
    operating:
      cutoff === null ? null : measure((items) => decisionRates(items, cutoff)),
    roc: scored
      ? measure((items) => falseAlarmAtRecall(items, TARGET_RECALL))
      : null,
  };
}

function pairedEstimands(
  systems: readonly SystemRuns[],
  reference: SystemRuns,
  papers: readonly string[],
  points: ReadonlyMap<string, OperatingThreshold>,
  scoreTypes: ReadonlyMap<string, ScoreType>,
  bootstrap: { seed: number; resamples: number },
) {
  const items = (system: SystemRuns, paper: string) =>
    [...system.byPaper.get(paper)!.values()].flat();
  const scored = (system: SystemRuns) =>
    hasScores(scoreTypes.get(system.name) ?? 'none', pooledRuns(system).flat());
  const cutoff = (system: SystemRuns) => {
    const point = points.get(system.name);
    return point ? cutoffOf(point) : scored(system) ? null : 0;
  };
  return systems
    .filter((system) => system !== reference)
    .flatMap((system) => {
      const clusters = papers.map((paper) => ({
        left: items(system, paper),
        right: items(reference, paper),
      }));
      const compare = (
        metric: string,
        left: (items: readonly ScoredItem[]) => number | null,
        right: (items: readonly ScoredItem[]) => number | null,
      ) => ({
        system: system.name,
        metric,
        interval: paperBootstrap(
          clusters,
          (sample) => {
            const sys = left(sample.flatMap(({ left }) => left));
            const ref = right(sample.flatMap(({ right }) => right));
            return sys === null || ref === null ? null : sys - ref;
          },
          bootstrap,
        ),
      });
      const rows = [];
      const a = cutoff(system),
        b = cutoff(reference);
      if (a !== null && b !== null)
        rows.push(
          compare(
            'FA@op',
            (items) => decisionRates(items, a).falseAlarm,
            (items) => decisionRates(items, b).falseAlarm,
          ),
        );
      if (scored(system) && scored(reference)) {
        const roc = (items: readonly ScoredItem[]) =>
          falseAlarmAtRecall(items, TARGET_RECALL).falseAlarm;
        rows.push(compare('FA@R0.7 (ROC)', roc, roc));
      }
      return rows;
    });
}

function paperDecisions(
  runs: Map<number, ScoredItem[]>,
  matches: (item: ScoredItem) => boolean,
  detects: (item: ScoredItem) => boolean,
) {
  const counts = new Map<string, number>();
  for (const items of runs.values())
    for (const item of items.filter(matches))
      counts.set(item.id, (counts.get(item.id) ?? 0) + Number(detects(item)));
  return new Map([...counts].map(([key, count]) => [key, count / runs.size]));
}

function powerRows(
  systems: readonly SystemRuns[],
  reference: SystemRuns,
  papers: readonly string[],
  points: ReadonlyMap<string, OperatingThreshold>,
  scoreTypes: ReadonlyMap<string, ScoreType>,
): PowerRow[] {
  const cutoff = (system: SystemRuns) => {
    const point = points.get(system.name);
    return point
      ? cutoffOf(point)
      : hasScores(
            scoreTypes.get(system.name) ?? 'none',
            pooledRuns(system).flat(),
          )
        ? null
        : 0;
  };
  const referenceCutoff = cutoff(reference);
  return systems
    .filter((system) => system !== reference)
    .flatMap((system) => {
      const threshold = cutoff(system);
      return (
        [
          [
            'control false-alarm rate',
            ({ kind }: ScoredItem) => kind === 'control',
            flaggedAt,
          ],
          [
            'all-error recall',
            ({ kind }: ScoredItem) => isError(kind),
            rightAt,
          ],
        ] as const
      ).map(([metric, matches, detects]) => {
        const clusters = papers.map((paper) => {
          const left = paperDecisions(
            system.byPaper.get(paper)!,
            matches,
            (item) => threshold !== null && detects(item, threshold),
          );
          const right = paperDecisions(
            reference.byPaper.get(paper)!,
            matches,
            (item) =>
              referenceCutoff !== null && detects(item, referenceCutoff),
          );
          return [...left]
            .filter(([key]) => right.has(key))
            .map(([key, rate]) => rate - right.get(key)!);
        });
        const note = pairedPower(clusters);
        return {
          system: system.name,
          reference: reference.name,
          metric,
          note:
            threshold === null || referenceCutoff === null
              ? {
                  ...note,
                  icc: null,
                  designEffect: null,
                  detectableDifference: null,
                }
              : note,
        };
      });
    });
}

const averageCounts = (counts: readonly Counts[]): Counts => ({
  num: mean(counts.map((c) => c.num)) ?? 0,
  den: mean(counts.map((c) => c.den)) ?? 0,
});

const headlineCounts: Record<
  HeadlineMetric,
  (items: readonly ScoredItem[]) => Counts
> = {
  'all-error recall': (items) => recallCounts(items),
  'false-alarm rate': (items) => falseAlarmCounts(items),
  'repair accuracy': (items) => repairCounts(items),
};

function summariseSystem(
  system: SystemRuns,
  targetRecall: number,
): SystemSummary {
  const scored = pooledRuns(system);
  const metrics = averageRuns(
    scored.map((items) => runMetrics(items, targetRecall)),
  );
  const strata: Record<string, Counts> = {};
  for (const item of scored.flat()) {
    const indexed = /^indexed:(\d+)(?: of \d+)?(?:, confirmed:web)?$/.exec(
      item.controlNote ?? '',
    );
    const tags =
      item.kind === 'control'
        ? ['control']
        : indexed
          ? ['hard-control (indexed)', 'indexed:' + indexed[1]]
          : item.controlNote?.startsWith('benign:')
            ? ['benign-control']
            : [];
    for (const tag of tags) {
      const count = (strata[tag] ??= { num: 0, den: 0 });
      count.den++;
      count.num += Number(flaggedAt(item, 0));
    }
  }
  const decisions = new Map<string, Map<number, Decisions>>();
  for (const [paper, runs] of system.byPaper)
    decisions.set(
      paper,
      new Map(
        [...runs].map(([run, items]) => [
          run,
          new Map(items.map((item) => [item.id, flaggedAt(item, 0)])),
        ]),
      ),
    );
  const files = system.files.length + system.missingOutputs;
  const completeLogs = system.logs.length === files;
  const leaked = completeLogs
    ? system.logs.filter((log) => log.leakFlags.length > 0).length
    : null;
  const count = (label: 'unresolved' | 'skipped') =>
    system.files.reduce(
      (sum, file) =>
        sum +
        file.references.filter((reference) => reference.verdict === label)
          .length,
      0,
    );
  const overBudget = new Set([
    ...system.logs.filter((log) => log.overBudget).map(runKey),
    ...system.files.filter((file) => exceedsBudget(file.usage)).map(runKey),
  ]).size;
  const requests: RunLog['requests'] = {
    crossref: 0,
    openalex: 0,
    'semantic-scholar': 0,
    arxiv: 0,
    dblp: 0,
  };
  const unreachable: Record<UnreachableReason, number> = {
    budget: 0,
    'not-in-snapshot': 0,
    blocked: 0,
    upstream: 0,
  };
  const cache = new Map<string, CacheProvenance>();
  let blocked = 0;
  for (const log of system.logs) {
    for (const index of resolverIndexes) requests[index] += log.requests[index];
    for (const reason of unreachableReasons)
      unreachable[reason] += log.unreachable[reason] ?? 0;
    blocked += log.blocked;
    const { cacheMode, snapshotHash, captureWindow, snapshotOutages } = log;
    cache.set(
      JSON.stringify([cacheMode, snapshotHash, captureWindow, snapshotOutages]),
      {
        cacheMode,
        snapshotHash,
        captureWindow,
        snapshotOutages,
      },
    );
  }
  return {
    name: system.name,
    files: system.files.length,
    papers: system.byPaper.size,
    missingOutputs: system.missingOutputs,
    unmatchedVerdicts: system.unmatchedVerdicts,
    metrics,
    ...(Object.keys(strata).some((tag) => tag !== 'control')
      ? { controlStrata: strata }
      : {}),
    cost: costSummary([
      ...system.files.map((file) => file.usage),
      ...Array<null>(system.missingOutputs).fill(null),
    ]),
    agreement: agreement(decisions),
    leak: {
      rate: leaked === null ? null : ratio(leaked, files),
      leaked,
      files,
    },
    failures: {
      unresolved: count('unresolved'),
      skipped: count('skipped'),
      requests: completeLogs ? requests : null,
      unreachable: completeLogs ? unreachable : null,
      blocked: completeLogs ? blocked : null,
      budgetExhausted: completeLogs
        ? system.logs.filter((log) => log.budgetExhausted).length
        : null,
      overBudget: completeLogs ? overBudget : null,
      equalBudgetEligible: overBudget > 0 ? false : completeLogs ? true : null,
    },
    cache: completeLogs ? [...cache.values()] : null,
  };
}

export function summarise(input: SummaryInput): Report {
  const issues = [...(input.issues ?? [])];
  const golds = new Map(input.golds.map((gold) => [gold.paper.id, gold]));
  const papers = [...golds.keys()].sort();
  const systems = collect(
    golds,
    input.runs,
    input.citationsByPaper,
    input.runLogs ?? [],
  );
  for (const system of systems)
    includeMissingOutputs(system, golds, papers, issues);
  const reference = input.reference ?? null;
  const referenceRuns = systems.find((system) => system.name === reference);
  if (reference !== null && !referenceRuns)
    issues.push({
      file: reference,
      problem:
        'reference system has no verdict files; target recall falls back to 0.5',
    });
  const referenceRecall = referenceRuns
    ? averageRuns(
        pooledRuns(referenceRuns).map((items) =>
          runMetrics(items, DEFAULT_TARGET_RECALL),
        ),
      ).recall.all.right
    : null;
  const targetRecall = referenceRecall ?? DEFAULT_TARGET_RECALL;
  const items: Partial<Record<ItemKind, number>> = {};
  for (const gold of input.golds)
    for (const item of gold.items)
      items[item.kind] = (items[item.kind] ?? 0) + 1;
  const allItems = input.golds.flatMap((gold) => gold.items);
  const groupSizes: Record<string, number> = {};
  for (const group of recallGroups)
    groupSizes[group] = allItems.filter((item) =>
      inGroup(item.kind, group),
    ).length;
  for (const group of repairGroups)
    groupSizes[`repair:${group}`] = allItems.filter((item) =>
      inGroup(item.kind, group, true),
    ).length;

  const seed = input.seed ?? DEFAULT_BOOTSTRAP_SEED;
  const resamples = input.resamples ?? DEFAULT_RESAMPLES;
  const scoreTypes = input.scoreTypes ?? new Map<string, ScoreType>();
  if (input.selectThresholds && input.split === 'held-out')
    throw new Error('THRESHOLD_SELECTION_HELD_OUT');
  if (
    input.selectThresholds &&
    systems.some(({ name }) => !scoreTypes.has(name))
  )
    throw new Error('THRESHOLD_SCORE_TYPE_REQUIRED');
  const chosen = input.selectThresholds
    ? chooseOperatingThresholds(
        systems.map((system) => ({
          name: system.name,
          scoreType: scoreTypes.get(system.name) ?? 'none',
          items: pooledRuns(system).flat(),
        })),
        {
          split:
            input.split === 'held-out' || input.split === 'validation'
              ? input.split
              : 'development',
        },
      )
    : undefined;
  const points = new Map(
    (input.thresholds ?? chosen)?.systems.map((point) => [point.name, point]),
  );
  let bootstrap: Report['bootstrap'] = null;
  if (referenceRuns) {
    const rows: BootstrapRow[] = [];
    for (const system of systems) {
      if (system === referenceRuns) continue;
      for (const metric of headlineMetrics) {
        const side = (runs: Map<number, ScoredItem[]>) =>
          averageCounts([...runs.values()].map(headlineCounts[metric]));
        const pairs: PairedPaper[] = papers.map((paper) => ({
          system: side(system.byPaper.get(paper)!),
          reference: side(referenceRuns.byPaper.get(paper)!),
        }));
        rows.push({
          system: system.name,
          metric,
          interval: pairedBootstrap(pairs, { seed, resamples }),
        });
      }
    }
    bootstrap = { seed, resamples, rows };
  }

  return {
    view: input.view,
    split: input.split,
    papers,
    items,
    groupSizes,
    reference,
    targetRecall,
    targetSource:
      referenceRecall !== null
        ? `all-error recall of ${reference}`
        : 'default 0.5',
    systems: systems.map((system) => {
      const summary = summariseSystem(system, targetRecall);
      const scoreType = scoreTypes.get(system.name) ?? 'none';
      const clusters = papers.map((paper) =>
        [...system.byPaper.get(paper)!.values()].flat(),
      );
      return {
        ...summary,
        scoreType,
        estimands: measureFalseAlarms(
          clusters,
          scoreType,
          points.get(system.name),
          { seed, resamples },
        ),
        metrics:
          scoreType === 'probability'
            ? summary.metrics
            : {
                ...summary.metrics,
                calibration: { ece: null, brier: null, n: 0 },
              },
      };
    }),
    ...(input.freezeHash ? { freezeHash: input.freezeHash } : {}),
    ...(chosen
      ? { thresholds: chosen }
      : input.thresholds
        ? { thresholds: input.thresholds }
        : {}),
    power: referenceRuns
      ? powerRows(systems, referenceRuns, papers, points, scoreTypes)
      : [],
    estimandComparisons: referenceRuns
      ? pairedEstimands(systems, referenceRuns, papers, points, scoreTypes, {
          seed,
          resamples,
        })
      : [],
    bootstrap,
    issues,
  };
}
