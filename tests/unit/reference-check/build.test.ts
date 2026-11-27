import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertSpotCheckWritable,
  buildSplit,
  carrySpotCheck,
  checkBenchmarkLock,
  fabricatedEntries,
  loadFromDisk,
  lockSplit,
  paperSeed,
  renameFabricatedV0,
  spotCheckSheet,
  summaryTable,
  writeBenchmarkLock,
  writePaper,
  type BuildPaper,
  type BuiltPaper,
} from '../../../evals/benchmarks/reference-check/build.js';
import {
  poolFrom,
  readSources,
} from '../../../evals/benchmarks/reference-check/inject/cli.js';
import {
  SURNAMES,
  allocateArxiv,
  fabricateNewContent,
  fabricationEvidence,
  literalField,
  surnamesOf,
  useEntryTemplate,
  visibleE1Key,
  wordJaccard,
} from '../../../evals/benchmarks/reference-check/inject/fabricate.js';
import { poolNames } from '../../../evals/benchmarks/reference-check/inject/index.js';
import { splitAuthors } from '../../../evals/benchmarks/reference-check/inject/metadata.js';
import {
  collectNames,
  parsePerson,
} from '../../../evals/benchmarks/reference-check/inject/names.js';
import { contentWords } from '../../../evals/benchmarks/reference-check/inject/topic.js';
import { goldManifestSchema } from '../../../evals/benchmarks/reference-check/schema.js';
import { createRng } from '../../../evals/benchmarks/reference-check/inject/rng.js';
import { parse } from '../../../src/references/bibtex/index.js';
import { auditAgreement } from '../../../evals/benchmarks/reference-check/audit/agreement.js';

const fixtures = join(import.meta.dirname, 'fixtures');
const corpus = {
  seed: 20261115,
  papers: [
    { id: 'fixture-paper-b', version: 1, split: 'development' },
    { id: 'fixture-paper-a', version: 2, split: 'development' },
    { id: 'fixture-held', version: 1, split: 'held-out' },
    { id: 'fixture-valid', version: 1, split: 'validation' },
  ] satisfies BuildPaper[],
};
// The fixtures have 8 cited entries, too few for the real limits.
const injectLimits = { minErrors: 4, maxErrors: 6, maxModifiedShare: 0.5 };

function recorder(broken: string[] = []) {
  const opened: string[] = [];
  return {
    opened,
    load: async (paper: BuildPaper) => {
      opened.push(paper.id);
      const sources = await readSources(
        join(fixtures, paper.id.replace('fixture-', '')),
      );
      return {
        sources: broken.includes(paper.id)
          ? { ...sources, 'refs.bib': '@article{{broken,\n}' }
          : sources,
      };
    },
  };
}
const build = async (broken: string[] = []) => {
  const { load, opened } = recorder(broken);
  const results = await buildSplit(corpus, {
    split: 'development',
    load,
    injectLimits,
  });
  return { results, opened };
};
const built = (results: Awaited<ReturnType<typeof buildSplit>>) =>
  results.filter((result): result is BuiltPaper => result.ok);

