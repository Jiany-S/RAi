import { createHash } from 'node:crypto';

/** Matches the content hash `src/platform.ts` recomputes for draft text (UTF-8 SHA-256, lowercase hex). */
export function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}
