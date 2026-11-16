import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertSpotCheckWritable,
  buildSplit,
  fabricatedEntries,
  loadFromDisk,
  paperSeed,
  spotCheckSheet,
  summaryTable,
  writePaper,
  type BuildPaper,
  type BuiltPaper,
} from '../../../evals/benchmarks/reference-check/build.js';
import { readSources } from '../../../evals/benchmarks/reference-check/inject/cli.js';
import { goldManifestSchema } from '../../../evals/benchmarks/reference-check/schema.js';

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
