import { expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createAssertionReview } from '../../src/references/review/assertion-workflow.js';
import { assertionReviewCheckpoint } from '../../src/references/review/assertion-checkpoint.js';
import { createSourceCorpus } from '../../src/references/retrieval/source-corpus.js';
import { createAssertionReviewServer } from '../../src/mcp/tools/assertion-review.js';
import { assertionDigest } from '../../evals/agents/assertion-review-preflight.js';
import {
  assertionExperimentVersion,
  runAssertionReviewExperiment,
} from '../../evals/agents/assertion-review-experiment.js';

const sections = [
  'inventories',
  'assertions',
  'inquiries',
  'evidence',
  'decisions',
  'limitations',
  'unassessed',
] as const;

/** Scripted engineering fixture. No model inference or scientific accuracy score. */
async function runFixture(automatic: boolean) {
  const text = 'Prior work reports four samples.';
  const draft = {
    root: 'main.tex',
    sources: { 'main.tex': '\\begin{document}\n' + text + '\n\\end{document}' },
  };
  const source = {
    sourceId: 'authored-source',
    work: 'doi:10.9999/authored-controller-fixture',
    authorization: 'operator-selected' as const,
    text: 'This study used four samples.',
  };
  const workflow = createAssertionReview(draft, {
    reviewId: 'export-comparison-fixture',
    sourceAccess: createSourceCorpus([source]),
  });
  const server = createAssertionReviewServer(workflow);
  const client = new Client({
    name: 'scripted-export-comparison',
    version: '1',
  });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  try {
    const catalog = await client.listTools();
    const packet = {
      fixture: 'authored operational test; no semantic accuracy claim',
    };
    const instruction =
      'Scripted identical review actions; compare model-driven report pagination with controller export.';
    const initial = assertionReviewCheckpoint(workflow.summary());
    const events: { kind: string; step: number; value: unknown }[] = [];
    let step = 0;
    const result = await runAssertionReviewExperiment({
      protocol: {
        version: assertionExperimentVersion,
        protocolId: 'scripted-checkpoint-export@1',
        attemptId: automatic ? 'automatic' : 'manual',
        condition: 'assertion-workflow',
        access: 'evidence-complete-diagnostic',
        split: 'development-exposed',
        packetSha256: assertionDigest(JSON.stringify(packet)),
        sourcePoolSha256: assertionDigest(JSON.stringify(source)),
        instructionSha256: assertionDigest(instruction),
        toolCatalogSha256: assertionDigest(JSON.stringify(catalog)),
        codeSha256: assertionDigest(
          'scripted engineering fixture, not a frozen model benchmark',
        ),
        runtime: process.versions.node,
        lockfileSha256: assertionDigest('fixture'),
        model: {
          adapter: 'injected-offline',
          requestedModel: 'scripted-fixture',
          requestedReasoning: 'none',
          provider: 'none',
          servedRevision: null,
          pricingSnapshotSha256: null,
          sharedSpendLedgerSha256: null,
          costVisibility: 'known',
        },
        permittedTools: catalog.tools.map((tool) => tool.name),
        ...(automatic
          ? {
              reviewState: {
                version: initial.version,
                reviewId: initial.reviewId,
                revision: initial.revision,
                generation: initial.generation,
                sourceCatalogSha256: initial.sourceCatalogSha256,
              },
            }
          : {}),
        limits: {
          maxModelSteps: 20,
          maxToolCalls: 20,
          maxContextBytes: 300_000,
          maxToolResultBytes: 96_000,
          maxOutputTokens: 4000,
          deadlineMs: 10_000,
        },
      },
      packet,
      instruction,
      ...(automatic ? { workflow } : {}),
      recorder: {
        async append(event) {
          events.push(structuredClone(event));
        },
      },
      tools: {
        sourcePoolSha256: assertionDigest(JSON.stringify(source)),
        async listTools() {
          return catalog;
        },
        async callTool(input) {
          return client.callTool(input);
        },
      },
      model: {
        async complete() {
          // Deliberately scripted actions over the real SDK/domain. These are not model judgments.
          const state = workflow.summary();
          const paragraph = state.paragraphs[0]!;
          const ref = {
            revision: state.revision,
            generation: state.generation,
          };
          const span = {
            start: paragraph.start,
            end: paragraph.end,
            text: paragraph.nativeText,
          };
          const binding = state.inventories[0]?.bindings[0];
          const inquiry = state.inquiries[0];
          const receipt = state.receipts[0];
          const window = receipt?.windows[0];
          const quote = {
            start: 0,
            end: source.text.length,
            text: source.text,
          };
          const evidence =
            receipt && window
              ? [
                  {
                    receiptId: receipt.id,
                    windowId: window.id,
                    quote,
                    purpose: 'evidence',
                    sourceRole: 'original-result',
                    identity: 'consistent',
                  },
                ]
              : [];
          let action: unknown;
          if (step === 0)
            action = {
              action: 'call',
              tool: 'rai_assertion_context',
              arguments: { section: 'paragraphs' },
            };
          else if (step === 1)
            action = {
              action: 'call',
              tool: 'rai_assertion_context',
              arguments: { section: 'sources' },
            };
          else if (step === 2)
            action = {
              action: 'call',
              tool: 'rai_assertion_declare',
              arguments: {
                ...ref,
                paragraphId: paragraph.id,
                declaredComplete: true,
                reason: 'Authored single-claim fixture.',
                assertions: [
                  {
                    key: 'samples',
                    span,
                    parts: [{ key: 'sample-count', span, material: true }],
                  },
                ],
              },
            };
          else if (step === 3)
            action = {
              action: 'call',
              tool: 'rai_assertion_inquire',
              arguments: {
                ...ref,
                assertionId: binding!.id,
                question:
                  'Which sample count does this selected source report?',
                stopCondition:
                  'Stop after the complete selected fixture source.',
              },
            };
          else if (step === 4)
            action = {
              action: 'call',
              tool: 'rai_assertion_evidence',
              arguments: {
                ...ref,
                inquiryId: inquiry!.id,
                request: {
                  kind: 'read',
                  sourceId: source.sourceId,
                  start: 0,
                  maxBytes: 8000,
                },
              },
            };
          else if (step === 5)
            action = {
              action: 'call',
              tool: 'rai_assertion_record',
              arguments: {
                ...ref,
                assertionId: binding!.id,
                inquiryId: inquiry!.id,
                scopeDeclaredComplete: true,
                overallSupport: 'supported',
                contributionRole: 'borrowed-finding',
                credit: {
                  obligation: 'yes',
                  currentAttribution: 'missing',
                  reason: 'The fixture contains no source citation.',
                  grounds: [{ kind: 'draft', span }],
                },
                parts: [
                  {
                    partId: binding!.parts[0]!.id,
                    status: 'supported',
                    reason: 'Authored source gives this sample count.',
                    evidence,
                  },
                ],
                authorClarificationRequired: false,
              },
            };
          else if (!automatic && step < 6 + sections.length)
            action = {
              action: 'call',
              tool: 'rai_assertion_report',
              arguments: { section: sections[step - 6], maxBytes: 96_000 },
            };
          else
            action = {
              action: 'finish',
              review: {
                status: 'complete',
                paragraphs: [
                  {
                    paragraphId: paragraph.id,
                    assessment: 'reviewed',
                    assertions: [
                      {
                        text,
                        start: paragraph.start,
                        end: paragraph.end,
                        role: 'borrowed-finding',
                        qualifiers: [],
                        support: 'supported',
                        credit: 'missing',
                        rationale:
                          'Authored source supports the count; a citation remains needed.',
                        evidence: [{ receiptId: receipt!.id, ...quote }],
                        action: 'add-citation',
                        proposedFix:
                          'Cite the selected source after the claim.',
                        limitations: ['Scripted operational fixture.'],
                      },
                    ],
                  },
                ],
                unresolved: [],
                limitations: ['No model inference or researcher acceptance.'],
              },
            };
          step++;
          return {
            status: 'completed',
            text: JSON.stringify(action),
            servedModel: 'scripted-fixture',
            servedRevision: null,
            usage: { inputTokens: 0, outputTokens: 0 },
            usd: 0,
          };
        },
      },
    });
    return { result, events, snapshot: workflow.summary() };
  } finally {
    await client.close();
    await server.close();
  }
}

