import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  manuscriptFilesLimits,
  prepareManuscriptFiles,
} from '../../src/chatgpt-review/manuscript-files.js';
import type { SelectedManuscriptFiles } from '../../src/chatgpt-review/manuscript-files.js';
import { readProjectArchive } from '../../src/chatgpt-review/project-archive.js';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { createMemoryChatReviewStore } from '../../src/chatgpt-review/state.js';
import { readManualProjectZip } from '../../src/connectors/overleaf-git/zip.js';
import { prepareSourceFiles } from '../../src/citation-projects/source-preparation.js';
import { chatAccessBytes } from '../helpers/chatgpt-review.js';
import { pdfFixture } from '../helpers/document-extract.js';
import { reviewOwner, sourceZip } from '../helpers/owned-review.js';

const signal = () => new AbortController().signal;
const sha256 = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const root =
  '\ufeff\\documentclass{article}\r\n\\begin{document}\r\nEarlier result % exact comment\r\nrequires attribution. Café.\r\n\\end{document}\r\n';
const file = (filename: string, text: string | Uint8Array = root) => ({
  filename,
  bytes: typeof text === 'string' ? Buffer.from(text) : text,
});

it('wraps an ordinary standalone TeX file without altering BOM, CRLF, comments or source paths', async () => {
  const original = file('paper draft.tex');
  const result = await prepareManuscriptFiles({ files: [original] }, signal());
  expect(result).toMatchObject({
    filename: 'selected-manuscript.zip',
    inputKind: 'selected-files',
    mediaType: 'application/zip',
    state: 'ready',
    issues: [],
    fileCount: 1,
    sourceHashes: [
      {
        filename: original.filename,
        sha256: sha256(original.bytes),
        byteLength: original.bytes.byteLength,
      },
    ],
  });
  const entries = await readProjectArchive(result.bytes, signal());
  expect(entries.map((entry) => entry.path)).toEqual(['paper draft.tex']);
  expect(Buffer.from(entries[0]!.bytes)).toEqual(original.bytes);
  const observed = await readManualProjectZip(result.bytes, {
    signal: signal(),
  });
  expect(prepareSourceFiles(observed.files).draft.sources).toEqual({
    'paper draft.tex': root,
  });
  // The caller's buffer is not lent to the later owned import.
  original.bytes.fill(0);
  expect(Buffer.from(entries[0]!.bytes).toString('utf8')).toBe(root);
});

it('preserves original selected TeX/BibTeX, custom styles and binary assets in one deterministic ZIP', async () => {
  const files = [
    file(
      'paper/main.tex',
      '\\documentclass{article}\r\n\\usepackage{custom}\r\n\\begin{document}\r\n\\input{sections/method}\r\n\\bibliography{refs/library}\r\n\\end{document}\r\n',
    ),
    file('paper/sections/method.tex', 'Earlier method \\cite{known}.\r\n'),
    file(
      'paper/refs/library.bib',
      '@article{known,title={Known},author={Researcher, A},year={2026}}\r\n',
    ),
    file('paper/custom.sty', '\\ProvidesPackage{custom}\r\n'),
    file('paper/figures/chart space.png', Uint8Array.of(0, 255, 3, 128)),
    file('paper/.gitignore', new Uint8Array()),
  ];
  const first = await prepareManuscriptFiles({ files }, signal());
  const second = await prepareManuscriptFiles(
    { files: [...files].reverse() },
    signal(),
  );
  expect(first.state).toBe('ready');
  expect(Buffer.from(second.bytes)).toEqual(Buffer.from(first.bytes));
  const archived = await readProjectArchive(first.bytes, signal());
  expect(archived).toHaveLength(files.length);
  for (const original of files)
    expect(
      Buffer.from(
        archived.find((entry) => entry.path === original.filename)!.bytes,
      ),
    ).toEqual(Buffer.from(original.bytes));
  expect(first.limitations.join(' ')).toContain('without compilation');
  expect(first.limitations.join(' ')).toContain('Unlisted dependencies');
});

it('passes an ordinary ZIP and PDF intact while keeping extraction separate', async () => {
  const zip = sourceZip({ 'original/main.tex': root });
  const archived = await prepareManuscriptFiles(
    { files: [file('ordinary-source.zip', zip)] },
    signal(),
  );
  expect(archived.inputKind).toBe('zip');
  expect(archived.state).toBe('ready');
  expect(Buffer.from(archived.bytes)).toEqual(zip);
  const pdf = pdfFixture(['An ordinary synthetic manuscript.']);
  const manuscript = await prepareManuscriptFiles(
    { files: [file('ordinary.pdf', pdf)] },
    signal(),
  );
  expect(manuscript).toMatchObject({
    inputKind: 'pdf',
    mediaType: 'application/pdf',
    state: 'ready',
    issues: [],
  });
  expect(Buffer.from(manuscript.bytes)).toEqual(Buffer.from(pdf));
  expect(manuscript.limitations.join(' ')).toContain('not been extracted');
});

