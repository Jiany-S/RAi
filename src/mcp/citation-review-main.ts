import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createCitationReviewServer } from './tools/citation-review.js';
import { ReviewSessions } from '../review-ui/service.js';
import {
  createPublicDemoSessions,
  createSyntheticDemoSessions,
  seedPublicDemo,
  seedSyntheticDemo,
} from '../review-ui/demo.js';
import { startCitationReviewPanel } from '../review-ui/server.js';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { createPublicIndexEvidence } from '../review-ui/live-evidence.js';
import type { ConfirmedTemplate } from '../references/audit/format.js';
import { loadSourceSnapshot } from '../review-ui/source-snapshot-file.js';
import { createCorpusEvidencePort } from '../review-ui/corpus-evidence.js';
import { ReviewSourceSessions } from '../review-ui/source-review.js';
import { registerCitedReviewTools } from './tools/cited-review.js';

const DEFAULT_SERVE_PORT = 4191;

/** Where --serve keeps its MCP bearer token: the user's profile, never the repository. */
export function serveTokenPath() {
  return join(homedir(), '.rai', 'review-mcp-token');
}

/** RAI_REVIEW_MCP_TOKEN wins; otherwise reuse or create the per-user token file. */
async function loadServeToken(): Promise<string> {
  const valid = (value: string | undefined): value is string =>
    typeof value === 'string' && /^[A-Za-z0-9_-]{32,256}$/.test(value);
  const fromEnv = process.env.RAI_REVIEW_MCP_TOKEN?.trim();
  if (fromEnv !== undefined) {
    if (!valid(fromEnv)) throw new Error('INVALID_MCP_TOKEN');
    return fromEnv;
  }
  const path = serveTokenPath();
  const existing = await readFile(path, 'utf8').then(
    (text) => text.trim(),
    () => undefined,
  );
  if (existing !== undefined) {
    if (!valid(existing)) throw new Error('INVALID_MCP_TOKEN');
    return existing;
  }
  const token = randomBytes(32).toString('hex');
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, token + '\n', { mode: 0o600, flag: 'wx' });
  return token;
}

