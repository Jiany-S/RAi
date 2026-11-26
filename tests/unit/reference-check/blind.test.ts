import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  hasLiteralMacroDefinition,
  identityEdits,
  linkEdits,
  macroBodyEdits,
} from '../../../evals/benchmarks/reference-check/blind/identity.js';
import {
  blindPaper,
  type BlindOptions,
  type BlindResult,
} from '../../../evals/benchmarks/reference-check/blind/index.js';
import {
  assignKeys,
  renameBibliography,
} from '../../../evals/benchmarks/reference-check/blind/keys.js';
import {
  applyEdits,
  commentEdits,
  offsetAt,
  readCommand,
} from '../../../evals/benchmarks/reference-check/blind/tex.js';
import { decodeValue } from '../../../evals/benchmarks/reference-check/inject/bibvalue.js';
import {
  poolFrom,
  readSources,
} from '../../../evals/benchmarks/reference-check/inject/cli.js';
import { SURNAMES } from '../../../evals/benchmarks/reference-check/inject/fabricate.js';
import { injectPaper } from '../../../evals/benchmarks/reference-check/inject/index.js';
import { splitAuthors } from '../../../evals/benchmarks/reference-check/inject/metadata.js';
import {
  collectNames,
  foldName,
  parsePerson,
} from '../../../evals/benchmarks/reference-check/inject/names.js';
import { createRng } from '../../../evals/benchmarks/reference-check/inject/rng.js';
import {
  goldManifestSchema,
  type GoldItem,
  type GoldManifest,
} from '../../../evals/benchmarks/reference-check/schema.js';
import { parse } from '../../../src/references/bibtex/index.js';
import { locate } from '../../../src/references/latex/index.js';

const fixtures = join(import.meta.dirname, 'fixtures');
const B = '\\';
const strip = (text: string) => applyEdits(text, commentEdits(text)).text;

type Blinded = Extract<BlindResult, { ok: true }>;
function blindOk(
  files: Record<string, string>,
  manifest: GoldManifest,
  seed = 5,
  options: Partial<BlindOptions> = {},
): Blinded {
  const result = blindPaper(files, manifest, { ...options, seed });
  if (!result.ok)
    throw new Error(`${result.error.code}: ${result.error.message}`);
  return result;
}

async function fixture(paper: 'paper-a' | 'paper-b') {
  const other = paper === 'paper-a' ? 'paper-b' : 'paper-a';
  const sources = await readSources(join(fixtures, paper));
  const injected = injectPaper(sources, {
    paper: { id: `fixture-${paper}`, version: 1 },
    seed: 7,
    pool: poolFrom(
      `fixture-${other}`,
      await readSources(join(fixtures, other)),
    ),
    limits: { minErrors: 4, maxErrors: 6, maxModifiedShare: 0.5 },
  });
  if (!injected.ok) throw new Error(injected.error.code);
  return { sources, injected };
}

const pad = (n: number) => String(n).padStart(2, '0');
const entry = (i: number) =>
  [
    `@inproceedings{ref${pad(i)},`,
    `  title = {Study Number ${i} of Many Different Things},`,
    `  author = {Stone, Ada and Rivers, Ben and Hill, Cy},`,
    `  booktitle = {Proceedings of the Workshop on Things},`,
    `  year = ${2000 + (i % 20)},`,
    `  doi = "10.1000/things.${i}"`,
    `}`,
  ].join('\n');
const pool = Array.from({ length: 12 }, (_, i) => ({
  paperId: '2608.00001',
  key: `other${i}`,
  source: `@article{other${i},\n  title = {Unrelated Finding ${i} in Detail},\n  author = {Vale, Di},\n  journal = {Journal of Other Things},\n  year = {2015}\n}`,
}));

/** A 40-entry paper with everything blinding has to deal with. */
function awkwardPaper(extraBody: string[] = [], extraPreamble: string[] = []) {
  const bib = [
    '@string{things = "Workshop on Things"}',
    ...Array.from({ length: 40 }, (_, i) => entry(i + 1)),
    'ref07 was added late; see the notes.',
    '@misc{TinyLlama,\n  title = {The TinyLlama Model Card},\n  crossref = {ref01}\n}',
    '@misc{ref05,\n  title = {Shadowed Duplicate of Five}\n}',
    '@comment{ref09 is doubtful}',
  ].join('\n\n');
  const body = Array.from(
    { length: 40 },
    (_, i) =>
      `Claim number ${i + 1} holds~${B}cite{ref${pad(i + 1)}} and also elsewhere~${B}citep{ref${pad(((i + 7) % 40) + 1)}}.`,
  );
  const tex = [
    `${B}documentclass{article}`,
    `${B}title{A Very Particular Study of Things}`,
    `${B}author{Jo Smith${B}thanks{Funded by the Things Fund.} ${B}and Al Jones}`,
    `${B}citestyle{plain}`,
    ...extraPreamble,
    `${B}begin{document}`,
    `${B}maketitle`,
    `% an old remark about ${B}cite{ref03}`,
    `${B}begin{comment}`,
    `Dropped text~${B}cite{ref04}.`,
    `${B}end{comment}`,
    ...body.slice(0, 20),
    `We run everything with TinyLlama~${B}cite{TinyLlama}. % ref11 was here`,
    `Code is at ${B}url{https://github.com/jo-smith/things}; see arXiv:2608.00002.`,
    ...body.slice(20),
    ...extraBody,
    `${B}nocite{*}`,
    `${B}section*{Acknowledgements}`,
    `We thank the Things Lab.`,
    `${B}bibliography{refs}`,
    `${B}end{document}`,
    '',
  ].join('\n');
  return {
    'main.tex': tex,
    'refs.bib': bib + '\n',
    'main.bbl': `${B}bibitem{ref01} Stone et al.`,
    'old.bib': entry(99),
    'draft.tex': `An unused draft citing ${B}cite{ref02}.`,
    'style.sty': `${B}ProvidesPackage{style}`,
  };
}
function awkward(extraBody: string[] = [], extraPreamble: string[] = []) {
  const sources = awkwardPaper(extraBody, extraPreamble);
  const injected = injectPaper(sources, {
    paper: { id: '2608.00002', version: 1 },
    seed: 11,
    pool,
  });
  if (!injected.ok) throw new Error(injected.error.code);
  return { sources, injected };
}

