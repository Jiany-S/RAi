import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { runCitationReviewAgent } from '../../evals/agents/citation-review.js';
import type { CitationReviewToolPort } from '../../evals/agents/citation-review.js';
import { createCitationReviewServer } from '../../src/mcp/tools/citation-review.js';
import { ReviewSessions } from '../../src/review-ui/service.js';
import type {
  CompletionRequest,
  CompletionResult,
  ModelAdapter,
} from '../../src/models/contracts.js';

const oldText = 'PRIVATE_OLD_REVISION_SENTINEL';
const newText = 'PRIVATE_NEW_REVISION_SENTINEL';
const secret = 'sk-test-controller-private-envelope';
const draft = {
  root: 'main.tex',
  sources: {
    'main.tex':
      '\\documentclass{article}\n\\begin{document}\n' +
      oldText +
      ' describes a synthetic engineering fixture.\n\\end{document}',
  },
};
const revisedDraft = {
  ...draft,
  sources: { 'main.tex': draft.sources['main.tex'].replace(oldText, newText) },
};
const close: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(close.splice(0).map((fn) => fn()));
});

async function setup() {
  const sessions = new ReviewSessions(),
    server = createCitationReviewServer(sessions);
  const client = new Client({
    name: 'controller-review-regression',
    version: '1',
  });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  close.push(async () => {
    await client.close();
    await server.close();
    sessions.close();
  });
  const port: CitationReviewToolPort = {
    listTools: vi.fn((signal) => client.listTools({}, { signal })),
    callTool: vi.fn((input, signal) =>
      client.callTool(input, undefined, { signal }),
    ),
  };
  return { sessions, port };
}
const contextSchema = z.object({
  sessionId: z.string(),
  revision: z.string(),
  recent: z.array(z.object({ tool: z.string(), result: z.unknown() })),
});
const batchSchema = z.object({
  id: z.string(),
  revision: z.string(),
  paragraphs: z.array(z.object({ id: z.string(), text: z.string() })),
});
const context = (request: CompletionRequest) =>
  contextSchema.parse(JSON.parse(request.messages[0]!.content));
const action = (
  tool = '',
  args: Record<string, unknown> = {},
): CompletionResult => ({
  status: 'completed',
  text: JSON.stringify({
    action: tool ? 'call' : 'finish',
    tool,
    argumentsJson: JSON.stringify(args),
    summary: '',
  }),
  model: 'scripted-no-inference',
  usd: 0,
  usage: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 },
});
function changingModel(sessions: ReviewSessions) {
  const requests: z.infer<typeof contextSchema>[] = [];
  const model: ModelAdapter = {
    complete: vi.fn(async (request) => {
      const data = context(request),
        index = requests.length;
      requests.push(data);
      const ref = { sessionId: data.sessionId, revision: data.revision };
      if (index === 0 || index === 2)
        return action('rai_review_next_batch', {
          ...ref,
          maxBytes: 4000,
          maxParagraphs: 1,
        });
      if (index === 1 || index === 3) {
        const batch = batchSchema.parse(data.recent.at(-1)!.result);
        if (index === 1)
          sessions.edit({
            ...ref,
            generation: sessions.report(ref).generation,
            draft: revisedDraft,
          });
        return action('rai_review_record_assessment', {
          ...ref,
          assessment: {
            batchId: batch.id,
            revision: data.revision,
            attribution: {
              host: 'synthetic-controller-test',
              model: 'no-inference',
            },
            paragraphs: batch.paragraphs.map((paragraph) => ({
              paragraphId: paragraph.id,
              findings: [],
            })),
          },
        });
      }
      return action();
    }),
  };
  return { model, requests };
}

