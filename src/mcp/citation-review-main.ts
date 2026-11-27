import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createCitationReviewServer } from './tools/citation-review.js';
import { ReviewSessions } from '../review-ui/service.js';
import {
  createSyntheticDemoSessions,
  seedSyntheticDemo,
} from '../review-ui/demo.js';
import { startCitationReviewPanel } from '../review-ui/server.js';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export async function runCitationReview(args = process.argv.slice(2)) {
  if (
    args.some(
      (arg) =>
        !['--demo', '--fixture', '--panel-only'].includes(arg) &&
        !/^--panel-port=\d{1,5}$/.test(arg),
    )
  )
    throw new Error('INVALID_ARGUMENT');
  const port = Number(
    args.find((arg) => arg.startsWith('--panel-port='))?.split('=')[1] ?? '0',
  );
  const fixture = args.includes('--demo') || args.includes('--fixture');
  const sessions = fixture
    ? createSyntheticDemoSessions()
    : new ReviewSessions();
  if (fixture) await seedSyntheticDemo(sessions);
  const panel = await startCitationReviewPanel(sessions, { port });
  // stdout is reserved for MCP. The URL contains no session token or CSRF credential.
  process.stderr.write(
    `RAi local-only citation review panel: ${panel.origin}\n`,
  );
  if (fixture)
    process.stderr.write(
      'Synthetic offline walkthrough loaded; no provider/model/network calls.\n',
    );
  const server = args.includes('--panel-only')
    ? undefined
    : createCitationReviewServer(sessions);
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
  if (server)
    await server.connect(
      new StdioServerTransport(process.stdin, process.stdout, {
        maxBufferSize: 1_200_000,
      }),
    );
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