const lineOf = (files: Record<string, string>, item: GoldItem) =>
  files[item.location.file]!.split(/\r\n|\r|\n/)[item.location.line - 1]!;
function expectLocations(
  files: Record<string, string>,
  manifest: GoldManifest,
) {
  for (const item of manifest.items) {
    expect(item.citeKey).toMatch(/^r\d{3}$/);
    const line = lineOf(files, item);
    if (['E1', 'E3', 'E4'].includes(item.kind))
      expect(line.slice(item.location.column - 1)).toMatch(
        new RegExp(`^${item.citeKey}[,}]`),
      );
    else expect(line).toMatch(new RegExp(`^@\\w+\\{${item.citeKey},`));
  }
}
const kindsOf = (manifest: GoldManifest) =>
  manifest.items
    .filter((item) => item.kind.startsWith('E'))
    .map((item) => item.kind)
    .sort();

describe('blinding the fixture papers', () => {
  for (const paper of ['paper-a', 'paper-b'] as const) {
    it(`${paper}: same seed gives the same bytes, another seed another key map`, async () => {
      const { injected } = await fixture(paper);
      const first = blindOk(injected.files, injected.manifest);
      const again = blindOk(injected.files, injected.manifest);
      expect(JSON.stringify(again)).toBe(JSON.stringify(first));
      const other = blindOk(injected.files, injected.manifest, 6);
      expect(other.keymap).not.toEqual(first.keymap);
    });

    it(`${paper}: no original key and no title remain`, async () => {
      const { sources, injected } = await fixture(paper);
      const { files, keymap } = blindOk(injected.files, injected.manifest);
      const output = Object.values(files).join('\n');
      for (const key of Object.keys(keymap)) expect(output).not.toContain(key);
      const title = /\\title\{([^}]*)\}/.exec(sources['main.tex']!)![1]!;
      expect(output).not.toContain(title);
      expect(output).not.toContain('Fixture Author');
      expect(output).toContain(`${B}title{Anonymous Manuscript}`);
      expect(output).toContain(`${B}author{Anonymous}`);
    });

    it(`${paper}: the V2 manifest matches the blinded files`, async () => {
      const { injected } = await fixture(paper);
      const { files, manifest, keymap, report } = blindOk(
        injected.files,
        injected.manifest,
      );
      expect(goldManifestSchema.safeParse(manifest).success).toBe(true);
      expect(manifest.view).toBe('V2');
      expect(manifest.seed).toBe(injected.manifest.seed);
      expectLocations(files, manifest);
      expect(kindsOf(manifest)).toEqual(kindsOf(injected.manifest));
      // Every V0 error keeps its ID and its repair, with keys mapped.
      for (const before of injected.manifest.items) {
        if (!before.kind.startsWith('E')) continue;
        const after = manifest.items.find((item) => item.id === before.id)!;
        expect(after.kind).toBe(before.kind);
        expect(after.citeKey).toBe(keymap[before.citeKey]);
        if (before.goldRepair.action === 'replace-key')
          expect(after.goldRepair).toEqual({
            action: 'replace-key',
            key: keymap[before.goldRepair.key],
          });
        else expect(after.goldRepair).toEqual(before.goldRepair);
      }
      const controlsBefore = injected.manifest.items.filter(
        (item) => item.kind === 'control',
      ).length;
      const targets = manifest.items.filter((i) => i.kind === 'repair-target');
      expect(targets.length).toBe(Math.round(0.3 * controlsBefore));
      expect(report.scrambled).toBe(targets.length);
      expect(report.controls + targets.length).toBe(controlsBefore);
    });

    it(`${paper}: entries are sorted by new key, keep their values and share one layout`, async () => {
      const { injected } = await fixture(paper);
      const { files, manifest, keymap } = blindOk(
        injected.files,
        injected.manifest,
      );
      const after = parse(files['refs.bib']!);
      const before = parse(injected.files['refs.bib']!);
      if (!after.ok || !before.ok) throw new Error('parse');
      const keys = after.document.entries.map((e) => e.key);
      expect(keys).toEqual([...keys].sort());
      const scrambled = new Set(
        manifest.items
          .filter((item) => item.kind === 'repair-target')
          .map((item) => item.citeKey),
      );
      const values = (entry: (typeof after.document.entries)[number]) =>
        Object.fromEntries(
          entry.fields.map((field) => [
            field.name.toLowerCase(),
            decodeValue(field.expression)?.value,
          ]),
        );
      for (const old of before.document.entries) {
        const renamed = keymap[old.key]!;
        const now = after.document.entries.find((e) => e.key === renamed)!;
        expect(now.type).toBe(old.type);
        if (!scrambled.has(renamed)) expect(values(now)).toEqual(values(old));
      }
      // Injected and original entries cannot be told apart by layout: the
      // same indentation, braces around every value, and one field order.
      const order = [
        'author',
        'editor',
        'title',
        'booktitle',
        'journal',
        'year',
      ];
      for (const entry of after.document.entries) {
        const text = after.document.source.slice(
          entry.span.start,
          entry.span.end,
        );
        const lines = text.split(/\r?\n/);
        expect(lines[0]).toBe(`@${entry.type}{${entry.key},`);
        expect(lines.at(-1)).toBe('}');
        for (const line of lines.slice(1, -1))
          expect(line).toMatch(/^ {2}[a-z][a-z0-9+_:-]* = \{.*\},?$/);
        const ranks = entry.fields
          .map((field) => order.indexOf(field.name))
          .filter((rank) => rank >= 0);
        expect(ranks).toEqual([...ranks].sort((x, y) => x - y));
      }
    });

    it(`${paper}: gold repairs of scrambled entries give back the original fields`, async () => {
      const { injected } = await fixture(paper);
      const { files, manifest, keymap } = blindOk(
        injected.files,
        injected.manifest,
      );
      const before = parse(injected.files['refs.bib']!);
      const after = parse(files['refs.bib']!);
      if (!after.ok || !before.ok) throw new Error('parse');
      const oldKey = Object.fromEntries(
        Object.entries(keymap).map(([old, renamed]) => [renamed, old]),
      );
      const targets = manifest.items.filter((i) => i.kind === 'repair-target');
      expect(targets.length).toBeGreaterThan(0);
      for (const item of targets) {
        if (item.goldRepair.action !== 'restore-fields')
          throw new Error('kind');
        const was = before.document.entries.find(
          (e) => e.key === oldKey[item.citeKey],
        )!;
        const now = after.document.entries.find((e) => e.key === item.citeKey)!;
        const injectedFields = JSON.parse(item.injected!) as Record<
          string,
          string | null
        >;
        expect(JSON.parse(item.original!)).toEqual(item.goldRepair.fields);
        for (const [name, value] of Object.entries(item.goldRepair.fields)) {
          expect(['title', 'author', 'year']).toContain(name);
          const original = was.fields.find((f) => f.name === name)!.expression;
          expect(original.slice(1, -1)).toBe(value);
          const current = now.fields.find((f) => f.name === name);
          if (injectedFields[name] === null) expect(current).toBeUndefined();
          else {
            expect(current!.expression.slice(1, -1)).toBe(injectedFields[name]);
            expect(injectedFields[name]).not.toBe(value);
          }
        }
        if (injectedFields.year)
          expect(
            Math.abs(
              Number(injectedFields.year) - Number(item.goldRepair.fields.year),
            ),
          ).toBe(1);
        if (injectedFields.title)
          expect(injectedFields.title.split(' ').length).toBe(3);
      }
    });
  }
});

