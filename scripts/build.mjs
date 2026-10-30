import { spawnSync } from 'node:child_process';
const check = process.argv.includes('--check');
for (const args of [
  [
    'node_modules/typescript/bin/tsc',
    ...(check ? ['--noEmit'] : ['-p', 'tsconfig.build.json']),
  ],
  ['scripts/build-workspace.mjs', ...(check ? ['--check'] : [])],
]) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (result.error || result.status !== 0) process.exit(result.status ?? 1);
}
