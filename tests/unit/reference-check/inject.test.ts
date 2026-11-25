import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  decodeValue,
  encodeValue,
} from '../../../evals/benchmarks/reference-check/inject/bibvalue.js';
import {
  paperIdFor,
  poolFrom,
  readSources,
} from '../../../evals/benchmarks/reference-check/inject/cli.js';
import {
  GIVEN_NAMES,
  SURNAMES,
  fabricateEntry,
} from '../../../evals/benchmarks/reference-check/inject/fabricate.js';
import {
  DEFAULT_LIMITS,
  ERROR_FAMILIES,
  ERROR_MIX,
  allocate,
  injectPaper,
  poolNames,
  type InjectOptions,
} from '../../../evals/benchmarks/reference-check/inject/index.js';
import {
  mutate,
  otherVenue,
  splitAuthors,
} from '../../../evals/benchmarks/reference-check/inject/metadata.js';
import {
  collectNames,
  foldName,
  parsePerson,
  usable,
} from '../../../evals/benchmarks/reference-check/inject/names.js';
import { createRng } from '../../../evals/benchmarks/reference-check/inject/rng.js';
import {
  contentWords,
  sharesWord,
} from '../../../evals/benchmarks/reference-check/inject/topic.js';
import {
  goldManifestSchema,
  type GoldItem,
} from '../../../evals/benchmarks/reference-check/schema.js';
import {
  parse,
  removeEntry,
  setField,
} from '../../../src/references/bibtex/index.js';
import {
  locate,
  removeKey,
  replaceKey,
} from '../../../src/references/latex/index.js';

const fixtures = join(import.meta.dirname, 'fixtures');
const load = (paper: string) => readSources(join(fixtures, paper));
// The fixtures have 8 cited entries, too few for the real limits.
const small = { minErrors: 4, maxErrors: 6, maxModifiedShare: 0.5 };

async function fixtureRun(paper: 'paper-a' | 'paper-b', seed: number) {
  const other = paper === 'paper-a' ? 'paper-b' : 'paper-a';
  const sources = await load(paper);
  const options: InjectOptions = {
    paper: { id: `fixture-${paper}`, version: 1 },
    seed,
    pool: poolFrom(`fixture-${other}`, await load(other)),
    limits: small,
  };
  const result = injectPaper(sources, options);
  if (!result.ok) throw new Error(result.error.code);
  return { sources, options, ...result };
}

/**
 * A paper with one citing sentence per line and `entries` cited entries. Each
 * title has words of its own, so every entry is off-topic for E3 elsewhere.
 */
function syntheticPaper(entries: number, newline = '\n') {
  const pad = (n: number) => String(n).padStart(2, '0');
  const bib = Array.from({ length: entries }, (_, i) =>
    [
      `@inproceedings{ref${pad(i + 1)},`,
      `  title = {On Quartz${pad(i + 1)} and Basalt${pad(i + 1)}},`,
      `  author = {Stone, Ada and Rivers, Ben and Hill, Cy},`,
      `  booktitle = {Proceedings of the Workshop on Things},`,
      `  year = ${2000 + (i % 20)},`,
      `  doi = "10.1000/things.${i + 1}"`,
      `}`,
      '',
    ].join(newline),
  ).join(newline);
  const body = Array.from(
    { length: entries },
    (_, i) =>
      `Claim number ${i + 1} holds~\\cite{ref${pad(i + 1)}} and also elsewhere~\\citep{ref${pad(((i + 7) % entries) + 1)}}.`,
  );
  const tex = [
    '\\documentclass{article}',
    '\\begin{document}',
    ...body,
    '\\bibliography{refs}',
    '\\end{document}',
    '',
  ].join(newline);
  return { 'main.tex': tex, 'refs.bib': bib };
}
const LANDFORMS =
  'glacier volcano coral desert tundra prairie canyon delta estuary fjord geyser lagoon marsh mesa moraine plateau reef savanna steppe swamp taiga valley wetland atoll basalt granite quartz marble slate shale pumice obsidian jasper garnet topaz amber opal beryl cobalt nickel'.split(
    ' ',
  );
/**
 * 40 entries in two sections. Entry i is titled after landforms i and i+1, so
 * neighbours share a word, and sentence i names landform i+20. With `shared`,
 * every title and every sentence also mention glaciers.
 */
function topicPaper(shared = false) {
  const n = LANDFORMS.length;
  const pad = (i: number) => String(i).padStart(2, '0');
  const word = (i: number) => LANDFORMS[i % n]!;
  const cap = (w: string) => w[0]!.toUpperCase() + w.slice(1);
  const bib = LANDFORMS.map((_, i) =>
    [
      `@article{k${pad(i)},`,
      `  title = {${shared ? 'Glaciers near ' : ''}${cap(word(i))} and the {${cap(word(i + 1))}}},`,
      `  author = {Stone, Ada},`,
      `  journal = {Journal of Places},`,
      `  year = {2010},`,
      `  doi = {10.3000/places.${i}}`,
      `}`,
      '',
    ].join('\n'),
  ).join('\n');
  const body = LANDFORMS.map(
    (_, i) =>
      `Results on the ${word(i + 20)}${shared ? ' glacier' : ''} hold for case ${i + 1}~\\cite{k${pad(i)}} and elsewhere~\\citep{k${pad((i + 7) % n)}}.`,
  );
  const tex = [
    '\\documentclass{article}',
    '\\begin{document}',
    '\\section{First}',
    ...body.slice(0, n / 2),
    '\\section*{Second}',
    ...body.slice(n / 2),
    '\\bibliography{refs}',
    '\\end{document}',
    '',
  ].join('\n');
  return { 'main.tex': tex, 'refs.bib': bib };
}
const titleOf = (bib: string, key: string) =>
  new RegExp(`@article\\{${key},\\n  title = \\{(.*)\\},\\n`).exec(bib)![1]!;

