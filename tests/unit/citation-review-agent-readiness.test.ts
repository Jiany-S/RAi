import { readFile } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  runCitationReviewAgent,
  citationReviewTools,
} from '../../evals/agents/citation-review.js';
import { composeCitationReviewInstruction } from '../../evals/agents/citation-review-instruction.js';
import { createCitationReviewServer } from '../../src/mcp/tools/citation-review.js';
import {
  deterministicEvidencePort,
  ReviewSessions,
} from '../../src/review-ui/service.js';
import { createOpenRouterModel } from '../../src/models/openrouter.js';
import type {
  CompletionRequest,
  ModelAdapter,
} from '../../src/models/contracts.js';
import type { ProjectSpendLedger } from '../../src/models/project-spend.js';

const close: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(close.splice(0).map((fn) => fn()));
});
const bundle = async () => {
  const parts = await Promise.all(
    ['SKILL.md', 'references/policy.md', 'references/tools.md'].map((name) =>
      readFile(
        new URL(
          '../../plugins/rai-citation-review/skills/review-citations/' + name,
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  );
  return composeCitationReviewInstruction({
    skill: parts[0]!,
    policy: parts[1]!,
    tools: parts[2]!,
  });
};
const contextSchema = z.object({
  sessionId: z.string(),
  revision: z.string(),
  activeClaim: z
    .object({
      id: z.string(),
      revision: z.string(),
      file: z.string(),
      start: z.number(),
      end: z.number(),
      claim: z.string(),
    })
    .optional(),
  tools: z.array(
    z.object({
      name: z.string(),
      inputSchema: z.record(z.string(), z.unknown()),
    }),
  ),
  recent: z.array(z.object({ tool: z.string(), result: z.unknown() })),
});
const claim = 'Synthetic exposure improved recall.';
const draft = {
  root: 'main.tex',
  sources: {
    'main.tex':
      '\\documentclass{article}\n\\begin{document}\n' +
      claim +
      '\n\n\\bibliography{refs}\n\\end{document}',
    'refs.bib': '',
  },
};
async function setup(abstract: string) {
  const record = {
    title: 'Synthetic',
    authors: ['Author'],
    year: 2026,
    venue: 'Fixture',
    type: 'journal-article',
    doi: '10.0000/fixture',
    arxivId: null,
    source: 'offline-fixture',
    sourceUrl: 'https://example.invalid/f',
    retrievedAt: '2026-11-28T00:00:00Z',
    abstract,
  };
  const resolver = {
    async lookupById() {
      return { status: 'found' as const, records: [record] };
    },
    async lookupByEntry() {
      return { status: 'found' as const, records: [record] };
    },
  };
  const sessions = new ReviewSessions({
    template: {
      id: 'fixture',
      citationCommand: 'cite',
      punctuation: 'before',
      required: [],
    },
    evidence: deterministicEvidencePort({
      selected: [
        {
          reference: {
            title: record.title,
            doi: record.doi,
            authors: record.authors,
            year: record.year,
          },
        },
      ],
      resolution: {
        resolvers: { crossref: resolver },
        cache: {
          async read() {
            return undefined;
          },
          async write() {},
        },
      },
    }),
  });
  const server = createCitationReviewServer(sessions),
    client = new Client({ name: 'packaged-skill-readiness', version: '1' }),
    [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  close.push(async () => {
    await client.close();
    await server.close();
    sessions.close();
  });
  return {
    sessions,
    client,
    tools: {
      listTools: (signal: AbortSignal) => client.listTools({}, { signal }),
      callTool: vi.fn(
        (
          input: { name: string; arguments: Record<string, unknown> },
          signal: AbortSignal,
        ) => client.callTool(input, undefined, { signal }),
      ),
    },
  };
}
const action = (tool = '', args: Record<string, unknown> = {}) => ({
  action: tool ? 'call' : 'finish',
  tool,
  argumentsJson: JSON.stringify(args),
  summary: '',
});
const ledger: ProjectSpendLedger = {
  reserve: vi.fn(async () => 'synthetic-reservation'),
  markDispatched: vi.fn(async () => {}),
  releaseUndispatched: vi.fn(async () => {}),
  markUncertain: vi.fn(async () => {}),
  settle: vi.fn(async () => {}),
  snapshot: async () => ({
    capUsd: 1,
    priorSpentUsd: 0,
    spentUsd: 0,
    knownSpentUsd: 0,
    committedUsd: 0,
    blocked: false,
    entries: [],
  }),
};
const selection = {
  model: 'example/readiness-v1',
  provider: 'Example/endpoint',
  inputUsdPerMillionTokens: 1,
  outputUsdPerMillionTokens: 2,
  inputTokenCeiling: 100_000,
} as const;

it('packs the actual skill, references and eight MCP schemas through a 1KB evidence workflow and bounded OpenRouter envelopes', async () => {
  const abstract =
    claim +
    ' ' +
    'Controlled fixture context. '.repeat(40).slice(0, 1000 - claim.length - 1);
  const { tools, client } = await setup(abstract),
    instruction = await bundle(),
    text = instruction.text;
  const requests: CompletionRequest[] = [],
    contexts: z.infer<typeof contextSchema>[] = [],
    wireBytes: number[] = [];
  const transport = vi.fn<typeof fetch>(async (_url, init) => {
    wireBytes.push(Buffer.byteLength(String(init?.body)));
    const wire = z
      .object({
        messages: z.array(z.object({ role: z.string(), content: z.string() })),
      })
      .parse(JSON.parse(String(init?.body)));
    const data = contextSchema.parse(JSON.parse(wire.messages.at(-1)!.content)),
      index = contexts.length;
    contexts.push(data);
    const ref = { sessionId: data.sessionId, revision: data.revision },
      latest = data.recent.at(-1)!.result;
    let next: ReturnType<typeof action>;
    if (index === 0)
      next = action('rai_review_next_batch', {
        ...ref,
        maxBytes: 4000,
        maxParagraphs: 1,
      });
    else if (index === 1) {
      const batch = z
        .object({
          id: z.string(),
          paragraphs: z.array(z.object({ id: z.string(), text: z.string() })),
        })
        .parse(latest);
      next = action('rai_review_record_assessment', {
        ...ref,
        assessment: {
          batchId: batch.id,
          revision: data.revision,
          attribution: { host: 'offline-readiness', model: 'scripted' },
          paragraphs: batch.paragraphs.map((paragraph) => ({
            paragraphId: paragraph.id,
            findings: [
              {
                claim: paragraph.text,
                kind: 'uncited-claim',
                reason: 'Synthetic fixture.',
                ambiguous: false,
              },
            ],
          })),
        },
      });
    } else if (index === 2) {
      const report = z
        .object({
          findings: z.array(z.object({ gap: z.object({ id: z.string() }) })),
        })
        .parse(latest);
      next = action('rai_review_inspect_evidence', {
        ...ref,
        claimId: report.findings[0]!.gap.id,
        input: {},
      });
    } else if (index === 3) {
      const source = z
        .object({
          complete: z.array(
            z.object({ id: z.string(), inspectedText: z.string() }),
          ),
        })
        .parse(latest).complete[0]!;
      if (!data.activeClaim) throw new Error('ACTIVE_CLAIM_MISSING');
      const current = data.activeClaim,
        start = source.inspectedText.indexOf(current.claim);
      next = action('rai_review_record_evidence_assessment', {
        ...ref,
        claimId: current.id,
        evidenceId: source.id,
        assessment: {
          attribution: { host: 'offline-readiness', model: 'scripted' },
          answer: {
            label: 'supported',
            explanation: 'Synthetic exact-quote fixture only.',
            sentenceQuotes: [
              { start: 0, end: current.claim.length, text: current.claim },
            ],
            abstractQuotes: [
              { start, end: start + current.claim.length, text: current.claim },
            ],
          },
        },
      });
    } else if (index === 4) next = action('rai_review_report', ref);
    else if (index === 5) {
      const report = z
        .object({
          template: z.object({ id: z.string() }),
          findings: z.array(z.object({ gap: z.object({ id: z.string() }) })),
          evidence: z.array(z.object({ id: z.string() })),
        })
        .parse(latest);
      next = action('rai_review_preview_citation', {
        ...ref,
        claimId: report.findings[0]!.gap.id,
        evidenceId: report.evidence[0]!.id,
        templateId: report.template.id,
      });
    } else if (index === 6) next = action('rai_review_export', ref);
    else next = action();
    return Response.json({
      model: selection.model,
      choices: [
        {
          finish_reason: 'stop',
          message: { role: 'assistant', content: JSON.stringify(next) },
        },
      ],
      usage: {
        prompt_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0,
        cost: 0,
        is_byok: false,
      },
    });
  });
  const routed = createOpenRouterModel({
    apiKey: 'FAKE_OFFLINE_ONLY',
    configuration: {
      models: { small: selection, mid: selection, flagship: selection },
    },
    ledger,
    fetch: transport,
  });
  const model: ModelAdapter = {
    complete(request) {
      requests.push(request);
      return routed.complete(request);
    },
  };
  const result = await runCitationReviewAgent({
    draft,
    tools,
    model,
    instruction: { mode: 'rai', version: instruction.version, text },
  });
  expect(Buffer.byteLength(abstract)).toBeGreaterThanOrEqual(1000);
  const lastRequest = requests.at(-1)!;
  const exportIndex = vi
    .mocked(tools.callTool)
    .mock.calls.findIndex(([input]) => input.name === 'rai_review_export');
  const exported =
    exportIndex < 0
      ? null
      : z
          .object({ structuredContent: z.object({ result: z.unknown() }) })
          .parse(
            await vi.mocked(tools.callTool).mock.results[exportIndex]!.value,
          ).structuredContent.result;
  const projected = {
    ...lastRequest,
    messages: [
      {
        role: 'user',
        content: JSON.stringify({
          ...JSON.parse(lastRequest.messages[0]!.content),
          recent: [{ tool: 'rai_review_report', result: result.report }],
        }),
      },
    ],
  };
  expect(
    result,
    JSON.stringify({
      bundleBytes: Buffer.byteLength(text),
      projectedReportBytes: Buffer.byteLength(JSON.stringify(projected)),
      projectedExportBytes:
        exported === null
          ? null
          : Buffer.byteLength(
              JSON.stringify({
                ...lastRequest,
                messages: [
                  {
                    role: 'user',
                    content: JSON.stringify({
                      ...JSON.parse(lastRequest.messages[0]!.content),
                      recent: [{ tool: 'rai_review_export', result: exported }],
                    }),
                  },
                ],
              }),
            ),
      dispatchedRequestBytes: requests.map((request) =>
        Buffer.byteLength(JSON.stringify(request)),
      ),
    }),
  ).toMatchObject({
    status: 'finished',
    reason: 'finished',
    modelSteps: 8,
    finalReportRead: true,
    report: { coverage: { status: 'complete', remaining: 0 } },
  });
  expect(
    new Set(vi.mocked(tools.callTool).mock.calls.map(([input]) => input.name)),
  ).toEqual(new Set(citationReviewTools));
  const schemas = (await client.listTools()).tools.map((tool) => ({
    name: tool.name,
    inputSchema: tool.inputSchema,
  }));
  expect(
    contexts.every(
      (data) =>
        JSON.stringify(data.tools.slice(0, 8)) === JSON.stringify(schemas) &&
        data.tools[8]?.name === 'rai_view_page' &&
        data.tools.length === 9,
    ),
  ).toBe(true);
  const support = contexts[3]!,
    source = z
      .object({ complete: z.array(z.object({ inspectedText: z.string() })) })
      .parse(support.recent.at(-1)!.result).complete[0]!;
  expect(support.activeClaim).toMatchObject({
    claim,
    revision: support.revision,
    file: 'main.tex',
  });
  expect(source.inspectedText).toBe(abstract);
  // The export view carries hashes, never the draft or proposed sources; the
  // complete export stays with the controller and server.
  const afterExport = contexts[7]!;
  const exportedView = z
    .object({
      view: z.literal('export'),
      files: z.array(
        z.object({
          file: z.string(),
          draftSha256: z.string(),
          changed: z.boolean(),
        }),
      ),
    })
    .parse(afterExport.recent.at(-1)!.result);
  expect(exportedView.files.map((file) => file.file)).toEqual([
    'main.tex',
    'refs.bib',
  ]);
  expect(JSON.stringify(exportedView)).not.toContain(claim);
  expect(result.report?.evidence).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ inspectedText: abstract }),
    ]),
  );
  expect(requests.every((request) => request.system.endsWith(text))).toBe(true);
  expect(
    requests.every(
      (request) => Buffer.byteLength(JSON.stringify(request)) <= 24_000,
    ),
  ).toBe(true);
  expect(Math.max(...wireBytes)).toBeLessThanOrEqual(32_000);
  expect(transport).toHaveBeenCalledTimes(8);
  console.info(
    JSON.stringify({
      evidence: 'synthetic-readiness-no-inference',
      instructionBytes: instruction.bytes,
      instructionSha256: instruction.sha256,
      maxContextBytes: Math.max(
        ...requests.map((request) =>
          Buffer.byteLength(JSON.stringify(request)),
        ),
      ),
      maxOpenRouterEnvelopeBytes: Math.max(...wireBytes),
    }),
  );
});