describe('blinding an awkward paper', () => {
  it('removes every old key, comment, build file and identity mark', () => {
    const { injected } = awkward();
    const { files, manifest, keymap, report } = blindOk(
      injected.files,
      injected.manifest,
    );
    expect(Object.keys(files).sort()).toEqual([
      'main.tex',
      'refs.bib',
      'style.sty',
    ]);
    expect(report.deletedFiles).toEqual(['draft.tex', 'main.bbl', 'old.bib']);
    const output = Object.values(files).join('\n');
    expect(output).not.toMatch(/ref\d\d/);
    expect(output).not.toMatch(/other\d/);
    expect(output).not.toContain('{TinyLlama}');
    expect(output).not.toContain('old remark');
    expect(output).not.toContain('Dropped text');
    expect(output).not.toContain('was here');
    expect(output).not.toContain('doubtful');
    expect(output).not.toContain('added late');
    expect(output).not.toContain('A Very Particular Study');
    expect(output).not.toContain('Jo Smith');
    expect(output).not.toContain('Things Fund');
    expect(output).not.toContain('Things Lab');
    expect(output).not.toContain('github.com');
    expect(output).not.toContain('2608.00002');
    expect(output).toContain('https://anonymous.invalid/');
    expect(output).toContain('arXiv:0000.00000');
    // Kept: the wildcard, the style command, the macro and the word in prose.
    expect(files['main.tex']).toContain(`${B}nocite{*}`);
    expect(files['main.tex']).toContain(`${B}citestyle{plain}`);
    expect(files['main.tex']).toContain('with TinyLlama~');
    expect(files['refs.bib']).toContain('@string{things');
    expect(report.keyLikeWords).toEqual(['TinyLlama']);
    expect(report.identity).toMatchObject({
      title: 1,
      author: 1,
      'acknowledgement section': 1,
    });
    expect(report.linksReplaced).toBe(1);
    expect(report.arxivIdsReplaced).toBe(1);
    expect(report.titleChecked).toBe(true);
    // The shadowed duplicate and the crossref follow their entry's new key.
    const bib = parse(files['refs.bib']!);
    if (!bib.ok) throw new Error('parse');
    expect(bib.document.allEntries.length).toBe(
      42 + manifest.items.filter((i) => ['E1', 'E4'].includes(i.kind)).length,
    );
    expect(
      bib.document.allEntries.filter((e) => e.key === keymap.ref05).length,
    ).toBe(2);
    const model = bib.document.entries.find((e) => e.key === keymap.TinyLlama)!;
    expect(model.fields.find((f) => f.name === 'crossref')!.expression).toBe(
      `{${keymap.ref01}}`,
    );
    expect(goldManifestSchema.safeParse(manifest).success).toBe(true);
    expectLocations(files, manifest);
    expect(kindsOf(manifest)).toEqual(kindsOf(injected.manifest));
    // The blinded paper is still a readable project with the same citations.
    const before = locate(injected.files);
    const after = locate(files);
    expect(before.ok && after.ok && after.project.citations.length).toBe(
      before.ok && before.project.citations.length,
    );
  });

  it('renames a cited key that has no bibliography entry', () => {
    const { injected } = awkward([`Also see~${B}cite{ghost2020missing}.`]);
    const { files, keymap } = blindOk(injected.files, injected.manifest);
    expect(keymap.ghost2020missing).toMatch(/^r\d{3}$/);
    expect(Object.values(files).join('\n')).not.toContain('ghost2020missing');
    expect(files['main.tex']).toContain(
      `Also see~${B}cite{${keymap.ghost2020missing}}.`,
    );
    expect(files['refs.bib']).not.toContain(`{${keymap.ghost2020missing},`);
  });

  it('refuses a paper whose citations it cannot read', () => {
    const { injected } = awkward(
      [`As shown~${B}mycite{ref12}.`],
      [`${B}newcommand{${B}mycite}[1]{${B}citep{#1}}`],
    );
    expect(
      blindPaper(injected.files, injected.manifest, { seed: 5 }),
    ).toMatchObject({ ok: false, error: { code: 'UNLOCATED_CITATION' } });
  });

  it('refuses a title defined in paper-macros.sty', () => {
    const { injected } = awkward([], [`${B}usepackage{paper-macros}`]);
    const files = {
      ...injected.files,
      'main.tex': injected.files['main.tex']!.replace(
        `${B}title{A Very Particular Study of Things}`,
        `${B}title{${B}paperTitle}`,
      ),
      'paper-macros.sty': `${B}newcommand{${B}paperTitle}{Specific Original Article Title}`,
    };
    expect(blindPaper(files, injected.manifest, { seed: 5 })).toEqual({
      ok: false,
      error: { code: 'IDENTITY_IN_SUPPORT_FILE', message: 'paper-macros.sty' },
    });
  });

  it.each(['sty', 'cls', 'bst'])(
    'refuses title words in retained .%s files',
    (extension) => {
      const { injected } = awkward();
      const file = `support.${extension}`;
      const files = {
        ...injected.files,
        [file]: '% A VERY PARTICULAR STUDY\n% OF THINGS',
      };
      expect(blindPaper(files, injected.manifest, { seed: 5 })).toEqual({
        ok: false,
        error: { code: 'IDENTITY_IN_SUPPORT_FILE', message: file },
      });
    },
  );

  it('refuses an author defined in paper-macros.sty', () => {
    const { injected } = awkward([], [`${B}usepackage{paper-macros}`]);
    const files = {
      ...injected.files,
      'main.tex': injected.files['main.tex']!.replace(
        `${B}author{Jo Smith${B}thanks{Funded by the Things Fund.} ${B}and Al Jones}`,
        `${B}author{${B}firstAuthor ${B}and Al Jones}`,
      ),
      'paper-macros.sty': `${B}newcommand{${B}firstAuthor}{Jo Smith}`,
    };
    expect(blindPaper(files, injected.manifest, { seed: 5 })).toEqual({
      ok: false,
      error: { code: 'IDENTITY_IN_SUPPORT_FILE', message: 'paper-macros.sty' },
    });
  });

  it('refuses a literal author name in a retained style comment', () => {
    const { injected } = awkward();
    const files = { ...injected.files, 'style.sty': '% Contact Jo Smith' };
    expect(blindPaper(files, injected.manifest, { seed: 5 })).toEqual({
      ok: false,
      error: { code: 'IDENTITY_IN_SUPPORT_FILE', message: 'style.sty' },
    });
  });

  it.each([
    {
      name: 'IEEEtran author separator',
      author: String.raw`\author{A Name \and B Name}`,
      definition: String.raw`\renewcommand{\and}[1][\relax]{\if@IEEEWARNand\typeout{** WARNING: \noexpand\and is valid only
                               when in conference or peerreviewca}\typeout{modes (line \the\inputlineno).}\fi\global\@IEEEWARNandfalse}
\renewcommand{\and}[1][\hfill]{\end{@IEEEauthorhalign}#1\begin{@IEEEauthorhalign}}%`,
    },
    {
      name: 'llncs author separator',
      author: String.raw`\author{A Name \and B Name}`,
      definition: String.raw` \def\and{\stepcounter{@auth}\relax
          \ifnum\value{@auth}=\value{auco}%
             \lastand
          \else
             \unskip,
          \fi}%
 \def\and{\par\stepcounter{@inst}%
 \noindent$^{\the@inst}$\enspace\ignorespaces}%`,
    },
    {
      name: 'llncs author affiliation marker',
      author: String.raw`\author{A Name\inst{1}}`,
      definition: String.raw`\def\inst#1{\unskip$^{#1}$}`,
    },
  ])(
    'accepts a retained class file with an $name',
    ({ author, definition }) => {
      const { injected } = awkward();
      const files = {
        ...injected.files,
        'main.tex': injected.files['main.tex']!.replace(
          /^\\author\{.*\}$/m,
          () => author,
        ),
        'paper-class.cls': definition,
      };
      expect(blindOk(files, injected.manifest).files['paper-class.cls']).toBe(
        definition,
      );
    },
  );

  it('refuses a styled author name defined in a retained style file', () => {
    const { injected } = awkward([], [`${B}usepackage{paper-macros}`]);
    const files = {
      ...injected.files,
      'main.tex': injected.files['main.tex']!.replace(
        /^\\author\{.*\}$/m,
        () => String.raw`\author{\me}`,
      ),
      'paper-macros.sty': String.raw`\newcommand{\me}{\textbf{Jo Smith}}`,
    };
    expect(blindPaper(files, injected.manifest, { seed: 5 })).toEqual({
      ok: false,
      error: { code: 'IDENTITY_IN_SUPPORT_FILE', message: 'paper-macros.sty' },
    });
  });

  it('scrubs an ICLR preprint header containing the source title', () => {
    const { injected } = awkward(
      [],
      [
        String.raw`\renewcommand{\iclrpreprintheader}{A Very Particular Study of Things}`,
      ],
    );
    const result = blindOk(injected.files, injected.manifest);
    expect(result.files['main.tex']).toContain(
      String.raw`\renewcommand{\iclrpreprintheader}{Anonymous Manuscript}`,
    );
    expect(result.files['main.tex']).not.toContain(
      'A Very Particular Study of Things',
    );
    expect(result.report.identity.iclrpreprintheader).toBe(1);
  });

  it('refuses a paper whose title survives, and reports title words in prose', () => {
    const header = awkward(
      [],
      [`${B}markboth{A Very Particular Study of Things}{}`],
    );
    expect(
      blindPaper(header.injected.files, header.injected.manifest, { seed: 5 }),
    ).toMatchObject({ ok: false, error: { code: 'TITLE_LEAK' } });
    const prose = awkward([
      'This is a very particular study of things, we admit.',
    ]);
    const result = blindOk(prose.injected.files, prose.injected.manifest);
    expect(result.report.titleWordsInText).toBe(true);
    expect(
      blindOk(awkward().injected.files, awkward().injected.manifest).report
        .titleWordsInText,
    ).toBe(false);
  });

  it('blanks a title that is given through a macro', () => {
    const { injected } = awkward();
    const files = {
      ...injected.files,
      'main.tex': injected.files['main.tex']!.replace(
        `${B}title{A Very Particular Study of Things}`,
        `${B}newcommand{${B}paperTitle}{A Very Particular Study of Things}\n${B}title{${B}paperTitle}`,
      ),
    };
    const manifest = {
      ...injected.manifest,
      items: injected.manifest.items.map((item) =>
        item.location.file === 'main.tex'
          ? {
              ...item,
              location: { ...item.location, line: item.location.line + 1 },
            }
          : item,
      ),
    };
    const result = blindOk(files, manifest);
    expect(Object.values(result.files).join('\n')).not.toContain(
      'Particular Study',
    );
    expect(result.report.identity['title macro']).toBe(1);
    expectLocations(result.files, result.manifest);
  });

  it('refuses other unsafe inputs with typed errors', () => {
    const { injected } = awkward();
    const v2 = { ...injected.manifest, view: 'V2' as const };
    expect(blindPaper(injected.files, v2, { seed: 5 })).toMatchObject({
      ok: false,
      error: { code: 'NOT_V0' },
    });
    const taken = {
      ...injected.files,
      'refs.bib':
        injected.files['refs.bib'] + '\n@misc{r001,\n  title = {Taken}\n}\n',
    };
    expect(blindPaper(taken, injected.manifest, { seed: 5 })).toMatchObject({
      ok: false,
      error: { code: 'KEY_NAMESPACE_TAKEN' },
    });
    const moved = {
      ...injected.manifest,
      items: injected.manifest.items.map((item) =>
        item.kind === 'E3'
          ? { ...item, location: { ...item.location, column: 1 } }
          : item,
      ),
    };
    expect(blindPaper(injected.files, moved, { seed: 5 })).toMatchObject({
      ok: false,
      error: { code: 'MANIFEST_MISMATCH' },
    });
  });

  it('keeps the line endings of the input', () => {
    const { sources } = awkward();
    const crlf = Object.fromEntries(
      Object.entries(sources).map(([file, text]) => [
        file,
        text.replace(/\n/g, '\r\n'),
      ]),
    );
    const injected = injectPaper(crlf, {
      paper: { id: '2608.00002', version: 1 },
      seed: 11,
      pool,
    });
    if (!injected.ok) throw new Error(injected.error.code);
    const { files, manifest } = blindOk(injected.files, injected.manifest);
    for (const text of Object.values(files))
      expect(text).not.toMatch(/(?<!\r)\n/);
    expectLocations(files, manifest);
  });
});

