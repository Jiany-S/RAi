import { BlockList, isIP } from 'node:net';

export type OverleafFailureCode =
  | 'invalid_selection'
  | 'unsafe_source'
  | 'limit_exceeded'
  | 'cancelled'
  | 'unavailable'
  | 'reconnect_required';

export class OverleafFailure extends Error {
  constructor(readonly code: OverleafFailureCode) {
    super(`Overleaf ingestion: ${code}`);
    this.name = 'OverleafFailure';
  }
}

export const OVERLEAF_LIMITS = Object.freeze({
  files: 500,
  fileBytes: 1_048_576,
  contentBytes: 8_388_608,
  archiveBytes: 10 * 1024 * 1024,
  archiveExpandedBytes: 16_777_216,
  archiveRatio: 100,
  treeBytes: 262_144,
  sandboxBytes: 67_108_864,
  deadlineMs: 30_000,
});

export function selectedProject(url: string, selectedId: string): string {
  // Match the original spelling too: URL normalization must not hide traversal,
  // default ports, encoded delimiters, credentials or ambiguous authority forms.
  if (
    !/^[a-f0-9]{24}$/.test(selectedId) ||
    url !== `https://git.overleaf.com/${selectedId}`
  ) {
    throw new OverleafFailure('invalid_selection');
  }
  return selectedId;
}

const blocked = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  blocked.addSubnet(address, prefix, 'ipv4');

export function publicIpv4(address: string): boolean {
  return isIP(address) === 4 && !blocked.check(address, 'ipv4');
}

/** Archive metadata can have dot-prefixed names; it never becomes selected model text. */
export function safeArchivePath(path: string): boolean {
  return (
    path.length > 0 &&
    path.length <= 512 &&
    !/[\\\x00-\x1f\x7f:%]/.test(path) &&
    !path.startsWith('/') &&
    path
      .split('/')
      .every(
        (part) =>
          part.length > 0 &&
          part !== '.' &&
          part !== '..' &&
          !/^\.(?:git|hg|svn|bzr)$/i.test(part) &&
          !/^\.env(?:$|\.)/i.test(part) &&
          !/[. ]$/.test(part),
      )
  );
}

export function safePath(path: string): boolean {
  return (
    safeArchivePath(path) &&
    path.split('/').every((part) => !part.startsWith('.'))
  );
}

export function permittedText(path: string): boolean {
  return safePath(path) && /\.(tex|bib|txt|md)$/i.test(path);
}

export function validateText(bytes: Uint8Array): void {
  if (bytes.byteLength > OVERLEAF_LIMITS.fileBytes)
    throw new OverleafFailure('limit_exceeded');
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (
      text.includes('\0') ||
      text.startsWith('version https://git-lfs.github.com/spec/v1')
    ) {
      throw new Error();
    }
  } catch {
    throw new OverleafFailure('unsafe_source');
  }
}

export interface ObservedFile {
  path: string;
  bytes: Uint8Array;
  mediaType: 'text/x-tex' | 'text/plain';
}

export interface OverleafObservation {
  provenance: 'overleaf_git' | 'manual_zip';
  /** Provider identity for Git; archive SHA-256 for manual uploads. */
  sourceId: string;
  revision: string;
  observedAt: string;
  files: ObservedFile[];
}

export function observedFile(path: string, bytes: Uint8Array): ObservedFile {
  validateText(bytes);
  return {
    path,
    bytes: Uint8Array.from(bytes),
    mediaType: /\.tex$/i.test(path) ? 'text/x-tex' : 'text/plain',
  };
}
