import { crc32 } from 'node:zlib';
import { fromBuffer } from 'yauzl';
import type { Entry, ZipFile } from 'yauzl';
import { safeArchivePath } from '../connectors/overleaf-git/policy.js';
import { ChatReviewError } from './workflow-contracts.js';

export interface ProjectArchiveEntry {
  path: string;
  bytes: Uint8Array;
  directory: boolean;
}
const fail = () => new ChatReviewError('REVIEW_EXPORT_UNAVAILABLE');
const safe = (path: string) =>
  safeArchivePath(path) &&
  path.length > 0 &&
  path.length <= 512 &&
  !/[\\:\x00-\x1f\x7f<>"|?*]/u.test(path) &&
  !path.startsWith('/') &&
  path
    .split('/')
    .every(
      (p) =>
        p !== '.' &&
        p !== '..' &&
        p.length > 0 &&
        !/[. ]$/u.test(p) &&
        !/^ |^(?:con|prn|aux|nul|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/iu.test(p),
    );

/** Read every original regular entry, including images/class/style files. Never extract or execute. */
export async function readProjectArchive(
  input: Uint8Array,
  caller: AbortSignal,
): Promise<ProjectArchiveEntry[]> {
  if (input.byteLength > 10 * 1024 * 1024) throw fail();
  const signal = AbortSignal.any([caller, AbortSignal.timeout(30000)]);
  return new Promise((resolve, reject) => {
    let zip: ZipFile | undefined,
      done = false,
      count = 0,
      expanded = 0;
    const entries: ProjectArchiveEntry[] = [];
    const paths = new Map<string, boolean>();
    const finish = (error?: Error) => {
      if (done) return;
      done = true;
      signal.removeEventListener('abort', abort);
      zip?.close();
      if (error) reject(error);
      else resolve(entries);
    };
    const abort = () => finish(new ChatReviewError('CANCELLED'));
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) {
      abort();
      return;
    }
    fromBuffer(
      Buffer.from(input),
      {
        lazyEntries: true,
        autoClose: true,
        decodeStrings: true,
        strictFileNames: true,
        validateEntrySizes: true,
      },
      (error, reader) => {
        if (error || !reader) {
          finish(fail());
          return;
        }
        zip = reader;
        if (done) {
          reader.close();
          return;
        }
        reader.on('error', () => finish(fail()));
        reader.on('end', () => finish());
        reader.on('entry', (entry: Entry) => {
          if (done) return;
          const directory = entry.fileName.endsWith('/');
          const path = directory ? entry.fileName.slice(0, -1) : entry.fileName;
          const key = path.normalize('NFC').toLowerCase();
          const type = (entry.externalFileAttributes >>> 16) & 0o170000;
          const parts = key.split('/');
          const prefixConflict =
            parts.some(
              (_, i) =>
                i > 0 && paths.get(parts.slice(0, i).join('/')) === false,
            ) ||
            (!directory &&
              [...paths.keys()].some((p) => p.startsWith(key + '/')));
          expanded += entry.uncompressedSize;
          if (
            !safe(path) ||
            paths.has(key) ||
            prefixConflict ||
            ![0, directory ? 0o040000 : 0o100000].includes(type) ||
            (entry.generalPurposeBitFlag & 1) !== 0 ||
            ![0, 8].includes(entry.compressionMethod) ||
            ++count > 500 ||
            !Number.isSafeInteger(expanded) ||
            expanded > 16 * 1024 * 1024 ||
            entry.uncompressedSize > Math.max(1, entry.compressedSize) * 100 ||
            (directory && entry.uncompressedSize !== 0)
          ) {
            finish(fail());
            return;
          }
          paths.set(key, directory);
          if (directory) {
            entries.push({ path, directory: true, bytes: new Uint8Array() });
            reader.readEntry();
            return;
          }
          reader.openReadStream(entry, (streamError, stream) => {
            if (streamError || !stream) {
              finish(fail());
              return;
            }
            if (done) {
              stream.destroy();
              return;
            }
            const chunks: Buffer[] = [];
            let bytes = 0,
              checksum = 0;
            const cancel = () => stream.destroy();
            signal.addEventListener('abort', cancel, { once: true });
            stream.on('error', () => {
              signal.removeEventListener('abort', cancel);
              finish(fail());
            });
            stream.on('data', (chunk: Buffer) => {
              bytes += chunk.length;
              if (done || bytes > entry.uncompressedSize) {
                stream.destroy();
                finish(fail());
                return;
              }
              checksum = crc32(chunk, checksum);
              chunks.push(chunk);
            });
            stream.on('end', () => {
              signal.removeEventListener('abort', cancel);
              if (done) return;
              if (
                bytes !== entry.uncompressedSize ||
                checksum !== entry.crc32
              ) {
                finish(fail());
                return;
              }
              entries.push({
                path,
                directory: false,
                bytes: Buffer.concat(chunks, bytes),
              });
              reader.readEntry();
            });
          });
        });
        reader.readEntry();
      },
    );
  });
}

/** Deterministic ZIP32 copies, with unchanged binary payloads and original paths. */
export function writeProjectArchive(
  entries: readonly ProjectArchiveEntry[],
  changes: Readonly<Record<string, string>> = {},
): Buffer {
  if (entries.length > 500 || !entries.length) throw fail();
  const known = new Set(entries.filter((e) => !e.directory).map((e) => e.path));
  if (
    Object.keys(changes).some(
      (p) => !known.has(p) || !/\.(?:tex|bib)$/iu.test(p),
    )
  )
    throw fail();
  const local: Buffer[] = [],
    central: Buffer[] = [];
  let offset = 0,
    total = 0;
  for (const entry of entries) {
    if (!safe(entry.path)) throw fail();
    const name = Buffer.from(entry.path + (entry.directory ? '/' : ''), 'utf8');
    const data = Object.hasOwn(changes, entry.path)
      ? Buffer.from(changes[entry.path]!, 'utf8')
      : Buffer.from(entry.bytes);
    total += data.byteLength;
    if (total > 20 * 1024 * 1024) throw fail();
    const checksum = crc32(data);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(0x800, 6);
    h.writeUInt16LE(0x21, 12);
    h.writeUInt32LE(checksum, 14);
    h.writeUInt32LE(data.length, 18);
    h.writeUInt32LE(data.length, 22);
    h.writeUInt16LE(name.length, 26);
    local.push(h, name, data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    h.copy(c, 8, 6, 28);
    c.writeUInt32LE(entry.directory ? 0x10 : 0, 38);
    c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += h.length + name.length + data.length;
  }
  const index = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, index, end]);
}