it('canonicalizes only table presentation and keeps all substantive wording and code', () => {
  const fenced = '```text\n|  Keep code  | `x | y` |\n| --- | --- |\n```';
  const indented =
    '    | Keep indented code | `x | y` |\n    | --- | --- |\n\t| Keep tabbed code | literal |\n\t| --- | --- |';
  const listFence =
    '- ```text\n  |  CODE_LITERAL  | value |\n  | --- | --- |\n  ```';
  const skill =
    'Unchanged  wording.\n' + fenced + '\n\n' + indented + '\n\n' + listFence;
  const policy =
    '| Header A     | Header B  |\n| :----------- | --------: |\n| `a | b`      | value\\|x  |\n\nAfter  table.';
  const tools = '| This is not a table | No separator |';
  const composed = composeCitationReviewInstruction({ skill, policy, tools });
  expect(composed.text).toBe(
    skill +
      '\n\nHeader A|Header B\n`a | b`|value\\|x\n\nAfter  table.\n\n' +
      tools,
  );
  expect(composed.version.endsWith(composed.sha256)).toBe(true);
  expect(composed.sources.map((source) => source.name)).toEqual([
    'SKILL.md',
    'references/policy.md',
    'references/tools.md',
  ]);
  const equivalent = composeCitationReviewInstruction({
    skill: skill.replace(/\n/g, '\r\n'),
    policy: policy.replace(/\n/g, '\r\n'),
    tools,
  });
  expect(equivalent.sha256).toBe(composed.sha256);
  expect(equivalent.sourceBundleSha256).not.toBe(composed.sourceBundleSha256);
});

