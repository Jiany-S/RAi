import type { UsageEvent } from './usage-metrics.js';

export interface UsageSummaryOptions {
  /** Inactivity gap that starts a new session. Default 30 minutes. */
  sessionGapMs?: number;
  /** A review idle this long and not fully assessed counts as abandoned. Default 7 days. */
  abandonAfterMs?: number;
  /** Reference time for abandonment. Default: the latest event. */
  now?: number;
}

export interface LatencyStats {
  calls: number;
  failures: number;
  avgMs: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
}

export interface UsageSummary {
  window: { from: string | null; to: string | null; events: number };
  usage: {
    toolCalls: number;
    activeUsers: number;
    activeUsersByDay: Record<string, number>;
    sessions: number;
    byTool: Record<string, LatencyStats>;
  };
  responsiveness: {
    avgMs: number | null;
    p50Ms: number | null;
    p95Ms: number | null;
    slowestTools: { tool: string; p95Ms: number }[];
  };
  reliability: {
    errorRate: number | null;
    errorsByCode: Record<string, number>;
    recoveredFailureRate: number | null;
  };
  retention: {
    users: number;
    returningUsers: number;
    returningUserRate: number | null;
    avgActiveDaysPerUser: number | null;
    avgSessionsPerUser: number | null;
    returnedWithin7DaysRate: number | null;
  };
  backAndForth: {
    avgCallsPerSession: number | null;
    medianCallsPerSession: number | null;
    avgCallsPerReview: number | null;
    avgSessionsPerReview: number | null;
    medianSecondsBetweenCalls: number | null;
    extraWorkCallsPerReview: number | null;
  };
  taskSuccess: {
    reviewsOpened: number;
    reviewsSeen: number;
    reviewsFullyAssessed: number;
    completionRate: number | null;
    medianMinutesToFullCoverage: number | null;
    medianCallsToFullCoverage: number | null;
    reviewsWithDecision: number;
    reviewsExported: number;
    abandonedReviews: number;
  };
  decisions: {
    total: number;
    accept: number;
    reject: number;
    unresolved: number;
    undo: number;
    acceptRate: number | null;
    undoRate: number | null;
    medianMinutesToFirstDecision: number | null;
  };
}

const minute = 60_000,
  day = 86_400_000;

function round(value: number, digits = 3) {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}
function ratio(part: number, whole: number) {
  return whole > 0 ? round(part / whole) : null;
}
function mean(values: readonly number[]) {
  return values.length
    ? round(values.reduce((a, b) => a + b, 0) / values.length, 2)
    : null;
}
/** Nearest-rank percentile. */
function percentile(values: readonly number[], p: number) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return round(sorted[rank - 1]!, 2);
}
function latency(events: readonly UsageEvent[]): LatencyStats {
  const durations = events.map((e) => e.durationMs);
  return {
    calls: events.length,
    failures: events.filter((e) => e.outcome === 'failure').length,
    avgMs: mean(durations),
    p50Ms: percentile(durations, 50),
    p95Ms: percentile(durations, 95),
  };
}
function groupBy<T>(items: readonly T[], key: (item: T) => string | undefined) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    if (k === undefined) continue;
    const list = groups.get(k);
    if (list) list.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}
const time = (e: UsageEvent) => Date.parse(e.at);
function fullyAssessed(e: UsageEvent) {
  if (e.outcome !== 'success') return false;
  const p = e.progress;
  if (!p) return false;
  const scope = p.prepared ?? p.total;
  return scope > 0 && p.assessed >= scope;
}

