import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Actor } from '../domain/context.js';
import { actorSchema } from '../domain/context.js';
import { createSelectedFileFetcher } from '../citation-projects/file-fetch.js';
import type { SelectedFileFetcher } from '../citation-projects/file-fetch.js';
import {
  safeArchivePath,
  safePath,
} from '../connectors/overleaf-git/policy.js';
import { readManualProjectZip } from '../connectors/overleaf-git/zip.js';
import { writeProjectArchive, readProjectArchive } from './project-archive.js';
import type { GitHubProject } from './github.js';

const maximumBytes = 10 * 1024 * 1024;
export const githubFilesMaximumManifestBytes = 24 * 1024;
export const gitHubHandoffInstructions =
  'For public GitHub repositories use rai_review_import_repository first. If private access is refused and the researcher has connected GitHub tools, resolve the actual commit and fetch fresh Contents directory metadata recursively at that exact commit. Handoff ordinary manuscript dependencies/assets once through rai_review_import_github_files (at most32 regular files,24KiB manifest,10MiB bytes,30s). Reject symlinks/submodules/nonfiles; do not expose download URLs or ask for PAT/local credentials. This verifies selected files, not a complete repository inventory. If connected access is unavailable or the bounded handoff cannot complete, ask for a source ZIP.';
const hash = z.string().regex(/^[a-f0-9]{40}$/u);
export const githubFilesInputSchema = z.strictObject({
  repository: z.string().min(1).max(2000),
  commit: hash,
  directory: z.string().max(512).optional(),
  files: z
    .array(
      z.strictObject({
        type: z.literal('file'),
        path: z.string().min(1).max(512),
        sha: hash,
        size: z.int().nonnegative().max(maximumBytes),
        downloadUrl: z.string().min(1).max(8192),
      }),
    )
    .min(1)
    .max(32),
});
export type GitHubFilesInput = z.infer<typeof githubFilesInputSchema>;
export class GitHubFilesError extends Error {
  constructor(
    readonly code:
      | 'GITHUB_MANIFEST_INVALID'
      | 'GITHUB_FILE_MISMATCH'
      | 'GITHUB_FILES_UNAVAILABLE'
      | 'GITHUB_TOO_LARGE'
      | 'GITHUB_UNSAFE_ARCHIVE'
      | 'GITHUB_MANUSCRIPT_NOT_FOUND'
      | 'CANCELLED',
  ) {
    super(code);
  }
}
const sha256 = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
export const gitBlobSha1 = (bytes: Uint8Array) =>
  createHash('sha1')
    .update('blob ' + bytes.byteLength + '\0')
    .update(bytes)
    .digest('hex');
const safeFile = (path: string) =>
  safeArchivePath(path) && !/[#<>"|?*]/u.test(path);
const encodedPath = (path: string) =>
  path
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');

/** Reject the original URL spelling before URL normalization can hide traversal. */
export function validateGitHubFilesManifest(raw: unknown) {
  try {
    if (
      Buffer.byteLength(JSON.stringify(raw), 'utf8') >
        githubFilesMaximumManifestBytes ||
      (raw !== null &&
        typeof raw === 'object' &&
        'files' in raw &&
        Array.isArray(raw.files) &&
        raw.files.length > 32)
    )
      throw new GitHubFilesError('GITHUB_TOO_LARGE');
  } catch (error) {
    if (error instanceof GitHubFilesError) throw error;
    throw new GitHubFilesError('GITHUB_MANIFEST_INVALID');
  }
  const parsed = githubFilesInputSchema.safeParse(raw);
  if (!parsed.success) throw new GitHubFilesError('GITHUB_MANIFEST_INVALID');
  const input = parsed.data;
  const location =
    /^https:\/\/github\.com\/([a-z0-9](?:[a-z0-9-]{0,38}))\/([a-z0-9_.-]{1,100})$/iu.exec(
      input.repository,
    );
  if (
    !location ||
    ['.', '..'].includes(location[2]!) ||
    location[2]!.toLowerCase().endsWith('.git')
  )
    throw new GitHubFilesError('GITHUB_MANIFEST_INVALID');
  const owner = location[1]!,
    repo = location[2]!,
    directory = input.directory ?? '';
  if (directory && !safeFile(directory))
    throw new GitHubFilesError('GITHUB_MANIFEST_INVALID');
  let declared = 0;
  const paths: string[] = [];
  for (const file of input.files) {
    if (
      !safeFile(file.path) ||
      (directory && !file.path.startsWith(directory + '/'))
    )
      throw new GitHubFilesError('GITHUB_MANIFEST_INVALID');
    const selected = directory
      ? file.path.slice(directory.length + 1)
      : file.path;
    if (!selected) throw new GitHubFilesError('GITHUB_MANIFEST_INVALID');
    paths.push(selected.normalize('NFC').toLowerCase());
    declared += file.size;
    if (declared > maximumBytes) throw new GitHubFilesError('GITHUB_TOO_LARGE');
    const match =
      /^https:\/\/raw\.githubusercontent\.com\/([^/?#]+)\/([^/?#]+)\/([a-f0-9]{40})\/([^?#]+)(\?token=[^#]+)?$/u.exec(
        file.downloadUrl,
      );
    let expectedPath: string;
    try {
      expectedPath = encodedPath(file.path);
    } catch {
      throw new GitHubFilesError('GITHUB_MANIFEST_INVALID');
    }
    if (
      !match ||
      match[1]!.toLowerCase() !== owner.toLowerCase() ||
      match[2]!.toLowerCase() !== repo.toLowerCase() ||
      match[3] !== input.commit ||
      match[4] !== expectedPath ||
      /[\x00-\x20\x7f\\]/u.test(file.downloadUrl)
    )
      throw new GitHubFilesError('GITHUB_MANIFEST_INVALID');
    try {
      const url = new URL(file.downloadUrl);
      if (
        url.origin !== 'https://raw.githubusercontent.com' ||
        url.username ||
        url.password ||
        url.hash ||
        url.pathname !==
          '/' +
            match[1] +
            '/' +
            match[2] +
            '/' +
            input.commit +
            '/' +
            expectedPath
      )
        throw Error();
      const tokens = url.searchParams.getAll('token');
      if (
        url.search &&
        (tokens.length !== 1 ||
          [...url.searchParams.keys()].length !== 1 ||
          !tokens[0] ||
          tokens[0].length > 4096 ||
          /[\s\x00-\x1f\x7f]/u.test(tokens[0]) ||
          /%(?![a-f0-9]{2})/iu.test(url.search))
      )
        throw Error();
    } catch {
      throw new GitHubFilesError('GITHUB_MANIFEST_INVALID');
    }
  }
  const seen = new Set(paths);
  if (seen.size !== paths.length)
    throw new GitHubFilesError('GITHUB_UNSAFE_ARCHIVE');
  for (const path of paths) {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++)
      if (seen.has(parts.slice(0, i).join('/')))
        throw new GitHubFilesError('GITHUB_UNSAFE_ARCHIVE');
  }
  const files = [...input.files].sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  );
  // The shared archive writer also rejects unsafe portable names before any fetch.
  try {
    const overhead = writeProjectArchive(
      files.map((file) => ({
        path: directory ? file.path.slice(directory.length + 1) : file.path,
        bytes: new Uint8Array(),
        directory: false,
      })),
    ).byteLength;
    if (overhead + declared > maximumBytes)
      throw new GitHubFilesError('GITHUB_TOO_LARGE');
  } catch (error) {
    if (error instanceof GitHubFilesError) throw error;
    throw new GitHubFilesError('GITHUB_UNSAFE_ARCHIVE');
  }
  return { input, owner, repo, directory, files };
}

