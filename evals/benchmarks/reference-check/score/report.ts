import { itemKinds } from '../schema.js';
import { resolverIndexes, unreachableReasons } from '../run/types.js';
import { recallGroups, repairGroups } from './metrics.js';
import type { BootstrapInterval } from './bootstrap.js';
import type { PowerRow, Report, SystemSummary } from './summary.js';

// Markdown formatting for the scorer report. One table per metric group.

export const fmt = (value: number | null, digits = 3): string =>
  value === null ? 'n/a' : value.toFixed(digits);
const cost = (value: number | null, digits = 3): string =>
  value === null ? 'unknown' : value.toFixed(digits);
const whole = (value: number | null): string =>
  value === null ? 'unknown' : String(value);

const intervalText = (interval: BootstrapInterval) =>
  interval.low === null || interval.high === null
    ? 'n/a'
    : fmt(interval.low) +
      '–' +
      fmt(interval.high) +
      ' (' +
      interval.resamples +
      ')';

export function formatPowerNotes(
  split: string | null | undefined,
  rows: readonly PowerRow[],
) {
  return table(
    'Paired power (' + (split ?? 'unspecified split') + ', α 0.05, power 0.8)',
    [
      'metric',
      'system',
      'reference',
      'papers',
      'items',
      'mean cluster size',
      'ICC',
      'design effect',
      'minimum detectable difference',
    ],
    rows.length
      ? rows.map(({ system, reference, metric, note }) => [
          metric,
          system,
          reference,
          String(note.papers),
          String(note.items),
          fmt(note.meanClusterSize),
          fmt(note.icc),
          fmt(note.designEffect),
          fmt(note.detectableDifference),
        ])
      : [
          [
            'not evaluated',
            'n/a',
            'n/a',
            'n/a',
            'n/a',
            'n/a',
            'n/a',
            'n/a',
            'n/a',
          ],
        ],
  );
}

function table(
  title: string,
  header: readonly string[],
  rows: readonly (readonly string[])[],
): string {
  return [
    `### ${title}`,
    '',
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
    '',
  ].join('\n');
}

const label = (system: SystemSummary, report: Report) =>
  system.name === report.reference ? `${system.name} (reference)` : system.name;

function failureCells(system: SystemSummary) {
  const { failures, leak } = system;
  const { requests, unreachable } = failures;
  return {
    coverage: fmt(system.metrics.coverage),
    unresolved: String(failures.unresolved),
    skipped: String(failures.skipped),
    'requests by index': requests
      ? resolverIndexes.map((key) => `${key}=${requests[key]}`).join(', ')
      : 'unknown',
    'unreachable by reason': unreachable
      ? unreachableReasons
          .map((reason) => `${reason}=${unreachable[reason]}`)
          .join(', ')
      : 'unknown',
    'missing outputs': String(system.missingOutputs),
    'budget-exhausted runs': whole(failures.budgetExhausted),
    'over-budget runs': whole(failures.overBudget),
    'leak rate':
      leak.rate === null
        ? 'unknown'
        : `${fmt(leak.rate)} (${leak.leaked}/${leak.files})`,
    blocked: whole(failures.blocked),
    'equal-budget eligible':
      failures.equalBudgetEligible === null
        ? 'unknown'
        : failures.equalBudgetEligible
          ? 'yes'
          : 'no',
  };
}

const failureColumns = [
  'coverage',
  'unresolved',
  'skipped',
  'requests by index',
  'unreachable by reason',
  'missing outputs',
  'budget-exhausted runs',
  'over-budget runs',
  'leak rate',
  'blocked',
  'equal-budget eligible',
] as const satisfies readonly (keyof ReturnType<typeof failureCells>)[];