it('refreshes a stale handle and resumes new reasoning without replaying the failed mutation or old batch context', async () => {
  const { sessions, port } = await setup(),
    { model, requests } = changingModel(sessions);
  const result = await runCitationReviewAgent({
    draft,
    tools: port,
    model,
    instruction: { mode: 'generic' },
  });
  expect(result).toMatchObject({
    status: 'finished',
    reason: 'finished',
    modelSteps: 5,
    toolCalls: 8,
    finalReportRead: true,
    report: { coverage: { status: 'complete', assessed: 1, remaining: 0 } },
  });
  const calls = vi.mocked(port.callTool).mock.calls.map(([input]) => input);
  expect(calls.map((input) => input.name)).toEqual([
    'rai_review_open',
    'rai_review_next_batch',
    'rai_review_record_assessment',
    'rai_review_report',
    'rai_review_next_batch',
    'rai_review_record_assessment',
    'rai_review_report',
  ]);
  expect(calls[3]!.arguments).toEqual({ sessionId: result.report!.sessionId });
  expect(requests[2]!.revision).not.toBe(requests[1]!.revision);
  expect(requests[2]!.recent.map((entry) => entry.tool)).toEqual([
    'rai_review_report',
  ]);
  const oldBatch = batchSchema.parse(requests[1]!.recent.at(-1)!.result),
    freshBatch = batchSchema.parse(requests[3]!.recent.at(-1)!.result);
  expect(freshBatch.id).not.toBe(oldBatch.id);
  expect(freshBatch.paragraphs[0]!.text).toContain(newText);
  expect(JSON.stringify(requests.slice(2))).not.toContain(oldText);
  expect(JSON.stringify(requests.slice(2))).not.toContain(oldBatch.id);
  const assessments = calls.filter(
    (input) => input.name === 'rai_review_record_assessment',
  );
  expect(assessments).toHaveLength(2);
  expect(assessments[0]!.arguments).not.toEqual(assessments[1]!.arguments);
  expect(result.trace.filter((entry) => entry.kind === 'model')).toHaveLength(
    5,
  );
  expect(
    result.trace
      .filter(
        (entry) =>
          entry.kind === 'tool' &&
          entry.operation === 'rai_review_record_assessment',
      )
      .map((entry) => entry.status),
  ).toEqual(['error', 'ok']);
  expect(JSON.stringify(result.trace)).not.toContain(oldText);
  expect(JSON.stringify(result.trace)).not.toContain(newText);
});

it('preserves the reserved final-report slot when there is no budget for stale recovery', async () => {
  const { sessions, port } = await setup(),
    { model } = changingModel(sessions);
  const result = await runCitationReviewAgent({
    draft,
    tools: port,
    model,
    instruction: { mode: 'generic' },
    limits: { maxToolCalls: 5 },
  });
  expect(result).toMatchObject({
    status: 'stopped',
    reason: 'tool-limit',
    modelSteps: 2,
    toolCalls: 5,
    finalReportRead: true,
    report: { coverage: { assessed: 0, status: 'partial' } },
  });
  expect(
    vi.mocked(port.callTool).mock.calls.map(([input]) => input.name),
  ).toEqual([
    'rai_review_open',
    'rai_review_next_batch',
    'rai_review_record_assessment',
    'rai_review_report',
  ]);
  expect(model.complete).toHaveBeenCalledTimes(2);
});

it('bounds a stalled recovery read by the same overall deadline', async () => {
  const { sessions, port } = await setup(),
    { model } = changingModel(sessions),
    call = port.callTool;
  port.callTool = vi.fn((input, signal) =>
    input.name === 'rai_review_report'
      ? new Promise(() => {})
      : call(input, signal),
  );
  const result = await runCitationReviewAgent({
    draft,
    tools: port,
    model,
    instruction: { mode: 'generic' },
    limits: { deadlineMs: 500 },
  });
  expect(result).toMatchObject({
    status: 'stopped',
    reason: 'timeout',
    modelSteps: 2,
    toolCalls: 5,
    finalReportRead: false,
  });
  expect(model.complete).toHaveBeenCalledTimes(2);
  expect(
    vi
      .mocked(port.callTool)
      .mock.calls.filter(([input]) => input.name === 'rai_review_report'),
  ).toHaveLength(1);
});

