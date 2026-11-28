import { z } from 'zod';
import type { Additions } from '../additions/schema.js';
import { normalizeText } from '../inject/metadata.js';
import { maskModeSchema, type MaskGold } from '../mask/schema.js';
import { compactWithOffsets } from '../mask/select.js';
import { LEGACY_BUDGET_PROFILE_ID, usageExceedsBudget } from '../run/budget.js';
import type { RunLog } from '../run/log.js';
import { resolverIndexes, unreachableReasons } from '../run/types.js';
import {
  locationSchema,
  paperIdSchema,
  systemVerdictsSchema,
} from '../schema.js';
import { pairedBootstrap, pairedPower } from './bootstrap.js';
import { ratio, type Counts } from './metrics.js';
import { fmt, formatPowerNotes } from './report.js';
import type { PowerRow } from './summary.js';

type Target = MaskGold['targets'][number];
type Location = z.infer<typeof locationSchema>;
type Gap = Additions['gaps'][number];
type Suggestion = Additions['paperWide'][number];
const LIMIT = 10;
const NO_LOCATIONS = 'not applicable: no locations';
const NOT_EVALUATED = 'not evaluated';
const statuses = [
  'genuine-gap',
  'support-remains',
  'ambiguous',
  'pending',
] as const;

const sample = z.strictObject({
  system: systemVerdictsSchema.shape.system.shape.name,
  paper: paperIdSchema,
  run: systemVerdictsSchema.shape.run,
  mode: maskModeSchema,
});
const rank = z.number().int().positive();
export const maskHumanSchema = z.array(
  z.discriminatedUnion('kind', [
    sample.extend({
      kind: z.literal('unmatched-gap'),
      location: locationSchema,
      supported: z.boolean(),
    }),
    sample.extend({
      kind: z.literal('alternative'),
      location: locationSchema,
      rank,
      rating: z.enum(['supported', 'partially-supported', 'unsupported']),
    }),
    sample.extend({
      kind: z.literal('control-suggestion'),
      location: locationSchema.nullable(),
      rank,
      acceptable: z.boolean(),
    }),
  ]),
);
export const maskPatchChecksSchema = z.array(
  sample.extend({
    location: locationSchema,
    applies: z.boolean(),
    bibParses: z.boolean(),
    citationInClaim: z.boolean(),
    fields: z.array(z.enum(['agree', 'unknown', 'disagree'])).min(1),
  }),
);

type Human = z.infer<typeof maskHumanSchema>[number];
type PatchCheck = z.infer<typeof maskPatchChecksSchema>[number];

export interface MaskPaperInput {
  gold: MaskGold;
  sources: Readonly<Record<string, string>>;
  references: number | null;
}

export interface AdditionsInput {
  papers: readonly MaskPaperInput[];
  systems?: readonly string[];
  mode: MaskGold['mode'];
  split?: 'development' | 'validation' | 'held-out';
  reference?: string | null;
  freezeHash?: string;
  runs: readonly Additions[];
  logs?: readonly RunLog[];
  human?: readonly Human[];
  patchChecks?: readonly PatchCheck[];
  issues?: readonly string[];
  seed?: number;
  resamples?: number;
}

const doi = (value?: string | null) =>
  value
    ?.trim()
    .replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i, '')
    .toLowerCase();
const arxiv = (value?: string | null) =>
  value
    ?.trim()
    .replace(
      /^(?:arxiv:\s*|https?:\/\/(?:export\.)?arxiv\.org\/(?:abs|pdf)\/)/i,
      '',
    )
    .replace(/(?:v\d+)?(?:\.pdf)?$/i, '')
    .toLowerCase();
const titleWords = (value: string) =>
  new Set(normalizeText(value.normalize('NFKC')).split(' ').filter(Boolean));
const invalidDoi = (value?: string) =>
  value !== undefined && !/^10\.\d{4,9}\/\S+$/u.test(value);
const invalidArxiv = (value?: string) =>
  value !== undefined &&
  !/^(?:\d{4}\.\d{4,5}|[a-z][a-z0-9.-]*\/\d{7})$/u.test(value);
