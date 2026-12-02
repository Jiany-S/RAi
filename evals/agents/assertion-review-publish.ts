import { link, lstat, readFile, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { isAbsolute, join } from 'node:path';
import { assertionFileProxyVersion } from './assertion-review-file-proxy.js';

export const assertionPublisherVersion = 'assertion-response-publisher@1';
/**
 * Wrap the operator's exact action text using JSON serialization, never shell objects.
 * Deliberately do not validate/repair action JSON: invalid first actions must reach capture.
 * The caller selects this private relay directory. No inference or cost claim is made.
 */
export async function publishAssertionResponse(options: {
  directory: string;
  sequence: number;
  text: string;
  servedModel: string;
  servedRevision?: string | null;
  maxResponseBytes?: number;
}): Promise<void> {
  const limit = options.maxResponseBytes ?? 256_000;
  if (
    !isAbsolute(options.directory) ||
    !Number.isInteger(options.sequence) ||
    options.sequence < 1 ||
    options.sequence > 80 ||
    !Number.isSafeInteger(limit) ||
    limit < 100 ||
    limit > 2_000_000 ||
    typeof options.text !== 'string' ||
    !/^[A-Za-z0-9@._:/-]{1,200}$/u.test(options.servedModel) ||
    (options.servedRevision !== undefined &&
      options.servedRevision !== null &&
      !/^[A-Za-z0-9@._:/-]{1,200}$/u.test(options.servedRevision))
  )
    throw new Error('ASSERTION_PUBLISH_OPTIONS_INVALID');
  const id = String(options.sequence).padStart(4, '0');
  const requestPath = join(options.directory, `request-${id}.json`);
  try {
    const directory = await lstat(options.directory),
      stat = await lstat(requestPath);
    if (
      !directory.isDirectory() ||
      directory.isSymbolicLink() ||
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.size > 2_000_000
    )
      throw new Error();
    const request: unknown = JSON.parse(await readFile(requestPath, 'utf8'));
    if (
      request === null ||
      typeof request !== 'object' ||
      !('version' in request) ||
      request.version !== assertionFileProxyVersion ||
      !('sequence' in request) ||
      request.sequence !== options.sequence ||
      !('request' in request) ||
      request.request === null ||
      typeof request.request !== 'object'
    )
      throw new Error();
  } catch {
    throw new Error('ASSERTION_PUBLISH_REQUEST_UNAVAILABLE');
  }
  const envelope =
    JSON.stringify({
      status: 'completed',
      text: options.text,
      servedModel: options.servedModel,
      servedRevision: options.servedRevision ?? null,
      usage: null,
      usd: null,
    }) + '\n';
  if (Buffer.byteLength(envelope, 'utf8') > limit)
    throw new Error('ASSERTION_PUBLISH_RESPONSE_LIMIT');
  const temporary = join(
    options.directory,
    `.response-${id}-${randomUUID()}.pending`,
  );
  await writeFile(temporary, envelope, { flag: 'wx', mode: 0o600 });
  try {
    // Hard-link publication is atomic and exclusive; rename could replace a first response.
    await link(temporary, join(options.directory, `response-${id}.json`));
  } catch {
    throw new Error('ASSERTION_PUBLISH_RESPONSE_EXISTS_OR_UNAVAILABLE');
  } finally {
    await unlink(temporary);
  }
}
