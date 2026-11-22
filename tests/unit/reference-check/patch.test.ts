import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as schema from '../../../src/references/schema.js';
import * as evaluationSchema from '../../../evals/benchmarks/reference-check/schema.js';
import {
  buildPatch,
  type PatchResult,
} from '../../../src/references/patch/index.js';
import { fileDiff } from '../../../src/references/patch/diff.js';
import { locate, type Citation } from '../../../src/references/latex/index.js';
import { parse } from '../../../src/references/bibtex/index.js';

const bib =
  '@article{bad,\n  title = {Wrong},\n  year = {1900},\n  doi = {old}\n}\n\n@article{right, title={Correct}}\n';
const sources = (body = 'Text \\cite{bad}.\n', bibliography = bib) => ({
  'main.tex': '\\documentclass{article}\n' + body + '\\bibliography{refs}\n',
  'refs.bib': bibliography,
});
const verdict = (extra: Partial<schema.Verdict> = {}): schema.Verdict => ({
  citeKey: 'bad',
  verdict: 'wrong-metadata',
  probability: 0.95,
  proposedFix: { action: 'restore-fields', fields: { year: '2020' } },
  evidence: [{ quote: 'Publication year: 2020', source: 'metadata fixture' }],
  indexRecords: [
    {
      index: 'crossref',
      id: '10.1234/test',
      url: 'https://doi.org/10.1234/test',
    },
  ],
  ...extra,
});
function artifact(result: PatchResult) {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result;
}
function rejected(result: PatchResult, code: string) {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error('Expected failure');
  expect(result.error.code).toBe(code);
  expect(Object.keys(result).sort()).toEqual(['error', 'ok']);
}
function citations(input: Record<string, string>): readonly Citation[] {
  const result = locate(input);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.project.citations;
}
function location(citation: Citation) {
  return { file: citation.file, line: citation.line, column: citation.column };
}
const replacement = (citation: Citation, key = 'right') =>
  verdict({
    citeKey: citation.key,
    verdict: 'misplaced',
    location: location(citation),
    proposedFix: { action: 'replace-key', key },
  });
const removal = (citation?: Citation) =>
  verdict({
    verdict: 'fabricated',
    proposedFix: { action: 'remove' },
    ...(citation
      ? { citeKey: citation.key, location: location(citation) }
      : {}),
  });

