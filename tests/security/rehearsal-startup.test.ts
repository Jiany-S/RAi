import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';
import { expect, it, vi } from 'vitest';

const { waitForRehearsalReady, formatRehearsalStartupFailure } = await import(
  new URL('../../scripts/rehearsal-startup.mjs', import.meta.url).href
);

class FixtureChild extends EventEmitter {
  stdout = new PassThrough();
  stderr = new PassThrough();
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  exit(code: number | null, signal: NodeJS.Signals | null = null) {
    this.exitCode = code;
    this.signalCode = signal;
    this.emit('exit', code, signal);
  }
}

function fixtureClock() {
  let time = 0;
  return {
    now: () => time,
    sleep: async (ms: number) => {
      time += ms;
    },
  };
}

async function failure(result: Promise<unknown>) {
  try {
    await result;
  } catch (error) {
    const serialized = formatRehearsalStartupFailure(error);
    expect(serialized).not.toBeNull();
    return JSON.parse(serialized);
  }
  throw new Error('EXPECTED_STARTUP_FAILURE');
}

const refused = () =>
  Promise.reject(
    new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }),
  );

it('reports an early child exit without spending the readiness deadline', async () => {
  const child = new FixtureChild();
  const clock = fixtureClock();
  const result = await failure(
    waitForRehearsalReady(child, 'http://127.0.0.1:1/ready', {
      ...clock,
      fetchReady: async () => {
        child.exit(1);
        return refused();
      },
    }),
  );
  expect(result.code).toBe('COMPILED_REST_START_FAILED');
  expect(result.startup).toMatchObject({
    reason: 'child_exited',
    elapsedMs: 0,
    attempts: 1,
    lastReadiness: 'connection_refused',
    child: { exitCode: 1, signal: null, spawnErrorCode: null },
  });
});

it('retains the fifteen-second readiness gate for an unresponsive live child', async () => {
  const child = new FixtureChild();
  const clock = fixtureClock();
  const result = await failure(
    waitForRehearsalReady(child, 'http://127.0.0.1:1/ready', {
      ...clock,
      fetchReady: refused,
    }),
  );
  expect(result.startup).toMatchObject({
    reason: 'readiness_deadline',
    elapsedMs: 15_100,
    lastReadiness: 'connection_refused',
    child: { exitCode: null, signal: null, spawnErrorCode: null },
  });
  expect(clock.now()).toBe(15_100);
});

it('allows successful readiness without writing diagnostics', async () => {
  const child = new FixtureChild();
  const write = vi.spyOn(process.stderr, 'write');
  let calls = 0;
  try {
    await expect(
      waitForRehearsalReady(child, 'http://127.0.0.1:1/ready', {
        ...fixtureClock(),
        fetchReady: async (_url: string, options: { signal: AbortSignal }) => {
          expect(options.signal).toBeInstanceOf(AbortSignal);
          child.stdout.write('synthetic private child output');
          if (++calls === 1) return refused();
          return new Response(null, { status: 200 });
        },
      }),
    ).resolves.toBeUndefined();
    expect(calls).toBe(2);
    expect(write).not.toHaveBeenCalled();
  } finally {
    write.mockRestore();
  }
});

it.each([
  [
    'http_unavailable',
    () => Promise.resolve(new Response(null, { status: 503 })),
    503,
  ],
  [
    'http_error',
    () => Promise.resolve(new Response(null, { status: 404 })),
    404,
  ],
  [
    'request_timeout',
    () => Promise.reject(new DOMException('private detail', 'TimeoutError')),
    null,
  ],
  [
    'transport_error',
    () => Promise.reject(new Error('private provider detail')),
    null,
  ],
] as const)(
  'classifies %s without printing the response or transport error',
  async (kind, fetchReady, status) => {
    const result = await failure(
      waitForRehearsalReady(new FixtureChild(), 'http://127.0.0.1:1/ready', {
        ...fixtureClock(),
        fetchReady,
      }),
    );
    expect(result.startup.lastReadiness).toBe(kind);
    expect(result.startup.httpStatus).toBe(status);
    expect(JSON.stringify(result)).not.toContain('private');
  },
);

