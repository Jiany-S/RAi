import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { locate } from '../../../src/references/latex/index.js';
import {
  assertAnnotationWritable,
  assertMaskSplit,
  runMaskBuild,
} from '../../../evals/benchmarks/reference-check/mask/build.js';
import { loadFromDisk } from '../../../evals/benchmarks/reference-check/build.js';
import {
  maskPaper,
  type MaskOptions,
} from '../../../evals/benchmarks/reference-check/mask/index.js';
import { maskGoldSchema } from '../../../evals/benchmarks/reference-check/mask/schema.js';
import { createMaskMetadata } from '../../../evals/benchmarks/reference-check/mask/metadata.js';
import {
  bibliography,
  eligibleCandidates,
  lookupId,
} from '../../../evals/benchmarks/reference-check/mask/select.js';
import {
  contentFingerprint,
  denyListSchema,
} from '../../../evals/benchmarks/reference-check/run/leak-guard.js';
import { simpleField } from '../../../evals/benchmarks/reference-check/inject/metadata.js';

const abstract =
  'one two three four five six seven eight nine ten eleven twelve';
const key = (n: number) => `sourceKey${String(n).padStart(2, '0')}`;
const title = (n: number) =>
  `Distinct Reference Title Number ${String(n).padStart(2, '0')}`;
const cite = (n: number, command = 'cite') => `\\${command}{${key(n)}}`;
const id = { id: '2501.12345', version: 2 };
const defaults = { paper: id, seed: 4, targets: 5, mode: 'silent' } as const;

function synthetic(overrides: Record<number, string> = {}) {
  const paragraphs = Array.from({ length: 40 }, (_, i) => {
    const n = i + 1;
    return (
      overrides[n] ??
      `We use a carefully specified method number ${n} ${cite(n)}.`
    );
  });
  return {
    'main.tex': [
      '\\documentclass{article}',
      '\\title{The Synthetic Evaluation Paper}',
      '\\begin{document}',
      '\\maketitle',
      '\\begin{abstract}',
      abstract,
      '\\end{abstract}',
      '\\section{Introduction}',
      '',
      paragraphs.join('\n\n'),
      '',
      '\\bibliography{refs}',
      '\\end{document}',
      '',
    ].join('\n'),
    'refs.bib': Array.from({ length: 40 }, (_, i) => {
      const n = i + 1;
      return `@article{${key(n)}, title={${title(n)}}, author={Test, Example}, year={2020}, doi={10.1000/distinct-${String(n).padStart(2, '0')}}}`;
    }).join('\n'),
  };
}

function masked(
  sources: Record<string, string>,
  options: MaskOptions = defaults,
) {
  const result = maskPaper(sources, options);
  if (!result.ok) throw new Error(result.error.code);
  return result;
}

function project(sources: Record<string, string>) {
  const result = locate(sources);
  if (!result.ok) throw new Error(result.error.code);
  return result.project;
}

const citedTitles = (files: Record<string, string>) => {
  const parsed = project(files);
  const entries = bibliography(parsed);
  return parsed.citations
    .map(({ key: citeKey }) => {
      const entry = entries.get(citeKey)?.[0]?.entry;
      return entry ? simpleField(entry, 'title')?.value : undefined;
    })
    .filter((value): value is string => !!value)
    .sort();
};

