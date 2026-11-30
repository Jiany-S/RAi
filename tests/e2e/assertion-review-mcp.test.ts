import { expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createSourceCorpus } from '../../src/references/retrieval/source-corpus.js';
import { createAssertionReview } from '../../src/references/review/assertion-workflow.js';
import type {
  AssertionBinding,
  AssertionEvidenceReceipt,
  AssertionInquiry,
} from '../../src/references/review/assertion-workflow.js';
import {
  ASSERTION_MCP_PROFILE,
  createAssertionReviewServer,
} from '../../src/mcp/tools/assertion-review.js';

const native =
  'The review recommends remote care and named-service drug delivery.';
const draft = {
  root: 'main.tex',
  sources: { 'main.tex': '\\begin{document}\n' + native + '\n\\end{document}' },
};
const source = {
  sourceId: 'fictional-review-unit',
  work: 'doi:10.9999/fictional-review-test',
  authorization: 'operator-selected' as const,
  role: 'secondary-report' as const,
  text: 'The review recommends remote care. Delivery arrangements were not inspected in this fixture.',
};
async function connect() {
  const workflow = createAssertionReview(draft, {
    reviewId: 'mcp-fixture',
    sourceAccess: createSourceCorpus([source]),
  });
  const server = createAssertionReviewServer(workflow);
  const client = new Client({ name: 'assertion-protocol-test', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  return {
    workflow,
    server,
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}
const value = <T>(result: Awaited<ReturnType<Client['callTool']>>) => {
  expect(result.isError).not.toBe(true);
  const envelope = result.structuredContent as {
    profile: string;
    status: string;
    result: T;
  };
  expect(envelope.profile).toBe(ASSERTION_MCP_PROFILE);
  expect(envelope.status).toBe('ok');
  return envelope.result;
};

it('uses real MCP schemas, neutral inquiry receipts and aggregate consistency without a backend model', async () => {
  const fixture = await connect();
  const { client, workflow } = fixture;
  try {
    const tools = (await client.listTools()).tools;
    expect(tools.map((tool) => tool.name)).toEqual([
      'rai_assertion_context',
      'rai_assertion_declare',
      'rai_assertion_inquire',
      'rai_assertion_evidence',
      'rai_assertion_record',
      'rai_assertion_report',
    ]);
    const recordSchema = tools.find(
      (tool) => tool.name === 'rai_assertion_record',
    )!.inputSchema;
    expect(JSON.stringify(recordSchema)).toContain('receiptId');
    expect(JSON.stringify(recordSchema)).toContain('currentAttribution');
    expect(
      tools.every((tool) => tool.annotations?.openWorldHint === false),
    ).toBe(true);
    const snapshot = workflow.context();
    const paragraph = snapshot.paragraphs.find((item) =>
      item.nativeText.includes(native),
    )!;
    expect(paragraph).toBeDefined();
    const ref = {
      revision: snapshot.revision,
      generation: snapshot.generation,
    };
    const span = (text: string) => ({
      start: draft.sources['main.tex'].indexOf(text),
      end: draft.sources['main.tex'].indexOf(text) + text.length,
      text,
    });
    const context = value<{ items: unknown[] }>(
      await client.callTool({
        name: 'rai_assertion_context',
        arguments: { section: 'paragraphs' },
      }),
    );
    expect(context.items).toEqual(snapshot.paragraphs);
    const declared = value<{ inventory: { bindings: AssertionBinding[] } }>(
      await client.callTool({
        name: 'rai_assertion_declare',
        arguments: {
          ...ref,
          paragraphId: paragraph.id,
          declaredComplete: true,
          reason:
            'Two independently testable propositions in this fictional paragraph.',
          assertions: [
            {
              key: 'care',
              span: span(native),
              parts: [
                { key: 'remote', span: span('remote care'), material: true },
                {
                  key: 'delivery',
                  span: span('named-service drug delivery'),
                  material: true,
                },
              ],
            },
          ],
        },
      }),
    );
    const assertion = declared.inventory.bindings[0]!;
    const inquiry = value<AssertionInquiry>(
      await client.callTool({
        name: 'rai_assertion_inquire',
        arguments: {
          ...ref,
          assertionId: assertion.id,
          question:
            'Which care and delivery recommendations are actually described?',
          stopCondition:
            'Stop after this selected excerpt if delivery remains uninspected.',
        },
      }),
    );
    const receipt = value<AssertionEvidenceReceipt>(
      await client.callTool({
        name: 'rai_assertion_evidence',
        arguments: {
          ...ref,
          inquiryId: inquiry.id,
          request: { kind: 'search', query: 'remote care', maxResults: 1 },
        },
      }),
    );
    const window = receipt.windows[0]!;
    const quote = {
      start: 0,
      end: 'The review recommends remote care.'.length,
      text: 'The review recommends remote care.',
    };
    const assessment = {
      ...ref,
      assertionId: assertion.id,
      inquiryId: inquiry.id,
      scopeDeclaredComplete: true,
      overallSupport: 'insufficient',
      contributionRole: 'borrowed-finding',
      credit: {
        obligation: 'yes',
        currentAttribution: 'adequate',
        reason: 'The review is explicitly credited in the fixture.',
        grounds: [{ kind: 'draft', span: span('The review recommends') }],
      },
      parts: [
        {
          partId: assertion.parts[0]!.id,
          status: 'supported',
          reason: 'The inspected excerpt directly gives this recommendation.',
          evidence: [
            {
              receiptId: receipt.id,
              windowId: window.id,
              quote,
              purpose: 'reports',
              sourceRole: 'secondary-report',
              identity: 'consistent',
            },
          ],
        },
        {
          partId: assertion.parts[1]!.id,
          status: 'unknown',
          reason:
            'No inspected service-specific recommendation; no absence conclusion.',
          evidence: [],
        },
      ],
      authorClarificationRequired: false,
    };
    const fabricated = await client.callTool({
      name: 'rai_assertion_record',
      arguments: {
        ...assessment,
        parts: [
          {
            ...assessment.parts[0],
            evidence: [
              {
                ...assessment.parts[0]!.evidence[0],
                receiptId: '0'.repeat(64),
              },
            ],
          },
          assessment.parts[1],
        ],
      },
    });
    expect(fabricated.isError).toBe(true);
    expect(fabricated.structuredContent).toMatchObject({
      code: 'unknown-evidence',
    });
    const inconsistent = await client.callTool({
      name: 'rai_assertion_record',
      arguments: { ...assessment, overallSupport: 'supported' },
    });
    expect(inconsistent.isError).toBe(true);
    expect(inconsistent.structuredContent).toMatchObject({
      code: 'inconsistent-assessment',
    });
    const recorded = value<{
      support: string;
      outcome: string;
      unknownMaterialPartIds: string[];
      researcherAcceptance: string;
    }>(
      await client.callTool({
        name: 'rai_assertion_record',
        arguments: assessment,
      }),
    );
    expect(recorded).toMatchObject({
      support: 'insufficient',
      outcome: 'unresolved',
      unknownMaterialPartIds: [assertion.parts[1]!.id],
      researcherAcceptance: 'not-established',
    });
    const report = value<{
      accounting: {
        status: string;
        unknownMaterialParts: number;
        semanticCompleteness: string;
      };
      items: unknown[];
    }>(
      await client.callTool({
        name: 'rai_assertion_report',
        arguments: { section: 'decisions' },
      }),
    );
    expect(report.accounting).toMatchObject({
      status: 'declared-accounted',
      unknownMaterialParts: 1,
      semanticCompleteness: 'unverified',
    });
    expect(report.items).toHaveLength(1);
    const approval = await client.callTool({
      name: 'rai_assertion_record',
      arguments: { ...assessment, humanApproved: true },
    });
    expect(approval.isError).toBe(true);
    const forbidden = await client.callTool({
      name: 'rai_assertion_accept',
      arguments: { approved: true },
    });
    expect(forbidden.isError).toBe(true);
  } finally {
    await fixture.close();
  }
});

it('returns advancing whole-item pages, explicit too-small errors and sanitized adapter failures', async () => {
  const paragraphText =
    'An unchanged fixture paragraph with preserved context. '.repeat(50);
  const workflow = createAssertionReview(
    {
      root: 'main.tex',
      sources: {
        'main.tex':
          '\\begin{document}\n' +
          paragraphText +
          '\n\nSecond fixture paragraph.\n\\end{document}',
      },
    },
    { reviewId: 'paging-fixture', sourceAccess: createSourceCorpus([]) },
  );
  const server = createAssertionReviewServer(workflow);
  const client = new Client({ name: 'paging-test', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(right);
    await client.connect(left);
    const small = await client.callTool({
      name: 'rai_assertion_context',
      arguments: { section: 'paragraphs', maxBytes: 2000 },
    });
    expect(small.isError).toBe(true);
    expect(small.structuredContent).toMatchObject({ code: 'PAGE_TOO_SMALL' });
    const large = value<{
      items: { nativeText: string }[];
      page: { nextOffset: number | null; total: number };
    }>(
      await client.callTool({
        name: 'rai_assertion_context',
        arguments: { section: 'paragraphs', maxBytes: 96_000 },
      }),
    );
    expect(large.items[0]!.nativeText).toBe(paragraphText.trim());
    expect(large.page.nextOffset).toBe(null);
    const terminal = value<{ items: unknown[]; page: { nextOffset: null } }>(
      await client.callTool({
        name: 'rai_assertion_context',
        arguments: {
          section: 'paragraphs',
          offset: large.page.total,
          maxBytes: 96_000,
        },
      }),
    );
    expect(terminal.items).toEqual([]);
    expect(terminal.page.nextOffset).toBe(null);
    const bad = await client.callTool({
      name: 'rai_assertion_context',
      arguments: { section: 'paragraphs', offset: 9999 },
    });
    expect(bad.isError).toBe(true);
    expect(bad.structuredContent).toMatchObject({ code: 'INVALID_PAGE' });
  } finally {
    await client.close();
    await server.close();
  }
});

it('recovers stopped handles through a checkpoint while keeping stale state and schema errors fenced', async () => {
  const fixture = await connect();
  const { workflow, client } = fixture;
  try {
    const snapshot = workflow.context();
    const paragraph = snapshot.paragraphs[0]!;
    const ref = {
      revision: snapshot.revision,
      generation: snapshot.generation,
    };
    const span = {
      start: paragraph.start,
      end: paragraph.end,
      text: paragraph.nativeText,
    };
    const declared = value<{ inventory: { bindings: AssertionBinding[] } }>(
      await client.callTool({
        name: 'rai_assertion_declare',
        arguments: {
          ...ref,
          paragraphId: paragraph.id,
          declaredComplete: true,
          reason: 'Operational fixture, no semantic verdict.',
          assertions: [
            {
              key: 'review',
              span,
              parts: [{ key: 'claim', span, material: true }],
            },
          ],
        },
      }),
    );
    const binding = declared.inventory.bindings[0]!;
    const inquiry = value<AssertionInquiry>(
      await client.callTool({
        name: 'rai_assertion_inquire',
        arguments: {
          ...ref,
          assertionId: binding.id,
          question: '🧪'.repeat(500),
          stopCondition: '🧪'.repeat(500),
        },
      }),
    );
    const evidence = {
      ...ref,
      inquiryId: inquiry.id,
      request: {
        kind: 'search',
        query: 'no_matching_fixture_token',
        maxResults: 1,
      },
    };
    value(
      await client.callTool({
        name: 'rai_assertion_evidence',
        arguments: evidence,
      }),
    );
    const stopped = await client.callTool({
      name: 'rai_assertion_evidence',
      arguments: evidence,
    });
    expect(stopped.isError).toBe(true);
    expect(stopped.structuredContent).toMatchObject({
      profile: 'rai-assertion-local-mcp@2',
      code: 'replayed-evidence-request',
      checkpoint: {
        focus: {
          assertionId: binding.id,
          inquiry: {
            id: inquiry.id,
            state: 'stopped',
            stopReason: 'replayed-evidence-request',
          },
        },
        suggestedOperations: ['open-inquiry', 'record-assessment'],
      },
    });
    expect(workflow.summary().usage.sourceCalls).toBe(1);
    const invalid = await client.callTool({
      name: 'rai_assertion_evidence',
      arguments: { ...evidence, inquiryId: null },
    });
    expect(invalid.isError).toBe(true);
    const checkpoint = value<{
      focus: { assertionId: string; inquiry: { id: string } };
    }>(
      await client.callTool({
        name: 'rai_assertion_context',
        arguments: { section: 'checkpoint' },
      }),
    );
    expect(checkpoint.focus.inquiry.id).toBe(inquiry.id);
    expect(checkpoint.focus.assertionId).toBe(binding.id);
    const tooSmall = await client.callTool({
      name: 'rai_assertion_context',
      arguments: { section: 'checkpoint', maxBytes: 2000 },
    });
    expect(tooSmall.structuredContent).toMatchObject({
      code: 'PAGE_TOO_SMALL',
    });
    workflow.updateDraft({
      ...draft,
      sources: {
        'main.tex': draft.sources['main.tex'].replace('remote', 'local'),
      },
    });
    const stale = await client.callTool({
      name: 'rai_assertion_evidence',
      arguments: evidence,
    });
    expect(stale.structuredContent).toMatchObject({
      code: 'stale-revision',
      checkpoint: {
        generation: 1,
        focus: null,
        focusSelection: 'requested-not-found',
      },
    });
    expect(workflow.summary().usage.sourceCalls).toBe(1);
  } finally {
    await fixture.close();
  }
});

it('runs the selected-file stdio composition and leaves default profiles separate', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rai-assertion-stdio-'));
  const draftPath = join(directory, 'draft.json');
  const sourcePath = join(directory, 'sources.json');
  await writeFile(draftPath, JSON.stringify(draft));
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
      '--draft=' + draftPath,
      '--source-snapshot=' + sourcePath,
    ],
    stderr: 'pipe',
  });
  const client = new Client({ name: 'assertion-stdio-test', version: '1' });
  try {
    await client.connect(transport);
    expect((await client.listTools()).tools).toHaveLength(6);
    const sources = value<{ items: { sourceId: string }[] }>(
      await client.callTool({
        name: 'rai_assertion_context',
        arguments: { section: 'sources' },
      }),
    );
    expect(sources.items.map((item) => item.sourceId)).toEqual([
      source.sourceId,
    ]);
    const arbitraryFile = await client.callTool({
      name: 'rai_assertion_context',
      arguments: { section: 'sources', path: 'C:/private.txt' },
    });
    expect(arbitraryFile.isError).toBe(true);
  } finally {
    await client.close();
    expect(resolve(directory).startsWith(resolve(tmpdir()) + sep)).toBe(true);
    await rm(directory, { recursive: true, force: true });
  }
});