it('keeps the exact server-derived claim with full evidence after evicting its older report', async () => {
  const abstract =
    claim +
    ' ' +
    'Controlled fixture context. '.repeat(40).slice(0, 1000 - claim.length - 1);
  const { tools } = await setup(abstract),
    instruction = await bundle(),
    contexts: z.infer<typeof contextSchema>[] = [];
  const model: ModelAdapter = {
    async complete(request) {
      const data = contextSchema.parse(
          JSON.parse(request.messages[0]!.content),
        ),
        index = contexts.length;
      contexts.push(data);
      const ref = { sessionId: data.sessionId, revision: data.revision },
        latest = data.recent.at(-1)!.result;
      let next: ReturnType<typeof action>;
      if (index === 0)
        next = action('rai_review_next_batch', {
          ...ref,
          maxBytes: 4000,
          maxParagraphs: 1,
        });
      else if (index === 1) {
        const batch = z
          .object({
            id: z.string(),
            paragraphs: z.array(z.object({ id: z.string(), text: z.string() })),
          })
          .parse(latest);
        next = action('rai_review_record_assessment', {
          ...ref,
          assessment: {
            batchId: batch.id,
            revision: ref.revision,
            attribution: { host: 'offline', model: 'scripted' },
            paragraphs: batch.paragraphs.map((paragraph) => ({
              paragraphId: paragraph.id,
              findings: [
                {
                  claim: paragraph.text,
                  kind: 'uncited-claim',
                  reason: 'Synthetic fixture.',
                  ambiguous: false,
                },
              ],
            })),
          },
        });
      } else if (index === 2) {
        const report = z
          .object({
            findings: z.array(z.object({ gap: z.object({ id: z.string() }) })),
          })
          .parse(latest);
        next = action('rai_review_inspect_evidence', {
          ...ref,
          claimId: report.findings[0]!.gap.id,
          input: {},
        });
      } else if (index === 3) {
        const source = z
          .object({
            complete: z.array(
              z.object({ id: z.string(), inspectedText: z.string() }),
            ),
          })
          .parse(latest).complete[0]!;
        if (!data.activeClaim) throw new Error('ACTIVE_CLAIM_MISSING');
        const active = data.activeClaim,
          start = source.inspectedText.indexOf(active.claim);
        next = action('rai_review_record_evidence_assessment', {
          ...ref,
          claimId: active.id,
          evidenceId: source.id,
          assessment: {
            attribution: { host: 'offline', model: 'scripted' },
            answer: {
              label: 'supported',
              explanation: 'Synthetic exact quote only.',
              sentenceQuotes: [
                { start: 0, end: active.claim.length, text: active.claim },
              ],
              abstractQuotes: [
                { start, end: start + active.claim.length, text: active.claim },
              ],
            },
          },
        });
      } else next = action();
      return {
        status: 'completed',
        model: 'scripted-no-inference',
        text: JSON.stringify(next),
        usage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 },
        usd: 0,
      };
    },
  };
  const result = await runCitationReviewAgent({
    draft,
    tools,
    model,
    instruction: {
      mode: 'rai',
      version: instruction.version,
      text: instruction.text,
    },
    limits: { maxContextBytes: 23_000, maxObservationBytes: 3_700 },
  });
  expect(result).toMatchObject({
    status: 'finished',
    modelSteps: 5,
    finalReportRead: true,
  });
  const judge = contexts[3]!;
  // The older report view is evicted to keep the exact claim and evidence.
  expect(judge.recent.map((entry) => entry.tool)).toEqual([
    'rai_review_inspect_evidence',
  ]);
  const before = z
    .object({
      findings: z.array(
        z.object({
          gap: z.object({
            id: z.string(),
            revision: z.string(),
            file: z.string(),
            start: z.number(),
            end: z.number(),
            claim: z.string(),
          }),
        }),
      ),
    })
    .parse(contexts[2]!.recent.at(-1)!.result).findings[0]!.gap;
  expect(judge.activeClaim).toEqual(before);
  expect(
    z
      .object({ complete: z.array(z.object({ inspectedText: z.string() })) })
      .parse(judge.recent[0]!.result).complete[0]!.inspectedText,
  ).toBe(abstract);
  expect(result.report?.evidence).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        support: 'supported',
        inspectedText: abstract,
      }),
    ]),
  );
});