describe('comment removal', () => {
  it('removes comments and keeps what TeX reads', () => {
    expect(strip('a\n% gone\nb')).toBe('a\nb');
    expect(strip('a\r\n  % gone\r\nb')).toBe('a\r\nb');
    expect(strip('keep% gone\nnext')).toBe('keep%\nnext');
    expect(strip(`50${B}% of cases % gone`)).toBe(`50${B}% of cases %`);
    expect(strip(`${B}${B}% gone`)).toBe(`${B}${B}%`);
    expect(strip('last line % gone')).toBe('last line %');
    expect(strip(`a ${B}verb|%x| b % gone`)).toBe(`a ${B}verb|%x| b %`);
    const listing = `${B}begin{verbatim}\n% kept\n${B}end{verbatim}\n`;
    expect(strip(listing)).toBe(listing);
    expect(
      strip(`a\n${B}begin{comment}\nhidden % x\n${B}end{comment}\nb`),
    ).toBe('a\n\nb');
    expect(strip(`a ${B}iffalse hidden ${B}fi b`)).toBe('a  b');
    const nested = `a ${B}iffalse x ${B}ifx y ${B}fi ${B}fi b`;
    expect(strip(nested)).toBe(nested);
  });

  it('is idempotent and maps offsets through the edits', () => {
    const text = `% one\nalpha % two\n${B}begin{comment}\nx\n${B}end{comment}\nbeta`;
    const applied = applyEdits(text, commentEdits(text));
    expect(commentEdits(applied.text)).toEqual([]);
    expect(applied.text.slice(applied.map(text.indexOf('alpha'))!)).toMatch(
      /^alpha/,
    );
    expect(applied.text.slice(applied.map(text.indexOf('beta'))!)).toBe('beta');
    expect(applied.map(text.indexOf('two'))).toBeNull();
    expect(applied.map(text.indexOf('x\n'))).toBeNull();
    const replaced = applyEdits('say {old} now', [
      { start: 5, end: 8, text: 'r001' },
    ]);
    expect(replaced.text).toBe('say {r001} now');
    expect(replaced.map(5)).toBe(5);
    expect(replaced.map(6)).toBeNull();
    expect(replaced.map(9)).toBe(10);
    expect(offsetAt('ab\r\ncd\nef', 3, 2)).toBe(8);
  });
});

