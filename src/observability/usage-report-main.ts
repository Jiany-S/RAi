import { readFile } from 'node:fs/promises';
import { parseUsageJsonl } from './usage-metrics.js';
import { formatUsageSummary, summarizeUsage } from './usage-summary.js';

/** Offline developer report over a usage JSONL file. Reads local metadata only. */
async function main(argv: readonly string[]) {
  const args = argv.filter((a) => a !== '--');
  const file = args.find((a) => !a.startsWith('--'));
  const json = args.includes('--json');
  const since = args.find((a) => a.startsWith('--since='))?.slice(8);
  const sinceMs = since === undefined ? undefined : Date.parse(since);
  if (!file || (since !== undefined && Number.isNaN(sinceMs))) {
    process.stderr.write(
      'Usage: pnpm metrics:usage <usage.jsonl> [--json] [--since=ISO-8601]\n',
    );
    process.exitCode = 2;
    return;
  }
  const { events, rejected } = parseUsageJsonl(await readFile(file, 'utf8'));
  const selected =
    sinceMs === undefined
      ? events
      : events.filter((e) => Date.parse(e.at) >= sinceMs);
  const summary = summarizeUsage(selected);
  process.stdout.write(
    json
      ? JSON.stringify({ ...summary, rejectedLines: rejected }, null, 2) + '\n'
      : formatUsageSummary(summary) +
          (rejected ? `\n${rejected} line(s) rejected as invalid.` : '') +
          '\n',
  );
}

main(process.argv.slice(2)).catch(() => {
  process.stderr.write('USAGE_REPORT_FAILED\n');
  process.exitCode = 1;
});
