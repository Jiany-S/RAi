import { describe, expect, it, vi } from 'vitest';
import {
  assertionBatchActionVersion,
  assertionExperimentVersion,
  runAssertionReviewExperiment,
} from '../../evals/agents/assertion-review-experiment.js';
import type {
  AssertionExperimentModel,
  AssertionExperimentRecorder,
} from '../../evals/agents/assertion-review-experiment.js';
import { assertionDigest } from '../../evals/agents/assertion-review-preflight.js';
import { createAssertionReview } from '../../src/references/review/assertion-workflow.js';
import { createSourceCorpus } from '../../src/references/retrieval/source-corpus.js';
import { assertionReviewCheckpoint } from '../../src/references/review/assertion-checkpoint.js';

function setup() {
  const events: { kind: string; step: number; value: unknown }[] = [];
  const recorder: AssertionExperimentRecorder = {
    async append(event) {
      events.push(structuredClone(event));
    },
  };
  const packet = { paragraph: 'Our four samples improved by 2%.' };
  const catalog = {
    tools: [{ name: 'source_search', inputSchema: { type: 'object' } }],
  };
  const instruction =
    'Review the complete paragraph and use evidence when useful.';
  const protocol = {
    version: assertionExperimentVersion as typeof assertionExperimentVersion,
    protocolId: 'authored-failure-check@1',
    attemptId: 'attempt-1',
    condition: 'whole-paragraph-generic' as const,
    access: 'evidence-incomplete-retrieval' as const,
    split: 'development-exposed' as const,
    packetSha256: assertionDigest(JSON.stringify(packet)),
    sourcePoolSha256: assertionDigest('same source pool'),
    instructionSha256: assertionDigest(instruction),
    toolCatalogSha256: assertionDigest(JSON.stringify(catalog)),
    codeSha256: '1'.repeat(64),
    lockfileSha256: '2'.repeat(64),
    runtime: process.versions.node,
    model: {
      adapter: 'explicit-subscription-proxy' as const,
      requestedModel: 'visible-model',
      requestedReasoning: 'high',
      provider: 'Codex subscription; exact served backend unknown',
      servedRevision: null,
      pricingSnapshotSha256: null,
      sharedSpendLedgerSha256: null,
      costVisibility: 'unknown' as const,
    },
    permittedTools: ['source_search'],
    limits: {
      maxModelSteps: 4,
      maxToolCalls: 2,
      maxContextBytes: 50_000,
      maxToolResultBytes: 10_000,
      maxOutputTokens: 1000,
      deadlineMs: 1000,
    },
  };
  const review = {
    status: 'partial' as const,
    paragraphs: [
      { paragraphId: 'p1', assessment: 'unresolved' as const, assertions: [] },
    ],
    unresolved: ['The sample table is unavailable.'],
    limitations: ['Development fixture only.'],
  };
  const completed = (text: string) => ({
    status: 'completed' as const,
    text,
    servedModel: 'visible-model',
    servedRevision: null,
    usage: null,
    usd: null,
  });
  const model: AssertionExperimentModel = {
    complete: vi.fn(async () =>
      completed(JSON.stringify({ action: 'finish', review })),
    ),
  };
  const tools = {
    sourcePoolSha256: protocol.sourcePoolSha256,
    listTools: vi.fn(async () => catalog),
    callTool: vi.fn(async () => ({
      hits: [],
      limitations: ['no match is not source-wide absence'],
    })),
  };
  return {
    protocol,
    packet,
    instruction,
    tools,
    model,
    recorder,
    events,
    completed,
  };
}

function withWorkflow() {
  const run = setup();
  const draft = {
    root: 'main.tex',
    sources: {
      'main.tex':
        '\\begin{document}\n' + run.packet.paragraph + '\n\\end{document}',
    },
  };
  const workflow = createAssertionReview(draft, {
    reviewId: 'controller-state-fixture',
    sourceAccess: createSourceCorpus([]),
  });
  const state = assertionReviewCheckpoint(workflow.summary());
  return {
    ...run,
    draft,
    workflow,
    protocol: {
      ...run.protocol,
      reviewState: {
        version: state.version,
        reviewId: state.reviewId,
        revision: state.revision,
        generation: state.generation,
        sourceCatalogSha256: state.sourceCatalogSha256,
      },
    },
  };
}

function batched<T extends ReturnType<typeof setup>>(run: T) {
  return {
    ...run,
    protocol: {
      ...run.protocol,
      actionProfile:
        assertionBatchActionVersion as typeof assertionBatchActionVersion,
    },
  };
}

