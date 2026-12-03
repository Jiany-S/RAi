import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { z } from 'zod';
import type { Actor } from '../domain/context.js';
import { isPublicFileAddress } from '../citation-projects/file-fetch.js';
import { readManualProjectZip } from '../connectors/overleaf-git/zip.js';
import {
  safeArchivePath,
  safePath,
} from '../connectors/overleaf-git/policy.js';
import { readProjectArchive, writeProjectArchive } from './project-archive.js';

export type GitHubImportCode =
  | 'GITHUB_URL_INVALID'
  | 'GITHUB_ACCESS_REQUIRED'
  | 'GITHUB_UNAVAILABLE'
  | 'GITHUB_TOO_LARGE'
  | 'GITHUB_UNSAFE_ARCHIVE'
  | 'GITHUB_MANUSCRIPT_NOT_FOUND'
  | 'CANCELLED';
export class GitHubImportError extends Error {
  constructor(readonly code: GitHubImportCode) {
    super(code);
  }
}
export const githubInputSchema = z.strictObject({
  url: z.string().min(1).max(2000),
  ref: z.string().min(1).max(240).optional(),
  directory: z.string().max(240).optional(),
});
export type GitHubInput = z.infer<typeof githubInputSchema>;
export interface GitHubHttpResponse {
  status: number;
  bytes: Uint8Array;
  location?: string;
}
/** Trusted constructor port; credentials never come from model/tool arguments. */
export interface GitHubRequest {
  (
    url: URL,
    options: { signal: AbortSignal; maxBytes: number; token?: string },
  ): Promise<GitHubHttpResponse>;
}
export interface GitHubProvenance {
  scope?: 'repository-archive' | 'selected-files';
  limitations?: string[];
  repository: string;
  commit: string;
  requestedRef: string;
  directory: string;
  archiveHash: string;
  normalizedHash: string;
  files: { path: string; sha256: string; byteLength: number }[];
}
export interface GitHubProject {
  bytes: Uint8Array;
  filename: string;
  title: string;
  provenance: GitHubProvenance;
}
const sha = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const ownerPattern = /^[a-z0-9](?:[a-z0-9-]{0,38})$/i;
const repoPattern = /^[a-z0-9_.-]{1,100}$/i;
const validRef = (value: string) =>
  /^[a-z0-9][a-z0-9._/-]{0,239}$/i.test(value) &&
  !value.split('/').some((v) => !v || v === '.' || v === '..');

