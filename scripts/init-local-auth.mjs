import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  chmodSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { parseEnv } from 'node:util';

const path = resolve('.env');
const reviewPath = resolve('.env.review');
const reviewOnly = process.argv.slice(2).includes('--review-only');
if (process.argv.slice(2).some((arg) => arg !== '--review-only')) {
  process.stderr.write('Usage: legacy:auth:init [--review-only]\n');
  process.exit(1);
}

/** Restrict a credential file to the current user before any secret is written to it. */
function protect(file) {
  if (process.platform === 'win32') {
    // Apply a fresh owner-only DACL atomically; chmod does not control Windows ACLs.
    execFileSync(
      join(
        process.env.SystemRoot ?? 'C:\\Windows',
        'System32/WindowsPowerShell/v1.0/powershell.exe',
      ),
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `
        $ErrorActionPreference = 'Stop'
        $sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
        $acl = [System.Security.AccessControl.FileSecurity]::new()
        $acl.SetOwner($sid)
        $acl.SetAccessRuleProtection($true, $false)
        $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'Allow'))
          [System.IO.File]::SetAccessControl($env:RAI_LOCAL_CREDENTIAL_FILE, $acl)
      `,
      ],
      {
        env: { ...process.env, RAI_LOCAL_CREDENTIAL_FILE: file },
        stdio: 'ignore',
        windowsHide: true,
      },
    );
  } else {
    // mode on writeFileSync does not restrict a file that already exists.
    chmodSync(file, 0o600);
  }
}

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const fail = (message) => {
  process.stderr.write(message + '\n');
  process.exit(1);
};
const credentialNames = [
  'RAI_AUTH_TOKENS',
  'RAI_MCP_TOKEN',
  'RAI_REVIEW_TOKEN',
  'RAI_REVIEW_TOKEN_SHA256',
  'RAI_REVIEW_SUBJECT',
];
// Match the parser used by Node --env-file and the human review CLI, including export,
// whitespace, quotes, multiline values and last-declaration-wins semantics.
const hasCredentials = (text) => {
  const parsed = parseEnv(text);
  return credentialNames.some((name) => Object.hasOwn(parsed, name));
};
// Migration rewrites parsed assignments, rather than trying to remove secrets with a second
// dotenv grammar. Verify every serialized value against the native parser before any file write.
function serializeEnv(env) {
  return Object.entries(env)
    .map(([name, value]) => {
      for (const quote of ['', "'", '"', '`']) {
        const line = name + '=' + quote + value + quote + '\n';
        const parsed = parseEnv(line);
        if (Object.keys(parsed).length === 1 && parsed[name] === value)
          return line;
      }
      fail(
        'Cannot preserve a dotenv value; credential files were not changed.',
      );
    })
    .join('');
}
const reviewHeader =
  '# Human review secret for pnpm legacy:drafts:review only. Never load this file into REST, MCP or\n' +
  '# agent processes, and never commit it. Its SHA-256 and the subject are kept in .env.\n';
const reviewFileHasToken = () =>
  existsSync(reviewPath) &&
  Object.hasOwn(parseEnv(readFileSync(reviewPath, 'utf8')), 'RAI_REVIEW_TOKEN');

function prepareReviewFile() {
  if (!existsSync(reviewPath)) writeFileSync(reviewPath, '', { mode: 0o600 });
  try {
    protect(reviewPath);
  } catch {
    fail(
      'Unable to protect the review credential file; refusing to write secrets.',
    );
  }
}
function writeReviewToken(token) {
  writeFileSync(reviewPath, reviewHeader + 'RAI_REVIEW_TOKEN=' + token + '\n', {
    mode: 0o600,
  });
}

if (reviewOnly) {
  // Add or replace the review credential for an existing setup, including the earlier layout that
  // kept RAI_REVIEW_TOKEN and a second RAI_AUTH_TOKENS entry in .env.
  if (!existsSync(path))
    fail('No .env found; run pnpm legacy:auth:init without --review-only.');
  if (reviewFileHasToken())
    fail(
      'A review token already exists in .env.review; refusing to rotate it.',
    );
  const env = parseEnv(readFileSync(path, 'utf8'));
  const authText = env.RAI_AUTH_TOKENS;
  const mcpToken = env.RAI_MCP_TOKEN;
  let entries;
  try {
    entries = JSON.parse(authText ?? '');
    if (!Array.isArray(entries)) throw new Error();
  } catch {
    fail('RAI_AUTH_TOKENS in .env is missing or not in the expected form.');
  }
  const subject =
    env.RAI_REVIEW_SUBJECT ??
    entries.find((entry) => entry.token === mcpToken)?.subject;
  if (!subject)
    fail(
      'Cannot determine the subject; set RAI_MCP_TOKEN or RAI_REVIEW_SUBJECT.',
    );
  const legacy = env.RAI_REVIEW_TOKEN;
  if (legacy) {
    entries = entries.filter((entry) => entry.token !== legacy);
  }
  env.RAI_AUTH_TOKENS = JSON.stringify(entries);
  delete env.RAI_REVIEW_TOKEN;
  delete env.RAI_REVIEW_TOKEN_SHA256;
  delete env.RAI_REVIEW_SUBJECT;
  const token = randomBytes(32).toString('base64url');
  env.RAI_REVIEW_SUBJECT = subject;
  env.RAI_REVIEW_TOKEN_SHA256 = sha256(token);
  const serverText = serializeEnv(env);
  prepareReviewFile();
  try {
    protect(path);
  } catch {
    fail('Unable to protect .env; refusing to write secrets.');
  }
  writeFileSync(path, serverText, { mode: 0o600 });
  writeReviewToken(token);
  process.stdout.write(
    'Review credential written to .env.review; its SHA-256 and subject stored in .env for subject ' +
      subject +
      '\n',
  );
  process.exit(0);
}

// New setup. Refuse before creating or changing anything, so a refusal never leaves a half-written
// setup.
if (
  (existsSync(path) && hasCredentials(readFileSync(path, 'utf8'))) ||
  (existsSync(reviewPath) && readFileSync(reviewPath, 'utf8').trim() !== '')
)
  fail('Credentials already configured; refusing to rotate them.');

if (!existsSync(path)) copyFileSync('.env.example', path);
prepareReviewFile();
try {
  protect(path);
} catch {
  fail('Unable to protect local credential files; refusing to write secrets.');
}

const subject = randomUUID();
const token = randomBytes(32).toString('base64url');
const reviewToken = randomBytes(32).toString('base64url');
// .env (servers) holds the agent credential plus the review token's SHA-256 and the subject, which
// are not secret and cannot be inverted. The review secret itself exists only in .env.review.
writeFileSync(
  path,
  readFileSync(path, 'utf8') +
    "\nRAI_AUTH_TOKENS='" +
    JSON.stringify([{ subject, token }]) +
    "'\nRAI_MCP_TOKEN=" +
    token +
    '\nRAI_REVIEW_SUBJECT=' +
    subject +
    '\nRAI_REVIEW_TOKEN_SHA256=' +
    sha256(reviewToken) +
    '\n',
  { mode: 0o600 },
);
writeReviewToken(reviewToken);
process.stdout.write(
  'Local credentials stored in ignored .env (server) and .env.review (human review secret) for subject ' +
    subject +
    '\n',
);