describe('versioned opt-in batch actions', () => {
  it('keeps the original one-call schema and rejects an unselected batch without dispatching', async () => {
    const run = setup();
    const text = JSON.stringify({
      action: 'batch',
      calls: [{ tool: 'source_search', arguments: {} }],
    });
    run.model.complete = vi.fn(async () => run.completed(text));
    expect(await runAssertionReviewExperiment(run)).toMatchObject({
      reason: 'invalid-action',
      modelSteps: 1,
      toolCalls: 0,
    });
    expect(run.tools.callTool).not.toHaveBeenCalled();
    expect(
      JSON.stringify(
        run.events.find(({ kind }) => kind === 'model-dispatch')!.value,
      ),
    ).not.toContain('"batch"');
    expect(
      run.events.find(({ kind }) => kind === 'model-response')!.value,
    ).toMatchObject({ text });
  });

  it.each(['whole-paragraph-generic', 'assertion-workflow'] as const)(
    'executes up to eight literal calls sequentially in %s without inferring dependencies',
    async (condition) => {
      const run = batched(setup());
      run.protocol.limits.maxToolCalls = 8;
      const calls = Array.from({ length: 8 }, (_, index) => ({
        tool: 'source_search',
        arguments: { query: `query-${index}`, handle: '$previous.receiptId' },
      }));
      const text = '  ' + JSON.stringify({ action: 'batch', calls }) + '\n';
      run.model.complete = vi
        .fn()
        .mockResolvedValueOnce(run.completed(text))
        .mockImplementation(run.model.complete);
      let active = false;
      const tools = {
        ...run.tools,
        callTool: vi.fn(
          async (input: {
            name: string;
            arguments: Record<string, unknown>;
          }) => {
            expect(active).toBe(false);
            active = true;
            await Promise.resolve();
            active = false;
            return {
              receiptId: 'issued-but-never-substituted',
              query: input.arguments.query,
            };
          },
        ),
      };
      expect(
        await runAssertionReviewExperiment({
          ...run,
          tools,
          protocol: { ...run.protocol, condition },
        }),
      ).toMatchObject({
        reason: 'finished',
        modelSteps: 2,
        toolCalls: 8,
        accounting: { unknownCostCalls: 2, totalUsd: null },
      });
      expect(tools.callTool.mock.calls.map(([input]) => input)).toEqual(
        calls.map(({ tool, arguments: arguments_ }) => ({
          name: tool,
          arguments: arguments_,
        })),
      );
      expect(
        run.events.find(({ kind }) => kind === 'model-response')!.value,
      ).toMatchObject({ text });
      expect(
        run.events.find(({ kind }) => kind === 'batch-response')!.value,
      ).toEqual({
        version: assertionBatchActionVersion,
        status: 'complete',
        requestedCalls: 8,
        attemptedCalls: 8,
        retainedResults: 8,
        skippedCalls: 0,
        reason: 'completed',
      });
      const second = run.events.filter(
        ({ kind }) => kind === 'model-dispatch',
      )[1]!.value as { observation: { transcript: { kind: string }[] } };
      expect(
        second.observation.transcript.filter(({ kind }) => kind === 'tool'),
      ).toHaveLength(8);
      expect(second.observation.transcript.at(-1)).toMatchObject({
        kind: 'batch',
        status: 'complete',
      });
    },
  );

  it.each([0, 9])(
    'rejects %i calls before any partial dispatch',
    async (size) => {
      const run = batched(setup());
      const text = JSON.stringify({
        action: 'batch',
        calls: Array.from({ length: size }, () => ({
          tool: 'source_search',
          arguments: {},
        })),
      });
      run.model.complete = vi.fn(async () => run.completed(text));
      expect(await runAssertionReviewExperiment(run)).toMatchObject({
        reason: 'invalid-action',
        toolCalls: 0,
        accounting: { unknownCostCalls: 1, totalUsd: null },
      });
      expect(run.tools.callTool).not.toHaveBeenCalled();
      expect(
        run.events.find(({ kind }) => kind === 'model-response')!.value,
      ).toMatchObject({ text });
    },
  );

  it('retains partial results and exports retained state when the per-call budget stops a batch', async () => {
    const run = batched(withWorkflow());
    run.model.complete = vi.fn(async () =>
      run.completed(
        JSON.stringify({
          action: 'batch',
          calls: Array.from({ length: 3 }, () => ({
            tool: 'source_search',
            arguments: {},
          })),
        }),
      ),
    );
    expect(await runAssertionReviewExperiment(run)).toMatchObject({
      reason: 'tool-limit',
      modelSteps: 1,
      toolCalls: 2,
      finalReview: null,
      workflowReport: { status: 'recorded', matchesProtocol: true },
    });
    expect(run.tools.callTool).toHaveBeenCalledTimes(2);
    expect(
      run.events.filter(({ kind }) => kind === 'tool-response'),
    ).toHaveLength(2);
    expect(
      run.events.find(({ kind }) => kind === 'batch-response')!.value,
    ).toMatchObject({
      status: 'partial',
      requestedCalls: 3,
      attemptedCalls: 2,
      retainedResults: 2,
      skippedCalls: 1,
      reason: 'tool-limit',
    });
  });

  it('stops the remaining batch at a recoverable error and leaves the next action to the model', async () => {
    const run = batched(setup());
    run.protocol.limits.maxToolCalls = 4;
    const calls = ['first', 'rejected', 'must-not-run'].map((query) => ({
      tool: 'source_search',
      arguments: { query },
    }));
    run.model.complete = vi
      .fn()
      .mockResolvedValueOnce(
        run.completed(JSON.stringify({ action: 'batch', calls })),
      )
      .mockImplementation(run.model.complete);
    const tools = {
      ...run.tools,
      callTool: vi
        .fn()
        .mockResolvedValueOnce({ hits: ['first retained result'] })
        .mockResolvedValueOnce({
          isError: true,
          structuredContent: {
            status: 'error',
            code: 'invalid-input',
            message: 'PRIVATE_SCHEMA_ERROR',
            fields: ['PRIVATE_FIELD_HINT'],
          },
        }),
    };
    expect(await runAssertionReviewExperiment({ ...run, tools })).toMatchObject(
      {
        reason: 'finished',
        modelSteps: 2,
        toolCalls: 2,
      },
    );
    expect(tools.callTool).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(run.events)).not.toContain('PRIVATE_SCHEMA_ERROR');
    expect(JSON.stringify(run.events)).not.toContain('PRIVATE_FIELD_HINT');
    const second = run.events.filter(
      ({ kind }) => kind === 'model-dispatch',
    )[1]!.value;
    expect(JSON.stringify(second)).toContain('first retained result');
    expect(JSON.stringify(second)).toContain('invalid-input');
    expect(
      run.events.find(({ kind }) => kind === 'batch-response')!.value,
    ).toMatchObject({
      status: 'partial',
      attemptedCalls: 2,
      retainedResults: 2,
      skippedCalls: 1,
      reason: 'recoverable-input-state',
    });
  });

  it.each(['unknown-code', 'thrown-sdk-error'] as const)(
    'keeps %s fatal without parsing private error text or dispatching later calls',
    async (failure) => {
      const run = batched(setup());
      run.model.complete = vi
        .fn()
        .mockResolvedValueOnce(
          run.completed(
            JSON.stringify({
              action: 'batch',
              calls: [
                { tool: 'source_search', arguments: {} },
                { tool: 'source_search', arguments: {} },
              ],
            }),
          ),
        )
        .mockImplementation(run.model.complete);
      const tools = {
        ...run.tools,
        callTool: vi.fn(async () => {
          if (failure === 'thrown-sdk-error')
            throw new Error('Invalid arguments: PRIVATE_SCHEMA_ERROR');
          return {
            ok: false,
            error: {
              code: 'source-scope-changed',
              message: 'PRIVATE_SCHEMA_ERROR',
            },
          };
        }),
      };
      expect(
        await runAssertionReviewExperiment({ ...run, tools }),
      ).toMatchObject({
        reason: 'tool-error',
        modelSteps: 1,
        toolCalls: 1,
        finalReview: null,
      });
      expect(tools.callTool).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(run.events)).not.toContain('PRIVATE_SCHEMA_ERROR');
      expect(JSON.stringify(run.events)).not.toContain('source-scope-changed');
      expect(
        run.events.find(({ kind }) => kind === 'batch-response')!.value,
      ).toMatchObject({
        status: 'partial',
        skippedCalls: 1,
        reason: 'tool-error',
      });
    },
  );

  it('fences a revision change between calls and exports the new retained state', async () => {
    const run = batched(withWorkflow());
    run.model.complete = vi.fn(async () =>
      run.completed(
        JSON.stringify({
          action: 'batch',
          calls: [
            { tool: 'source_search', arguments: {} },
            { tool: 'source_search', arguments: {} },
          ],
        }),
      ),
    );
    const tools = {
      ...run.tools,
      callTool: vi.fn(async () => {
        run.workflow.updateDraft({
          ...run.draft,
          sources: {
            'main.tex': run.draft.sources['main.tex'].replace('four', 'five'),
          },
        });
        return { hits: [] };
      }),
    };
    expect(await runAssertionReviewExperiment({ ...run, tools })).toMatchObject(
      {
        reason: 'stale-revision',
        toolCalls: 1,
        finalReview: null,
        workflowReport: { status: 'recorded', matchesProtocol: false },
      },
    );
    expect(tools.callTool).toHaveBeenCalledTimes(1);
    expect(
      run.events.find(({ kind }) => kind === 'workflow-report')!.value,
    ).toEqual(run.workflow.summary());
    expect(
      run.events.find(({ kind }) => kind === 'batch-response')!.value,
    ).toMatchObject({
      status: 'partial',
      skippedCalls: 1,
      reason: 'stale-revision',
    });
  });

  it.each(['cancelled', 'tool-output-limit'] as const)(
    'retains the partial batch and skips subsequent calls on %s',
    async (reason) => {
      const run = batched(withWorkflow());
      const controller = new AbortController();
      run.model.complete = vi.fn(async () =>
        run.completed(
          JSON.stringify({
            action: 'batch',
            calls: [
              { tool: 'source_search', arguments: {} },
              { tool: 'source_search', arguments: {} },
            ],
          }),
        ),
      );
      const tools = {
        ...run.tools,
        callTool: vi.fn(async () => {
          if (reason === 'cancelled') controller.abort();
          return { text: 'x'.repeat(run.protocol.limits.maxToolResultBytes) };
        }),
      };
      expect(
        await runAssertionReviewExperiment({
          ...run,
          tools,
          signal: controller.signal,
        }),
      ).toMatchObject({
        reason,
        toolCalls: 1,
        modelSteps: 1,
        finalReview: null,
        workflowReport: { status: 'recorded', matchesProtocol: true },
      });
      expect(tools.callTool).toHaveBeenCalledTimes(1);
      expect(
        run.events.find(({ kind }) => kind === 'batch-response')!.value,
      ).toMatchObject({ status: 'partial', skippedCalls: 1, reason });
    },
  );
});

