import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { expect, it } from 'vitest';
import { createAssertionReview } from '../../src/references/review/assertion-workflow.js';
import type { AssertionEvidenceReceipt } from '../../src/references/review/assertion-workflow.js';
import { createSourceCorpus } from '../../src/references/retrieval/source-corpus.js';
import {
  createParagraphReviewServer,
  PARAGRAPH_MCP_PROFILE,
} from '../../src/mcp/tools/paragraph-review.js';
import { createAssertionReviewServer } from '../../src/mcp/tools/assertion-review.js';

const native = 'Prior work reports four samples in adults 😀.';
const source = {
  sourceId: 'study',
  work: 'doi:10.9999/paragraph-fixture',
  authorization: 'operator-selected' as const,
  text: 'This study reports four samples in adults 😀.',
};
const draft = {
  root: 'main.tex',
  sources: {
    'main.tex': '\\begin{document}\n' + native + '\n\n\\end{document}',
  },
};
it('refuses accidentally combining legacy tool semantics with paragraph-mode receipt scope', () => {
  const ordinary = createAssertionReview(draft, {
    reviewId: 'ordinary',
    sourceAccess: createSourceCorpus([source]),
  });
  const paragraph = createAssertionReview(draft, {
    reviewId: 'paragraph',
    sourceAccess: createSourceCorpus([source]),
    mode: 'paragraph',
  });
  expect(() => createParagraphReviewServer(ordinary)).toThrow(
    'INVALID_PARAGRAPH_PROFILE',
  );
  expect(() => createAssertionReviewServer(paragraph)).toThrow(
    'INVALID_ASSERTION_PROFILE',
  );
});
async function connect(
  paragraph = true,
  formatting = false,
  input = draft,
  keys = ['study'],
) {
  const workflow = createAssertionReview(input, {
    reviewId: 'sdk-paragraph-fixture',
    sourceAccess: createSourceCorpus([source]),
    ...(paragraph ? { mode: 'paragraph' as const } : {}),
  });
  const server = paragraph
    ? createParagraphReviewServer(
        workflow,
        formatting
          ? {
              template: { id: 'generic-cite', citationCommand: 'cite' },
              keys,
            }
          : undefined,
      )
    : createAssertionReviewServer(workflow);
  const client = new Client({
    name: 'paragraph-engineering-test',
    version: '1',
  });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  let calls = 0;
  async function call(name: string, args: Record<string, unknown>) {
    calls++;
    return (await client.callTool({ name, arguments: args }))
      .structuredContent as Record<string, unknown>;
  }
  return {
    workflow,
    client,
    call,
    calls: () => calls,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}
function proposal(
  f: Awaited<ReturnType<typeof connect>>,
  receipt: AssertionEvidenceReceipt,
  index = 0,
) {
  const state = f.workflow.summary(),
    paragraph = state.paragraphs[index]!;
  const span = {
    start: paragraph.start,
    end: paragraph.end,
    text: paragraph.nativeText,
  };
  const window = receipt.windows[0]!;
  return {
    revision: state.revision,
    generation: state.generation,
    paragraphId: paragraph.id,
    declaredComplete: true,
    reason: 'Scripted semantic proposal, not a model accuracy test.',
    assertions: [
      {
        span,
        scopeDeclaredComplete: true,
        overallSupport: 'supported',
        contributionRole: 'borrowed-finding',
        credit: {
          obligation: 'yes',
          currentAttribution: 'missing',
          reason: 'Borrowed result lacks attribution in this authored fixture.',
          grounds: [{ kind: 'draft', span }],
        },
        authorClarificationRequired: false,
        parts: [
          {
            span,
            material: true,
            status: 'supported',
            reason: 'The inspected text states the fixture result.',
            evidence: [
              {
                receiptId: receipt.id,
                windowId: window.id,
                quote: { start: 0, end: window.text.length, text: window.text },
                purpose: 'evidence',
                sourceRole: 'original-result',
                identity: 'consistent',
              },
            ],
          },
        ],
      },
    ],
  };
}

it('exposes four tools with strict schemas and safely recovers from null/singleton-array input over the real SDK', async () => {
  const f = await connect();
  try {
    const catalog = await f.client.listTools();
    expect(catalog.tools.map((t) => t.name)).toEqual([
      'rai_review_context',
      'rai_review_inspect',
      'rai_review_submit',
      'rai_review_citation',
    ]);
    expect(
      catalog.tools.every((t) => t.inputSchema.additionalProperties === false),
    ).toBe(true);
    const state = f.workflow.summary();
    const inspected = await f.call('rai_review_inspect', {
      revision: state.revision,
      generation: state.generation,
      request: { kind: 'read', sourceId: 'study', start: 0, maxBytes: 1000 },
    });
    const receipt = (inspected.result as { receipt: AssertionEvidenceReceipt })
      .receipt;
    expect(receipt).toMatchObject({ inquiryId: null, assertionId: null });
    const malformed = proposal(f, receipt);
    const wrong = structuredClone(malformed) as unknown as {
      assertions: { parts: { evidence: unknown }[] }[];
    };
    wrong.assertions[0]!.parts[0]!.evidence = null;
    const rejected = await f.call('rai_review_submit', wrong);
    expect(rejected).toMatchObject({
      profile: PARAGRAPH_MCP_PROFILE,
      status: 'error',
      code: 'invalid-input',
      fieldPaths: ['$.assertions[0].parts[0].evidence'],
    });
    expect(f.workflow.summary().decisions).toHaveLength(0);
    wrong.assertions[0]!.parts[0]!.evidence =
      malformed.assertions[0]!.parts[0]!.evidence[0];
    expect(await f.call('rai_review_submit', wrong)).toMatchObject({
      code: 'invalid-input',
    });
    expect(await f.call('rai_review_submit', malformed)).toMatchObject({
      status: 'ok',
      result: {
        assertions: [{ support: 'supported', credit: 'established-gap' }],
      },
    });
    expect(f.workflow.summary().reconciliation.status).toBe(
      'declared-accounted',
    );
    expect(f.workflow.summary().researcherAcceptance).toBe('not-established');
  } finally {
    await f.close();
  }
});

it('pages exact native context, bounds bad inputs and never reflects rejected draft instructions as errors', async () => {
  const f = await connect();
  try {
    const context = await f.call('rai_review_context', {
      section: 'paragraphs',
    });
    expect(context).toMatchObject({
      status: 'ok',
      result: { items: [{ nativeText: native }], page: { nextOffset: null } },
    });
    const rejected = await f.call('rai_review_submit', {
      privateProviderMessage: 'SECRET_PROVIDER_PAYLOAD',
      researcherAccepted: true,
    });
    expect(rejected).toMatchObject({ code: 'invalid-input' });
    expect(JSON.stringify(rejected)).not.toContain('SECRET_PROVIDER_PAYLOAD');
    expect(JSON.stringify(rejected)).not.toContain('privateProviderMessage');
    expect(
      await f.call('rai_review_context', {
        section: 'paragraphs',
        offset: 100,
      }),
    ).toMatchObject({ code: 'INVALID_PAGE' });
    expect(
      await f.call('rai_review_submit', { payload: 'x'.repeat(65_000) }),
    ).toMatchObject({ code: 'input-too-large' });
  } finally {
    await f.close();
  }
});

it('renders one literal LaTeX command only for the selected template/key and refuses stale previews', async () => {
  const f = await connect(true, true);
  try {
    const { revision, generation } = f.workflow.summary();
    const preview = await f.call('rai_review_citation', {
      revision,
      generation,
      key: 'study',
    });
    expect(preview).toMatchObject({
      result: {
        status: 'syntax-preview',
        text: '\\cite{study}',
        semanticSupport: 'not-established',
        researcherAcceptance: 'not-established',
      },
    });
    const text = (preview.result as { text: string }).text;
    expect([...text].filter((c) => c === '\\')).toHaveLength(1);
    expect(
      await f.call('rai_review_citation', {
        revision,
        generation,
        key: 'unknown',
      }),
    ).toMatchObject({ result: { reason: 'select-known-citation-key' } });
    f.workflow.updateDraft({
      ...draft,
      sources: { 'main.tex': draft.sources['main.tex'] + '\n% changed' },
    });
    expect(
      await f.call('rai_review_citation', {
        revision,
        generation,
        key: 'study',
      }),
    ).toMatchObject({ code: 'stale-revision' });
    const current = f.workflow.summary();
    expect(
      await f.call('rai_review_citation', {
        revision: current.revision,
        generation: current.generation,
        key: 'study',
      }),
    ).toMatchObject({ result: { reason: 'refresh-formatting-selection' } });
  } finally {
    await f.close();
  }
  const unconfigured = await connect();
  try {
    const { revision, generation } = unconfigured.workflow.summary();
    expect(
      await unconfigured.call('rai_review_citation', {
        revision,
        generation,
        key: 'study',
      }),
    ).toMatchObject({ result: { reason: 'confirm-template' } });
  } finally {
    await unconfigured.close();
  }
});

it('bounds checkpoint metadata, pages selected keys and suggests only paragraph-profile operations', async () => {
  const f = await connect(
    true,
    true,
    draft,
    Array.from({ length: 2000 }, (_, i) => `selected-${i}`),
  );
  try {
    const checkpoint = await f.call('rai_review_context', {
      section: 'checkpoint',
      maxBytes: 24_000,
    });
    expect(checkpoint).toMatchObject({
      result: {
        suggestedOperations: ['inspect-as-needed', 'submit-paragraph'],
        formatting: { keysAvailable: 2000 },
        reviewEvidence: { retainedReceipts: 0 },
      },
    });
    expect(JSON.stringify(checkpoint)).not.toContain('selected-1999');
    expect(
      await f.call('rai_review_context', { section: 'checkpoint', offset: 1 }),
    ).toMatchObject({ code: 'INVALID_PAGE' });
    const keys = await f.call('rai_review_context', {
      section: 'citations',
      maxBytes: 2000,
    });
    expect(keys).toMatchObject({
      result: {
        page: { total: 2000, nextOffset: 8 },
        items: Array.from({ length: 8 }, (_, i) => `selected-${i}`),
      },
    });
    const state = f.workflow.summary(),
      paragraph = state.paragraphs[0]!;
    const span = {
      start: paragraph.start,
      end: paragraph.end,
      text: paragraph.nativeText,
    };
    const declared = f.workflow.declareInventory({
      revision: state.revision,
      generation: state.generation,
      paragraphId: paragraph.id,
      declaredComplete: false,
      reason: 'Internal pending-state boundary fixture.',
      assertions: [
        {
          key: 'pending',
          span,
          parts: [{ key: 'part', span, material: true }],
        },
      ],
    });
    if (!declared.ok) throw new Error('FIXTURE_DECLARATION_FAILED');
    f.workflow.openInquiry({
      revision: state.revision,
      generation: state.generation,
      assertionId: declared.value.inventories[0]!.bindings[0]!.id,
      question: 'q'.repeat(1000),
      stopCondition: 's'.repeat(1000),
    });
    expect(
      await f.call('rai_review_context', {
        section: 'checkpoint',
        maxBytes: 2000,
      }),
    ).toMatchObject({ code: 'PAGE_TOO_SMALL' });
  } finally {
    await f.close();
  }
});

it('starts the opt-in selected-file stdio profile with parsed bibliography syntax selection', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rai-paragraph-stdio-'));
  const draftPath = join(directory, 'draft.json'),
    sourcePath = join(directory, 'sources.json');
  await writeFile(
    draftPath,
    JSON.stringify({
      root: 'main.tex',
      sources: {
        'main.tex':
          '\\documentclass{article}\n\\begin{document}\n' +
          native +
          '\n\n\\bibliography{references}\n\\end{document}',
        'references.bib':
          '@article{study, title={Authored SDK fixture}, author={Author, A}, year={2026}}',
      },
    }),
  );
  await writeFile(
    sourcePath,
    JSON.stringify({
      schemaVersion: 'rai-source-snapshot@1',
      documents: [source],
      records: [],
    }),
  );
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      'node_modules/tsx/dist/cli.mjs',
      'src/mcp/assertion-review-main.ts',
      '--profile=paragraph',
      '--citation-command=cite',
      '--draft=' + draftPath,
      '--source-snapshot=' + sourcePath,
    ],
    stderr: 'pipe',
  });
  const client = new Client({ name: 'paragraph-stdio-test', version: '1' });
  try {
    await client.connect(transport);
    expect((await client.listTools()).tools).toHaveLength(4);
    const context = (
      await client.callTool({
        name: 'rai_review_context',
        arguments: { section: 'checkpoint' },
      })
    ).structuredContent as { result: { revision: string; generation: number } };
    expect(
      (
        await client.callTool({
          name: 'rai_review_citation',
          arguments: {
            revision: context.result.revision,
            generation: context.result.generation,
            key: 'study',
          },
        })
      ).structuredContent,
    ).toMatchObject({ result: { text: '\\cite{study}' } });
  } finally {
    await client.close();
    expect(resolve(directory).startsWith(resolve(tmpdir()) + sep)).toBe(true);
    await rm(directory, { recursive: true, force: true });
  }
});

