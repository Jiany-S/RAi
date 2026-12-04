import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { expect, it } from 'vitest';

// Synthetic source/review data only. This verifies HTTP state and provenance,
// not source authenticity, semantic support or researcher acceptance.
const claim = 'Prior experiments found lower latency';
const sourceText = 'Latency fell by 10% under the stated conditions.';
const draft = {
  root: 'main.tex',
  sources: {
    'main.tex':
      '\\documentclass{article}\n\\begin{document}\n' +
      claim +
      ' \\cite{trial}.\n\\bibliography{refs}\n\\end{document}',
    'refs.bib':
      '@article{trial,title={Latency study},author={Lee, Sam},year={2025},doi={10.1234/latency}}',
  },
};
type Ref = { sessionId: string; revision: string };
type Context = { occurrences: { id: string }[] };
type Search = {
  hits: { selectionId: string; sourceId: string; sourceTextSha256: string }[];
};
type Inspection =
  | { ok: false; reason: string }
  | {
      ok: true;
      value: {
        claim: { id: string };
        evidence: { inspectedText: string };
      };
    };
type Report = {
  sessionId: string;
  coverage: { inspectedOccurrences: number };
  records: {
    occurrenceId: string;
    claim: { id: string; revision: string; text: string };
    sourceWindow: { sourceId: string; sourceTextSha256: string };
  }[];
};

