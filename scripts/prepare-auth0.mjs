import { randomBytes } from 'node:crypto';
import {
  existsSync,
  readFileSync,
  writeFileSync,
  openSync,
  closeSync,
  rmSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs, parseEnv } from 'node:util';
import { spawnSync } from 'node:child_process';

// Run locally: reads configuration only inside this process; never prints secret values.
const { values } = parseArgs({
  options: { domain: { type: 'string' }, 'client-id': { type: 'string' } },
});
if (
  !values.domain ||
  !/^[-a-zA-Z0-9.]+$/.test(values.domain) ||
  !values['client-id'] ||
  !/^[-a-zA-Z0-9]+$/.test(values['client-id'])
)
  throw Error('Provide --domain and --client-id (public identifiers only).');
const file = resolve('.env.auth');
if (existsSync(file))
  throw Error(
    '.env.auth already exists; edit it locally. Existing configuration was preserved.',
  );
const local = existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {};
let created = false;
try {
  closeSync(openSync(file, 'wx', 0o600));
  created = true;
  if (process.platform === 'win32') {
    const result = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '$ErrorActionPreference="Stop"; $sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User; $acl=[System.Security.AccessControl.FileSecurity]::new(); $acl.SetOwner($sid); $acl.SetAccessRuleProtection($true,$false); $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($sid,"FullControl","Allow")); [System.IO.File]::SetAccessControl($env:RAI_AUTH_CONFIG_PATH,$acl)',
      ],
      {
        env: { ...process.env, RAI_AUTH_CONFIG_PATH: file },
        stdio: 'pipe',
        windowsHide: true,
        timeout: 30_000,
      },
    );
    if (result.status !== 0)
      throw Error('Unable to restrict .env.auth permissions.');
  }
  const quote = (value) => JSON.stringify(value);
  const lines = [
    '# Private local Auth0 setup. Ignored by Git. Do not paste this file into chat.',
    'NODE_ENV=development',
    'RAI_DEPLOYMENT=local',
    'RAI_AUTH_MODE=oidc',
    'HOST=127.0.0.1',
    'PORT=3000',
    'APP_BASE_URL=http://localhost:3000',
    `AUTH0_DOMAIN=${values.domain}`,
    `AUTH0_CLIENT_ID=${values['client-id']}`,
    'AUTH0_CLIENT_SECRET=REPLACE_IN_LOCAL_EDITOR',
    `AUTH0_SECRET=${randomBytes(32).toString('hex')}`,
    `DATABASE_URL=${quote(local.DATABASE_URL ?? 'postgresql://rai:REPLACE_LOCAL_DB_PASSWORD@localhost:5432/rai')}`,
  ];
  writeFileSync(file, lines.join('\n') + '\n', { mode: 0o600 });
  process.stdout.write(
    'Prepared owner-only .env.auth. Add the Auth0 client secret in your local editor, then run pnpm db:migrate:auth and pnpm dev:auth. No secret values were printed.\n',
  );
} catch (error) {
  if (created) rmSync(file);
  throw error;
}