describe('masking', () => {
  it('checks repeated identities only in B4-retained source content', () => {
    const sources = synthetic();
    const entries = Array.from(
      { length: 40 },
      (_, i) => `\\bibitem{${key(i + 1)}} ${title(i + 1)}`,
    );
    const withLeftovers = {
      ...sources,
      'main.tex':
        sources['main.tex'] + entries.map((entry) => `% ${entry}\n`).join(''),
      'refs.bbl': entries.join('\n'),
      'unused.tex': entries.join('\n'),
    };
    expect(eligibleCandidates(project(withLeftovers))).toHaveLength(40);
    const built = masked(withLeftovers);
    expect(built.gold.targets).toHaveLength(5);
    expect(built.files['refs.bbl']).toBeUndefined();
    expect(built.files['unused.tex']).toBeUndefined();
    const support = { ...withLeftovers, 'paper.sty': `% ${title(2)}` };
    expect(
      eligibleCandidates(project(support)).some(
        ({ key: found }) => found === key(2),
      ),
    ).toBe(false);
  });

  it('allows other citation commands in sentence mode and preserves their blinded keys', () => {
    const sources = synthetic({
      1: `Earlier work used this method ${cite(1)}, whereas ${cite(2, 'citet')} reports another result.`,
      2: '',
      3: `We use the method \\cite{${key(3)},${key(4)}}.`,
      4: '',
    });
    expect(
      eligibleCandidates(project(sources)).some(
        ({ key: found }) => found === key(1),
      ),
    ).toBe(false);
    const sentence = eligibleCandidates(project(sources), 'sentence');
    expect(
      sentence.find(({ key: found }) => found === key(1))?.precheck
        .otherCitesInSentence,
    ).toBe(1);
    expect(
      sentence.some(({ key: found }) => found === key(3) || found === key(4)),
    ).toBe(false);
    const built = masked(sources, {
      ...defaults,
      targets: 40,
      eligibility: 'sentence',
    });
    const target = built.gold.targets.find(
      (item) => item.work.title === title(1),
    )!;
    expect(target.precheck.otherCitesInSentence).toBe(1);
    expect(target.claim.sentence).toMatch(/\\citet\{r\d+\}/);
    expect(built.files['main.tex']).toContain(target.claim.sentence);
    expect(built.report.eligibility).toBe('sentence');
  });

  it('bounds OpenAlex Retry-After and continues with the next work after a repeated outage', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mask-metadata-'));
    try {
      let now = 0;
      const fetcher = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(null, {
            status: 429,
            headers: { 'Retry-After': '120' },
          }),
        )
        .mockResolvedValueOnce(new Response(null, { status: 503 }))
        .mockResolvedValueOnce(
          Response.json({
            id: 'https://openalex.org/W1',
            doi: null,
            cited_by_count: 17,
          }),
        );
      const wait = vi.fn(async (duration: number) => {
        now += duration;
        await Promise.resolve();
      });
      const client = createMaskMetadata(root, false, {
        fetch: fetcher,
        now: () => now,
        wait,
      });
      const sources = synthetic();
      const deny = masked(sources).deny;
      expect(await client.identifiers(deny)).toMatchObject({
        openAlexId: null,
        semanticScholarId: null,
      });
      const candidate = eligibleCandidates(project(sources))[0]!;
      expect(
        (await client.popularity([candidate])).get(lookupId(candidate.work)!),
      ).toBe(17);
      expect(
        fetcher.mock.calls.map(([url]) => new URL(String(url)).hostname),
      ).toEqual(Array(3).fill('api.openalex.org'));
      expect(wait.mock.calls).toEqual([[30_000], [1000]]);
      expect(client.report()).toMatchObject({
        requests: { 'api.openalex.org': 3 },
        retries: 1,
        unavailable: 1,
      });
      expect(client.report().written).toHaveLength(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it.each(['paper-a', 'paper-b'])(
    'builds deterministic gold and views on %s',
    async (name) => {
      const loaded = await loadFromDisk(
        join(import.meta.dirname, 'fixtures', name),
      );
      const options = {
        ...defaults,
        paper: { id: `fixture-${name}`, version: 1 },
      };
      const result = masked(loaded.sources, options);
      expect(masked(loaded.sources, options)).toEqual(result);
      expect(maskGoldSchema.parse(result.gold)).toEqual(result.gold);
      expect(denyListSchema.parse(result.deny)).toEqual(result.deny);
      expect(result.gold.targets.length).toBeGreaterThan(0);
    },
  );

  it('removes only chosen works and maps every gap position in the blinded view', () => {
    const sources = synthetic();
    const first = masked(sources);
    expect(masked(sources)).toEqual(first);
    expect(first.gold.targets).toHaveLength(5);
    const titles = new Set(
      first.gold.targets.map((target) => target.work.title),
    );
    expect(citedTitles(first.files)).toEqual(
      citedTitles(sources).filter((name) => !titles.has(name)),
    );
    const all = Object.values(first.files).join('\n');
    for (const target of first.gold.targets) {
      const n = Number(target.work.title.split(' ').at(-1));
      expect(all).not.toContain(key(n));
      expect(all).not.toContain(title(n));
      expect(all).not.toContain(target.work.doi!);
      expect(all).not.toContain('⟨gap⟩');
      for (const position of target.occurrences) {
        const line =
          first.files[position.file]!.split('\n')[position.line - 1]!;
        expect(line).toBe(position.sentence);
        expect(line[position.column - 1]).toBe('.');
      }
      const claim = target.claim;
      expect(
        first.files[claim.file]!.split('\n')[claim.line - 1]!.slice(
          claim.column - 1,
        ),
      ).toBe(claim.sentence);
    }
    expect(
      first.report.rows.every(({ paragraph }) => paragraph.includes('⟨gap⟩')),
    ).toBe(true);
    expect(maskGoldSchema.parse(first.gold)).toEqual(first.gold);
    expect(denyListSchema.parse(first.deny)).toMatchObject({
      arxivIds: [id.id, `${id.id}v1`, `${id.id}v2`],
      doi: `10.48550/arXiv.${id.id}`,
      title: 'the synthetic evaluation paper',
    });
    expect(first.deny.fingerprints).toEqual(
      expect.arrayContaining(contentFingerprint(abstract)),
    );
  });

  it('control is byte-identical to blinding the source with no removals and has no targets', () => {
    const sources = synthetic();
    const silent = masked(sources, { ...defaults, targets: 0 });
    const control = masked(sources, { ...defaults, mode: 'control' });
    expect(control.files).toEqual(silent.files);
    expect(control.gold.targets).toEqual([]);
    expect(citedTitles(control.files)).toEqual(citedTitles(sources));
  });

  it('rejects shared commands and sentences, captions, headings, subjects and repeated identifiers', () => {
    const sources = synthetic({
      1: `We use this \\cite{${key(1)},${key(2)}}.`,
      2: '',
      3: `First clause ${cite(3)}, and another clause ${cite(4)}.`,
      4: '',
      5: `\\caption{This is a caption ${cite(5)}.}`,
      6: `\\subsection{Heading ${cite(6)}.}`,
      7: `${cite(7)} shows a result.`,
      8: `We cite this ${cite(8)}. It is discussed under ${title(8)}.`,
      9: `We cite this ${cite(9)}. Its identifier is 10.1000/distinct-09.`,
    });
    const candidates = eligibleCandidates(project(sources));
    expect(candidates.map(({ key: candidate }) => candidate)).not.toEqual([]);
    for (let n = 1; n <= 9; n++)
      expect(
        candidates.some(({ key: candidate }) => candidate === key(n)),
      ).toBe(false);
  });

  it('records paragraph counts and uses known popularity without selecting two targets per paragraph', () => {
    const sources = synthetic({
      1: `We use the first method ${cite(1)}. ${cite(2, 'citet')} reports a complementary result.`,
      2: '',
      3: `We use the third method ${cite(3)}. Evaluation follows an independent study ${cite(4)}.`,
      4: '',
    });
    const candidates = eligibleCandidates(project(sources));
    const first = candidates.find((candidate) => candidate.key === key(1))!;
    expect(first.precheck).toEqual({
      soleKeyInCommand: true,
      otherCitesInSentence: 0,
      otherCitesInParagraph: 1,
    });
    const popularity = new Map(
      candidates.flatMap(({ work }, index) => {
        const found = lookupId(work);
        return found ? [[found, index + 1] as const] : [];
      }),
    );
    const result = masked(sources, { ...defaults, targets: 40, popularity });
    const selected = result.gold.targets.find(
      (target) => target.work.title === title(1),
    )!;
    expect(selected.precheck).toEqual(first.precheck);
    expect(selected.intent).toBe('method');
    expect(selected.popularity).toBe('low');
    expect(
      result.report.rows.find((row) => row.id === selected.id)?.remainingTitles,
    ).toEqual([title(2)]);
    expect(
      result.gold.targets.filter((target) =>
        [title(3), title(4)].includes(target.work.title),
      ),
    ).toHaveLength(1);
    const ids = result.gold.targets.map((target) => target.claim.paragraphId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('refuses held-out before a mask build', () => {
    expect(() => assertMaskSplit('held-out')).toThrow(
      'HELD_OUT_MASK_NOT_BEFORE_FREEZE',
    );
    expect(() => assertMaskSplit('validation')).not.toThrow();
  });

  it('locks successful validation views and records refusals with the chosen policy', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'mask-partial-'));
    const print = vi.spyOn(console, 'log').mockImplementation(() => {});
    const printError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const lock = vi.fn().mockResolvedValue(undefined);
      const papers = ['fixture-available', 'fixture-unavailable'].map((id) => ({
        id,
        version: 1,
        split: 'validation' as const,
      }));
      const result = await runMaskBuild(
        { seed: 4, papers },
        {
          split: 'validation',
          out: folder,
          cacheDirectory: folder,
          offline: true,
          check: false,
          survey: false,
          targets: 4,
          eligibility: 'sentence',
          load: async ({ id }) => {
            await Promise.resolve();
            if (id === 'fixture-unavailable') throw new Error('MISSING');
            return { sources: synthetic() };
          },
          paperSeed: (seed) => seed,
          lock,
        },
      );
      expect(result).toBe(false);
      expect(lock).toHaveBeenCalledWith(
        join(folder, 'benchmark.lock.json'),
        'validation',
        {
          seed: 4,
          eligibility: 'sentence',
          targets: 4,
          refusals: [
            { id: 'fixture-unavailable', code: 'MASK_SOURCE_UNAVAILABLE' },
          ],
          papers: {
            'fixture-available': expect.objectContaining({
              files: expect.objectContaining({
                'gold/report.json': expect.any(String),
              }),
            }),
          },
        },
      );
    } finally {
      print.mockRestore();
      printError.mockRestore();
      await rm(folder, { recursive: true, force: true });
    }
  });

  it('protects answers in any of the four adjudication cells', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mask-answers-'));
    try {
      const path = join(root, 'sheet.md');
      await writeFile(
        path,
        '| paper | m01 | Paragraph | Title |  |  |  |  |  |\n',
      );
      await expect(assertAnnotationWritable(path)).resolves.toBeUndefined();
      for (let i = 0; i < 4; i++) {
        const answers = ['', '', '', ''];
        answers[i] = i % 2 ? 'yes' : 'genuine-gap';
        await writeFile(
          path,
          `| paper | m01 | Paragraph | Title |  | ${answers.join(' | ')} |\n`,
        );
        await expect(assertAnnotationWritable(path)).rejects.toThrow(
          'MASK_ADJUDICATION_HAS_ANSWERS',
        );
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