const syntheticPool = Array.from({ length: 12 }, (_, i) => ({
  paperId: '2608.00001',
  key: `other${i}`,
  source: `@article{other${i},\n  title = {Unrelated Finding ${i}},\n  author = {Vale, Di},\n  journal = {Journal of Other Things},\n  year = {2015},\n  doi = {10.2000/other.${i}}\n}`,
}));
const syntheticOptions = (seed: number): InjectOptions => ({
  paper: { id: '2608.00002', version: 1 },
  seed,
  pool: syntheticPool,
});

const errorsOf = (items: readonly GoldItem[]) =>
  items.filter((item) => item.kind !== 'control');
const lineAt = (files: Record<string, string>, item: GoldItem) =>
  files[item.location.file]!.split(/\r\n|\r|\n/)[item.location.line - 1]!;

/** Apply every gold repair with the parser and locator edit functions. */
function repair(files: Record<string, string>, items: readonly GoldItem[]) {
  let project = locate(files);
  if (!project.ok) throw new Error(project.error.code);
  const bibFiles = new Map<string, string>();
  for (const item of errorsOf(items)) {
    const fix = item.goldRepair;
    if (fix.action === 'restore-fields') {
      const text =
        bibFiles.get(item.location.file) ?? files[item.location.file]!;
      let document = parse(text);
      for (const [name, value] of Object.entries(fix.fields)) {
        if (!document.ok) throw new Error(document.error.code);
        const current = document.document.entries
          .find((entry) => entry.key === item.citeKey)!
          .fields.find((field) => field.name.toLowerCase() === name)!;
        document = setField(
          document.document,
          item.citeKey,
          name,
          encodeValue(value!, decodeValue(current.expression)!.style),
        );
      }
      if (!document.ok) throw new Error(document.error.code);
      bibFiles.set(item.location.file, document.document.source);
      continue;
    }
    const occurrence = project.project.citations.find(
      (c) =>
        c.key === item.citeKey &&
        c.keyLocation.file === item.location.file &&
        c.keyLocation.line === item.location.line &&
        c.keyLocation.column === item.location.column,
    );
    if (!occurrence) throw new Error(`no citation at ${item.id}`);
    if (fix.action === 'replace-key')
      project = replaceKey(project.project, occurrence, fix.key);
    else {
      project = removeKey(project.project, occurrence);
      const file = project.ok ? project.project.bibliographies[0]! : '';
      const removed = removeEntry(
        (
          parse(bibFiles.get(file) ?? files[file]!) as {
            ok: true;
          } & ReturnType<typeof parse>
        ).document,
        item.citeKey,
      );
      if (!removed.ok) throw new Error(removed.error.code);
      bibFiles.set(file, removed.document.source);
    }
    if (!project.ok) throw new Error(project.error.code);
    // Later items were located in the injected files; an edit on the same
    // line would move them, and the engine allows one error per sentence.
  }
  return { ...project.project.sources, ...Object.fromEntries(bibFiles) };
}

const entriesOf = (text: string) => {
  const parsed = parse(text);
  if (!parsed.ok) throw new Error(parsed.error.code);
  return new Map(
    parsed.document.entries.map((entry) => [
      entry.key,
      parsed.document.source.slice(entry.span.start, entry.span.end),
    ]),
  );
};

