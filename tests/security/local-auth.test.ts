import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

it.each([false, true])(
  'protects generated credentials and refuses rotation (existing file: %s)',
  (existing) => {
    const directory = mkdtempSync(join(tmpdir(), 'rai-auth-test-'));
    const path = join(directory, '.env');
    try {
      copyFileSync(resolve('.env.example'), join(directory, '.env.example'));
      if (existing)
        writeFileSync(path, 'DATABASE_URL=postgresql://localhost/synthetic\n', {
          mode: 0o644,
        });
      const run = () =>
        spawnSync(process.execPath, [resolve('scripts/init-local-auth.mjs')], {
          cwd: directory,
          encoding: 'utf8',
          timeout: 10_000,
        });
      const first = run();
      expect(first.status).toBe(0);
      const content = readFileSync(path, 'utf8');
      const token = content.match(/^RAI_MCP_TOKEN=(.+)$/m)?.[1];
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(first.stdout + first.stderr).not.toContain(token);
      const reviewToken = content.match(/^RAI_REVIEW_TOKEN=(.+)$/m)?.[1];
      expect(reviewToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(reviewToken).not.toBe(token);
      expect(first.stdout + first.stderr).not.toContain(reviewToken);
      const credentials = JSON.parse(
        content.match(/^RAI_AUTH_TOKENS='(.+)'$/m)?.[1] ?? '[]',
      ) as { subject: string; token: string }[];
      expect(credentials).toHaveLength(2);
      expect(credentials[0]?.subject).toBe(credentials[1]?.subject);
      expect(credentials.map((c) => c.token)).toEqual([token, reviewToken]);
      if (process.platform === 'win32') {
        const permissions = spawnSync(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            `
          $ErrorActionPreference = 'Stop'
          $sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
            $acl = [System.IO.File]::GetAccessControl($env:RAI_AUTH_TEST_FILE)
          $rules = @($acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier]))
          if (-not $acl.AreAccessRulesProtected -or $rules.Count -ne 1 -or
            $rules[0].IdentityReference.Value -ne $sid -or
            $rules[0].AccessControlType -ne 'Allow' -or
            $rules[0].FileSystemRights -ne 'FullControl') { exit 1 }
        `,
          ],
          {
            env: { ...process.env, RAI_AUTH_TEST_FILE: path },
            encoding: 'utf8',
            windowsHide: true,
            timeout: 10_000,
          },
        );
        expect(permissions.status).toBe(0);
      } else expect(statSync(path).mode & 0o777).toBe(0o600);
      const before = createHash('sha256').update(content).digest('hex');
      expect(run().status).toBe(1);
      expect(
        createHash('sha256').update(readFileSync(path)).digest('hex'),
      ).toBe(before);
    } finally {
      for (const name of ['.env', '.env.example']) {
        const file = join(directory, name);
        if (existsSync(file)) unlinkSync(file);
      }
      rmdirSync(directory);
    }
  },
);
