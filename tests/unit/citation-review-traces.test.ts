import { expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createCitationReviewServer } from '../../src/mcp/tools/citation-review.js';
import type { CitationReviewTrace } from '../../src/mcp/tools/citation-review.js';
import { ReviewSessions } from '../../src/review-ui/service.js';
import { ReviewTransportError } from '../../src/review-ui/contracts.js';

const secret = 'sk-test-private-draft-only-7dfca';
const privateUrl = 'https://credentials.invalid/private-manuscript';
const draft = {
  root: 'main.tex',
  sources: {
    'main.tex':
      '\\documentclass{article}\n\\begin{document}\nPrivate claim ' +
      secret +
      ' ' +
      privateUrl +
      '.\n\\end{document}',
  },
};
type ToolResult = Awaited<ReturnType<Client['callTool']>>;
const content = (result: ToolResult) =>
  result.structuredContent as Record<string, unknown>;
const metadata = (result: ToolResult) =>
  result._meta as Record<string, unknown>;
const trace = (result: ToolResult) =>
  metadata(result)['rai/trace'] as CitationReviewTrace;

async function withClient(
  options: Parameters<typeof createCitationReviewServer>[1],
  action: (client: Client, sessions: ReviewSessions) => Promise<void>,
) {
  const sessions = new ReviewSessions(),
    server = createCitationReviewServer(sessions, options);
  const client = new Client({
    name: 'citation-review-trace-test',
    version: '1',
  });
  const [left, right] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(right);
    await client.connect(left);
    await action(client, sessions);
  } finally {
    await client.close();
    await server.close();
    sessions.close();
  }
}

it('returns content-free, uniquely identified application traces through actual MCP result metadata', async () => {
  const observed: Readonly<CitationReviewTrace>[] = [];
  await withClient(
    {
      onTrace: (entry) => {
        observed.push(entry);
      },
    },
    async (client) => {
      const opened = await client.callTool({
        name: 'rai_review_open',
        arguments: { draft },
      });
      const entry = trace(opened),
        report = content(opened).result as {
          sessionId: string;
          revision: string;
        };
      expect(opened.isError).not.toBe(true);
      expect(Object.keys(entry).sort()).toEqual([
        'durationMs',
        'operationId',
        'status',
        'tool',
      ]);
      expect(entry).toMatchObject({ tool: 'rai_review_open', status: 'ok' });
      expect(entry.operationId).toMatch(/^[a-f0-9-]{36}$/);
      expect(Number.isInteger(entry.durationMs)).toBe(true);
      expect(entry.durationMs).toBeGreaterThanOrEqual(0);
      expect(metadata(opened)['rai/traceDelivery']).toBe('best-effort');
      expect(observed).toEqual([entry]);
      expect(Object.isFrozen(observed[0])).toBe(true);
      const next = await client.callTool({
        name: 'rai_review_report',
        arguments: { sessionId: report.sessionId, revision: report.revision },
      });
      expect(trace(next).operationId).not.toBe(entry.operationId);
      const serialized = JSON.stringify(observed);
      for (const excluded of [
        secret,
        privateUrl,
        'Private claim',
        report.sessionId,
        report.revision,
      ])
        expect(serialized).not.toContain(excluded);
    },
  );
});

it('traces stale revisions and invalid domain assessments with static codes and no submitted content', async () => {
  const observed: CitationReviewTrace[] = [];
  await withClient(
    {
      onTrace: (entry) => {
        observed.push(entry);
      },
    },
    async (client) => {
      const opened = await client.callTool({
        name: 'rai_review_open',
        arguments: { draft },
      });
      const report = content(opened).result as {
        sessionId: string;
        revision: string;
      };
      const ref = { sessionId: report.sessionId, revision: report.revision };
      const stale = await client.callTool({
        name: 'rai_review_report',
        arguments: { ...ref, revision: '0'.repeat(64) },
      });
      expect(content(stale)).toEqual({
        status: 'error',
        code: 'STALE_REVISION',
      });
      expect(trace(stale)).toMatchObject({
        status: 'error',
        code: 'STALE_REVISION',
        tool: 'rai_review_report',
      });
      const invalid = await client.callTool({
        name: 'rai_review_record_assessment',
        arguments: {
          ...ref,
          assessment: {
            privateBody: secret,
            quote: privateUrl,
            humanApproved: true,
          },
        },
      });
      expect(invalid.isError).toBe(true);
      expect(trace(invalid)).toMatchObject({
        status: 'error',
        code: 'invalid-assessment',
        tool: 'rai_review_record_assessment',
      });
      expect(JSON.stringify(observed)).not.toContain(secret);
      expect(JSON.stringify(observed)).not.toContain(privateUrl);
      expect(Object.keys(trace(invalid)).sort()).toEqual([
        'code',
        'durationMs',
        'operationId',
        'status',
        'tool',
      ]);
    },
  );
});

