import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  locate,
  replaceKey,
  removeKey,
  CITATION_MARKER,
  type Result,
} from '../../../src/references/latex/index.js';

const preamble = '\\documentclass{article}\n';
function project(result: Result) {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.project;
}
function one(text: string) {
  return project(locate({ 'main.tex': preamble + text }));
}
async function fixture(paper: string) {
  const sources: Record<string, string> = {};
  const base = join(import.meta.dirname, 'fixtures', paper);
  async function visit(dir: string, prefix = '') {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const name = prefix + entry.name,
        path = join(dir, entry.name);
      if (entry.isDirectory()) await visit(path, name + '/');
      else if (/\.(tex|bib)$/.test(name))
        sources[name] = await readFile(path, 'utf8');
    }
  }
  await visit(base);
  return project(locate(sources));
}

describe('shared RC-03 fixture acceptance', () => {
  it('locates all eight paper-a keys at independently checked command positions', async () => {
    const p = await fixture('paper-a');
    expect(p.warnings).toEqual([]);
    expect(p.root).toBe('main.tex');
    expect(p.bibliographies).toEqual(['refs.bib']);
    expect(p.citations.map((c) => [c.file, c.key, c.line, c.column])).toEqual([
      ['main.tex', 'krizhevsky2012imagenet', 8, 58],
      ['main.tex', 'he2016deep', 9, 58],
      ['main.tex', 'hochreiter1997long', 10, 81],
      ['main.tex', 'vaswani2017attention', 11, 62],
      ['main.tex', 'devlin2019bert', 11, 62],
      ['main.tex', 'kingma2015adam', 14, 20],
      ['main.tex', 'srivastava2014dropout', 14, 60],
      ['main.tex', 'krizhevsky2009learning', 15, 55],
    ]);
    expect(p.citations[0]!.sentence).toBe(
      `Deep convolutional networks changed image classification~${CITATION_MARKER}.`,
    );
  });
  it('follows paper-b inputs and finds every citation, including later commands on a line', async () => {
    const p = await fixture('paper-b');
    expect(p.warnings).toEqual([]);
    expect(p.files).toEqual([
      'main.tex',
      'sections/intro.tex',
      'sections/method.tex',
    ]);
    expect(p.citations.map((c) => [c.file, c.key, c.line, c.column])).toEqual([
      ['sections/intro.tex', 'brown2020language', 2, 77],
      ['sections/intro.tex', 'radford2019language', 3, 1],
      ['sections/intro.tex', 'raffel2020exploring', 4, 64],
      ['sections/intro.tex', 'dosovitskiy2021image', 5, 58],
      ['sections/method.tex', 'goodfellow2014generative', 2, 33],
      ['sections/method.tex', 'ho2020denoising', 2, 91],
      ['sections/method.tex', 'mikolov2013efficient', 3, 52],
      ['sections/method.tex', 'goodfellow2016deep', 3, 86],
    ]);
    for (const c of p.citations) {
      const source = p.sources[c.file]!;
      expect(source.slice(c.keySpan.start, c.keySpan.end)).toBe(c.key);
      expect(source.slice(c.commandSpan.start, c.commandSpan.end)).toMatch(
        /^\\cite[pt]?\{/,
      );
      const line = source.split(/\r\n|\r|\n/)[c.keyLocation.line - 1]!;
      expect(line.slice(c.keyLocation.column - 1).startsWith(c.key)).toBe(true);
      expect(c.sentence).toContain(CITATION_MARKER);
    }
  });
});

it.each([
  'cite',
  'citep',
  'citet',
  'citeauthor',
  'citeyear',
  'parencite',
  'textcite',
  'autocite',
])(
  'handles %s, stars, two optional notes, braces inside notes and multi-key arguments',
  (name) => {
    const p = one(`Text \\${name}*[see {a ] b}][p.~2]{ a,\n b,c }.`);
    expect(p.warnings).toEqual([]);
    expect(p.citations.map((c) => c.key)).toEqual(['a', 'b', 'c']);
    expect(p.citations.map((c) => c.command)).toEqual([
      name + '*',
      name + '*',
      name + '*',
    ]);
    expect(p.citations[1]!.keyLocation.line).toBe(3);
    expect(p.citations[1]!.keyLocation.column).toBe(2);
    expect(new Set(p.citations.map((c) => c.column)).size).toBe(1);
    expect(p.citations[0]!.sentence).toBe(`Text ${CITATION_MARKER}.`);
  },
);
it.each(['\n', '\r\n', '\r'])(
  'keeps UTF-16 coordinates for newline %j',
  (newline) => {
    const p = project(
      locate({
        'main.tex': '\\documentclass{article}' + newline + '😀 é \\cite{α,b}.',
      }),
    );
    expect(p.citations[0]).toMatchObject({
      line: 2,
      column: 6,
      keyLocation: { line: 2, column: 12 },
    });
    expect(p.citations[1]!.keyLocation.column).toBe(14);
  },
);
it('distinguishes escaped percent and backslashes from comments/commands', () => {
  const p = one(
    '50\\% real \\cite{yes}. % \\cite{no}\n\\\\cite{not-a-command} \\cite{also}.',
  );
  expect(p.citations.map((c) => c.key)).toEqual(['yes', 'also']);
});
it('does not lose live source after a percent inside inline verbatim', () => {
  const p = one(
    '\\verb|% \\cite{no}| then \\cite{yes}. \\verb*+\\cite{no2}+ \\lstinline[language=TeX]|\\cite{no3}|',
  );
  expect(p.citations.map((c) => c.key)).toEqual(['yes']);
});
it.each([
  'verbatim',
  'verbatim*',
  'Verbatim',
  'lstlisting',
  'minted',
  'comment',
])('skips %s environments', (env) => {
  const p = one(
    `\\begin{${env}}{tex}\n\\cite{no} \\input{absent}\n\\end{${env}}\nYes \\cite{yes}.`,
  );
  expect(p.citations.map((c) => c.key)).toEqual(['yes']);
  expect(p.warnings).toEqual([]);
});
it('skips common macro definitions without expanding them and tolerates unknown commands', () => {
  const p = one(
    '\\newcommand{\\custom}[1]{\\cite{template}} \\renewcommand\\other{\\cite{other}} \\def\\x#1{\\cite{primitive}} \\unknown[whatever]{text} Actual \\cite{real}.',
  );
  expect(p.citations.map((c) => c.key)).toEqual(['real']);
});
it('discovers nested input/include/subfile and both bibliography syntaxes', () => {
  const p = project(
    locate({
      'main.tex':
        preamble +
        '\\input{sections/a} \\addbibresource[encoding=utf8]{refs.bib}',
      'sections/a.tex':
        '\\include{b} \\subfile{c} \\bibliography{more, extra.bib}',
      'sections/b.tex': '\\cite{b}',
      'sections/c.tex': '\\documentclass[../main.tex]{subfiles}\n\\cite{c}',
      'refs.bib': '',
      'sections/more.bib': '',
      'extra.bib': '',
    }),
  );
  expect(p.warnings).toEqual([]);
  expect(p.citations.map((c) => c.key)).toEqual(['b', 'c']);
  expect(p.bibliographies).toEqual([
    'sections/more.bib',
    'extra.bib',
    'refs.bib',
  ]);
});
it('supports bare input filenames, explicit nested roots and safe parent segments', () => {
  const p = project(
    locate(
      {
        'doc/main.tex': preamble + '\\input ../shared/a\n',
        'shared/a.tex': '\\cite{x}',
      },
      { root: 'doc/main.tex' },
    ),
  );
  expect(p.citations.map((c) => c.key)).toEqual(['x']);
});
it('reports missing, dynamic, escaping and ambiguous paths rather than fetching or guessing', () => {
  const p = project(
    locate({
      'main.tex': preamble + '\\input{dir/a} \\bibliography{absent}',
      'dir/a.tex': '\\input{../..//escape} \\input{\\macro} \\include{x}',
      'x.tex': '\\cite{root}',
      'dir/x.tex': '\\cite{local}',
    }),
  );
  expect(p.citations).toEqual([]);
  expect(p.warnings.map((w) => w.code)).toEqual([
    'UNSUPPORTED_ARGUMENT',
    'UNSUPPORTED_ARGUMENT',
    'AMBIGUOUS_PATH',
    'MISSING_BIBLIOGRAPHY',
  ]);
});
it('reports a missing include and a cycle, and scans physical files once', () => {
  const p = project(
    locate({
      'main.tex': preamble + '\\input{a} \\input{a} \\input{missing}',
      'a.tex': '\\cite{x} \\input{main}',
    }),
  );
  expect(p.citations.map((c) => c.key)).toEqual(['x']);
  expect(p.warnings.map((w) => w.code)).toEqual([
    'INCLUDE_CYCLE',
    'MISSING_INCLUDE',
  ]);
});
it('requires an explicit root when multiple documents exist and ignores inactive root markers', () => {
  expect(locate({ 'a.tex': preamble, 'b.tex': preamble })).toMatchObject({
    ok: false,
    error: { code: 'ROOT_AMBIGUOUS' },
  });
  const p = project(
    locate({
      'main.tex': preamble + '\\cite{x}',
      'other.tex':
        '% \\documentclass{article}\n\\verb|\\documentclass{article}|',
    }),
  );
  expect(p.root).toBe('main.tex');
  expect(locate({ 'main.tex': 'No root' })).toMatchObject({
    ok: false,
    error: { code: 'ROOT_NOT_FOUND' },
  });
});
it('gives a marked sentence, joins wrapped lines and respects paragraph/heading boundaries', () => {
  const p = one(
    'Previous sentence. Current\nwrapped claim \\cite{x}. Next sentence.\n\n\\section{Heading}\nAnother claim \\cite{y}!',
  );
  expect(p.citations.map((c) => c.sentence)).toEqual([
    `Current wrapped claim ${CITATION_MARKER}.`,
    `Another claim ${CITATION_MARKER}!`,
  ]);
});
it('keeps abbreviations/decimals and ignores punctuation inside citation notes', () => {
  const p = one(
    'Prior work, e.g. Fig. 2 at 1.5 scale \\citep[see p. 3]{x}, agrees.',
  );
  expect(p.citations[0]!.sentence).toBe(
    `Prior work, e.g. Fig. 2 at 1.5 scale ${CITATION_MARKER}, agrees.`,
  );
});
it('bounds sentence context and explicitly marks truncation', () => {
  const p = one('a'.repeat(5000) + ' \\cite{x} ' + 'b'.repeat(5000));
  expect(p.citations[0]!.sentenceTruncated).toBe(true);
  expect(p.citations[0]!.sentence.length).toBeLessThanOrEqual(8010);
});

describe('localized immutable citation edits', () => {
  it('changes exactly one token of a multi-key command and leaves other files unchanged', () => {
    const p = project(
      locate({
        'main.tex': preamble + 'A \\citep[see][2]{a,b,c}. Again \\cite{b}.',
        'unused.tex': 'keep exactly\r\n',
      }),
    );
    const original = { ...p.sources };
    const changed = project(replaceKey(p, p.citations[1]!, 'replacement'));
    expect(changed.sources['main.tex']).toBe(
      preamble + 'A \\citep[see][2]{a,replacement,c}. Again \\cite{b}.',
    );
    expect(changed.sources['unused.tex']).toBe(original['unused.tex']);
    expect(p.sources).toEqual(original);
    expect(changed.citations.map((c) => c.key)).toEqual([
      'a',
      'replacement',
      'c',
      'b',
    ]);
  });
  it.each([
    ['a', '\\cite{ b, c}'],
    ['b', '\\cite{a,  c}'],
    ['c', '\\cite{a, b }'],
  ])(
    'removes %s with its comma, retaining all other bytes',
    (key, expected) => {
      const p = one('\\cite{a, b, c}');
      const c = p.citations.find((c) => c.key === key)!;
      expect(project(removeKey(p, c)).sources['main.tex']).toBe(
        preamble + expected,
      );
    },
  );
  it('preserves comments between removed keys and separators', () => {
    const p = one('\\cite{a% keep a comma , inside comment\n, b, c}');
    const changed = project(removeKey(p, p.citations[0]!));
    expect(changed.sources['main.tex']).toBe(
      preamble + '\\cite{% keep a comma , inside comment\n b, c}',
    );
    expect(changed.citations.map((c) => c.key)).toEqual(['b', 'c']);
  });
  it('removes the whole command when its last key is removed, leaving surrounding bytes', () => {
    const p = one('Before \\citep*[see][2]{a} after.');
    expect(project(removeKey(p, p.citations[0]!)).sources['main.tex']).toBe(
      preamble + 'Before  after.',
    );
  });
  it('uses updated spans for sequential edits and rejects stale locations, collisions and injection', () => {
    const p = one('\\cite{a,b,c}');
    const changed = project(replaceKey(p, p.citations[0]!, 'longer'));
    expect(removeKey(changed, p.citations[1]!)).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect(replaceKey(p, p.citations[0]!, 'b')).toMatchObject({
      ok: false,
      error: { code: 'DUPLICATE' },
    });
    for (const key of ['x,y', 'x}\\input{secret}', 'a b', ''])
      expect(replaceKey(p, p.citations[0]!, key).ok).toBe(false);
    expect(
      project(removeKey(changed, changed.citations[1]!)).citations.map(
        (c) => c.key,
      ),
    ).toEqual(['longer', 'c']);
  });
});
it.each([
  '\\cite{unfinished',
  '\\citep[unfinished',
  '\\begin{verbatim} no end',
  '\\verb|no end',
])('returns a typed source location for malformed input %s', (text) => {
  expect(
    locate({ 'main.tex': preamble + text }, { root: 'main.tex' }),
  ).toMatchObject({
    ok: false,
    error: { code: 'MALFORMED', file: 'main.tex', line: 2 },
  });
});
it('reports dynamic or empty citation arguments as warnings', () => {
  const p = one('\\cite{\\dynamic} \\cite{} \\cite{a,} \\cite missing');
  expect(p.citations).toEqual([]);
  expect(p.warnings).toHaveLength(4);
});
it.each(['paragraph', 'section'])(
  'finds citations inside %s headings with source-local context',
  (name) => {
    const p = one(
      `\\${name}{${name === 'paragraph' ? 'AFP' : 'Intro'} \\citep{a,b}.}`,
    );
    expect(p.citations.map((c) => c.key)).toEqual(['a', 'b']);
    expect(p.citations[0]).toMatchObject({ line: 2, column: 16 });
    expect(p.citations[0]!.sentence).toContain('[CITATION]');
    expect(p.warnings).toEqual([]);
    const changed = project(replaceKey(p, p.citations[1]!, 'new'));
    expect(changed.sources['main.tex']).toBe(
      p.sources['main.tex']!.replace('{a,b}', '{a,new}'),
    );
  },
);
it('finds citations in both short and long heading arguments', () => {
  const p = one('\\section[Short \\cite{s}]{Long \\cite{l}}\nBody \\cite{b}.');
  expect(p.citations.map((c) => c.key)).toEqual(['s', 'l', 'b']);
  expect(p.citations[0]!.sentence).toBe('Short [CITATION]');
  expect(p.citations[1]!.sentence).toBe('Long [CITATION]');
  expect(p.citations[2]!.sentence).toBe('Body [CITATION].');
});
it.each([
  'citeyearpar',
  'shortcite',
  'Citet',
  'Citep',
  'citenum',
  'nocite',
  'footcite',
  'supercite',
  'fullcite',
])('locates reviewer corpus command %s and supports token edits', (name) => {
  const p = one(`Claim \\${name}[see]{a,b}.`);
  expect(p.citations.map((c) => c.key)).toEqual(['a', 'b']);
  expect(p.citations[0]!.command).toBe(name);
  expect(p.citations[0]!.inText).toBe(name !== 'nocite');
  expect(
    project(replaceKey(p, p.citations[1]!, 'changed')).sources['main.tex'],
  ).toContain('{a,changed}');
});
it.each([
  'cites',
  'parencites',
  'textcites',
  'autocites',
  'footcites',
  'supercites',
  'fullcites',
])(
  'locates all groups/notes in %s and removes only the selected group',
  (name) => {
    const source = `Before \\${name}(global)(post)[see][2]{a,b} [cf]{c}.`;
    const p = one(source);
    expect(p.citations.map((c) => c.key)).toEqual(['a', 'b', 'c']);
    expect(new Set(p.citations.map((c) => c.commandSpan.end)).size).toBe(1);
    expect(
      project(replaceKey(p, p.citations[2]!, 'new')).sources['main.tex'],
    ).toBe(preamble + source.replace('{c}', '{new}'));
    expect(project(removeKey(p, p.citations[0]!)).sources['main.tex']).toBe(
      preamble + source.replace('{a,b}', '{b}'),
    );
    const onlyGroup = project(removeKey(p, p.citations[2]!));
    expect(onlyGroup.sources['main.tex']).toBe(
      preamble + source.replace('[cf]{c}', ''),
    );
    const single = one(`\\${name}[first]{a} [second]{b}`);
    const removed = project(removeKey(single, single.citations[0]!));
    expect(removed.sources['main.tex']).toBe(
      preamble + `\\${name} [second]{b}`,
    );
    expect(
      project(removeKey(removed, removed.citations[0]!)).sources['main.tex'],
    ).toBe(preamble);
  },
);
it('exposes nocite wildcards without renaming the wildcard as if it were a bibliography key', () => {
  const p = one('\\nocite{*,a}');
  expect(p.citations.map((c) => [c.key, c.inText, c.wildcard])).toEqual([
    ['*', false, true],
    ['a', false, false],
  ]);
  expect(replaceKey(p, p.citations[0]!, 'opaque')).toMatchObject({
    ok: false,
    error: { code: 'INVALID_INPUT' },
  });
});
it('does not classify natbib style configuration as unlocated citations', () => {
  const p = one(
    '\\citestyle{authoryear} \\setcitestyle{numbers,open={(},close={)}} \\citeindextrue \\citeindexfalse \\bibliographystyle{plainnat} Actual \\cite{valid}. \\vendorcitestyle{unknown}',
  );
  expect(p.citations.map((c) => c.key)).toEqual(['valid']);
  expect(p.warnings.map((w) => w.code)).toEqual(['UNLOCATED_CITATION']);
});
it('warns on unlocated citation-like macros so blinding can reject rather than leak keys', () => {
  const p = one(
    '\\newcommand{\\mycite}[1]{\\citep{#1}} \\mycite{old} \\vendorcite*[note]{x} \\othercite{y} \\cite{valid}',
  );
  expect(p.citations.map((c) => c.key)).toEqual(['valid']);
  expect(p.warnings.map((w) => w.code)).toEqual([
    'UNLOCATED_CITATION',
    'UNLOCATED_CITATION',
    'UNLOCATED_CITATION',
  ]);
  expect(p.warnings.every((w) => w.line === 2)).toBe(true);
});
it('ignores all source after end-document and handles multiline primitive definitions', () => {
  const p = one(
    '\\def\\custom#1\n{\\cite{template}}\nActual \\cite{yes}.\\end{document}\n\\cite{inactive}\\begin{verbatim}',
  );
  expect(p.citations.map((c) => c.key)).toEqual(['yes']);
  expect(p.warnings).toEqual([]);
});
it('accepts the citation-count boundary and bounds repeated missing-path diagnostics', () => {
  const p = one(
    '\\cite{' +
      Array.from({ length: 10000 }, (_, i) => 'r' + i).join(',') +
      '}',
  );
  expect(p.citations).toHaveLength(10000);
  expect(
    locate({ 'main.tex': preamble + '\\input{missing}'.repeat(1001) }),
  ).toMatchObject({ ok: false, error: { code: 'LIMIT' } });
});
it('uses own source-map properties and snapshots the caller map', () => {
  const sources = Object.assign(
    Object.create({ 'absent.tex': '\\cite{inherited}' }),
    { 'main.tex': preamble + '\\input{absent} \\cite{actual}' },
  ) as Record<string, string>;
  const p = project(locate(sources));
  sources['main.tex'] = 'changed by caller';
  expect(p.citations.map((c) => c.key)).toEqual(['actual']);
  expect(p.sources['main.tex']).toContain('actual');
  expect(p.warnings.map((w) => w.code)).toEqual(['MISSING_INCLUDE']);
});
it.each(['paper-a', 'paper-b'])(
  'edits every fixture occurrence in %s without changing other source bytes',
  async (paper) => {
    const p = await fixture(paper);
    for (const citation of p.citations) {
      const changed = project(replaceKey(p, citation, 'replacement'));
      const source = p.sources[citation.file]!;
      expect(changed.sources[citation.file]).toBe(
        source.slice(0, citation.keySpan.start) +
          'replacement' +
          source.slice(citation.keySpan.end),
      );
      for (const [name, text] of Object.entries(p.sources))
        if (name !== citation.file) expect(changed.sources[name]).toBe(text);
    }
  },
);
it('bounds source sizes, citation counts, nesting and include depth', () => {
  expect(locate({ 'main.tex': 'x'.repeat(2 * 1024 * 1024 + 1) })).toMatchObject(
    { ok: false, error: { code: 'LIMIT' } },
  );
  expect(
    locate({ 'main.tex': preamble + '\\cite{a}'.repeat(10001) }),
  ).toMatchObject({ ok: false, error: { code: 'LIMIT' } });
  expect(
    locate({
      'main.tex':
        preamble + '\\cite[' + '{'.repeat(257) + 'x' + '}'.repeat(257) + ']{a}',
    }),
  ).toMatchObject({ ok: false, error: { code: 'LIMIT' } });
  const files: Record<string, string> = {
    'main.tex': preamble + '\\input{f0}',
  };
  for (let i = 0; i < 66; i++)
    files[`f${i}.tex`] = i === 65 ? '' : `\\input{f${i + 1}}`;
  expect(locate(files)).toMatchObject({ ok: false, error: { code: 'LIMIT' } });
});
it.each(['../main.tex', '/main.tex', 'C:/main.tex', 'a\\main.tex'])(
  'rejects unsafe project-map path %s',
  (path) => {
    expect(locate({ [path]: preamble })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_INPUT' },
    });
  },
);
