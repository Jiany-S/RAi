// RC-01: harvest arXiv OAI-PMH and write the benchmark candidate list.
//
//   pnpm exec tsx evals/benchmarks/reference-check/corpus/harvest.ts \
//     --from 2026-10-01 --until 2026-10-31
//
// --from and --until bound the first-version (v1) creation date. OAI-PMH
// selects by last-modified datestamp, so the harvest asks for every record
// modified since --from and filters on the v1 date locally: a paper created in
// the window and revised later is still found.
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import {
  CORPUS_FLOOR,
  parseListRecords,
  toCandidate,
  type Candidate,
  type Rejection,
} from './oai.js';
import { politeClient } from './polite.js';

export const OAI_ENDPOINT = 'https://oaipmh.arxiv.org/oai';
export const DEFAULT_CANDIDATES =
  '.tools/reference-check/corpus/candidates.jsonl';
const MAX_PAGES = 5000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface HarvestOptions {
  from: string;
  until: string;
  sets?: readonly string[];
  endpoint?: string;
  get: (url: string) => Promise<{ body: Buffer }>;
  log?: (line: string) => void;
}
export interface HarvestResult {
  candidates: Candidate[];
  records: number;
  pages: number;
  rejected: Record<Rejection, number>;
}

export function validateWindow(from: string, until: string) {
  if (!DAY.test(from) || !DAY.test(until) || Number.isNaN(Date.parse(until)))
    throw new Error('DATES_MUST_BE_YYYY-MM-DD');
  if (from < CORPUS_FLOOR)
    throw new Error(`FROM_BEFORE_CORPUS_FLOOR ${CORPUS_FLOOR}`);
  if (until < from) throw new Error('UNTIL_BEFORE_FROM');
}

export async function harvest(options: HarvestOptions): Promise<HarvestResult> {
  validateWindow(options.from, options.until);
  const endpoint = options.endpoint ?? OAI_ENDPOINT;
  const log = options.log ?? (() => undefined);
  const byId = new Map<string, Candidate>();
  const rejected: Record<Rejection, number> = {
    deleted: 0,
    category: 0,
    license: 0,
    'created-out-of-window': 0,
    malformed: 0,
  };
  let records = 0;
  let pages = 0;
  // cs holds cs.LG, cs.CL and cs.CV; stat holds stat.ML. Cross-listed papers
  // appear in both sets and are de-duplicated by ID.
  for (const set of options.sets ?? ['cs', 'stat']) {
    const first = new URLSearchParams({
      verb: 'ListRecords',
      metadataPrefix: 'arXivRaw',
      set,
      from: options.from,
    });
    let url: string | null = `${endpoint}?${first}`;
    while (url) {
      if (++pages > MAX_PAGES) throw new Error('TOO_MANY_PAGES');
      const page = parseListRecords(
        (await options.get(url)).body.toString('utf8'),
      );
      records += page.records.length;
      for (const record of page.records) {
        const result = toCandidate(record, options);
        if (typeof result === 'string') rejected[result]++;
        else byId.set(result.id, result);
      }
      log(`set=${set} page=${pages} records=${records} kept=${byId.size}`);
      url = page.resumptionToken
        ? `${endpoint}?${new URLSearchParams({
            verb: 'ListRecords',
            resumptionToken: page.resumptionToken,
          })}`
        : null;
    }
  }
  const candidates = [...byId.values()].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  return { candidates, records, pages, rejected };
}

export async function writeJsonLines(path: string, rows: readonly unknown[]) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.partial`;
  await writeFile(
    temporary,
    rows.map((row) => `${JSON.stringify(row)}\n`).join(''),
  );
  await rename(temporary, path);
}

async function main() {
  const { values } = parseArgs({
    options: {
      from: { type: 'string', default: CORPUS_FLOOR },
      until: { type: 'string', default: new Date().toISOString().slice(0, 10) },
      out: { type: 'string', default: DEFAULT_CANDIDATES },
    },
  });
  const client = politeClient();
  const result = await harvest({
    from: values.from,
    until: values.until,
    get: (url) => client.get(url),
    log: (line) => console.error(line),
  });
  await writeJsonLines(resolve(values.out), result.candidates);
  console.log(
    JSON.stringify(
      {
        out: values.out,
        window: { from: values.from, until: values.until },
        pages: result.pages,
        records: result.records,
        candidates: result.candidates.length,
        rejected: result.rejected,
      },
      null,
      2,
    ),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
