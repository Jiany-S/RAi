import { open } from 'node:fs/promises';
import { createSnapshotSourceAccess } from './source-snapshot.js';

const maxSnapshotBytes = 4_000_000;
/** Host CLI selection only. No model tool accepts this filesystem capability. */
export async function loadSourceSnapshot(path: string) {
  if (!path || path.length > 4096 || /[\u0000-\u001f]/u.test(path))
    throw new Error('INVALID_SOURCE_SNAPSHOT_FILE');
  const handle = await open(path, 'r').catch(() => {
    throw new Error('INVALID_SOURCE_SNAPSHOT_FILE');
  });
  try {
    const initial = await handle.stat();
    if (!initial.isFile() || initial.size > maxSnapshotBytes)
      throw new Error('INVALID_SOURCE_SNAPSHOT_FILE');
    const buffer = Buffer.alloc(maxSnapshotBytes + 1);
    let count = 0;
    while (count < buffer.length) {
      const read = await handle.read(
        buffer,
        count,
        buffer.length - count,
        count,
      );
      if (!read.bytesRead) break;
      count += read.bytesRead;
    }
    const final = await handle.stat();
    if (
      count > maxSnapshotBytes ||
      final.size !== count ||
      initial.size !== final.size ||
      initial.mtimeMs !== final.mtimeMs
    )
      throw new Error('INVALID_SOURCE_SNAPSHOT_FILE');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(
      buffer.subarray(0, count),
    );
    return createSnapshotSourceAccess(JSON.parse(text) as unknown);
  } catch {
    // Never propagate paths, decoder excerpts or raw source/metadata in errors.
    throw new Error('INVALID_SOURCE_SNAPSHOT_FILE');
  } finally {
    await handle.close();
  }
}
