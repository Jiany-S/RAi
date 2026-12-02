import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';

export interface OpenAlexBudget {
  reserve(
    day: string,
    units: number,
    limit: number,
    signal: AbortSignal,
  ): Promise<{ allowed: boolean; spent: number }>;
}
const stateSchema = z.strictObject({
  schemaVersion: z.literal(1),
  day: z.iso.date(),
  spent: z.number().int().nonnegative().max(1000000),
});
function checked(day: string, units: number, limit: number) {
  if (
    !z.iso.date().safeParse(day).success ||
    ![units, limit].every(
      (v) => Number.isSafeInteger(v) && v >= 0 && v <= 1000000,
    )
  )
    throw new Error('INVALID_OPENALEX_BUDGET');
}
export function createMemoryOpenAlexBudget(): OpenAlexBudget {
  let day = '',
    spent = 0;
  return {
    async reserve(current, units, limit, signal) {
      checked(current, units, limit);
      signal.throwIfAborted();
      if (day > current) throw new Error('OPENALEX_CLOCK_REVERSED');
      if (day !== current) {
        day = current;
        spent = 0;
      }
      const allowed = spent + units <= limit;
      if (allowed) spent += units;
      return { allowed, spent };
    },
  };
}
/** Shared credential-local reservations survive restarts; never stores an API key. */
export function createDiskOpenAlexBudget(
  directory: string,
  credential: string,
  lockTimeoutMs = 2000,
): OpenAlexBudget {
  if (
    !directory.trim() ||
    !Number.isInteger(lockTimeoutMs) ||
    lockTimeoutMs < 1 ||
    lockTimeoutMs > 5000
  )
    throw new Error('INVALID_OPENALEX_LOCK_TIMEOUT');
  const root = resolve(directory),
    identity = createHash('sha256').update(credential).digest('hex');
  const file = join(root, identity + '.json'),
    lock = join(root, identity + '.lock');
  return {
    async reserve(day, units, limit, signal) {
      checked(day, units, limit);
      let owned = false,
        temp: string | undefined;
      try {
        await mkdir(root, { recursive: true, mode: 0o700 });
        const directoryStat = await lstat(root);
        if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink())
          throw new Error('OPENALEX_BUDGET_UNAVAILABLE');
        const deadline = Date.now() + lockTimeoutMs;
        for (;;) {
          signal.throwIfAborted();
          try {
            const handle = await open(lock, 'wx', 0o600);
            owned = true;
            await handle.close();
            break;
          } catch (error) {
            if (
              (error as NodeJS.ErrnoException).code !== 'EEXIST' ||
              Date.now() >= deadline
            )
              throw new Error('OPENALEX_BUDGET_UNAVAILABLE');
            await sleep(
              Math.min(25, Math.max(1, deadline - Date.now())),
              undefined,
              { signal },
            );
          }
        }
        signal.throwIfAborted();
        let spent = 0;
        try {
          const stat = await lstat(file);
          if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 4096)
            throw new Error('OPENALEX_BUDGET_UNAVAILABLE');
          const state = stateSchema.parse(
            JSON.parse(await readFile(file, 'utf8')),
          );
          if (state.day > day) throw new Error('OPENALEX_CLOCK_REVERSED');
          if (state.day === day) spent = state.spent;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        if (spent + units > limit) return { allowed: false, spent };
        spent += units;
        temp = join(root, identity + '.' + randomUUID() + '.tmp');
        const handle = await open(temp, 'wx', 0o600);
        try {
          await handle.writeFile(
            JSON.stringify({ schemaVersion: 1, day, spent }) + '\n',
          );
          await handle.sync();
        } finally {
          await handle.close();
        }
        signal.throwIfAborted();
        await rename(temp, file);
        temp = undefined;
        return { allowed: true, spent };
      } catch {
        throw new Error('OPENALEX_BUDGET_UNAVAILABLE');
      } finally {
        if (temp) await unlink(temp).catch(() => {});
        if (owned) await unlink(lock).catch(() => {});
      }
    },
  };
}