it('retains identical scripted decisions with fewer SDK actions and actual source reads (engineering replay only)', async () => {
  const repeated = {
    root: 'main.tex',
    sources: {
      'main.tex':
        '\\begin{document}\n' + native + '\n\n' + native + '\n\\end{document}',
    },
  };
  const old = await connect(false, false, repeated),
    lean = await connect(true, false, repeated);
  try {
    for (const f of [old, lean]) {
      const state = f.workflow.summary();
      const base = { revision: state.revision, generation: state.generation };
      for (const [index, paragraph] of state.paragraphs.entries()) {
        if (f === lean) {
          const result = await f.call('rai_review_inspect', {
            ...base,
            request: {
              kind: 'read',
              sourceId: 'study',
              start: 0,
              maxBytes: 1000,
            },
          });
          expect(result).toMatchObject({ result: { reused: index > 0 } });
          const receipt = (
            result.result as { receipt: AssertionEvidenceReceipt }
          ).receipt;
          await f.call('rai_review_submit', proposal(f, receipt, index));
        } else {
          const span = {
            start: paragraph.start,
            end: paragraph.end,
            text: paragraph.nativeText,
          };
          await f.call('rai_assertion_declare', {
            ...base,
            paragraphId: paragraph.id,
            declaredComplete: true,
            reason: 'Scripted semantic proposal, not a model accuracy test.',
            assertions: [
              {
                key: 'claim',
                span,
                parts: [{ key: 'part', span, material: true }],
              },
            ],
          });
          const binding = f.workflow.summary().inventories[index]!.bindings[0]!;
          const inquiry = await f.call('rai_assertion_inquire', {
            ...base,
            assertionId: binding.id,
            question: 'Which source passage states this result?',
            stopCondition: 'Stop after one fixture read.',
          });
          const result = await f.call('rai_assertion_evidence', {
            ...base,
            inquiryId: (inquiry.result as { id: string }).id,
            request: {
              kind: 'read',
              sourceId: 'study',
              start: 0,
              maxBytes: 1000,
            },
          });
          const receipt = result.result as unknown as AssertionEvidenceReceipt;
          const a = proposal(f, receipt, index).assertions[0]!;
          await f.call('rai_assertion_record', {
            ...base,
            assertionId: binding.id,
            inquiryId: receipt.inquiryId,
            scopeDeclaredComplete: a.scopeDeclaredComplete,
            overallSupport: a.overallSupport,
            contributionRole: a.contributionRole,
            credit: a.credit,
            authorClarificationRequired: a.authorClarificationRequired,
            parts: a.parts.map((part) => ({
              status: part.status,
              reason: part.reason,
              evidence: part.evidence,
              partId: binding.parts[0]!.id,
            })),
          });
        }
      }
    }
    const project = (f: typeof old) =>
      f.workflow.summary().decisions.map((d) => ({
        support: d.support,
        credit: d.credit,
        outcome: d.outcome,
        problems: d.problems,
        unresolved: d.unresolved,
        partStatus: d.proposal.parts.map((p) => p.status),
      }));
    expect(project(lean)).toEqual(project(old));
    expect(project(lean)).toHaveLength(2);
    expect({ old: old.calls(), lean: lean.calls() }).toEqual({
      old: 8,
      lean: 4,
    });
    expect({
      old: old.workflow.summary().usage.sourceCalls,
      lean: lean.workflow.summary().usage.sourceCalls,
    }).toEqual({ old: 2, lean: 1 });
    expect(lean.workflow.summary().reconciliation.status).toBe(
      'declared-accounted',
    );
  } finally {
    await old.close();
    await lean.close();
  }
});