/** Pure summary over validated events. Events may arrive in any order. */
export function summarizeUsage(
  input: readonly UsageEvent[],
  options: UsageSummaryOptions = {},
): UsageSummary {
  const gap = options.sessionGapMs ?? 30 * minute;
  const abandonAfter = options.abandonAfterMs ?? 7 * day;
  const ordered = [...input].sort((a, b) => time(a) - time(b));
  const now = options.now ?? (ordered.length ? time(ordered.at(-1)!) : 0);
  const events = ordered.filter((e) => time(e) <= now);
  const first = events[0],
    last = events.at(-1);

  // Sessions: per user, split on inactivity. Events without a user are excluded.
  const byUser = groupBy(events, (e) => e.user);
  const sessions: UsageEvent[][] = [];
  const sessionOf = new Map<UsageEvent, number>();
  for (const list of byUser.values()) {
    let current: UsageEvent[] = [];
    for (const e of list) {
      const prev = current.at(-1);
      if (prev && time(e) - time(prev) > gap) {
        sessions.push(current);
        current = [];
      }
      current.push(e);
      sessionOf.set(e, sessions.length);
    }
    if (current.length) sessions.push(current);
  }

  const activeUsersByDay: Record<string, number> = {};
  for (const [day, list] of groupBy(events, (e) => e.at.slice(0, 10)))
    activeUsersByDay[day] = new Set(list.flatMap((e) => e.user ?? [])).size;

  const byTool: Record<string, LatencyStats> = {};
  for (const [tool, list] of [...groupBy(events, (e) => e.tool)].sort())
    byTool[tool] = latency(list);

  const failures = events.filter((e) => e.outcome === 'failure');
  const errorsByCode: Record<string, number> = {};
  for (const e of failures) {
    const code = e.errorCode ?? 'UNKNOWN';
    errorsByCode[code] = (errorsByCode[code] ?? 0) + 1;
  }
  // Recovery is only attributable within an authenticated session.
  let recovered = 0,
    attributable = 0;
  for (const f of failures) {
    const session = sessionOf.get(f);
    if (session === undefined) continue;
    attributable++;
    const list = sessions[session]!;
    if (
      list.some(
        (e) =>
          e.tool === f.tool && e.outcome === 'success' && time(e) > time(f),
      )
    )
      recovered++;
  }

  const users = [...byUser.values()];
  const activeDays = users.map(
    (list) => new Set(list.map((e) => e.at.slice(0, 10))).size,
  );
  const sessionsPerUser = new Map<string, number>();
  for (const s of sessions)
    sessionsPerUser.set(
      s[0]!.user!,
      (sessionsPerUser.get(s[0]!.user!) ?? 0) + 1,
    );
  // Return within 7 days: only users first seen at least 7 days before the window end.
  const eligible = users.filter((list) => now - time(list[0]!) >= 7 * day);
  const returned7 = eligible.filter((list) =>
    list.some(
      (e) =>
        e.at.slice(0, 10) !== list[0]!.at.slice(0, 10) &&
        time(e) - time(list[0]!) <= 7 * day,
    ),
  );

  const gaps: number[] = [];
  for (const s of sessions)
    for (let i = 1; i < s.length; i++)
      gaps.push((time(s[i]!) - time(s[i - 1]!)) / 1000);

  // Owned-review tools have no coverage observations. Keep their calls in
  // reliability/usage, but outside native review completion and abandonment.
  const byReview = [
    ...groupBy(
      events.filter((e) => e.tool.startsWith('rai_review_')),
      (e) => e.review,
    ).values(),
  ];
  const reviewSessions = byReview.map(
    (list) =>
      new Set(list.flatMap((e) => sessionOf.get(e) ?? []).map(String)).size,
  );
  const completed = byReview.flatMap((list) => {
    const index = list.findIndex(fullyAssessed);
    return index < 0
      ? []
      : [
          {
            minutes: (time(list[index]!) - time(list[0]!)) / minute,
            calls: index + 1,
          },
        ];
  });
  const decisionsOf = (list: readonly UsageEvent[]) =>
    list.filter((e) => e.decision && e.outcome === 'success');
  const firstDecisionMinutes = byReview.flatMap((list) => {
    const d = decisionsOf(list)[0];
    return d ? [(time(d) - time(list[0]!)) / minute] : [];
  });
  const abandoned = byReview.filter(
    (list) =>
      !list.some(fullyAssessed) && now - time(list.at(-1)!) >= abandonAfter,
  );

  const decisions = events.filter(
    (e) =>
      e.tool === 'rai_review_decide' && e.outcome === 'success' && e.decision,
  );
  const tally = { accept: 0, reject: 0, unresolved: 0, undo: 0 };
  for (const e of decisions) tally[e.decision!]++;
  const judged = tally.accept + tally.reject + tally.unresolved;

  const overall = latency(events);
  const success = events.filter((e) => e.outcome === 'success');
  return {
    window: {
      from: first?.at ?? null,
      to: last?.at ?? null,
      events: events.length,
    },
    usage: {
      toolCalls: events.length,
      activeUsers: byUser.size,
      activeUsersByDay,
      sessions: sessions.length,
      byTool,
    },
    responsiveness: {
      avgMs: overall.avgMs,
      p50Ms: overall.p50Ms,
      p95Ms: overall.p95Ms,
      slowestTools: Object.entries(byTool)
        .flatMap(([tool, s]) =>
          s.p95Ms === null ? [] : [{ tool, p95Ms: s.p95Ms }],
        )
        .sort((a, b) => b.p95Ms - a.p95Ms)
        .slice(0, 3),
    },
    reliability: {
      errorRate: ratio(failures.length, events.length),
      errorsByCode,
      recoveredFailureRate: ratio(recovered, attributable),
    },
    retention: {
      users: byUser.size,
      returningUsers: activeDays.filter((d) => d >= 2).length,
      returningUserRate: ratio(
        activeDays.filter((d) => d >= 2).length,
        byUser.size,
      ),
      avgActiveDaysPerUser: mean(activeDays),
      avgSessionsPerUser: mean([...sessionsPerUser.values()]),
      returnedWithin7DaysRate: ratio(returned7.length, eligible.length),
    },
    backAndForth: {
      avgCallsPerSession: mean(sessions.map((s) => s.length)),
      medianCallsPerSession: percentile(
        sessions.map((s) => s.length),
        50,
      ),
      avgCallsPerReview: mean(byReview.map((l) => l.length)),
      avgSessionsPerReview: mean(reviewSessions),
      medianSecondsBetweenCalls: percentile(gaps, 50),
      extraWorkCallsPerReview: mean(
        byReview.map((l) =>
          Math.max(
            0,
            l.filter(
              (e) => e.tool === 'rai_review_work' && e.outcome === 'success',
            ).length - 1,
          ),
        ),
      ),
    },
    taskSuccess: {
      reviewsOpened: success.filter((e) => e.tool === 'rai_review_open').length,
      reviewsSeen: byReview.length,
      reviewsFullyAssessed: completed.length,
      completionRate: ratio(completed.length, byReview.length),
      medianMinutesToFullCoverage: percentile(
        completed.map((c) => c.minutes),
        50,
      ),
      medianCallsToFullCoverage: percentile(
        completed.map((c) => c.calls),
        50,
      ),
      reviewsWithDecision: byReview.filter((l) => decisionsOf(l).length > 0)
        .length,
      reviewsExported: byReview.filter((l) =>
        l.some(
          (e) => e.tool === 'rai_review_download' && e.outcome === 'success',
        ),
      ).length,
      abandonedReviews: abandoned.length,
    },
    decisions: {
      total: decisions.length,
      ...tally,
      acceptRate: ratio(tally.accept, judged),
      undoRate: ratio(tally.undo, decisions.length),
      medianMinutesToFirstDecision: percentile(firstDecisionMinutes, 50),
    },
  };
}