describe('opt-in controller checkpoint and report', () => {
  it.each(['model-dispatch', 'tool-dispatch', 'workflow-report', 'outcome'])(
    'fences draft changes during the %s recorder write',
    async (kind) => {
      const run = withWorkflow();
      if (kind === 'tool-dispatch')
        run.model.complete = vi.fn(async () =>
          run.completed(
            JSON.stringify({
              action: 'call',
              tool: 'source_search',
              arguments: {},
            }),
          ),
        );
      const append = run.recorder.append;
      run.recorder.append = async (event) => {
        await append(event);
        if (event.kind === kind)
          run.workflow.updateDraft({
            ...run.draft,
            sources: {
              'main.tex': run.draft.sources['main.tex'].replace('four', 'five'),
            },
          });
      };
      const result = await runAssertionReviewExperiment(run);
      expect(result).toMatchObject({
        reason: 'stale-revision',
        finalReview: null,
        toolCalls: 0,
        modelSteps: kind === 'model-dispatch' ? 0 : 1,
        workflowReport: { status: 'recorded', matchesProtocol: false },
      });
      expect(run.tools.callTool).not.toHaveBeenCalled();
      if (kind === 'model-dispatch') {
        expect(run.model.complete).not.toHaveBeenCalled();
        expect(result.accounting).toEqual({
          knownUsd: 0,
          unknownCostCalls: 0,
          totalUsd: 0,
        });
      }
      if (kind === 'outcome') {
        expect(
          run.events.find((e) => e.kind === 'outcome')!.value,
        ).toMatchObject({ reason: 'finished' });
        expect(run.events.at(-1)).toMatchObject({
          kind: 'outcome-invalidated',
          value: result,
        });
      }
    },
  );

  it('injects bounded navigation and exports the complete retained report without model report calls', async () => {
    const run = withWorkflow();
    const result = await runAssertionReviewExperiment(run);
    expect(result).toMatchObject({
      reason: 'finished',
      modelSteps: 1,
      toolCalls: 0,
      workflowReport: { status: 'recorded', matchesProtocol: true },
      semanticCompleteness: 'unverified',
      researcherAcceptance: 'not-established',
    });
    expect(run.tools.callTool).not.toHaveBeenCalled();
    const dispatch = run.events.find(({ kind }) => kind === 'model-dispatch')!
      .value as { observation: { checkpoint: unknown } };
    expect(dispatch.observation.checkpoint).toEqual(
      assertionReviewCheckpoint(run.workflow.summary()),
    );
    expect(
      run.events.find(({ kind }) => kind === 'workflow-report')!.value,
    ).toEqual(run.workflow.summary());
    const kinds = run.events.map(({ kind }) => kind);
    expect(kinds.indexOf('model-response')).toBeLessThan(
      kinds.indexOf('workflow-report'),
    );
    expect(kinds.indexOf('workflow-report')).toBeLessThan(
      kinds.indexOf('outcome'),
    );
  });

  it('leaves transcript-only runs unchanged unless the state port and its pins are both selected', async () => {
    const old = setup();
    const result = await runAssertionReviewExperiment(old);
    expect(result).not.toHaveProperty('workflowReport');
    expect(old.events.some(({ kind }) => kind === 'workflow-report')).toBe(
      false,
    );
    expect(
      JSON.stringify(
        old.events.find(({ kind }) => kind === 'model-dispatch')!.value,
      ),
    ).not.toContain('checkpoint');
    const missingPin = withWorkflow();
    await expect(
      runAssertionReviewExperiment({
        ...missingPin,
        protocol: setup().protocol,
      }),
    ).rejects.toThrow('ASSERTION_EXPERIMENT_PIN_MISMATCH');
    const missingPort = { ...setup(), protocol: withWorkflow().protocol };
    await expect(runAssertionReviewExperiment(missingPort)).rejects.toThrow(
      'ASSERTION_EXPERIMENT_PIN_MISMATCH',
    );
    const badPin = withWorkflow();
    badPin.protocol.reviewState.sourceCatalogSha256 = '0'.repeat(64);
    await expect(runAssertionReviewExperiment(badPin)).rejects.toThrow(
      'ASSERTION_EXPERIMENT_PIN_MISMATCH',
    );
    expect(badPin.model.complete).not.toHaveBeenCalled();
  });

  it.each(['edit', 'edit-revert', 'edit-before-call'] as const)(
    'fences a %s during inference and preserves the first output plus current report',
    async (change) => {
      const run = withWorkflow();
      const original = run.model.complete;
      run.model.complete = vi.fn(async (input) => {
        run.workflow.updateDraft({
          ...run.draft,
          sources: {
            'main.tex': run.draft.sources['main.tex'].replace('four', 'five'),
          },
        });
        if (change === 'edit-revert') run.workflow.updateDraft(run.draft);
        return change === 'edit-before-call'
          ? run.completed(
              JSON.stringify({
                action: 'call',
                tool: 'source_search',
                arguments: {},
              }),
            )
          : original(input);
      });
      const result = await runAssertionReviewExperiment(run);
      expect(result).toMatchObject({
        reason: 'stale-revision',
        finalReview: null,
        accounting: { unknownCostCalls: 1, totalUsd: null },
        workflowReport: { status: 'recorded', matchesProtocol: false },
      });
      expect(run.events.some(({ kind }) => kind === 'model-response')).toBe(
        true,
      );
      expect(
        run.events.find(({ kind }) => kind === 'workflow-report')!.value,
      ).toEqual(run.workflow.summary());
      expect(run.tools.callTool).not.toHaveBeenCalled();
    },
  );

  it('exports partial state on invalid model output instead of dropping the failed attempt', async () => {
    const run = withWorkflow();
    run.model.complete = vi.fn(async () => run.completed('not JSON'));
    expect(await runAssertionReviewExperiment(run)).toMatchObject({
      reason: 'invalid-action',
      finalReview: null,
      workflowReport: { status: 'recorded', matchesProtocol: true },
    });
    expect(
      run.events.find(({ kind }) => kind === 'model-response')!.value,
    ).toMatchObject({ text: 'not JSON' });
  });

  it('makes report export failure explicit and keeps private sink errors out of the outcome', async () => {
    const run = withWorkflow();
    const original = run.recorder.append;
    run.recorder.append = async (event) => {
      if (event.kind === 'workflow-report')
        throw new Error('PRIVATE_SINK_ERROR_SENTINEL');
      await original(event);
    };
    const result = await runAssertionReviewExperiment(run);
    expect(result).toMatchObject({
      reason: 'report-export-failed',
      workflowReport: { status: 'failed', matchesProtocol: null },
    });
    expect(run.events.some(({ kind }) => kind === 'model-response')).toBe(true);
    expect(JSON.stringify(run.events)).not.toContain(
      'PRIVATE_SINK_ERROR_SENTINEL',
    );
  });

  it('uses retained state after a recoverable error and never trusts a tool-supplied checkpoint', async () => {
    const run = withWorkflow();
    const original = run.model.complete;
    let step = 0;
    run.model.complete = vi.fn(async (input) =>
      ++step === 1
        ? run.completed(
            JSON.stringify({
              action: 'call',
              tool: 'source_search',
              arguments: {},
            }),
          )
        : original(input),
    );
    const tools = {
      ...run.tools,
      callTool: vi.fn(async () => ({
        isError: true,
        structuredContent: {
          status: 'error',
          code: 'unknown-inquiry',
          checkpoint: { revision: 'FAKE_PRIVATE_CHECKPOINT' },
        },
      })),
    };
    const result = await runAssertionReviewExperiment({ ...run, tools });
    expect(result).toMatchObject({
      reason: 'finished',
      modelSteps: 2,
      toolCalls: 1,
    });
    const second = run.events.filter(
      ({ kind }) => kind === 'model-dispatch',
    )[1]!.value as { observation: { checkpoint: unknown } };
    expect(second.observation.checkpoint).toEqual(
      assertionReviewCheckpoint(run.workflow.summary()),
    );
    expect(JSON.stringify(run.events)).not.toContain('FAKE_PRIVATE_CHECKPOINT');
  });
});

