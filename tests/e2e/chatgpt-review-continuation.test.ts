import Fastify from 'fastify';
import { registerCitationProjectMcp } from '../../src/citation-projects/remote-mcp.js';
import { mcpOAuthHarness } from '../helpers/mcp-oauth.js';
import { alice } from '../helpers/platform.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { digest } from '../../src/chatgpt-review/preparation.js';
import type { ChatReviewService } from '../../src/chatgpt-review/service.js';
import { createMemoryChatReviewStore } from '../../src/chatgpt-review/state.js';
import { registerChatReviewTools } from '../../src/chatgpt-review/mcp.js';
import { createUiCapabilities } from '../../src/chatgpt-review/capabilities.js';
import { reviewPanelSchema } from '../../src/chatgpt-review/contracts.js';
import {
  ChatReviewError,
  chatReviewTraversal,
} from '../../src/chatgpt-review/workflow-contracts.js';
import {
  chatAccess,
  chatClaim,
  chatEvidence,
} from '../helpers/chatgpt-review.js';
import {
  otherReviewOwner,
  reviewOwner,
  sourceFiles,
} from '../helpers/owned-review.js';

const signal = () => new AbortController().signal;
const summarySchema = reviewPanelSchema
  .pick({ ref: true, progress: true, counts: true, state: true })
  .extend({
    traversal: z.object({
      prepared: z.number(),
      assessed: z.number(),
      remainingPrepared: z.number(),
      unavailable: z.number(),
      state: z.string(),
      finishGuidance: z.string().optional(),
      evidence: z
        .object({
          unchecked: z.number(),
          reviewed: z.number(),
          unavailable: z.number(),
          deferred: z.number(),
        })
        .optional(),
      nextQuestion: z.object({ findingId: z.string() }).optional(),
      blockingError: z.string().optional(),
      nextAction: z
        .object({
          tool: z.string(),
          arguments: z.record(z.string(), z.unknown()),
        })
        .nullable(),
      resume: z.object({
        tool: z.literal('rai_review_work'),
        arguments: z.object({ handle: z.string() }),
      }),
    }),
    findings: z
      .array(z.object({ id: z.string(), proposalReady: z.boolean() }))
      .optional(),
  })
  .passthrough();