const arxivDoiPrefix = '10.48550/arxiv.';
const arxivDoi = (value?: string) => {
  if (!value?.startsWith(arxivDoiPrefix)) return;
  const suffix = value.slice(arxivDoiPrefix.length);
  // A DOI suffix must be a bare ID, not one of arxiv()'s URL/PDF wrappers.
  if (invalidArxiv(suffix.replace(/v\d+$/i, ''))) return '';
  return arxiv(suffix);
};

/**
 * Tier 0 is an equal DOI and tier 1 an equal arXiv work ID, including known
 * arXiv-issued DOI aliases. Conflicts within or across records and explicit
 * malformed identifiers block recovery before either positive match.
 * The title and year fallback applies only when an identifier is missing.
 */
function matchTier(work: Suggestion['work'], target: Target['work']) {
  const identifier = doi(work.doi);
  const targetIdentifier = doi(target.doi);
  const preprint = arxiv(work.arxivId);
  const targetPreprint = arxiv(target.arxivId);
  const alias = arxivDoi(identifier);
  const targetAlias = arxivDoi(targetIdentifier);
  const doiIdentity = alias === undefined ? identifier : arxivDoiPrefix + alias;
  const targetDoiIdentity =
    targetAlias === undefined ? targetIdentifier : arxivDoiPrefix + targetAlias;
  const preprints = [preprint, targetPreprint, alias, targetAlias];
  if (
    [identifier, targetIdentifier].some(invalidDoi) ||
    preprints.some(invalidArxiv) ||
    new Set(preprints.filter((value) => value !== undefined)).size > 1 ||
    (doiIdentity && targetDoiIdentity && doiIdentity !== targetDoiIdentity)
  )
    return null;
  if (doiIdentity && doiIdentity === targetDoiIdentity) return 0;
  const workPreprint = preprint ?? alias;
  if (workPreprint && workPreprint === (targetPreprint ?? targetAlias))
    return 1;
  if (!work.year || !target.year || Math.abs(work.year - target.year) > 1)
    return null;
  const a = titleWords(work.title);
  const b = titleWords(target.title);
  const union = new Set([...a, ...b]).size;
  const shared = [...a].filter((word) => b.has(word)).length;
  return union && shared / union >= 0.9 ? 2 : null;
}

interface Offered {
  suggestion: Suggestion;
  eligible: readonly Target[];
}

/** Match by identifier priority across the whole offered list, then by list order. */
function recovery(offers: readonly Offered[]) {
  const used = new Set<Offered>();
  const matched = new Map<Target, number>();
  for (const tier of [0, 1, 2]) {
    for (const offer of offers) {
      if (used.has(offer)) continue;
      const { suggestion } = offer;
      const target = offer.eligible.find(
        (target) =>
          !matched.has(target) &&
          matchTier(suggestion.work, target.work) === tier,
      );
      if (target) {
        matched.set(target, suggestion.rank);
        used.add(offer);
      }
    }
  }
  return matched;
}

const place = ({ file, line, column }: Location) =>
  file + ':' + line + ':' + column;

function sourcePosition(source: string, { line, column }: Location) {
  let start = 0;
  for (const boundary of source.matchAll(/\r\n|\r|\n/g)) {
    if (--line === 0)
      return start + column - 1 <= boundary.index ? start + column - 1 : null;
    start = boundary.index + boundary[0].length;
  }
  return line === 1 && start + column - 1 <= source.length
    ? start + column - 1
    : null;
}

function locateClaims({ gold, sources }: MaskPaperInput, gaps: readonly Gap[]) {
  const files = new Map<string, ReturnType<typeof compactWithOffsets>>();
  const claims = gold.targets.map((target) => {
    const { claim } = target;
    const source = sources[claim.file];
    if (source === undefined) return { target, start: null, end: null };
    let compact = files.get(claim.file);
    if (!compact) {
      compact = compactWithOffsets(source);
      files.set(claim.file, compact);
    }
    const start = sourcePosition(source, claim);
    const index = start === null ? -1 : compact.offsets.indexOf(start);
    const sentence = compactWithOffsets(claim.sentence).text;
    const end =
      index >= 0 && compact.text.startsWith(sentence, index)
        ? compact.offsets[index + sentence.length - 1]
        : undefined;
    return { target, start, end };
  });
  return new Map(
    gaps.map((gap) => {
      const source = sources[gap.location.file];
      const at =
        source === undefined ? null : sourcePosition(source, gap.location);
      const targets = claims.filter(
        ({ target, start, end }) =>
          place(gap.location) === place(target.claim) ||
          (target.claim.file === gap.location.file &&
            at !== null &&
            start !== null &&
            end != null &&
            at >= start &&
            at <= end),
      );
      return [gap, targets.map(({ target }) => target)];
    }),
  );
}