describe('commands and identity', () => {
  it('reads optional and required arguments with nested braces', () => {
    const text = `${B}title[Short]{Long {Nested} Title}\n\nnext`;
    const command = readCommand(text, 0);
    expect(command.name).toBe('title');
    expect(
      command.args.map((a) => [a.kind, text.slice(a.start, a.end)]),
    ).toEqual([
      ['optional', '[Short]'],
      ['required', '{Long {Nested} Title}'],
    ]);
    expect(readCommand(`${B}author\n\n{not an argument}`, 0).args).toEqual([]);
    expect(readCommand(`${B}author\n{an argument}`, 0).args).toHaveLength(1);
  });

  it('replaces or removes identity and leaves definitions alone', () => {
    const text = [
      `${B}renewcommand{${B}author}[1]{${B}textbf{#1}}`,
      `${B}title[Short]{The Real Title}`,
      `${B}author{Ann One${B}thanks{Grant 1}}`,
      `${B}affiliation{${B}institution{Some University}}`,
      `${B}email{ann@example.org}`,
      `${B}hypersetup{pdftitle={The Real Title}, pdfauthor=Ann One, colorlinks}`,
      `${B}IEEEauthorblockN{Bo Two}`,
      `${B}begin{acks}Thanks to all.${B}end{acks}`,
      `${B}section{Results}`,
      `Body.`,
      `${B}section*{Acknowledgments}`,
      `We thank Cy Three.`,
      `${B}bibliography{refs}`,
    ].join('\n');
    const result = identityEdits(text);
    const out = applyEdits(text, result.edits).text;
    expect(result.title).toBe('The Real Title');
    expect(result.contents).toEqual(
      expect.arrayContaining([
        `Ann One${B}thanks{Grant 1}`,
        `${B}institution{Some University}`,
        'Grant 1',
        'ann@example.org',
        'Thanks to all.',
        expect.stringContaining('We thank Cy Three.'),
      ]),
    );
    expect(out).toContain(`${B}renewcommand{${B}author}[1]{${B}textbf{#1}}`);
    expect(out).toContain(`${B}title{Anonymous Manuscript}`);
    expect(out).toContain(`${B}author{Anonymous}`);
    expect(out).toContain(
      `${B}hypersetup{pdftitle={}, pdfauthor={}, colorlinks}`,
    );
    expect(out).toContain(`${B}section{Results}\nBody.`);
    expect(out).toContain(`${B}bibliography{refs}`);
    for (const gone of [
      'Real Title',
      'Ann One',
      'Grant 1',
      'Some University',
      'example.org',
      'Thanks to all',
      'Cy Three',
      'Short',
    ])
      expect(out).not.toContain(gone);
    expect(result.unhandled).toEqual(['IEEEauthorblockN']);
    expect(result.handled).toMatchObject({ title: 1, author: 1, email: 1 });
  });

  it('requires a parameter-free literal body for support-file definitions', () => {
    const names = new Set(['me']);
    expect(
      hasLiteralMacroDefinition(String.raw`\def\me{Jo Smith}`, names),
    ).toBe(true);
    for (const definition of [
      String.raw`\newcommand{\me}[1]{Jo Smith}`,
      String.raw`\newcommand{\me}{Jo #1 Smith}`,
      String.raw`\newcommand{\me}{{\textbf{}}}`,
      ...[
        'ifdefined',
        'else',
        'fi',
        'typeout',
        'PackageWarning',
        'ClassWarning',
        'begin',
        'end',
        'def',
        'let',
        'csname',
        'expandafter',
        'relax',
        '@internal',
      ].map((name) => `${B}newcommand{${B}me}{${B}${name}{Jo Smith}}`),
    ])
      expect(hasLiteralMacroDefinition(definition, names), definition).toBe(
        false,
      );
  });

  it('replaces the body of a title macro only', () => {
    const text = `${B}newcommand{${B}paperTitle}{Hidden Name}\n${B}def${B}ours{FooNet}\n${B}def${B}runningTitle{Hidden Too}`;
    const result = macroBodyEdits(
      text,
      new Set(['paperTitle', 'runningTitle']),
      'X',
    );
    expect(result.bodies).toEqual(['Hidden Name', 'Hidden Too']);
    expect(applyEdits(text, result.edits).text).toBe(
      `${B}newcommand{${B}paperTitle}{X}\n${B}def${B}ours{FooNet}\n${B}def${B}runningTitle{X}`,
    );
  });

  it('hides code links and the own arXiv ID, not other IDs', () => {
    const text = `See ${B}url{https://github.com/a/b}, ${B}href{http://www.gitlab.com/a/b.git}{here}, jo.github.io/page and https://example.org/x. arXiv:2608.00002v2 but not 12608.00002 or 2608.00003.`;
    const result = linkEdits(text, '2608.00002');
    const out = applyEdits(text, result.edits).text;
    expect(result.links).toBe(3);
    expect(result.ids).toBe(1);
    expect(out).toBe(
      `See ${B}url{https://anonymous.invalid/}, ${B}href{https://anonymous.invalid/}{here}, https://anonymous.invalid/ and https://example.org/x. arXiv:0000.00000v2 but not 12608.00002 or 2608.00003.`,
    );
    expect(linkEdits(text, 'fixture-paper-a').ids).toBe(0);
  });
});