it('reports a failed spawn and a signaled exit with safe static metadata', async () => {
  const spawned = new FixtureChild();
  const result = await failure(
    waitForRehearsalReady(spawned, 'http://127.0.0.1:1/ready', {
      ...fixtureClock(),
      fetchReady: async () => {
        spawned.emit(
          'error',
          Object.assign(new Error('private executable path'), {
            code: 'ENOENT',
          }),
        );
        return refused();
      },
    }),
  );
  expect(result.startup).toMatchObject({
    reason: 'child_spawn_failed',
    child: { spawnErrorCode: 'ENOENT' },
  });
  const signaled = new FixtureChild();
  signaled.exit(null, 'SIGTERM');
  const signaledResult = await failure(
    waitForRehearsalReady(signaled, 'http://127.0.0.1:1/ready', fixtureClock()),
  );
  expect(signaledResult.startup).toMatchObject({
    reason: 'child_exited',
    attempts: 0,
    child: { exitCode: null, signal: 'SIGTERM' },
  });
  expect(JSON.stringify(result)).not.toContain('private');
});

it('bounds stderr capture and suppresses secrets in every child output/error field', async () => {
  const child = new FixtureChild();
  const secret = 'SYNTHETIC_PRIVATE_TOKEN';
  const database = 'postgresql://synthetic:PRIVATE_PASSWORD@127.0.0.1/private';
  const stdout = `${secret}\n${database}\n`;
  const stderr = [
    JSON.stringify({
      event: 'startup',
      code: 'INVALID_CONFIGURATION',
      fields: [secret],
      message: database,
    }),
    JSON.stringify({ event: 'startup', code: secret, stack: database }),
    JSON.stringify({ event: secret, code: 'STARTUP_FAILED' }),
    'x'.repeat(100_000),
    JSON.stringify({ event: 'startup', code: 'STARTUP_FAILED' }),
  ].join('\n');
  const result = await failure(
    waitForRehearsalReady(child, database, {
      ...fixtureClock(),
      fetchReady: async () => {
        child.stdout.write(stdout);
        // Chunk boundaries must not make a partial private record printable.
        child.stderr.write(stderr.slice(0, 31));
        child.stderr.write(stderr.slice(31));
        child.exit(1);
        throw new Error(`${secret} ${database}`);
      },
    }),
  );
  expect(result.startup.stderr).toEqual({
    bytes: Buffer.byteLength(stderr),
    sha256: createHash('sha256').update(stderr).digest('hex'),
    complete: false,
    capturedBytes: 16_384,
    truncated: true,
    startupCodes: ['INVALID_CONFIGURATION'],
  });
  expect(result.startup.stdout).toEqual({
    bytes: Buffer.byteLength(stdout),
    sha256: createHash('sha256').update(stdout).digest('hex'),
    complete: false,
  });
  const printed = JSON.stringify(result);
  for (const value of [
    secret,
    database,
    'PRIVATE_PASSWORD',
    'fields',
    'message',
    'stack',
    'xxxxx',
  ])
    expect(printed).not.toContain(value);
});

it('never formats an arbitrary thrown error or a lookalike diagnostic object', () => {
  expect(
    formatRehearsalStartupFailure(new Error('SYNTHETIC_PRIVATE_TOKEN')),
  ).toBeNull();
  expect(
    formatRehearsalStartupFailure({
      code: 'COMPILED_REST_START_FAILED',
      diagnostics: { secret: 'PRIVATE' },
    }),
  ).toBeNull();
});

it('observes a real exited process through pipes without exposing its startup details', async () => {
  const child = spawn(
    process.execPath,
    [
      '-e',
      [
        `process.stdout.write('SYNTHETIC_PRIVATE_STDOUT');`,
        `process.stderr.write(JSON.stringify({event:'startup',code:'INVALID_CONFIGURATION',fields:['SYNTHETIC_PRIVATE_FIELD'],message:'SYNTHETIC_PRIVATE_STDERR'})+String.fromCharCode(10));`,
        'process.exitCode=1;',
      ].join('\n'),
    ],
    {
      env: {},
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  const closed = once(child, 'close');
  try {
    const result = await failure(
      waitForRehearsalReady(child, 'http://127.0.0.1:1/ready', {
        fetchReady: refused,
      }),
    );
    await closed;
    expect(result.startup).toMatchObject({
      reason: 'child_exited',
      child: { exitCode: 1, signal: null },
      stderr: { startupCodes: ['INVALID_CONFIGURATION'] },
    });
    expect(result.startup.stdout.bytes).toBeGreaterThan(0);
    expect(JSON.stringify(result)).not.toContain('SYNTHETIC_PRIVATE_');
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
  }
});
