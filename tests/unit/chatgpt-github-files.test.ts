import { expect, it, vi } from 'vitest';
import {
  createGitHubFilesFetcher,
  gitBlobSha1,
  validateGitHubFilesManifest,
  githubFilesMaximumManifestBytes,
} from '../../src/chatgpt-review/github-files.js';
import { readProjectArchive } from '../../src/chatgpt-review/project-archive.js';
import { createGitHubIntake } from '../../src/chatgpt-review/github-intake.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { createMemoryChatReviewStore } from '../../src/chatgpt-review/state.js';
import { chatAccessBytes } from '../helpers/chatgpt-review.js';
import { reviewOwner } from '../helpers/owned-review.js';
import type { GitHubFilesInput } from '../../src/chatgpt-review/github-files.js';
import type { IntakeResult } from '../../src/citation-projects/contracts.js';

const commit = 'a'.repeat(40),
  repository = 'https://github.com/Example/Private';
const data = new Map<string, Buffer>([
  [
    'paper/main.tex',
    Buffer.from(
      '\\documentclass{article}\n\\begin{document}\nA manuscript claim.\n\\bibliography{references}\n\\end{document}\n',
    ),
  ],
  [
    'paper/references.bib',
    Buffer.from(
      '@article{known,title={Synthetic source},author={Tester, Alex},year={2026}}\n',
    ),
  ],
  ['paper/figure space.png', Buffer.from([0, 1, 2, 255])],
  ['paper/.gitignore', Buffer.alloc(0)],
]);
const manifest = (): GitHubFilesInput => ({
  repository,
  commit,
  directory: 'paper',
  files: [...data].map(([path, bytes]) => ({
    type: 'file',
    path,
    sha: gitBlobSha1(bytes),
    size: bytes.byteLength,
    downloadUrl:
      'https://raw.githubusercontent.com/example/private/' +
      commit +
      '/' +
      path.split('/').map(encodeURIComponent).join('/') +
      '?token=SYNTHETIC_TEMPORARY_TOKEN',
  })),
});
const fetchFile = vi.fn(async (url: string) =>
  Buffer.from(
    data.get(
      decodeURIComponent(new URL(url).pathname.split('/').slice(4).join('/')),
    )!,
  ),
);
const signal = () => new AbortController().signal;

