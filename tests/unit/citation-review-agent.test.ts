import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

const draft = {
  root: 'main.tex',
  sources: {
    'main.tex':
      '\\documentclass{article}\n\\begin{document}\nPRIVATE_DOCUMENT_SENTINEL is an engineering fixture.\n\\end{document}',
  },
};
const close: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(close.splice(0).map((fn) => fn()));
});
async function tools(
  seed?: (
    sessions: ReviewSessions,
    report: ReturnType<ReviewSessions['open']>,
  ) => ReturnType<ReviewSessions['open']>,
) {
  const sessions = new ReviewSessions(),
    server = createCitationReviewServer(sessions);
  if (seed) {
    const open = sessions.open.bind(sessions);
    vi.spyOn(sessions, 'open').mockImplementation((raw) =>
      seed(sessions, open(raw)),
    );
  }
  const client = new Client({
    name: 'bounded-api-controller-test',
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
  return port;
}
const completed = (text: string): CompletionResult => ({
  status: 'completed',
  text,
  model: 'scripted-no-inference',
  usd: 0,
  usage: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 },
});
const action = (tool = '', args: Record<string, unknown> = {}, summary = '') =>
  completed(
    JSON.stringify({
      action: tool ? 'call' : 'finish',
      tool,
      argumentsJson: JSON.stringify(args),
      summary,
    }),
  );
const contextSchema = z.object({
  sessionId: z.string(),
  revision: z.string(),
  recent: z.array(z.object({ tool: z.string(), result: z.unknown() })),
});
const context = (request: CompletionRequest) =>
  contextSchema.parse(JSON.parse(request.messages[0]!.content));
function scripted(
  run: (
    request: CompletionRequest,
    index: number,
  ) => Promise<CompletionResult> | CompletionResult,
): ModelAdapter {
  let index = 0;
  return {
    complete: vi.fn((request) => Promise.resolve(run(request, index++))),
  };
}
function reviewModel() {
  return scripted((request, index) => {
    const data = context(request),
      ref = { sessionId: data.sessionId, revision: data.revision };
    if (index === 0)
      return action('rai_review_next_batch', {
        ...ref,
        maxBytes: 4000,
        maxParagraphs: 1,
      });
    if (index === 1) {
      const batch = z
        .object({
          id: z.string(),
          paragraphs: z.array(z.object({ id: z.string() })),
        })
        .parse(data.recent.at(-1)!.result);
      return action('rai_review_record_assessment', {
        ...ref,
        assessment: {
          batchId: batch.id,
          revision: data.revision,
          attribution: { host: 'offline-controller', model: 'scripted' },
          paragraphs: batch.paragraphs.map((p) => ({
            paragraphId: p.id,
            findings: [],
          })),
        },
      });
    }
    return action('', {}, 'PRIVATE_SUMMARY_SENTINEL');
  });
}
describe('bounded API citation review controller', () => {
  it.each(['generic', 'rai'] as const)(
    'stops %s on an oversized exact finding and retains the full real-server report',
    async (mode) => {
      const exactClaim = 'x'.repeat(2_000),
        reason = 'y'.repeat(600);
      const port = await tools((sessions, opened) => {
        const ref = { sessionId: opened.sessionId, revision: opened.revision };
        const batch = z
          .object({
            id: z.string(),
            paragraphs: z.array(z.object({ id: z.string() })),
          })
          .parse(
            sessions.nextBatch({ ...ref, maxBytes: 10_000, maxParagraphs: 1 }),
          );
        return sessions.recordAssessment({
          ...ref,
          assessment: {
            batchId: batch.id,
            revision: ref.revision,
            attribution: {
              host: 'offline-controller',
              model: 'synthetic-seeded-finding',
            },
            paragraphs: batch.paragraphs.map(({ id }) => ({
              paragraphId: id,
              findings: [
                {
                  claim: exactClaim,
                  reason,
                  kind: 'uncited-claim',
                  ambiguous: false,
                },
              ],
            })),
          },
        });
      });
      const model = reviewModel();
      const result = await runCitationReviewAgent({
        draft: {
          root: 'main.tex',
          sources: {
            'main.tex':
              '\\begin{document}\n' + exactClaim + '\n\\end{document}',
          },
        },
        tools: port,
        model,
        instruction:
          mode === 'generic'
            ? { mode }
            : {
                mode,
                version: 'offline-fixture@1',
                text: 'Synthetic RAi instruction.',
              },
        limits: { maxObservationBytes: 2_160 },
      });
      expect(result).toMatchObject({
        status: 'stopped',
        reason: 'context-limit',
        modelSteps: 0,
        finalReportRead: true,
        views: 'citation-review-views@2',
        report: { findings: [{ gap: { claim: exactClaim, reason } }] },
      });
      expect(model.complete).not.toHaveBeenCalled();
      expect(
        vi.mocked(port.callTool).mock.calls.map(([input]) => input.name),
      ).toEqual(['rai_review_open', 'rai_review_report']);
    },
  );
  it('runs a reproducible proposal-only review over real MCP and emits text-free telemetry', async () => {
    const port = await tools(),
      model = reviewModel();
    const result = await runCitationReviewAgent({
      draft,
      tools: port,
      model,
      instruction: { mode: 'generic' },
    });
    expect(result).toMatchObject({
      status: 'finished',
      reason: 'finished',
      modelSteps: 3,
      toolCalls: 5,
      finalReportRead: true,
      report: {
        coverage: { status: 'complete', assessed: 1, remaining: 0 },
        unresolvedFindings: [],
      },
    });
    expect(result.instructionVersion).toBe('generic@2');
    const system = vi.mocked(model.complete).mock.calls[0]![0].system;
    expect(system).toContain('existing citations that point to the wrong work');
    expect(system).toContain(
      'Distinguish contradictory evidence from insufficient or unavailable evidence.',
    );
    expect(system).toContain(
      'Use the available citation preview when applicable.',
    );
    expect(system).not.toContain('RAi skill');
    const serialized = JSON.stringify(result.trace);
    expect(serialized).not.toContain('PRIVATE_DOCUMENT_SENTINEL');
    expect(serialized).not.toContain('PRIVATE_SUMMARY_SENTINEL');
    expect(
      result.trace.every((entry) => /^[a-f0-9]{64}$/.test(entry.sha256)),
    ).toBe(true);
    expect(
      result.trace
        .filter((entry) => entry.kind === 'model')
        .every((entry) => entry.usd === 0),
    ).toBe(true);
    expect(
      result.trace
        .filter((entry) => entry.kind === 'tool')
        .every((entry) => entry.usd === null),
    ).toBe(true);
  });
  it('uses caller-pinned RAi instructions with the same model and tool contract', async () => {
    const port = await tools(),
      model = reviewModel();
    const result = await runCitationReviewAgent({
      draft,
      tools: port,
      model,
      instruction: {
        mode: 'rai',
        version: 'review-citations@fixture-sha',
        text: 'Caller-supplied versioned skill fixture.',
      },
    });
    expect(result).toMatchObject({
      status: 'finished',
      mode: 'rai',
      instructionVersion: 'review-citations@fixture-sha',
    });
    expect(vi.mocked(model.complete).mock.calls[0]![0].system).toContain(
      'Caller-supplied versioned skill fixture.',
    );
  });
  it.each([
    [
      'malformed JSON',
      () => completed('PRIVATE_PROVIDER_SENTINEL not json'),
      'invalid-action',
    ],
    [
      'privileged tool',
      () => action('rai_review_apply_accepted', {}),
      'invalid-action',
    ],
    [
      'another open',
      () => action('rai_review_open', { draft }),
      'forbidden-tool',
    ],
    [
      'foreign session',
      (request: CompletionRequest) =>
        action('rai_review_next_batch', {
          sessionId: 'f'.repeat(32),
          revision: context(request).revision,
        }),
      'foreign-session',
    ],
  ])(
    'stops %s without forwarding the requested call',
    async (_, output, reason) => {
      const port = await tools(),
        model = scripted((request) => output(request));
      const result = await runCitationReviewAgent({
        draft,
        tools: port,
        model,
        instruction: { mode: 'generic' },
      });
      expect(result).toMatchObject({
        status: 'stopped',
        reason,
        modelSteps: 1,
        toolCalls: 3,
        finalReportRead: true,
      });
      expect(
        vi.mocked(port.callTool).mock.calls.map(([input]) => input.name),
      ).toEqual(['rai_review_open', 'rai_review_report']);
      expect(JSON.stringify(result.trace)).not.toContain(
        'PRIVATE_PROVIDER_SENTINEL',
      );
    },
  );
  it('lets the actual server validate arguments and never retries an invalid assessment', async () => {
    const port = await tools(),
      model = scripted((request) => {
        const data = context(request);
        return action('rai_review_record_assessment', {
          sessionId: data.sessionId,
          revision: data.revision,
          assessment: {},
        });
      });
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
      toolCalls: 4,
      report: { coverage: { assessed: 0, status: 'partial' } },
    });
    expect(
      vi
        .mocked(port.callTool)
        .mock.calls.filter(
          ([input]) => input.name === 'rai_review_record_assessment',
        ),
    ).toHaveLength(1);
  });
  it('reports pending coverage honestly when the model finishes prematurely', async () => {
    const result = await runCitationReviewAgent({
      draft,
      tools: await tools(),
      model: scripted(() =>
        action('', {}, 'Everything is complete and correct.'),
      ),
      instruction: { mode: 'generic' },
    });
    expect(result).toMatchObject({
      status: 'finished',
      finalReportRead: true,
      report: {
        coverage: { status: 'partial', assessed: 0, remaining: 1 },
        unresolvedFindings: [],
      },
    });
  });
  it('stops before model dispatch when instructions and tools exceed context budget', async () => {
    const model = reviewModel();
    const result = await runCitationReviewAgent({
      draft,
      tools: await tools(),
      model,
      instruction: { mode: 'generic' },
      limits: { maxContextBytes: 1000, maxObservationBytes: 1000 },
    });
    expect(result).toMatchObject({
      status: 'stopped',
      reason: 'context-limit',
      modelSteps: 0,
      finalReportRead: true,
    });
    expect(model.complete).not.toHaveBeenCalled();
  });
  it.each([
    [{ maxModelSteps: 1 }, 'model-limit', 1, 4],
    [{ maxToolCalls: 4 }, 'tool-limit', 1, 4],
  ])(
    'never exceeds configured step limits %j',
    async (limits, reason, modelSteps, toolCalls) => {
      const port = await tools(),
        model = scripted((request) => {
          const data = context(request);
          return action('rai_review_next_batch', {
            sessionId: data.sessionId,
            revision: data.revision,
            maxBytes: 4000,
            maxParagraphs: 1,
          });
        });
      const result = await runCitationReviewAgent({
        draft,
        tools: port,
        model,
        instruction: { mode: 'generic' },
        limits,
      });
      expect(result).toMatchObject({
        status: 'stopped',
        reason,
        modelSteps,
        toolCalls,
        finalReportRead: true,
      });
      expect(vi.mocked(model.complete)).toHaveBeenCalledTimes(modelSteps);
      expect(
        vi.mocked(port.callTool).mock.calls.length +
          vi.mocked(port.listTools).mock.calls.length,
      ).toBe(toolCalls);
    },
  );
  it('bounds an adapter that ignores timeout, and does not dispatch a final tool after expiry', async () => {
    const port = await tools(),
      model = scripted(() => new Promise(() => {}));
    const result = await runCitationReviewAgent({
      draft,
      tools: port,
      model,
      instruction: { mode: 'generic' },
      limits: { deadlineMs: 40 },
    });
    expect(result).toMatchObject({
      status: 'stopped',
      reason: 'timeout',
      modelSteps: 1,
      toolCalls: 2,
      finalReportRead: false,
    });
    expect(
      vi.mocked(port.callTool).mock.calls.map(([input]) => input.name),
    ).toEqual(['rai_review_open']);
  });
  it('honors pre-cancellation without any model or tool dispatch', async () => {
    const port = await tools(),
      model = reviewModel();
    const result = await runCitationReviewAgent({
      draft,
      tools: port,
      model,
      instruction: { mode: 'generic' },
      signal: AbortSignal.abort(),
    });
    expect(result).toMatchObject({
      status: 'stopped',
      reason: 'cancelled',
      modelSteps: 0,
      toolCalls: 0,
      finalReportRead: false,
    });
    expect(port.listTools).not.toHaveBeenCalled();
    expect(port.callTool).not.toHaveBeenCalled();
    expect(model.complete).not.toHaveBeenCalled();
  });
  it('retains unknown accounting as null when the budgeted adapter refuses a call', async () => {
    const result = await runCitationReviewAgent({
      draft,
      tools: await tools(),
      model: scripted(() => ({ status: 'budget-exhausted' })),
      instruction: { mode: 'generic' },
    });
    expect(result.reason).toBe('budget-exhausted');
    expect(result.trace.find((entry) => entry.kind === 'model')).toMatchObject({
      status: 'budget-exhausted',
      usage: null,
      usd: null,
    });
  });
  it('sanitizes a thrown provider error without retrying', async () => {
    const model = scripted(() => {
      throw new Error('PRIVATE_KEY_AND_PROVIDER_ERROR');
    });
    const result = await runCitationReviewAgent({
      draft,
      tools: await tools(),
      model,
      instruction: { mode: 'generic' },
    });
    expect(result).toMatchObject({
      status: 'stopped',
      reason: 'model-unavailable',
      modelSteps: 1,
      finalReportRead: true,
    });
    expect(JSON.stringify(result)).not.toContain(
      'PRIVATE_KEY_AND_PROVIDER_ERROR',
    );
    expect(result.trace.find((entry) => entry.kind === 'model')).toMatchObject({
      usage: null,
      usd: null,
    });
  });
  it('bounds oversized tool discovery before opening a review or calling the model', async () => {
    const port = await tools(),
      model = reviewModel();
    const result = await runCitationReviewAgent({
      draft,
      tools: port,
      model,
      instruction: { mode: 'generic' },
      limits: { maxToolResultBytes: 1000 },
    });
    expect(result).toMatchObject({
      status: 'stopped',
      reason: 'tool-output-limit',
      toolCalls: 1,
      modelSteps: 0,
      report: null,
    });
    expect(port.callTool).not.toHaveBeenCalled();
    expect(model.complete).not.toHaveBeenCalled();
  });
});
