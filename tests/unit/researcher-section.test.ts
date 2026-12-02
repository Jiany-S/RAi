import { describe, expect, it } from 'vitest';
import { sourceProposalZip } from '../../src/citation-projects/source-proposal-zip.js';
import { readManualProjectZip } from '../../src/connectors/overleaf-git/zip.js';
import {
  InvalidParagraphSelection,
  prepareCitationParagraphs,
} from '../../src/references/audit/scan.js';

describe('researcher section preparation', () => {
  const original = {
    root: 'main.tex',
    sources: {
      'main.tex':
        '\\documentclass{article}\r\n\\begin{document}\r\n\\input{section}\r\n\\end{document}\r\n',
      'section.tex':
        '\ufeffThe previous paragraph introduces a parser.\r\n\r\n' +
        'A whole paragraph describes its token cache.\r\nIt gives one example.\r\n\r\n' +
        'The next paragraph continues the attribution.\r\n',
      'detached.tex': 'Text unreachable from the main TeX source.',
    },
  };
  const selection = { file: 'section.tex', startLine: 3, endLine: 4 };

  it('keeps the whole paragraph, its canonical ID, draft revision and neighboring context', () => {
    const project = prepareCitationParagraphs(original);
    const scoped = prepareCitationParagraphs(original, 500, selection);
    const paragraph = project.paragraphs.find((unit) =>
      unit.text.startsWith('A whole paragraph'),
    )!;
    expect(scoped.revision).toBe(project.revision);
    expect(scoped.paragraphs).toEqual([paragraph]);
    expect(scoped.selectedCoverage).toMatchObject({
      ...selection,
      projectParagraphs: project.totalParagraphs,
      outsideScope: project.totalParagraphs - 1,
      unavailable: 0,
    });
    expect(paragraph.context).toMatchObject({
      before: 'The previous paragraph introduces a parser.',
      after: 'The next paragraph continues the attribution.',
    });
    expect(
      original.sources['section.tex'].slice(paragraph.start, paragraph.end),
    ).toBe(
      'A whole paragraph describes its token cache.\r\nIt gives one example.',
    );
  });

  it.each([
    { ...selection, startLine: 4 },
    { ...selection, endLine: 3 },
    { ...selection, startLine: 2, endLine: 2 },
    { ...selection, endLine: 203 },
    { ...selection, file: 'detached.tex' },
  ])('rejects the invalid selection %j', (range) => {
    expect(() => prepareCitationParagraphs(original, 500, range)).toThrow(
      InvalidParagraphSelection,
    );
  });

  it('retains unavailable units in the selected denominator', () => {
    const draft = {
      ...original,
      sources: {
        ...original.sources,
        'section.tex': [
          'Previous work is outside scope.',
          '',
          'An exceptionally long paragraph ' + 'x'.repeat(10_100),
          '',
          'One available paragraph.',
          '',
          'Other work is outside scope.',
        ].join('\n'),
      },
    };
    const scoped = prepareCitationParagraphs(draft, 500, {
      ...selection,
      endLine: 5,
    });
    expect(scoped.totalParagraphs).toBe(2);
    expect(scoped.selectedCoverage?.unavailable).toBe(1);
    expect(scoped.paragraphs.map((p) => p.text)).toEqual([
      'One available paragraph.',
    ]);
    expect(scoped.limitations).toContain('section.tex: paragraph-too-large');
  });
});

describe('accepted source ZIP', () => {
  it('round-trips exact UTF-8 bytes including a BOM, CRLF and a non-ASCII path', async () => {
    const files = {
      'sections/démo.tex': '\ufeffCache coûte peu.\r\n',
      'refs.bib': '',
    };
    const archive = await readManualProjectZip(sourceProposalZip(files));
    expect(
      Object.fromEntries(
        archive.files.map((entry) => [entry.path, Buffer.from(entry.bytes)]),
      ),
    ).toEqual(
      Object.fromEntries(
        Object.entries(files).map(([name, text]) => [name, Buffer.from(text)]),
      ),
    );
  });

  it.each([
    { paths: ['part.tex', 'part.tex/sub.tex'] },
    { paths: ['part.tex/sub.tex', 'Part.tex'] },
    { paths: ['Part.tex', 'part.tex'] },
    { paths: ['démo.tex', 'de\u0301mo.tex'] },
    { paths: ['../main.tex'] },
    { paths: ['sub/CON.bib'] },
    { paths: ['sources/source.pdf'] },
  ])('refuses paths that cannot be safely overlaid: $paths', ({ paths }) => {
    expect(() =>
      sourceProposalZip(
        Object.fromEntries(paths.map((path) => [path, 'source'])),
      ),
    ).toThrow('REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE');
  });

  it('rejects an empty proposal, too many files and oversized source copies', () => {
    expect(() => sourceProposalZip({})).toThrow('REVIEW_NO_ACCEPTED_EDITS');
    expect(() =>
      sourceProposalZip(
        Object.fromEntries(
          Array.from({ length: 41 }, (_, index) => [index + '.tex', 'TeX']),
        ),
      ),
    ).toThrow('REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE');
    expect(() =>
      sourceProposalZip({ 'main.tex': 'é'.repeat(1_000_001) }),
    ).toThrow('REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE');
  });
});