it('reports missing TeX and bibliography dependencies and retains them in reopened review/export', async () => {
  const original = file(
    'main.tex',
    '\\documentclass{article}\n\\begin{document}\nEarlier result requires attribution.\n\\input{sections/missing}\n\\bibliography{refs/missing}\n\\end{document}\n',
  );
  const prepared = await prepareManuscriptFiles(
    { files: [original] },
    signal(),
  );
  expect(prepared.state).toBe('partial');
  expect(prepared.issues).toEqual([
    expect.objectContaining({
      code: 'MISSING_INCLUDE',
      file: 'main.tex',
      line: 4,
      column: 1,
      reference: '\\input{sections/missing}',
    }),
    expect.objectContaining({
      code: 'MISSING_BIBLIOGRAPHY',
      file: 'main.tex',
      line: 5,
      column: 1,
      reference: '\\bibliography{refs/missing}',
    }),
  ]);
  expect(
    Buffer.from((await readProjectArchive(prepared.bytes, signal()))[0]!.bytes),
  ).toEqual(Buffer.from(original.bytes));
  const access = await chatAccessBytes('latex', prepared.bytes);
  expect(access.snapshot.state).toBe('partial');
  expect(access.snapshot.limitations).toEqual(
    expect.arrayContaining([
      'LATEX_MISSING_INCLUDE',
      'LATEX_MISSING_BIBLIOGRAPHY',
    ]),
  );
  const deps = {
    store: createMemoryChatReviewStore(),
    snapshots: {
      async getCurrentReviewSnapshot() {
        return structuredClone(access);
      },
    },
  };
  const opened = await createChatReviewService(deps).open(
    reviewOwner,
    { projectId: access.project.id, snapshotId: access.snapshot.id },
    signal(),
  );
  const resumedService = createChatReviewService(deps);
  const resumed = await resumedService.panel(
    reviewOwner,
    { handle: opened.ref.handle },
    signal(),
  );
  expect(resumed.limitations).toContain('LATEX_MISSING_INCLUDE');
  expect(resumed.limitations).toContain('LATEX_MISSING_BIBLIOGRAPHY');
  expect(resumed.limitations.join(' ')).toContain('only imported files');
  const report = await resumedService.export(
    reviewOwner,
    { handle: opened.ref.handle, kind: 'review-report' },
    signal(),
  );
  expect(Buffer.from(report.bytes).toString('utf8')).toContain(
    'LATEX_MISSING_BIBLIOGRAPHY',
  );
});

it.each([
  [file('sections/results.tex', 'A supplied section fragment.\n')],
  [file('first.tex'), file('second.tex')],
  [file('references.bib', '@article{known,title={Known}}\n')],
])(
  'keeps safe incomplete selections recoverable without inventing a root',
  async (...files) => {
    const result = await prepareManuscriptFiles({ files }, signal());
    expect(result.state).toBe('needs-input');
    expect(result.issues).toEqual([
      expect.objectContaining({ code: 'ROOT_SELECTION_REQUIRED' }),
    ]);
    const entries = await readProjectArchive(result.bytes, signal());
    expect(entries.map((entry) => entry.path).sort()).toEqual(
      files.map((entry) => entry.filename).sort(),
    );
  },
);

it.each([
  Uint8Array.of(0xc0, 0xaf),
  Uint8Array.of(0xed, 0xa0, 0x80),
  Buffer.from(root + '\0'),
  Buffer.from('version https://git-lfs.github.com/spec/v1\noid sha256:abc\n'),
])(
  'rejects invalid UTF-8, NUL and unresolved LFS text before import',
  async (bytes) => {
    await expect(
      prepareManuscriptFiles({ files: [file('main.tex', bytes)] }, signal()),
    ).rejects.toMatchObject({ code: 'MANUSCRIPT_SOURCE_ENCODING' });
    await expect(
      prepareManuscriptFiles({ files: [file('refs.bib', bytes)] }, signal()),
    ).rejects.toMatchObject({ code: 'MANUSCRIPT_SOURCE_ENCODING' });
  },
);