function perRun(
  paper: MaskPaperInput,
  runNumber: number,
  run?: Additions,
  log?: RunLog,
) {
  const gaps = run?.gaps ?? [];
  const wide = run?.paperWide ?? [];
  const claims = locateClaims(paper, gaps);
  const hits = new Set([...claims.values()].flat());
  const locatedOffers = gaps.flatMap((gap) =>
    gap.suggestions
      .slice(0, LIMIT)
      .map((suggestion) => ({ suggestion, eligible: claims.get(gap)! })),
  );
  const retrievalOffers = wide
    .slice(0, LIMIT)
    .map((suggestion) => ({ suggestion, eligible: paper.gold.targets }));
  return {
    paper,
    runNumber,
    run,
    log,
    claims,
    hits,
    locatedOffers: locatedOffers.length,
    retrievalOffers: retrievalOffers.length,
    located: recovery(locatedOffers),
    retrieved: recovery(retrievalOffers),
    suggestions:
      wide.length + gaps.reduce((sum, gap) => sum + gap.suggestions.length, 0),
  };
}

type ScoredRun = ReturnType<typeof perRun>;
type Resampling = Pick<AdditionsInput, 'seed' | 'resamples'>;

function metric(
  runs: readonly ScoredRun[],
  count: (run: ScoredRun) => Counts,
  resampling: Resampling,
) {
  const byPaper = new Map<string, Counts>();
  let num = 0;
  let den = 0;
  for (const run of runs) {
    const id = run.paper.gold.paper.id;
    const counts = count(run);
    const prior = byPaper.get(id) ?? { num: 0, den: 0 };
    byPaper.set(id, {
      num: prior.num + counts.num,
      den: prior.den + counts.den,
    });
    num += counts.num;
    den += counts.den;
  }
  // A fixed zero comparison reuses the paper-cluster resampler for a single rate.
  const { low, high, papers } = pairedBootstrap(
    [...byPaper.values()].map((system) => ({
      system,
      reference: { num: 0, den: 1 },
    })),
    resampling,
  );
  return { value: ratio(num, den), num, den, low, high, papers };
}

function wilson(num: number, den: number) {
  const rate = num / den;
  const z = 1.959963984540054;
  const scale = 1 + (z * z) / den;
  const midpoint = (rate + (z * z) / (2 * den)) / scale;
  const half =
    (z * Math.sqrt((rate * (1 - rate)) / den + (z * z) / (4 * den * den))) /
    scale;
  return {
    value: rate,
    num,
    den,
    low: Math.max(0, midpoint - half),
    high: Math.min(1, midpoint + half),
  };
}