it('lists evidence too large for the observation budget without showing a cut copy, and refuses to assess unseen text', async () => {
  let unshown = '';
  const abstract = claim + ' ' + 'Oversized inspected source. '.repeat(180),
    { tools } = await setup(abstract),
    instruction = await bundle(),
    text = instruction.text;
  const contexts: z.infer<typeof contextSchema>[] = [];
  const model: ModelAdapter = {
    async complete(request) {
      const data = contextSchema.parse(
          JSON.parse(request.messages[0]!.content),
        ),
        index = contexts.length;
      contexts.push(data);
      const ref = { sessionId: data.sessionId, revision: data.revision },
        latest = data.recent.at(-1)!.result;
      let next: ReturnType<typeof action>;
      if (index === 0)
        next = action('rai_review_next_batch', {
          ...ref,
          maxParagraphs: 1,
          maxBytes: 4000,
        });
      else if (index === 1) {
        const batch = z
          .object({
            id: z.string(),
            paragraphs: z.array(z.object({ id: z.string(), text: z.string() })),
          })
          .parse(latest);
        next = action('rai_review_record_assessment', {
          ...ref,
          assessment: {
            batchId: batch.id,
            revision: ref.revision,
            attribution: { host: 'offline', model: 'scripted' },
            paragraphs: batch.paragraphs.map((paragraph) => ({
              paragraphId: paragraph.id,
              findings: [
                {
                  claim: paragraph.text,
                  kind: 'uncited-claim',
                  reason: 'Synthetic fixture.',
                  ambiguous: false,
                },
              ],
            })),
          },
        });
      } else if (index === 2) {
        const report = z
          .object({
            findings: z.array(z.object({ gap: z.object({ id: z.string() }) })),
          })
          .parse(latest);
        next = action('rai_review_inspect_evidence', {
          ...ref,
          claimId: report.findings[0]!.gap.id,
          input: {},
        });
      } else if (index === 3) {
        // The candidate is listed by size and hash only; try to assess it anyway.
        const listed = z
          .object({
            view: z.literal('evidence-candidates'),
            complete: z.array(z.unknown()).length(0),
            notShownInFull: z.array(z.string()).length(1),
            candidates: z.array(
              z.object({ id: z.string(), inspectedBytes: z.number() }),
            ),
          })
          .parse(latest);
        unshown = listed.candidates[0]!.id;
        next = action('rai_review_record_evidence_assessment', {
          ...ref,
          claimId: data.activeClaim!.id,
          evidenceId: unshown,
          assessment: {
            attribution: { host: 'offline', model: 'scripted' },
            answer: {
              label: 'supported',
              explanation: 'Must be refused: text was never shown.',
              sentenceQuotes: [{ start: 0, end: 9, text: claim.slice(0, 9) }],
              abstractQuotes: [{ start: 0, end: 9, text: claim.slice(0, 9) }],
            },
          },
        });
      } else if (index === 4) {
        expect(latest).toMatchObject({
          view: 'controller-error',
          code: 'EVIDENCE_NOT_SHOWN',
        });
        next = action('rai_view_page', {
          sessionId: ref.sessionId,
          view: 'evidence-item',
          evidenceId: unshown,
        });
      } else {
        expect(latest).toMatchObject({
          view: 'controller-error',
          code: 'VIEW_TOO_LARGE',
        });
        next = action();
      }
      return {
        status: 'completed',
        model: 'scripted-no-inference',
        usage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 },
        usd: 0,
        text: JSON.stringify(next),
      };
    },
  };
  const result = await runCitationReviewAgent({
    draft,
    tools,
    model,
    instruction: { mode: 'rai', version: instruction.version, text },
  });
  expect(result).toMatchObject({
    status: 'finished',
    reason: 'finished',
    modelSteps: 6,
    viewCalls: 1,
    controllerErrors: 2,
    finalReportRead: true,
  });
  expect(result.evidenceTooLargeForContext).toHaveLength(1);
  // No model-visible observation ever carried a shortened copy of the source.
  expect(
    contexts.some((data) =>
      JSON.stringify(data.recent).includes('Oversized inspected source.'),
    ),
  ).toBe(false);
  expect(result.report?.evidence).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        inspectedText: abstract,
        support: 'not-assessed',
      }),
    ]),
  );
  expect(
    vi
      .mocked(tools.callTool)
      .mock.calls.some(
        ([input]) => input.name === 'rai_review_record_evidence_assessment',
      ),
  ).toBe(false);
  expect(contexts).toHaveLength(6);
  expect(JSON.stringify(result.trace)).not.toContain(claim);
  expect(JSON.stringify(result.trace)).not.toContain(
    'Oversized inspected source.',
  );
});

