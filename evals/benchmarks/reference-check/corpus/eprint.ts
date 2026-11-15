// Unpack and inspect arXiv e-print downloads (RC-02).
// An e-print is a gzipped tar, a single gzipped TeX file, or a PDF when the
// authors uploaded no source. Downloads are untrusted: entry paths are
// checked, links and devices are skipped, and sizes are capped.
import { gunzipSync } from 'node:zlib';

export interface SourceFile {
  path: string;
  data: Buffer;
}
export interface Unpacked {
  kind: 'tar' | 'single-tex' | 'pdf' | 'unknown';
  files: SourceFile[];
  skipped: string[];
}
export interface Limits {
  maxFiles: number;
  maxFileBytes: number;
  maxTotalBytes: number;
}
export const DEFAULT_LIMITS: Limits = {
  maxFiles: 5000,
  maxFileBytes: 50 * 1024 * 1024,
  maxTotalBytes: 300 * 1024 * 1024,
};

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

// A safe project-relative POSIX path, or null. Rejects absolute paths, drive
// letters, `..`, characters Windows cannot store (including `:` alternate
// data streams) and reserved device names.
export function safeEntryPath(name: string): string | null {
  const trimmed = name.replace(/^(\.\/)+/, '').replace(/\/+$/, '');
  if (trimmed === '' || trimmed.length > 400) return null;
  if (trimmed.startsWith('/') || /^[A-Za-z]:/.test(trimmed)) return null;
  if (/[\\:*?"<>|\u0000-\u001f]/.test(trimmed)) return null;
  const parts = trimmed.split('/');
  for (const part of parts)
    if (
      part === '' ||
      part === '.' ||
      part === '..' ||
      part.endsWith('.') ||
      part.endsWith(' ') ||
      WINDOWS_RESERVED.test(part)
    )
      return null;
  return parts.join('/');
}

const ascii = (block: Buffer, start: number, length: number) => {
  const raw = block.subarray(start, start + length);
  const end = raw.indexOf(0);
  return raw.subarray(0, end === -1 ? raw.length : end).toString('utf8');
};
const octal = (block: Buffer, start: number, length: number) => {
  if ((block[start]! & 0x80) !== 0) throw new Error('TAR_BINARY_SIZE');
  const text = ascii(block, start, length).trim();
  if (text === '') return 0;
  if (!/^[0-7]+$/.test(text)) throw new Error('TAR_BAD_NUMBER');
  return parseInt(text, 8);
};
function checksumOk(block: Buffer) {
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : block[i]!;
  return sum === octal(block, 148, 8);
}
// Detection must not throw: bytes 148..155 of an ordinary TeX or PDF body are
// not an octal checksum. A block is a tar header if it carries the ustar magic
// or a valid checksum (pre-POSIX archives have no magic). A header with the
// magic and a bad checksum still counts as tar, so readTar rejects it.
const hasUstarMagic = (block: Buffer) =>
  block.subarray(257, 262).toString('latin1') === 'ustar';
function hasValidChecksum(block: Buffer) {
  try {
    return checksumOk(block);
  } catch {
    return false;
  }
}
export function isTar(data: Buffer) {
  if (data.length < 512) return false;
  const header = data.subarray(0, 512);
  return hasUstarMagic(header) || hasValidChecksum(header);
}
function paxPath(data: Buffer): string | null {
  let rest = data.toString('utf8');
  let found: string | null = null;
  while (rest.length > 0) {
    const space = rest.indexOf(' ');
    const length = Number(rest.slice(0, space));
    if (space <= 0 || !Number.isInteger(length) || length <= space) break;
    const record = rest.slice(space + 1, length - 1);
    if (record.startsWith('path=')) found = record.slice(5);
    rest = rest.slice(length);
  }
  return found;
}

export function readTar(data: Buffer, limits: Limits = DEFAULT_LIMITS) {
  const files: SourceFile[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  let total = 0;
  let offset = 0;
  let longName: string | null = null;
  while (offset + 512 <= data.length) {
    const header = data.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    if (!checksumOk(header)) throw new Error('TAR_BAD_CHECKSUM');
    const size = octal(header, 124, 12);
    const type = String.fromCharCode(header[156]!);
    const start = offset + 512;
    const end = start + size;
    if (end > data.length) throw new Error('TAR_TRUNCATED');
    const body = data.subarray(start, end);
    offset = start + Math.ceil(size / 512) * 512;
    if (type === 'L' || type === 'x') {
      longName = type === 'L' ? ascii(body, 0, body.length) : paxPath(body);
      continue;
    }
    if (type === 'g') continue;
    const prefix = ascii(header, 345, 155);
    const rawName =
      longName ??
      (prefix ? `${prefix}/${ascii(header, 0, 100)}` : ascii(header, 0, 100));
    longName = null;
    if (type === '5') continue;
    if (type !== '0' && type !== '\0' && type !== '7') {
      skipped.push(`${rawName} (type ${JSON.stringify(type)})`);
      continue;
    }
    const path = safeEntryPath(rawName);
    if (!path) {
      skipped.push(`${rawName} (unsafe path)`);
      continue;
    }
    const folded = path.toLowerCase();
    if (seen.has(folded)) {
      skipped.push(`${rawName} (duplicate)`);
      continue;
    }
    if (size > limits.maxFileBytes) throw new Error('TAR_FILE_TOO_LARGE');
    total += size;
    if (total > limits.maxTotalBytes) throw new Error('TAR_TOO_LARGE');
    if (files.length >= limits.maxFiles) throw new Error('TAR_TOO_MANY_FILES');
    seen.add(folded);
    files.push({ path, data: Buffer.from(body) });
  }
  return { files, skipped };
}

const isGzip = (data: Buffer) => data[0] === 0x1f && data[1] === 0x8b;
const isPdf = (data: Buffer) =>
  data.subarray(0, 5).toString('latin1') === '%PDF-';
const looksLikeTex = (data: Buffer) =>
  /\\(documentclass|documentstyle|begin\{document\}|input|section)\b/.test(
    data.subarray(0, 200_000).toString('utf8'),
  );

export function unpackEprint(
  download: Buffer,
  limits: Limits = DEFAULT_LIMITS,
): Unpacked {
  if (isPdf(download)) return { kind: 'pdf', files: [], skipped: [] };
  const data = isGzip(download)
    ? gunzipSync(download, {
        maxOutputLength: limits.maxTotalBytes + 1024 * 1024,
      })
    : download;
  if (isTar(data)) return { kind: 'tar', ...readTar(data, limits) };
  if (isPdf(data)) return { kind: 'pdf', files: [], skipped: [] };
  if (looksLikeTex(data))
    return {
      kind: 'single-tex',
      files: [{ path: 'main.tex', data }],
      skipped: [],
    };
  return { kind: 'unknown', files: [], skipped: [] };
}

const NON_ENTRIES = new Set(['string', 'comment', 'preamble']);

// Entry keys of a .bib file. A rough count for corpus selection only: the
// lossless parser (RC-07) is the source of truth for benchmark building.
export function bibKeys(text: string): string[] {
  const keys: string[] = [];
  for (const match of text.matchAll(
    /@\s*([A-Za-z]+)\s*[{(]\s*([^,\s{}()]+)\s*,/g,
  ))
    if (!NON_ENTRIES.has(match[1]!.toLowerCase())) keys.push(match[2]!);
  return keys;
}

// Keys cited from TeX, including natbib/biblatex variants. `*` means \nocite{*}.
export function citedKeys(tex: string): Set<string> {
  const keys = new Set<string>();
  const withoutComments = tex.replace(/(?<!\\)%.*$/gm, '');
  for (const match of withoutComments.matchAll(
    /\\(?:[A-Za-z]*cite[A-Za-z]*|citeauthor|citeyear)\*?\s*(?:\[[^\]]*\]\s*){0,2}\{([^}]*)\}/g,
  ))
    for (const key of match[1]!.split(','))
      if (key.trim() !== '') keys.add(key.trim());
  return keys;
}

export interface SourceStats {
  kind: Unpacked['kind'];
  texFiles: number;
  bibFiles: number;
  hasTex: boolean;
  hasBib: boolean;
  bblOnly: boolean;
  bibEntries: number;
  citedEntries: number;
}

export function inspectSource(unpacked: Unpacked): SourceStats {
  const ext = (file: SourceFile) => file.path.toLowerCase().split('.').pop();
  const tex = unpacked.files.filter((file) => ext(file) === 'tex');
  const bib = unpacked.files.filter((file) => ext(file) === 'bib');
  const bbl = unpacked.files.filter((file) => ext(file) === 'bbl');
  const keys = new Set(
    bib.flatMap((file) => bibKeys(file.data.toString('utf8'))),
  );
  const cited = new Set(
    tex.flatMap((file) => [...citedKeys(file.data.toString('utf8'))]),
  );
  const citedEntries = cited.has('*')
    ? keys.size
    : [...keys].filter((key) => cited.has(key)).length;
  return {
    kind: unpacked.kind,
    texFiles: tex.length,
    bibFiles: bib.length,
    hasTex: tex.length > 0,
    hasBib: bib.length > 0,
    bblOnly: bib.length === 0 && bbl.length > 0,
    bibEntries: keys.size,
    citedEntries,
  };
}