function annotate(runs: readonly ScoredRun[], input: AdditionsInput) {
  const gapJudgments: boolean[] = [];
  const alternatives: boolean[] = [];
  const controls: boolean[] = [];
  const patches: PatchCheck[] = [];
  for (const { run, claims } of runs) {
    if (!run) continue;
    const thisRun = (row: Human | PatchCheck) =>
      row.paper === run.paper.id &&
      row.mode === run.mode &&
      row.run === run.run &&
      row.system === run.system.name;
    for (const row of input.human?.filter(thisRun) ?? []) {
      const gap =
        row.location &&
        run.gaps.find((gap) => place(gap.location) === place(row.location!));
      const targets = gap ? claims.get(gap)! : [];
      if (row.kind === 'unmatched-gap' && gap && !targets.length)
        gapJudgments.push(row.supported);
      if (row.kind === 'alternative' && gap) {
        const suggested = gap.suggestions.find(({ rank }) => rank === row.rank);
        if (
          suggested &&
          targets.some(
            (target) => target.adjudication.status === 'genuine-gap',
          ) &&
          !targets.some(
            (target) => matchTier(suggested.work, target.work) !== null,
          )
        )
          alternatives.push(row.rating !== 'unsupported');
      }
      if (
        row.kind === 'control-suggestion' &&
        run.mode === 'control' &&
        (row.location === null
          ? run.paperWide
          : gap
            ? gap.suggestions
            : []
        ).some(({ rank }) => rank === row.rank)
      )
        controls.push(row.acceptable);
    }
    for (const row of input.patchChecks?.filter(thisRun) ?? [])
      if (
        run.gaps.some(
          (gap) => gap.insertion && place(gap.location) === place(row.location),
        )
      )
        patches.push(row);
  }
  const measure = (values: boolean[]) =>
    values.length
      ? wilson(values.filter(Boolean).length, values.length)
      : NOT_EVALUATED;
  return {
    gapPrecision: measure(gapJudgments),
    alternatives: measure(alternatives),
    controls: measure(controls),
    patches: patches.length
      ? {
          assessed: patches.length,
          applied: patches.filter((row) => row.applies).length,
          bibParses: patches.filter((row) => row.bibParses).length,
          citationInClaim: patches.filter((row) => row.citationInClaim).length,
          fieldsAgree: patches.filter((row) => !row.fields.includes('disagree'))
            .length,
          passed: patches.filter(
            (row) =>
              row.applies &&
              row.bibParses &&
              row.citationInClaim &&
              !row.fields.includes('disagree'),
          ).length,
        }
      : NOT_EVALUATED,
  };
}

function telemetry(runs: readonly ScoredRun[]) {
  const logs = runs.flatMap(({ log }) => (log ? [log] : []));
  const complete = logs.length === runs.length && runs.length > 0;
  const over = runs.filter(({ run, log }) => {
    const usage = run?.usage;
    if (log?.overBudget) return true;
    const profile = log
      ? (log.budgetProfile ?? LEGACY_BUDGET_PROFILE_ID)
      : undefined;
    return usage && usageExceedsBudget(usage, profile);
  }).length;
  const leaks = logs.filter(({ leakFlags }) => leakFlags.length > 0).length;
  return {
    coverage: ratio(
      runs.filter(({ run }) => run !== undefined).length,
      runs.length,
    ),
    requests: complete
      ? Object.fromEntries(
          resolverIndexes.map((index) => [
            index,
            logs.reduce((sum, log) => sum + log.requests[index], 0),
          ]),
        )
      : null,
    unreachable: complete
      ? Object.fromEntries(
          unreachableReasons.map((reason) => [
            reason,
            logs.reduce((sum, log) => sum + (log.unreachable[reason] ?? 0), 0),
          ]),
        )
      : null,
    exhausted: complete
      ? logs.filter(({ budgetExhausted }) => budgetExhausted).length
      : null,
    overBudget: complete ? over : null,
    equalBudgetEligible: over > 0 ? false : complete ? true : null,
    leakRate: complete ? ratio(leaks, runs.length) : null,
    leaked: complete ? leaks : null,
    blocked: complete ? logs.reduce((sum, log) => sum + log.blocked, 0) : null,
    provenance: [
      ...new Set(
        logs.map(
          ({ cacheMode, snapshotHash, captureWindow, snapshotOutages }) =>
            cacheMode +
            (snapshotHash ? ' ' + snapshotHash : '') +
            (captureWindow
              ? ' (' +
                captureWindow.earliest +
                ' to ' +
                captureWindow.latest +
                ')'
              : '') +
            (snapshotOutages
              ? ' outages ' +
                snapshotOutages.outageAttempts +
                '/' +
                snapshotOutages.attempts
              : ''),
        ),
      ),
    ],
  };
}

