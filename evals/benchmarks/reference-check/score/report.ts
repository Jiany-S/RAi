import { itemKinds } from '../schema.js';
import { recallGroups, repairGroups } from './metrics.js';
import type { Report, SystemSummary } from './summary.js';

// Markdown formatting for the scorer report. One table per metric group.

export const fmt = (value: number | null, digits = 3): string =>
  value === null ? 'n/a' : value.toFixed(digits);
const cost = (value: number | null, digits = 3): string =>
  value === null ? 'unknown' : value.toFixed(digits);
const whole = (value: number | null): string =>
  value === null ? 'unknown' : String(value);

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

export function formatReport(report: Report): string {
  const out: string[] = [];
  out.push(
    `## Reference Checker scores (${report.view}${report.split ? `, ${report.split}` : ''})`,
    '',
    `Papers: ${report.papers.length}. Systems: ${report.systems.length}. ` +
      `Target recall for the fixed-recall false-alarm rate: ${fmt(report.targetRecall)} (${report.targetSource}).`,
    '',
  );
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
  const sizes = recallGroups.map((group) =>
    String(report.groupSizes[group] ?? 0),
  );
  for (const [title, key] of [
    ['Recall, right label', 'right'],
    ['Recall, any flag', 'any'],
  ] as const)
    out.push(
      table(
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
    table(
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
  for (const [title, key] of [
    ['Repair accuracy, all items', 'all'],
    ['Repair accuracy, flagged items', 'flagged'],
  ] as const)
    out.push(
      table(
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
    table(
      'Coverage and calibration',
      ['system', 'coverage', 'missing outputs', 'ECE (15 bins)', 'Brier', 'n'],
      systems.map((system) => [
        label(system, report),
        fmt(system.metrics.coverage),
        String(system.missingOutputs),
        fmt(system.metrics.calibration.ece),
        fmt(system.metrics.calibration.brier),
        String(system.metrics.calibration.n),
      ]),
    ),
  );
  out.push(
    table(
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
    table(
      'Agreement and leaks',
      [
        'system',
        'runs',
        'papers with 2+ runs',
        'identical decisions',
        'mean pairwise kappa',
        'leak rate',
        'unmatched verdicts',
      ],
      systems.map((system) => [
        label(system, report),
        String(system.metrics.runs),
        String(system.agreement.papers),
        fmt(system.agreement.identical),
        fmt(system.agreement.kappa),
        `${fmt(system.leak.rate)} (${system.leak.leaked}/${system.leak.files})`,
        String(system.unmatchedVerdicts),
      ]),
    ),
  );
  if (report.bootstrap)
    out.push(
      table(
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
