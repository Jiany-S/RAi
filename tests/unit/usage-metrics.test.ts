import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createJsonlUsageSink,
  createUsageMetrics,
  deriveUsagePseudonymKey,
  parseUsageJsonl,
  toUsageEvent,
  usagePseudonym,
} from '../../src/observability/usage-metrics.js';
import type { UsageEvent } from '../../src/observability/usage-metrics.js';

const key = deriveUsagePseudonymKey(Buffer.alloc(32, 7));
const panel = {
  ref: { handle: 'review-handle-secret' },
  state: 'reviewing',
  manuscript: { format: 'latex' },
  progress: { assessed: 5, total: 12, prepared: 12 },
  counts: { accepted: 1, rejected: 0, unresolved: 0, pending: 2 },
  findings: [{}, {}, {}],
};

describe('usage events', () => {
  it('never retains caller text disguised as a tool name', () => {
    for (const tool of [
      'rai_private_manuscript_title',
      'arbitrary private input',
    ]) {
      const event = toUsageEvent({ tool, startedAt: 0, durationMs: 1 }, key)!;
      expect(event.tool).toBe('rai_unknown_tool');
      expect(JSON.stringify(event)).not.toContain(tool);
    }
  });
  it('pseudonymizes subjects and handles with a keyed, stable digest', () => {
    const event = toUsageEvent(
      {
        tool: 'rai_review_work',
        startedAt: Date.UTC(2026, 11, 5, 10),
        durationMs: 12.4,
        subject: 'auth0|researcher',
        panel,
        batchUnits: 5,
      },
      key,
    )!;
    expect(event).toEqual({
      schema: 'rai-usage@1',
      at: '2026-12-05T10:00:00.000Z',
      tool: 'rai_review_work',
      outcome: 'success',
      durationMs: 12,
      user: usagePseudonym(key, 'user', 'auth0|researcher'),
      review: usagePseudonym(key, 'review', 'review-handle-secret'),
      format: 'latex',
      state: 'reviewing',
      progress: { assessed: 5, total: 12, prepared: 12 },
      counts: { accepted: 1, rejected: 0, unresolved: 0, pending: 2 },
      findings: 3,
      batchUnits: 5,
    });
    const text = JSON.stringify(event);
    expect(text).not.toContain('auth0');
    expect(text).not.toContain('review-handle-secret');
    expect(usagePseudonym(key, 'user', 'auth0|researcher')).toBe(event.user);
    expect(
      usagePseudonym(
        deriveUsagePseudonymKey(Buffer.alloc(32, 8)),
        'user',
        'auth0|researcher',
      ),
    ).not.toBe(event.user);
    // Owned reviews have no panel; their identifier is pseudonymized the same way.
    const owned = toUsageEvent(
      {
        tool: 'rai_project_review_save',
        startedAt: 0,
        durationMs: 1,
        reviewRef: 'owned-review-id',
      },
      key,
    )!;
    expect(owned.review).toBe(usagePseudonym(key, 'review', 'owned-review-id'));
    expect(JSON.stringify(owned)).not.toContain('owned-review-id');
    // The same raw value pseudonymizes differently as a user and as a review.
    expect(usagePseudonym(key, 'review', 'x')).not.toBe(
      usagePseudonym(key, 'user', 'x'),
    );
  });

  it('records failures with their safe code and keeps timing when details are out of contract', () => {
    const failure = toUsageEvent(
      {
        tool: 'rai_review_decide',
        startedAt: 0,
        durationMs: 3,
        errorCode: 'REVIEW_VERSION_CONFLICT',
        decision: 'accept',
      },
      key,
    );
    expect(failure).toMatchObject({
      outcome: 'failure',
      errorCode: 'REVIEW_VERSION_CONFLICT',
      decision: 'accept',
    });
    const odd = toUsageEvent(
      {
        tool: 'rai_review_decide',
        startedAt: 0,
        durationMs: 3,
        subject: 's',
        decision: 'free text from a client',
        exportKind: { nested: true },
      },
      key,
    )!;
    expect(odd).toEqual({
      schema: 'rai-usage@1',
      at: '1970-01-01T00:00:00.000Z',
      tool: 'rai_review_decide',
      outcome: 'success',
      durationMs: 3,
      user: usagePseudonym(key, 'user', 's'),
    });
    expect(
      toUsageEvent({ tool: 'not a tool', startedAt: 0, durationMs: 1 }, key),
    ).toMatchObject({ tool: 'rai_unknown_tool' });
  });

  it('never throws into the observed call when the sink fails', async () => {
    const usage = createUsageMetrics({
      key,
      sink: {
        write: () => Promise.reject(new Error('disk full')),
      },
    });
    expect(() =>
      usage.observe({ tool: 'rai_profile', startedAt: 0, durationMs: 1 }),
    ).not.toThrow();
    const throwing = createUsageMetrics({
      key,
      sink: {
        write: () => {
          throw new Error('sync failure');
        },
      },
    });
    expect(() =>
      throwing.observe({ tool: 'rai_profile', startedAt: 0, durationMs: 1 }),
    ).not.toThrow();
    await new Promise((resolve) => setImmediate(resolve));
  });

  it('appends one parseable JSON line per event and rejects invalid lines', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'rai-usage-'));
    try {
      const path = join(dir, 'nested', 'usage.jsonl');
      const sink = createJsonlUsageSink(path);
      const events: UsageEvent[] = Array.from({ length: 20 }, (_, i) => ({
        schema: 'rai-usage@1',
        at: new Date(Date.UTC(2026, 11, 5, 0, i)).toISOString(),
        tool: 'rai_review_work',
        outcome: 'success',
        durationMs: i,
      }));
      await Promise.all(events.map((event) => sink.write(event)));
      const text = await readFile(path, 'utf8');
      expect(parseUsageJsonl(text)).toEqual({ events, rejected: 0 });
      expect(
        parseUsageJsonl(
          text + 'not json\n{"schema":"rai-usage@1","manuscript":"x"}\n\n',
        ).rejected,
      ).toBe(2);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
