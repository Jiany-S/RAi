import { crc32 } from 'node:zlib';
import { safePath } from '../connectors/overleaf-git/policy.js';
import { OwnedReviewError } from './review-contracts.js';
import { HOSTED_MAX_SOURCE_FILES } from '../review-ui/contracts.js';

/** Bounded UTF-8 source copies in ordinary ZIP32 stored entries. */
export function sourceProposalZip(files: Record<string, string>): Buffer {
  const entries = Object.entries(files);
  if (!entries.length) throw new OwnedReviewError('REVIEW_NO_ACCEPTED_EDITS');
  if (entries.length > HOSTED_MAX_SOURCE_FILES)
    throw new OwnedReviewError('REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE');
  const seen = new Set<string>();
  const directories = new Set<string>();
  let size = 0;
  const local: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [path, text] of entries) {
    const key = path.toLowerCase().normalize('NFC');
    if (
      seen.has(key) ||
      directories.has(key) ||
      !safePath(path) ||
      !/\.(tex|bib)$/iu.test(path) ||
      /[<>"|?*]/u.test(path) ||
      path
        .split('/')
        .some((part) =>
          /^ |^(?:con|prn|aux|nul|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/iu.test(part),
        )
    )
      throw new OwnedReviewError('REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE');
    const parts = key.split('/');
    for (let length = 1; length < parts.length; length++) {
      const parent = parts.slice(0, length).join('/');
      if (seen.has(parent))
        throw new OwnedReviewError('REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE');
      directories.add(parent);
    }
    seen.add(key);
    size += Buffer.byteLength(text, 'utf8');
    if (size > 2_000_000)
      throw new OwnedReviewError('REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE');
    const name = Buffer.from(path, 'utf8');
    const data = Buffer.from(text, 'utf8');
    const checksum = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x800, 6); // UTF-8 file names.
    header.writeUInt16LE(0x21, 12); // 1980-01-01, no private local clock data.
    header.writeUInt32LE(checksum, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    local.push(header, name, data);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    header.copy(entry, 8, 6, 28);
    entry.writeUInt32LE(offset, 42);
    directory.push(entry, name);
    offset += header.length + name.length + data.length;
  }
  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, index, end]);
}