it('rejects a foreign session returned by a recovery report before another model step', async () => {
  const { sessions, port } = await setup(),
    { model } = changingModel(sessions),
    call = port.callTool;
  let replaced = false;
  port.callTool = vi.fn(async (input, signal) => {
    const raw = await call(input, signal);
    if (input.name !== 'rai_review_report' || replaced) return raw;
    replaced = true;
    const envelope = z
      .object({
        structuredContent: z.object({
          status: z.literal('ok'),
          result: z.record(z.string(), z.unknown()),
        }),
      })
      .parse(raw);
    return {
      structuredContent: {
        status: 'ok',
        result: {
          ...envelope.structuredContent.result,
          sessionId: 'f'.repeat(32),
        },
      },
    };
  });
  const result = await runCitationReviewAgent({
    draft,
    tools: port,
    model,
    instruction: { mode: 'generic' },
  });
  expect(result).toMatchObject({
    status: 'stopped',
    reason: 'invalid-tool-output',
    modelSteps: 2,
    finalReportRead: true,
  });
  expect(result.report!.sessionId).not.toBe('f'.repeat(32));
  expect(model.complete).toHaveBeenCalledTimes(2);
});

it.each(['content', 'metadata', 'error-metadata'] as const)(
  'caps oversized %s in the entire raw MCP response before using structuredContent',
  async (padding) => {
    const { port } = await setup(),
      call = port.callTool;
    const model: ModelAdapter = { complete: vi.fn(async () => action()) };
    let bytes = 0;
    port.callTool = vi.fn(async (input, signal) => {
      const original = z
        .record(z.string(), z.unknown())
        .parse(await call(input, signal));
      const content = [{ type: 'text', text: secret.repeat(2000) }];
      const raw =
        padding === 'content'
          ? { ...original, content }
          : padding === 'metadata'
            ? { ...original, _meta: { private: secret.repeat(2000) } }
            : {
                ...original,
                isError: true,
                content,
                structuredContent: { status: 'error', code: 'STALE_REVISION' },
                _meta: { private: secret.repeat(2000) },
              };
      bytes = Buffer.byteLength(JSON.stringify(raw));
      return raw;
    });
    const result = await runCitationReviewAgent({
      draft,
      tools: port,
      model,
      instruction: { mode: 'generic' },
      limits: { maxToolResultBytes: 24_000 },
    });
    expect(bytes).toBeGreaterThan(24_000);
    expect(result).toMatchObject({
      status: 'stopped',
      reason: 'tool-output-limit',
      toolCalls: 2,
      modelSteps: 0,
      finalReportRead: false,
      report: null,
    });
    expect(model.complete).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain(secret);
  },
);

it('sanitizes exceptions encountered while measuring private raw tool metadata', async () => {
  const { port } = await setup(),
    call = port.callTool;
  const model: ModelAdapter = { complete: vi.fn(async () => action()) };
  port.callTool = vi.fn(async (input, signal) => ({
    ...z.record(z.string(), z.unknown()).parse(await call(input, signal)),
    _meta: {
      toJSON() {
        throw new Error(secret);
      },
    },
  }));
  const result = await runCitationReviewAgent({
    draft,
    tools: port,
    model,
    instruction: { mode: 'generic' },
  });
  expect(result).toMatchObject({
    status: 'stopped',
    reason: 'tool-error',
    modelSteps: 0,
    finalReportRead: false,
  });
  expect(JSON.stringify(result)).not.toContain(secret);
  expect(model.complete).not.toHaveBeenCalled();
});

it.each(['INVALID_INPUT', 'STALE_REVISION ' + secret])(
  'keeps non-stale tool error %s fail-fast without retrying the action',
  async (code) => {
    const { port } = await setup(),
      call = port.callTool;
    const model: ModelAdapter = {
      complete: vi.fn(async (request) => {
        const data = context(request);
        return action('rai_review_next_batch', {
          sessionId: data.sessionId,
          revision: data.revision,
        });
      }),
    };
    port.callTool = vi.fn(async (input, signal) =>
      input.name === 'rai_review_next_batch'
        ? { structuredContent: { status: 'error', code } }
        : call(input, signal),
    );
    const result = await runCitationReviewAgent({
      draft,
      tools: port,
      model,
      instruction: { mode: 'generic' },
    });
    expect(result).toMatchObject({
      status: 'stopped',
      reason: 'tool-error',
      modelSteps: 1,
      finalReportRead: true,
    });
    expect(model.complete).toHaveBeenCalledTimes(1);
    expect(
      vi
        .mocked(port.callTool)
        .mock.calls.filter(([input]) => input.name === 'rai_review_next_batch'),
    ).toHaveLength(1);
    expect(JSON.stringify(result.trace)).not.toContain(secret);
  },
);
