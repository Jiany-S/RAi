// RC-11: read-only development parser acceptance. Never opens gold manifests.
import { readFile, readdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parse, write } from '../../../src/references/bibtex/index.js';
import { locate } from '../../../src/references/latex/index.js';
import { corpusSchema } from './corpus/sample.js';
import { safeEntryPath } from './corpus/eprint.js';

export const VIEWS = ['source', 'v0', 'v2'] as const;
type View = (typeof VIEWS)[number];
interface Diagnostic {
  file: string;
  code: string;
  line?: number;
  column?: number;
}
export interface ParserReport {
  id: string;
  view: View;
  bibFiles: number;
  entries: number;
  rawEntries: number;
  citations: number | null;
  missingKeys: string[] | null;
  roundTrip: boolean;
  errors: Diagnostic[];
  warnings: Diagnostic[];
}
export function inspectProject(
  id: string,
  view: View,
  sources: Readonly<Record<string, string>>,
  root?: string,
): ParserReport {
  const result: ParserReport = {
    id,
    view,
    bibFiles: 0,
    entries: 0,
    rawEntries: 0,
    citations: null,
    missingKeys: null,
    roundTrip: true,
    errors: [],
    warnings: [],
  };
  const parsed = new Map<string, Set<string>>();
  for (const file of Object.keys(sources)
    .filter((f) => /\.bib$/i.test(f))
    .sort()) {
    result.bibFiles++;
    const source = sources[file]!;
    const bib = parse(source);
    if (!bib.ok) {
      result.roundTrip = false;
      result.errors.push({
        file,
        code: bib.error.code,
        line: bib.error.line,
        column: bib.error.column,
      });
      continue;
    }
    result.entries += bib.document.entries.length;
    result.rawEntries += bib.document.allEntries.length;
    result.roundTrip &&= Buffer.from(write(bib.document), 'utf8').equals(
      Buffer.from(source, 'utf8'),
    );
    parsed.set(file, new Set(bib.document.entries.map((e) => e.key)));
    result.warnings.push(
      ...bib.document.warnings.map((w) => ({
        file,
        code: w.code,
        line: w.line,
        column: w.column,
      })),
    );
  }
  if (!result.bibFiles) {
    result.roundTrip = false;
    result.errors.push({ file: '', code: 'NO_BIBLIOGRAPHY' });
  }
  const tex = locate(sources, root === undefined ? {} : { root });
  if (!tex.ok)
    result.errors.push({
      file: tex.error.file,
      code: tex.error.code,
      line: tex.error.line,
      column: tex.error.column,
    });
  else {
    result.citations = tex.project.citations.filter((c) => !c.wildcard).length;
    result.warnings.push(
      ...tex.project.warnings.map((w) => ({
        file: w.file,
        code: w.code,
        line: w.line,
        column: w.column,
      })),
    );
    // Unknown bibliography/include content cannot establish a complete missing-key list.
    if (
      tex.project.bibliographies.length &&
      tex.project.bibliographies.every((f) => parsed.has(f)) &&
      !tex.project.warnings.some((w) =>
        ['MISSING_INCLUDE', 'MISSING_BIBLIOGRAPHY', 'AMBIGUOUS_PATH'].includes(
          w.code,
        ),
      )
    ) {
      const keys = new Set(
        tex.project.bibliographies.flatMap((f) => [...parsed.get(f)!]),
      );
      result.missingKeys = [
        ...new Set(
          tex.project.citations
            .filter((c) => !c.wildcard && !keys.has(c.key))
            .map((c) => c.key),
        ),
      ].sort();
    }
  }
  return result;
}
export async function developmentReports(
  papers: readonly { id: string; split: string }[],
  load: (
    id: string,
    view: View,
  ) => Promise<{ sources: Readonly<Record<string, string>>; root?: string }>,
): Promise<ParserReport[]> {
  const reports: ParserReport[] = [];
  // Select before loading. Never enumerate sibling paper IDs or gold directories.
  for (const paper of papers
    .filter((p) => p.split === 'development')
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    for (const view of VIEWS) {
      try {
        const loaded = await load(paper.id, view);
        reports.push(
          inspectProject(paper.id, view, loaded.sources, loaded.root),
        );
      } catch {
        reports.push({
          id: paper.id,
          view,
          bibFiles: 0,
          entries: 0,
          rawEntries: 0,
          citations: null,
          missingKeys: null,
          roundTrip: false,
          errors: [{ file: '', code: 'LOAD_FAILED' }],
          warnings: [],
        });
      }
    }
  }
  return reports;
}
export function acceptance(reports: readonly ParserReport[]) {
  const ids = [...new Set(reports.map((row) => row.id))];
  if (
    ids.length !== 10 ||
    reports.length !== 30 ||
    !reports.every((row) => row.roundTrip)
  )
    return false;
  const papers = ids.map((id) => reports.filter((row) => row.id === id));
  if (
    !papers.every(
      (rows) =>
        rows.length === 3 &&
        VIEWS.every(
          (view) => rows.filter((row) => row.view === view).length === 1,
        ),
    )
  )
    return false;
  return (
    papers.filter((rows) => rows.every((row) => row.errors.length === 0))
      .length >= 9
  );
}
export function reportTable(reports: readonly ParserReport[]) {
  const table = [
    '| Paper | View | Bib files | Entries effective/raw | Citations | Missing keys | Round-trip | Errors | Warnings |',
    '| --- | --- | ---: | ---: | ---: | --- | --- | ---: | ---: |',
  ];
  for (const r of reports)
    table.push(
      `| ${r.id} | ${r.view} | ${r.bibFiles} | ${r.entries}/${r.rawEntries} | ${r.citations ?? 'unknown'} | ${r.missingKeys === null ? 'unknown' : r.missingKeys.map((key) => JSON.stringify(key).replaceAll('|', '\\|')).join(', ') || '-'} | ${r.roundTrip ? 'pass' : 'FAIL'} | ${r.errors.length} | ${r.warnings.length} |`,
    );
  for (const r of reports) {
    for (const [severity, diagnostics] of [
      ['error', r.errors],
      ['warning', r.warnings],
    ] as const) {
      for (const diagnostic of diagnostics) {
        table.push(
          `\n- ${r.id}/${r.view} ${severity}: ${diagnostic.code} in ${JSON.stringify(diagnostic.file || '(project)')} at ${diagnostic.line ?? 1}:${diagnostic.column ?? 1}.`,
        );
      }
    }
  }
  table.push(
    '',
    `Engineering acceptance: ${acceptance(reports) ? 'PASS' : 'INCOMPLETE'}. Literal parsing and byte round-trip do not establish citation coverage or benchmark quality.`,
  );
  return table.join('\n') + '\n';
}
export async function loadText(directory: string) {
  const sources: Record<string, string> = {};
  let total = 0,
    files = 0,
    nodes = 0;
  const walk = async (current: string, prefix: string) => {
    for (const entry of (await readdir(current, { withFileTypes: true })).sort(
      (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    )) {
      if (++nodes > 5000) throw Error('SOURCE_LIMIT');
      const relative = prefix ? prefix + '/' + entry.name : entry.name;
      if (entry.isSymbolicLink() || !safeEntryPath(relative))
        throw Error('UNSAFE_SOURCE');
      if (entry.isDirectory()) await walk(join(current, entry.name), relative);
      // RC-08 inspects literal TeX, not style/class macro implementations.
      // Avoid decoding unrelated legacy-encoded package files as project text.
      else if (entry.isFile() && /\.(tex|bib)$/i.test(entry.name)) {
        const path = join(current, entry.name);
        const size = (await stat(path)).size;
        total += size;
        if (
          ++files > 1000 ||
          size > 2 * 1024 * 1024 ||
          total > 20 * 1024 * 1024
        )
          throw Error('SOURCE_LIMIT');
        const bytes = await readFile(path);
        sources[relative] = new TextDecoder('utf-8', { fatal: true }).decode(
          bytes,
        );
        // Retain an original UTF-8 BOM as part of the source bytes.
        if (bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])))
          sources[relative] = '\uFEFF' + sources[relative];
      }
    }
  };
  await walk(directory, '');
  return sources;
}
async function loadOriginal(directory: string) {
  const sources = await loadText(directory);
  try {
    const readme = JSON.parse(
      await readFile(join(directory, '00README.json'), 'utf8'),
    ) as { sources?: { usage?: string; filename?: string }[] };
    const top = readme.sources?.filter((s) => s.usage === 'toplevel') ?? [];
    const root = top.length === 1 ? top[0]?.filename : undefined;
    if (root && Object.hasOwn(sources, root)) return { sources, root };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return { sources };
}
async function main() {
  const { values } = parseArgs({
    options: {
      sources: { type: 'string', default: '.tools/reference-check/sources' },
      benchmark: {
        type: 'string',
        default: '.tools/reference-check/benchmark',
      },
      json: { type: 'boolean', default: false },
    },
  });
  const corpus = corpusSchema.parse(
    JSON.parse(
      await readFile(new URL('./corpus.json', import.meta.url), 'utf8'),
    ),
  );
  const reports = await developmentReports(corpus.papers, async (id, view) => {
    if (view === 'source')
      return loadOriginal(join(resolve(values.sources), id));
    return {
      sources: await loadText(join(resolve(values.benchmark), id, view)),
    };
  });
  console.log(
    values.json
      ? JSON.stringify(
          {
            corpusSchemaVersion: corpus.schemaVersion,
            reports,
            accepted: acceptance(reports),
          },
          null,
          2,
        )
      : reportTable(reports),
  );
  if (!acceptance(reports)) process.exitCode = 1;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch(() => {
    console.error('Parser acceptance could not load its development inputs.');
    process.exitCode = 1;
  });
}