describe('keys', () => {
  it('assigns opaque keys in a seeded order', () => {
    const keys = ['b', 'a', 'c', 'a'];
    const first = assignKeys(keys, createRng(1, 'k'));
    expect([...first.values()].sort()).toEqual(['r001', 'r002', 'r003']);
    expect(assignKeys(['c', 'b', 'a'], createRng(1, 'k'))).toEqual(first);
    const orders = new Set(
      Array.from({ length: 20 }, (_, seed) =>
        [...assignKeys(keys, createRng(seed, 'k'))].sort().join(),
      ),
    );
    expect(orders.size).toBeGreaterThan(1);
    const many = assignKeys(
      Array.from({ length: 1000 }, (_, i) => `k${i}`),
      createRng(1, 'k'),
    );
    expect(new Set([...many.values()].map((key) => key.length))).toEqual(
      new Set([5]),
    );
  });

  it('returns null when an entry has no new key', () => {
    const document = parse('@misc{a,\n  title = {A}\n}');
    if (!document.ok) throw new Error('parse');
    expect(renameBibliography(document.document, new Map())).toBeNull();
  });
});

// Authors of other papers, none of them a template name.
const OTHER_AUTHORS = [
  'Fernandes, Maria',
  'Sato, Haruto',
  'Nwosu, Amara',
  'Becker, Lukas',
  'Romano, Sofia',
  'Mehta, Arjun',
  'Martin, Chloe',
  'Silva, Mateo',
  'Haddad, Leila',
  'Nilsson, Oskar',
  'Raman, Priya',
  'Cohen, Daniel',
  'Mori, Yuki',
  'Osei, Kwame',
  'Novak, Petra',
  'Lambert, Julien',
  'Kaur, Simran',
  'Weber, Anna',
  'Ortiz, Diego',
  'Chen, Lin',
  'Park, Jisoo',
  'Ivanova, Daria',
  'Moreau, Camille',
  'Schmidt, Felix',
  'Rossi, Marco',
  'Hill, Ada',
  'Rivers, Cy',
  'Varga, Eszter',
];