it('verifies connected selected-file bytes including binary/empty assets and persists no temporary URLs', async () => {
  fetchFile.mockClear();
  const project = await createGitHubFilesFetcher({ fileFetcher: fetchFile })(
    reviewOwner,
    manifest(),
    signal(),
  );
  expect(project.provenance.scope).toBe('selected-files');
  expect(project.provenance.limitations?.join(' ')).toContain(
    'Repository-tree completeness',
  );
  expect(JSON.stringify(project.provenance)).not.toContain(
    'SYNTHETIC_TEMPORARY_TOKEN',
  );
  expect(JSON.stringify(project.provenance)).not.toContain('downloadUrl');
  const entries = await readProjectArchive(project.bytes, signal());
  expect(entries.find((e) => e.path === 'figure space.png')?.bytes).toEqual(
    data.get('paper/figure space.png'),
  );
  expect(entries.find((e) => e.path === '.gitignore')?.bytes.byteLength).toBe(
    0,
  );
  expect(fetchFile).toHaveBeenCalledTimes(4);
});
it.each([
  'https://raw.githubusercontent.com/evil/private/' +
    commit +
    '/paper/main.tex',
  'https://raw.githubusercontent.com/example/other/' +
    commit +
    '/paper/main.tex',
  'https://raw.githubusercontent.com/example/private/HEAD/paper/main.tex',
  'https://raw.githubusercontent.com/example/private/' +
    'b'.repeat(40) +
    '/paper/main.tex',
  'https://raw.githubusercontent.com/example/private/' +
    commit +
    '/paper/../paper/main.tex',
  'https://raw.githubusercontent.com/example/private/' +
    commit +
    '/paper/%2e%2e/main.tex',
  'https://raw.githubusercontent.com/example/private/' +
    commit +
    '/paper%2fmain.tex',
  'https://raw.githubusercontent.com/example/private/' +
    commit +
    '/paper/Main.tex',
  'https://raw.githubusercontent.com:443/example/private/' +
    commit +
    '/paper/main.tex',
  'https://user@raw.githubusercontent.com/example/private/' +
    commit +
    '/paper/main.tex',
  'https://raw.githubusercontent.com/example/private/' +
    commit +
    '/paper/main.tex?token=x&redirect=https://evil.example',
  'https://raw.githubusercontent.com/example/private/' +
    commit +
    '/paper/main.tex#fragment',
])(
  'refuses URL/commit/path normalization bypass before fetching: %s',
  async (downloadUrl) => {
    const input = manifest();
    input.files[0]!.downloadUrl = downloadUrl;
    const fetch = vi.fn(async () => Buffer.from('unused'));
    await expect(
      createGitHubFilesFetcher({ fileFetcher: fetch })(
        reviewOwner,
        input,
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'GITHUB_MANIFEST_INVALID' });
    expect(fetch).not.toHaveBeenCalled();
  },
);
it('checks all path ancestors, aliases and non-file metadata before any network operation', async () => {
  const base = manifest().files[0]!;
  for (const paths of [
    ['a', 'a-b', 'a/b', 'main.tex'],
    ['A.tex', 'a.tex'],
    ['.env'],
    ['.git/config'],
  ]) {
    const input = {
      repository,
      commit,
      files: paths.map((path) => ({
        ...base,
        path,
        downloadUrl:
          'https://raw.githubusercontent.com/example/private/' +
          commit +
          '/' +
          path,
      })),
    };
    const fetch = vi.fn(async () => Buffer.from('unused'));
    await expect(
      createGitHubFilesFetcher({ fileFetcher: fetch })(
        reviewOwner,
        input,
        signal(),
      ),
    ).rejects.toBeInstanceOf(Error);
    expect(fetch).not.toHaveBeenCalled();
  }
  for (const type of ['symlink', 'submodule', 'dir'])
    expect(() =>
      validateGitHubFilesManifest({
        ...manifest(),
        files: [{ ...base, type }],
      }),
    ).toThrow('GITHUB_MANIFEST_INVALID');
});
it('checks actual Git blob identity/size and bounded manifest bytes with static errors', async () => {
  const mismatch = manifest();
  mismatch.files[0]!.sha = 'b'.repeat(40);
  await expect(
    createGitHubFilesFetcher({ fileFetcher: fetchFile })(
      reviewOwner,
      mismatch,
      signal(),
    ),
  ).rejects.toMatchObject({
    code: 'GITHUB_FILE_MISMATCH',
    message: 'GITHUB_FILE_MISMATCH',
  });
  const wrongSize = manifest();
  wrongSize.files[0]!.size++;
  await expect(
    createGitHubFilesFetcher({ fileFetcher: fetchFile })(
      reviewOwner,
      wrongSize,
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'GITHUB_FILE_MISMATCH' });
  const oversized = manifest();
  oversized.files[0]!.downloadUrl += 'x'.repeat(
    githubFilesMaximumManifestBytes,
  );
  expect(() => validateGitHubFilesManifest(oversized)).toThrow(
    'GITHUB_TOO_LARGE',
  );
  expect(() =>
    validateGitHubFilesManifest({
      ...manifest(),
      files: Array.from({ length: 33 }, () => manifest().files[0]!),
    }),
  ).toThrow('GITHUB_TOO_LARGE');
  const tooManyBytes = manifest();
  tooManyBytes.files[0]!.size = 10 * 1024 * 1024;
  expect(() => validateGitHubFilesManifest(tooManyBytes)).toThrow(
    'GITHUB_TOO_LARGE',
  );
});
it('bounds a stalled handoff with one combined deadline and consumes cancellation', async () => {
  const fetch = vi.fn(async () => new Promise<Buffer>(() => {}));
  await expect(
    createGitHubFilesFetcher({ fileFetcher: fetch, timeoutMs: 20 })(
      reviewOwner,
      manifest(),
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'CANCELLED' });
  const controller = new AbortController();
  controller.abort();
  await expect(
    createGitHubFilesFetcher({ fileFetcher: fetch })(
      reviewOwner,
      manifest(),
      controller.signal,
    ),
  ).rejects.toMatchObject({ code: 'CANCELLED' });
});
it('composes actual prepared files through ordinary intake and review open while retaining selected-file limitations', async () => {
  const project = await createGitHubFilesFetcher({ fileFetcher: fetchFile })(
    reviewOwner,
    manifest(),
    signal(),
  );
  const access = await chatAccessBytes('latex', project.bytes);
  access.project.title = project.title;
  const { extraction, ...snapshot } = access.snapshot;
  expect(extraction?.format).toBe('source_zip');
  const value: IntakeResult = {
    status: 'reused',
    project: access.project,
    snapshot,
    receipt: {
      id: access.snapshot.importId,
      projectId: access.project.id,
      documentId: access.project.documentId,
      snapshotId: access.snapshot.id,
      state: access.snapshot.state,
      createdAt: access.project.createdAt,
      updatedAt: access.project.updatedAt,
      errorCode: null,
    },
  };
  const unavailable = async () => {
    throw Error('UNEXPECTED_REPOSITORY_OPERATION');
  };
  const ordinary = createCitationProjectService({
    async importFile(owner, prepared) {
      expect(owner).toBe(reviewOwner.subject);
      expect(Array.from(prepared.bytes)).toEqual(Array.from(project.bytes));
      return value;
    },
    list: unavailable,
    get: unavailable,
    rename: unavailable,
    delete: unavailable,
    getImport: unavailable,
    getSnapshot: unavailable,
  });
  let clock = 1000;
  const intake = createGitHubIntake({ service: ordinary, now: () => clock });
  const receipt = await intake.importPrepared(reviewOwner, project, signal());
  if (receipt.status === 'needs_target') throw Error('FIXTURE');
  const store = createMemoryChatReviewStore();
  const reviews = createChatReviewService({
    snapshots: {
      async getCurrentReviewSnapshot() {
        return structuredClone(access);
      },
    },
    store,
    provenance: async (actor, ref) =>
      intake.getProvenance(actor, ref.projectId, ref.snapshotId),
  });
  const panel = await reviews.open(
    reviewOwner,
    { projectId: receipt.project.id, snapshotId: receipt.snapshot.id },
    signal(),
  );
  expect(panel.manuscript.origin).toEqual({
    repository,
    commit,
    scope: 'selected-files',
    limitations: project.provenance.limitations,
  });
  const work = await reviews.work(
    reviewOwner,
    { handle: panel.ref.handle },
    signal(),
  );
  const finished = await reviews.record(
    reviewOwner,
    {
      handle: panel.ref.handle,
      expectedVersion: panel.ref.version,
      batchId: work.batch!.id,
      assessments: work.batch!.units.map((unit) => ({
        unitId: unit.id,
        findings: [],
      })),
    },
    signal(),
  );
  expect(finished.state).toBe('partial');
  expect(
    finished.exports.find((e) => e.kind === 'corrected-project-zip')?.label,
  ).toBe('Download project with accepted edits');
  expect(finished.limitations.join(' ')).toContain(
    'Repository-tree completeness',
  );
  const report = await reviews.export(
    reviewOwner,
    { handle: panel.ref.handle, kind: 'review-report' },
    signal(),
  );
  expect(Buffer.from(report.bytes).toString('utf8')).toContain(
    'Repository-tree completeness',
  );
  expect(
    JSON.stringify(
      await store.load(reviewOwner.subject, panel.ref.handle, signal()),
    ),
  ).not.toContain('SYNTHETIC_TEMPORARY_TOKEN');
  clock += 3600001;
  const restarted = createChatReviewService({
    snapshots: {
      async getCurrentReviewSnapshot() {
        return structuredClone(access);
      },
    },
    store,
    provenance: async (actor, ref) =>
      intake.getProvenance(actor, ref.projectId, ref.snapshotId),
  });
  const fresh = await restarted.open(
    reviewOwner,
    { projectId: receipt.project.id, snapshotId: receipt.snapshot.id },
    signal(),
  );
  expect(fresh.manuscript.origin).toBeUndefined();
  expect(fresh.limitations.join(' ')).toContain(
    'Unlisted dependencies and complete repository inventory were not verified.',
  );
  expect(
    fresh.exports.find((e) => e.kind === 'corrected-project-zip')?.label,
  ).toBe('Download project with accepted edits');
});
