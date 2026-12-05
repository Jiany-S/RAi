import { describe, expect, it } from 'vitest';
import type { UsageEvent } from '../../src/observability/usage-metrics.js';
import {
  parseUsageReportArgs,
  renderUsageReport,
} from '../../src/observability/usage-report.js';

const day = 86_400_000;
const reportTime = Date.UTC(2026, 11, 5, 12);
const line = (event: Partial<UsageEvent> & { at: string; tool: string }) =>
  JSON.stringify({
    schema: 'rai-usage@1',
    outcome: 'success',
    durationMs: 50,
    user: 'a'.repeat(24),
    ...event,
  });

/** An unfinished review opened 9 days ago; the newest event is unrelated and 8 days old. */
const idleLog = [
  line({
    at: new Date(reportTime - 9 * day).toISOString(),
    tool: 'rai_review_open',
    review: '1'.repeat(24),
    progress: { assessed: 0, total: 10, prepared: 10 },
  }),
  line({
    at: new Date(reportTime - 8 * day).toISOString(),
    tool: 'rai_profile',
  }),
].join('\n');

describe('usage report CLI rendering', () => {
  it('excludes events after the as-of time from every reported metric', () => {
    const first = new Date(reportTime - 2 * day).toISOString();
    const later = new Date(reportTime - day).toISOString();
    const text = [
      line({ at: first, tool: 'rai_profile' }),
      line({ at: later, tool: 'rai_review_open', review: '1'.repeat(24) }),
    ].join('\n');
    const report = JSON.parse(
      renderUsageReport(
        text,
        { json: true, now: Date.parse(first) },
        reportTime,
      ),
    );
    expect(report.window).toEqual({ from: first, to: first, events: 1 });
    expect(report.usage.toolCalls).toBe(1);
    expect(report.taskSuccess.reviewsSeen).toBe(0);
    expect(Object.keys(report.usage.activeUsersByDay)).toEqual([
      first.slice(0, 10),
    ]);
  });
  it('measures abandonment against the report time, not the newest event', () => {
    const report = JSON.parse(
      renderUsageReport(idleLog, { json: true }, reportTime),
    ) as { taskSuccess: { abandonedReviews: number } };
    expect(report.taskSuccess.abandonedReviews).toBe(1);
    expect(renderUsageReport(idleLog, { json: false }, reportTime)).toContain(
      'abandoned 1',
    );
  });

  it('accepts an explicit --now for reproducible reports', () => {
    const args = parseUsageReportArgs([
      'usage.jsonl',
      '--json',
      '--now=' + new Date(reportTime - 8 * day).toISOString(),
    ])!;
    const { file, ...options } = args;
    expect(file).toBe('usage.jsonl');
    const report = JSON.parse(
      renderUsageReport(idleLog, options, reportTime),
    ) as { taskSuccess: { abandonedReviews: number } };
    // Eight days ago the review had been idle for only one day.
    expect(report.taskSuccess.abandonedReviews).toBe(0);
  });

  it('filters with --since and rejects unusable arguments', () => {
    const since = new Date(reportTime - 8.5 * day).toISOString();
    const options = parseUsageReportArgs(['--', 'f', '--since=' + since])!;
    expect(options.since).toBe(Date.parse(since));
    const report = JSON.parse(
      renderUsageReport(idleLog, { ...options, json: true }, reportTime),
    ) as { window: { events: number } };
    expect(report.window.events).toBe(1);
    expect(parseUsageReportArgs([])).toBeUndefined();
    expect(parseUsageReportArgs(['f', '--since=yesterday'])).toBeUndefined();
    expect(parseUsageReportArgs(['f', '--now=soon'])).toBeUndefined();
  });
});
