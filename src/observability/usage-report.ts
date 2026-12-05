import { parseUsageJsonl } from './usage-metrics.js';
import { formatUsageSummary, summarizeUsage } from './usage-summary.js';

export const usageReportHelp =
  'Usage: pnpm metrics:usage <usage.jsonl> [--json] [--since=ISO-8601] [--now=ISO-8601]\n';

export interface UsageReportArgs {
  file: string;
  json: boolean;
  since?: number;
  /** Reference time for idle/abandonment metrics. Default: report time. */
  now?: number;
}

export function parseUsageReportArgs(
  argv: readonly string[],
): UsageReportArgs | undefined {
  const args = argv.filter((a) => a !== '--');
  const file = args.find((a) => !a.startsWith('--'));
  const time = (flag: string) => {
    const value = args.find((a) => a.startsWith(flag))?.slice(flag.length);
    return value === undefined ? undefined : Date.parse(value);
  };
  const since = time('--since='),
    now = time('--now=');
  if (!file || Number.isNaN(since) || Number.isNaN(now)) return undefined;
  return {
    file,
    json: args.includes('--json'),
    ...(since === undefined ? {} : { since }),
    ...(now === undefined ? {} : { now }),
  };
}

/**
 * Render the report for JSONL text. Idle metrics are measured against the
 * report time, not the newest event, so an inactive log still shows abandonment.
 */
export function renderUsageReport(
  text: string,
  args: Omit<UsageReportArgs, 'file'>,
  reportTime: number,
): string {
  const { events, rejected } = parseUsageJsonl(text);
  const selected =
    args.since === undefined
      ? events
      : events.filter((e) => Date.parse(e.at) >= args.since!);
  const summary = summarizeUsage(selected, { now: args.now ?? reportTime });
  return args.json
    ? JSON.stringify({ ...summary, rejectedLines: rejected }, null, 2) + '\n'
    : formatUsageSummary(summary) +
        (rejected ? `\n${rejected} line(s) rejected as invalid.` : '') +
        '\n';
}
