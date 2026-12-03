import { describe, expect, it, vi } from 'vitest';
import {
  createGitHubProjectFetcher,
  parseGitHubUrl,
} from '../../src/chatgpt-review/github.js';
import type { GitHubRequest } from '../../src/chatgpt-review/github.js';
import {
  readProjectArchive,
  writeProjectArchive,
} from '../../src/chatgpt-review/project-archive.js';
import { readManualProjectZip } from '../../src/connectors/overleaf-git/zip.js';

const actor = { subject: '10000000-0000-4000-8000-000000000001' };
const commit = 'a'.repeat(40);
const bytes = (value: string) => Buffer.from(value, 'utf8');
const archive = () =>
  writeProjectArchive([
    {
      path: 'paper-aaaa/main.tex',
      bytes: bytes(
        '\\documentclass{article}\n\\begin{document}\nA synthetic claim.\\end{document}',
      ),
      directory: false,
    },
    {
      path: 'paper-aaaa/references.bib',
      bytes: bytes('@article{fixture,title={Synthetic}}'),
      directory: false,
    },
    {
      path: 'paper-aaaa/plot.png',
      bytes: Uint8Array.of(1, 2, 3, 4),
      directory: false,
    },
    { path: 'paper-aaaa/.gitignore', bytes: bytes('*.aux'), directory: false },
    {
      path: 'paper-aaaa/.github/workflows/check.yml',
      bytes: bytes('name: fixture'),
      directory: false,
    },
  ]);
const json = (value: unknown, status = 200) => ({
  status,
  bytes: bytes(JSON.stringify(value)),
});

describe('owned GitHub manuscript intake', () => {
  it.each([
    'http://github.com/a/b',
    'https://github.com@127.0.0.1/a/b',
    'https://github.com/a/b/../../etc',
    'https://github.com/decoy/paper/../../target/paper',
    'https://github.com/a/b/tree/topic/../main',
    'https://github.com/a/b%2fsecret',
    'https://gitlab.com/a/b',
    'https://github.com/a/b?token=secret',
  ])('refuses ambiguous or non-provider input %s', (url) =>
    expect(() => parseGitHubUrl({ url })).toThrow(),
  );
  it('pins a public ref, preserves original source/assets and tolerates ordinary repository metadata', async () => {
    const seen: string[] = [];
    const request: GitHubRequest = async (url, options) => {
      seen.push(url.href);
      expect(options.token).toBeUndefined();
      if (url.hostname === 'codeload.github.com')
        return { status: 200, bytes: archive() };
      if (url.pathname.endsWith('/commits/main')) return json({ sha: commit });
      return json({
        full_name: 'example/paper',
        default_branch: 'main',
        private: false,
      });
    };
    const project = await createGitHubProjectFetcher({ request })(
      actor,
      { url: 'https://github.com/example/paper' },
      new AbortController().signal,
    );
    expect(project.provenance.commit).toBe(commit);
    expect(seen.at(-1)).toBe(
      'https://codeload.github.com/example/paper/zip/' + commit,
    );
    const entries = await readProjectArchive(
      project.bytes,
      new AbortController().signal,
    );
    expect(
      Array.from(entries.find((e) => e.path === 'plot.png')!.bytes),
    ).toEqual([1, 2, 3, 4]);
    expect(entries.some((e) => e.path === '.gitignore')).toBe(true);
    const prepared = await readManualProjectZip(project.bytes);
    expect(prepared.files.map((e) => e.path)).toEqual([
      'main.tex',
      'references.bib',
    ]);
    expect(project.provenance.normalizedHash).toMatch(/^[a-f0-9]{64}$/);
    expect(project.provenance.files).toHaveLength(5);
  });
  it('never uses ambient credentials when a repository is private or inaccessible', async () => {
    const request = vi.fn<GitHubRequest>(async () => json({}, 404));
    await expect(
      createGitHubProjectFetcher({ request })(
        actor,
        { url: 'https://github.com/example/private' },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: 'GITHUB_ACCESS_REQUIRED' });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]![1].token).toBeUndefined();
  });
  it('uses an actor/repository-bound private grant but never forwards it to the archive host', async () => {
    const access = vi.fn(async () => 'synthetic-per-user-token');
    const request: GitHubRequest = async (url, options) => {
      if (url.hostname === 'codeload.github.com') {
        expect(options.token).toBeUndefined();
        return { status: 200, bytes: archive() };
      }
      expect(options.token).toBe('synthetic-per-user-token');
      if (url.pathname.includes('/zipball/'))
        return {
          status: 302,
          bytes: new Uint8Array(),
          location:
            'https://codeload.github.com/example/private/legacy.zip/' +
            commit +
            '?token=temporary',
        };
      if (url.pathname.includes('/commits/')) return json({ sha: commit });
      return json({
        full_name: 'example/private',
        default_branch: 'main',
        private: true,
      });
    };
    const project = await createGitHubProjectFetcher({ request, access })(
      actor,
      { url: 'https://github.com/example/private' },
      new AbortController().signal,
    );
    expect(access).toHaveBeenCalledWith(
      actor,
      'https://github.com/example/private',
      expect.any(AbortSignal),
    );
    expect(JSON.stringify(project.provenance)).not.toContain('temporary');
    expect(JSON.stringify(project.provenance)).not.toContain(
      'synthetic-per-user-token',
    );
  });
  it('refuses a private archive redirect away from the exact provider', async () => {
    const request: GitHubRequest = async (url) =>
      url.pathname.includes('/zipball/')
        ? {
            status: 302,
            bytes: new Uint8Array(),
            location: 'https://127.0.0.1/secret',
          }
        : url.pathname.includes('/commits/')
          ? json({ sha: commit })
          : json({
              full_name: 'example/private',
              default_branch: 'main',
              private: true,
            });
    await expect(
      createGitHubProjectFetcher({ request, access: async () => 'synthetic' })(
        actor,
        { url: 'https://github.com/example/private' },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: 'GITHUB_UNAVAILABLE' });
  });
});
