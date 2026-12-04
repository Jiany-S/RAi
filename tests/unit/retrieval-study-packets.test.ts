import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { test } from 'vitest';
import { receipt } from '../../evals/retrieval-study/capture.js';
import { checkPackets } from '../../evals/retrieval-study/check-packets.js';
import { results, worktree } from '../../evals/retrieval-study/workspace.js';

test('checker reports only path and status for exact, changed and missing packet files', async () => {
  const parent = join(results, 'test-inputs');
  await mkdir(parent, { recursive: true });
  const root = await mkdtemp(join(parent, 'packet-check-'));
  const secret = Buffer.from('SYNTHETIC_PRIVATE_CONTENT\r\n');
  const pin = (path: string) => ({ path, ...receipt(secret) });
  await writeFile(join(root, 'reviewer.json'), secret);
  await writeFile(
    join(root, 'evaluator.json'),
    Buffer.concat([secret.subarray(0, -1), Buffer.from('!')]),
  );
  const metadata = {
    schemaVersion: 'citation-review-retrieval-target-status@1',
    selectionSha256: 'a'.repeat(64),
    families: [
      {
        familyId: 'synthetic',
        files: [pin('reviewer.json'), pin('missing.json')],
      },
    ],
    evaluatorOnlyArtifacts: { hidden: pin('evaluator.json') },
  };
  const files = await checkPackets(metadata, root);
  assert.deepEqual(files, [
    { path: 'reviewer.json', pass: true },
    { path: 'missing.json', pass: false },
    { path: 'evaluator.json', pass: false },
  ]);
  await writeFile(join(root, 'manifest.json'), JSON.stringify(metadata));
  const fromWorktree = relative(worktree, root).replace(/\\/gu, '/');
  assert.throws(
    () =>
      execFileSync(
        process.execPath,
        [
          '--import',
          'tsx',
          'evals/retrieval-study/check-packets.ts',
          fromWorktree,
          fromWorktree + '/manifest.json',
        ],
        { cwd: worktree, encoding: 'utf8' },
      ),
    (error: unknown) => {
      const failed = error as {
        status: number;
        stdout: string;
        stderr: string;
      };
      assert.equal(failed.status, 1);
      assert.equal(
        failed.stdout.replace(/\r\n/gu, '\n'),
        'reviewer.json PASS\nmissing.json FAIL\nevaluator.json FAIL\n',
      );
      assert.equal(failed.stderr, '');
      return true;
    },
  );
});
