// RC-02: download e-print sources for a seeded sample and pick 60 papers.
//
//   pnpm exec tsx evals/benchmarks/reference-check/corpus/download.ts --sample 200 --seed 1
//
// Sources are unpacked to .tools/reference-check/sources/<id>/ (git-ignored)
// and never committed. Per-paper results go to sources/stats.jsonl so a rerun
// skips papers already fetched. Only corpus.json (IDs, versions, licenses and
// splits) is written inside the repository.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ML_CATEGORIES, type Candidate } from './oai.js';
import { DEFAULT_CANDIDATES, writeJsonLines } from './harvest.js';
import { inspectSource, unpackEprint, type SourceStats } from './eprint.js';
import { politeClient } from './polite.js';
import {
  REFERENCE_RANGE,
  ShortfallError,
  corpusSchema,
  qualifies,
  sampleStratified,
  selectBenchmark,
} from './sample.js';

export const SOURCES_DIR = '.tools/reference-check/sources';
export const CORPUS_FILE = fileURLToPath(
  new URL('../corpus.json', import.meta.url),
);
export const eprintUrl = (id: string, version: number) =>
  `https://export.arxiv.org/e-print/${id}v${version}`;

export type Attempt =
  | ({ id: string; version: number; status: 'ok' } & SourceStats)
  | { id: string; version: number; status: 'failed'; error: string };

const candidateLine = (line: string): Candidate => {
  const row = JSON.parse(line) as Candidate;
  if (
    !/^\d{4}\.\d{4,5}$/.test(row.id) ||
    !Number.isInteger(row.version) ||
    !ML_CATEGORIES.includes(row.primaryCategory)
  )
    throw new Error('BAD_CANDIDATE_ROW');
  return row;
};

// Unpacks one download into <root>/<id>/, replacing what was there.
export async function storeSource(root: string, id: string, download: Buffer) {
  const unpacked = unpackEprint(download);
  const dir = resolve(root, id);
  if (!dir.startsWith(resolve(root) + sep)) throw new Error('UNSAFE_PAPER_DIR');
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  for (const file of unpacked.files) {
    const target = resolve(dir, ...file.path.split('/'));
    if (!target.startsWith(dir + sep)) throw new Error('UNSAFE_ENTRY_PATH');
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, file.data, { flag: 'wx' });
  }
  return { stats: inspectSource(unpacked), skipped: unpacked.skipped };
}

const median = (values: number[]) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
};
const percent = (part: number, whole: number) =>
  whole === 0 ? 'n/a' : `${((100 * part) / whole).toFixed(1)}%`;

export function summaryTable(attempts: readonly Attempt[]) {
  const ok = attempts.filter((a) => a.status === 'ok');
  const withBib = ok.filter((a) => a.hasBib);
  const rows: [string, string][] = [
    ['Sources attempted', String(attempts.length)],
    [
      'Downloaded and unpacked',
      `${ok.length} (${attempts.length - ok.length} failed)`,
    ],
    [
      'With TeX',
      `${ok.filter((a) => a.hasTex).length} (${percent(ok.filter((a) => a.hasTex).length, ok.length)})`,
    ],
    [
      'With `.bib`',
      `${withBib.length} (${percent(withBib.length, ok.length)})`,
    ],
    [
      'With `.bbl` only',
      `${ok.filter((a) => a.bblOnly).length} (${percent(ok.filter((a) => a.bblOnly).length, ok.length)})`,
    ],
    ['PDF only (no source)', String(ok.filter((a) => a.kind === 'pdf').length)],
    [
      'Median `.bib` entries (papers with `.bib`)',
      String(median(withBib.map((a) => a.bibEntries)) ?? 'n/a'),
    ],
    [
      'Median cited entries (papers with `.bib`)',
      String(median(withBib.map((a) => a.citedEntries)) ?? 'n/a'),
    ],
    [
      `Qualifying (${REFERENCE_RANGE.min}–${REFERENCE_RANGE.max} cited entries)`,
      String(ok.filter(qualifies).length),
    ],
  ];
  return [
    '| Measure | Value |',
    '|---|---|',
    ...rows.map(([k, v]) => `| ${k} | ${v} |`),
  ].join('\n');
}

