import { readFile } from 'node:fs/promises';
import {
  parseUsageReportArgs,
  renderUsageReport,
  usageReportHelp,
} from './usage-report.js';

/** Offline developer report over a usage JSONL file. Reads local metadata only. */
async function main(argv: readonly string[]) {
  const args = parseUsageReportArgs(argv);
  if (!args) {
    process.stderr.write(usageReportHelp);
    process.exitCode = 2;
    return;
  }
  const { file, ...options } = args;
  process.stdout.write(
    renderUsageReport(await readFile(file, 'utf8'), options, Date.now()),
  );
}

main(process.argv.slice(2)).catch(() => {
  process.stderr.write('USAGE_REPORT_FAILED\n');
  process.exitCode = 1;
});