export function formatReport(report: Report): string {
  const out: string[] = [];
  out.push(
    `## Reference Checker scores (${report.view}${report.split ? `, ${report.split}` : ''})`,
    '',
    `Papers: ${report.papers.length}. Systems: ${report.systems.length}. ` +
      `Target recall for the fixed-recall false-alarm rate: ${fmt(report.targetRecall)} (${report.targetSource}).`,
    '',
  );
  for (const system of report.systems) {
    const provenance =
      system.cache
        ?.map(({ cacheMode, snapshotHash, captureWindow, snapshotOutages }) => {
          const share =
            snapshotOutages && snapshotOutages.attempts > 0
              ? `${fmt(snapshotOutages.outageAttempts / snapshotOutages.attempts)} (${snapshotOutages.outageAttempts}/${snapshotOutages.attempts})`
              : 'n/a';
          return `cache mode ${cacheMode}, snapshot ${snapshotHash ?? 'none'}, capture window ${captureWindow ? `${captureWindow.earliest} to ${captureWindow.latest}` : 'none'}, snapshot outage share ${share}`;
        })
        .join(' / ') ??
      'cache mode unknown, snapshot unknown, capture window unknown, snapshot outage share unknown';
    out.push(`- ${label(system, report)} — ${provenance}`);
  }
  out.push('');
  if (report.freezeHash) out.push('Freeze SHA-256 ' + report.freezeHash, '');
  out.push(
    table(
      'Gold items',
      itemKinds.filter((kind) => report.items[kind] !== undefined),
      [
        itemKinds
          .filter((kind) => report.items[kind] !== undefined)
          .map((kind) => String(report.items[kind])),
      ],
    ),
  );
  const systems = report.systems;
  const failures = new Map(
    systems.map((system) => [label(system, report), failureCells(system)]),
  );
  function results(
    title: string,
    header: readonly string[],
    rows: readonly (readonly string[])[],
  ) {
    const extra = failureColumns.filter((column) => !header.includes(column));
    return table(
      title,
      [...header, ...extra],
      rows.map((row) => {
        const values = failures.get(row[0]!);
        return [...row, ...extra.map((column) => values?.[column] ?? '')];
      }),
    );
  }
  const sizes = recallGroups.map((group) =>
    String(report.groupSizes[group] ?? 0),
  );
  for (const [title, key] of [
    ['Recall, right label', 'right'],
    ['Recall, any flag', 'any'],
  ] as const)
    out.push(
      results(
        title,
        ['system', 'runs', ...recallGroups],
        [
          ['n items', '', ...sizes],
          ...systems.map((system) => [
            label(system, report),
            String(system.metrics.runs),
            ...recallGroups.map((group) =>
              fmt(system.metrics.recall[group][key]),
            ),
          ]),
        ],
      ),
    );
  out.push(
    results(
      'False alarms',
      [
        'system',
        'control',
        'hard-control',
        'control + hard',
        `FA at recall >= ${fmt(report.targetRecall)}`,
        'threshold',
        'runs reachable',
      ],
      systems.map((system) => {
        const fixed = system.metrics.fixedRecall;
        return [
          label(system, report),
          fmt(system.metrics.falseAlarm.control),
          fmt(system.metrics.falseAlarm.hardControl),
          fmt(system.metrics.falseAlarm.allControls),
          fixed.reachable ? fmt(fixed.falseAlarm) : 'not reachable',
          fixed.reachable
            ? fixed.threshold === null
              ? 'none'
              : fmt(fixed.threshold)
            : 'n/a',
          `${fixed.runsReachable}/${system.metrics.runs}`,
        ];
      }),
    ),
  );
  const repairSizes = repairGroups.map((group) =>
    String(report.groupSizes[`repair:${group}`] ?? 0),
  );
  if (systems.some((system) => system.controlStrata)) {
    const indexes = [
      ...new Set(
        systems.flatMap((system) =>
          Object.keys(system.controlStrata ?? {}).filter((key) =>
            key.startsWith('indexed:'),
          ),
        ),
      ),
    ].sort();
    const strata = [
      'control',
      'hard-control (indexed)',
      'benign-control',
      ...indexes,
    ];
    out.push(
      results(
        'False alarms by control stratum (descriptive)',
        ['system', ...strata],
        systems.map((system) => [
          label(system, report),
          ...strata.map((key) => {
            const counts = system.controlStrata?.[key];
            return counts
              ? fmt(counts.num / counts.den) +
                  ' (' +
                  counts.num +
                  '/' +
                  counts.den +
                  ')'
              : 'n/a';
          }),
        ]),
      ),
    );
  }
  for (const [title, key] of [
    ['Repair accuracy, all items', 'all'],
    ['Repair accuracy, flagged items', 'flagged'],
  ] as const)
    out.push(
      results(
        title,
        ['system', ...repairGroups],
        [
          ...(key === 'all' ? [['n items', ...repairSizes]] : []),
          ...systems.map((system) => [
            label(system, report),
            ...repairGroups.map((group) =>
              fmt(system.metrics.repair[group][key]),
            ),
          ]),
        ],
      ),
    );
  out.push(
    results(
      'Coverage and calibration',
      ['system', 'coverage', 'missing outputs', 'ECE (15 bins)', 'Brier', 'n'],
      systems.map((system) => [
        label(system, report),
        fmt(system.metrics.coverage),
        String(system.missingOutputs),
        system.scoreType === 'probability'
          ? fmt(system.metrics.calibration.ece)
          : 'not applicable',
        system.scoreType === 'probability'
          ? fmt(system.metrics.calibration.brier)
          : 'not applicable',
        system.scoreType === 'probability'
          ? String(system.metrics.calibration.n)
          : 'n/a',
      ]),
    ),
  );
  out.push(
    results(
      'False-alarm estimands (paper-cluster 95% intervals)',
      [
        'system',
        'operating threshold',
        'FA@op',
        'recall at op',
        'FA@op interval',
        'FA@R0.7 (ROC)',
        'ROC recall',
        'ROC interval',
      ],
      systems.map((system) => {
        const result = system.estimands;
        const { operating, roc } = result ?? {};
        const threshold =
          result?.threshold === 'fixed'
            ? result.cutoff === null
              ? 'only unscored decisions'
              : fmt(result.cutoff)
            : (result?.threshold ?? 'not frozen');
        return [
          label(system, report),
          threshold,
          fmt(operating?.falseAlarm ?? null),
          fmt(operating?.recall ?? null),
          operating ? intervalText(operating.interval) : 'n/a',
          roc
            ? roc.falseAlarm === null
              ? 'not reachable'
              : fmt(roc.falseAlarm)
            : 'not applicable',
          fmt(roc?.recall ?? null),
          roc ? intervalText(roc.interval) : 'n/a',
        ];
      }),
    ),
  );
  out.push(formatPowerNotes(report.split, report.power ?? []));
  if (report.estimandComparisons?.length)
    out.push(
      results(
        'Paired false-alarm differences against ' + report.reference,
        ['system', 'estimand', 'difference', '95% interval (resamples)'],
        report.estimandComparisons.map(({ system, metric, interval }) => [
          system,
          metric,
          fmt(interval.difference),
          intervalText(interval),
        ]),
      ),
    );
  out.push(
    results(
      'Cost per paper',
      [
        'system',
        'files',
        'usd mean',
        'usd median',
        'seconds mean',
        'seconds median',
        'input tokens',
        'cached input tokens',
        'output tokens',
      ],
      systems.map((system) => [
        label(system, report),
        String(system.cost.files),
        cost(system.cost.usdMean, 4),
        cost(system.cost.usdMedian, 4),
        cost(system.cost.secondsMean, 1),
        cost(system.cost.secondsMedian, 1),
        whole(system.cost.inputTokens),
        whole(system.cost.cachedInputTokens),
        whole(system.cost.outputTokens),
      ]),
    ),
  );
  out.push(
    results(
      'Agreement and leaks',
      [
        'system',
        'runs',
        'papers with 2+ runs',
        'identical decisions',
        'mean pairwise kappa',
        'unmatched verdicts',
      ],
      systems.map((system) => [
        label(system, report),
        String(system.metrics.runs),
        String(system.agreement.papers),
        fmt(system.agreement.identical),
        fmt(system.agreement.kappa),
        String(system.unmatchedVerdicts),
      ]),
    ),
  );
  if (report.bootstrap)
    out.push(
      results(
        `Paired bootstrap against ${report.reference} (${report.bootstrap.resamples} resamples, seed ${report.bootstrap.seed})`,
        ['system', 'metric', 'difference', '95% low', '95% high', 'papers'],
        report.bootstrap.rows.map((row) => [
          row.system,
          row.metric,
          fmt(row.interval.difference),
          fmt(row.interval.low),
          fmt(row.interval.high),
          String(row.interval.papers),
        ]),
      ),
    );
  out.push('### Issues', '');
  if (report.issues.length === 0) out.push('None.', '');
  else
    for (const issue of report.issues)
      out.push(`- \`${issue.file}\`: ${issue.problem}`);
  return out.join('\n').trimEnd() + '\n';
}