it('exports large accepted inventories through manifests and exact assertion pages without dropping spans', async () => {
  const text = 'A material paragraph remains complete. '.repeat(200);
  const workflow = createAssertionReview(
    {
      root: 'main.tex',
      sources: {
        'main.tex': '\\begin{document}\n' + text + '\n\\end{document}',
      },
    },
    { reviewId: 'large-inventory', sourceAccess: createSourceCorpus([]) },
  );
  const snapshot = workflow.context();
  const paragraph = snapshot.paragraphs[0]!;
  const proposal = {
    revision: snapshot.revision,
    generation: snapshot.generation,
    paragraphId: paragraph.id,
    declaredComplete: true,
    reason: 'Distinct overlapping scopes for an export-boundary fixture.',
    assertions: Array.from({ length: 7 }, (_, index) => ({
      key: 'assertion-' + index,
      span: {
        start: paragraph.start + index,
        end: paragraph.end,
        text: paragraph.nativeText.slice(index),
      },
      parts: [
        {
          key: 'part',
          material: true,
          span: {
            start: paragraph.start + 30,
            end: paragraph.start + 38,
            text: paragraph.nativeText.slice(30, 38),
          },
        },
      ],
    })),
  };
  expect(Buffer.byteLength(JSON.stringify(proposal))).toBeLessThan(64_000);
  const declared = workflow.declareInventory(proposal);
  expect(declared.ok).toBe(true);
  const expected = workflow.context().inventories[0]!.bindings;
  const server = createAssertionReviewServer(workflow);
  const client = new Client({ name: 'inventory-export-test', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(right);
    await client.connect(left);
    const manifest = value<{ items: { assertionIds: string[] }[] }>(
      await client.callTool({
        name: 'rai_assertion_report',
        arguments: { section: 'inventories', maxBytes: 24_000 },
      }),
    );
    expect(manifest.items[0]!.assertionIds).toEqual(
      expected.map((item) => item.id),
    );
    const actual: unknown[] = [];
    let offset: number | null = 0;
    while (offset !== null) {
      const result: { items: unknown[]; page: { nextOffset: number | null } } =
        value(
          await client.callTool({
            name: 'rai_assertion_report',
            arguments: { section: 'assertions', offset, maxBytes: 24_000 },
          }),
        );
      expect(result.items.length).toBeGreaterThan(0);
      actual.push(...result.items);
      if (result.page.nextOffset !== null)
        expect(result.page.nextOffset).toBeGreaterThan(offset);
      offset = result.page.nextOffset;
    }
    expect(actual).toEqual(expected);
  } finally {
    await client.close();
    await server.close();
  }
});
