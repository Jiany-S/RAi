import { describe, expect, it } from 'vitest';
import type { UsageEvent } from '../../src/observability/usage-metrics.js';
import {
  formatUsageSummary,
  summarizeUsage,
} from '../../src/observability/usage-summary.js';

const minute = 60_000,
  day = 86_400_000;
const start = Date.UTC(2026, 11, 1, 9);
const userA = 'a'.repeat(24),
  userB = 'b'.repeat(24),
  review1 = '1'.repeat(24),
  review2 = '2'.repeat(24);

function event(
  offsetMs: number,
  tool: string,
  extra: Partial<UsageEvent> = {},
): UsageEvent {
  return {
    schema: 'rai-usage@1',
    at: new Date(start + offsetMs).toISOString(),
    tool,
    outcome: 'success',
    durationMs: 100,
    ...extra,
  };
}
const progress = (assessed: number, prepared = 10) => ({
  progress: { assessed, total: prepared, prepared },
});

/**
 * User A: completes review 1 over two sessions on day 0, decides, exports, returns on day 2.
 * User B: opens review 2 once, hits an error, recovers, never finishes.
 */
const events: UsageEvent[] = [
  event(0, 'rai_review_open', {
    user: userA,
    review: review1,
    ...progress(0),
    durationMs: 200,
  }),
  event(1 * minute, 'rai_review_work', {
    user: userA,
    review: review1,
    ...progress(0),
    batchUnits: 5,
  }),
  event(2 * minute, 'rai_review_record', {
    user: userA,
    review: review1,
    ...progress(5),
  }),
  // Gap > 30 minutes: second session, same review.
  event(60 * minute, 'rai_review_work', {
    user: userA,
    review: review1,
    ...progress(5),
    batchUnits: 5,
  }),
  event(61 * minute, 'rai_review_record', {
    user: userA,
    review: review1,
    ...progress(10),
  }),
  event(62 * minute, 'rai_review_decide', {
    user: userA,
    review: review1,
    ...progress(10),
    decision: 'accept',
  }),
  event(63 * minute, 'rai_review_decide', {
    user: userA,
    review: review1,
    ...progress(10),
    decision: 'undo',
  }),
  event(64 * minute, 'rai_review_decide', {
    user: userA,
    review: review1,
    ...progress(10),
    decision: 'reject',
  }),
  event(65 * minute, 'rai_review_download', {
    user: userA,
    review: review1,
    ...progress(10),
    exportKind: 'review-report',
    durationMs: 900,
  }),
  event(2 * day, 'rai_review_list', { user: userA }),
  event(10 * minute, 'rai_review_open', {
    user: userB,
    review: review2,
    ...progress(0, 20),
  }),
  event(11 * minute, 'rai_review_work', {
    user: userB,
    outcome: 'failure',
    errorCode: 'REVIEW_LIMIT',
  }),
  event(12 * minute, 'rai_review_work', {
    user: userB,
    review: review2,
    ...progress(0, 20),
    batchUnits: 5,
  }),
  // Unauthenticated failure: counted as a call and error, not as a user.
  event(13 * minute, 'rai_profile', {
    outcome: 'failure',
    errorCode: 'UNAUTHORIZED',
  }),
];

describe('usage summary', () => {
  it('keeps unmeasured owned reviews out of native completion and abandonment', () => {
    const report = summarizeUsage(
      [
        event(0, 'rai_review_open', { review: review1, ...progress(0) }),
        event(minute, 'rai_review_record', {
          review: review1,
          ...progress(10),
        }),
        event(0, 'rai_project_review_open', { review: review2 }),
      ],
      { now: start + 9 * day },
    );
    expect(report.usage.toolCalls).toBe(3);
    expect(report.taskSuccess).toMatchObject({
      reviewsSeen: 1,
      reviewsFullyAssessed: 1,
      completionRate: 1,
      abandonedReviews: 0,
    });
  });

  it('does not count a failed checkpoint observation as published coverage', () => {
    const report = summarizeUsage(
      [
        event(0, 'rai_review_open', { review: review1, ...progress(0) }),
        event(minute, 'rai_review_record', {
          review: review1,
          ...progress(10),
          outcome: 'failure',
          errorCode: 'REVIEW_VERSION_CONFLICT',
        }),
      ],
      { now: start + 9 * day },
    );
    expect(report.taskSuccess).toMatchObject({
      reviewsSeen: 1,
      reviewsFullyAssessed: 0,
      completionRate: 0,
      abandonedReviews: 1,
    });
    expect(report.reliability.errorsByCode).toEqual({
      REVIEW_VERSION_CONFLICT: 1,
    });
  });
  const summary = summarizeUsage([...events].reverse(), {
    now: start + 9 * day,
  });

  it('reports usage, latency and reliability', () => {
    expect(summary.window).toEqual({
      from: new Date(start).toISOString(),
      to: new Date(start + 2 * day).toISOString(),
      events: 14,
    });
    expect(summary.usage).toMatchObject({
      toolCalls: 14,
      activeUsers: 2,
      sessions: 4,
      activeUsersByDay: { '2026-12-01': 2, '2026-12-03': 1 },
    });
    expect(summary.usage.byTool['rai_review_work']).toEqual({
      calls: 4,
      failures: 1,
      avgMs: 100,
      p50Ms: 100,
      p95Ms: 100,
    });
    expect(summary.responsiveness.p95Ms).toBe(900);
    expect(summary.responsiveness.slowestTools[0]).toEqual({
      tool: 'rai_review_download',
      p95Ms: 900,
    });
    expect(summary.reliability).toEqual({
      errorRate: 0.143,
      errorsByCode: { REVIEW_LIMIT: 1, UNAUTHORIZED: 1 },
      // The REVIEW_LIMIT failure was followed by a successful work call.
      recoveredFailureRate: 1,
    });
  });

  it('reports retention and back-and-forth', () => {
    expect(summary.retention).toEqual({
      users: 2,
      returningUsers: 1,
      returningUserRate: 0.5,
      avgActiveDaysPerUser: 1.5,
      avgSessionsPerUser: 2,
      returnedWithin7DaysRate: 0.5,
    });
    expect(summary.backAndForth).toMatchObject({
      avgCallsPerReview: 5.5,
      avgSessionsPerReview: 1.5,
      extraWorkCallsPerReview: 0.5,
      medianSecondsBetweenCalls: 60,
    });
  });

  it('reports task success and researcher decisions', () => {
    expect(summary.taskSuccess).toEqual({
      reviewsOpened: 2,
      reviewsSeen: 2,
      reviewsFullyAssessed: 1,
      completionRate: 0.5,
      medianMinutesToFullCoverage: 61,
      medianCallsToFullCoverage: 5,
      reviewsWithDecision: 1,
      reviewsExported: 1,
      abandonedReviews: 1,
    });
    expect(summary.decisions).toEqual({
      total: 3,
      accept: 1,
      reject: 1,
      unresolved: 0,
      undo: 1,
      acceptRate: 0.5,
      undoRate: 0.333,
      medianMinutesToFirstDecision: 62,
    });
  });

  it('handles an empty log and formats a readable report', () => {
    const empty = summarizeUsage([]);
    expect(empty.window.events).toBe(0);
    expect(empty.responsiveness.avgMs).toBeNull();
    expect(empty.retention.returningUserRate).toBeNull();
    expect(formatUsageSummary(empty)).toContain('n/a');
    const text = formatUsageSummary(summary);
    expect(text).toContain('returning users 1/2 (50%)');
    expect(text).toContain('accept rate 50%');
    expect(text).toContain('not satisfaction');
  });
});