it('keeps committed state and successful results when the optional observer throws', async () => {
  await withClient(
    {
      onTrace: () => {
        throw new Error(secret);
      },
    },
    async (client, sessions) => {
      const opened = await client.callTool({
        name: 'rai_review_open',
        arguments: { draft },
      });
      const report = content(opened).result as {
        sessionId: string;
        revision: string;
      };
      const ref = { sessionId: report.sessionId, revision: report.revision };
      expect(content(opened).status).toBe('ok');
      expect(sessions.list()).toHaveLength(1);
      expect(trace(opened).status).toBe('ok');
      expect(metadata(opened)['rai/traceDelivery']).toBe('observer-failed');
      const issued = await client.callTool({
        name: 'rai_review_next_batch',
        arguments: ref,
      });
      const batch = content(issued).result as {
        id: string;
        paragraphs: { id: string }[];
      };
      const recorded = await client.callTool({
        name: 'rai_review_record_assessment',
        arguments: {
          ...ref,
          assessment: {
            batchId: batch.id,
            revision: ref.revision,
            attribution: { host: 'fixture', model: 'no-model' },
            paragraphs: batch.paragraphs.map((paragraph) => ({
              paragraphId: paragraph.id,
              findings: [],
            })),
          },
        },
      });
      expect(content(recorded).status).toBe('ok');
      expect(trace(recorded).status).toBe('ok');
      expect(sessions.report(ref).coverage.status).toBe('complete');
      expect(metadata(recorded)['rai/traceDelivery']).toBe('observer-failed');
      expect(JSON.stringify(metadata(recorded))).not.toContain(secret);
    },
  );
});

it('consumes an asynchronous observer rejection without claiming successful trace delivery', async () => {
  await withClient(
    {
      onTrace: async () => {
        throw new Error(secret);
      },
    },
    async (client, sessions) => {
      const opened = await client.callTool({
        name: 'rai_review_open',
        arguments: { draft },
      });
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(content(opened).status).toBe('ok');
      expect(sessions.list()).toHaveLength(1);
      expect(trace(opened).status).toBe('ok');
      expect(metadata(opened)['rai/traceDelivery']).toBe('best-effort');
      expect(JSON.stringify(metadata(opened))).not.toContain(secret);
    },
  );
});

it('leaves SDK input-schema rejections outside the documented application trace boundary', async () => {
  const observed: CitationReviewTrace[] = [];
  await withClient(
    {
      onTrace: (entry) => {
        observed.push(entry);
      },
    },
    async (client, sessions) => {
      const rejected = await client.callTool({
        name: 'rai_review_open',
        arguments: { unexpected: secret },
      });
      expect(rejected.isError).toBe(true);
      expect(observed).toEqual([]);
      expect(sessions.list()).toEqual([]);
      expect(rejected._meta?.['rai/trace']).toBeUndefined();
    },
  );
});

it('allowlists error codes so an unexpected error value cannot enter trace metadata', async () => {
  await withClient(undefined, async (client, sessions) => {
    const spy = vi.spyOn(sessions, 'report').mockImplementation(() => {
      throw new ReviewTransportError(secret + privateUrl);
    });
    try {
      const result = await client.callTool({
        name: 'rai_review_report',
        arguments: { sessionId: 'a'.repeat(32) },
      });
      expect(content(result)).toEqual({
        status: 'error',
        code: 'REVIEW_FAILED',
      });
      expect(trace(result)).toMatchObject({
        status: 'error',
        code: 'REVIEW_FAILED',
      });
      expect(metadata(result)['rai/traceDelivery']).toBe('not-configured');
      expect(JSON.stringify(metadata(result))).not.toContain(secret);
      expect(JSON.stringify(metadata(result))).not.toContain(privateUrl);
    } finally {
      spy.mockRestore();
    }
  });
});
