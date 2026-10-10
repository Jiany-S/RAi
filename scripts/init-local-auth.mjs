import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { resolve } from 'node:path';

const path = resolve('.env');
if (!existsSync(path)) copyFileSync('.env.example', path);
const current = readFileSync(path, 'utf8');
if (/^RAI_(AUTH_TOKENS|MCP_TOKEN)[ \t]*=/m.test(current)) {
  process.stderr.write(
    'Credentials already configured; refusing to rotate them.\n',
  );
  process.exitCode = 1;
} else {
  const subject = randomUUID();
  const token = randomBytes(32).toString('base64url');
  writeFileSync(
    path,
    current +
      "\nRAI_AUTH_TOKENS='" +
      JSON.stringify([{ subject, token }]) +
      "'\nRAI_MCP_TOKEN=" +
      token +
      '\n',
    { mode: 0o600 },
  );
  process.stdout.write(
    'Local credentials stored in ignored .env for subject ' + subject + '\n',
  );
}