function show(value: number | null, suffix = '') {
  return value === null ? 'n/a' : `${value}${suffix}`;
}
function pct(value: number | null) {
  return value === null ? 'n/a' : `${round(value * 100, 1)}%`;
}

/** Plain-text developer report. */
export function formatUsageSummary(s: UsageSummary): string {
  const lines = [
    `RAi usage summary (${s.window.events} events, ${s.window.from ?? '-'} to ${s.window.to ?? '-'})`,
    '',
    'Usage',
    `  tool calls ${s.usage.toolCalls}, active users ${s.usage.activeUsers}, sessions ${s.usage.sessions}`,
    ...Object.entries(s.usage.activeUsersByDay).map(
      ([d, n]) => `  ${d}: ${n} active user(s)`,
    ),
    '',
    'Responsiveness (server time)',
    `  avg ${show(s.responsiveness.avgMs, ' ms')}, median ${show(s.responsiveness.p50Ms, ' ms')}, p95 ${show(s.responsiveness.p95Ms, ' ms')}`,
    ...s.responsiveness.slowestTools.map(
      (t) => `  slow: ${t.tool} p95 ${t.p95Ms} ms`,
    ),
    '',
    'Reliability',
    `  error rate ${pct(s.reliability.errorRate)}, recovered failures ${pct(s.reliability.recoveredFailureRate)}`,
    ...Object.entries(s.reliability.errorsByCode).map(
      ([c, n]) => `  ${c}: ${n}`,
    ),
    '',
    'Retention',
    `  returning users ${s.retention.returningUsers}/${s.retention.users} (${pct(s.retention.returningUserRate)})`,
    `  avg active days/user ${show(s.retention.avgActiveDaysPerUser)}, avg sessions/user ${show(s.retention.avgSessionsPerUser)}, returned within 7 days ${pct(s.retention.returnedWithin7DaysRate)}`,
    '',
    'Back-and-forth',
    `  calls/session avg ${show(s.backAndForth.avgCallsPerSession)} median ${show(s.backAndForth.medianCallsPerSession)}`,
    `  calls/review ${show(s.backAndForth.avgCallsPerReview)}, sessions/review ${show(s.backAndForth.avgSessionsPerReview)}, extra work calls/review ${show(s.backAndForth.extraWorkCallsPerReview)}`,
    `  median gap between calls ${show(s.backAndForth.medianSecondsBetweenCalls, ' s')}`,
    '',
    'Task success',
    `  reviews opened ${s.taskSuccess.reviewsOpened}, seen ${s.taskSuccess.reviewsSeen}, fully assessed ${s.taskSuccess.reviewsFullyAssessed} (${pct(s.taskSuccess.completionRate)})`,
    `  to full coverage: median ${show(s.taskSuccess.medianMinutesToFullCoverage, ' min')}, ${show(s.taskSuccess.medianCallsToFullCoverage)} calls`,
    `  with a decision ${s.taskSuccess.reviewsWithDecision}, exported ${s.taskSuccess.reviewsExported}, abandoned ${s.taskSuccess.abandonedReviews}`,
    '',
    'Researcher decisions',
    `  ${s.decisions.total} total: accept ${s.decisions.accept}, reject ${s.decisions.reject}, unresolved ${s.decisions.unresolved}, undo ${s.decisions.undo}`,
    `  accept rate ${pct(s.decisions.acceptRate)}, undo rate ${pct(s.decisions.undoRate)}, median time to first decision ${show(s.decisions.medianMinutesToFirstDecision, ' min')}`,
    '',
    'Behaviour signals only: not satisfaction, semantic correctness or literature completeness.',
  ];
  return lines.join('\n');
}
