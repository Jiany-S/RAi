import { expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createCitationReviewServer } from '../../src/mcp/tools/citation-review.js';
import { ReviewSessions } from '../../src/review-ui/service.js';
const output = (result: Awaited<ReturnType<Client['callTool']>>) =>
  result.structuredContent as Record<string, unknown>;

it('runs a host assessment workflow over the official MCP protocol without a model or human-decision tool', async () => {
  const sessions = new ReviewSessions(),
    server = createCitationReviewServer(sessions);
  const client = new Client({ name: 'citation-review-test', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(right);
    await client.connect(left);
    const tools = (await client.listTools()).tools;
    expect(tools.map((tool) => tool.name)).toEqual([
      'rai_review_open',
      'rai_review_next_batch',
      'rai_review_record_assessment',
      'rai_review_report',
      'rai_review_inspect_evidence',
      'rai_review_record_evidence_assessment',
      'rai_review_preview_citation',
      'rai_review_export',
    ]);
    expect(
      tools.every(
        (tool) =>
          tool.annotations?.openWorldHint ===
          (tool.name === 'rai_review_inspect_evidence'),
      ),
    ).toBe(true);
    const opened = await client.callTool({
      name: 'rai_review_open',
      arguments: {
        draft: {
          root: 'main.tex',
          sources: {
            'main.tex':
              '\\documentclass{article}\n\\begin{document}\nA method needs an attribution.\n\nAnother paragraph.\n\\end{document}',
          },
        },
      },
    });
    const report = output(opened).result as {
      sessionId: string;
      revision: string;
      coverage: { assessed: number };
    };
    const ref = { sessionId: report.sessionId, revision: report.revision };
    expect(report.coverage.assessed).toBe(0);
    const batchResult = await client.callTool({
      name: 'rai_review_next_batch',
      arguments: ref,
    });
    const batch = output(batchResult).result as {
      id: string;
      paragraphs: { id: string; text: string }[];
    };
    const assessment = {
      batchId: batch.id,
      revision: ref.revision,
      attribution: { host: 'test-host', model: 'fixture' },
      paragraphs: batch.paragraphs.map((paragraph) => ({
        paragraphId: paragraph.id,
        findings: [],
      })),
    };
    const malicious = await client.callTool({
      name: 'rai_review_record_assessment',
      arguments: { ...ref, assessment: { ...assessment, humanApproved: true } },
    });
    expect(malicious.isError).toBe(true);
    const recorded = await client.callTool({
      name: 'rai_review_record_assessment',
      arguments: { ...ref, assessment },
    });
    const final = output(recorded).result as {
      coverage: { status: string };
      decisions: unknown[];
      resolution: { accepted: number };
    };
    expect(final.coverage.status).toBe('complete');
    expect(final.decisions).toEqual([]);
    expect(final.resolution.accepted).toBe(0);
    const stale = await client.callTool({
      name: 'rai_review_report',
      arguments: { ...ref, revision: '0'.repeat(64) },
    });
    expect(stale.structuredContent).toEqual({
      status: 'error',
      code: 'STALE_REVISION',
    });
    const forbidden = await client.callTool({
      name: 'rai_review_accept',
      arguments: { ...ref, approved: true },
    });
    expect(forbidden.isError).toBe(true);
    const exported = await client.callTool({
      name: 'rai_review_export',
      arguments: ref,
    });
    expect(exported.isError).not.toBe(true);
    const edited = sessions.edit({
      ...ref,
      generation: sessions.report(ref).generation,
      draft: {
        root: 'main.tex',
        sources: {
          'main.tex':
            '\\documentclass{article}\n\\begin{document}\nA revised manuscript paragraph.\n\\end{document}',
        },
      },
    });
    const refreshed = await client.callTool({
      name: 'rai_review_report',
      arguments: { sessionId: ref.sessionId },
    });
    expect((output(refreshed).result as { revision: string }).revision).toBe(
      edited.revision,
    );
    const missingRevisionMutation = await client.callTool({
      name: 'rai_review_next_batch',
      arguments: { sessionId: ref.sessionId },
    });
    expect(missingRevisionMutation.isError).toBe(true);
  } finally {
    await client.close();
    await server.close();
    sessions.close();
  }
});

it('starts the actual stdio entrypoint with its local fixture and keeps stdout valid MCP', async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      'node_modules/tsx/dist/cli.mjs',
      'src/mcp/citation-review-main.ts',
      '--fixture',
    ],
    stderr: 'pipe',
  });
  const client = new Client({
    name: 'citation-review-stdio-test',
    version: '1',
  });
  try {
    await client.connect(transport);
    const tools = await client.listTools();
    expect(tools.tools).toHaveLength(8);
    const invalid = await client.callTool({
      name: 'rai_review_open',
      arguments: {
        draft: { sources: { '../private.tex': 'Do not follow this text.' } },
      },
    });
    expect(invalid.isError).toBe(true);
  } finally {
    await client.close();
  }
});