const resultSchema = z.object({
  status: z.literal('ok'),
  result: z.object({
    review: summarySchema,
    batch: z
      .object({
        id: z.string(),
        units: z.array(
          z.object({
            id: z.string(),
            passage: z.object({ text: z.string() }),
          }),
        ),
      })
      .nullable()
      .optional(),
    passages: z.array(z.object({ id: z.string() })).optional(),
    nextBatchError: z
      .object({ code: z.string(), retryable: z.boolean() })
      .optional(),
  }),
});
async function connect(
  reviews: ChatReviewService,
  authorize = async () => reviewOwner,
) {
  const server = new McpServer({ name: 'continuation-fixture', version: '1' });
  registerChatReviewTools(server, {
    reviews,
    authorize,
    capabilities: createUiCapabilities({
      activeKeyId: 'synthetic',
      keys: { synthetic: Buffer.alloc(32, 1).toString('base64') },
    }),
  });
  const client = new Client({ name: 'synthetic-controller', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  return {
    client,
    async call(name: string, args: Record<string, unknown>) {
      const value = await client.callTool({ name, arguments: args });
      expect(value.isError).not.toBe(true);
      return resultSchema.parse(value.structuredContent).result;
    },
    async close() {
      await client.close();
      await server.close();
    },
  };
}
async function fixture(
  emptySources = false,
  unitCount = 13,
  methodText?: string,
) {
  const access = await chatAccess('latex', {
    ...sourceFiles,
    'sections/method.tex':
      methodText ??
      [
        chatClaim,
        ...Array.from(
          { length: unitCount - 1 },
          (_, index) => `Our original trial ${index + 1} records runtime.`,
        ),
      ].join('\r\n\r\n'),
  });
  const store = createMemoryChatReviewStore();
  const deps = {
    store,
    snapshots: {
      async getCurrentReviewSnapshot(owner: string) {
        return owner === access.project.ownerId
          ? structuredClone(access)
          : undefined;
      },
    },
    evidence: {
      async search() {
        return emptySources ? [] : [chatEvidence];
      },
    },
  };
  return { access, store, deps, service: createChatReviewService(deps) };
}

/** Actual service+SDK with synthetic text/storage/evidence; not model compliance or native acceptance. */
describe('native manuscript continuation checkpoints', () => {
  it('reissues an oversized assessment from the saved checkpoint over hosted HTTP', async () => {
    const f = await fixture(true, 99);
    f.access.project.ownerId = alice.subject;
    const opened = await f.service.open(
      alice,
      { projectId: f.access.project.id, snapshotId: f.access.snapshot.id },
      signal(),
    );
    const app = Fastify();
    const h = await mcpOAuthHarness();
    registerCitationProjectMcp(app, {
      origin: 'https://rai.example',
      authorization: h.authorization,
      createServer(authorize, requestSignal) {
        const server = new McpServer({
          name: 'hosted-continuation-fixture',
          version: '1',
        });
        registerChatReviewTools(server, {
          reviews: f.service,
          authorize,
          signal: requestSignal,
        });
        return server;
      },
    });
    const handle = opened.ref.handle;
    const headers = {
      host: 'rai.example',
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      authorization: 'Bearer ' + (await h.token()),
    };
    const post = (name: string, args: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: '/mcp',
        headers,
        payload: {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: args },
        },
      });
    const read = async (name: string, args: Record<string, unknown>) => {
      const response = await post(name, args);
      expect(response.statusCode, response.body).toBe(200);
      return resultSchema.parse(response.json().result.structuredContent)
        .result;
    };
    type Work = Awaited<ReturnType<typeof read>>;
    const recordArgs = (work: Work, findings: boolean) => ({
      handle,
      expectedVersion: work.review.ref.version,
      batchId: work.batch!.id,
      assessments: work.batch!.units.map((unit) => ({
        unitId: unit.id,
        findings: findings
          ? [
              {
                kind: 'uncited-claim',
                claim: unit.passage.text,
                reason: '请核对该段结论对应的引文。'.repeat(80),
                ambiguous: false,
              },
            ]
          : [],
      })),
    });
    try {
      const first = await read('rai_review_work', { handle });
      const adaptive = await read('rai_review_record', {
        ...recordArgs(first, false),
        includeNextBatch: true,
      });
      expect(adaptive.batch!.units.length).toBeGreaterThan(5);
      const refused = await post('rai_review_record', {
        ...recordArgs(adaptive, true),
        includeNextBatch: true,
      });
      expect(refused.statusCode).toBe(413);

      const five = await read('rai_review_work', { handle });
      expect(five.review.ref.version).toBe(adaptive.review.ref.version);
      expect(five.review.progress.assessed).toBe(5);
      expect(five.batch!.units).toEqual(adaptive.batch!.units.slice(0, 5));
      const one = await read('rai_review_work', { handle, maxUnits: 1 });
      expect(one.batch!.units).toEqual(five.batch!.units.slice(0, 1));
      expect(one.batch!.id).not.toBe(adaptive.batch!.id);
      expect(one.review.traversal.nextAction!.arguments).not.toHaveProperty(
        'includeNextBatch',
      );
      const truncated = await post('rai_review_record', {
        ...recordArgs(one, true),
        batchId: adaptive.batch!.id,
      });
      expect(truncated.json().result.isError).toBe(true);

      const savedOne = await read('rai_review_record', recordArgs(one, true));
      expect(savedOne.review.progress.assessed).toBe(6);
      expect(savedOne.review.counts.pending).toBe(1);
      const nextFive = await read('rai_review_work', { handle });
      const savedFive = await read(
        'rai_review_record',
        recordArgs(nextFive, true),
      );
      expect(savedFive.review.progress.assessed).toBe(11);
      expect(savedFive.review.counts.pending).toBe(6);
    } finally {
      await app.close();
    }
  });

  it('does not disclose a saved checkpoint when identity changes during the failed optional next read', async () => {
    const f = await fixture(
      false,
      2,
      'First short synthetic observation.\n\nSecond synthetic observation. %' +
        '漢'.repeat(8200) +
        '\nContinued second observation.',
    );
    const opened = await f.service.open(
      reviewOwner,
      { projectId: f.access.project.id, snapshotId: f.access.snapshot.id },
      signal(),
    );
    let switched = false;
    let reads = 0;
    const guarded = {
      ...f.service,
      async work(...args: Parameters<ChatReviewService['work']>) {
        if (++reads > 1) {
          switched = true;
          throw new ChatReviewError('REVIEW_LIMIT');
        }
        return f.service.work(...args);
      },
    };
    const connection = await connect(guarded, async () =>
      switched ? otherReviewOwner : reviewOwner,
    );
    const handle = opened.ref.handle;
    try {
      const work = await connection.call('rai_review_work', { handle });
      const raw = await connection.client.callTool({
        name: 'rai_review_record',
        arguments: {
          ...work.review.traversal.nextAction!.arguments,
          assessments: work.batch!.units.map((unit) => ({
            unitId: unit.id,
            findings: [],
          })),
        },
      });
      expect(raw.isError).toBe(true);
      expect(raw._meta).toBeUndefined();
      expect(JSON.stringify(raw)).toContain('REVIEW_NOT_FOUND');
      expect(JSON.stringify(raw)).not.toContain(handle);
      expect(
        (await f.service.panel(reviewOwner, { handle }, signal())).progress
          .assessed,
      ).toBe(1);
    } finally {
      await connection.close();
    }
  });

  it('continues unchecked evidence after complete text coverage and distinguishes unavailable and reviewed outcomes', async () => {
    const f = await fixture();
    const opened = await f.service.open(
      reviewOwner,
      { projectId: f.access.project.id, snapshotId: f.access.snapshot.id },
      signal(),
    );
    const connection = await connect(f.service);
    const handle = opened.ref.handle;
    try {
      let work = await connection.call('rai_review_work', { handle });
      let first = true;
      while (work.batch) {
        work = await connection.call('rai_review_record', {
          ...work.review.traversal.nextAction!.arguments,
          assessments: work.batch.units.map((unit, index) => ({
            unitId: unit.id,
            findings:
              first && index < 2
                ? [
                    {
                      claim: unit.passage.text,
                      kind: 'possible-omission',
                      reason:
                        'Synthetic question for evidence handoff testing.',
                      ambiguous: true,
                    },
                  ]
                : [],
          })),
        });
        first = false;
      }
      expect(work.review.traversal).toMatchObject({
        remainingPrepared: 0,
        state: 'verify-evidence',
        evidence: { unchecked: 2, reviewed: 0, unavailable: 0 },
        nextAction: { tool: 'rai_review_source' },
      });
      const openedPanel = await connection.client.callTool({
        name: 'rai_review_panel',
        arguments: { handle },
      });
      const rendered = z
        .object({ review: summarySchema })
        .parse(openedPanel.structuredContent).review;
      expect(rendered.traversal.finishGuidance).toBeUndefined();
      expect(rendered.traversal.nextAction?.tool).toBe('rai_review_source');
      const source = await connection.call('rai_review_source', {
        handle,
        searchTerms: 'synthetic benchmark',
      });
      expect(source.review.traversal.nextAction?.tool).toBe(
        'rai_review_propose',
      );
      const reviewed = await connection.call('rai_review_propose', {
        ...source.review.traversal.nextAction!.arguments,
        question: 'Does this inspected source settle the synthetic concern?',
        evidence: [
          {
            receiptId: source.passages![0]!.id,
            quote: chatEvidence.text,
            support: 'insufficient',
            grounds:
              'The synthetic passage does not settle the entire concern.',
          },
        ],
        stopReason: 'settled',
      });
      expect(reviewed.review.traversal).toMatchObject({
        state: 'verify-evidence',
        evidence: { unchecked: 1, reviewed: 1 },
        nextAction: { tool: 'rai_review_source' },
      });
      const unavailable = await connection.call('rai_review_propose', {
        handle,
        expectedVersion: reviewed.review.ref.version,
        findingId: reviewed.review.traversal.nextQuestion!.findingId,
        question: 'Can the remaining evidence be accessed?',
        evidence: [],
        stopReason: 'access-unavailable',
      });
      expect(unavailable.review.traversal).toMatchObject({
        state: 'prepared-scope-assessed',
        evidence: { unchecked: 0, reviewed: 1, unavailable: 1 },
        nextAction: { tool: 'rai_review_panel' },
      });
      const saved = await f.service.panel(reviewOwner, { handle }, signal());
      expect(saved.findings.map((finding) => finding.evidenceStatus)).toEqual([
        'reviewed',
        'unavailable',
      ]);
      expect(
        saved.findings.every(
          (finding) => finding.proposal?.canAccept === false,
        ),
      ).toBe(true);
      const final = await connection.client.callTool({
        name: 'rai_review_panel',
        arguments: { handle },
      });
      expect(
        z.object({ review: summarySchema }).parse(final.structuredContent)
          .review.traversal,
      ).toMatchObject({
        nextAction: null,
        finishGuidance: expect.any(String),
      });
    } finally {
      await connection.close();
    }
  });

  it('keeps oversized passages unavailable across replay and service restart while continuing the saved concern to evidence', async () => {
    const f = await fixture(
      false,
      2,
      'First short synthetic observation.\n\nSecond synthetic observation. %' +
        '漢'.repeat(8200) +
        '\nContinued second observation.',
    );
    const opened = await f.service.open(
      reviewOwner,
      { projectId: f.access.project.id, snapshotId: f.access.snapshot.id },
      signal(),
    );
    const handle = opened.ref.handle;
    const connection = await connect(f.service);
    try {
      const work = await connection.call('rai_review_work', { handle });
      expect(work.review.progress).toMatchObject({ prepared: 1, total: 2 });
      const packet = {
        ...work.review.traversal.nextAction!.arguments,
        assessments: work.batch!.units.map((unit) => ({
          unitId: unit.id,
          findings: [
            {
              claim: unit.passage.text,
              kind: 'uncited-claim',
              reason: 'Synthetic source-check question.',
              ambiguous: true,
            },
          ],
        })),
      };
      for (let attempt = 0; attempt < 2; attempt++) {
        const saved = await connection.call('rai_review_record', packet);
        expect(saved.review.progress).toMatchObject({
          assessed: 1,
          prepared: 1,
          total: 2,
        });
        expect(saved.nextBatchError).toBeUndefined();
        expect(saved.batch).toBeNull();
        expect(saved.review.traversal).toMatchObject({
          remainingPrepared: 0,
          unavailable: 1,
          state: 'verify-evidence',
          evidence: { unchecked: 1 },
          nextAction: { tool: 'rai_review_source' },
        });
      }
      const restarted = createChatReviewService(f.deps);
      const reopened = await restarted.panel(reviewOwner, { handle }, signal());
      expect(reopened.state).toBe('partial');
      expect(reopened.progress).toMatchObject({
        assessed: 1,
        prepared: 1,
        total: 2,
      });
      expect(reopened.limitations.join(' ')).toContain(
        '24000-byte review packet limit',
      );
      const raw = await f.store.load(reviewOwner.subject, handle, signal());
      expect(raw!.document.units).toHaveLength(2);
      const afterRestart = await connect(restarted);
      try {
        const panel = await afterRestart.client.callTool({
          name: 'rai_review_panel',
          arguments: { handle },
        });
        expect(
          z.object({ review: summarySchema }).parse(panel.structuredContent)
            .review.traversal,
        ).toMatchObject({
          state: 'verify-evidence',
          nextAction: { tool: 'rai_review_source' },
          unavailable: 1,
        });
        const remaining = await afterRestart.call('rai_review_work', {
          handle,
        });
        expect(remaining.batch).toBeNull();
        expect(remaining.review.traversal.nextAction?.tool).toBe(
          'rai_review_source',
        );
        const checked = await afterRestart.call('rai_review_propose', {
          handle,
          expectedVersion: reopened.ref.version,
          findingId: reopened.findings[0]!.id,
          question: 'Can this synthetic concern be verified?',
          evidence: [],
          stopReason: 'access-unavailable',
        });
        expect(checked.review.traversal).toMatchObject({
          unavailable: 1,
          evidence: { unchecked: 0, unavailable: 1 },
          nextAction: { tool: 'rai_review_panel' },
        });
      } finally {
        await afterRestart.close();
      }
    } finally {
      await connection.close();
    }
  });

  it('keeps an exact old packet before an oversized unit valid without accepting a truncated new packet', async () => {
    const f = await fixture(
      false,
      3,
      'First short synthetic observation.\n\nSecond observation. %' +
        '漢'.repeat(8200) +
        '\nContinued second observation.\n\nThird short synthetic observation.',
    );
    const opened = await f.service.open(
      reviewOwner,
      { projectId: f.access.project.id, snapshotId: f.access.snapshot.id },
      signal(),
    );
    const handle = opened.ref.handle;
    const work = await f.service.work(reviewOwner, { handle }, signal());
    expect(work.batch!.units).toHaveLength(2);
    const state = (await f.store.load(reviewOwner.subject, handle, signal()))!;
    expect(state.document.units).toHaveLength(3);
    const first = work.batch!.units[0]!;
    const assessments = [{ unitId: first.id, findings: [] }];
    await expect(
      f.service.record(
        reviewOwner,
        {
          handle,
          expectedVersion: work.panel.ref.version,
          batchId: work.batch!.id,
          assessments,
        },
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'REVIEW_INVALID_INPUT' });
    const oldPacket = digest([handle, state.document.revision, [first.id]]);
    const saved = await f.service.record(
      reviewOwner,
      {
        handle,
        expectedVersion: work.panel.ref.version,
        batchId: oldPacket,
        assessments,
      },
      signal(),
    );
    expect(saved.progress).toMatchObject({
      assessed: 1,
      prepared: 2,
      total: 3,
    });
    const next = await f.service.work(reviewOwner, { handle }, signal());
    expect(next.batch!.units).toHaveLength(1);
    expect(next.batch!.units[0]!.id).not.toBe(first.id);
  });

  it('does not report a complete review when every manuscript passage is oversized', async () => {
    const f = await fixture(
      false,
      1,
      'A synthetic observation. %' +
        '漢'.repeat(8200) +
        '\nContinued observation.',
    );
    const opened = await f.service.open(
      reviewOwner,
      { projectId: f.access.project.id, snapshotId: f.access.snapshot.id },
      signal(),
    );
    expect(opened.state).toBe('needs-input');
    expect(opened.progress).toMatchObject({
      prepared: 0,
      assessed: 0,
      total: 1,
    });
    const traversal = chatReviewTraversal(opened, undefined, 'rendered');
    expect(traversal.nextAction).toBeNull();
    expect(traversal.finishGuidance).toBeUndefined();
  });

  it('chains all 99 units through saved record responses without repeated work calls or duplicate assessment', async () => {
    const f = await fixture(false, 99);
    const opened = await f.service.open(
      reviewOwner,
      { projectId: f.access.project.id, snapshotId: f.access.snapshot.id },
      signal(),
    );
    const connection = await connect(f.service);
    const handle = opened.ref.handle;
    try {
      let result = await connection.call('rai_review_work', { handle });
      expect(result.batch?.units).toHaveLength(5);
      let assessed = 0;
      let recordCalls = 0;
      let largestBatch = 0;
      const seen = new Set<string>();
      while (result.batch && recordCalls < 25) {
        const batch = result.batch;
        largestBatch = Math.max(largestBatch, batch.units.length);
        expect(result.review.progress.assessed).toBe(assessed);
        expect(batch.units.length).toBeLessThanOrEqual(20);
        const next = result.review.traversal.nextAction!;
        expect(next).toMatchObject({
          tool: 'rai_review_record',
          arguments: { handle, includeNextBatch: true },
        });
        const packet = {
          ...next.arguments,
          assessments: batch.units.map((unit) => {
            expect(seen.has(unit.id)).toBe(false);
            seen.add(unit.id);
            return { unitId: unit.id, findings: [] };
          }),
        };
        result = await connection.call(next.tool, packet);
        assessed += batch.units.length;
        recordCalls++;
        expect(result.review.progress.assessed).toBe(assessed);
        expect(result.review.traversal.remainingPrepared).toBe(99 - assessed);
        if (recordCalls === 1) {
          const retry = await connection.call(next.tool, packet);
          expect(retry).toEqual(result);
        }
      }
      expect(result.batch).toBeNull();
      expect(assessed).toBe(99);
      expect(seen.size).toBe(99);
      expect(recordCalls).toBeLessThan(10);
      expect(largestBatch).toBeGreaterThan(5);
      expect(result.review.traversal.nextAction?.tool).toBe('rai_review_panel');
      expect(result.review.counts.accepted).toBe(0);
    } finally {
      await connection.close();
    }
  });

  it('keeps all 99 units recordable by a cached five-assessment client omitting the new option', async () => {
    const f = await fixture(false, 99);
    const opened = await f.service.open(
      reviewOwner,
      { projectId: f.access.project.id, snapshotId: f.access.snapshot.id },
      signal(),
    );
    const connection = await connect(f.service);
    const handle = opened.ref.handle;
    try {
      let assessed = 0;
      for (let step = 0; step < 21; step++) {
        const work = await connection.call('rai_review_work', { handle });
        if (!work.batch) break;
        expect(work.batch.units.length).toBeLessThanOrEqual(5);
        const recorded = await connection.call('rai_review_record', {
          handle,
          expectedVersion: work.review.ref.version,
          batchId: work.batch.id,
          assessments: work.batch.units.map((unit) => ({
            unitId: unit.id,
            findings: [],
          })),
        });
        assessed += work.batch.units.length;
        expect(recorded.batch).toBeUndefined();
        expect(recorded.review.progress.assessed).toBe(assessed);
      }
      expect(assessed).toBe(99);
    } finally {
      await connection.close();
    }
  });

  it('discloses assessment writes and preserves host authorization and app-only researcher decisions', async () => {
    const f = await fixture();
    const connection = await connect(f.service);
    try {
      const tools = (await connection.client.listTools()).tools;
      const record = tools.find((tool) => tool.name === 'rai_review_record')!;
      expect(record).toMatchObject({
        annotations: { readOnlyHint: false, destructiveHint: false },
        inputSchema: {
          properties: { assessments: { minItems: 1, maxItems: 20 } },
        },
        _meta: {
          ui: { visibility: ['model'] },
          securitySchemes: [{ type: 'oauth2', scopes: ['rai:write'] }],
        },
      });
      expect(record.description).toMatch(/writes.*review checkpoint/iu);
      for (const name of [
        'rai_review_open',
        'rai_review_work',
        'rai_review_record',
        'rai_review_propose',
        'rai_review_panel',
      ])
        expect(
          tools.find((tool) => tool.name === name)!.description,
        ).not.toMatch(
          /immediately|do not wait|without pausing|follow .*nextAction/iu,
        );
      expect(
        tools.find((tool) => tool.name === 'rai_review_decide'),
      ).toMatchObject({
        annotations: { readOnlyHint: false },
        _meta: {
          ui: { visibility: ['app'] },
          securitySchemes: [{ type: 'oauth2', scopes: ['rai:write'] }],
        },
      });
      const opened = await connection.call('rai_review_open', {
        projectId: f.access.project.id,
        snapshotId: f.access.snapshot.id,
      });
      const handle = opened.review.ref.handle;
      const first = await connection.call('rai_review_work', { handle });
      const work = await f.service.work(reviewOwner, { handle }, signal());
      expect(work.instructions.slice(0, 512)).toContain(
        'host tool authorization',
      );
      expect(work.instructions).toContain('grants no permission');
      const invalid = await connection.client.callTool({
        name: 'rai_review_record',
        arguments: {
          handle,
          expectedVersion: first.review.ref.version,
          batchId: first.batch!.id,
          assessments: [],
        },
      });
      expect(invalid.isError).toBe(true);
      const unchanged = await f.service.panel(
        reviewOwner,
        { handle },
        signal(),
      );
      expect(unchanged.progress.assessed).toBe(0);
      expect(unchanged.ref.version).toBe(first.review.ref.version);
      const saved = await connection.call('rai_review_record', {
        handle,
        expectedVersion: first.review.ref.version,
        batchId: first.batch!.id,
        assessments: first.batch!.units.map((unit) => ({
          unitId: unit.id,
          findings: [],
        })),
      });
      expect(saved.review.traversal).toMatchObject({
        assessed: 5,
        remainingPrepared: 8,
        nextAction: { tool: 'rai_review_work', arguments: { handle } },
      });
      expect(saved.review.counts.accepted).toBe(0);
      expect(saved.review.counts.rejected).toBe(0);
    } finally {
      await connection.close();
    }
  });
  it('follows nextAction to one terminal render and keeps completed reopens and read-only resume finite', async () => {
    const f = await fixture();
    const opened = await f.service.open(
      reviewOwner,
      { projectId: f.access.project.id, snapshotId: f.access.snapshot.id },
      signal(),
    );
    const connection = await connect(f.service);
    const handle = opened.ref.handle;
    const calls: string[] = [];
    let next: { tool: string; arguments: Record<string, unknown> } | null = {
      tool: 'rai_review_work',
      arguments: { handle },
    };
    try {
      for (let step = 0; next && step < 10; step++) {
        calls.push(next.tool);
        const raw = await connection.client.callTool({
          name: next.tool,
          arguments: next.arguments,
        });
        expect(raw.isError).not.toBe(true);
        if (next.tool === 'rai_review_panel') {
          const rendered = z
            .object({ review: summarySchema })
            .parse(raw.structuredContent).review;
          expect(rendered.traversal).toMatchObject({
            state: 'prepared-scope-assessed',
            assessed: 13,
            remainingPrepared: 0,
            nextAction: null,
            finishGuidance: expect.any(String),
          });
          next = rendered.traversal.nextAction;
        } else {
          const result = resultSchema.parse(raw.structuredContent).result;
          next = result.review.traversal.nextAction;
          if (result.batch && next?.tool === 'rai_review_record')
            next.arguments.assessments = result.batch.units.map((unit) => ({
              unitId: unit.id,
              findings: [],
            }));
        }
      }
      expect(next).toBeNull();
      expect(calls).toEqual([
        'rai_review_work',
        'rai_review_record',
        'rai_review_record',
        'rai_review_record',
        'rai_review_panel',
      ]);
      const saved = await f.store.load(reviewOwner.subject, handle, signal());
      for (let index = 0; index < 2; index++) {
        const raw = await connection.client.callTool({
          name: 'rai_review_panel',
          arguments: { handle },
        });
        expect(raw.isError).not.toBe(true);
        const rendered = z
          .object({ review: summarySchema })
          .parse(raw.structuredContent).review;
        expect(rendered.traversal.nextAction).toBeNull();
        expect(rendered.traversal.finishGuidance).toBeTypeOf('string');
        const refreshed = await connection.call('rai_review_panel_read', {
          handle,
          uiCapability: z.string().parse(raw._meta?.uiCapability),
        });
        expect(refreshed.review.traversal.nextAction).toBeNull();
        expect(refreshed.review.ref.version).toBe(saved!.version);
      }
      const resumed = await connection.call('rai_review_work', { handle });
      expect(resumed.batch).toBeNull();
      expect(resumed.review.traversal.nextAction).toMatchObject({
        tool: 'rai_review_panel',
      });
      const terminal = await connection.client.callTool({
        name: resumed.review.traversal.nextAction!.tool,
        arguments: resumed.review.traversal.nextAction!.arguments,
      });
      expect(terminal.isError).not.toBe(true);
      expect(terminal.structuredContent).toMatchObject({
        review: { traversal: { nextAction: null } },
      });
      expect(await f.store.load(reviewOwner.subject, handle, signal())).toEqual(
        saved,
      );
    } finally {
      await connection.close();
    }
  });
  it.each([
    'settled',
    'access-unavailable',
    'no-new-evidence',
    'budget',
    'author-question',
  ] as const)(
    'continues a multi-batch manuscript after one %s question, rendering and a service restart',
    async (stopReason) => {
      const f = await fixture(stopReason !== 'settled');
      let connection = await connect(f.service);
      try {
        const opened = await connection.call('rai_review_open', {
          projectId: f.access.project.id,
          snapshotId: f.access.snapshot.id,
        });
        const handle = opened.review.ref.handle;
        expect(opened.review.progress.prepared).toBe(13);
        expect(opened.review.traversal).toMatchObject({
          assessed: 0,
          remainingPrepared: 13,
          nextAction: { tool: 'rai_review_work', arguments: { handle } },
        });
        const first = await connection.call('rai_review_work', { handle });
        if (!first.batch) throw Error('NO_SYNTHETIC_BATCH');
        expect(first.batch.units).toHaveLength(5);
        expect(first.review.traversal).toMatchObject({
          state: 'record-issued-batch',
          nextAction: {
            tool: 'rai_review_record',
            arguments: {
              handle,
              expectedVersion: first.review.ref.version,
              batchId: first.batch.id,
            },
          },
        });
        const firstRecord = {
          handle,
          expectedVersion: first.review.ref.version,
          batchId: first.batch.id,
          assessments: first.batch.units.map((unit) => ({
            unitId: unit.id,
            findings:
              unit.passage.text === chatClaim
                ? [
                    {
                      claim: chatClaim,
                      kind: 'uncited-claim',
                      reason: 'Synthetic borrowed benchmark claim.',
                      ambiguous: false,
                    },
                  ]
                : [],
          })),
        };
        const recorded = await connection.call(
          'rai_review_record',
          firstRecord,
        );
        expect(recorded.review.traversal).toMatchObject({
          assessed: 5,
          remainingPrepared: 8,
          nextAction: { tool: 'rai_review_work', arguments: { handle } },
        });
        const read = await connection.call('rai_review_source', {
          handle,
          searchTerms: 'synthetic benchmark',
        });
        expect(read.review.traversal.nextAction?.tool).toBe('rai_review_work');
        const proposed = await connection.call('rai_review_propose', {
          handle,
          expectedVersion: read.review.ref.version,
          findingId: recorded.review.findings![0]!.id,
          question: 'Does the synthetic inspected evidence support this claim?',
          evidence:
            stopReason === 'settled'
              ? [
                  {
                    receiptId: read.passages![0]!.id,
                    quote: chatEvidence.text,
                    support: 'supported',
                    grounds: 'The synthetic benchmark matches the exact claim.',
                  },
                ]
              : [],
          stopReason,
        });
        expect(proposed.review.traversal).toMatchObject({
          assessed: 5,
          remainingPrepared: 8,
          nextAction: { tool: 'rai_review_work' },
        });
        expect(proposed.review.counts.accepted).toBe(0);
        const rendered = await connection.client.callTool({
          name: 'rai_review_panel',
          arguments: { handle },
        });
        expect(rendered.isError).not.toBe(true);
        expect(rendered.structuredContent).toMatchObject({
          message: expect.stringContaining('Partial review checkpoint'),
          review: {
            traversal: {
              remainingPrepared: 8,
              nextAction: { tool: 'rai_review_work' },
            },
          },
        });
        // Replaying the already saved batch cannot double-count its coverage.
        const replayed = await connection.call(
          'rai_review_record',
          firstRecord,
        );
        expect(replayed.review.progress.assessed).toBe(5);
        await connection.close();
        connection = await connect(createChatReviewService(f.deps));
        const seen = new Set(first.batch.units.map((unit) => unit.id));
        let batches = 1;
        for (;;) {
          const work = await connection.call('rai_review_work', { handle });
          if (!work.batch) {
            expect(work.review.traversal).toMatchObject({
              state: 'prepared-scope-assessed',
              assessed: 13,
              remainingPrepared: 0,
              unavailable: 0,
              nextAction: { tool: 'rai_review_panel' },
            });
            expect(work.review.counts.accepted).toBe(0);
            expect(work.review.counts.pending).toBe(1);
            break;
          }
          expect(work.batch.units.length).toBeLessThanOrEqual(5);
          for (const unit of work.batch.units) {
            expect(seen.has(unit.id)).toBe(false);
            seen.add(unit.id);
          }
          const saved = await connection.call('rai_review_record', {
            ...work.review.traversal.nextAction!.arguments,
            assessments: work.batch.units.map((unit) => ({
              unitId: unit.id,
              findings: [],
            })),
          });
          expect(saved.review.ref.handle).toBe(handle);
          batches++;
        }
        expect(batches).toBe(3);
        expect(seen.size).toBe(13);
      } finally {
        await connection.close();
      }
    },
  );
  it('keeps the text sweep available when a bounded evidence budget is exhausted', async () => {
    const f = await fixture(true);
    const opened = await f.service.open(
      reviewOwner,
      { projectId: f.access.project.id, snapshotId: f.access.snapshot.id },
      signal(),
    );
    for (let index = 0; index < 80; index++)
      await f.service.source(
        reviewOwner,
        {
          handle: opened.ref.handle,
          searchTerms: 'unavailable synthetic source',
        },
        signal(),
      );
    await expect(
      f.service.source(
        reviewOwner,
        {
          handle: opened.ref.handle,
          searchTerms: 'unavailable synthetic source',
        },
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'REVIEW_LIMIT' });
    const connection = await connect(f.service);
    try {
      const work = await connection.call('rai_review_work', {
        handle: opened.ref.handle,
      });
      expect(work.batch?.units).toHaveLength(5);
      expect(work.review.traversal.remainingPrepared).toBe(13);
      expect(work.review.traversal.nextAction?.tool).toBe('rai_review_record');
      expect(work.review.progress.assessed).toBe(0);
    } finally {
      await connection.close();
    }
  });
  it('does not consume pending work on cancellation and refuses stale-source continuation', async () => {
    const f = await fixture();
    const opened = await f.service.open(
      reviewOwner,
      { projectId: f.access.project.id, snapshotId: f.access.snapshot.id },
      signal(),
    );
    const first = await f.service.work(
      reviewOwner,
      { handle: opened.ref.handle },
      signal(),
    );
    const cancelled = new AbortController();
    cancelled.abort();
    await expect(
      f.service.work(
        reviewOwner,
        { handle: opened.ref.handle },
        cancelled.signal,
      ),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
    const resumed = await f.service.work(
      reviewOwner,
      { handle: opened.ref.handle },
      signal(),
    );
    expect(resumed.batch).toEqual(first.batch);
    expect(resumed.panel.progress.assessed).toBe(0);
    f.access.sourceGeneration = 1;
    const connection = await connect(f.service);
    try {
      const stale = await connection.client.callTool({
        name: 'rai_review_work',
        arguments: { handle: opened.ref.handle },
      });
      expect(stale.isError).toBe(true);
      expect(stale.structuredContent).toBeUndefined();
      expect(JSON.stringify(stale)).not.toContain('remainingPrepared');
    } finally {
      await connection.close();
    }
  });
  it('separates exhausted prepared scope from text unavailable to this preparation', async () => {
    const f = await fixture();
    const opened = await f.service.open(
      reviewOwner,
      { projectId: f.access.project.id, snapshotId: f.access.snapshot.id },
      signal(),
    );
    const traversal = chatReviewTraversal({
      ...opened,
      state: 'partial',
      progress: { ...opened.progress, total: 16, prepared: 13, assessed: 13 },
    });
    expect(traversal).toMatchObject({
      state: 'prepared-scope-assessed',
      remainingPrepared: 0,
      unavailable: 3,
      nextAction: { tool: 'rai_review_panel' },
    });
    expect(traversal.resume.arguments.handle).toBe(opened.ref.handle);
    const renderedPartial = chatReviewTraversal(
      {
        ...opened,
        state: 'partial',
        progress: { ...opened.progress, total: 16, prepared: 13, assessed: 13 },
      },
      undefined,
      'rendered',
    );
    expect(renderedPartial).toMatchObject({
      state: 'prepared-scope-assessed',
      remainingPrepared: 0,
      unavailable: 3,
      nextAction: null,
      finishGuidance: expect.stringContaining('unavailable scope'),
    });
    const { prepared: _prepared, ...legacyProgress } = opened.progress;
    void _prepared;
    const legacy = chatReviewTraversal({
      ...opened,
      state: 'partial',
      progress: legacyProgress,
    });
    expect(legacy).toMatchObject({
      prepared: null,
      remainingPrepared: null,
      unavailable: null,
      state: 'needs-recovery',
      nextAction: null,
    });
  });
});