describe('building a split', () => {
  it('synthesizes new content with coherent donor fields and bounded identifiers', () => {
    const real = parse(
      [
        '@article{smith2020methods, title="Local Vision Methods: Image Networks", author={Smith, Alice and Brown, Bob and others}, year=2020, journal={Other Hall}, publisher={Other Press}, pages={20--30}, doi={10.1234/mn90}, eprint={2001.00004}, url={https://press.invalid/old}}',
        '@article{jones2019other, title={Historical Example}, author={Jones, Amy and King, Kate}, year=2019, journal={2019 Proceedings arXiv:1901.00021}, publisher={Actual Press}, doi={10.9876/ab-90}}',
      ].join('\n'),
    );
    if (!real.ok) throw new Error('FIXTURE_BIB');
    const [template, donor] = real.document.entries;
    const foreignPeople = [
      'Adams, Ava',
      'Bacon, David',
      'Carter, Fiona',
      'Darwin, Grace',
    ];
    const evidence = fabricationEvidence(real.document.entries, [
      { title: 'Rare Monographs in Marine Astronomy', doi: '10.9876/xx-22' },
    ]);
    const names = collectNames(foreignPeople, [
      'Smith, Alice',
      'Brown, Bob',
      'Jones, Amy',
      'King, Kate',
    ]);
    const made = fabricateNewContent(
      'legacy2020temporary',
      template!,
      real.document.entries,
      {
        evidence,
        foreignPeople,
        foreignTitles: [
          'Sparse Regression for Binary Optimization',
          'Ocean Currents and Atmospheric Chemistry',
          'Stability of Symmetric Differential Operators',
          'Measuring Spectral Entropy in Image Segmentation',
        ],
        ordinary: [donor!],
        manuscriptDate: '2019-02-01',
        near: false,
      },
      names,
      createRng(55, 'fixture'),
      '\n',
    );
    const parsed = parse(made.source);
    if (!parsed.ok) throw new Error('FABRICATION_INVALID');
    const entry = parsed.document.entries[0]!;
    expect(entry.fields.map(({ name }) => name)).toEqual(
      template!.fields.map(({ name }) => name),
    );
    expect(entry.fields[0]!.expression).toMatch(/^"[^"]+:[^"]+"$/);
    expect(
      Math.abs(made.title.trim().split(/\s+/).length - 5),
    ).toBeLessThanOrEqual(2);
    expect(made.maximumSimilarity).toBeLessThan(0.4);
    expect(
      wordJaccard(
        contentWords(made.title),
        contentWords(literalField(template!, 'title')),
      ),
    ).toBeLessThan(0.4);
    expect(surnamesOf(literalField(entry, 'author'))).toHaveLength(2);
    expect(surnamesOf(literalField(entry, 'author'))).not.toContain('smith');
    expect(literalField(entry, 'author')).toMatch(/ and others$/);
    for (const { text } of splitAuthors(literalField(entry, 'author')).slice(
      0,
      2,
    ))
      expect(foreignPeople).not.toContain(text.trim());
    expect(literalField(entry, 'publisher')).toBe('Actual Press');
    expect(literalField(entry, 'year')).toBe('2019');
    const id = literalField(entry, 'eprint');
    expect(id).toMatch(/^190[12]\.\d{5}$/);
    expect(id).not.toBe('1901.00021');
    expect(literalField(entry, 'journal')).toBe('2019 Proceedings arXiv:' + id);
    expect(literalField(entry, 'doi')).toMatch(/^10\.9876\/[a-z]{2}-\d{2}$/);
    expect(literalField(entry, 'doi')).not.toBe('10.9876/ab-90');
    expect(literalField(entry, 'url')).toBe('https://arxiv.org/abs/' + id);
    const key = visibleE1Key(made, real.document.entries, new Set([made.key]));
    expect(key).toHaveLength(made.key.length);
    expect(key).toMatch(
      new RegExp('^' + made.firstSurname!.toLowerCase() + '2019[a-z]'),
    );
    expect(
      visibleE1Key(made, real.document.entries, new Set([made.key, key])),
    ).not.toBe(key);
    const limited = fabricationEvidence([], [{ arxiv: '1901.00003' }]);
    expect(
      allocateArxiv(2019, '2019-01-01', limited, createRng(16, 'bound')),
    ).toMatch(/^1901\.0000[12]$/);
  });

  it('renames an E1 key only in its V0 entry and citations, preserving the blinded map', () => {
    const source = '@article{oldname,title={Work}}';
    const files = {
      'main.tex':
        '\\documentclass{article}\n\\begin{document}\nHere \\cite{oldname,keep}.\n\\bibliography{refs}\n\\end{document}\n',
      'refs.bib': source + '\n@article{keep,title={Other}}\n',
    };
    const manifest = goldManifestSchema.parse({
      schemaVersion: 'reference-check-gold@1',
      view: 'V0',
      seed: 1,
      paper: { id: 'fixture-paper-a', version: 1 },
      items: [
        {
          id: 'e01',
          kind: 'E1',
          citeKey: 'oldname',
          original: null,
          injected: source,
          location: { file: 'main.tex', line: 3, column: 12 },
          goldRepair: { action: 'remove' },
        },
      ],
    });
    const renamed = renameFabricatedV0(
      files,
      manifest,
      { oldname: 'r001', keep: 'r002' },
      { oldname: 'newname' },
    );
    expect(renamed.keymap).toEqual({ newname: 'r001', keep: 'r002' });
    expect(renamed.v0.files).toEqual(
      Object.fromEntries(
        Object.entries(files).map(([name, text]) => [
          name,
          text.replace('oldname', 'newname'),
        ]),
      ),
    );
    expect(renamed.v0.manifest.items[0]).toMatchObject({
      citeKey: 'newname',
      location: manifest.items[0]!.location,
    });
  });
  it('preserves non-E1 items and citation bytes when selecting templates first', async () => {
    const { load } = recorder();
    const settings = {
      split: 'development' as const,
      load,
      injectLimits,
      realistic: true,
    };
    const before = built(await buildSplit(corpus, settings));
    const templateFirst = new Map(
      before.map((paper) => {
        const ordinary = new Set(
          paper.v2.manifest.items
            .filter(({ kind }) => kind === 'control')
            .map(({ citeKey }) => citeKey),
        );
        return [
          paper.id,
          {
            ordinary: new Set(
              Object.entries(paper.keymap)
                .filter(([, key]) => ordinary.has(key))
                .map(([key]) => key),
            ),
            manuscriptYear: 2026,
          },
        ] as const;
      }),
    );
    const after = built(
      await buildSplit(corpus, { ...settings, templateFirst }),
    );
    expect(after).toHaveLength(2);
    for (const [i, paper] of after.entries()) {
      const old = before[i]!;
      const protectedItems = (version: typeof old.v0, maskLocation = false) =>
        version.manifest.items
          .filter(
            ({ kind }) =>
              kind === 'E3' || kind === 'E4' || kind.startsWith('E2-'),
          )
          .map((item) => (maskLocation ? { ...item, location: null } : item));
      expect(JSON.stringify(protectedItems(paper.v0))).toBe(
        JSON.stringify(protectedItems(old.v0)),
      );
      expect(protectedItems(paper.v2, true)).toEqual(
        protectedItems(old.v2, true),
      );
      const tex = (version: typeof old.v0) =>
        Object.entries(version.files).filter(([path]) => path.endsWith('.tex'));
      expect(tex(paper.v0)).toEqual(tex(old.v0));
      expect(tex(paper.v2)).toEqual(tex(old.v2));
      expect(
        paper.v0.manifest.items.filter(({ kind }) => kind === 'E1'),
      ).not.toEqual(old.v0.manifest.items.filter(({ kind }) => kind === 'E1'));
    }
  });

  it('takes an arbitrary real template type and a venue from a different entry', () => {
    const sources = parse(
      '@book{real,title="A sentence case title",author={Real Person},publisher="First Press",year=2026,keywords={three, words}}' +
        '\n@article{donor,publisher={Second Press}}',
    );
    if (!sources.ok) throw new Error('TEMPLATE_INVALID');
    const result = useEntryTemplate(
      {
        key: 'fake',
        title: 'Better Models for Dense Prediction',
        source:
          '@article{fake,title={Better Models for Dense Prediction},author={Other Person},year=2021}',
      },
      [],
      createRng(15, 'fixture'),
      '\n',
      poolNames([]),
      undefined,
      undefined,
      {
        entry: sources.document.entries[0]!,
        bibliography: sources.document.entries,
        manuscriptYear: 2026,
      },
    );
    expect(result.source).toMatch(/^@book\{fake,\n  title = "A [a-z ]+"/);
    expect(result.source).toContain('publisher = "Second Press"');
    expect(result.source).toMatch(/year = 202[56],\n  keywords = \{.{12}\}/);
  });
  it('keeps seeded E2 and E3 items unchanged in the original-key fixture', async () => {
    const { results } = await build();
    const { load } = recorder();
    const realistic = await buildSplit(corpus, {
      split: 'development',
      load,
      injectLimits,
      realistic: true,
    });
    expect(built(realistic)).toHaveLength(2);
    const protectedItems = (paper: BuiltPaper) =>
      paper.v0.manifest.items.filter(
        ({ kind }) => kind.startsWith('E2-') || kind === 'E3',
      );
    for (const [index, paper] of built(realistic).entries()) {
      expect(protectedItems(paper).length).toBeGreaterThan(0);
      expect(JSON.stringify(protectedItems(paper))).toBe(
        JSON.stringify(protectedItems(built(results)[index]!)),
      );
    }
  });

  it('uses the template field order, title case, and delimiters for a new entry', () => {
    const template = parse(
      '@article{real, year=2020, title="A sentence case title", pages={14--32}, volume={10}, number={2}, author={Real Person}, journal={Journal}}',
    );
    if (!template.ok) throw new Error('TEMPLATE_INVALID');
    const source =
      '@article{fake, title={Better Models for Dense Prediction}, author={Person, One}, journal={Journal}, year={2021}}';
    const result = useEntryTemplate(
      { key: 'fake', title: 'Better Models for Dense Prediction', source },
      template.document.entries,
      createRng(15, 'fixture'),
      '\n',
      poolNames([]),
    );
    expect(result.source).toMatch(
      /year = 2020,\n *title = "A [a-z ]+",\n *pages = \{\d+--\d+\},\n *volume = \{\d+\},\n *number = \{\d+\},\n *author = /,
    );
  });

  it('copies only matching spot-check rows and gives redo rows qualified IDs', () => {
    const header =
      '| # | paper | item | kind | sentence | what was injected | Jad | Amir |\n|---|---|---|---|---|---|---|---|\n';
    const old =
      header +
      '| 1 | paper-a | e01 | E3 | same | item | yes | no |\n| 2 | paper-a | e02 | E1 | old | item | yes | yes |';
    const current =
      header +
      '| 1 | paper-a | e01 | E3 | same | item | | |\n| 2 | paper-a | e02 | E1 | changed | item | | |';
    const result = carrySpotCheck(old, current);
    expect(result.carried).toBe(1);
    expect(result.text).toContain('| same | item | yes | no |');
    expect(result.redo).toEqual([{ id: 'paper-a/e02', kind: 'E1' }]);
    expect(result.redoSheet).toContain('| Jad | Amir | Assisted |');
    expect(result.redoSheet).toContain(
      '| paper-a/e02 | E1 | changed | item |  |  |  |',
    );
    const withAssisted = result.redoSheet.replace(
      '| paper-a/e02 | E1 | changed | item |  |  |  |',
      '| paper-a/e02 | E1 | changed | item |  |  | reviewer note |',
    );
    expect(
      auditAgreement(withAssisted, { items: result.redo }).sheet.unanswered,
    ).toBe(1);
    const goldChanged = carrySpotCheck(old, current, new Set());
    expect(goldChanged.carried).toBe(0);
    expect(goldChanged.redo).toHaveLength(2);
    const preserved = carrySpotCheck(
      old,
      current,
      new Set(),
      false,
      withAssisted,
      new Set(['paper-a/e02']),
    );
    expect(preserved.redoSheet).toContain(
      '| paper-a/e02 | E1 | changed | item |  |  | reviewer note |',
    );
    expect(preserved.text).toContain(
      '| e02 | E1 | changed | item |  |  | reviewer note |',
    );
    const cleared = carrySpotCheck(
      old,
      current,
      new Set(),
      false,
      withAssisted,
      new Set(),
    );
    expect(cleared.redoSheet).toContain(
      '| paper-a/e02 | E1 | changed | item |  |  |  |',
    );
  });
  it('builds every paper of the split and opens no other paper', async () => {
    const { results, opened } = await build();
    expect(opened.sort()).toEqual(['fixture-paper-a', 'fixture-paper-b']);
    expect(results.map((r) => r.id)).toEqual([
      'fixture-paper-a',
      'fixture-paper-b',
    ]);
    for (const paper of built(results)) {
      expect(goldManifestSchema.safeParse(paper.v0.manifest).success).toBe(
        true,
      );
      expect(goldManifestSchema.safeParse(paper.v2.manifest).success).toBe(
        true,
      );
      expect(paper.v0.manifest.view).toBe('V0');
      expect(paper.v2.manifest.view).toBe('V2');
      expect(paper.v0.manifest.seed).toBe(paperSeed(corpus.seed, paper.id));
      expect(paper.v2.manifest.paper).toEqual(paper.v0.manifest.paper);
      // The blinded view holds no original key.
      const blinded = Object.values(paper.v2.files).join('\n');
      for (const key of Object.keys(paper.keymap))
        expect(blinded).not.toContain(key);
    }
    expect(built(results)).toHaveLength(2);
    expect(built(results)[0]!.v0.manifest.paper.version).toBe(2);
  });

  it('gives the same bytes on a second run', async () => {
    const first = await build();
    const again = await build();
    expect(JSON.stringify(again.results)).toBe(JSON.stringify(first.results));
  });

  it('takes E4 entries from the other paper of the same split', async () => {
    const { results } = await build();
    for (const paper of built(results)) {
      const other =
        paper.id === 'fixture-paper-a' ? 'fixture-paper-b' : 'fixture-paper-a';
      const e4 = paper.v0.manifest.items.filter((item) => item.kind === 'E4');
      expect(e4.length).toBeGreaterThan(0);
      for (const item of e4) expect(item.note).toContain(`From ${other},`);
    }
  });

  it("takes injected and scrambled surnames from the other paper's authors", async () => {
    const { results } = await build();
    let checked = 0;
    for (const paper of built(results)) {
      const other = paper.id === 'fixture-paper-a' ? 'paper-b' : 'paper-a';
      const { families } = poolNames(
        poolFrom(`fixture-${other}`, await readSources(join(fixtures, other))),
      );
      const surnames: string[] = [];
      for (const item of paper.v2.manifest.items) {
        if (item.kind === 'E1') {
          const author = /author = \{(.*)\},/.exec(item.injected!)![1]!;
          surnames.push(
            ...splitAuthors(author).map((p) => parsePerson(p.text)!.family),
          );
        }
        if (
          item.kind === 'repair-target' &&
          item.goldRepair.action === 'restore-fields' &&
          item.goldRepair.fields.author
        ) {
          const now = JSON.parse(item.injected!) as { author: string };
          const was = splitAuthors(item.goldRepair.fields.author).map((p) =>
            p.text.trim(),
          );
          const changed = splitAuthors(now.author)
            .map((p) => p.text.trim())
            .filter((text, i) => text !== was[i]);
          expect(changed).toHaveLength(1);
          surnames.push(parsePerson(changed[0]!)!.family);
        }
      }
      for (const family of surnames) {
        checked++;
        expect(families).toContain(family);
        expect(SURNAMES).not.toContain(family);
      }
    }
    expect(checked).toBeGreaterThan(4);
  });

  it('reports a failing paper and still builds the others', async () => {
    const { results } = await build(['fixture-paper-a']);
    expect(results[0]).toMatchObject({
      ok: false,
      id: 'fixture-paper-a',
      stage: 'inject',
      code: 'BIB_MALFORMED',
    });
    expect(results[1]!.ok).toBe(true);
    const table = summaryTable(results);
    expect(table).toContain('| fixture-paper-a |');
    expect(table).toContain('FAILED inject: BIB_MALFORMED');
    const unreadable = await buildSplit(corpus, {
      split: 'development',
      load: async (paper) => {
        if (paper.id === 'fixture-paper-b') throw new Error('disk gone');
        return recorder().load(paper);
      },
      injectLimits,
    });
    expect(unreadable[1]).toMatchObject({
      ok: false,
      stage: 'load',
      message: 'disk gone',
    });
    expect(unreadable[0]!.ok).toBe(true);
  });

  it('derives a stable seed per paper', () => {
    expect(paperSeed(1, 'a')).toBe(paperSeed(1, 'a'));
    expect(paperSeed(1, 'a')).not.toBe(paperSeed(1, 'b'));
    expect(paperSeed(1, 'a')).not.toBe(paperSeed(2, 'a'));
    expect(Number.isSafeInteger(paperSeed(1, 'a'))).toBe(true);
  });

  it('regenerates a fabricated entry whose title is banned', async () => {
    const { results } = await build();
    const [first] = fabricatedEntries(results).filter(
      (entry) => entry.paper === 'fixture-paper-a',
    );
    expect(first!.title.length).toBeGreaterThan(10);
    const { load } = recorder();
    const rebuilt = await buildSplit(corpus, {
      split: 'development',
      load,
      injectLimits,
      bannedTitles: { 'fixture-paper-a': [first!.title] },
    });
    const titles = fabricatedEntries(rebuilt).map((entry) => entry.title);
    expect(titles).not.toContain(first!.title);
    expect(
      fabricatedEntries(rebuilt).filter((e) => e.paper === 'fixture-paper-a'),
    ).toHaveLength(
      fabricatedEntries(results).filter((e) => e.paper === 'fixture-paper-a')
        .length,
    );
  });
});

describe('benchmark lock', () => {
  it('hashes the exact bytes of every file written for a paper', async () => {
    const { results } = await build();
    const paper = built(results)[0]!;
    const directory = await mkdtemp(join(tmpdir(), 'rc-lock-'));
    try {
      const target = join(directory, paper.id);
      await writePaper(target, paper);
      const entries = await readdir(target, {
        recursive: true,
        withFileTypes: true,
      });
      const hashes = await Promise.all(
        entries
          .filter((entry) => entry.isFile())
          .map(async (entry) => {
            const path = join(entry.parentPath, entry.name);
            return [
              relative(target, path).split(sep).join('/'),
              createHash('sha256')
                .update(await readFile(path))
                .digest('hex'),
            ];
          }),
      );
      expect(lockSplit(corpus.seed, [paper])).toEqual({
        seed: corpus.seed,
        papers: {
          [paper.id]: { seed: paper.seed, files: Object.fromEntries(hashes) },
        },
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('compares just the requested split and detects added, changed and missing files', async () => {
    const { results } = await build();
    const development = lockSplit(corpus.seed, results);
    const validation = lockSplit(corpus.seed + 1, results);
    const directory = await mkdtemp(join(tmpdir(), 'rc-lock-'));
    const path = join(directory, 'benchmark.lock.json');
    try {
      await writeBenchmarkLock(path, 'development', development);
      await expect(
        checkBenchmarkLock(path, 'validation', validation),
      ).rejects.toThrow('BENCHMARK_LOCK_SPLIT_MISSING');

      await writeBenchmarkLock(path, 'validation', validation);
      const original = await readFile(path, 'utf8');
      await writeBenchmarkLock(path, 'development', development);
      expect(await readFile(path, 'utf8')).toBe(original);
      await checkBenchmarkLock(path, 'development', development);
      await checkBenchmarkLock(path, 'validation', validation);

      const id = results[0]!.id;
      const changed = structuredClone(development);
      const files = changed.papers[id]!.files;
      const file = 'gold/v2.json';
      const hash = files[file]!;
      files['v0/extra.tex'] = hash;
      await expect(
        checkBenchmarkLock(path, 'development', changed),
      ).rejects.toThrow('BENCHMARK_LOCK_MISMATCH');
      delete files['v0/extra.tex'];
      files[file] = '0'.repeat(64);
      await expect(
        checkBenchmarkLock(path, 'development', changed),
      ).rejects.toThrow('BENCHMARK_LOCK_MISMATCH');
      delete files[file];
      await expect(
        checkBenchmarkLock(path, 'development', changed),
      ).rejects.toThrow('BENCHMARK_LOCK_MISMATCH');
      expect(await readFile(path, 'utf8')).toBe(original);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('refuses to lock an incomplete split', async () => {
    const { results } = await build(['fixture-paper-a']);
    expect(() => lockSplit(corpus.seed, results)).toThrow(
      'BENCHMARK_LOCK_BUILD_FAILED fixture-paper-a BIB_MALFORMED',
    );
  });
});

describe('outputs', () => {
  it('prints one row per paper with items per kind', async () => {
    const { results } = await build();
    const lines = summaryTable(results).split('\n');
    expect(lines[0]).toBe(
      '| paper | cited | E1 | E2 | E3 | E4 | repair-target | control | short | review | status |',
    );
    expect(lines).toHaveLength(4);
    const paper = built(results)[0]!;
    const cells = lines[2]!.split('|').map((cell) => cell.trim());
    expect(cells[1]).toBe('fixture-paper-a');
    expect(cells[2]).toBe('8');
    const count = (kind: string) =>
      paper.v2.manifest.items.filter((item) => item.kind.startsWith(kind))
        .length;
    expect(cells.slice(3, 9).map(Number)).toEqual(
      ['E1', 'E2', 'E3', 'E4', 'repair-target', 'control'].map(count),
    );
  });

  it('writes a spot-check sheet with sentences and readable keys', async () => {
    const { results } = await build();
    const sheet = spotCheckSheet(results, corpus.seed);
    expect(spotCheckSheet(results, corpus.seed)).toBe(sheet);
    const rows = sheet.split('\n').filter((line) => /^\| \d+ \|/.test(line));
    const errors = built(results).flatMap((paper) =>
      paper.v0.manifest.items.filter((item) => item.kind.startsWith('E')),
    );
    expect(rows.length).toBe(errors.length);
    expect(sheet).not.toContain('(sentence not found)');
    expect(sheet).toMatch(/\[CITE: [^\]]*\*\*[^\]]+\*\*[^\]]*\]/);
    expect(sheet).toContain('| Jad | Amir |');
    for (const row of rows) expect(row.split(' | ')).toHaveLength(8);
    // Rows come from the unblinded view: no opaque key in them.
    expect(sheet).not.toMatch(/\br\d{3}\b/);
  });

  it('preserves answers from either reviewer when regenerating the sheet', async () => {
    const { results } = await build();
    const sheet = spotCheckSheet(results, corpus.seed);
    const directory = await mkdtemp(join(tmpdir(), 'rc-spotcheck-'));
    const path = join(directory, 'development-spotcheck.md');
    try {
      await assertSpotCheckWritable(path);
      await writeFile(path, sheet);
      await assertSpotCheckWritable(path);

      for (const answer of ['| yes |  |', '|  | unsure \\| no |']) {
        const filled = sheet
          .replace(/\|  \|  \|/, () => answer)
          .replaceAll('\n', '\r\n');
        await writeFile(path, filled);
        await expect(assertSpotCheckWritable(path)).rejects.toThrow(
          '--force-sheet',
        );
        await assertSpotCheckWritable(path, true);
        expect(await readFile(path, 'utf8')).toBe(filled);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('writes gold files beside the views, never inside them', async () => {
    const { results } = await build();
    const paper = built(results)[1]!;
    const directory = await mkdtemp(join(tmpdir(), 'rc-build-'));
    try {
      const target = join(directory, paper.id);
      await writePaper(target, paper);
      await writePaper(target, paper);
      expect((await readdir(target)).sort()).toEqual(['gold', 'v0', 'v2']);
      expect((await readdir(join(target, 'gold'))).sort()).toEqual([
        'keymap.json',
        'report.json',
        'v0.json',
        'v2.json',
      ]);
      const v2 = await readdir(join(target, 'v2'), { recursive: true });
      expect(v2.some((file) => String(file).endsWith('.json'))).toBe(false);
      expect(v2.map(String).sort()).toEqual(
        [
          'main.tex',
          'refs.bib',
          'sections',
          join('sections', 'intro.tex'),
          join('sections', 'method.tex'),
        ].sort(),
      );
      expect(await readFile(join(target, 'v2', 'refs.bib'), 'utf8')).toBe(
        paper.v2.files['refs.bib'],
      );
      expect(
        goldManifestSchema.parse(
          JSON.parse(await readFile(join(target, 'gold', 'v2.json'), 'utf8')),
        ),
      ).toEqual(paper.v2.manifest);
      const loaded = await loadFromDisk(join(target, 'v0'));
      expect(loaded.root).toBeUndefined();
      expect(Object.keys(loaded.sources).sort()).toEqual(
        Object.keys(paper.v0.files).sort(),
      );
      // It never replaces a directory that is not this paper's own build.
      await expect(
        writePaper(join(directory, 'elsewhere'), paper),
      ).rejects.toThrow('OUTPUT_NOT_THIS_PAPER');
      await writeFile(join(target, 'notes.txt'), 'mine');
      await expect(writePaper(target, paper)).rejects.toThrow(
        'OUTPUT_NOT_A_BUILD',
      );
      expect(await readFile(join(target, 'notes.txt'), 'utf8')).toBe('mine');
      await expect(loadFromDisk(join(target, 'gold'))).rejects.toThrow(
        'NO_SOURCES',
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
