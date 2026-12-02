import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { open } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { draftInput } from '../review-ui/contracts.js';
import { loadSourceSnapshot } from '../review-ui/source-snapshot-file.js';
import { createAssertionReview } from '../references/review/assertion-workflow.js';
import { createAssertionReviewServer } from './tools/assertion-review.js';
import { createParagraphReviewServer } from './tools/paragraph-review.js';
import { openDraft } from '../references/audit/scan.js';
import { parse } from '../references/bibtex/index.js';
import type { ConfirmedTemplate } from '../references/audit/format.js';

/** Trusted operator file selection, never a model-controlled tool argument. */
async function loadDraft(path: string) {
  const handle = await open(path, 'r');
  try {
    const initial = await handle.stat();
    if (!initial.isFile() || initial.size > 2_097_152)
      throw new Error('INVALID_DRAFT_FILE');
    const bytes = Buffer.alloc(initial.size + 1);
    let count = 0;
    while (count < bytes.length) {
      const read = await handle.read(bytes, count, bytes.length - count, count);
      if (!read.bytesRead) break;
      count += read.bytesRead;
    }
    const final = await handle.stat();
    if (
      count !== initial.size ||
      final.size !== count ||
      initial.mtimeMs !== final.mtimeMs
    )
      throw new Error('INVALID_DRAFT_FILE');
    const parsed = draftInput.parse(
      JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(
          bytes.subarray(0, count),
        ),
      ),
    );
    return {
      sources: parsed.sources,
      ...(parsed.root === undefined ? {} : { root: parsed.root }),
    };
  } finally {
    await handle.close();
  }
}

export async function runAssertionReview(args = process.argv.slice(2)) {
  if (
    args.length < 2 ||
    args.length > 4 ||
    !args.every(
      (arg) =>
        /^--(?:draft|source-snapshot)=[^\u0000-\u001f]{1,4096}$/u.test(arg) ||
        arg === '--profile=paragraph' ||
        /^--citation-command=(?:cite|citep|parencite|autocite)$/u.test(arg),
    ) ||
    args.filter((arg) => arg.startsWith('--draft=')).length !== 1 ||
    args.filter((arg) => arg.startsWith('--source-snapshot=')).length !== 1 ||
    args.filter((arg) => arg === '--profile=paragraph').length > 1 ||
    args.filter((arg) => arg.startsWith('--citation-command=')).length > 1 ||
    (args.some((arg) => arg.startsWith('--citation-command=')) &&
      !args.includes('--profile=paragraph'))
  )
    throw new Error('INVALID_ARGUMENT');
  const draftPath = args
    .find((arg) => arg.startsWith('--draft='))!
    .slice('--draft='.length);
  const sourcePath = args
    .find((arg) => arg.startsWith('--source-snapshot='))!
    .slice('--source-snapshot='.length);
  const [draft, sources] = await Promise.all([
    loadDraft(draftPath),
    loadSourceSnapshot(sourcePath),
  ]);
  const workflow = createAssertionReview(draft, {
    reviewId: randomUUID(),
    sourceAccess: sources.corpus,
    ...(args.includes('--profile=paragraph')
      ? { mode: 'paragraph' as const }
      : {}),
  });
  const command = args
    .find((arg) => arg.startsWith('--citation-command='))
    ?.slice('--citation-command='.length) as
    ConfirmedTemplate['citationCommand'] | undefined;
  const project = command ? openDraft(draft) : null;
  const keys: string[] = [];
  if (project && !project.warnings.length) {
    for (const file of project.bibliographies) {
      const bibliography = parse(project.sources[file]!);
      if (!bibliography.ok || bibliography.document.warnings.length)
        throw new Error('INVALID_PARAGRAPH_BIBLIOGRAPHY');
      keys.push(...bibliography.document.entries.map((e) => e.key));
    }
    if (new Set(keys).size !== keys.length)
      throw new Error('INVALID_PARAGRAPH_BIBLIOGRAPHY');
  }
  const server = args.includes('--profile=paragraph')
    ? createParagraphReviewServer(
        workflow,
        command
          ? {
              template: {
                id: 'operator-selected-generic-' + command,
                citationCommand: command,
              },
              keys,
            }
          : undefined,
      )
    : createAssertionReviewServer(workflow);
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    await server.close();
  };
  ('server' in server ? server.server : server).onclose = () => {
    void close();
  };
  process.once('SIGINT', () => {
    void close();
  });
  process.once('SIGTERM', () => {
    void close();
  });
  process.stdin.once('end', () => {
    void close();
  });
  process.stdin.once('close', () => {
    void close();
  });
  process.stderr.write(
    'RAi experimental assertion review: selected local draft/corpus only; no model, network, edits, researcher acceptance or hosted ownership. Only snapshot documents are indexed; record metadata is not full text.\n',
  );
  await server.connect(
    new StdioServerTransport(process.stdin, process.stdout, {
      maxBufferSize: 160_000,
    }),
  );
  if (process.stdin.readableEnded || process.stdin.destroyed) await close();
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
)
  void runAssertionReview().catch(() => {
    process.stderr.write(
      '{"event":"assertion_review_startup_failed","code":"STARTUP_FAILED"}\n',
    );
    process.exitCode = 1;
  });
