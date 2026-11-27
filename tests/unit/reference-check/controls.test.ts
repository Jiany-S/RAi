import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sanityVerdicts } from '../../../evals/baselines/reference-check/sanity.js';
import { buildSplit } from '../../../evals/benchmarks/reference-check/build.js';
import { renderEntry } from '../../../evals/benchmarks/reference-check/blind/keys.js';
import {
  applyControls,
  assertSameErrors,
  benignVariants,
  isConfirmed,
  loadControlConfirmations,
  renderBenign,
  selectControls,
  transferSpotCheck,
} from '../../../evals/benchmarks/reference-check/controls/index.js';
import {
  applicableControlsIndexes,
  indexed,
  queries,
} from '../../../evals/benchmarks/reference-check/controls/metadata.js';
import type { IndexedWork } from '../../../evals/benchmarks/reference-check/controls/metadata.js';
import { readSources } from '../../../evals/benchmarks/reference-check/inject/cli.js';
import {
  combineSnapshots,
  createCaptureCache,
  createReplayCache,
} from '../../../evals/benchmarks/reference-check/run/cache.js';
import { matchRun } from '../../../evals/benchmarks/reference-check/score/match.js';
import { formatReport } from '../../../evals/benchmarks/reference-check/score/report.js';
import { summarise } from '../../../evals/benchmarks/reference-check/score/summary.js';
import type { ResolverIndex } from '../../../evals/benchmarks/reference-check/run/types.js';
import { goldManifestSchema } from '../../../evals/benchmarks/reference-check/schema.js';
import { parse } from '../../../src/references/bibtex/index.js';

const created = '2026-09-07';
const known = { title: 'Focused academic work', doi: '', arxiv: '2608.12345' };
const indexedPaper: IndexedWork = {
  title: known.title,
  doi: '10.1234/published',
  arxiv: null,
  published: '2026-09-21',
  publicationYear: 2026,
  publishedVersion: true,
};
const indexedArxiv: IndexedWork = {
  ...indexedPaper,
  doi: '',
  arxiv: known.arxiv,
  published: '2026-08-20',
  publicationYear: 2025,
  publishedVersion: false,
};

const confirmationRow = {
  paper: '2608.31046',
  key: 'r001',
  decision: 'confirmed',
} as const;