it('serves a complete evidence item, with its exact inspected text, from the controller view', async () => {
  const abstract = claim + ' ' + 'Item view context. '.repeat(40).slice(0, 700);
  const { tools } = await setup(abstract),
    instruction = await bundle(),
    contexts: z.infer<typeof contextSchema>[] = [];
  let evidenceId = '';
  const model: ModelAdapter = {
    async complete(request) {
      const data = contextSchema.parse(
          JSON.parse(request.messages[0]!.content),
        ),
        index = contexts.length;
      contexts.push(data);
      const ref = { sessionId: data.sessionId, revision: data.revision },
        latest = data.recent.at(-1)!.result;
      let next: ReturnType<typeof action>;
      if (index === 0) next = action('rai_review_next_batch', ref);
      else if (index === 1) {
        const batch = z
          .object({
            id: z.string(),
            paragraphs: z.array(z.object({ id: z.string(), text: z.string() })),
          })
          .parse(latest);
        next = action('rai_review_record_assessment', {
          ...ref,
          assessment: {
            batchId: batch.id,
            revision: ref.revision,
            attribution: { host: 'offline', model: 'scripted' },
            paragraphs: batch.paragraphs.map((paragraph) => ({
              paragraphId: paragraph.id,
              findings: [
                {
                  claim,
                  kind: 'uncited-claim',
                  reason: 'Synthetic fixture.',
                  ambiguous: false,
                },
              ],
            })),
          },
        });
      } else if (index === 2) {
        const report = z
          .object({
            findings: z.array(z.object({ gap: z.object({ id: z.string() }) })),
          })
          .parse(latest);
        next = action('rai_review_inspect_evidence', {
          ...ref,
          claimId: report.findings[0]!.gap.id,
          input: {},
        });
      } else if (index === 3) {
        evidenceId = z
          .object({ complete: z.array(z.object({ id: z.string() })) })
          .parse(latest).complete[0]!.id;
        next = action('rai_view_page', {
          sessionId: ref.sessionId,
          view: 'evidence-item',
          evidenceId,
        });
      } else next = action();
      return {
        status: 'completed',
        model: 'scripted-no-inference',
        text: JSON.stringify(next),
        usage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 },
        usd: 0,
      };
    },
  };
  const result = await runCitationReviewAgent({
    draft,
    tools,
    model,
    instruction: {
      mode: 'rai',
      version: instruction.version,
      text: instruction.text,
    },
  });
  expect(result).toMatchObject({
    status: 'finished',
    viewCalls: 1,
    controllerErrors: 0,
  });
  const item = z
    .object({
      view: z.literal('evidence-item'),
      item: z.object({
        id: z.string(),
        identity: z.string(),
        inspectedText: z.string(),
        passage: z.object({
          start: z.number(),
          end: z.number(),
          textIsInspectedTextSlice: z.literal(true),
        }),
      }),
    })
    .parse(contexts[4]!.recent.at(-1)!.result).item;
  expect(item).toMatchObject({
    id: evidenceId,
    identity: 'verified',
    inspectedText: abstract,
  });
  expect(abstract.slice(item.passage.start, item.passage.end)).toBe(abstract);
  expect(contexts[4]!.activeClaim).toMatchObject({ claim });
});
