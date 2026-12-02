import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import type { ResolverResult } from '../connectors/resolver.js';
import {
  canonicalQuery,
  indexNames,
  resolverResultSchema,
} from './resolution-contracts.js';
import type { ResolutionCache } from './resolution-contracts.js';

const envelopeSchema = z.strictObject({
  schemaVersion: z.literal('reference-resolution-cache@1'),
  namespace: z.string().regex(/^[a-z0-9._-]{1,100}$/),
  index: z.enum(indexNames),
  queryHash: z.string().regex(/^[a-f0-9]{64}$/),
  retrievedAt: z.iso.datetime({ offset: true }),
  result: resolverResultSchema,
});
const bytesLimit = 4_194_304;
export class ResolutionCacheError extends Error {
  constructor(readonly code: 'invalid-cache' | 'cache-io') {
    super(
      code === 'invalid-cache'
        ? 'INVALID_REFERENCE_CACHE'
        : 'REFERENCE_CACHE_IO',
    );
  }
}
/** Keyed by index/query; atomically stores all outcomes, including outages. No TTL or silent refresh. */
export function createDiskResolutionCache(
  directory: string,
  namespace = 'public-indexes-v1',
): ResolutionCache {
  if (!/^[a-z0-9._-]{1,100}$/.test(namespace))
    throw new ResolutionCacheError('invalid-cache');
  const root = resolve(directory);
  async function indexDirectory(index: (typeof indexNames)[number]) {
    if (!indexNames.includes(index))
      throw new ResolutionCacheError('invalid-cache');
    await mkdir(root, { recursive: true, mode: 0o700 });
    if (
      !(await lstat(root)).isDirectory() ||
      (await lstat(root)).isSymbolicLink()
    )
      throw new ResolutionCacheError('invalid-cache');
    const folder = join(root, index);
    await mkdir(folder, { mode: 0o700 }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error;
      },
    );
    const stat = await lstat(folder);
    if (!stat.isDirectory() || stat.isSymbolicLink())
      throw new ResolutionCacheError('invalid-cache');
    return folder;
  }
  const hash = (query: Parameters<ResolutionCache['read']>[1]) =>
    createHash('sha256')
      .update(
        'reference-resolution-query@1\n' +
          namespace +
          '\n' +
          canonicalQuery(query),
      )
      .digest('hex');
  return {
    async read(index, query) {
      try {
        const folder = await indexDirectory(index),
          queryHash = hash(query),
          path = join(folder, queryHash + '.json');
        let stat;
        try {
          stat = await lstat(path);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT')
            return undefined;
          throw error;
        }
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > bytesLimit)
          throw new ResolutionCacheError('invalid-cache');
        const file = await open(path, 'r');
        let raw: string;
        try {
          const buffer = Buffer.alloc(stat.size + 1);
          let size = 0;
          while (size < buffer.length) {
            const chunk = await file.read(buffer, size, buffer.length - size);
            if (!chunk.bytesRead) break;
            size += chunk.bytesRead;
          }
          if (size > stat.size || size > bytesLimit)
            throw new ResolutionCacheError('invalid-cache');
          raw = new TextDecoder('utf-8', { fatal: true }).decode(
            buffer.subarray(0, size),
          );
        } finally {
          await file.close();
        }
        let json: unknown;
        try {
          json = JSON.parse(raw);
        } catch {
          throw new ResolutionCacheError('invalid-cache');
        }
        const entry = envelopeSchema.safeParse(json);
        if (
          !entry.success ||
          entry.data.index !== index ||
          entry.data.namespace !== namespace ||
          entry.data.queryHash !== queryHash
        )
          throw new ResolutionCacheError('invalid-cache');
        return {
          retrievedAt: entry.data.retrievedAt,
          result: entry.data.result as ResolverResult,
        };
      } catch (error) {
        if (error instanceof ResolutionCacheError) throw error;
        throw new ResolutionCacheError('cache-io');
      }
    },
    async write(index, query, observation) {
      let temp: string | undefined;
      try {
        const folder = await indexDirectory(index),
          queryHash = hash(query);
        const value = envelopeSchema.safeParse({
          schemaVersion: 'reference-resolution-cache@1',
          namespace,
          index,
          queryHash,
          ...observation,
        });
        if (!value.success) throw new ResolutionCacheError('invalid-cache');
        const bytes = Buffer.from(JSON.stringify(value.data) + '\n');
        if (bytes.length > bytesLimit)
          throw new ResolutionCacheError('invalid-cache');
        temp = join(folder, queryHash + '.' + randomUUID() + '.tmp');
        const file = await open(temp, 'wx', 0o600);
        try {
          await file.writeFile(bytes);
          await file.sync();
        } finally {
          await file.close();
        }
        await rename(temp, join(folder, queryHash + '.json'));
        temp = undefined;
      } catch (error) {
        if (error instanceof ResolutionCacheError) throw error;
        throw new ResolutionCacheError('cache-io');
      } finally {
        if (temp) await unlink(temp).catch(() => {});
      }
    },
  };
}