it('removes seven model report turns while preserving every report section and the same review', async () => {
  const manual = await runFixture(false);
  const automatic = await runFixture(true);
  expect(manual.result).toMatchObject({
    reason: 'finished',
    toolCalls: 13,
    modelSteps: 14,
  });
  expect(automatic.result).toMatchObject({
    reason: 'finished',
    toolCalls: 6,
    modelSteps: 7,
    workflowReport: { status: 'recorded', matchesProtocol: true },
  });
  expect(automatic.result.finalReview).toEqual(manual.result.finalReview);
  expect(automatic.snapshot).toEqual(manual.snapshot);
  const snapshot = automatic.snapshot;
  expect(
    automatic.events.find(({ kind }) => kind === 'workflow-report')!.value,
  ).toEqual(snapshot);
  const expected = {
    inventories: snapshot.inventories.map((item) => ({
      revision: item.revision,
      generation: item.generation,
      paragraphId: item.paragraphId,
      declaredComplete: item.declaredComplete,
      reason: item.reason,
      assertionIds: item.bindings.map((binding) => binding.id),
    })),
    assertions: snapshot.inventories.flatMap((item) => item.bindings),
    inquiries: snapshot.inquiries,
    evidence: snapshot.receipts,
    decisions: snapshot.decisions,
    limitations: snapshot.limitations,
    unassessed: snapshot.reconciliation.unassessedAssertionIds,
  };
  const pages = manual.events
    .filter(({ kind }) => kind === 'tool-response')
    .flatMap(({ value }) => {
      const envelope = value as {
        structuredContent: {
          result?: {
            page?: { section: string; nextOffset: number | null };
            items?: unknown[];
          };
        };
      };
      const result = envelope.structuredContent.result;
      return result?.page &&
        sections.includes(result.page.section as (typeof sections)[number])
        ? [result]
        : [];
    });
  expect(pages).toHaveLength(sections.length);
  for (const page of pages) {
    expect(page.page!.nextOffset).toBe(null);
    expect(page.items).toEqual(
      expected[page.page!.section as (typeof sections)[number]],
    );
  }
  expect(snapshot.usage.sourceCalls).toBe(1);
  expect(snapshot.reconciliation.status).toBe('declared-accounted');
  expect(snapshot.reconciliation.semanticCompleteness).toBe('unverified');
  expect(snapshot.researcherAcceptance).toBe('not-established');
});
