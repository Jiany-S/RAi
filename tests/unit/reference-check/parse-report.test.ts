import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  acceptance,
  developmentReports,
  inspectProject,
  loadText,
  reportTable,
  VIEWS,
} from '../../../evals/benchmarks/reference-check/parse-report.js';

const sources = {
  'main.tex': String.raw`\documentclass{article}\begin{document}\cite{present,absent}\nocite{*}\bibliography{refs}\end{document}`,
  'refs.bib':
    '@article{present,title={First}}\n@article{present,title={Duplicate}}\n',
};

describe('development parser acceptance', () => {
  it('counts clean papers across all views rather than independently clean views', () => {
    const rows = Array.from({ length: 10 }, (_, i) =>
      VIEWS.map((view) => inspectProject(String(i), view, sources)),
    ).flat();
    for (const index of [0, 4, 8])
      rows[index]!.errors.push({ file: 'main.tex', code: 'MALFORMED' });
    expect(acceptance(rows)).toBe(false);
    const one = Array.from({ length: 10 }, (_, i) =>
      VIEWS.map((view) => inspectProject(String(i), view, sources)),
    ).flat();
    for (const index of [0, 1, 2])
      one[index]!.errors.push({ file: 'main.tex', code: 'MALFORMED' });
    expect(acceptance(one)).toBe(true);
  });
  it('prints the actual missing keys and located parse diagnostics in its default report', () => {
    const report = inspectProject('dev', 'source', sources);
    report.errors.push({
      file: 'main.tex',
      code: 'MALFORMED',
      line: 7,
      column: 3,
    });
    const table = reportTable([report]);
    expect(table).toContain('"absent"');
    expect(table).toContain('MALFORMED in "main.tex" at 7:3');
    expect(table).toContain('INCOMPLETE');
  });
  it('reports literal citations, missing keys, and first-wins/raw duplicates separately', () => {
    const report = inspectProject('dev', 'source', sources);
    expect(report).toMatchObject({
      entries: 1,
      rawEntries: 2,
      citations: 2,
      missingKeys: ['absent'],
      roundTrip: true,
      errors: [],
    });
    expect(report.warnings.length).toBeGreaterThan(0);
  });

  it('does not report a complete missing-key list when included content is unavailable', () => {
    const report = inspectProject('dev', 'source', {
      ...sources,
      'main.tex': sources['main.tex'].replace(
        '\\end{document}',
        '\\input{missing}\\end{document}',
      ),
    });
    expect(report.missingKeys).toBeNull();
    expect(report.warnings.some((w) => w.code === 'MISSING_INCLUDE')).toBe(
      true,
    );
  });

  it('keeps a bibliography parse failure distinct from a successful TeX scan', () => {
    const report = inspectProject('dev', 'source', {
      ...sources,
      'refs.bib': '@article{present,title={unfinished',
    });
    expect(report.roundTrip).toBe(false);
    expect(report.errors.length).toBeGreaterThan(0);
    expect(report.citations).toBe(2);
    expect(report.missingKeys).toBeNull();
  });

  it('selects development IDs before any source loading and continues after an unavailable view', async () => {
    const opened: string[] = [];
    const reports = await developmentReports(
      [
        { id: 'held', split: 'held-out' },
        { id: 'dev', split: 'development' },
        { id: 'validation', split: 'validation' },
      ],
      async (id, view) => {
        opened.push(`${id}/${view}`);
        if (view === 'v0') throw Error('unavailable');
        return { sources };
      },
    );
    expect(opened).toEqual(['dev/source', 'dev/v0', 'dev/v2']);
    expect(reports[1]).toMatchObject({
      roundTrip: false,
      errors: [{ code: 'LOAD_FAILED' }],
    });
    expect(reports[2]?.citations).toBe(2);
  });

  it('requires ten distinct papers and byte round-trips in all three views', () => {
    const rows = Array.from({ length: 10 }, (_, i) =>
      VIEWS.map((view) => inspectProject(String(i), view, sources)),
    ).flat();
    expect(acceptance(rows)).toBe(true);
    const broken = structuredClone(rows);
    broken[0]!.roundTrip = false;
    expect(acceptance(broken)).toBe(false);
    expect(acceptance(rows.slice(1))).toBe(false);
    const duplicate = structuredClone(rows);
    duplicate[0]!.id = '1';
    expect(acceptance(duplicate)).toBe(false);
  });

  it('allows one TeX parse failure per view, but rejects two', () => {
    const rows = Array.from({ length: 10 }, (_, i) =>
      VIEWS.map((view) => inspectProject(String(i), view, sources)),
    ).flat();
    rows[0]!.errors.push({ file: 'main.tex', code: 'MALFORMED' });
    expect(acceptance(rows)).toBe(true);
    rows[3]!.errors.push({ file: 'main.tex', code: 'MALFORMED' });
    expect(acceptance(rows)).toBe(false);
  });

  it('retains UTF-8 BOM, Unicode, CRLF and no final newline; rejects lossy decoding', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'rai-parser-report-'));
    try {
      const bytes = Buffer.from('\uFEFF@article{k,\r\ntitle={Café}}', 'utf8');
      await writeFile(join(directory, 'refs.bib'), bytes);
      const loaded = await loadText(directory);
      expect(Buffer.from(loaded['refs.bib']!, 'utf8')).toEqual(bytes);
      expect(inspectProject('dev', 'source', loaded).roundTrip).toBe(true);
      await writeFile(
        join(directory, 'invalid.tex'),
        Buffer.from([0xc3, 0x28]),
      );
      await expect(loadText(directory)).rejects.toThrow();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