/** Apply only to a separate copy; compare raw UTF-8 bytes and the untouched input. */
async function gitApplies(
  input: Record<string, string>,
  patch: string,
  proposed: Readonly<Record<string, string>>,
) {
  const temp = await mkdtemp(join(tmpdir(), 'rai-rc24-'));
  const original = join(temp, 'input'),
    applied = join(temp, 'applied');
  try {
    for (const base of [original, applied]) {
      for (const [file, text] of Object.entries(input)) {
        const target = join(base, file);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, text, 'utf8');
      }
    }
    const patchPath = join(temp, 'changes.patch');
    await writeFile(patchPath, patch, 'utf8');
    execFileSync('git', ['init', '--quiet'], { cwd: applied, stdio: 'pipe' });
    for (const options of [['--check'], []])
      execFileSync(
        'git',
        [
          '-c',
          'core.autocrlf=false',
          'apply',
          '--whitespace=nowarn',
          ...options,
          patchPath,
        ],
        { cwd: applied, stdio: 'pipe' },
      );
    for (const file of Object.keys(input)) {
      expect(await readFile(join(applied, file))).toEqual(
        Buffer.from(proposed[file]!, 'utf8'),
      );
      expect(await readFile(join(original, file))).toEqual(
        Buffer.from(input[file]!, 'utf8'),
      );
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

describe('RC24 patch writer', () => {
  it('refuses entry deletion when another supplied root is outside citation coverage', () => {
    const input = {
      ...sources(),
      'appendix.tex':
        '\\documentclass{article}\nOther \\cite{bad}.\\bibliography{refs}\n',
    };
    rejected(
      buildPatch({ sources: input, accepted: [removal()], root: 'main.tex' }),
      'UNSAFE_PROJECT',
    );
    expect(input['refs.bib']).toContain('@article{bad');
  });
  it('retains one authoritative RC03 contract and compatibility import identity', () => {
    expect(Object.keys(evaluationSchema).sort()).toEqual(
      Object.keys(schema).sort(),
    );
    for (const name of Object.keys(schema) as (keyof typeof schema)[])
      expect(evaluationSchema[name]).toBe(schema[name]);
    expect(evaluationSchema.verdictSchema.parse(verdict())).toEqual(
      schema.verdictSchema.parse(verdict()),
    );
  });

  it('applies a metadata fix byte for byte without changing frozen inputs', async () => {
    const input = sources();
    const decision = verdict();
    Object.freeze(input);
    Object.freeze(decision.proposedFix);
    Object.freeze(decision);
    const accepted = Object.freeze([decision]);
    const snapshot = JSON.stringify({ input, accepted });
    const output = artifact(buildPatch({ sources: input, accepted }));
    expect(output.proposedSources['refs.bib']).toBe(
      bib.replace('1900', '2020'),
    );
    expect(output.proposedSources['main.tex']).toBe(input['main.tex']);
    expect(output.report.counts['wrong-metadata']).toBe(1);
    expect(JSON.parse(output.reportJson)).toEqual(output.report);
    expect(JSON.stringify({ input, accepted })).toBe(snapshot);
    await gitApplies(input, output.patch, output.proposedSources);
  });

  it('swaps exactly the accepted cite key while retaining the old bibliography entry', async () => {
    const input = sources('First \\cite[see]{bad}. Later \\cite{bad}.\n');
    const output = artifact(
      buildPatch({
        sources: input,
        accepted: [replacement(citations(input)[0]!)],
      }),
    );
    expect(output.proposedSources['main.tex']).toBe(
      input['main.tex'].replace('[see]{bad}', '[see]{right}'),
    );
    expect(output.proposedSources['refs.bib']).toBe(bib);
    await gitApplies(input, output.patch, output.proposedSources);
  });

  it('removes an entry and its only citation across two annotated file hunks', async () => {
    const input = sources();
    const output = artifact(
      buildPatch({ sources: input, accepted: [removal(citations(input)[0]!)] }),
    );
    expect(output.proposedSources['main.tex']).toBe(
      input['main.tex'].replace('\\cite{bad}', ''),
    );
    expect(output.proposedSources['refs.bib']).toBe(
      '\n\n@article{right, title={Correct}}\n',
    );
    expect(output.patch.match(/^@@ /gm)).toHaveLength(2);
    expect(output.patch.match(/^# quoted evidence:/gm)).toHaveLength(2);
    expect(output.patch.match(/^# index records:/gm)).toHaveLength(2);
    await gitApplies(input, output.patch, output.proposedSources);
  });

  it('removes all explicitly accepted occurrences with fresh spans, including plural groups and comments', async () => {
    const input = sources(
      'X \\cites[one]{bad}[two]{right,other}.\nY \\cite{bad,%keep\nright}.\n',
      bib + '@misc{other}\n',
    );
    const accepted = citations(input)
      .filter((c) => c.key !== 'right')
      .map((c) => removal(c));
    const output = artifact(buildPatch({ sources: input, accepted }));
    expect(output.proposedSources['main.tex']).toContain('\\cites[two]{right}');
    expect(output.proposedSources['main.tex']).toContain('%keep\nright');
    expect(output.proposedSources['main.tex']).not.toContain('{bad');
    await gitApplies(input, output.patch, output.proposedSources);
  });

  it('retains grouped capitalization, TeX accents, corporate authors and identifier underscores', async () => {
    const input = sources();
    const title = String.raw`{BERT} and G\"{o}del`;
    const author = '{Research and Development} and Doe, Jane';
    const output = artifact(
      buildPatch({
        sources: input,
        accepted: [
          verdict({
            proposedFix: {
              action: 'restore-fields',
              fields: { title, author, doi: '10.1234/a_b' },
            },
          }),
        ],
      }),
    );
    const result = parse(output.proposedSources['refs.bib']!);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('Invalid proposed bibliography');
    const fields = result.document.entries[0]!.fields;
    expect(fields.find((f) => f.name === 'title')!.expression).toBe(
      '{' + title + '}',
    );
    expect(fields.find((f) => f.name === 'author')!.expression).toBe(
      '{' + author + '}',
    );
    expect(fields.find((f) => f.name === 'doi')!.expression).toBe(
      '{10.1234/a_b}',
    );
    await gitApplies(input, output.patch, output.proposedSources);
  });

  it('removes nullable fields and treats absent fields as no-ops', async () => {
    const input = sources();
    const output = artifact(
      buildPatch({
        sources: input,
        accepted: [
          verdict({
            proposedFix: {
              action: 'restore-fields',
              fields: { doi: null, eprint: null },
            },
          }),
        ],
      }),
    );
    expect(output.proposedSources['refs.bib']).not.toContain('doi =');
    expect(output.proposedSources['refs.bib']).toContain('year = {1900}');
    await gitApplies(input, output.patch, output.proposedSources);
  });

  it('reports accepted no-ops with every verdict count and unknown confidence unchanged', () => {
    const accepted = schema.verdictLabels.map((label) =>
      verdict({
        citeKey: label,
        verdict: label,
        probability: null,
        proposedFix: null,
        ...(label === 'misplaced'
          ? { location: { file: 'main.tex', line: 1, column: 1 } }
          : {}),
      }),
    );
    const output = artifact(buildPatch({ sources: {}, accepted }));
    expect(output.patch).toBe('');
    expect(Object.values(output.report.counts)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(output.report.changedFiles).toEqual([]);
    const fix = artifact(
      buildPatch({
        sources: sources(),
        accepted: [verdict({ probability: null })],
      }),
    );
    expect(fix.patch).toContain('confidence (RC03 probability): null');
  });

  it('keeps hostile evidence on inert JSON-escaped comment lines outside source', async () => {
    const input = sources();
    const quote =
      '"quoted"\r\ndiff --git a/evil b/evil\n@@ -1 +1 @@\n+payload\u2028end';
    const output = artifact(
      buildPatch({
        sources: input,
        accepted: [verdict({ evidence: [{ quote, source: 'fixture' }] })],
      }),
    );
    expect(output.patch).toContain('\\r\\ndiff --git');
    expect(output.patch).toContain('\\u2028end');
    expect(output.patch.match(/^diff --git /gm)).toHaveLength(1);
    expect(output.proposedSources['refs.bib']).not.toContain('payload');
    await gitApplies(input, output.patch, output.proposedSources);
  });

  it.each(['\n', '\r\n', '\r'])(
    'preserves %j newlines, UTF8/BOM and missing final newline through git apply',
    async (eol) => {
      const input = {
        'résumé [draft].bib':
          '\ufeff' + bib.replace(/\n/g, eol).trimEnd() + ' % René 😀',
      };
      const output = artifact(
        buildPatch({ sources: input, accepted: [verdict()] }),
      );
      expect(output.proposedSources[Object.keys(input)[0]!]).toBe(
        Object.values(input)[0]!.replace('1900', '2020'),
      );
      await gitApplies(input, output.patch, output.proposedSources);
    },
  );

  it('supports an explicitly selected root and nested sources with original UTF16 locations', async () => {
    const input = {
      'main.tex':
        '\\documentclass{article}\n\\input{sections/chapter}\n\\bibliography{refs}\n',
      'other.tex': '\\documentclass{article}\n',
      'sections/chapter.tex': '😀 Sentence \\cite{bad}.\n',
      'refs.bib': bib,
    };
    const output = artifact(
      buildPatch({
        sources: input,
        root: 'main.tex',
        accepted: [
          verdict({
            verdict: 'misplaced',
            location: { file: 'sections/chapter.tex', line: 1, column: 13 },
            proposedFix: { action: 'replace-key', key: 'right' },
          }),
        ],
      }),
    );
    expect(output.proposedSources['sections/chapter.tex']).toContain(
      '\\cite{right}',
    );
    await gitApplies(input, output.patch, output.proposedSources);
  });

  it('can remove an uncited entry in a BibTeX-only project, including the entire file', async () => {
    const input = { 'refs.bib': '@misc{bad}' };
    const output = artifact(
      buildPatch({ sources: input, accepted: [removal()] }),
    );
    expect(output.proposedSources['refs.bib']).toBe('');
    await gitApplies(input, output.patch, output.proposedSources);
  });

  it('binds a bibliography location to the original entry start', () => {
    artifact(
      buildPatch({
        sources: sources(),
        accepted: [
          verdict({ location: { file: 'refs.bib', line: 1, column: 1 } }),
        ],
      }),
    );
    rejected(
      buildPatch({
        sources: sources(),
        accepted: [
          verdict({ location: { file: 'refs.bib', line: 2, column: 1 } }),
        ],
      }),
      'STALE_LOCATION',
    );
  });

  it('rejects stale citation positions, stale keys and unreachable files', () => {
    const input = sources();
    const good = replacement(citations(input)[0]!);
    for (const location of [
      { file: 'main.tex', line: 2, column: 5 },
      { file: 'unused.tex', line: 2, column: 6 },
    ])
      rejected(
        buildPatch({
          sources: { ...input, 'unused.tex': 'Unused \\cite{bad}.\n' },
          accepted: [{ ...good, location }],
        }),
        'STALE_LOCATION',
      );
    rejected(
      buildPatch({ sources: input, accepted: [{ ...good, citeKey: 'stale' }] }),
      'STALE_LOCATION',
    );
  });

  it('rejects dangling removals, entry-level deletion of cited entries and wildcard effects', () => {
    const input = sources('One \\cite{bad}. Two \\cite{bad}.\n');
    rejected(
      buildPatch({ sources: input, accepted: [removal(citations(input)[0]!)] }),
      'REFERENCED_ENTRY',
    );
    rejected(
      buildPatch({ sources: input, accepted: [removal()] }),
      'REFERENCED_ENTRY',
    );
    const wildcard = sources('\\nocite{*}\n');
    rejected(
      buildPatch({ sources: wildcard, accepted: [removal()] }),
      'REFERENCED_ENTRY',
    );
  });

  it.each([
    'crossref={bad}',
    'xref="bad"',
    'xdata={other,bad}',
    'related={bad}',
    'entryset={bad}',
    'crossref=macro # {bad}',
  ])('refuses dangling/unsupported bibliography relationship %s', (field) => {
    const input = { 'refs.bib': '@misc{bad}\n@misc{child,' + field + '}\n' };
    rejected(
      buildPatch({ sources: input, accepted: [removal()] }),
      'REFERENCED_ENTRY',
    );
  });

  it('allows removing a parent together with every dependent entry', async () => {
    const input = {
      'refs.bib':
        '@misc{bad}\n@misc{child,crossref={bad}}\n@misc{keep,crossref={other}}\n',
    };
    const output = artifact(
      buildPatch({
        sources: input,
        accepted: [removal(), { ...removal(), citeKey: 'child' }],
      }),
    );
    expect(output.proposedSources['refs.bib']).toBe(
      '\n\n@misc{keep,crossref={other}}\n',
    );
    await gitApplies(input, output.patch, output.proposedSources);
  });

  it('refuses removal of entries whose aliases may be cited', () => {
    rejected(
      buildPatch({
        sources: sources('\\cite{alias}\n', '@misc{bad,ids={alias}}\n'),
        accepted: [removal()],
      }),
      'REFERENCED_ENTRY',
    );
  });

  it('rejects duplicate parser warnings and ambiguous keys in multiple visible bibliographies', () => {
    for (const bibliography of [
      '@misc{bad,title={a},title={b}}',
      '@misc{bad}\n@misc{bad}',
    ])
      rejected(
        buildPatch({
          sources: sources('', bibliography),
          accepted: [verdict()],
        }),
        'UNSAFE_PROJECT',
      );
    const input = { ...sources(), 'second.bib': '@misc{bad}' };
    input['main.tex'] += '\\bibliography{second}\n';
    rejected(
      buildPatch({ sources: input, accepted: [verdict()] }),
      'AMBIGUOUS_TARGET',
    );
    rejected(
      buildPatch({
        sources: input,
        accepted: [
          verdict({ location: { file: 'refs.bib', line: 1, column: 1 } }),
        ],
      }),
      'AMBIGUOUS_TARGET',
    );
  });

  it('rejects incomplete literal projects rather than patching partial inspection', () => {
    for (const body of ['\\mycite{bad}\n', '\\input{missing}\n'])
      rejected(
        buildPatch({ sources: sources(body), accepted: [verdict()] }),
        'UNSAFE_PROJECT',
      );
  });

  it('fails conflicting batches atomically', () => {
    const input = sources();
    const snapshot = JSON.stringify(input);
    const c = citations(input)[0]!;
    const first = verdict({ location: location(c) });
    const second = verdict({
      location: { file: 'refs.bib', line: 1, column: 1 },
    });
    rejected(
      buildPatch({ sources: input, accepted: [first, second] }),
      'CONFLICT',
    );
    rejected(
      buildPatch({ sources: input, accepted: [first, removal(c)] }),
      'CONFLICT',
    );
    rejected(
      buildPatch({
        sources: input,
        accepted: [replacement(c), replacement(c)],
      }),
      'CONFLICT',
    );
    expect(JSON.stringify(input)).toBe(snapshot);
  });

  it('refuses replacement targets that are absent, duplicated in a command or simultaneously removed', () => {
    const input = sources('\\cite{bad,right}\n');
    const c = citations(input)[0]!;
    rejected(
      buildPatch({ sources: input, accepted: [replacement(c, 'missing')] }),
      'TARGET_NOT_FOUND',
    );
    rejected(
      buildPatch({ sources: input, accepted: [replacement(c)] }),
      'EDIT_FAILED',
    );
    const target = citations(input)[1]!;
    rejected(
      buildPatch({
        sources: input,
        accepted: [replacement(c), removal(target)],
      }),
      'REFERENCED_ENTRY',
    );
  });

  it.each(['} , evil = {injected', '{unclosed', 'trailing\\'])(
    'rejects structurally escaping repair content %j without partial output',
    (title) => {
      rejected(
        buildPatch({
          sources: sources(),
          accepted: [
            verdict({
              proposedFix: { action: 'restore-fields', fields: { title } },
            }),
          ],
        }),
        'EDIT_FAILED',
      );
    },
  );

  it('validates RC03 inputs and refuses unresolved repairs', () => {
    rejected(
      buildPatch({
        sources: sources(),
        accepted: [verdict({ probability: 2 })],
      }),
      'INVALID_INPUT',
    );
    rejected(
      buildPatch({
        sources: sources(),
        accepted: [verdict({ verdict: 'unresolved' })],
      }),
      'CONFLICT',
    );
    rejected(
      buildPatch({
        sources: { 'refs.bib': '@misc{bad' },
        accepted: [verdict()],
      }),
      'PARSE',
    );
  });

  it.each([
    '../refs.bib',
    '/refs.bib',
    'a\\refs.bib',
    '.git/refs.bib',
    'a\nrefs.bib',
    'drive:refs.bib',
  ])('rejects unsafe source path %j', (file) => {
    rejected(
      buildPatch({ sources: { [file]: bib }, accepted: [verdict()] }),
      'INVALID_INPUT',
    );
  });

  it('bounds files, bytes, accepted decisions and ambiguous source maps', () => {
    rejected(
      buildPatch({
        sources: { 'refs.bib': 'x'.repeat(2 * 1024 * 1024 + 1) },
        accepted: [],
      }),
      'LIMIT',
    );
    rejected(
      buildPatch({
        sources: Object.fromEntries(
          Array.from({ length: 1001 }, (_, i) => [`${i}.bib`, '']),
        ),
        accepted: [],
      }),
      'LIMIT',
    );
    rejected(
      buildPatch({
        sources: sources(),
        accepted: Array.from({ length: 1001 }, () => verdict()),
      }),
      'INVALID_INPUT',
    );
    rejected(
      buildPatch({ sources: { 'A.bib': bib, 'a.bib': bib }, accepted: [] }),
      'AMBIGUOUS_TARGET',
    );
    rejected(
      buildPatch({ sources: { 'refs.bib': '\ud800' }, accepted: [] }),
      'INVALID_INPUT',
    );
  });

  it('repairs both published RC03 fixture projects using their real entry content', async () => {
    for (const paper of ['paper-a', 'paper-b']) {
      const base = join(import.meta.dirname, 'fixtures', paper);
      const input: Record<string, string> = {
        'main.tex': await readFile(join(base, 'main.tex'), 'utf8'),
        'refs.bib': await readFile(join(base, 'refs.bib'), 'utf8'),
      };
      if (paper === 'paper-b')
        for (const file of ['sections/intro.tex', 'sections/method.tex'])
          input[file] = await readFile(join(base, file), 'utf8');
      const parsed = parse(input['refs.bib']!);
      if (!parsed.ok) throw new Error('Fixture parse failed');
      const entry = parsed.document.entries[0]!;
      const original = entry.fields.find((f) => f.name === 'title')!.expression;
      const corrupted =
        input['refs.bib']!.slice(
          0,
          entry.fields.find((f) => f.name === 'title')!.valueSpan.start,
        ) +
        '{Corrupted title}' +
        input['refs.bib']!.slice(
          entry.fields.find((f) => f.name === 'title')!.valueSpan.end,
        );
      const damaged = { ...input, 'refs.bib': corrupted };
      const output = artifact(
        buildPatch({
          sources: damaged,
          accepted: [
            verdict({
              citeKey: entry.key,
              proposedFix: {
                action: 'restore-fields',
                fields: { title: original.slice(1, -1) },
              },
            }),
          ],
        }),
      );
      expect(output.proposedSources['refs.bib']).toBe(input['refs.bib']);
      await gitApplies(damaged, output.patch, output.proposedSources);
    }
  });
});

describe('bounded unified diff generation', () => {
  it('applies deterministic duplicate-line and Unicode mutations without byte drift', async () => {
    let seed = 0x24a;
    const sample = (max: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % max;
    };
    for (let test = 0; test < 12; test++) {
      const eol = test % 2 ? '\r\n' : '\n';
      const old = Array.from(
        { length: 24 },
        () => ['repeat', 'αβ', '😀', 'last'][sample(4)]!,
      );
      const next = [...old];
      for (let i = 0; i < 5; i++)
        next.splice(sample(next.length), sample(3), `new${i}`);
      const before = old.join(eol) + (test % 3 ? eol : '');
      const after = next.join(eol) + (test % 4 ? eol : '');
      await gitApplies(
        { 'refs.bib': before },
        fileDiff('refs.bib', before, after, ['deterministic fixture']),
        { 'refs.bib': after },
      );
    }
  });
  it('retains unchanged context between distant modifications in one hunk', async () => {
    const before = Array.from({ length: 100 }, (_, i) => `line${i}\n`).join('');
    const after = before
      .replace('line2\n', 'new2\n')
      .replace('line90\n', 'new90\n');
    const patch = fileDiff('refs.bib', before, after, ['verdict: fixture']);
    expect(patch).toContain(' line50\n');
    expect(patch.match(/^@@ /gm)).toHaveLength(1);
    await gitApplies({ 'refs.bib': before }, patch, { 'refs.bib': after });
  });
  it('bounds large rewrites and applies its fallback byte for byte', async () => {
    const before = Array.from({ length: 300 }, (_, i) => `old${i}\n`).join('');
    const after = Array.from({ length: 300 }, (_, i) => `new${i}\n`).join('');
    await gitApplies(
      { 'refs.bib': before },
      fileDiff('refs.bib', before, after, []),
      { 'refs.bib': after },
    );
  });
  it('handles insertion into an empty file and repeated-line ambiguity', async () => {
    for (const [before, after] of [
      ['', 'added\n'],
      ['x\nx\ny\nx\n', 'x\nz\nx\ny\n'],
    ])
      await gitApplies(
        { 'refs.bib': before! },
        fileDiff('refs.bib', before!, after!, []),
        { 'refs.bib': after! },
      );
  });
});