async function stopped<T>(
  signal: AbortSignal,
  action: () => Promise<T>,
): Promise<T> {
  signal.throwIfAborted();
  let abort!: () => void;
  const cancellation = new Promise<never>((_, reject) => {
    abort = () => reject(new GitHubImportError('CANCELLED'));
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([cancellation, Promise.resolve().then(action)]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

export function parseGitHubUrl(input: GitHubInput) {
  let url: URL;
  try {
    if (
      !/^https:\/\/github\.com\/[a-z0-9_./-]+\/?(?:#[^\s]*)?$/i.test(input.url)
    )
      throw Error();
    const rawSegments = input.url
      .split('#', 1)[0]!
      .slice('https://github.com/'.length)
      .split('/');
    if (rawSegments.some((part) => part === '.' || part === '..'))
      throw Error();
    url = new URL(input.url);
  } catch {
    throw new GitHubImportError('GITHUB_URL_INVALID');
  }
  const [owner, rawRepo, ...suffix] = url.pathname
    .replace(/\/$/, '')
    .slice(1)
    .split('/');
  const repo = rawRepo?.replace(/\.git$/i, '');
  if (
    !owner ||
    !repo ||
    !ownerPattern.test(owner) ||
    !repoPattern.test(repo) ||
    ['.', '..'].includes(repo) ||
    (suffix.length && suffix[0] !== 'tree')
  )
    throw new GitHubImportError('GITHUB_URL_INVALID');
  if (input.ref && !validRef(input.ref))
    throw new GitHubImportError('GITHUB_URL_INVALID');
  if (input.directory && !safePath(input.directory.replace(/\/$/, '')))
    throw new GitHubImportError('GITHUB_URL_INVALID');
  const tree = suffix.slice(1);
  if (
    suffix.length &&
    (!tree.length || tree.some((v) => !v || v === '.' || v === '..'))
  )
    throw new GitHubImportError('GITHUB_URL_INVALID');
  return { owner, repo, tree };
}

/** Fixed GitHub origins, public DNS answers pinned into TLS, no implicit redirects or cookies. */
const githubRequest: GitHubRequest = async (url, options) => {
  if (
    !['api.github.com', 'codeload.github.com'].includes(url.hostname) ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.hash
  )
    throw new GitHubImportError('GITHUB_URL_INVALID');
  options.signal.throwIfAborted();
  const addresses = await stopped(options.signal, () =>
    lookup(url.hostname, { all: true, verbatim: true }),
  );
  options.signal.throwIfAborted();
  if (
    !addresses.length ||
    addresses.length > 20 ||
    addresses.some((a) => !isPublicFileAddress(a.address))
  )
    throw new GitHubImportError('GITHUB_UNAVAILABLE');
  const address = addresses[0]!;
  return new Promise((resolve, reject) => {
    const connection = request(
      url,
      {
        method: 'GET',
        agent: false,
        signal: options.signal,
        servername: url.hostname,
        family: address.family,
        lookup: (_host, _options, callback) =>
          callback(null, address.address, address.family),
        headers: {
          'user-agent': 'RAi-Citation-Review',
          accept:
            url.hostname === 'api.github.com'
              ? 'application/vnd.github+json'
              : 'application/zip',
          ...(options.token && url.hostname === 'api.github.com'
            ? { authorization: 'Bearer ' + options.token }
            : {}),
        },
      },
      (response) => {
        const sizeHeader = response.headers['content-length'];
        if (
          sizeHeader &&
          (!/^\d+$/.test(sizeHeader) || Number(sizeHeader) > options.maxBytes)
        ) {
          response.destroy();
          reject(new GitHubImportError('GITHUB_TOO_LARGE'));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > options.maxBytes) {
            response.destroy();
            reject(new GitHubImportError('GITHUB_TOO_LARGE'));
          } else chunks.push(chunk);
        });
        response.once('error', () =>
          reject(
            new GitHubImportError(
              options.signal.aborted ? 'CANCELLED' : 'GITHUB_UNAVAILABLE',
            ),
          ),
        );
        response.once('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            bytes: Buffer.concat(chunks, size),
            ...(response.headers.location
              ? { location: response.headers.location }
              : {}),
          }),
        );
      },
    );
    connection.once('error', () =>
      reject(
        new GitHubImportError(
          options.signal.aborted ? 'CANCELLED' : 'GITHUB_UNAVAILABLE',
        ),
      ),
    );
    connection.end();
  });
};

/** Public by default. Optional private access is owner/repository-bound and server-supplied. */
export function createGitHubProjectFetcher(
  options: {
    request?: GitHubRequest;
    access?: (
      actor: Actor,
      repository: string,
      signal: AbortSignal,
    ) => Promise<string | undefined>;
  } = {},
) {
  const transport = options.request ?? githubRequest;
  return async (
    actor: Actor,
    raw: unknown,
    caller: AbortSignal,
  ): Promise<GitHubProject> => {
    const parsed = githubInputSchema.safeParse(raw);
    if (!parsed.success) throw new GitHubImportError('GITHUB_URL_INVALID');
    const input = parsed.data,
      location = parseGitHubUrl(input);
    const repository = `https://github.com/${location.owner}/${location.repo}`;
    const signal = AbortSignal.any([caller, AbortSignal.timeout(30000)]);
    try {
      const token = await stopped(signal, async () =>
        options.access?.(actor, repository, signal),
      );
      const api = `https://api.github.com/repos/${location.owner}/${location.repo}`;
      const get = async (
        url: string,
        maxBytes = 1024 * 1024,
        credentials = true,
      ) => {
        signal.throwIfAborted();
        const value = await stopped(signal, () =>
          transport(new URL(url), {
            signal,
            maxBytes,
            ...(credentials && token ? { token } : {}),
          }),
        );
        signal.throwIfAborted();
        if (value.bytes.byteLength > maxBytes)
          throw new GitHubImportError('GITHUB_TOO_LARGE');
        return value;
      };
      const meta = await get(api);
      if ([401, 403, 404].includes(meta.status))
        throw new GitHubImportError('GITHUB_ACCESS_REQUIRED');
      if (meta.status !== 200)
        throw new GitHubImportError('GITHUB_UNAVAILABLE');
      const metadata = z
        .object({
          full_name: z.string(),
          default_branch: z.string(),
          private: z.boolean(),
        })
        .parse(JSON.parse(Buffer.from(meta.bytes).toString('utf8')));
      if (
        metadata.full_name.toLowerCase() !==
        `${location.owner}/${location.repo}`.toLowerCase()
      )
        throw new GitHubImportError('GITHUB_UNAVAILABLE');
      if (metadata.private && !token)
        throw new GitHubImportError('GITHUB_ACCESS_REQUIRED');
      let requestedRef = input.ref ?? metadata.default_branch,
        directory = input.directory?.replace(/\/$/, '') ?? '',
        commit: string | undefined;
      const candidates =
        input.ref || !location.tree.length
          ? [requestedRef]
          : Array.from({ length: Math.min(location.tree.length, 6) }, (_, i) =>
              location.tree
                .slice(0, Math.min(location.tree.length, 6) - i)
                .join('/'),
            );
      for (const candidate of candidates) {
        if (!validRef(candidate))
          throw new GitHubImportError('GITHUB_URL_INVALID');
        const result = await get(
          api + '/commits/' + encodeURIComponent(candidate),
        );
        if ([404, 422].includes(result.status)) continue;
        if ([401, 403].includes(result.status))
          throw new GitHubImportError('GITHUB_ACCESS_REQUIRED');
        if (result.status !== 200)
          throw new GitHubImportError('GITHUB_UNAVAILABLE');
        commit = z
          .object({ sha: z.string().regex(/^[a-f0-9]{40}$/) })
          .parse(JSON.parse(Buffer.from(result.bytes).toString('utf8'))).sha;
        requestedRef = candidate;
        if (!input.directory && location.tree.length)
          directory = location.tree
            .slice(candidate.split('/').length)
            .join('/');
        break;
      }
      if (!commit) throw new GitHubImportError('GITHUB_MANUSCRIPT_NOT_FOUND');
      if (directory && !safePath(directory))
        throw new GitHubImportError('GITHUB_URL_INVALID');
      let archiveUrl = `https://codeload.github.com/${location.owner}/${location.repo}/zip/${commit}`;
      if (metadata.private) {
        const response = await get(api + '/zipball/' + commit, 32768);
        if (response.status !== 302 || !response.location)
          throw new GitHubImportError('GITHUB_ACCESS_REQUIRED');
        const redirect = new URL(response.location);
        const expected = `/${location.owner}/${location.repo}/`;
        if (
          redirect.origin !== 'https://codeload.github.com' ||
          !redirect.pathname.toLowerCase().startsWith(expected.toLowerCase()) ||
          !redirect.pathname.endsWith('/' + commit) ||
          !/\/(?:legacy\.zip|zip)\//.test(redirect.pathname) ||
          redirect.username ||
          redirect.password ||
          redirect.hash ||
          redirect.href.length > 8192
        )
          throw new GitHubImportError('GITHUB_UNAVAILABLE');
        archiveUrl = redirect.href;
      }
      const archive = await get(archiveUrl, 10 * 1024 * 1024, false);
      if (archive.status !== 200)
        throw new GitHubImportError(
          archive.status === 404
            ? 'GITHUB_ACCESS_REQUIRED'
            : 'GITHUB_UNAVAILABLE',
        );
      const original = await readProjectArchive(archive.bytes, signal);
      const top = original.find((e) => !e.directory)?.path.split('/')[0];
      if (
        !top ||
        original.some((e) => e.path !== top && !e.path.startsWith(top + '/'))
      )
        throw new GitHubImportError('GITHUB_UNSAFE_ARCHIVE');
      const prefix = top + '/' + (directory ? directory + '/' : '');
      const selected = original
        .filter((e) => e.path.startsWith(prefix))
        .map((e) => ({ ...e, path: e.path.slice(prefix.length) }))
        .filter((e) => e.path.length && safeArchivePath(e.path))
        .sort((a, b) => a.path.localeCompare(b.path, 'en'));
      if (
        !selected.some(
          (e) => !e.directory && safePath(e.path) && /\.tex$/i.test(e.path),
        )
      )
        throw new GitHubImportError('GITHUB_MANUSCRIPT_NOT_FOUND');
      const bytes = writeProjectArchive(selected);
      if (bytes.byteLength > 10 * 1024 * 1024)
        throw new GitHubImportError('GITHUB_TOO_LARGE');
      await readManualProjectZip(bytes, { signal });
      return {
        bytes,
        filename: location.repo + '-' + commit.slice(0, 7) + '.zip',
        title: location.repo + ' manuscript',
        provenance: {
          repository,
          commit,
          requestedRef,
          directory,
          archiveHash: sha(archive.bytes),
          normalizedHash: sha(bytes),
          files: selected
            .filter((e) => !e.directory)
            .map((e) => ({
              path: e.path,
              sha256: sha(e.bytes),
              byteLength: e.bytes.byteLength,
            })),
        },
      };
    } catch (error) {
      if (signal.aborted) throw new GitHubImportError('CANCELLED');
      if (error instanceof GitHubImportError) throw error;
      throw new GitHubImportError('GITHUB_UNAVAILABLE');
    }
  };
}
