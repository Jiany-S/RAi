// Command line for error injection (RC-04).
//   pnpm exec tsx evals/benchmarks/reference-check/inject/cli.ts \
//     --paper <dir> --seed 7 --out <dir> [--pool <dir>]... [--root main.tex]
// Writes the edited text sources, gold.json and report.json to --out.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parse } from '../../../../src/references/bibtex/index.js';
import { paperIdSchema } from '../schema.js';
import { injectPaper, type PoolEntry } from './index.js';

const TEXT_FILE = /\.(tex|bib|bbl|bst|sty|cls|txt)$/i;
const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** Text sources of one paper as a project-relative POSIX path map. */
export async function readSources(directory: string) {
  const sources: Record<string, string> = {};
  const walk = async (current: string, prefix: string) => {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(join(current, entry.name), relative);
      else if (entry.isFile() && TEXT_FILE.test(entry.name)) {
        const data = await readFile(join(current, entry.name));
        if (data.byteLength <= MAX_FILE_BYTES)
          sources[relative] = data.toString('utf8');
      }
    }
  };
  await walk(directory, '');
  return sources;
}

/** Every bibliography entry of another paper, as candidates for E4. */
export function poolFrom(
  paperId: string,
  sources: Readonly<Record<string, string>>,
): PoolEntry[] {
  const pool: PoolEntry[] = [];
  for (const file of Object.keys(sources).sort()) {
    if (!/\.bib$/i.test(file)) continue;
    const parsed = parse(sources[file]!);
    if (!parsed.ok) continue;
    for (const entry of parsed.document.entries)
      pool.push({
        paperId,
        key: entry.key,
        source: parsed.document.source.slice(entry.span.start, entry.span.end),
      });
  }
  return pool;
}

export const paperIdFor = (directory: string) => {
  const name = basename(resolve(directory));
  return paperIdSchema.safeParse(name).success ? name : `fixture-${name}`;
};

async function main() {
  const { values } = parseArgs({
    options: {
      paper: { type: 'string' },
      seed: { type: 'string', default: '0' },
      out: { type: 'string' },
      pool: { type: 'string', multiple: true, default: [] },
      root: { type: 'string' },
      id: { type: 'string' },
      'paper-version': { type: 'string', default: '1' },
    },
  });
  if (!values.paper || !values.out)
    throw new Error(
      'Usage: --paper <dir> --seed <n> --out <dir> [--pool <dir>]',
    );
  const seed = Number(values.seed);
  const version = Number(values['paper-version']);
  if (!Number.isSafeInteger(seed) || seed < 0) throw new Error('BAD_SEED');
  const id = paperIdSchema.parse(values.id ?? paperIdFor(values.paper));
  const pool: PoolEntry[] = [];
  for (const directory of values.pool)
    pool.push(...poolFrom(paperIdFor(directory), await readSources(directory)));
  const result = injectPaper(await readSources(values.paper), {
    paper: { id, version },
    seed,
    pool,
    ...(values.root ? { root: values.root } : {}),
  });
  if (!result.ok)
    throw new Error(`${result.error.code}: ${result.error.message}`);
  const out = resolve(values.out);
  for (const [file, text] of Object.entries(result.files)) {
    await mkdir(dirname(join(out, file)), { recursive: true });
    await writeFile(join(out, file), text);
  }
  await writeFile(
    join(out, 'gold.json'),
    JSON.stringify(result.manifest, null, 2) + '\n',
  );
  await writeFile(
    join(out, 'report.json'),
    JSON.stringify(result.report, null, 2) + '\n',
  );
  console.log(
    JSON.stringify({ out: values.out, paper: id, ...result.report }, null, 2),
  );
  if (result.report.belowMinimum)
    console.error(
      'Fewer errors than the minimum fit this paper; see shortfall.',
    );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
