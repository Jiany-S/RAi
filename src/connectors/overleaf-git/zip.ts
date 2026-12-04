import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { fromBuffer } from 'yauzl';
import type { Entry, ZipFile } from 'yauzl';
import {
  OVERLEAF_LIMITS,
  OverleafFailure,
  observedFile,
  permittedText,
  safeArchivePath,
} from './policy.js';
import type { ObservedFile, OverleafObservation } from './policy.js';

/** Manual archive ingestion is independent of Overleaf connection credentials.
 * The caller owns upload authorization and durable storage/revocation checks.
 * No archive entry is ever written to disk or executed.
 */
export async function readManualProjectZip(
  input: Uint8Array,
  options: { signal?: AbortSignal } = {},
): Promise<OverleafObservation> {
  if (input.byteLength > OVERLEAF_LIMITS.archiveBytes)
    throw new OverleafFailure('limit_exceeded');
  const signal = AbortSignal.any([
    AbortSignal.timeout(OVERLEAF_LIMITS.deadlineMs),
    ...(options.signal ? [options.signal] : []),
  ]);
  if (signal.aborted) throw new OverleafFailure('cancelled');
  const archive = Buffer.from(input);
  const digest = createHash('sha256').update(archive).digest('hex');
  const files = await new Promise<ObservedFile[]>((resolve, reject) => {
    let zip: ZipFile | undefined;
    let finished = false;
    let count = 0;
    let expanded = 0;
    let selectedBytes = 0;
    const seen = new Set<string>();
    const result: ObservedFile[] = [];
    const finish = (error?: OverleafFailure) => {
      if (finished) return;
      finished = true;
      signal.removeEventListener('abort', abort);
      zip?.close();
      if (error) reject(error);
      else resolve(result);
    };
    const abort = () => finish(new OverleafFailure('cancelled'));
    signal.addEventListener('abort', abort, { once: true });
    fromBuffer(
      archive,
      {
        lazyEntries: true,
        autoClose: true,
        decodeStrings: true,
        validateEntrySizes: true,
        strictFileNames: true,
      },
      (error, reader) => {
        if (error || !reader) {
          finish(new OverleafFailure('unsafe_source'));
          return;
        }
        zip = reader;
        if (finished || signal.aborted) {
          reader.close();
          abort();
          return;
        }
        reader.on('error', () => finish(new OverleafFailure('unsafe_source')));
        reader.on('end', () => finish());
        reader.on('entry', (entry: Entry) => {
          if (finished) return;
          const directory = entry.fileName.endsWith('/');
          const path = directory ? entry.fileName.slice(0, -1) : entry.fileName;
          const type = (entry.externalFileAttributes >>> 16) & 0o170000;
          const key = path.toLowerCase();
          if (
            !safeArchivePath(path) ||
            seen.has(key) ||
            ![0, directory ? 0o040000 : 0o100000].includes(type) ||
            (entry.generalPurposeBitFlag & 1) !== 0 ||
            ![0, 8].includes(entry.compressionMethod) ||
            (directory && entry.uncompressedSize !== 0)
          ) {
            finish(new OverleafFailure('unsafe_source'));
            return;
          }
          seen.add(key);
          count++;
          expanded += entry.uncompressedSize;
          if (
            count > OVERLEAF_LIMITS.files ||
            !Number.isSafeInteger(expanded) ||
            expanded > OVERLEAF_LIMITS.archiveExpandedBytes ||
            entry.uncompressedSize >
              Math.max(1, entry.compressedSize) * OVERLEAF_LIMITS.archiveRatio
          ) {
            finish(new OverleafFailure('limit_exceeded'));
            return;
          }
          if (directory || !permittedText(path)) {
            reader.readEntry();
            return;
          }
          selectedBytes += entry.uncompressedSize;
          if (
            entry.uncompressedSize > OVERLEAF_LIMITS.fileBytes ||
            selectedBytes > OVERLEAF_LIMITS.contentBytes
          ) {
            finish(new OverleafFailure('limit_exceeded'));
            return;
          }
          reader.openReadStream(entry, (streamError, stream) => {
            if (streamError || !stream) {
              finish(new OverleafFailure('unsafe_source'));
              return;
            }
            if (finished) {
              stream.destroy();
              return;
            }
            const chunks: Buffer[] = [];
            let size = 0;
            let checksum = 0;
            const cancelStream = () => stream.destroy();
            signal.addEventListener('abort', cancelStream, { once: true });
            stream.on('error', () => {
              signal.removeEventListener('abort', cancelStream);
              finish(new OverleafFailure('unsafe_source'));
            });
            stream.on('data', (chunk: Buffer) => {
              size += chunk.length;
              if (
                finished ||
                size > entry.uncompressedSize ||
                size > OVERLEAF_LIMITS.fileBytes
              ) {
                stream.destroy();
                finish(new OverleafFailure('limit_exceeded'));
                return;
              }
              checksum = crc32(chunk, checksum);
              chunks.push(chunk);
            });
            stream.on('end', () => {
              signal.removeEventListener('abort', cancelStream);
              if (finished) return;
              if (size !== entry.uncompressedSize || checksum !== entry.crc32) {
                finish(new OverleafFailure('unsafe_source'));
                return;
              }
              try {
                result.push(observedFile(path, Buffer.concat(chunks, size)));
              } catch {
                finish(new OverleafFailure('unsafe_source'));
                return;
              }
              reader.readEntry();
            });
          });
        });
        reader.readEntry();
      },
    );
  });
  return {
    provenance: 'manual_zip',
    sourceId: `sha256:${digest}`,
    revision: `sha256:${digest}`,
    observedAt: new Date().toISOString(),
    files,
  };
}
