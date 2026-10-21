import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { expect, it } from 'vitest';
import { loadConfig } from '../../src/security/config.js';
import {
  readReviewEnv,
  resolveReviewActor,
} from '../../src/security/review-credential.js';

function assertOwnerOnly(file: string) {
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
        env: { ...process.env, RAI_AUTH_TEST_FILE: file },
        encoding: 'utf8',
        windowsHide: true,
        timeout: 10_000,
      },
    );
    expect(permissions.status).toBe(0);
  } else expect(statSync(file).mode & 0o777).toBe(0o600);
}
const digest = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const script = resolve('scripts/init-local-auth.mjs');
function workspace() {
  const directory = mkdtempSync(join(tmpdir(), 'rai-auth-test-'));
  copyFileSync(resolve('.env.example'), join(directory, '.env.example'));
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [script, ...args], {
      cwd: directory,
      encoding: 'utf8',
      timeout: 10_000,
    });
  return {
    directory,
    run,
    path: join(directory, '.env'),
    reviewPath: join(directory, '.env.review'),
    cleanup: () => rmSync(directory, { recursive: true, force: true }),
  };
}
const databaseUrl = 'postgresql://localhost/synthetic';

it.each([false, true])(
  'writes the server credential and review hash to .env and the review secret only to .env.review (existing file: %s)',
  (existing) => {
    const w = workspace();
    try {
      if (existing)
        writeFileSync(w.path, `DATABASE_URL=${databaseUrl}\n`, { mode: 0o644 });
      const first = w.run();
      expect(first.status).toBe(0);
      const serverText = readFileSync(w.path, 'utf8');
      const server = parseEnv(serverText);
      const review = parseEnv(readFileSync(w.reviewPath, 'utf8'));
      const token = server.RAI_MCP_TOKEN as string;
      const reviewToken = review.RAI_REVIEW_TOKEN as string;
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(reviewToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(reviewToken).not.toBe(token);
      // No secret value is printed.
      for (const secret of [token, reviewToken])
        expect(first.stdout + first.stderr).not.toContain(secret);
      // .env: one server credential, plus the non-secret hash and subject. Never the review secret.
      const credentials = JSON.parse(server.RAI_AUTH_TOKENS ?? '[]') as {
        subject: string;
        token: string;
      }[];
      expect(credentials).toHaveLength(1);
      expect(credentials[0]?.token).toBe(token);
      expect(serverText).not.toContain(reviewToken);
      expect(serverText).not.toMatch(/^RAI_REVIEW_TOKEN=/m);
      expect(server.RAI_REVIEW_SUBJECT).toBe(credentials[0]?.subject);
      expect(server.RAI_REVIEW_TOKEN_SHA256).toMatch(/^[a-f0-9]{64}$/);
      expect(server.RAI_REVIEW_TOKEN_SHA256).toBe(sha256(reviewToken));
      // .env.review: only the review secret.
      expect(Object.keys(review)).toEqual(['RAI_REVIEW_TOKEN']);
      const reviewText = readFileSync(w.reviewPath, 'utf8');
      expect(reviewText).not.toContain(token);
      expect(reviewText).not.toContain(
        server.RAI_REVIEW_TOKEN_SHA256 as string,
      );
      assertOwnerOnly(w.path);
      assertOwnerOnly(w.reviewPath);
      // The generated files work together: the token verifies, and the server file alone cannot.
      const withReview = loadConfig({
        DATABASE_URL: databaseUrl,
        ...server,
        ...readReviewEnv(w.reviewPath),
      });
      expect(resolveReviewActor(withReview)).toEqual({
        subject: credentials[0]?.subject,
      });
      const serverOnly = loadConfig({ DATABASE_URL: databaseUrl, ...server });
      expect(() => resolveReviewActor(serverOnly)).toThrowError(
        expect.objectContaining({ code: 'REVIEW_CREDENTIAL_REQUIRED' }),
      );
      // Rotation is refused and leaves both files untouched.
      const before = [digest(w.path), digest(w.reviewPath)];
      expect(w.run().status).toBe(1);
      expect([digest(w.path), digest(w.reviewPath)]).toEqual(before);
    } finally {
      w.cleanup();
    }
  },
);

it('refuses to overwrite an existing review file even when the server file is clean', () => {
  const w = workspace();
  try {
    writeFileSync(w.reviewPath, 'RAI_REVIEW_TOKEN=keep\n');
    expect(w.run().status).toBe(1);
    expect(readFileSync(w.reviewPath, 'utf8')).toBe('RAI_REVIEW_TOKEN=keep\n');
    expect(existsSync(w.path)).toBe(false);
  } finally {
    w.cleanup();
  }
});

const serverToken = 's'.repeat(43);
const legacyToken = 'l'.repeat(43);
const subject = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const otherToken = 'o'.repeat(43);

it.each([
  'RAI_AUTH_TOKENS',
  'RAI_MCP_TOKEN',
  'RAI_REVIEW_TOKEN',
  'RAI_REVIEW_TOKEN_SHA256',
  'RAI_REVIEW_SUBJECT',
])('refuses a new setup with an exported %s before changing files', (name) => {
  const w = workspace();
  try {
    writeFileSync(w.path, ` \texport ${name} = "existing-value" # keep\r\n`);
    const before = digest(w.path);
    const result = w.run();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('refusing to rotate');
    expect(digest(w.path)).toBe(before);
    expect(existsSync(w.reviewPath)).toBe(false);
    expect(result.stdout + result.stderr).not.toContain('existing-value');
  } finally {
    w.cleanup();
  }
});

it.each([
  `export RAI_REVIEW_TOKEN=${legacyToken}\n`,
  ` \tRAI_REVIEW_TOKEN = "${legacyToken}" # comment\r\n`,
  `export RAI_REVIEW_TOKEN='${legacyToken}\ncontinued'\n`,
  'export RAI_REVIEW_TOKEN=""\n',
])(
  '--review-only preserves an existing native dotenv review declaration (%#)',
  (declaration) => {
    const w = workspace();
    try {
      writeFileSync(
        w.path,
        `RAI_AUTH_TOKENS='${JSON.stringify([{ subject, token: serverToken }])}'\nRAI_MCP_TOKEN=${serverToken}\n`,
      );
      writeFileSync(w.reviewPath, declaration);
      const before = [digest(w.path), digest(w.reviewPath)];
      const result = w.run('--review-only');
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('refusing to rotate');
      expect([digest(w.path), digest(w.reviewPath)]).toEqual(before);
      expect(result.stdout + result.stderr).not.toContain(legacyToken);
    } finally {
      w.cleanup();
    }
  },
);

it.each(['export', 'whitespace', 'quoted'])(
  '--review-only migrates %s declarations with native dotenv semantics',
  (style) => {
    const w = workspace();
    try {
      const entries = [
        { subject, token: serverToken },
        { subject, token: legacyToken },
        { subject: other, token: otherToken },
      ];
      const assignment = (name: string, quotedValue: string) => {
        if (style === 'export') return `export ${name} = ${quotedValue}`;
        if (style === 'whitespace') return ` \t${name} \t= ${quotedValue}`;
        return `${name}=${quotedValue} # comment`;
      };
      const original = [
        '# Synthetic operator settings',
        `export DATABASE_URL="${databaseUrl}"`,
        'PRIVATE_NOTE=\'line one # data\nline two with "quotes"\'',
        "LITERAL_SLASH='keep\\nbytes'",
        'QUOTES=all\'"`types',
        'export RAI_REVIEW_TOKEN=shadowed-synthetic-review-secret',
        "RAI_AUTH_TOKENS='shadowed-invalid-json'",
        'export RAI_REVIEW_SUBJECT=shadowed-subject',
        assignment('RAI_AUTH_TOKENS', `'${JSON.stringify(entries, null, 2)}'`),
        assignment('RAI_MCP_TOKEN', `"${serverToken}"`),
        assignment('RAI_REVIEW_TOKEN', `"${legacyToken}"`),
        assignment('RAI_REVIEW_SUBJECT', `'${subject}'`),
        assignment('RAI_REVIEW_TOKEN_SHA256', `'${'0'.repeat(64)}'`),
        '',
      ].join('\r\n');
      writeFileSync(w.path, original);
      const originalValues = parseEnv(original);
      const result = w.run('--review-only');
      expect(result.status).toBe(0);
      const text = readFileSync(w.path, 'utf8');
      const server = parseEnv(text);
      const review = readReviewEnv(w.reviewPath);
      expect(server.RAI_REVIEW_TOKEN).toBeUndefined();
      expect(text).not.toContain(legacyToken);
      expect(text).not.toContain('shadowed-synthetic-review-secret');
      expect(text).not.toContain('shadowed-invalid-json');
      expect(text).not.toContain('shadowed-subject');
      expect(JSON.parse(server.RAI_AUTH_TOKENS as string)).toEqual([
        { subject, token: serverToken },
        { subject: other, token: otherToken },
      ]);
      for (const name of [
        'DATABASE_URL',
        'PRIVATE_NOTE',
        'LITERAL_SLASH',
        'QUOTES',
        'RAI_MCP_TOKEN',
      ])
        expect(server[name]).toBe(originalValues[name]);
      const fresh = review.RAI_REVIEW_TOKEN as string;
      expect(fresh).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(server.RAI_REVIEW_TOKEN_SHA256).toBe(sha256(fresh));
      expect(text).not.toContain(fresh);
      for (const secret of [fresh, legacyToken, serverToken, otherToken])
        expect(result.stdout + result.stderr).not.toContain(secret);
      assertOwnerOnly(w.path);
      assertOwnerOnly(w.reviewPath);
      expect(resolveReviewActor(loadConfig({ ...server, ...review }))).toEqual({
        subject,
      });
      const before = [digest(w.path), digest(w.reviewPath)];
      expect(w.run('--review-only').status).toBe(1);
      expect([digest(w.path), digest(w.reviewPath)]).toEqual(before);
    } finally {
      w.cleanup();
    }
  },
);

it('--review-only migrates the earlier layout and removes the old review secret from .env', () => {
  const w = workspace();
  try {
    writeFileSync(
      w.path,
      [
        `DATABASE_URL=${databaseUrl}`,
        `RAI_AUTH_TOKENS='${JSON.stringify([
          { subject, token: serverToken },
          { subject, token: legacyToken },
          { subject: other, token: otherToken },
        ])}'`,
        `RAI_MCP_TOKEN=${serverToken}`,
        `RAI_REVIEW_TOKEN=${legacyToken}`,
        '',
      ].join('\n'),
      { mode: 0o600 },
    );
    const result = w.run('--review-only');
    expect(result.status).toBe(0);
    const text = readFileSync(w.path, 'utf8');
    const server = parseEnv(text);
    const review = parseEnv(readFileSync(w.reviewPath, 'utf8'));
    // The old secret is gone from .env, including its extra auth entry; others are kept.
    expect(text).not.toContain(legacyToken);
    expect(JSON.parse(server.RAI_AUTH_TOKENS as string)).toEqual([
      { subject, token: serverToken },
      { subject: other, token: otherToken },
    ]);
    expect(server.RAI_MCP_TOKEN).toBe(serverToken);
    expect(server.DATABASE_URL).toBe(databaseUrl);
    // A fresh secret exists only in .env.review, with its hash and the subject in .env.
    const fresh = review.RAI_REVIEW_TOKEN as string;
    expect(fresh).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(fresh).not.toBe(legacyToken);
    expect(text).not.toContain(fresh);
    expect(server.RAI_REVIEW_SUBJECT).toBe(subject);
    expect(server.RAI_REVIEW_TOKEN_SHA256).toBe(sha256(fresh));
    expect(result.stdout + result.stderr).not.toContain(fresh);
    expect(result.stdout + result.stderr).not.toContain(legacyToken);
    assertOwnerOnly(w.reviewPath);
    const config = loadConfig({
      DATABASE_URL: databaseUrl,
      ...server,
      ...readReviewEnv(w.reviewPath),
    });
    expect(resolveReviewActor(config)).toEqual({ subject });
    // A second run refuses to rotate and changes nothing.
    const before = [digest(w.path), digest(w.reviewPath)];
    expect(w.run('--review-only').status).toBe(1);
    expect([digest(w.path), digest(w.reviewPath)]).toEqual(before);
  } finally {
    w.cleanup();
  }
});

it('--review-only adds a review credential to a setup that has none', () => {
  const w = workspace();
  try {
    writeFileSync(
      w.path,
      [
        `RAI_AUTH_TOKENS='${JSON.stringify([{ subject, token: serverToken }])}'`,
        `RAI_MCP_TOKEN=${serverToken}`,
        '',
      ].join('\n'),
      { mode: 0o600 },
    );
    expect(w.run('--review-only').status).toBe(0);
    const server = parseEnv(readFileSync(w.path, 'utf8'));
    const fresh = parseEnv(readFileSync(w.reviewPath, 'utf8'))
      .RAI_REVIEW_TOKEN as string;
    expect(server.RAI_REVIEW_SUBJECT).toBe(subject);
    expect(server.RAI_REVIEW_TOKEN_SHA256).toBe(sha256(fresh));
    expect(JSON.parse(server.RAI_AUTH_TOKENS as string)).toHaveLength(1);
  } finally {
    w.cleanup();
  }
});

it('--review-only refuses without a .env, with an existing review token, or with unknown arguments', () => {
  const w = workspace();
  try {
    expect(w.run('--review-only').status).toBe(1);
    expect(w.run('--unknown').status).toBe(1);
    expect(existsSync(w.path)).toBe(false);
    writeFileSync(
      w.path,
      `RAI_AUTH_TOKENS='${JSON.stringify([{ subject, token: serverToken }])}'\nRAI_MCP_TOKEN=${serverToken}\n`,
    );
    writeFileSync(w.reviewPath, 'RAI_REVIEW_TOKEN=keep\n');
    const before = [digest(w.path), digest(w.reviewPath)];
    expect(w.run('--review-only').status).toBe(1);
    expect([digest(w.path), digest(w.reviewPath)]).toEqual(before);
  } finally {
    w.cleanup();
  }
});

it('reads the review file in memory only and tolerates a missing file', () => {
  const w = workspace();
  try {
    expect(readReviewEnv(w.reviewPath)).toEqual({});
    writeFileSync(w.reviewPath, '# comment\nRAI_REVIEW_TOKEN=abc\n');
    expect(readReviewEnv(w.reviewPath)).toEqual({ RAI_REVIEW_TOKEN: 'abc' });
    expect(process.env.RAI_REVIEW_TOKEN).toBeUndefined();
  } finally {
    w.cleanup();
  }
});