describe('deliberately injected assertion experiment', () => {
  it.each([
    {
      name: 'direct domain stale revision',
      toolResult: { ok: false, error: { code: 'stale-revision' } },
      code: 'stale-revision',
      reason: 'stale-revision',
      envelope: 'direct',
    },
    {
      name: 'direct flat legacy stale revision',
      toolResult: { ok: false, code: 'STALE_REVISION' },
      code: 'STALE_REVISION',
      reason: 'stale-revision',
      envelope: 'direct',
    },
    {
      name: 'MCP stale revision',
      toolResult: {
        isError: true,
        structuredContent: {
          profile: 'rai-assertion-local-mcp@1',
          status: 'error',
          code: 'stale-revision',
        },
        content: [
          { type: 'text', text: '{"status":"error","code":"stale-revision"}' },
        ],
      },
      code: 'stale-revision',
      reason: 'stale-revision',
      envelope: 'mcp',
    },
    {
      name: 'MCP structured stale without isError flag',
      toolResult: {
        structuredContent: { status: 'error', code: 'stale-revision' },
      },
      code: 'stale-revision',
      reason: 'stale-revision',
      envelope: 'mcp',
    },
    {
      name: 'direct internal failure',
      toolResult: { ok: false, error: { code: 'ASSERTION_REVIEW_FAILED' } },
      code: 'ASSERTION_REVIEW_FAILED',
      reason: 'tool-error',
      envelope: 'direct',
    },
    {
      name: 'MCP internal failure',
      toolResult: {
        isError: true,
        structuredContent: { status: 'error', code: 'ASSERTION_REVIEW_FAILED' },
      },
      code: 'ASSERTION_REVIEW_FAILED',
      reason: 'tool-error',
      envelope: 'mcp',
    },
    {
      name: 'direct source result failure',
      toolResult: { ok: false, error: { code: 'invalid-source-result' } },
      code: 'invalid-source-result',
      reason: 'tool-error',
      envelope: 'direct',
    },
    {
      name: 'MCP exhausted budget',
      toolResult: {
        isError: true,
        structuredContent: { status: 'error', code: 'budget-exhausted' },
      },
      code: 'budget-exhausted',
      reason: 'budget-exhausted',
      envelope: 'mcp',
    },
    {
      name: 'unrecognized MCP error',
      toolResult: {
        isError: true,
        structuredContent: { status: 'error', code: 'PRIVATE_CODE_SENTINEL' },
        content: [{ type: 'text', text: 'PRIVATE_ERROR_DETAILS_SENTINEL' }],
      },
      code: 'ASSERTION_TOOL_ERROR',
      reason: 'tool-error',
      envelope: 'mcp',
    },
  ])(
    'stops $name before a later model finish can hide it',
    async ({ toolResult, code, reason, envelope }) => {
      const run = setup();
      const first = run.completed(
        JSON.stringify({
          action: 'call',
          tool: 'source_search',
          arguments: {},
        }),
      );
      run.model.complete = vi
        .fn()
        .mockResolvedValueOnce(first)
        .mockImplementation(run.model.complete);
      const tools = { ...run.tools, callTool: vi.fn(async () => toolResult) };
      const result = await runAssertionReviewExperiment({ ...run, tools });
      expect(result).toMatchObject({
        reason,
        modelSteps: 1,
        toolCalls: 1,
        finalReview: null,
        accounting: { knownUsd: 0, unknownCostCalls: 1, totalUsd: null },
      });
      expect(run.model.complete).toHaveBeenCalledTimes(1);
      expect(
        run.events.find(({ kind }) => kind === 'model-response')?.value,
      ).toEqual(first);
      expect(
        run.events.find(({ kind }) => kind === 'tool-failure')?.value,
      ).toEqual({ ok: false, error: { code }, envelope, disposition: 'fatal' });
      expect(JSON.stringify(run.events)).not.toContain('PRIVATE_CODE_SENTINEL');
      expect(JSON.stringify(run.events)).not.toContain(
        'PRIVATE_ERROR_DETAILS_SENTINEL',
      );
    },
  );

  it.each([
    {
      envelope: 'direct',
      toolResult: {
        ok: false,
        error: {
          code: 'invalid-input',
          message: 'PRIVATE_ERROR_DETAILS_SENTINEL',
        },
      },
    },
    {
      envelope: 'mcp',
      toolResult: {
        isError: true,
        structuredContent: {
          status: 'error',
          code: 'invalid-input',
          message: 'PRIVATE_ERROR_DETAILS_SENTINEL',
        },
        content: [{ type: 'text', text: 'PRIVATE_ERROR_DETAILS_SENTINEL' }],
      },
    },
  ])(
    'shows a documented recoverable input correction from $envelope within the original budgets',
    async ({ envelope, toolResult }) => {
      const run = setup();
      const first = run.completed(
        JSON.stringify({
          action: 'call',
          tool: 'source_search',
          arguments: {},
        }),
      );
      run.model.complete = vi
        .fn()
        .mockResolvedValueOnce(first)
        .mockImplementation(run.model.complete);
      const tools = { ...run.tools, callTool: vi.fn(async () => toolResult) };
      const result = await runAssertionReviewExperiment({ ...run, tools });
      expect(result).toMatchObject({
        reason: 'finished',
        modelSteps: 2,
        toolCalls: 1,
        accounting: { unknownCostCalls: 2, totalUsd: null },
      });
      const safe = {
        ok: false,
        error: { code: 'invalid-input' },
        envelope,
        disposition: 'recoverable-input-state',
      };
      expect(
        run.events.find(({ kind }) => kind === 'tool-response')?.value,
      ).toEqual(safe);
      const second = run.events.filter(
        ({ kind }) => kind === 'model-dispatch',
      )[1]!;
      expect(JSON.stringify(second.value)).toContain(JSON.stringify(safe));
      expect(JSON.stringify(run.events)).not.toContain(
        'PRIVATE_ERROR_DETAILS_SENTINEL',
      );
      expect(run.model.complete).toHaveBeenCalledTimes(2);
    },
  );

  it('does not attempt a model call when catalog delivery itself returns an MCP fault', async () => {
    const run = setup();
    const tools = {
      ...run.tools,
      listTools: vi.fn(async () => ({
        isError: true,
        structuredContent: { status: 'error', code: 'ASSERTION_REVIEW_FAILED' },
        content: [{ type: 'text', text: 'PRIVATE_ERROR_DETAILS_SENTINEL' }],
      })),
    };
    expect(await runAssertionReviewExperiment({ ...run, tools })).toMatchObject(
      { reason: 'tool-error', modelSteps: 0, finalReview: null },
    );
    expect(run.model.complete).not.toHaveBeenCalled();
    expect(JSON.stringify(run.events)).not.toContain(
      'PRIVATE_ERROR_DETAILS_SENTINEL',
    );
  });

  it('retains partial first review and unknown subscription cost without inventing coverage', async () => {
    const run = setup();
    const result = await runAssertionReviewExperiment(run);
    expect(result).toMatchObject({
      reason: 'finished',
      finalReview: { status: 'partial' },
      modelSteps: 1,
      toolCalls: 0,
      accounting: { knownUsd: 0, unknownCostCalls: 1, totalUsd: null },
      semanticCompleteness: 'unverified',
      researcherAcceptance: 'not-established',
    });
    expect(run.events.map(({ kind }) => kind)).toEqual([
      'protocol',
      'tool-catalog',
      'model-dispatch',
      'model-response',
      'outcome',
    ]);
    expect(run.tools.callTool).not.toHaveBeenCalled();
  });

  it('preserves malformed first text exactly and does not repair/retry it', async () => {
    const run = setup();
    const first = run.completed('first JSON is incomplete 🧪 {');
    run.model.complete = vi.fn(async () => first);
    const result = await runAssertionReviewExperiment(run);
    expect(result.reason).toBe('invalid-action');
    expect(run.model.complete).toHaveBeenCalledTimes(1);
    expect(
      run.events.find(({ kind }) => kind === 'model-response')?.value,
    ).toEqual(first);
  });

  it('makes a real injected search and supplies the complete result to the next model step', async () => {
    const run = setup();
    const finish = run.model.complete;
    run.model.complete = vi
      .fn()
      .mockResolvedValueOnce(
        run.completed(
          JSON.stringify({
            action: 'call',
            tool: 'source_search',
            arguments: { query: 'sample endpoint' },
          }),
        ),
      )
      .mockImplementationOnce(finish);
    const result = await runAssertionReviewExperiment(run);
    expect(result).toMatchObject({
      reason: 'finished',
      toolCalls: 1,
      modelSteps: 2,
    });
    expect(run.tools.callTool).toHaveBeenCalledWith(
      { name: 'source_search', arguments: { query: 'sample endpoint' } },
      expect.any(AbortSignal),
    );
    const second = run.events.filter(
      ({ kind }) => kind === 'model-dispatch',
    )[1]!;
    expect(JSON.stringify(second.value)).toContain(
      'no match is not source-wide absence',
    );
  });

  it('stops a forbidden call and keeps the first attempted action', async () => {
    const run = setup();
    run.model.complete = vi.fn(async () =>
      run.completed(
        JSON.stringify({ action: 'call', tool: 'send_email', arguments: {} }),
      ),
    );
    expect((await runAssertionReviewExperiment(run)).reason).toBe(
      'forbidden-tool',
    );
    expect(run.tools.callTool).not.toHaveBeenCalled();
    expect(run.events.some(({ kind }) => kind === 'model-response')).toBe(true);
  });

  it('stops before inference when catalog, source or instruction pins drift', async () => {
    const catalog = setup();
    catalog.protocol.toolCatalogSha256 = 'a'.repeat(64);
    expect((await runAssertionReviewExperiment(catalog)).reason).toBe(
      'tool-catalog-mismatch',
    );
    expect(catalog.model.complete).not.toHaveBeenCalled();
    const source = setup();
    source.tools.sourcePoolSha256 = 'b'.repeat(64);
    await expect(runAssertionReviewExperiment(source)).rejects.toThrow(
      'ASSERTION_EXPERIMENT_PIN_MISMATCH',
    );
    expect(source.model.complete).not.toHaveBeenCalled();
    const instruction = setup();
    instruction.instruction += ' modified';
    await expect(runAssertionReviewExperiment(instruction)).rejects.toThrow(
      'ASSERTION_EXPERIMENT_PIN_MISMATCH',
    );
  });

  it('preserves an interrupted dispatch as unknown cost with a safe static failure', async () => {
    const run = setup();
    run.model.complete = vi.fn(async () => {
      throw new Error('PRIVATE_PROVIDER_ERROR_SENTINEL');
    });
    const result = await runAssertionReviewExperiment(run);
    expect(result).toMatchObject({
      reason: 'model-unavailable',
      modelSteps: 1,
      accounting: { totalUsd: null, unknownCostCalls: 1 },
    });
    expect(JSON.stringify(run.events)).not.toContain(
      'PRIVATE_PROVIDER_ERROR_SENTINEL',
    );
    expect(run.events.some(({ kind }) => kind === 'model-failure')).toBe(true);
  });

  it('records over-limit tool text but never silently truncates it into the next observation', async () => {
    const run = setup();
    run.model.complete = vi.fn(async () =>
      run.completed(
        JSON.stringify({
          action: 'call',
          tool: 'source_search',
          arguments: {},
        }),
      ),
    );
    const content = '🧪'.repeat(5000);
    run.tools.callTool = vi.fn(async () => ({
      hits: [],
      limitations: [content],
    }));
    expect((await runAssertionReviewExperiment(run)).reason).toBe(
      'tool-output-limit',
    );
    expect(
      JSON.stringify(
        run.events.find(({ kind }) => kind === 'tool-response')?.value,
      ),
    ).toContain(content);
    expect(run.model.complete).toHaveBeenCalledTimes(1);
  });

  it('rejects an undisclosed model fallback after saving its output', async () => {
    const run = setup();
    const original = run.model.complete;
    run.model.complete = vi.fn(async (input) => ({
      ...(await original(input)),
      servedModel: 'different-visible-model',
    }));
    expect((await runAssertionReviewExperiment(run)).reason).toBe(
      'model-setting-mismatch',
    );
    expect(run.events.some(({ kind }) => kind === 'model-response')).toBe(true);
  });
});
