import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  projectPaper,
  paperBundle,
  paperIdentitySchema,
  sectionChoices,
} from '../../src/citation-projects/supporting-papers.js';
import { prepareCitationParagraphs } from '../../src/references/audit/scan.js';
import { pdfFixture } from '../helpers/document-extract.js';
const signal = () => new AbortController().signal;
const identity = {
  title: 'Synthetic supporting paper',
  authors: ['Tester, Alex'],
  year: 2026,
  doi: '10.5555/rai.synthetic.test',
  arxivId: null,
  basis: 'researcher-supplied' as const,
};
it('offers normal section choices beyond the former 500-paragraph limit', () => {
  const text =
    '\\documentclass{article}\n\\begin{document}\n' +
    Array.from(
      { length: 520 },
      (_, i) => 'A complete synthetic paragraph ' + i + '.\n\n',
    ).join('') +
    '\\section{Final section}\nThe final paragraph remains selectable.\n\n\\end{document}';
  const draft = { root: 'main.tex', sources: { 'main.tex': text } };
  const final = sectionChoices(draft).find((choice) =>
    choice.label.startsWith('Final section'),
  );
  expect(final).toBeDefined();
  expect(
    prepareCitationParagraphs(draft, 1000, final!.selection).paragraphs[0]
      ?.text,
  ).toContain('final paragraph');
});
it('projects exact physical pages and binds PDF/config/text hashes without inference', async () => {
  const bytes = pdfFixture([
    'The supplied method uses a bounded cache.',
    'A second page.',
  ]);
  const projection = await projectPaper(bytes, signal());
  expect(projection.status).toBe('complete');
  expect(projection.rawHash).toBe(
    createHash('sha256').update(bytes).digest('hex'),
  );
  expect(projection.pages.map((p) => p.page)).toEqual([1, 2]);
  for (const page of projection.pages)
    expect(page.textHash).toBe(
      createHash('sha256')
        .update(projection.extraction!.text.slice(page.start, page.end))
        .digest('hex'),
    );
  const bundle = paperBundle([
    {
      id: '10000000-0000-4000-8000-000000000001',
      filename: 'paper.pdf',
      rawHash: projection.rawHash,
      byteLength: bytes.length,
      identity,
      projection,
      createdAt: '2026-12-03T00:00:00Z',
    },
  ]);
  expect(bundle.documents.map((d) => d.page)).toEqual([1, 2]);
  expect(bundle.records[0]?.source).toBe('researcher-supplied');
});
it('keeps bounded, empty-page and unreadable outcomes honest and recoverable', async () => {
  const partial = await projectPaper(
    pdfFixture(['Readable page', '', 'Third page']),
    signal(),
    2,
  );
  expect(partial.status).toBe('partial');
  expect(partial.extraction?.pageCoverage).toEqual({
    totalPages: 3,
    processedPages: [1, 2],
    emptyPages: [2],
  });
  expect(partial.pages.map((p) => p.page)).toEqual([1]);
  const empty = await projectPaper(pdfFixture(['']), signal());
  expect(empty.status).toBe('unavailable');
  expect(empty.errorCode).toBe('SCANNED_OR_EMPTY');
  expect(empty.pages).toEqual([]);
  const encrypted = await projectPaper(
    pdfFixture(['Private'], { password: 'secret' }),
    signal(),
  );
  expect(encrypted.status).toBe('unavailable');
  expect(encrypted.errorCode).toBe('PDF_ENCRYPTED');
});
it('does not fabricate a work identity from a filename or incomplete identifier', () => {
  expect(
    paperIdentitySchema.safeParse({ ...identity, doi: null }).success,
  ).toBe(false);
  expect(
    paperIdentitySchema.safeParse({
      ...identity,
      doi: null,
      arxivId: '2401.12345',
    }).success,
  ).toBe(false);
  expect(
    paperIdentitySchema.safeParse({
      ...identity,
      doi: 'https://doi.org/10.5555/TEST',
    }).data?.doi,
  ).toBe('10.5555/test');
});
it('derives whole-paragraph CRLF scope and separates repeated heading occurrences', () => {
  const draft = {
    root: 'main.tex',
    sources: {
      'main.tex':
        '\\documentclass{article}\r\n\\begin{document}\r\n\\input{body}\r\n\\end{document}\r\n',
      'body.tex':
        '\\section{Method}\r\nFirst example claim.\r\n\r\nSecond example claim.\r\n\r\n\\section{Results}\r\nIntervening results claim.\r\n\r\n\\section{Method}\r\nThird example claim.\r\n\r\nFourth example claim.\r\n',
    },
  };
  const choices = sectionChoices(draft),
    sections = choices.filter((c) => c.label === 'Method · 2 paragraphs');
  expect(sections).toHaveLength(2);
  for (const choice of choices) {
    const prepared = prepareCitationParagraphs(draft, 500, choice.selection);
    expect(prepared.paragraphs.length).toBeGreaterThan(0);
  }
  expect(
    prepareCitationParagraphs(
      draft,
      500,
      sections[0]!.selection,
    ).paragraphs.some((p) => p.text.includes('Intervening')),
  ).toBe(false);
});
