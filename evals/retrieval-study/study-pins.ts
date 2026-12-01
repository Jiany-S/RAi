import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { z } from 'zod';
import { decode, receipt } from './capture.js';

export const digest = z.string().regex(/^[a-f0-9]{64}$/u);
export const safePath = z
  .string()
  .refine((value) =>
    value
      .split('/')
      .every(
        (part) =>
          /^[a-z0-9._-]+$/iu.test(part) &&
          part !== '.' &&
          part !== '..' &&
          !/^\.env(?:\.|$)/iu.test(part),
      ),
  );
export const name = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/iu);
export const pinSchema = z.object({
  path: safePath,
  bytes: z.int().nonnegative(),
  sha256: digest,
});
export type Pin = z.infer<typeof pinSchema>;

export async function safeFile(root: string, selected: string) {
  const path = safePath.parse(selected);
  const canonicalRoot = await realpath(root);
  const file = await realpath(join(canonicalRoot, path));
  const inside = relative(canonicalRoot, file);
  if (
    !inside ||
    inside === '..' ||
    inside.startsWith('../') ||
    inside.startsWith('..\\') ||
    isAbsolute(inside)
  ) {
    throw new Error('FILE_OUTSIDE_ROOT');
  }
  return file;
}

export function lf(bytes: Buffer) {
  return decode(bytes).replace(/\r\n?/gu, '\n');
}

export async function readStudyJson(
  root: string,
  file: string,
): Promise<unknown> {
  return JSON.parse(decode(await readFile(await safeFile(root, file))));
}

/** Exact assets, including evaluator files, are streamed only into the digest. */
export async function pinExact(root: string, path: string): Promise<Pin> {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(await safeFile(root, path))) {
    bytes += chunk.length;
    hash.update(chunk);
  }
  return { path, bytes, sha256: hash.digest('hex') };
}

export async function pinLf(root: string, path: string): Promise<Pin> {
  const text = lf(await readFile(await safeFile(root, path)));
  return { path, ...receipt(Buffer.from(text)) };
}

export function jsonHash(value: unknown) {
  return receipt(Buffer.from(JSON.stringify(value))).sha256;
}

export function pinMatches(left: Pin, right: Pin) {
  return left.bytes === right.bytes && left.sha256 === right.sha256;
}