function scoreSystem(
  name: string,
  runs: readonly ScoredRun[],
  input: AdditionsInput,
) {
  const paperWideOnly =
    runs.some(({ run }) => run?.paperWide.length) &&
    !runs.some(({ run }) => run?.gaps.length);
  const judgments = annotate(runs, input);
  const recoveryByStatus = statuses.map((status) => {
    const inStatus = ({ adjudication }: Target) =>
      adjudication.status === status;
    const targets = runs.reduce(
      (sum, run) => sum + run.paper.gold.targets.filter(inStatus).length,
      0,
    );
    const counts = (
      select: (run: ScoredRun, target: Target) => number,
      precision?: 'locatedOffers' | 'retrievalOffers',
    ) =>
      metric(
        runs,
        (run) => {
          const cohort = run.paper.gold.targets.filter(inStatus);
          return {
            num: cohort.reduce((sum, target) => sum + select(run, target), 0),
            den: precision && targets ? run[precision] : cohort.length,
          };
        },
        input,
      );
    const located = (run: ScoredRun, target: Target) =>
      Number(run.located.has(target));
    const retrieved = (run: ScoredRun, target: Target) =>
      Number(run.retrieved.has(target));
    return {
      status,
      targets,
      locatedRecall: paperWideOnly
        ? NO_LOCATIONS
        : counts((run, target) => Number(run.hits.has(target))),
      locatedRecovery: paperWideOnly ? NO_LOCATIONS : counts(located),
      locatedPrecision: paperWideOnly
        ? NO_LOCATIONS
        : counts(located, 'locatedOffers'),
      locatedMrr: paperWideOnly
        ? NO_LOCATIONS
        : counts((run, target) => 1 / (run.located.get(target) ?? Infinity)),
      retrievalRecovery: counts(retrieved),
      retrievalPrecision: counts(retrieved, 'retrievalOffers'),
    };
  });
  const suggestions = runs.reduce((sum, run) => sum + run.suggestions, 0);
  const totalReferences = runs.reduce(
    (sum, { paper }) => sum + (paper.references ?? 0),
    0,
  );
  return {
    name,
    expectedRuns: runs.length,
    recoveryByStatus,
    gapVolume: paperWideOnly
      ? NO_LOCATIONS
      : metric(
          runs,
          ({ run }) => ({ num: run?.gaps.length ?? 0, den: 1 }),
          input,
        ),
    gapPrecision: paperWideOnly ? NO_LOCATIONS : judgments.gapPrecision,
    alternatives: paperWideOnly ? NO_LOCATIONS : judgments.alternatives,
    patches: paperWideOnly ? NO_LOCATIONS : judgments.patches,
    insertionProposals: paperWideOnly
      ? NO_LOCATIONS
      : runs.reduce(
          (sum, { run }) =>
            sum + (run?.gaps.filter(({ insertion }) => insertion).length ?? 0),
          0,
        ),
    burden: {
      suggestions,
      perPaper: metric(
        runs,
        ({ suggestions }) => ({ num: suggestions, den: 1 }),
        input,
      ),
      per100References: runs.some(({ paper }) => paper.references === null)
        ? null
        : metric(
            runs,
            ({ suggestions, paper }) => ({
              num: 100 * suggestions,
              den: paper.references ?? 0,
            }),
            input,
          ),
      totalReferences,
      controlSuggestions: input.mode === 'control' ? suggestions : null,
      controlAcceptable: judgments.controls,
    },
    missing: runs
      .filter(({ run }) => !run)
      .map(
        ({ paper, runNumber }) =>
          paper.gold.paper.id + '/run-' + runNumber + '.json',
      ),
    failures: telemetry(runs),
  };
}