describe('injection on the fixture papers', () => {
  for (const paper of ['paper-a', 'paper-b'] as const) {
    it(`${paper}: same seed gives the same bytes, another seed differs`, async () => {
      const first = await fixtureRun(paper, 7);
      const again = await fixtureRun(paper, 7);
      expect(JSON.stringify(again.files)).toBe(JSON.stringify(first.files));
      expect(JSON.stringify(again.manifest)).toBe(
        JSON.stringify(first.manifest),
      );
      const other = await fixtureRun(paper, 8);
      expect(JSON.stringify(other.manifest)).not.toBe(
        JSON.stringify(first.manifest),
      );
    });

    it(`${paper}: every error is in a valid manifest at the right location`, async () => {
      const { files, manifest, report } = await fixtureRun(paper, 7);
      expect(goldManifestSchema.safeParse(manifest).success).toBe(true);
      expect(manifest.view).toBe('V0');
      const errors = errorsOf(manifest.items);
      expect(errors.length).toBeGreaterThanOrEqual(small.minErrors);
      expect(errors.length).toBe(
        ERROR_FAMILIES.reduce((sum, f) => sum + report.injected[f], 0),
      );
      expect(new Set(errors.map((item) => item.kind[1])).size).toBe(4);
      for (const item of manifest.items) {
        const line = lineAt(files, item);
        if (['E1', 'E3', 'E4'].includes(item.kind))
          expect(line.slice(item.location.column - 1)).toMatch(
            new RegExp(`^${item.citeKey}[,}]`),
          );
        else {
          expect(item.location.column).toBe(1);
          expect(line).toMatch(new RegExp(`^@\\w+\\{${item.citeKey},`));
        }
      }
    });

    it(`${paper}: entries and lines without an error are byte-identical`, async () => {
      const { sources, files, manifest } = await fixtureRun(paper, 7);
      const errors = errorsOf(manifest.items);
      expect(Object.keys(files).sort()).toEqual(Object.keys(sources).sort());
      const changed = new Set(
        errors.filter((i) => i.kind.startsWith('E2')).map((i) => i.citeKey),
      );
      const before = entriesOf(sources['refs.bib']!);
      const after = entriesOf(files['refs.bib']!);
      for (const [key, text] of before)
        if (!changed.has(key)) expect(after.get(key)).toBe(text);
      expect(after.size).toBe(
        before.size +
          errors.filter((i) => i.kind === 'E1' || i.kind === 'E4').length,
      );
      for (const file of Object.keys(sources).filter((f) =>
        f.endsWith('.tex'),
      )) {
        const touched = new Set(
          errors
            .filter((i) => i.location.file === file)
            .map((i) => i.location.line),
        );
        const was = sources[file]!.split(/\r\n|\r|\n/);
        const now = files[file]!.split(/\r\n|\r|\n/);
        expect(now.length).toBe(was.length);
        was.forEach((line, index) => {
          if (!touched.has(index + 1)) expect(now[index]).toBe(line);
        });
      }
    });

    it(`${paper}: applying the gold repairs restores the original paper`, async () => {
      const { sources, files, manifest } = await fixtureRun(paper, 7);
      const repaired = repair(files, manifest.items);
      for (const file of Object.keys(sources).filter((f) => f.endsWith('.tex')))
        expect(repaired[file]).toBe(sources[file]);
      expect([...entriesOf(repaired['refs.bib']!)]).toEqual([
        ...entriesOf(sources['refs.bib']!),
      ]);
    });

    it(`${paper}: controls are the cited entries no error involves`, async () => {
      const { manifest } = await fixtureRun(paper, 7);
      const errors = errorsOf(manifest.items);
      const involved = new Set(
        errors.flatMap((item) => [
          item.citeKey,
          ...(item.goldRepair.action === 'replace-key'
            ? [item.goldRepair.key]
            : []),
        ]),
      );
      const controls = manifest.items.filter((i) => i.kind === 'control');
      expect(controls.length).toBeGreaterThan(0);
      for (const control of controls)
        expect(involved.has(control.citeKey)).toBe(false);
      expect(controls.length + involved.size).toBe(
        8 + errors.filter((i) => i.kind === 'E1' || i.kind === 'E4').length,
      );
    });
  }

  it('reports a fixture as below the minimum under the real limits', async () => {
    const result = injectPaper(await load('paper-a'), {
      paper: { id: 'fixture-paper-a', version: 1 },
      seed: 7,
    });
    expect(result.ok && result.report.belowMinimum).toBe(true);
    // 20% of 8 cited entries: one entry may have its metadata changed.
    expect(result.ok && result.report.injected.E2).toBe(1);
  });
});