async function stopped<T>(
  signal: AbortSignal,
  action: () => Promise<T>,
): Promise<T> {
  if (signal.aborted) throw new GitHubFilesError('CANCELLED');
  let abort!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(new GitHubFilesError('CANCELLED'));
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([cancelled, Promise.resolve().then(action)]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

/** User-connected GitHub metadata authorizes selected files, not a complete repository inventory. */
export function createGitHubFilesFetcher(
  options: { fileFetcher?: SelectedFileFetcher; timeoutMs?: number } = {},
) {
  const timeoutMs = options.timeoutMs ?? 30000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000)
    throw Error('INVALID_GITHUB_FILES_CONFIGURATION');
  const fetchFile =
    options.fileFetcher ??
    createSelectedFileFetcher({
      allowedHosts: ['raw.githubusercontent.com'],
      maxBytes: maximumBytes,
      timeoutMs: 30000,
      allowEmpty: true,
    });
  return async (
    actor: Actor,
    raw: unknown,
    caller: AbortSignal,
  ): Promise<GitHubProject> => {
    if (!actorSchema.safeParse(actor).success)
      throw new GitHubFilesError('GITHUB_MANIFEST_INVALID');
    const signal = AbortSignal.any([caller, AbortSignal.timeout(timeoutMs)]);
    try {
      const manifest = validateGitHubFilesManifest(raw),
        entries = [];
      let actual = 0;
      for (const file of manifest.files) {
        const bytes = await stopped(signal, () =>
          fetchFile(file.downloadUrl, signal),
        );
        actual += bytes.byteLength;
        if (actual > maximumBytes)
          throw new GitHubFilesError('GITHUB_TOO_LARGE');
        if (bytes.byteLength !== file.size || gitBlobSha1(bytes) !== file.sha)
          throw new GitHubFilesError('GITHUB_FILE_MISMATCH');
        entries.push({
          path: manifest.directory
            ? file.path.slice(manifest.directory.length + 1)
            : file.path,
          bytes: Uint8Array.from(bytes),
          directory: false,
        });
      }
      if (
        !entries.some(
          (entry) => safePath(entry.path) && /\.tex$/iu.test(entry.path),
        )
      )
        throw new GitHubFilesError('GITHUB_MANUSCRIPT_NOT_FOUND');
      const bytes = writeProjectArchive(entries);
      if (bytes.byteLength > maximumBytes)
        throw new GitHubFilesError('GITHUB_TOO_LARGE');
      await stopped(signal, () => readProjectArchive(bytes, signal));
      await stopped(signal, () => readManualProjectZip(bytes, { signal }));
      return {
        bytes,
        filename:
          manifest.repo +
          '-' +
          manifest.input.commit.slice(0, 7) +
          '-selected.zip',
        title: manifest.repo + ' selected manuscript files',
        provenance: {
          repository: manifest.input.repository,
          commit: manifest.input.commit,
          requestedRef: manifest.input.commit,
          directory: manifest.directory,
          scope: 'selected-files',
          limitations: [
            'Only the ' +
              entries.length +
              ' files in the connected GitHub handoff were imported. Repository-tree completeness, unlisted dependencies and non-file entries were not verified.',
          ],
          archiveHash: sha256(bytes),
          normalizedHash: sha256(bytes),
          files: entries.map((entry) => ({
            path: entry.path,
            sha256: sha256(entry.bytes),
            byteLength: entry.bytes.byteLength,
          })),
        },
      };
    } catch (error) {
      if (signal.aborted) throw new GitHubFilesError('CANCELLED');
      if (error instanceof GitHubFilesError) throw error;
      throw new GitHubFilesError('GITHUB_FILES_UNAVAILABLE');
    }
  };
}