export function scoreAdditions(input: AdditionsInput) {
  const papers = input.papers.filter(({ gold }) => gold.mode === input.mode);
  const ids = new Set(papers.map(({ gold }) => gold.paper.id));
  const runs = input.runs.filter(
    (run) => run.mode === input.mode && ids.has(run.paper.id),
  );
  const logs = (input.logs ?? []).filter((log) => ids.has(log.paper.id));
  const names = [
    ...new Set(
      input.systems ?? [...runs, ...logs].map(({ system }) => system.name),
    ),
  ].sort();
  const bySystem = new Map(
    names.map((name) => {
      const outputs = runs.filter(({ system }) => system.name === name);
      const sidecars = logs.filter(({ system }) => system.name === name);
      const planned = Math.max(
        1,
        ...[...outputs, ...sidecars].map(({ run }) => run),
      );
      const scored = papers.flatMap((paper) =>
        Array.from({ length: planned }, (_, i) => {
          const inRun = ({ paper: identity, run }: Additions | RunLog) =>
            identity.id === paper.gold.paper.id &&
            identity.version === paper.gold.paper.version &&
            run === i + 1;
          const output = outputs.find(inRun);
          const log = sidecars.find(
            (log) =>
              inRun(log) &&
              (!output || output.system.version === log.system.version),
          );
          return perRun(paper, i + 1, output, log);
        }),
      );
      return [name, scored] as const;
    }),
  );
  const power: PowerRow[] = [];
  const reference = input.reference && bySystem.get(input.reference);
  if (reference && input.reference) {
    for (const [system, scored] of bySystem) {
      if (system === input.reference) continue;
      const clusters = papers.map((paper) => {
        const left = scored.filter((run) => run.paper === paper);
        const right = reference.filter((run) => run.paper === paper);
        const recovery = (runs: ScoredRun[], target: Target) =>
          runs.filter(({ retrieved }) => retrieved.has(target)).length /
          runs.length;
        return paper.gold.targets
          .filter(({ adjudication }) => adjudication.status === 'genuine-gap')
          .map((target) => recovery(left, target) - recovery(right, target));
      });
      power.push({
        system,
        reference: input.reference,
        metric: 'mask retrieval recall@10',
        note: pairedPower(clusters),
      });
    }
  }
  return {
    mode: input.mode,
    split: input.split,
    freezeHash: input.freezeHash,
    power,
    papers: [...ids].sort(),
    targetCounts: statuses.map((status) => ({
      status,
      targets: papers.reduce(
        (sum, { gold }) =>
          sum +
          gold.targets.filter(
            ({ adjudication }) => adjudication.status === status,
          ).length,
        0,
      ),
    })),
    systems: [...bySystem].map(([name, scored]) =>
      scoreSystem(name, scored, input),
    ),
    issues: input.issues ?? [],
  };
}

type MaskReport = ReturnType<typeof scoreAdditions>;
type Metric = ReturnType<typeof metric> | ReturnType<typeof wilson>;
const display = (outcome: Metric | string | null) => {
  if (typeof outcome === 'string') return outcome;
  if (!outcome || outcome.value === null) return 'n/a';
  return (
    fmt(outcome.value) +
    ' (' +
    Number(outcome.num.toFixed(3)) +
    '/' +
    outcome.den +
    '; 95% ' +
    fmt(outcome.low) +
    '–' +
    fmt(outcome.high) +
    ')'
  );
};
const known = (value: number | null) => value ?? 'unknown';
const countsText = (value: Record<string, number> | null) =>
  value
    ? Object.entries(value)
        .map(([key, count]) => key + '=' + count)
        .join(', ')
    : 'unknown';

