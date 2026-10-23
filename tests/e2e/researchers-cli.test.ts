import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

it('runs the explicit offline researcher CLI with logical budgets and no live fallback', () => {
  const result = spawnSync(
    process.execPath,
    [
      'node_modules/tsx/dist/cli.mjs',
      'src/connectors/openalex/researcher-cli.ts',
      '--offline',
    ],
    { encoding: 'utf8', timeout: 10_000 },
  );
  expect(result.status).toBe(2);
  expect(result.stderr).toBe('');
  const output = JSON.parse(result.stdout) as {
    mode: string;
    status: string;
    investigations: unknown[];
    accounting: { networkRequests: number; attempts: { network: boolean }[] };
  };
  expect(output.mode).toBe('offline');
  expect(output.status).toBe('partial');
  expect(output.investigations).toHaveLength(3);
  expect(output.accounting.networkRequests).toBe(0);
  expect(output.accounting.attempts).toHaveLength(7);
  expect(output.accounting.attempts.every((attempt) => !attempt.network)).toBe(
    true,
  );
});

it.each([
  { args: [] },
  { args: ['--offline', 'unexpected'] },
  { args: ['--live'] },
])('requires an explicit valid CLI mode/profile (%j)', ({ args }) => {
  const result = spawnSync(
    process.execPath,
    [
      'node_modules/tsx/dist/cli.mjs',
      'src/connectors/openalex/researcher-cli.ts',
      ...args,
    ],
    { encoding: 'utf8', timeout: 10_000 },
  );
  expect(result.status).toBe(1);
  expect(result.stdout).toBe('');
  expect(JSON.parse(result.stderr)).toEqual({
    status: 'error',
    code: 'INVALID_INPUT',
  });
});
