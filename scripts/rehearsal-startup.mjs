import { createHash } from 'node:crypto';

const captureLimit = 16_384;
const startupCodes = new Set([
  'INVALID_CONFIGURATION',
  'REVIEW_CREDENTIAL_NOT_ALLOWED',
  'STARTUP_FAILED',
]);
const spawnCodes = new Set([
  'ENOENT',
  'EACCES',
  'EPERM',
  'EMFILE',
  'ENFILE',
  'ENOMEM',
]);
const signals = new Set([
  'SIGTERM',
  'SIGINT',
  'SIGKILL',
  'SIGABRT',
  'SIGSEGV',
  'SIGILL',
  'SIGBUS',
  'SIGBREAK',
  'SIGHUP',
]);

function outputSummary(stream, capture) {
  let bytes = 0;
  let prefix = Buffer.alloc(0);
  const hash = createHash('sha256');
  stream.on('data', (chunk) => {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    hash.update(buffer);
    if (capture && prefix.length < captureLimit)
      prefix = Buffer.concat([
        prefix,
        buffer.subarray(0, captureLimit - prefix.length),
      ]);
  });
  return () => {
    const codes = new Set();
    if (capture)
      for (const line of prefix.toString('utf8').split(/\r?\n/u)) {
        try {
          const record = JSON.parse(line);
          if (record?.event === 'startup' && startupCodes.has(record.code))
            codes.add(record.code);
        } catch {
          // Unclassified output is never echoed, including parse errors.
        }
      }
    return {
      bytes,
      sha256: hash.copy().digest('hex'),
      complete: stream.readableEnded,
      ...(capture
        ? {
            capturedBytes: prefix.length,
            truncated: bytes > prefix.length,
            startupCodes: [...codes],
          }
        : {}),
    };
  };
}

class RehearsalStartupError extends Error {
  code = 'COMPILED_REST_START_FAILED';
  constructor(diagnostics) {
    super('COMPILED_REST_START_FAILED');
    this.name = 'RehearsalStartupError';
    this.diagnostics = diagnostics;
  }
}

/** Drains output without retaining stdout or more than 16 KiB of stderr. */
export async function waitForRehearsalReady(
  child,
  url,
  {
    fetchReady = fetch,
    now = Date.now,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = {},
) {
  const stdout = outputSummary(child.stdout, false);
  const stderr = outputSummary(child.stderr, true);
  let exited = false;
  let spawnErrorCode = null;
  child.once('exit', () => {
    exited = true;
  });
  child.once('error', (error) => {
    spawnErrorCode = spawnCodes.has(error?.code) ? error.code : 'OTHER';
  });
  const started = now();
  // Keep the existing gate and request/poll deadlines; no retry or extension.
  const deadline = started + 15_000;
  let attempts = 0;
  let lastReadiness = 'not_observed';
  let httpStatus = null;
  const fail = (reason) => {
    throw new RehearsalStartupError({
      reason,
      elapsedMs: Math.max(0, now() - started),
      attempts,
      lastReadiness,
      httpStatus,
      child: {
        exitCode: Number.isInteger(child.exitCode) ? child.exitCode : null,
        signal: signals.has(child.signalCode) ? child.signalCode : null,
        spawnErrorCode,
      },
      stdout: stdout(),
      stderr: stderr(),
    });
  };
  while (true) {
    if (spawnErrorCode) fail('child_spawn_failed');
    if (exited || child.exitCode !== null || child.signalCode !== null)
      fail('child_exited');
    attempts++;
    try {
      const ready = await fetchReady(url, {
        signal: AbortSignal.timeout(1000),
      });
      if (ready.ok) return;
      httpStatus =
        Number.isInteger(ready.status) &&
        ready.status >= 100 &&
        ready.status <= 599
          ? ready.status
          : null;
      lastReadiness = ready.status === 503 ? 'http_unavailable' : 'http_error';
    } catch (error) {
      httpStatus = null;
      lastReadiness =
        error?.cause?.code === 'ECONNREFUSED'
          ? 'connection_refused'
          : error?.name === 'TimeoutError' || error?.name === 'AbortError'
            ? 'request_timeout'
            : 'transport_error';
    }
    if (spawnErrorCode) fail('child_spawn_failed');
    if (exited || child.exitCode !== null || child.signalCode !== null)
      fail('child_exited');
    if (now() > deadline) fail('readiness_deadline');
    await sleep(100);
  }
}

/** Only the locally constructed safe error is serializable at the CLI boundary. */
export function formatRehearsalStartupFailure(error) {
  if (!(error instanceof RehearsalStartupError)) return null;
  return JSON.stringify({
    status: 'failed',
    code: error.code,
    startup: error.diagnostics,
  });
}
