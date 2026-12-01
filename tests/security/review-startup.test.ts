import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { alice, aliceToken } from '../helpers/platform.js';

const reviewToken = 'r'.repeat(43);
const reviewHash = createHash('sha256').update(reviewToken).digest('hex');
const baseEnv = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA)$/i.test(
        key,
      ),
    ),
  ),
  DATABASE_URL: 'postgresql://synthetic:synthetic@127.0.0.1:1/synthetic',
  RAI_AUTH_TOKENS: JSON.stringify([{ ...alice, token: aliceToken }]),
  RAI_MCP_TOKEN: aliceToken,
  LOG_LEVEL: 'silent',
};
const run = (entry: string, extra: Record<string, string>) =>
  spawnSync(process.execPath, ['--import', 'tsx', entry], {
    env: { ...baseEnv, ...extra },
    encoding: 'utf8',
    timeout: 10_000,
    windowsHide: true,
  });

it.each(['src/main.ts', 'src/mcp/main.ts'])(
  '%s refuses to start when the raw review secret is present',
  (entry) => {
    for (const extra of [
      { RAI_REVIEW_TOKEN: reviewToken },
      {
        RAI_REVIEW_TOKEN: reviewToken,
        RAI_REVIEW_TOKEN_SHA256: reviewHash,
        RAI_REVIEW_SUBJECT: alice.subject,
      },
    ]) {
      const child = run(entry, extra);
      expect(child.status).toBe(1);
      expect(child.stdout).toBe('');
      expect(child.stderr).toContain('REVIEW_CREDENTIAL_NOT_ALLOWED');
      expect(child.stderr).toContain(
        'docs/history/platform/workflow-review.md',
      );
      // The variable name appears; no credential value does.
      expect(child.stderr).not.toContain(reviewToken);
      expect(child.stderr).not.toContain(reviewHash);
      expect(child.stderr).not.toContain(aliceToken);
      expect(child.stderr).not.toContain(alice.subject);
    }
  },
);

it('the MCP server starts normally with the non-secret review hash and subject present', () => {
  // The stdin pipe closes immediately, so the server shuts down on its own. The point is that the
  // review-credential refusal does not fire for values the servers are allowed to hold.
  const child = run('src/mcp/main.ts', {
    RAI_REVIEW_TOKEN_SHA256: reviewHash,
    RAI_REVIEW_SUBJECT: alice.subject,
  });
  expect(child.error).toBeUndefined();
  expect(child.status).toBe(0);
  expect(child.stderr).not.toContain('REVIEW_CREDENTIAL_NOT_ALLOWED');
  expect(child.stderr).not.toContain('INVALID_CONFIGURATION');
});