export async function runCitationReview(args = process.argv.slice(2)) {
  if (
    args.some(
      (arg) =>
        ![
          '--demo',
          '--fixture',
          '--uncited-fixture',
          '--panel-only',
          '--live',
          '--serve',
        ].includes(arg) &&
        !/^--panel-port=\d{1,5}$/.test(arg) &&
        !/^--source-snapshot=[^\u0000-\u001f]{1,4096}$/u.test(arg) &&
        !/^--citation-command=(?:cite|citep|parencite|autocite)$/.test(arg),
    )
  )
    throw new Error('INVALID_ARGUMENT');
  // --serve: one long-running panel that also serves the tools over loopback HTTP,
  // so every MCP client (Codex CLI, Codex app, other chats) shares one session store.
  const serve = args.includes('--serve');
  if (serve && args.includes('--panel-only'))
    throw new Error('CONFLICTING_ARGUMENTS');
  const port = Number(
    args.find((arg) => arg.startsWith('--panel-port='))?.split('=')[1] ??
      (serve ? String(DEFAULT_SERVE_PORT) : '0'),
  );
  const uncitedFixture = args.includes('--uncited-fixture');
  const fixture =
    args.includes('--demo') || args.includes('--fixture') || uncitedFixture;
  const mcpEnabled = !serve && !args.includes('--panel-only');
  const live = args.includes('--live');
  const sourceArgs = args.filter((arg) => arg.startsWith('--source-snapshot='));
  if (sourceArgs.length > 1) throw new Error('INVALID_ARGUMENT');
  if (sourceArgs.length && (fixture || live))
    throw new Error('CONFLICTING_ARGUMENTS');
  const sourceSnapshot = sourceArgs[0]
    ? await loadSourceSnapshot(sourceArgs[0].slice('--source-snapshot='.length))
    : undefined;
  const command = args
    .find((arg) => arg.startsWith('--citation-command='))
    ?.split('=')[1] as ConfirmedTemplate['citationCommand'] | undefined;
  if (fixture && (live || command)) throw new Error('CONFLICTING_ARGUMENTS');
  const evidence = sourceSnapshot
    ? createCorpusEvidencePort(sourceSnapshot)
    : live
      ? // The budget is per process. A long-running shared server takes the adapter's
        // maximum so one paper (a search plus a verification per finding) can finish.
        createPublicIndexEvidence(serve ? { maxRequests: 250 } : {})
      : undefined;
  const template: ConfirmedTemplate | undefined = command
    ? {
        id: 'operator-latex-' + command + '@1',
        citationCommand: command,
        punctuation: 'before',
        required: ['authors', 'year'],
      }
    : undefined;
  const sessions = fixture
    ? uncitedFixture
      ? createSyntheticDemoSessions()
      : createPublicDemoSessions()
    : new ReviewSessions({
        ...(sourceSnapshot ? { maxBatchParagraphs: 20 } : {}),
        ...(evidence ? { evidence } : {}),
        ...(template ? { template } : {}),
      });
  if (uncitedFixture)
    await seedSyntheticDemo(sessions, { emptyBibliography: true });
  else if (fixture) await seedPublicDemo(sessions);
  // HTTP transports are per request; cited selections belong to the runtime's
  // existing review sessions and retain their review/generation fences.
  const citedReviews = sourceSnapshot
    ? new ReviewSourceSessions(sessions, {
        resolution: sourceSnapshot.resolution,
        sources: () => sourceSnapshot.documents,
      })
    : undefined;
  const createServer = () => {
    const server = createCitationReviewServer(sessions, {
      publicIndexDiscovery: live,
      onTrace(trace) {
        process.stderr.write(
          JSON.stringify({ event: 'citation_review_tool', ...trace }) + '\n',
        );
      },
    });
    if (citedReviews) registerCitedReviewTools(server, citedReviews);
    return server;
  };
  const panel = await startCitationReviewPanel(sessions, {
    port,
    mcpEnabled,
    mcpPublicIndex: live,
    ...(serve
      ? { mcp: { token: await loadServeToken(), create: createServer } }
      : {}),
  });
  // stdout is reserved for MCP. The URL contains no session token or CSRF credential.
  process.stderr.write(
    `RAi local-only citation review panel: ${panel.origin}\n`,
  );
  if (serve)
    process.stderr.write(
      `MCP tools for local clients: ${panel.origin}/mcp (bearer token in ${serveTokenPath()})\n`,
    );
  if (fixture)
    process.stderr.write(
      uncitedFixture
        ? 'Synthetic offline walkthrough loaded; no provider/model/network calls.\n'
        : 'Public-source offline walkthrough loaded; no provider/model/network calls.\n',
    );
  if (live)
    process.stderr.write(
      'Public Crossref/arXiv metadata enabled; bounded requests, no backend model or automatic full-text access.\n',
    );
  if (sourceSnapshot)
    process.stderr.write(
      'Host-selected source snapshot enabled; local retrieval and cited-claim proposals, no network/model or remote ownership claim.\n',
    );
  const server = mcpEnabled ? createServer() : undefined;
  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    const deadline = setTimeout(() => process.exit(1), 5_000);
    deadline.unref();
    sessions.close();
    try {
      await server?.close();
      await panel.close();
    } finally {
      clearTimeout(deadline);
    }
  };
  if (server)
    server.server.onclose = () => {
      void close();
    };
  process.once('SIGINT', () => {
    void close();
  });
  process.once('SIGTERM', () => {
    void close();
  });
  if (server) {
    // Pipe closure ends a stdio session, including its associated local panel.
    // Standalone --panel-only intentionally has no stdin lifecycle listeners.
    process.stdin.once('end', () => {
      void close();
    });
    process.stdin.once('close', () => {
      void close();
    });
    try {
      await server.connect(
        new StdioServerTransport(process.stdin, process.stdout, {
          maxBufferSize: 1_200_000,
        }),
      );
      if (process.stdin.readableEnded || process.stdin.destroyed) await close();
    } catch {
      await close();
      throw new Error('MCP_STARTUP_FAILED');
    }
  }
}
export function citationReviewStartupFailed() {
  process.stderr.write(
    '{"event":"citation_review_startup_failed","code":"STARTUP_FAILED"}\n',
  );
  process.exitCode = 1;
}
if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
)
  void runCitationReview().catch(citationReviewStartupFailed);
