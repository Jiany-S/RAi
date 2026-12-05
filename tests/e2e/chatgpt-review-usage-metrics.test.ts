import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { expect, it } from 'vitest';
import { registerChatReviewTools } from '../../src/chatgpt-review/mcp.js';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { createMemoryChatReviewStore } from '../../src/chatgpt-review/state.js';
import type { UsageObservation } from '../../src/observability/usage-metrics.js';
import {
  createUsageMetrics,
  deriveUsagePseudonymKey,
} from '../../src/observability/usage-metrics.js';
import type { UsageEvent } from '../../src/observability/usage-metrics.js';
import { summarizeUsage } from '../../src/observability/usage-summary.js';
import { chatAccess } from '../helpers/chatgpt-review.js';

const subject = '7d2f4c1e-9a3b-4f6d-8e21-5b0c9d7a6f13';

async function harness(
  usage: Parameters<typeof registerChatReviewTools>[1]['usage'],
) {
  const access = await chatAccess('latex');
  access.project.ownerId = subject;
  const store = createMemoryChatReviewStore(async (actor, project) =>
    actor === subject && project === access.project.id
      ? {
          project: {
            id: access.project.id,
            title: access.project.title,
            activeSnapshotId: access.project.activeSnapshotId,
            sourceGeneration: access.sourceGeneration ?? 0,
          },
          source: {
            rawHash: access.snapshot.rawHash,
            derivedHash: access.snapshot.derivedHash!,
          },
        }
      : undefined,
  );
  let clock = Date.UTC(2026, 11, 5);
  const reviews = createChatReviewService({
    snapshots: {
      getCurrentReviewSnapshot: async (actor, project, snapshot) =>
        actor === subject &&
        project === access.project.id &&
        snapshot === access.snapshot.id
          ? access
          : undefined,
    },
    store,
    now: () => new Date(clock++),
  });
  const server = new McpServer({ name: 'rai-usage-test', version: '1' });
  registerChatReviewTools(server, {
    origin: 'https://rai.example',
    html: '<!doctype html><main id="root">RAi</main>',
    reviews,
    authorize: async () => ({ subject }),
    ...(usage ? { usage } : {}),
  });
  const client = new Client({ name: 'rai-usage-test', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  const call = async (name: string, args: Record<string, unknown>) =>
    (await client.callTool({ name, arguments: args })) as unknown as {
      isError?: boolean;
      structuredContent?: { result: Record<string, unknown> };
      content: { text: string }[];
    };
  async function journey() {
    const opened = await call('rai_review_open', {
      projectId: access.project.id,
      snapshotId: access.snapshot.id,
    });
    const review = opened.structuredContent!.result.review as {
      ref: { handle: string; version: number };
    };
    const work = await call('rai_review_work', { handle: review.ref.handle });
    const batch = work.structuredContent!.result.batch as {
      id: string;
      units: { id: string; text?: string }[];
    };
    const recorded = await call('rai_review_record', {
      handle: review.ref.handle,
      expectedVersion: review.ref.version,
      batchId: batch.id,
      assessments: batch.units.map(({ id }) => ({ unitId: id, findings: [] })),
    });
    const panel = await call('rai_review_panel', {
      handle: review.ref.handle,
    });
    const missing = await call('rai_review_work', {
      handle: 'f'.repeat(48),
    });
    return { review, batch, results: [opened, work, recorded, panel, missing] };
  }
  return { journey, close: () => client.close() };
}

it('records metadata-only usage events without changing tool results', async () => {
  const events: UsageEvent[] = [];
  const usage = createUsageMetrics({
    key: deriveUsagePseudonymKey(Buffer.alloc(32, 3)),
    sink: {
      write: async (event) => {
        events.push(event);
      },
    },
  });
  const observed = await harness(usage);
  const plain = await harness(undefined);
  try {
    const withUsage = await observed.journey();
    const without = await plain.journey();
    // Same outcomes and same result shapes with and without metrics.
    expect(withUsage.results.map((r) => r.isError ?? false)).toEqual([
      false,
      false,
      false,
      false,
      true,
    ]);
    expect(without.results.map((r) => r.isError ?? false)).toEqual(
      withUsage.results.map((r) => r.isError ?? false),
    );
    expect(withUsage.results[4]!.content[0]!.text).toBe(
      without.results[4]!.content[0]!.text,
    );
    expect(
      withUsage.results.map((r) =>
        Object.keys(r.structuredContent?.result ?? {}).sort(),
      ),
    ).toEqual(
      without.results.map((r) =>
        Object.keys(r.structuredContent?.result ?? {}).sort(),
      ),
    );

    expect(events.map((e) => [e.tool, e.outcome, e.errorCode])).toEqual([
      ['rai_review_open', 'success', undefined],
      ['rai_review_work', 'success', undefined],
      ['rai_review_record', 'success', undefined],
      ['rai_review_panel', 'success', undefined],
      ['rai_review_work', 'failure', 'REVIEW_NOT_FOUND'],
    ]);
    expect(events[1]!.batchUnits).toBe(withUsage.batch.units.length);
    expect(events[2]!.progress!.assessed).toBe(withUsage.batch.units.length);
    expect(new Set(events.map((e) => e.user)).size).toBe(1);
    expect(new Set(events.slice(0, 4).map((e) => e.review)).size).toBe(1);

    const serialized = JSON.stringify(events);
    expect(serialized).not.toContain(subject);
    expect(serialized).not.toContain(withUsage.review.ref.handle);
    for (const unit of withUsage.batch.units)
      if (unit.text && unit.text.length > 12)
        expect(serialized).not.toContain(unit.text);

    const summary = summarizeUsage(events);
    expect(summary.usage.activeUsers).toBe(1);
    expect(summary.taskSuccess.reviewsOpened).toBe(1);
    expect(summary.reliability.errorsByCode).toEqual({ REVIEW_NOT_FOUND: 1 });
  } finally {
    await observed.close();
    await plain.close();
  }
});

it('keeps tool results intact when the usage recorder throws', async () => {
  const seen: UsageObservation[] = [];
  const observed = await harness({
    observe(observation) {
      seen.push(observation);
      throw new Error('recorder failure');
    },
  });
  try {
    const { results } = await observed.journey();
    expect(results.map((r) => r.isError ?? false)).toEqual([
      false,
      false,
      false,
      false,
      true,
    ]);
    expect(seen).toHaveLength(5);
  } finally {
    await observed.close();
  }
});