it('retains the 13-tool source workspace across separate HTTP requests without sharing selections between reviews or generations', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rai-source-http-'));
  const snapshotPath = join(directory, 'selected.json');
  await writeFile(
    snapshotPath,
    JSON.stringify({
      schemaVersion: 'rai-source-snapshot@1',
      documents: [
        {
          sourceId: 'selected-latency',
          work: 'doi:10.1234/latency',
          authorization: 'operator-selected',
          text: sourceText,
        },
      ],
      records: [
        {
          title: 'Latency study',
          authors: ['Sam Lee'],
          year: 2025,
          venue: null,
          type: 'journal-article',
          doi: '10.1234/latency',
          arxivId: null,
          source: 'crossref',
          sourceUrl: 'https://example.org/latency',
          retrievedAt: '2026-12-04T00:00:00Z',
          abstract: 'A controlled latency benchmark.',
        },
      ],
    }),
  );
  const token = 'source_http_' + 'a'.repeat(40);
  const child = spawn(
    process.execPath,
    [
      'node_modules/tsx/dist/cli.mjs',
      'src/mcp/citation-review-main.ts',
      '--serve',
      '--panel-port=0',
      '--source-snapshot=' + snapshotPath,
    ],
    {
      env: { ...process.env, RAI_REVIEW_MCP_TOKEN: token },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const exited = new Promise<void>((resolve) => {
    child.once('exit', () => resolve());
    child.once('error', () => resolve());
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += String(chunk);
  });
  const client = new Client({ name: 'source-http-replay', version: '1' });
  async function call<T>(name: string, args: Record<string, unknown>) {
    const reply = await client.callTool({ name, arguments: args });
    expect(
      reply.isError,
      name + ': ' + JSON.stringify(reply.structuredContent ?? reply.content),
    ).not.toBe(true);
    const content = reply.structuredContent as { status: string; result: T };
    expect(content.status).toBe('ok');
    return content.result;
  }
  const fields = (ref: Ref) => ({
    sessionId: ref.sessionId,
    revision: ref.revision,
  });
  const context = (ref: Ref) =>
    call<Context>('rai_review_cited_context', fields(ref));
  const search = (ref: Ref) =>
    call<Search>('rai_review_source_text', {
      ...fields(ref),
      request: { operation: 'search', query: 'latency fell', maxResults: 1 },
    });
  const inspect = (ref: Ref, occurrenceId: string, selectionId: string) =>
    call<Inspection>('rai_review_inspect_cited', {
      ...fields(ref),
      request: {
        operation: 'inspect',
        occurrenceId,
        claim: { text: claim },
        selectionId,
      },
    });
  try {
    const endpoint = () =>
      /MCP tools for local clients: (http:\/\/127\.0\.0\.1:\d+\/mcp)/u.exec(
        stderr,
      )?.[1];
    await expect.poll(endpoint, { timeout: 20_000 }).toBeDefined();
    const url = endpoint()!;
    await client.connect(
      new StreamableHTTPClientTransport(new URL(url), {
        requestInit: { headers: { Authorization: 'Bearer ' + token } },
      }) as Transport,
    );
    expect((await client.listTools()).tools).toHaveLength(13);
    const first = await call<Ref>('rai_review_open', { draft });
    const firstContext = await context(first);
    expect(firstContext.occurrences).toHaveLength(1);
    const firstHit = (await search(first)).hits[0]!;
    expect(firstHit.selectionId).toMatch(/^[a-f0-9]{64}$/u);

    // These are distinct tools/call HTTP requests against the actual CLI server.
    const inspected = await inspect(
      first,
      firstContext.occurrences[0]!.id,
      firstHit.selectionId,
    );
    expect(inspected, JSON.stringify(inspected)).toMatchObject({ ok: true });
    if (!inspected.ok) throw Error('EXPECTED_SOURCE_INSPECTION');
    expect(inspected.value.evidence.inspectedText).toContain(sourceText);
    const report = await call<Report>('rai_review_cited_report', fields(first));
    expect(report.sessionId).toBe(first.sessionId);
    expect(report.coverage.inspectedOccurrences).toBe(1);
    expect(report.records).toHaveLength(1);
    expect(report.records[0]).toMatchObject({
      occurrenceId: firstContext.occurrences[0]!.id,
      claim: {
        id: inspected.value.claim.id,
        revision: first.revision,
        text: claim,
      },
      sourceWindow: {
        sourceId: 'selected-latency',
        sourceTextSha256: createHash('sha256').update(sourceText).digest('hex'),
      },
    });
    const second = await call<Ref>('rai_review_open', { draft });
    expect(second.sessionId).not.toBe(first.sessionId);
    const secondContext = await context(second);
    const secondOccurrence = secondContext.occurrences[0]!.id;
    expect(
      await inspect(second, secondOccurrence, firstHit.selectionId),
    ).toMatchObject({ ok: false, reason: 'unknown-source-selection' });
    const secondHit = (await search(second)).hits[0]!;
    expect(
      await inspect(second, secondOccurrence, secondHit.selectionId),
    ).toMatchObject({ ok: true });
    const secondReport = await call<Report>(
      'rai_review_cited_report',
      fields(second),
    );
    expect(secondReport.coverage.inspectedOccurrences).toBe(1);
    expect(secondReport.records).toHaveLength(1);
    expect(secondReport.records[0]).toMatchObject({
      occurrenceId: secondOccurrence,
      claim: { revision: second.revision, text: claim },
      sourceWindow: { sourceId: 'selected-latency' },
    });
    expect(
      await call<Report>('rai_review_cited_report', fields(first)),
    ).toMatchObject({
      sessionId: first.sessionId,
      coverage: { inspectedOccurrences: 1 },
    });

    // A source selection must also be invalid after editing and restoring the
    // same bytes: the draft revision returns, but the review generation does not.
    const origin = new URL(url).origin;
    const home = await fetch(origin);
    const cookie = home.headers.get('set-cookie')!.split(';')[0]!;
    await home.text();
    const bootstrap = await fetch(origin + '/api/bootstrap', {
      headers: { Cookie: cookie },
    });
    const { csrf } = (await bootstrap.json()) as { csrf: string };
    const current = await call<Ref & { generation: string }>(
      'rai_review_report',
      fields(first),
    );
    async function edit(
      ref: Ref & { generation: string },
      edited: typeof draft,
    ) {
      const response = await fetch(origin + '/api/edit', {
        method: 'POST',
        headers: {
          Cookie: cookie,
          Origin: origin,
          'X-RAi-CSRF': csrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...fields(ref),
          generation: ref.generation,
          draft: edited,
        }),
      });
      expect(response.status).toBe(200);
      return (
        (await response.json()) as {
          result: Ref & { generation: string };
        }
      ).result;
    }
    const edited = await edit(current, {
      ...draft,
      sources: {
        ...draft.sources,
        'main.tex': draft.sources['main.tex'] + '\n% revision change',
      },
    });
    const restored = await edit(edited, draft);
    expect(restored.revision).toBe(first.revision);
    expect(restored.generation).not.toBe(current.generation);
    const restoredOccurrence = (await context(restored)).occurrences[0]!.id;
    expect(
      await inspect(restored, restoredOccurrence, firstHit.selectionId),
    ).toMatchObject({ ok: false, reason: 'unknown-source-selection' });
  } finally {
    await Promise.allSettled([client.close()]);
    child.kill();
    await exited;
    await unlink(snapshotPath);
    await rmdir(directory);
  }
}, 40_000);