it.each([
  '../main.tex',
  '/main.tex',
  'C:/main.tex',
  'folder\\main.tex',
  './main.tex',
  'folder//main.tex',
  'folder/../main.tex',
  '%2e%2e/main.tex',
  'main.tex\0',
  '.git/config',
  'paper/.HG/config',
  '.env',
  'paper/.env.production',
  'paper/CON.tex',
  'paper/LPT1.png',
  'paper/main.tex.',
  ' main.tex',
  'paper/figure?.png',
  'bad\ud800.tex',
  '.hidden/main.tex',
])('refuses unsafe selected path %s without rewriting it', async (filename) => {
  await expect(
    prepareManuscriptFiles({ files: [file(filename)] }, signal()),
  ).rejects.toMatchObject({ code: 'UNSAFE_MANUSCRIPT_PATH' });
});

it.each([
  ['main.tex', 'main.tex'],
  ['Main.tex', 'main.tex'],
  ['caf\u00e9.tex', 'cafe\u0301.tex'],
  ['folder', 'folder/main.tex'],
  ['folder/main.tex', 'Folder'],
])('refuses duplicate aliases and file-directory conflicts', async (a, b) => {
  await expect(
    prepareManuscriptFiles({ files: [file(a), file(b)] }, signal()),
  ).rejects.toMatchObject({ code: 'MANUSCRIPT_PATH_CONFLICT' });
});

it('rejects oversized selected sets, aggregate bytes and envelopes exceeding the owned upload bound', async () => {
  await expect(
    prepareManuscriptFiles(
      {
        files: Array.from({ length: manuscriptFilesLimits.files + 1 }, (_, i) =>
          file('fragment-' + i + '.tex'),
        ),
      },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'MANUSCRIPT_FILES_TOO_LARGE' });
  await expect(
    prepareManuscriptFiles(
      {
        files: [
          file('asset.bin', new Uint8Array(manuscriptFilesLimits.bytes + 1)),
        ],
      },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'MANUSCRIPT_FILES_TOO_LARGE' });
  await expect(
    prepareManuscriptFiles(
      {
        files: [file('asset.bin', new Uint8Array(manuscriptFilesLimits.bytes))],
      },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'MANUSCRIPT_FILES_TOO_LARGE' });
});

it('rejects invalid input and cancellation with static errors', async () => {
  for (const input of [
    null,
    {},
    { files: [] },
    { files: [file('a.tex', root), {}] },
  ])
    await expect(
      prepareManuscriptFiles(input as SelectedManuscriptFiles, signal()),
    ).rejects.toMatchObject({ code: 'INVALID_MANUSCRIPT_FILES' });
  const controller = new AbortController();
  controller.abort();
  await expect(
    prepareManuscriptFiles({ files: [file('main.tex')] }, controller.signal),
  ).rejects.toMatchObject({ code: 'CANCELLED' });
});

it('rejects unsafe or corrupt original ZIPs and mismatched PDF bytes', async () => {
  const corrupt = sourceZip({ 'main.tex': root });
  const changed = corrupt.indexOf(Buffer.from(root)) + 10;
  corrupt[changed] = corrupt[changed]! ^ 1;
  for (const bytes of [
    sourceZip({ 'main.tex': root, '.git/config': 'private' }),
    sourceZip({ 'main.tex': root, 'Main.tex': root }),
    corrupt,
    Buffer.from('not a ZIP'),
  ])
    await expect(
      prepareManuscriptFiles({ files: [file('source.zip', bytes)] }, signal()),
    ).rejects.toMatchObject({ code: 'MANUSCRIPT_ARCHIVE_INVALID' });
  await expect(
    prepareManuscriptFiles({ files: [file('draft.pdf', root)] }, signal()),
  ).rejects.toMatchObject({ code: 'MANUSCRIPT_FORMAT_UNSUPPORTED' });
});

it('refuses mixed project ZIPs while preserving PDF assets alongside a source manuscript', async () => {
  await expect(
    prepareManuscriptFiles(
      {
        files: [
          file('main.tex'),
          file('other.zip', sourceZip({ 'a.tex': root })),
        ],
      },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'MANUSCRIPT_FORMAT_UNSUPPORTED' });
  const asset = file(
    'figures/diagram.pdf',
    pdfFixture(['An illustrative asset.']),
  );
  const result = await prepareManuscriptFiles(
    { files: [file('main.tex'), asset] },
    signal(),
  );
  expect(result.state).toBe('ready');
  expect(
    Buffer.from(
      (await readProjectArchive(result.bytes, signal())).find(
        (entry) => entry.path === asset.filename,
      )!.bytes,
    ),
  ).toEqual(Buffer.from(asset.bytes));
});