export function formatMaskReport(report: MaskReport) {
  const pending = report.targetCounts.some(
    ({ status, targets }) => status === 'pending' && targets,
  );
  const lines = [
    '## Reference Checker mask scores (' +
      report.mode +
      (report.split ? ', ' + report.split : '') +
      ')',
    '',
    'Synthetic mask track, ' +
      report.papers.length +
      ' paper(s). Headline cohort: genuine-gap.',
    'Actual targets: ' +
      report.targetCounts
        .map(({ status, targets }) => status + '=' + targets)
        .join(', ') +
      '.',
    ...(pending ? ['Unadjudicated, precheck only for pending targets.'] : []),
    ...(report.freezeHash ? ['Freeze SHA-256 ' + report.freezeHash] : []),
    'FA@op and FA@R0.7 (ROC) apply to verdict outputs only.',
    'Recovery precision uses all offered top-ten positions per list. Intervals use paper clusters, with Wilson intervals for human judgments.',
    'Coverage measures completed outputs. Additions have no unresolved or skipped verdict labels.',
    '',
  ];
  const table = (
    title: string,
    header: string[],
    rows: (string | number)[][],
  ) =>
    lines.push(
      '### ' + title,
      '',
      '| ' + header.join(' | ') + ' |',
      '| ' + header.map(() => '---').join(' | ') + ' |',
      ...rows.map((row) => '| ' + row.join(' | ') + ' |'),
      '',
    );
  const failureColumns = [
    'Expected runs',
    'Coverage',
    'Unresolved',
    'Skipped',
    'Requests by index',
    'Unreachable by reason',
    'Missing outputs',
    'Budget-exhausted runs',
    'Over-budget runs',
    'Leak rate',
    'Blocked',
    'Equal-budget eligible',
  ];
  const failureRows = new Map(
    report.systems.map(({ name, expectedRuns, failures, missing }) => [
      name,
      [
        expectedRuns,
        fmt(failures.coverage),
        'n/a',
        'n/a',
        countsText(failures.requests),
        countsText(failures.unreachable),
        missing.length,
        known(failures.exhausted),
        known(failures.overBudget),
        failures.leakRate === null
          ? 'unknown'
          : fmt(failures.leakRate) +
            ' (' +
            failures.leaked +
            '/' +
            expectedRuns +
            ')',
        known(failures.blocked),
        failures.equalBudgetEligible === null
          ? 'unknown'
          : failures.equalBudgetEligible
            ? 'yes'
            : 'no',
      ],
    ]),
  );
  const results = (
    title: string,
    header: string[],
    rows: (string | number)[][],
  ) =>
    table(
      title,
      [...header, ...failureColumns],
      rows.map((row) => [...row, ...failureRows.get(String(row[0]))!]),
    );
  results(
    'G1 location and G2 exact recovery',
    [
      'System',
      'Status',
      'Targets across runs',
      'Located recall',
      'Located recovery@10',
      'Located precision@10',
      'Located MRR',
      'Retrieval recovery@10',
      'Retrieval precision@10',
    ],
    report.systems.flatMap((system) =>
      system.recoveryByStatus
        .filter(
          ({ status, targets }) => status === 'genuine-gap' || targets > 0,
        )
        .map((row) => [
          system.name,
          row.status === 'pending'
            ? 'pending (unadjudicated, precheck only)'
            : row.status,
          row.targets,
          display(row.locatedRecall),
          display(row.locatedRecovery),
          display(row.locatedPrecision),
          display(row.locatedMrr),
          display(row.retrievalRecovery),
          display(row.retrievalPrecision),
        ]),
    ),
  );
  results(
    'Gap volume, G3 alternatives, G4 insertion and burden',
    [
      'System',
      'Gaps per paper',
      'Adjudicated unmatched-gap precision',
      'G3 supported or partial',
      'Insertion proposals',
      'G4 insertion results',
      'Suggestions',
      'Suggestions per paper',
      'Suggestions per 100 references',
      'Control suggestions',
      'Adjudicated acceptable control suggestions',
    ],
    report.systems.map((system) => [
      system.name,
      display(system.gapVolume),
      display(system.gapPrecision),
      display(system.alternatives),
      system.insertionProposals,
      typeof system.patches === 'string'
        ? system.patches
        : system.patches.passed +
          '/' +
          system.patches.assessed +
          ' passed, ' +
          system.patches.applied +
          ' applied, ' +
          system.patches.bibParses +
          ' parsed, ' +
          system.patches.citationInClaim +
          ' in claim, ' +
          system.patches.fieldsAgree +
          ' metadata',
      system.burden.suggestions,
      display(system.burden.perPaper),
      display(system.burden.per100References),
      system.burden.controlSuggestions ?? 'not evaluated',
      display(system.burden.controlAcceptable),
    ]),
  );
  for (const { name, missing, failures } of report.systems) {
    lines.push(
      '- ' + name + ' cache: ' + (failures.provenance.join(' / ') || 'unknown'),
    );
    for (const file of missing)
      lines.push('- Missing output: ' + name + '/' + file);
  }
  for (const issue of report.issues) lines.push('- ' + issue);
  lines.push('', formatPowerNotes(report.split, report.power));
  return lines.join('\n') + '\n';
}
