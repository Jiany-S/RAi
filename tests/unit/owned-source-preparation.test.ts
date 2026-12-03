import { expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { prepareSourceFiles } from '../../src/citation-projects/source-preparation.js';
import { readOwnedSourceDraft } from '../../src/citation-projects/review-source.js';
import { ReviewSessions } from '../../src/review-ui/service.js';
import { createOwnedReviewBridge } from '../../src/citation-projects/review-composition.js';
import { sourceReviewAccess, reviewOwner } from '../helpers/owned-review.js';
import { readManualProjectZip } from '../../src/connectors/overleaf-git/zip.js';

const signal = () => new AbortController().signal;
function ordinarySources(reachable = 46, archived = 168) {
  const children = Array.from(
    { length: reachable - 2 },
    (_, i) => 'sections/part-' + i + '.tex',
  );
  return {
    'main.tex':
      '\ufeff\\documentclass{article}\r\n\\begin{document}\r\n' +
      children.map((path) => '\\input{' + path + '}').join('\r\n') +
      '\r\n\\bibliography{refs/library}\r\n\\end{document}\r\n',
    'refs/library.bib':
      '@article{known,title={Known},author={Researcher, A},year={2025}}\r\n',
    ...Object.fromEntries(
      children.map((path, i) => [
        path,
        '\\section{Section ' + i + '}\r\nA claim requiring evidence.\r\n',
      ]),
    ),
    ...Object.fromEntries(
      Array.from({ length: archived }, (_, i) => [
        'archive/old-' + i + '.tex',
        'Historical fragment, outside the active manuscript.\r\n',
      ]),
    ),
  };
}
const files = (sources: Record<string, string>) =>
  Object.entries(sources).map(([path, text]) => ({
    path,
    bytes: Buffer.from(text),
  }));

it('prepares the complete 46-file reachable manuscript from an ordinary archive, preserving exact bytes and reporting exclusions', async () => {
  const original = ordinarySources();
  const access = await sourceReviewAccess(original);
  expect(access.snapshot.extractorVersion).toBe(
    'citation-source-zip@2/yauzl3.4.0',
  );
  expect(access.snapshot.limitations).toContain('SOURCE_UNLINKED_FILES:168');
  const rawHash = createHash('sha256').update(access.archive!).digest('hex');
  const source = await readOwnedSourceDraft(access, signal());
  expect(source.scope).toMatchObject({
    representation: 'reachable-source-zip@2',
    fileCount: 46,
  });
  expect(source.scope.inspectedFiles).toHaveLength(46);
  expect(source.scope.limitations.join(' ')).toContain(
    '168 unlinked TeX/BibTeX files',
  );
  const archive = await readManualProjectZip(access.archive!);
  expect(archive.files).toHaveLength(214);
  expect(source.draft.sources['main.tex']!.startsWith('\ufeff')).toBe(true);
  for (const [path, text] of Object.entries(source.draft.sources)) {
    expect(Buffer.from(text)).toEqual(
      Buffer.from(original[path as keyof typeof original]!),
    );
    expect(path).not.toMatch(/^archive\//);
  }
  expect(createHash('sha256').update(access.archive!).digest('hex')).toBe(
    rawHash,
  );
  const reviews = createOwnedReviewBridge({
    async getCurrentReviewSnapshot() {
      return access;
    },
  });
  try {
    const open = await reviews.open(
      reviewOwner,
      { projectId: access.project.id, snapshotId: access.snapshot.id },
      signal(),
    );
    expect(open.reviewRepresentation).toMatchObject({
      id: 'reachable-source-zip@2',
      parserLimits: { maxSourceFiles: 64 },
    });
    expect(open.source.sourceFiles).toBe(46);
    expect(open.coverage.total).toBe(44);
  } finally {
    reviews.close();
  }
});

it('keeps the standalone 40-file limit and accepts the trusted hosted 64-file boundary', () => {
  const prepared = prepareSourceFiles(files(ordinarySources(64, 0)));
  expect(Object.keys(prepared.draft.sources)).toHaveLength(64);
  const local = new ReviewSessions();
  const hosted = new ReviewSessions({ hostedSourceFiles: true });
  try {
    expect(() => local.open(prepared.draft)).toThrow('INVALID_INPUT');
    const open = hosted.open(prepared.draft);
    expect(open.coverage.total).toBe(62);
    expect(
      hosted.edit({
        sessionId: open.sessionId,
        revision: open.revision,
        generation: open.generation,
        draft: prepared.draft,
      }).revision,
    ).toBe(open.revision);
  } finally {
    local.close();
    hosted.close();
  }
  expect(() => prepareSourceFiles(files(ordinarySources(65, 0)))).toThrow(
    'SOURCE_SELECTION_LIMIT',
  );
});

it('bounds reachable source bytes including paths and never chooses between multiple roots', () => {
  const large = ordinarySources(3, 0);
  large['main.tex'] += 'x'.repeat(1_000_000);
  expect(() => prepareSourceFiles(files(large))).toThrow(
    'SOURCE_SELECTION_LIMIT',
  );
  expect(() =>
    prepareSourceFiles(
      files({
        ...ordinarySources(3, 0),
        'archive/other.tex': '\\documentclass{article}',
      }),
    ),
  ).toThrow('ROOT_SELECTION_REQUIRED');
});

it('refuses a projection that would silently change an ambiguous include and retains missing/cyclic warnings', () => {
  expect(() =>
    prepareSourceFiles(
      files({
        'main.tex': '\\documentclass{article}\\input{sections/start}',
        'sections/start.tex': '\\input{part}',
        'part.tex': 'Root-relative candidate.',
        'sections/part.tex': 'File-relative candidate.',
      }),
    ),
  ).toThrow('SOURCE_SCOPE_AMBIGUOUS');
  const prepared = prepareSourceFiles(
    files({
      'main.tex': '\\documentclass{article}\\input{child}',
      'child.tex': '\\input{main}\\input{missing}',
    }),
  );
  expect(prepared.project.warnings.map((w) => w.code)).toEqual(
    expect.arrayContaining(['INCLUDE_CYCLE', 'MISSING_INCLUDE']),
  );
});

it('retains the legacy all-file draft and revision for saved approvals instead of reinterpreting old receipts', async () => {
  const access = await sourceReviewAccess(ordinarySources(3, 1));
  access.snapshot.extractorVersion = 'citation-source-zip@1/yauzl3.4.0';
  const source = await readOwnedSourceDraft(access, signal());
  expect(source.scope.representation).toBe('original-source-zip@1');
  expect(source.scope.fileCount).toBe(4);
  expect(source.draft.sources).toHaveProperty('archive/old-0.tex');
  const prepared = prepareSourceFiles(
    files(ordinarySources(3, 1)),
    'original-source-zip@1',
  );
  expect(source.draft).toEqual(prepared.draft);
  expect(() =>
    prepareSourceFiles(files(ordinarySources()), 'original-source-zip@1'),
  ).toThrow('SOURCE_SELECTION_LIMIT');
});