describe('limits on a paper of realistic size', () => {
  it('injects 8 to 12 errors with one per sentence and per entry', () => {
    for (let seed = 0; seed < 25; seed++) {
      const result = injectPaper(syntheticPaper(40), syntheticOptions(seed));
      if (!result.ok) throw new Error(result.error.code);
      const { manifest, report } = result;
      const errors = errorsOf(manifest.items);
      expect(report.belowMinimum).toBe(false);
      expect(errors.length).toBe(report.target);
      expect(errors.length).toBeGreaterThanOrEqual(DEFAULT_LIMITS.minErrors);
      expect(errors.length).toBeLessThanOrEqual(DEFAULT_LIMITS.maxErrors);
      expect(report.injected.E2).toBeLessThanOrEqual(8);
      // One sentence per line: the lines carrying an error must be distinct,
      // counting every line that cites an entry with changed metadata.
      const texLines = result.files['main.tex']!.split('\n');
      const lines: number[] = [];
      for (const item of errors)
        if (item.kind.startsWith('E2'))
          texLines.forEach((line, index) => {
            if (line.includes(`{${item.citeKey}}`)) lines.push(index + 1);
          });
        else lines.push(item.location.line);
      expect(new Set(lines).size).toBe(lines.length);
      const keys = errors.flatMap((item) => [
        item.citeKey,
        ...(item.goldRepair.action === 'replace-key'
          ? [item.goldRepair.key]
          : []),
      ]);
      expect(new Set(keys).size).toBe(keys.length);
      expect(repair(result.files, manifest.items)['main.tex']).toBe(
        syntheticPaper(40)['main.tex'],
      );
    }
  });

  it('never shifts a year by one and never past the corpus year', () => {
    const seen = new Set<number>();
    for (let seed = 0; seed < 60; seed++) {
      const result = injectPaper(syntheticPaper(40), syntheticOptions(seed));
      if (!result.ok) throw new Error(result.error.code);
      for (const item of result.manifest.items)
        if (item.kind === 'E2-year') {
          const delta = Number(item.injected) - Number(item.original);
          seen.add(Math.abs(delta));
          expect(Math.abs(delta)).toBeGreaterThanOrEqual(2);
          expect(Math.abs(delta)).toBeLessThanOrEqual(5);
          expect(Number(item.injected)).toBeLessThanOrEqual(2026);
        }
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('keeps the delimiter style and line endings of the input', () => {
    const result = injectPaper(syntheticPaper(40, '\r\n'), syntheticOptions(3));
    if (!result.ok) throw new Error(result.error.code);
    for (const text of Object.values(result.files))
      expect(text).not.toMatch(/(?<!\r)\n/);
    const bib = result.files['refs.bib']!;
    for (const item of result.manifest.items) {
      if (item.kind === 'E2-year')
        expect(bib).toContain(`year = ${item.injected},`);
      if (item.kind === 'E2-id')
        expect(bib).toContain(`doi = "${item.injected}"`);
    }
  });

  it('never leaves the same DOI on two entries', () => {
    // Every pool entry shares its DOI with another, and two reuse a DOI of
    // the paper itself: the worst case for duplicates.
    const pool = syntheticPool.map((entry, i) => ({
      ...entry,
      source: entry.source.replace(
        /doi = \{[^}]*\}/,
        `doi = {${i < 2 ? `10.1000/THINGS.${i + 1}` : `10.2000/shared.${i % 4}`}}`,
      ),
    }));
    let swaps = 0;
    for (let seed = 0; seed < 40; seed++) {
      const result = injectPaper(syntheticPaper(40), {
        ...syntheticOptions(seed),
        pool,
      });
      if (!result.ok) throw new Error(result.error.code);
      const dois = [
        ...result.files['refs.bib']!.matchAll(/doi = ["{]([^"}]*)["}]/g),
      ].map((match) => match[1]!.toLowerCase());
      expect(new Set(dois).size).toBe(dois.length);
      for (const item of result.manifest.items)
        if (item.kind === 'E2-id') {
          swaps++;
          expect(item.injected).toMatch(/^10\.2000\//);
        }
    }
    expect(swaps).toBeGreaterThan(5);
  });

  it('adds E1 and E4 keys on either side of the host key', () => {
    const sides = new Set<string>();
    for (let seed = 0; seed < 25; seed++) {
      const result = injectPaper(syntheticPaper(40), syntheticOptions(seed));
      if (!result.ok) throw new Error(result.error.code);
      for (const item of result.manifest.items)
        if (item.kind === 'E1' || item.kind === 'E4') {
          const line = lineAt(result.files, item);
          const before = line[item.location.column - 2];
          const after = line[item.location.column - 1 + item.citeKey.length];
          expect(`${before}${after}`).toMatch(/^(\{,|,\})$/);
          sides.add(`${item.kind}${before}`);
        }
      expect(repair(result.files, result.manifest.items)['main.tex']).toBe(
        syntheticPaper(40)['main.tex'],
      );
    }
    expect(sides).toEqual(new Set(['E1{', 'E1,', 'E4{', 'E4,']));
  });

  it('spreads E2 over its sub-types and takes E4 from another paper', () => {
    const kinds = new Set<string>();
    for (let seed = 0; seed < 25; seed++) {
      const result = injectPaper(syntheticPaper(40), syntheticOptions(seed));
      if (!result.ok) throw new Error(result.error.code);
      for (const item of result.manifest.items) {
        kinds.add(item.kind);
        if (item.kind === 'E4') {
          expect(item.note).toMatch(/^From 2608\.00001, key other\d+\.$/);
          expect(item.injected).toContain('Unrelated Finding');
        }
        if (item.kind === 'E2-title')
          expect(item.injected).toMatch(/^Unrelated Finding/);
      }
    }
    expect([...kinds].sort()).toEqual(
      [
        'E1',
        'E2-authors',
        'E2-id',
        'E2-title',
        'E2-venue',
        'E2-year',
        'E3',
        'E4',
        'control',
      ].sort(),
    );
  });
});

describe('E3 swaps in only off-topic entries', () => {
  it('reads content words without stop words, short words, numbers or TeX', () => {
    expect(
      contentWords(
        'Using Deep Learning for the {BERT} Model of \\emph{Transformers} in 2019',
      ),
    ).toEqual(['bert', 'transformer']);
    expect(contentWords('GLACIER Flow, glacier FLOW')).toEqual(
      contentWords('glacier flow'),
    );
    expect(contentWords('glacier flow')).toEqual(['flow', 'glacier']);
    expect(
      contentWords('J{\\"u}rgen and {\\\'E}cole~\\cite{x} [CITATION]'),
    ).toEqual(['citation', 'ecole', 'jurgen']);
    expect(
      contentWords('An Approach via the Networks of a Large Language'),
    ).toEqual([]);
    expect(sharesWord(['coral', 'reef'], ['reef'])).toBe(true);
    expect(sharesWord(['coral'], ['glacier', 'reefs'])).toBe(false);
  });

  it('never swaps in an entry that shares a word with the sentence or the displaced title', () => {
    const paper = topicPaper();
    const lines = paper['main.tex'].split('\n');
    const sectionOf = (line: number) =>
      line > lines.indexOf('\\section*{Second}') ? 2 : 1;
    let swaps = 0;
    for (let seed = 0; seed < 25; seed++) {
      const result = injectPaper(paper, syntheticOptions(seed));
      if (!result.ok) throw new Error(result.error.code);
      expect(result.report.shortfall.E3).toBe(0);
      for (const item of result.manifest.items) {
        if (item.goldRepair.action !== 'replace-key') continue;
        swaps++;
        const swapped = contentWords(titleOf(paper['refs.bib'], item.citeKey));
        const displaced = contentWords(
          titleOf(paper['refs.bib'], item.goldRepair.key),
        );
        const sentence = contentWords(lines[item.location.line - 1]!);
        expect(swapped.length).toBeGreaterThan(0);
        expect(sharesWord(swapped, displaced)).toBe(false);
        expect(sharesWord(swapped, sentence)).toBe(false);
        // Every entry has an off-topic candidate cited only in the other
        // section, so that preference always applies here.
        lines.forEach((line, index) => {
          if (line.includes(`{${item.citeKey}}`))
            expect(sectionOf(index + 1)).not.toBe(
              sectionOf(item.location.line),
            );
        });
      }
      expect(repair(result.files, result.manifest.items)['main.tex']).toBe(
        paper['main.tex'],
      );
    }
    expect(swaps).toBeGreaterThan(25);
  });

  it('skips E3 rather than relax the rule when every entry is on-topic', () => {
    const paper = topicPaper(true);
    for (let seed = 0; seed < 25; seed++) {
      const result = injectPaper(paper, syntheticOptions(seed));
      if (!result.ok) throw new Error(result.error.code);
      const { manifest, report } = result;
      expect(report.planned.E3).toBeGreaterThan(0);
      expect(report.injected.E3).toBe(0);
      expect(report.shortfall.E3).toBe(report.planned.E3);
      expect(report.shortfall.E1 + report.shortfall.E4).toBe(0);
      const errors = errorsOf(manifest.items);
      expect(errors.length).toBeLessThanOrEqual(DEFAULT_LIMITS.maxErrors);
      expect(report.injected.E2).toBeLessThanOrEqual(8);
      expect(errors.some((item) => item.kind === 'E3')).toBe(false);
      const texLines = result.files['main.tex']!.split('\n');
      const used: number[] = [];
      for (const item of errors)
        if (item.kind.startsWith('E2'))
          texLines.forEach((line, index) => {
            if (line.includes(`{${item.citeKey}}`)) used.push(index + 1);
          });
        else used.push(item.location.line);
      expect(new Set(used).size).toBe(used.length);
      const keys = errors.map((item) => item.citeKey);
      expect(new Set(keys).size).toBe(keys.length);
      expect(repair(result.files, manifest.items)['main.tex']).toBe(
        paper['main.tex'],
      );
    }
  });
});

describe('mix', () => {
  it('splits every total exactly and matches the target mix over a batch', () => {
    const sums = { E1: 0, E2: 0, E3: 0, E4: 0 };
    let all = 0;
    for (let seed = 0; seed < 400; seed++) {
      const total = 8 + (seed % 5);
      const split = allocate(total, createRng(seed, 'mix'));
      expect(ERROR_FAMILIES.reduce((sum, f) => sum + split[f], 0)).toBe(total);
      for (const family of ERROR_FAMILIES) {
        sums[family] += split[family];
        expect(
          Math.abs(split[family] - (total * ERROR_MIX[family]) / 100),
        ).toBeLessThan(1);
      }
      all += total;
    }
    for (const family of ERROR_FAMILIES)
      expect(
        Math.abs((100 * sums[family]) / all - ERROR_MIX[family]),
      ).toBeLessThan(1.5);
  });
});

describe('inputs the engine refuses or skips', () => {
  it('returns typed errors instead of throwing', () => {
    const noBib = injectPaper(
      {
        'main.tex':
          '\\documentclass{article}\n\\begin{document}\nText.\n\\end{document}\n',
      },
      syntheticOptions(1),
    );
    expect(noBib).toMatchObject({
      ok: false,
      error: { code: 'NO_BIBLIOGRAPHY' },
    });
    const twoRoots = injectPaper(
      {
        ...syntheticPaper(30),
        'other.tex':
          '\\documentclass{article}\n\\begin{document}\n\\end{document}\n',
      },
      syntheticOptions(1),
    );
    expect(twoRoots).toMatchObject({
      ok: false,
      error: { code: 'LOCATE_ROOT_AMBIGUOUS' },
    });
    const chosen = injectPaper(
      {
        ...syntheticPaper(30),
        'other.tex':
          '\\documentclass{article}\n\\begin{document}\n\\end{document}\n',
      },
      { ...syntheticOptions(1), root: 'main.tex' },
    );
    expect(chosen.ok).toBe(true);
    const badBib = injectPaper(
      { ...syntheticPaper(30), 'refs.bib': '@article{{broken,\n}' },
      syntheticOptions(1),
    );
    expect(badBib).toMatchObject({
      ok: false,
      error: { code: 'BIB_MALFORMED' },
    });
  });

  it('never puts an error on an entry with a duplicate key or field', () => {
    const paper = syntheticPaper(40);
    const bib =
      paper['refs.bib'] + '\n@misc{ref05,\n  title = {Shadowed}\n}\n' + '';
    const withDuplicateField = bib.replace(
      '@inproceedings{ref09,\n',
      '@inproceedings{ref09,\n  year = {1999},\n',
    );
    for (let seed = 0; seed < 25; seed++) {
      const result = injectPaper(
        { ...paper, 'refs.bib': withDuplicateField },
        syntheticOptions(seed),
      );
      if (!result.ok) throw new Error(result.error.code);
      expect(result.report.warnings).toMatchObject({
        DUPLICATE_ENTRY: 1,
        DUPLICATE_FIELD: 1,
      });
      for (const item of errorsOf(result.manifest.items)) {
        expect(['ref05', 'ref09']).not.toContain(item.citeKey);
        if (item.goldRepair.action === 'replace-key')
          expect(['ref05', 'ref09']).not.toContain(item.goldRepair.key);
      }
    }
  });

  it('puts at most one error in a sentence that cites twice', () => {
    for (let seed = 0; seed < 25; seed++) {
      const result = injectPaper(syntheticPaper(40), syntheticOptions(seed));
      if (!result.ok) throw new Error(result.error.code);
      const lines = errorsOf(result.manifest.items)
        .filter((item) => item.location.file === 'main.tex')
        .map((item) => item.location.line);
      expect(new Set(lines).size).toBe(lines.length);
    }
  });
});

describe('field values', () => {
  it('round-trips braces, quotes, accents and concatenation', () => {
    for (const value of [
      'Long Short-Term Memory',
      '{BERT}: Pre-training of Deep Bidirectional Transformers',
      'Hochreiter, Sepp and Schmidhuber, J{\\"u}rgen',
      'He said "hello"',
      '1997',
      '',
    ]) {
      expect(decodeValue(encodeValue(value))).toEqual({
        value,
        style: 'brace',
      });
    }
    expect(decodeValue('"Neural Computation"')).toEqual({
      value: 'Neural Computation',
      style: 'quote',
    });
    expect(decodeValue('1997')).toEqual({ value: '1997', style: 'number' });
    expect(decodeValue('"Proc. " # {of the} # " ACL"')).toEqual({
      value: 'Proc. of the ACL',
      style: 'concat',
    });
    expect(decodeValue('jan')).toBeNull();
    expect(decodeValue('"Proc. " # acl')).toBeNull();
    expect(decodeValue('{unbalanced')).toBeNull();
    expect(encodeValue('Neural Computation', 'quote')).toBe(
      '"Neural Computation"',
    );
    expect(encodeValue('2001', 'number')).toBe('2001');
    expect(encodeValue('in press', 'number')).toBe('{in press}');
    expect(encodeValue('He said "hello"', 'quote')).toBe('{He said "hello"}');
    expect(() => encodeValue('}{')).toThrow('BIB_VALUE_UNBALANCED');
    // Every encoded value is one expression the parser accepts unchanged.
    const document = parse('@misc{k,\n  title = {x}\n}');
    if (!document.ok) throw new Error('fixture');
    const set = setField(
      document.document,
      'k',
      'title',
      encodeValue('A {B} "c" # d'),
    );
    expect(
      set.ok &&
        decodeValue(set.document.entries[0]!.fields[0]!.expression)?.value,
    ).toBe('A {B} "c" # d');
  });

  it('splits authors outside braces only', () => {
    expect(
      splitAuthors('{Barnes and Noble} and Smith, Jo\n  and others').map(
        (p) => p.text,
      ),
    ).toEqual(['{Barnes and Noble}', 'Smith, Jo', 'others']);
  });

  it('changes authors without touching a braced name or "others"', () => {
    const entry = parse(
      '@misc{k,\n  author = {{Google DeepMind} and Smith, Jo and others}\n}',
    );
    if (!entry.ok) throw new Error('fixture');
    const context = {
      titles: [],
      ownTitles: [],
      ids: { doi: [], eprint: [] },
      maxYear: 2026,
    };
    const seen = new Set<string>();
    for (let seed = 0; seed < 40; seed++) {
      const change = mutate(
        'E2-authors',
        entry.document.entries[0]!,
        context,
        createRng(seed, 'a'),
      );
      expect(change).not.toBeNull();
      expect(change!.injected).not.toBe(change!.original);
      expect(change!.injected).toContain('others');
      expect(change!.injected.endsWith('others')).toBe(true);
      const people = splitAuthors(change!.injected).map((p) => p.text);
      if (people.includes('{Google DeepMind}') && people.length === 3)
        expect(people[1]).toMatch(/^[A-Z][a-z]+, Jo$/);
      seen.add(String(people.length));
    }
    expect(seen).toEqual(new Set(['2', '3', '4']));
  });

  it('skips a sub-type when the field is missing or not a literal', () => {
    const entry = parse(
      '@misc{k,\n  title = {T},\n  year = "in press",\n  journal = jmlr\n}',
    );
    if (!entry.ok) throw new Error('fixture');
    const context = {
      titles: ['Other'],
      ownTitles: ['T'],
      ids: { doi: ['10.1/x'], eprint: [] },
      maxYear: 2026,
    };
    const only = entry.document.entries[0]!;
    expect(mutate('E2-authors', only, context, createRng(1, 'a'))).toBeNull();
    expect(mutate('E2-year', only, context, createRng(1, 'a'))).toBeNull();
    expect(mutate('E2-venue', only, context, createRng(1, 'a'))).toBeNull();
    expect(mutate('E2-id', only, context, createRng(1, 'a'))).toBeNull();
    expect(mutate('E2-title', only, context, createRng(1, 'a'))).toMatchObject({
      field: 'title',
      original: 'T',
      injected: 'Other',
    });
  });

  it('never swaps a venue for another name of the same venue', () => {
    const conferences = [
      'Advances in Neural Information Processing Systems',
      'Proceedings of the IEEE/CVF Conference on Computer Vision and Pattern Recognition',
      'International Conference on Machine Learning',
    ];
    for (let seed = 0; seed < 40; seed++) {
      const rng = createRng(seed, 'v');
      expect(
        otherVenue(
          rng,
          conferences,
          'Proceedings of the IEEE Conference on Computer Vision and Pattern Recognition',
        ),
      ).not.toMatch(/Pattern Recognition/);
      expect(otherVenue(rng, conferences, 'CVPR')).not.toMatch(
        /Pattern Recognition/,
      );
      expect(otherVenue(rng, conferences, 'NeurIPS 2019')).not.toMatch(
        /Neural/,
      );
      expect(otherVenue(rng, conferences, 'Proc. of ICML')).not.toMatch(
        /Machine Learning/,
      );
    }
    expect(
      otherVenue(createRng(1, 'v'), conferences, 'Proceedings of the 2019'),
    ).toBeNull();
  });

  it('fabricates entries the parser accepts, with free keys and new titles', () => {
    const taken = new Set<string>();
    const titles = new Set<string>();
    for (let n = 0; n < 50; n++) {
      const made = fabricateEntry(createRng(n, 'e1'), {
        taken,
        titles,
        newline: '\n',
        maxYear: 2026,
      });
      expect(taken.has(made.key)).toBe(false);
      expect(titles.has(made.title)).toBe(false);
      taken.add(made.key);
      titles.add(made.title);
      const parsed = parse(made.source);
      expect(parsed.ok && parsed.document.entries.length).toBe(1);
      const year = Number(/year = \{(\d{4})\}/.exec(made.source)![1]);
      expect(year).toBeGreaterThanOrEqual(2020);
      expect(year).toBeLessThanOrEqual(2025);
    }
  });
});

// Authors of other papers, in the forms bibliographies use. None is a
// template name.
const PEOPLE = [
  ['Maria', 'Fernandes'],
  ['Haruto', 'Sato'],
  ['Amara', 'Nwosu'],
  ['Lukas', 'Becker'],
  ['Sofia', 'Romano'],
  ['Arjun', 'Mehta'],
  ['Chloe', 'Martin'],
  ['Mateo', 'Silva'],
  ['Leila', 'Haddad'],
  ['Oskar', 'Nilsson'],
  ['Priya', 'Raman'],
  ['Daniel', 'Cohen'],
  ['Yuki', 'Mori'],
  ['Kwame', 'Osei'],
  ['Petra', 'Novak'],
  ['Julien', 'Lambert'],
  ['Simran', 'Kaur'],
  ['Anna', 'Weber'],
  ['Diego', 'Ortiz'],
  ['Lin', 'Chen'],
  ['Jisoo', 'Park'],
  ['Daria', 'Ivanova'],
  ['Camille', 'Moreau'],
  ['Felix', 'Schmidt'],
  ['Marco', 'Rossi'],
  ['Omar', 'Ahmed'],
  ['Minjun', 'Kim'],
  ['Louis', 'Dubois'],
  ['Beatriz', 'Costa'],
  ['Ida', 'Hansen'],
  ['Marta', 'Kowalczyk'],
  ['Bence', 'Horvath'],
  ['Andrei', 'Popescu'],
  ['Jakob', 'Müller'],
  ['Siobhan', "O'Connor"],
  ['Ana', 'García-López'],
  ['Ren', 'Tanaka'],
  ['Eszter', 'Varga'],
  ['Olivia', 'Wright'],
  ['Hannah', 'Fischer'],
  ['Emre', 'Yilmaz'],
  ['Elsa', 'Andersson'],
  ['Pieter', 'van der Berg'],
] as const;
// Names that give no parts: TeX, initials, an organisation, "others".
const UNUSABLE = ['M{\\"u}ller, Karl', 'Ng, A. Y.', '{OpenAI}', 'others'];

/** 40 entries from one other paper, with varied author lists. */
function namedPool(plain = false) {
  return Array.from({ length: 40 }, (_, i) => {
    const people = Array.from({ length: 1 + (i % 4) }, (_, k) => {
      const [given, family] = PEOPLE[(i * 7 + k * 11) % PEOPLE.length]!;
      return i % 3 === 1 ? `${given} ${family}` : `${family}, ${given}`;
    });
    if (i % 5 === 2) people.push(UNUSABLE[i % UNUSABLE.length]!);
    const author = plain ? 'Vale, Di' : people.join(' and ');
    return {
      paperId: '2608.00001',
      key: `named${i}`,
      source: `@article{named${i},\n  title = {Separate Result ${i}},\n  author = {${author}},\n  journal = {Journal of Other Things},\n  year = {2016},\n  doi = {10.4000/named.${i}}\n}`,
    };
  });
}
/** The synthetic paper, with "Given Family" author fields when asked. */
function namedPaper(withComma: boolean) {
  const sources = syntheticPaper(40);
  return withComma
    ? sources
    : {
        ...sources,
        'refs.bib': sources['refs.bib']!.split(
          'Stone, Ada and Rivers, Ben and Hill, Cy',
        ).join('Ada Stone and Ben Rivers and Cy Hill'),
      };
}
const realNames = new Set(
  PEOPLE.map(([given, family]) => foldName(`${given} ${family}`)),
);
const templateFamilies = new Set<string>(SURNAMES);
const templateGivens = new Set<string>(GIVEN_NAMES);

/** Names an E2-authors item added or put in, as author strings. */
function newPeople(item: GoldItem) {
  const before = splitAuthors(item.original!).map((p) => p.text.trim());
  return splitAuthors(item.injected!)
    .map((p) => p.text.trim())
    .filter((text) => !before.includes(text));
}

describe('synthetic author names', () => {
  it('parses author forms and keeps only plain parts, sorted', () => {
    expect(parsePerson('van der Berg, Pieter')).toEqual({
      family: 'van der Berg',
      given: 'Pieter',
    });
    expect(parsePerson('Pieter van der Berg')).toEqual({
      family: 'van der Berg',
      given: 'Pieter',
    });
    expect(parsePerson('Ada Stone')).toEqual({ family: 'Stone', given: 'Ada' });
    expect(parsePerson('{Google DeepMind}')).toBeNull();
    expect(parsePerson('others')).toBeNull();
    const people = [
      'Rossi, Marco',
      'Anna Weber',
      'M{\\"u}ller, Karl',
      'Ng, A. Y.',
      'Smith, Jr, John',
      'Meta AI',
      'Gemini Team',
      'Ana García-López',
    ];
    const parts = collectNames(people);
    expect(parts.families).toEqual(['García-López', 'Rossi', 'Weber']);
    expect(parts.givens).toEqual(['Ana', 'Anna', 'Marco']);
    expect(parts.real.has('karl muller')).toBe(true);
    expect(parts.real.has('john smith')).toBe(true);
    expect(collectNames([...people].reverse())).toEqual(parts);
    expect(usable(parts)).toBe(false);
    expect(usable(poolNames(namedPool()))).toBe(true);
  });

  for (const withComma of [true, false])
    it(`builds E1 and E2-authors names from other papers (${withComma ? 'Family, Given' : 'Given Family'})`, () => {
      const operations = new Set<string>();
      let e1 = 0;
      for (let seed = 0; seed < 25; seed++) {
        const result = injectPaper(namedPaper(withComma), {
          ...syntheticOptions(seed),
          pool: namedPool(),
        });
        if (!result.ok) throw new Error(result.error.code);
        const names: { text: string; comma: boolean }[] = [];
        for (const item of result.manifest.items) {
          if (item.kind === 'E1') {
            e1++;
            const author = /author = \{(.*)\},/.exec(item.injected!)![1]!;
            for (const piece of splitAuthors(author))
              names.push({ text: piece.text, comma: true });
          }
          if (item.kind === 'E2-authors') {
            const added = newPeople(item);
            const count = (text: string) => splitAuthors(text).length;
            const change = count(item.injected!) - count(item.original!);
            operations.add(
              change > 0 ? 'add' : change < 0 ? 'drop' : 'replace',
            );
            for (const text of added) names.push({ text, comma: withComma });
          }
        }
        for (const { text, comma } of names) {
          const person = parsePerson(text)!;
          expect(text).not.toMatch(/[\\{}0-9]/);
          expect(text.includes(',')).toBe(comma);
          expect(templateFamilies.has(person.family)).toBe(false);
          expect(templateGivens.has(person.given)).toBe(false);
          expect(
            realNames.has(foldName(`${person.given} ${person.family}`)),
          ).toBe(false);
        }
      }
      expect(e1).toBeGreaterThan(20);
      expect(operations).toEqual(new Set(['add', 'drop', 'replace']));
    });

  it('falls back to the template names without a pool or with a small one', async () => {
    const fixture = await load('paper-a');
    const families: string[] = [];
    for (let seed = 0; seed < 10; seed++) {
      const runs = [
        // One pool author: too few parts.
        injectPaper(syntheticPaper(40), syntheticOptions(seed)),
        injectPaper(syntheticPaper(40), {
          ...syntheticOptions(seed),
          pool: [],
        }),
        injectPaper(fixture, {
          paper: { id: 'fixture-paper-a', version: 1 },
          seed,
          limits: small,
        }),
      ];
      for (const result of runs) {
        if (!result.ok) throw new Error(result.error.code);
        for (const item of result.manifest.items) {
          if (item.kind === 'E1') {
            const author = /author = \{(.*)\},/.exec(item.injected!)![1]!;
            for (const piece of splitAuthors(author))
              families.push(parsePerson(piece.text)!.family);
          }
          if (item.kind === 'E2-authors')
            for (const text of newPeople(item))
              families.push(parsePerson(text)!.family);
        }
      }
    }
    expect(families.length).toBeGreaterThan(30);
    for (const family of families)
      expect(templateFamilies.has(family)).toBe(true);
  });

  it('changes only the name strings, and the same seed gives the same bytes', () => {
    for (let seed = 0; seed < 10; seed++) {
      const named = injectPaper(syntheticPaper(40), {
        ...syntheticOptions(seed),
        pool: namedPool(),
      });
      const again = injectPaper(syntheticPaper(40), {
        ...syntheticOptions(seed),
        pool: namedPool(),
      });
      const template = injectPaper(syntheticPaper(40), {
        ...syntheticOptions(seed),
        pool: namedPool(true),
      });
      if (!named.ok || !again.ok || !template.ok) throw new Error('inject');
      expect(JSON.stringify(again)).toBe(JSON.stringify(named));
      // Same sites, entries and kinds; E1 keys start with the new surname.
      const shape = (items: readonly GoldItem[]) =>
        items.map((item) =>
          [
            item.id,
            item.kind,
            item.location.file,
            item.location.line,
            item.kind === 'E1' ? '' : item.citeKey,
            item.kind.startsWith('E2') && item.kind !== 'E2-authors'
              ? item.injected
              : '',
          ].join(' '),
        );
      expect(shape(named.manifest.items)).toEqual(
        shape(template.manifest.items),
      );
      const titles = (items: readonly GoldItem[]) =>
        items
          .filter((item) => item.kind === 'E1')
          .map((item) =>
            item
              .injected!.replace(/author = \{.*\},/, '')
              .replace(/\{\w+,/, ''),
          );
      expect(titles(named.manifest.items)).toEqual(
        titles(template.manifest.items),
      );
    }
  });
});

describe('command-line helpers', () => {
  it('reads a paper directory and names it', async () => {
    const sources = await load('paper-b');
    expect(Object.keys(sources).sort()).toEqual([
      'main.tex',
      'refs.bib',
      'sections/intro.tex',
      'sections/method.tex',
    ]);
    expect(paperIdFor(join(fixtures, 'paper-b'))).toBe('fixture-paper-b');
    expect(paperIdFor('/x/2608.01692')).toBe('2608.01692');
    expect(poolFrom('fixture-paper-b', sources)).toHaveLength(8);
  });
});
