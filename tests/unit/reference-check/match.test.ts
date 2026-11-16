import { describe, expect, it } from 'vitest';
import {
  matchRecord,
  matchCandidates,
  referenceFromBibtex,
  normalizeText,
} from '../../../src/references/match/index.js';
import type { ReferenceEntry } from '../../../src/references/match/index.js';
import type { ResolvedRecord } from '../../../src/connectors/resolver.js';

const entry: ReferenceEntry = {
  title: 'Attention Is All You Need',
  authors: ['Ashish Vaswani', 'Noam Shazeer'],
  year: 2017,
  venue: 'NeurIPS',
  doi: '10.48550/arxiv.1706.03762',
  arxivId: '1706.03762',
};
const record: ResolvedRecord = {
  title: entry.title!,
  authors: [...entry.authors!],
  year: 2017,
  venue: 'NeurIPS',
  doi: entry.doi!,
  arxivId: entry.arxivId!,
  type: 'conference',
  source: 'synthetic',
  sourceUrl: 'https://example.org/record',
  retrievedAt: '2026-11-15T12:00:00Z',
};
describe('reference-check/match', () => {
  it.each(['textit', 'textbf', 'mathrm', 'textrm'])(
    'keeps the argument of a longer control word %s',
    (command) => {
      const title = '\\' + command + '{BERT}';
      expect(normalizeText(title)).toBe('bert');
      expect(
        matchRecord(
          { title, authors: ['Jacob Devlin'], year: 2019 },
          {
            ...record,
            title: 'BERT',
            authors: ['Jacob Devlin'],
            year: 2019,
            doi: null,
            arxivId: null,
          },
        ).classification,
      ).toBe('match');
      expect(
        matchRecord(
          { title: 'BERT', authors: ['Jacob \\' + command + '{Devlin}'] },
          {
            ...record,
            title: 'BERT',
            authors: ['Jacob Devlin'],
            doi: null,
            arxivId: null,
          },
        ).fields.authors.status,
      ).toBe('agree');
    },
  );
  it.each([
    String.raw`Garc{\'i}a`,
    String.raw`Garc\'ia`,
    String.raw`Garc\'{i}a`,
  ])('retains symbolic accent normalization %s', (value) => {
    expect(normalizeText(value)).toBe('garcia');
  });
  it.each([String.raw`\v{S}imek`, String.raw`\v Simek`, String.raw`\c{S}imek`])(
    'retains complete alphabetic accents %s',
    (value) => {
      expect(normalizeText(value)).toBe('simek');
    },
  );
  it.each(['\n', '\r\n', '\r'])(
    'reads RC-07 inter-atom comments with %j newlines',
    (newline) => {
      const reference = referenceFromBibtex({
        fields: [
          {
            name: 'title',
            expression:
              '{Long} % preserved comment' +
              newline +
              ' # % another comment' +
              newline +
              ' { Title}',
          },
          { name: 'author', expression: '{Jacob Devlin}' },
          { name: 'year', expression: '2019' },
        ],
      });
      expect(reference.title).toBe('Long Title');
      expect(
        matchRecord(reference, {
          ...record,
          title: 'Long Title',
          authors: ['Jacob Devlin'],
          year: 2019,
          doi: null,
          arxivId: null,
        }).classification,
      ).toBe('match');
    },
  );
  it('retains percent characters inside literal atoms and skips trailing comments', () => {
    expect(
      referenceFromBibtex({
        fields: [
          {
            name: 'title',
            expression: '{100%} # " complete%" % trailing comment',
          },
        ],
      }).title,
    ).toBe('100% complete%');
  });
  const cases: {
    name: string;
    entry?: Partial<ReferenceEntry>;
    record?: Partial<ResolvedRecord>;
    expected: string;
    field?: string;
  }[] = [
    { name: 'all fields agree', expected: 'match' },
    {
      name: 'case and punctuation',
      entry: { title: 'ATTENTION: is all you need!' },
      expected: 'match',
    },
    {
      name: 'LaTeX title braces',
      entry: { title: '{Attention} Is {All} You Need' },
      expected: 'match',
    },
    {
      name: 'reordered title words',
      entry: { title: 'All You Need Is Attention' },
      expected: 'match',
    },
    {
      name: 'preprint versus publication year',
      record: { year: 2018 },
      expected: 'match-with-differences',
      field: 'year',
    },
    {
      name: 'two-year discrepancy',
      record: { year: 2019 },
      expected: 'match-with-differences',
      field: 'year',
    },
    {
      name: 'author order',
      record: { authors: ['Noam Shazeer', 'Ashish Vaswani'] },
      expected: 'match',
    },
    {
      name: 'initials',
      record: { authors: ['N. Shazeer', 'A. Vaswani'] },
      expected: 'match',
    },
    {
      name: 'inverted names',
      entry: { authors: ['Vaswani, Ashish', 'Shazeer, Noam'] },
      expected: 'match',
    },
    {
      name: 'et al',
      entry: { authors: ['Ashish Vaswani', 'et al.'] },
      expected: 'match',
    },
    {
      name: 'inline et al',
      entry: { authors: ['Ashish Vaswani et al.'] },
      expected: 'match',
    },
    {
      name: 'BibTeX others',
      entry: { authors: ['Ashish Vaswani', 'others'] },
      expected: 'match',
    },
    {
      name: 'accented surnames',
      entry: { authors: ['José García'] },
      record: { authors: ['J. Garcia'] },
      expected: 'match',
    },
    {
      name: 'LaTeX accents',
      entry: { authors: ["Garc{\\'i}a, Jose"] },
      record: { authors: ['Jose Garcia'] },
      expected: 'match',
    },
    {
      name: 'abbreviated venue',
      entry: { venue: 'ICML' },
      record: { venue: 'International Conference on Machine Learning' },
      expected: 'match',
    },
    {
      name: 'venue differs',
      record: { venue: 'arXiv' },
      expected: 'match-with-differences',
      field: 'venue',
    },
    {
      name: 'DOI URL normalization',
      entry: { doi: 'https://doi.org/10.48550/ARXIV.1706.03762' },
      expected: 'match',
    },
    {
      name: 'arxiv version normalization',
      entry: { arxivId: 'https://arxiv.org/abs/1706.03762v7' },
      expected: 'match',
    },
    {
      name: 'wrong DOI with corroborated authors/title',
      entry: { doi: '10.1234/swapped' },
      expected: 'match-with-differences',
      field: 'identifiers',
    },
    {
      name: 'same title different authors and no identifiers',
      entry: { doi: '', arxivId: '' },
      record: { authors: ['Jane Doe'] },
      expected: 'no-match',
    },
    {
      name: 'title only with missing authors',
      entry: { authors: [], doi: '', arxivId: '' },
      expected: 'no-match',
    },
    {
      name: 'title year venue without author evidence',
      record: { authors: [], doi: null, arxivId: null },
      expected: 'no-match',
    },
    {
      name: 'swapped DOI points at a different paper',
      record: { title: 'A Study of Insects', authors: ['Jane Doe'] },
      expected: 'no-match',
    },
    {
      name: 'exact DOI and agreeing authors despite corrupt title',
      record: { title: 'A Study of Insects' },
      expected: 'match-with-differences',
      field: 'title',
    },
    {
      name: 'unknown venue does not invent a difference',
      record: { venue: null },
      expected: 'match',
    },
    {
      name: 'unknown year does not invent a difference',
      record: { year: null },
      expected: 'match',
    },
    {
      name: 'unrelated record',
      record: {
        title: 'A Study of Insects',
        authors: ['Jane Doe'],
        doi: '10.1234/other',
        arxivId: '2601.12345',
      },
      expected: 'no-match',
    },
    {
      name: 'same authors alone not enough',
      entry: { title: '', doi: '', arxivId: '' },
      expected: 'no-match',
    },
    {
      name: 'empty metadata not enough',
      entry: { title: '', authors: [], doi: '', arxivId: '' },
      expected: 'no-match',
    },
  ];
  it.each(cases)('$name', (value) => {
    const input = { ...entry, ...value.entry } as ReferenceEntry;
    const result = matchRecord(input, { ...record, ...value.record });
    expect(result.classification).toBe(value.expected);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(1);
    if (value.field) expect(result.differences).toContain(value.field);
  });
  it('reports unknown fields separately and tolerates one year with half credit', () => {
    const value = matchRecord(entry, { ...record, year: 2018, venue: null });
    expect(value.fields.year.score).toBe(0.5);
    expect(value.unknownFields).toContain('venue');
    expect(value.differences).not.toContain('venue');
  });
  it('is deterministic, ranks candidates, and does not mutate inputs', () => {
    const input = structuredClone(entry),
      candidate = structuredClone(record);
    expect(
      matchCandidates(input, [
        {
          ...candidate,
          title: 'Unrelated',
          authors: [],
          doi: null,
          arxivId: null,
        },
        candidate,
      ])[0]?.record,
    ).toEqual(record);
    expect(input).toEqual(entry);
    expect(candidate).toEqual(record);
  });
  it('reads the RC-07 parsed field shape, literal concatenations and surnames', () => {
    const fields = [
      ['title', '{Attention} # " Is All You Need"'],
      ['author', '{Vaswani, Ashish and Shazeer, Noam}'],
      ['year', '2017'],
      ['booktitle', '{NeurIPS}'],
      ['doi', '{10.48550/arxiv.1706.03762}'],
    ].map(([name, expression]) => ({ name: name!, expression: expression! }));
    expect(
      matchRecord(referenceFromBibtex({ fields }), record).classification,
    ).toBe('match');
  });
  it('does not expand string macros or execute TeX', () => {
    expect(
      referenceFromBibtex({
        fields: [
          { name: 'title', expression: 'customMacro' },
          { name: 'author', expression: '{\\input{secret}}' },
        ],
      }),
    ).toEqual({ authors: ['\\input{secret}'] });
  });
});