async function withConfirmationPath(
  split: 'development' | 'validation' | undefined,
  check: (path: string) => Promise<void>,
) {
  const dir = await mkdtemp(join(tmpdir(), 'ev06-confirmation-'));
  const path = join(dir, 'confirmations.json');
  try {
    if (split)
      await writeFile(
        path,
        JSON.stringify({
          schema: 'hard-control-confirmation@1',
          split,
          rows: [confirmationRow],
        }),
      );
    await check(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe('control confirmations by split', () => {
  it.each(['development', 'validation'] as const)(
    'accepts a matching %s file',
    async (split) => {
      await withConfirmationPath(split, async (path) => {
        const rows = await loadControlConfirmations(path, split);
        expect(rows.get('2608.31046/r001')).toEqual(confirmationRow);
      });
    },
  );

  it('refuses a file whose declared split differs from the build', async () => {
    await withConfirmationPath('development', async (path) => {
      await expect(
        loadControlConfirmations(path, 'validation'),
      ).rejects.toThrow('EV06_CONFIRMATION_SPLIT_MISMATCH');
    });
  });

  it('confirms no unverifiable entries when the file is missing', async () => {
    await withConfirmationPath(undefined, async (path) => {
      const rows = await loadControlConfirmations(path, 'validation');
      expect(rows.size).toBe(0);
      expect(isConfirmed(rows.get('2608.31046/r001'))).toBe(false);
    });
  });
});

async function fixture() {
  const papers = ['paper-a', 'paper-b'].map((name) => ({
    id: 'fixture-' + name,
    version: 1,
    split: 'development' as const,
  }));
  const built = await buildSplit(
    { seed: 20261115, papers },
    {
      split: 'development',
      injectLimits: { minErrors: 4, maxErrors: 6, maxModifiedShare: 0.5 },
      load: async ({ id }) => ({
        sources: await readSources(
          join(import.meta.dirname, 'fixtures', id.slice(8)),
        ),
      }),
    },
  );
  const paper = built[0]!;
  if (!paper.ok) throw new Error(paper.code);
  const bib = Object.keys(paper.v2.files).find((file) =>
    file.endsWith('.bib'),
  )!;
  const tex = Object.keys(paper.v2.files).find((file) =>
    paper.v2.files[file]!.includes('\\end{document}'),
  )!;
  const newline = paper.v2.files[bib]!.includes('\r\n') ? '\r\n' : '\n';
  const entries = [
    '@book{evbook, title={Focused academic work}, author={A One}, year=2025}',
    '@techreport{evreport, title={Unverifiable work}, author={A One}, year=2024}',
    '@article{evextra, title={Unmodified title}, author={A One and B Two and C Three and D Four}, year=2026}',
  ];
  const next = {
    ...paper,
    v2: {
      files: {
        ...paper.v2.files,
        [bib]:
          paper.v2.files[bib] +
          newline +
          entries
            .map((value) => renderEntry(entry(value), newline))
            .join(newline) +
          newline,
        [tex]: paper.v2.files[tex]!.replace(
          '\\end{document}',
          '\\cite{evbook,evreport,evextra}\n\\end{document}',
        ),
      },
      manifest: {
        ...paper.v2.manifest,
        items: [
          ...paper.v2.manifest.items,
          ...['evbook', 'evreport', 'evextra'].map((key) => ({
            id: key,
            kind: 'control' as const,
            location: { file: tex, line: 1, column: 1 },
            citeKey: key,
            original: null,
            injected: null,
            goldRepair: { action: 'none' as const },
          })),
        ],
      },
    },
  };
  return { next, bib };
}

function entry(source: string) {
  const parsed = parse(source);
  if (!parsed.ok) throw new Error(parsed.error.code);
  return parsed.document.entries[0]!;
}

describe('EV-06 controls', () => {
  it('includes arXiv for an arXiv identifier or absence of a DOI', () => {
    const wanted = ['crossref', 'openalex'];
    expect(
      applicableControlsIndexes({ ...known, arxiv: null, doi: '10.1234/work' }),
    ).toEqual(wanted);
    expect(
      applicableControlsIndexes({ ...known, doi: '10.1234/work' }),
    ).toEqual([...wanted, 'arxiv']);
    expect(applicableControlsIndexes({ ...known, arxiv: null })).toEqual([
      ...wanted,
      'arxiv',
    ]);
  });
  it('edits only an intended benign field and keeps the injected errors and V0', async () => {
    const { next, bib } = await fixture();
    const selection = selectControls(next, created);
    const book = selection.candidates.find(
      ({ control }) => control.citeKey === 'evbook',
    )!;
    const report = selection.candidates.find(
      ({ control }) => control.citeKey === 'evreport',
    )!;
    expect(book).toBeDefined();
    expect(report).toBeDefined();
    const author = selection.candidates.find(
      ({ control }) => control.citeKey === 'evextra',
    )!;
    const selected = { ...selection, candidates: [book, report, author] };
    type Answer = ReturnType<typeof indexed>;
    const finished = applyControls(
      next,
      created,
      selected,
      new Map([
        [
          book,
          new Map<ResolverIndex, Answer>([
            ['crossref', { status: 'found', work: indexedPaper }],
            ['openalex', { status: 'not-found' }],
          ]),
        ],
        [
          report,
          new Map<ResolverIndex, Answer>([
            ['crossref', { status: 'not-found' }],
            ['arxiv', { status: 'unreachable' }],
          ]),
        ],
        [
          author,
          new Map<ResolverIndex, Answer>([
            ['crossref', { status: 'found', work: indexedPaper }],
            ['openalex', { status: 'found', work: indexedPaper }],
            ['arxiv', { status: 'not-found' }],
          ]),
        ],
      ]),
    );
    expect(finished.v2.files[bib]).toBe(
      next.v2.files[bib]!.replace(
        'A One and B Two and C Three and D Four',
        'A One and B Two and C Three and others',
      ),
    );
    expect(finished.v2.files).toEqual({
      ...next.v2.files,
      [bib]: finished.v2.files[bib],
    });
    const edited = parse(finished.v2.files[bib]!);
    expect(edited.ok).toBe(true);
    if (!edited.ok) throw new Error(edited.error.code);
    for (const { key } of finished.controls.benign) {
      const bibEntry = edited.document.entries.find(
        (entry) => entry.key === key,
      )!;
      expect(
        edited.document.source.slice(bibEntry.span.start, bibEntry.span.end),
      ).toBe(
        renderEntry(
          bibEntry,
          edited.document.source.includes('\r\n') ? '\r\n' : '\n',
        ),
      );
    }
    expect(finished.v0).toBe(next.v0);
    expect(() =>
      assertSameErrors(
        next.v2.manifest.items,
        finished.v2.manifest.items,
        next.id,
      ),
    ).not.toThrow();
    expect(goldManifestSchema.safeParse(finished.v2.manifest).success).toBe(
      true,
    );
    expect(
      finished.v2.manifest.items.find(({ citeKey }) => citeKey === 'evbook'),
    ).toMatchObject({
      kind: 'hard-control',
      note: 'indexed:1 of 3',
    });
    expect(finished.controls.benign).toEqual([
      {
        key: 'evextra',
        type: 'author-truncation',
        field: 'author',
        original: 'A One and B Two and C Three and D Four',
      },
    ]);
    expect(finished.controls.unverifiable).toContainEqual({
      key: 'evreport',
      type: 'report',
      found: 0,
      answered: 1,
      applicable: 3,
      reason: 'no-index-match',
    });
    expect(
      matchRun(finished.v2.manifest, { references: [] }).items.some(
        ({ id }) => id === 'evreport',
      ),
    ).toBe(false);
    const summary = summarise({
      view: 'V2',
      split: 'development',
      golds: [finished.v2.manifest],
      runs: [sanityVerdicts('always-flag', finished.v2.manifest)],
      resamples: 1,
    });
    expect(summary.systems[0]?.controlStrata).toMatchObject({
      'hard-control (indexed)': { num: 1, den: 1 },
      'indexed:1': { num: 1, den: 1 },
      'benign-control': { num: 1, den: 1 },
    });
    expect(formatReport(summary)).toContain(
      '| control | hard-control (indexed) | benign-control | indexed:1 |',
    );
  });

  it('uses the venue map and requires snapshot evidence for year and version variants', () => {
    expect(
      benignVariants(entry('@inproceedings{k, booktitle={NeurIPS}}'), known),
    ).toEqual([
      {
        type: 'venue-expansion',
        field: 'booktitle',
        original: 'NeurIPS',
        value: 'advances in neural information processing systems',
      },
    ]);
    const original = entry(
      '@misc{ref, title={Focused academic work}, year=2025, eprint={2608.12345}}',
    );
    expect(benignVariants(original, known)).toEqual([]);
    expect(
      benignVariants(original, known, new Map([['crossref', indexedPaper]])),
    ).toEqual([
      {
        type: 'publication-year',
        field: 'year',
        original: '2025',
        value: '2026',
      },
    ]);
    const doi = '10.1234/published';
    const published = entry(
      '@article{ref, title={Focused academic work}, year=2026, eprint={2608.12345}, doi={10.1234/published}}',
    );
    expect(benignVariants(published, { ...known, doi })).toEqual([]);
    expect(
      benignVariants(
        published,
        { ...known, doi },
        new Map([['crossref', indexedPaper]]),
      ),
    ).toEqual([]);
    expect(
      benignVariants(
        published,
        { ...known, doi },
        new Map([
          ['crossref', indexedPaper],
          ['arxiv', indexedArxiv],
        ]),
      ),
    ).toEqual([
      {
        type: 'arxiv-version',
        field: 'doi',
        original: doi,
        value: '10.48550/arXiv.2608.12345',
        preprint: { id: '2608.12345', year: indexedArxiv.publicationYear },
      },
    ]);
    const venue = 'Advances in Neural Information Processing Systems';
    expect(
      benignVariants(
        entry('@inproceedings{k, booktitle={' + venue + '}}'),
        known,
      ),
    ).toEqual([
      {
        type: 'venue-abbreviation',
        field: 'booktitle',
        original: venue,
        value: 'NeurIPS',
      },
    ]);
  });

  it('renders arXiv variants in V2 format with the preprint identifiers, venue and year', () => {
    const source = [
      '@inproceedings{k,',
      '  title = {Focused academic work},',
      '  doi = {10.1234/published},',
      '  year = {2026},',
      '  booktitle = {Published Conference},',
      '  journal = {Published Journal},',
      '  volume = {12},',
      '  number = {2},',
      '  pages = {4--9},',
      '  publisher = {Publisher}',
      '}',
      '',
      '@misc{unchanged, title={Unchanged}}',
    ].join('\n');
    const published = entry(source);
    const evidence = new Map<ResolverIndex, IndexedWork>([
      ['crossref', indexedPaper],
      [
        'arxiv',
        { ...indexedArxiv, publicationYear: null, published: '2025-08-20' },
      ],
    ]);
    const mutation = benignVariants(
      published,
      { ...known, doi: '10.1234/published' },
      evidence,
    ).find(({ type }) => type === 'arxiv-version')!;
    const rendered = renderBenign(source, 'k', mutation);
    const edited = entry(rendered.source);
    expect(rendered.source.slice(edited.span.start, edited.span.end)).toBe(
      renderEntry(edited, '\n'),
    );
    expect(rendered.source).toContain(
      '\n\n@misc{unchanged, title={Unchanged}}',
    );
    expect(edited.type).toBe('article');
    expect(
      Object.fromEntries(
        edited.fields.map(({ name, expression }) => [name, expression]),
      ),
    ).toEqual({
      title: '{Focused academic work}',
      year: '{2025}',
      doi: '{10.48550/arXiv.2608.12345}',
      eprint: '{2608.12345}',
      journal: '{arXiv preprint arXiv:2608.12345}',
      archiveprefix: '{arXiv}',
    });
  });

  it('scores selected web confirmations in indexed:0 and respects Jad overrides', async () => {
    const { next } = await fixture();
    const selection = selectControls(next, created);
    const candidates = selection.candidates.filter(({ control }) =>
      ['evbook', 'evreport', 'evextra'].includes(control.citeKey),
    );
    const confirmations = new Map([
      [
        next.id + '/evbook',
        {
          paper: next.id,
          key: 'evbook',
          decision: 'confirmed' as const,
          jadOverride: 'no' as const,
        },
      ],
      [
        next.id + '/evreport',
        { paper: next.id, key: 'evreport', decision: 'confirmed' as const },
      ],
      [
        next.id + '/evextra',
        {
          paper: next.id,
          key: 'evextra',
          decision: 'excluded-wrong-metadata' as const,
          jadOverride: 'yes' as const,
        },
      ],
    ]);
    const finished = applyControls(
      next,
      created,
      { ...selection, candidates },
      new Map(),
      confirmations,
    );
    expect(finished.controls.hard).toHaveLength(2);
    expect(
      finished.v2.manifest.items.find(({ citeKey }) => citeKey === 'evreport')
        ?.note,
    ).toBe('indexed:0 of 3, confirmed:web');
    expect(
      finished.v2.manifest.items.some(({ citeKey }) => citeKey === 'evbook'),
    ).toBe(false);
    expect(finished.controls.sourceReferenceFindings.wrongMetadata).toBe(1);
    const summary = summarise({
      view: 'V2',
      split: 'development',
      golds: [finished.v2.manifest],
      runs: [sanityVerdicts('always-flag', finished.v2.manifest)],
      resamples: 1,
    });
    expect(summary.systems[0]?.controlStrata?.['indexed:0']).toEqual({
      num: 2,
      den: 2,
    });
  });

  it('prefers a single-index entry to multiple-index heuristic candidates', async () => {
    const { next } = await fixture();
    const selection = selectControls(next, created);
    const fixtureBook = selection.candidates.find(
      ({ control }) => control.citeKey === 'evbook',
    )!;
    const fixtureAuthor = selection.candidates.find(
      ({ control }) => control.citeKey === 'evextra',
    )!;
    const single = {
      ...fixtureAuthor,
      entry: entry('@article{evextra, title={Synthetic example}}'),
    };
    const book = { ...fixtureBook, hardType: 'book' as const };
    const duplicateBooks = Array.from({ length: 6 }, (_, i) => ({
      ...book,
      control: { ...book.control, id: 'book-' + i, citeKey: 'book-' + i },
    }));
    const candidates = [single, ...duplicateBooks];
    type Answer = ReturnType<typeof indexed>;
    const found = { status: 'found' as const, work: indexedPaper };
    const surveyed = new Map(
      candidates.map((candidate) => [
        candidate,
        new Map<ResolverIndex, Answer>([
          ['crossref', found],
          ['openalex', candidate === single ? { status: 'not-found' } : found],
          ['arxiv', { status: 'not-found' }],
        ]),
      ]),
    );
    const built = applyControls(
      next,
      created,
      { ...selection, candidates },
      surveyed,
    );
    expect(built.controls.hard).toHaveLength(5);
    expect(built.controls.hard[0]).toEqual({
      key: 'evextra',
      type: 'single-index',
      found: 1,
      answered: 3,
      applicable: 3,
    });
  });

  it('copies only reviewer columns after matching every spot-check row', () => {
    const row = '| 1 | paper | E3 | text with \\| a pipe | yes | no |\r\n';
    const empty = '| 1 | paper | E3 | text with \\| a pipe |  |  |\n';
    expect(transferSpotCheck(row, empty)).toEqual({
      text: row.replace('\r\n', '\n'),
      rows: 1,
      answers: 2,
    });
    expect(() =>
      transferSpotCheck(row, empty.replace('a pipe', 'another pipe')),
    ).toThrow('EV06_SPOTCHECK_ROWS_CHANGED 1');
  });

  it('combines snapshots without replacing an earlier usable response', () => {
    const query = queries(known)[0]!;
    const first = createCaptureCache();
    first.capture(query, { status: 'not-found' });
    const second = createCaptureCache();
    second.capture(query, { status: 'found', payload: { example: 1 } });
    const replay = createReplayCache(
      combineSnapshots([first.snapshot(), second.snapshot()]),
    );
    expect(replay.replay(query)).toEqual({ status: 'not-found' });
    expect(replay.snapshot.outages).toEqual({ attempts: 2, outageAttempts: 0 });
  });

  it('evaluates a matching DBLP record and an answered non-match', () => {
    const query = queries(known).find(({ index }) => index === 'dblp')!;
    expect(
      indexed(query, known, {
        status: 'found',
        payload: {
          result: {
            hits: {
              '@total': '1',
              hit: [{ info: { title: known.title, key: 'example/key' } }],
            },
          },
        },
      }),
    ).toMatchObject({ status: 'found' });
    expect(
      indexed(query, known, {
        status: 'found',
        payload: { result: { hits: { '@total': '0' } } },
      }),
    ).toEqual({ status: 'not-found' });
  });
});