describe('scrambled surnames', () => {
  const names = collectNames(OTHER_AUTHORS);
  const real = new Set(
    OTHER_AUTHORS.map((text) => {
      const person = parsePerson(text)!;
      return foldName(`${person.given} ${person.family}`);
    }),
  );
  const families = new Set<string>(SURNAMES);
  /** The one author string a scramble changed, before and after. */
  const changed = (item: GoldItem) => {
    const fields = JSON.parse(item.injected!) as Record<string, string | null>;
    if (!fields.author) return null;
    if (item.goldRepair.action !== 'restore-fields') throw new Error('kind');
    const before = splitAuthors(item.goldRepair.fields.author!).map((p) =>
      p.text.trim(),
    );
    const after = splitAuthors(fields.author).map((p) => p.text.trim());
    const i = after.findIndex((text, n) => text !== before[n]);
    return { before: before[i]!, after: after[i]!, field: fields.author };
  };

  for (const withComma of [true, false])
    it(`takes surnames from other papers' authors (${withComma ? 'Family, Given' : 'Given Family'})`, () => {
      let seen = 0;
      for (let seed = 0; seed < 25; seed++) {
        const sources = awkwardPaper();
        if (!withComma)
          sources['refs.bib'] = sources['refs.bib']!.split(
            'Stone, Ada and Rivers, Ben and Hill, Cy',
          ).join('Ada Stone and Ben Rivers and Cy Hill');
        const injected = injectPaper(sources, {
          paper: { id: '2608.00002', version: 1 },
          seed,
          pool,
        });
        if (!injected.ok) throw new Error(injected.error.code);
        const result = blindPaper(injected.files, injected.manifest, {
          seed,
          names,
        });
        if (!result.ok) throw new Error(result.error.code);
        for (const item of result.manifest.items) {
          if (item.kind !== 'repair-target') continue;
          const change = changed(item);
          if (!change) continue;
          seen++;
          const before = parsePerson(change.before)!;
          const after = parsePerson(change.after)!;
          expect(change.after).not.toMatch(/[\\{}0-9]/);
          expect(change.after.includes(',')).toBe(withComma);
          expect(after.given).toBe(before.given);
          expect(families.has(after.family)).toBe(false);
          expect(names.families).toContain(after.family);
          expect(['stone', 'rivers', 'hill']).not.toContain(
            foldName(after.family),
          );
          expect(real.has(foldName(`${after.given} ${after.family}`))).toBe(
            false,
          );
        }
      }
      expect(seen).toBeGreaterThan(50);
    });

  it('falls back to the template list, and changes only the surnames', () => {
    for (let seed = 0; seed < 10; seed++) {
      const { injected } = awkward();
      const run = (options: Partial<BlindOptions>) =>
        blindOk(injected.files, injected.manifest, seed, options);
      const named = run({ names });
      const template = run({});
      const small = run({ names: collectNames(OTHER_AUTHORS.slice(0, 5)) });
      expect(JSON.stringify(run({ names }))).toBe(JSON.stringify(named));
      expect(JSON.stringify(small)).toBe(JSON.stringify(template));
      expect(named.keymap).toEqual(template.keymap);
      const shape = (manifest: GoldManifest) =>
        manifest.items.map((item) => {
          const fields =
            item.kind === 'repair-target'
              ? Object.keys(JSON.parse(item.injected!) as object).join()
              : '';
          return `${item.id} ${item.kind} ${item.citeKey} ${item.location.line} ${fields}`;
        });
      expect(shape(named.manifest)).toEqual(shape(template.manifest));
      for (const item of template.manifest.items) {
        if (item.kind !== 'repair-target') continue;
        const change = changed(item);
        if (change)
          expect(families.has(parsePerson(change.after)!.family)).toBe(true);
        const other = named.manifest.items.find((i) => i.id === item.id)!;
        const a = JSON.parse(item.injected!) as Record<string, unknown>;
        const b = JSON.parse(other.injected!) as Record<string, unknown>;
        expect({ ...a, author: null }).toEqual({ ...b, author: null });
      }
    }
  });
});
