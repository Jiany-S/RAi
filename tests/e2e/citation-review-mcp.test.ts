import { expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createCitationReviewServer } from '../../src/mcp/tools/citation-review.js';
import { ReviewSessions } from '../../src/review-ui/service.js';
import { spawn } from 'node:child_process';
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

it('assesses a newly uploaded panel draft through the actual MCP stdio entrypoint', async () => {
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
  let stderr = '';
  transport.stderr!.on('data', (chunk) => {
    stderr += String(chunk);
  });
  try {
    await client.connect(transport);
    const tools = await client.listTools();
    expect(tools.tools).toHaveLength(8);
    const panelOrigin = () =>
      /RAi local-only citation review panel: (http:\/\/127\.0\.0\.1:\d+)/u.exec(
        stderr,
      )?.[1];
    await expect.poll(panelOrigin).toBeDefined();
    const origin = panelOrigin()!;
    const home = await fetch(origin);
    expect(home.status).toBe(200);
    const cookie = home.headers.get('set-cookie')!.split(';')[0]!;
    await home.text();
    const bootstrap = await fetch(origin + '/api/bootstrap', {
      headers: { Cookie: cookie },
    });
    expect(bootstrap.status).toBe(200);
    const setup = (await bootstrap.json()) as {
      mcpEnabled: boolean;
      csrf: string;
    };
    expect(setup.mcpEnabled).toBe(true);
    async function post(path: string, body: unknown) {
      const response = await fetch(origin + '/api/' + path, {
        method: 'POST',
        headers: {
          Cookie: cookie,
          Origin: origin,
          'X-RAi-CSRF': setup.csrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      expect(response.status).toBe(200);
      return (await response.json()) as {
        result: ReturnType<ReviewSessions['report']>;
      };
    }
    const claim = 'A reproducible analysis requires access to its code.';
    const { result: initial } = await post('open', {
      root: 'uploaded.tex',
      sources: {
        'uploaded.tex': '\\begin{document}\n' + claim + '\n\\end{document}',
      },
    });
    expect(initial.coverage.assessed).toBe(0);
    const ref = { sessionId: initial.sessionId, revision: initial.revision };
    const issued = await client.callTool({
      name: 'rai_review_next_batch',
      arguments: ref,
    });
    const batch = output(issued).result as {
      id: string;
      paragraphs: { id: string; text: string }[];
    };
    expect(batch.paragraphs).toHaveLength(1);
    expect(batch.paragraphs[0]!.text).toContain(claim);
    const assessed = await client.callTool({
      name: 'rai_review_record_assessment',
      arguments: {
        ...ref,
        assessment: {
          batchId: batch.id,
          revision: ref.revision,
          attribution: { host: 'stdio-test', model: 'fixture' },
          paragraphs: [
            {
              paragraphId: batch.paragraphs[0]!.id,
              findings: [
                {
                  claim,
                  kind: 'uncited-claim',
                  reason: 'The claim has no citation.',
                  ambiguous: false,
                },
              ],
            },
          ],
        },
      },
    });
    expect(assessed.isError).not.toBe(true);
    const { result: refreshed } = await post('report', ref);
    expect(refreshed.coverage).toMatchObject({ assessed: 1, remaining: 0 });
    expect(refreshed.findings.map(({ gap }) => gap.claim)).toEqual([claim]);
    expect(refreshed.decisions).toEqual([]);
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

it.each(['--fixture', '--live'])(
  'advertises discovery only for the public adapter in the actual stdio entrypoint (%s)',
  async (mode) => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [
        'node_modules/tsx/dist/cli.mjs',
        'src/mcp/citation-review-main.ts',
        mode,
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
      const description = tools.tools.find(
        (tool) => tool.name === 'rai_review_inspect_evidence',
      )?.description;
      if (mode === '--live') {
        expect(description).toContain('discoveryOnly:true');
        expect(description).toContain('candidateId');
      } else {
        expect(description).toBe(
          'Prepare bounded source evidence for a current claim using the configured deterministic evidence adapter. Returns inspected scope and limitations; no model is called.',
        );
      }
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
  },
);

it.each([false, true])(
  'honors pipe EOF without a client shutdown fallback (panel-only=%s)',
  async (panelOnly) => {
    const child = spawn(
      process.execPath,
      [
        '--import',
        'tsx',
        'src/mcp/citation-review-main.ts',
        '--fixture',
        ...(panelOnly ? ['--panel-only'] : []),
      ],
      {
        env: Object.fromEntries(
          Object.entries(process.env).filter(([key]) =>
            /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA)$/i.test(
              key,
            ),
          ),
        ),
        stdio: 'pipe',
        windowsHide: true,
      },
    );
    let stdout = '',
      stderr = '';
    let timer!: ReturnType<typeof setTimeout>;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('PIPE_EOF_DEADLINE')), 10_000);
    });
    const exited = new Promise<{
      code: number | null;
      signal: NodeJS.Signals | null;
    }>((resolve, reject) => {
      // Wait for pipe draining too, so late stdout cannot escape the check.
      child.once('close', (code, signal) => resolve({ code, signal }));
      child.once('error', reject);
    });
    // A spawn error may occur before the readiness promise resolves.
    void exited.catch(() => {});
    const ready = new Promise<string>((resolve, reject) => {
      child.stderr.on('data', (chunk) => {
        stderr += String(chunk);
        const origin =
          /RAi local-only citation review panel: (http:\/\/127\.0\.0\.1:\d+)/u.exec(
            stderr,
          )?.[1];
        if (origin) resolve(origin);
      });
      child.once('error', reject);
      child.once('exit', () => reject(new Error('PANEL_NOT_READY')));
    });
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    try {
      const origin = await Promise.race([ready, deadline]);
      const before = await fetch(origin, { signal: AbortSignal.timeout(1000) });
      expect(before.status).toBe(200);
      await before.text();
      // No MCP Client.close(), signal, or transport shutdown fallback is used.
      child.stdin.end();
      if (panelOnly) {
        const stillServing = await fetch(origin, {
          signal: AbortSignal.timeout(1000),
        });
        expect(stillServing.status).toBe(200);
        await stillServing.text();
        expect(child.exitCode).toBeNull();
      } else {
        expect(await Promise.race([exited, deadline])).toEqual({
          code: 0,
          signal: null,
        });
        await expect(
          fetch(origin, { signal: AbortSignal.timeout(1000) }),
        ).rejects.toThrow();
      }
      expect(stdout).toBe('');
      expect(stderr).not.toContain('STARTUP_FAILED');
    } finally {
      clearTimeout(timer);
      // Cleanup only: the stdio assertion above must pass using EOF alone.
      if (child.exitCode === null && child.signalCode === null)
        child.kill('SIGKILL');
      await exited.catch(() => {});
    }
  },
);

it.each(['--fixture', '--uncited-fixture'])(
  'serves one shared session store to several MCP clients over authenticated loopback HTTP (%s)',
  async (fixtureFlag) => {
    const token = 'e2e_' + 'a'.repeat(40);
    const child = spawn(
      process.execPath,
      [
        'node_modules/tsx/dist/cli.mjs',
        'src/mcp/citation-review-main.ts',
        '--serve',
        '--panel-port=0',
        fixtureFlag,
      ],
      {
        env: { ...process.env, RAI_REVIEW_MCP_TOKEN: token },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    const clients: Client[] = [];
    try {
      const endpoint = () =>
        /MCP tools for local clients: (http:\/\/127\.0\.0\.1:\d+\/mcp)/u.exec(
          stderr,
        )?.[1];
      await expect.poll(endpoint, { timeout: 20_000 }).toBeDefined();
      const url = endpoint()!;
      const initialize = JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'probe', version: '1' },
        },
      });
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      };
      const anonymous = await fetch(url, {
        method: 'POST',
        headers,
        body: initialize,
      });
      expect(anonymous.status).toBe(401);
      await anonymous.text();
      const fromBrowser = await fetch(url, {
        method: 'POST',
        headers: {
          ...headers,
          Authorization: 'Bearer ' + token,
          Origin: 'https://attacker.example',
        },
        body: initialize,
      });
      expect(fromBrowser.status).toBe(403);
      await fromBrowser.text();
      const connect = async (name: string) => {
        const client = new Client({ name, version: '1' });
        await client.connect(
          // exactOptionalPropertyTypes: the SDK transport declares sessionId as optional.
          new StreamableHTTPClientTransport(new URL(url), {
            requestInit: { headers: { Authorization: 'Bearer ' + token } },
          }) as Transport,
        );
        clients.push(client);
        return client;
      };
      const first = await connect('first-client'),
        second = await connect('second-client');
      expect((await first.listTools()).tools).toHaveLength(8);
      const origin = new URL(url).origin;
      const home = await fetch(origin);
      const cookie = home.headers.get('set-cookie')!.split(';')[0]!;
      await home.text();
      const bootstrap = await fetch(origin + '/api/bootstrap', {
        headers: { Cookie: cookie },
      });
      expect(bootstrap.status).toBe(200);
      const setup = (await bootstrap.json()) as {
        mcpEnabled: boolean;
        sessions: Array<{ sessionId: string; revision: string }>;
      };
      expect(setup.mcpEnabled).toBe(true);
      expect(setup.sessions).toHaveLength(1);
      const seeded = output(
        await first.callTool({
          name: 'rai_review_export',
          arguments: {
            sessionId: setup.sessions[0]!.sessionId,
            revision: setup.sessions[0]!.revision,
          },
        }),
      ).result as ReturnType<ReviewSessions['export']>;
      if (fixtureFlag === '--uncited-fixture') {
        expect(seeded.draft.sources['refs.bib']).toBe('');
        expect(seeded.proposedSources['refs.bib']).toBe('');
        expect(seeded.draft.sources['main.tex']).toContain(
          'Synthetic exposure improved recall.',
        );
      } else {
        expect(seeded.draft.sources['main.tex']).toContain('The Transformer');
        expect(seeded.draft.sources['refs.bib']).toContain(
          'Attention Is All You Need',
        );
      }
      const opened = output(
        await first.callTool({
          name: 'rai_review_open',
          arguments: {
            draft: {
              root: 'shared.tex',
              sources: {
                'shared.tex':
                  '\\begin{document}\nShared sessions need one store.\n\\end{document}',
              },
            },
          },
        }),
      ).result as { sessionId: string; revision: string };
      const seen = output(
        await second.callTool({
          name: 'rai_review_report',
          arguments: { sessionId: opened.sessionId, revision: opened.revision },
        }),
      ).result as { sessionId: string; coverage: { total: number } };
      expect(seen.sessionId).toBe(opened.sessionId);
      expect(seen.coverage.total).toBeGreaterThan(0);
    } finally {
      await Promise.allSettled(clients.map((client) => client.close()));
      child.kill();
    }
  },
  40_000,
);