async function readAttempts(path: string): Promise<Map<string, Attempt>> {
  try {
    const rows = (await readFile(path, 'utf8')).split('\n').filter(Boolean);
    return new Map(
      rows
        .map((line) => JSON.parse(line) as Attempt)
        .map((a) => [`${a.id}v${a.version}`, a]),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Map();
    throw error;
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      sample: { type: 'string', default: '200' },
      seed: { type: 'string', default: '1' },
      candidates: { type: 'string', default: DEFAULT_CANDIDATES },
      sources: { type: 'string', default: SOURCES_DIR },
      retry: { type: 'boolean', default: false },
    },
  });
  const sampleSize = Number(values.sample);
  const seed = Number(values.seed);
  if (
    !Number.isInteger(sampleSize) ||
    sampleSize < 1 ||
    !Number.isInteger(seed) ||
    seed < 0
  )
    throw new Error('SAMPLE_AND_SEED_MUST_BE_INTEGERS');
  const raw = await readFile(resolve(values.candidates), 'utf8');
  const candidates = raw.split('\n').filter(Boolean).map(candidateLine);
  const sample = sampleStratified(candidates, sampleSize, seed);
  const root = resolve(values.sources);
  const statsFile = join(root, 'stats.jsonl');
  const previous = await readAttempts(statsFile);
  const client = politeClient();
  const attempts: Attempt[] = [];
  for (const [index, paper] of sample.entries()) {
    const key = `${paper.id}v${paper.version}`;
    const done = previous.get(key);
    if (done && (done.status === 'ok' || !values.retry)) {
      attempts.push(done);
      continue;
    }
    let attempt: Attempt;
    try {
      const { body } = await client.get(eprintUrl(paper.id, paper.version));
      const { stats, skipped } = await storeSource(root, paper.id, body);
      if (skipped.length)
        console.error(`${key}: skipped ${skipped.length} archive entries`);
      attempt = {
        id: paper.id,
        version: paper.version,
        status: 'ok',
        ...stats,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      attempt = {
        id: paper.id,
        version: paper.version,
        status: 'failed',
        error: message,
      };
      console.error(`${key}: ${message}`);
    }
    attempts.push(attempt);
    previous.set(key, attempt);
    await writeJsonLines(statsFile, [...previous.values()]);
    console.error(`${index + 1}/${sample.length} ${key} ${attempt.status}`);
  }
  console.log(summaryTable(attempts));
  const qualified = sample.flatMap((paper) => {
    const attempt = attempts.find(
      (a) => a.id === paper.id && a.version === paper.version,
    );
    return attempt?.status === 'ok' && qualifies(attempt)
      ? [{ ...paper, stats: attempt }]
      : [];
  });
  try {
    const papers = selectBenchmark(qualified, seed);
    const corpus = corpusSchema.parse({
      schemaVersion: 'reference-check-corpus@1',
      seed,
      sampleSize,
      candidatesSha256: createHash('sha256').update(raw).digest('hex'),
      rule:
        `Stratified seeded sample of ${sampleSize} candidates; keep papers with TeX, a .bib and ` +
        `${REFERENCE_RANGE.min}-${REFERENCE_RANGE.max} cited .bib entries; pick 60 stratified; ` +
        'the 40 most recent are held out, the other 20 split 10/10 by seeded rank.',
      papers,
    });
    await writeFile(CORPUS_FILE, `${JSON.stringify(corpus, null, 2)}\n`);
    console.log(`\nWrote ${CORPUS_FILE}`);
  } catch (error) {
    if (!(error instanceof ShortfallError)) throw error;
    console.error(
      `\nOnly ${error.qualified} papers qualify; corpus.json not written. ` +
        'Decide in RC-02: sample more, or accept .bbl-only papers.',
    );
    process.exitCode = 2;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
