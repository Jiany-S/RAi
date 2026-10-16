import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  chmodSync,
} from 'node:fs';
import { resolve, join } from 'node:path';

const path = resolve('.env');
if (!existsSync(path)) copyFileSync('.env.example', path);
try {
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
        env: { ...process.env, RAI_LOCAL_CREDENTIAL_FILE: path },
        stdio: 'ignore',
        windowsHide: true,
      },
    );
  } else {
    // mode on writeFileSync does not restrict a file that already exists.
    chmodSync(path, 0o600);
  }
} catch {
  process.stderr.write(
    'Unable to protect local credential file; refusing to write secrets.\n',
  );
  process.exit(1);
}
const current = readFileSync(path, 'utf8');
if (/^RAI_(AUTH_TOKENS|MCP_TOKEN|REVIEW_TOKEN)[ \t]*=/m.test(current)) {
  process.stderr.write(
    'Credentials already configured; refusing to rotate them.\n',
  );
  process.exitCode = 1;
} else {
  const subject = randomUUID();
  const token = randomBytes(32).toString('base64url');
  // A second credential for the same subject, used only by the interactive review command.
  const reviewToken = randomBytes(32).toString('base64url');
  writeFileSync(
    path,
    current +
      "\nRAI_AUTH_TOKENS='" +
      JSON.stringify([
        { subject, token },
        { subject, token: reviewToken },
      ]) +
      "'\nRAI_MCP_TOKEN=" +
      token +
      '\nRAI_REVIEW_TOKEN=' +
      reviewToken +
      '\n',
    { mode: 0o600 },
  );
  process.stdout.write(
    'Local credentials stored in ignored .env for subject ' + subject + '\n',
  );
}
