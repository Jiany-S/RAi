import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import type { AssertionExperimentModel } from './assertion-review-experiment.js';
import { assertionDigest } from './assertion-review-preflight.js';

export const assertionFileProxyVersion = 'assertion-review-file-proxy@1';
const missing = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT';

/**
 * A deliberate local relay to a separately assigned model operator. This never
 * launches an operator, backend process, model, API or browser. Publish each
 * response atomically at response-NNNN.json; the first observed bytes are final.
 * Raw response bytes are preserved before decoding, including invalid JSON.
 */
export async function createAssertionFileProxy(options: {
  directory: string;
  maxResponseBytes?: number;
  pollMs?: number;
}): Promise<AssertionExperimentModel> {
  const maxResponseBytes = options.maxResponseBytes ?? 256_000;
  const pollMs = options.pollMs ?? 100;
  if (
    !isAbsolute(options.directory) ||
    !Number.isSafeInteger(maxResponseBytes) ||
    maxResponseBytes < 100 ||
    maxResponseBytes > 2_000_000 ||
    !Number.isSafeInteger(pollMs) ||
    pollMs < 10 ||
    pollMs > 250
  )
    throw new Error('ASSERTION_PROXY_OPTIONS_INVALID');
  await mkdir(options.directory, { recursive: false, mode: 0o700 });
  let sequence = 0;
  let active = false;
  return {
    async complete(input) {
      if (active || sequence >= 80)
        throw new Error('ASSERTION_PROXY_STATE_INVALID');
      active = true;
      const id = String(++sequence).padStart(4, '0');
      const requestPath = join(options.directory, `request-${id}.json`);
      const responsePath = join(options.directory, `response-${id}.json`);
      const capturePath = join(options.directory, `first-response-${id}.bin`);
      try {
        input.signal.throwIfAborted();
        const { signal, ...request } = input;
        await writeFile(
          requestPath,
          JSON.stringify(
            { version: assertionFileProxyVersion, sequence, request },
            null,
            2,
          ) + '\n',
          { flag: 'wx', mode: 0o600 },
        );
        while (true) {
          signal.throwIfAborted();
          let stats;
          try {
            stats = await lstat(responsePath);
          } catch (error) {
            if (!missing(error))
              throw new Error('ASSERTION_PROXY_RESPONSE_UNAVAILABLE');
            await pause(pollMs, undefined, { signal });
            continue;
          }
          if (!stats.isFile() || stats.isSymbolicLink())
            throw new Error('ASSERTION_PROXY_RESPONSE_INVALID');
          if (stats.size > maxResponseBytes) {
            await writeFile(
              join(options.directory, `failure-${id}.json`),
              JSON.stringify({
                code: 'ASSERTION_PROXY_RESPONSE_LIMIT',
                bytes: stats.size,
                actualUsd: null,
              }) + '\n',
              { flag: 'wx', mode: 0o600 },
            );
            throw new Error('ASSERTION_PROXY_RESPONSE_LIMIT');
          }
          const bytes = await readFile(responsePath);
          await writeFile(capturePath, bytes, { flag: 'wx', mode: 0o600 });
          await writeFile(
            join(options.directory, `first-response-${id}.metadata.json`),
            JSON.stringify({
              bytes: bytes.length,
              sha256: assertionDigest(bytes),
              actualUsd: null,
              usage: null,
            }) + '\n',
            { flag: 'wx', mode: 0o600 },
          );
          if (bytes.length > maxResponseBytes)
            throw new Error('ASSERTION_PROXY_RESPONSE_LIMIT');
          try {
            // The experiment controller performs schema/action validation AFTER
            // preserving this exact decoded first response as its private event.
            return JSON.parse(
              new TextDecoder('utf-8', { fatal: true }).decode(bytes),
            ) as Awaited<ReturnType<AssertionExperimentModel['complete']>>;
          } catch {
            throw new Error('ASSERTION_PROXY_RESPONSE_SCHEMA_INVALID');
          }
        }
      } finally {
        active = false;
      }
    },
  };
}
