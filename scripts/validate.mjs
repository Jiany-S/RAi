import { spawnSync } from 'node:child_process';

// Invoke pnpm through its JS entry point so Windows .cmd shell handling is unnecessary.
const pnpmPath = process.env.npm_execpath;
if (!pnpmPath || !pnpmPath.includes('pnpm')) {
  throw new Error('Run this script with pnpm verify');
}
for (const command of [
  'typecheck',
  'lint',
  'format:check',
  'test',
  'test:integration',
  'eval:smoke',
  'build',
]) {
  const result = spawnSync(process.execPath, [pnpmPath, command], {
    stdio: 'inherit',
  });
  if (result.error || result.status !== 0) process.exit(result.status ?? 1);
}
