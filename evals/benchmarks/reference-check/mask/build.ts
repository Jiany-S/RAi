import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { locate } from '../../../../src/references/latex/index.js';
import type { BuildPaper, LoadedPaper, Split } from '../build.js';
import { denyListSchema } from '../run/leak-guard.js';
import { maskPaper, type MaskResult } from './index.js';
import { createMaskMetadata } from './metadata.js';
import {
  eligibleCandidates,
  type Candidate,
  type Eligibility,
} from './select.js';

export function assertMaskSplit(
  split: Split,
): asserts split is Exclude<Split, 'held-out'> {
  if (split === 'held-out') throw new Error('HELD_OUT_MASK_NOT_BEFORE_FREEZE');
}

type Successful = Extract<MaskResult, { ok: true }>;
type Pair = {
  id: string;
  seed: number;
  silent: Successful;
  control: Successful;
};
type Refused = { id: string; code: string };
const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
type Lock = {
  seed: number;
  eligibility: Eligibility;
  targets: number;
  refusals?: Refused[];
  papers: Record<string, { seed: number; files: Record<string, string> }>;
};

function artifacts(pair: Pair): Map<string, string> {
  return new Map([
    ...Object.entries(pair.silent.files).map(
      ([file, text]) => [`silent/${file}`, text] as const,
    ),
    ...Object.entries(pair.control.files).map(
      ([file, text]) => [`control/${file}`, text] as const,
    ),
    ['gold/mask-silent.json', json(pair.silent.gold)],
    ['gold/mask-control.json', json(pair.control.gold)],
    ['gold/deny.json', json(pair.silent.deny)],
    [
      'gold/report.json',
      json({
        eligibility: pair.silent.report.eligibility,
        targets: pair.silent.report.requested,
        eligible: pair.silent.report.eligible,
        selected: pair.silent.gold.targets.length,
        unrelocated: pair.silent.report.unrelocated,
        popularityUnavailable: pair.silent.report.popularityUnavailable,
      }),
    ],
  ]);
}

export async function assertAnnotationWritable(path: string) {
  const sheet = await readFile(path, 'utf8').catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return '';
  });
  for (const line of sheet.split('\n')) {
    if (!line.startsWith('| ')) continue;
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((value) => value.trim());
    if (!/^m\d+$/.test(cells[1] ?? '')) continue;
    if (cells.slice(-4).some(Boolean))
      throw new Error('MASK_ADJUDICATION_HAS_ANSWERS');
  }
}

const cell = (value: string) =>
  value
    .trim()
    .replaceAll('|', '&#124;')
    .replaceAll('\r\n', '<br>')
    .replaceAll('\n', '<br>')
    .replaceAll('\r', '<br>');
function annotationSheet(pairs: readonly Pair[]) {
  return [
    '# Mask adjudication',
    '',
    'Status options are genuine-gap, support-remains and ambiguous. Mark the original citation questionable with yes or no.',
    '',
    '| Paper | Target | Masked paragraph | Removed work | Remaining citations | Jad status | Jad original questionable | Amir status | Amir original questionable |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...pairs.flatMap(({ id, silent }) =>
      silent.report.rows.map(
        (row) =>
          `| ${[id, row.id, cell(row.paragraph), cell(row.title), cell(row.remainingTitles.join(' / ')), '', '', '', ''].join(' | ')} |`,
      ),
    ),
    '',
  ].join('\n');
}

interface Options {
  split: Split;
  out: string;
  cacheDirectory: string;
  offline: boolean;
  check: boolean;
  targets?: number;
  eligibility?: Eligibility;
  survey: boolean;
  load(paper: BuildPaper): Promise<LoadedPaper>;
  paperSeed(seed: number, id: string): number;
  lock(path: string, split: Split, built: Lock): Promise<void>;
}

function choosePolicy(rows: readonly Record<Eligibility, number>[]) {
  if (rows.filter(({ sentence }) => sentence < 2).length > 3)
    throw new Error('MASK_SENTENCE_ELIGIBILITY_BELOW_FLOOR');
  const eligibility: Eligibility =
    rows.filter(({ strict }) => strict >= 4).length >= 8
      ? 'strict'
      : 'sentence';
  return {
    eligibility,
    targets: rows.filter((row) => row[eligibility] < 5).length > 2 ? 4 : 5,
  };
}

function distributions(targets: Successful['gold']['targets']) {
  const intent: Record<string, number> = {};
  const popularity: Record<string, number> = {};
  const otherCitesInSentence: Record<number, number> = {};
  for (const target of targets) {
    intent[target.intent] = (intent[target.intent] ?? 0) + 1;
    popularity[target.popularity] = (popularity[target.popularity] ?? 0) + 1;
    const count = target.precheck.otherCitesInSentence;
    otherCitesInSentence[count] = (otherCitesInSentence[count] ?? 0) + 1;
  }
  return { intent, popularity, otherCitesInSentence };
}

export async function runMaskBuild(
  corpus: { seed: number; papers: readonly BuildPaper[] },
  options: Options,
) {
  assertMaskSplit(options.split);
  const sheet = join(options.out, `mask-adjudication-${options.split}.md`);
  if (!options.check && !options.survey) await assertAnnotationWritable(sheet);
  const papers = corpus.papers
    .filter((paper) => paper.split === options.split)
    .sort((a, b) => a.id.localeCompare(b.id));
  const refused: Refused[] = [];
  const prepared: {
    paper: BuildPaper;
    loaded: LoadedPaper;
    strict: Candidate[];
    sentence: Candidate[];
  }[] = [];
  for (const paper of papers) {
    let loaded: LoadedPaper;
    try {
      loaded = await options.load(paper);
    } catch {
      refused.push({ id: paper.id, code: 'MASK_SOURCE_UNAVAILABLE' });
      continue;
    }
    const project = locate(
      loaded.sources,
      loaded.root ? { root: loaded.root } : {},
    );
    if (!project.ok) {
      refused.push({ id: paper.id, code: `LOCATE_${project.error.code}` });
      continue;
    }
    const sentence = eligibleCandidates(project.project, 'sentence');
    const strict = sentence.filter(({ occurrences }) =>
      occurrences.every(({ othersInSentence }) => othersInSentence === 0),
    );
    prepared.push({ paper, loaded, strict, sentence });
  }
  const counts = papers.map(({ id }) => {
    const row = prepared.find(({ paper }) => paper.id === id);
    return {
      id,
      strict: row?.strict.length ?? 0,
      sentence: row?.sentence.length ?? 0,
    };
  });
  let eligibility = options.eligibility;
  let targets = options.targets;
  if (options.split === 'development') {
    console.log('paper | strict eligible | sentence eligible');
    for (const row of counts)
      console.log(`${row.id} | ${row.strict} | ${row.sentence}`);
    const policy = choosePolicy(counts);
    eligibility ??= policy.eligibility;
    targets ??=
      eligibility === policy.eligibility
        ? policy.targets
        : counts.filter((row) => row[eligibility!] < 5).length > 2
          ? 4
          : 5;
  }
  if (!eligibility || !targets)
    throw new Error('MASK_DEVELOPMENT_POLICY_REQUIRED');
  const selectedEligibility = eligibility;
  console.log(`Mask policy: eligibility=${eligibility}; targets=${targets}`);
  if (options.survey) return true;
  const metadata = createMaskMetadata(
    options.cacheDirectory,
    options.offline || options.check,
  );
  async function buildWithLimit(targets: number) {
    const results: Pair[] = [];
    const failures: Refused[] = [];
    for (const row of prepared) {
      const { paper, loaded } = row;
      const identity = { id: paper.id, version: paper.version };
      const seed = options.paperSeed(corpus.seed, paper.id);
      const common = {
        paper: identity,
        seed,
        targets,
        eligibility: selectedEligibility,
        ...(loaded.root ? { root: loaded.root } : {}),
      };
      const control = maskPaper(loaded.sources, { ...common, mode: 'control' });
      if (!control.ok) {
        failures.push({ id: paper.id, code: control.error.code });
        continue;
      }
      const popularity = await metadata.popularity(row[selectedEligibility]);
      const silent = maskPaper(loaded.sources, {
        ...common,
        mode: 'silent',
        popularity,
      });
      if (!silent.ok) {
        failures.push({ id: paper.id, code: silent.error.code });
        continue;
      }
      silent.deny = denyListSchema.parse(
        await metadata.identifiers(silent.deny),
      );
      results.push({ id: paper.id, seed, silent, control });
    }
    return { results, failures };
  }
  let built = await buildWithLimit(targets);
  if (
    options.split === 'development' &&
    targets === 5 &&
    built.results.filter(({ silent }) => silent.gold.targets.length < 5)
      .length > 2
  ) {
    targets = 4;
    console.log(
      'More than two development papers fell below five targets; rebuilding at four.',
    );
    built = await buildWithLimit(targets);
  }
  const { results } = built;
  refused.push(...built.failures);
  console.log(
    `Final mask policy: eligibility=${eligibility}; targets=${targets}`,
  );
  const belowFive = results.filter(
    ({ silent }) => silent.gold.targets.length < 5,
  ).length;
  console.log('paper | targets | eligible | unrelocated | distributions');
  for (const { id, silent } of results) {
    console.log(
      `${id} | ${silent.gold.targets.length} | ${silent.report.eligible} | ${silent.report.unrelocated} | ${JSON.stringify(distributions(silent.gold.targets))}`,
    );
  }
  for (const { id, code } of refused) console.error(`${id}: ${code}`);
  console.log(
    `${results.length} of ${papers.length} ${options.split} papers built; ${belowFive} built papers below 5 targets`,
  );
  console.log(`Metadata: ${JSON.stringify(metadata.report())}`);
  const allTargets = results.flatMap(({ silent }) => silent.gold.targets);
  const short = results.filter(
    ({ silent }) => silent.gold.targets.length < targets,
  ).length;
  console.log(
    `Totals: ${JSON.stringify({ targets: allTargets.length, belowRequested: short, ...distributions(allTargets) })}`,
  );
  if (results.every(({ silent }) => silent.report.popularityUnavailable))
    console.log('Popularity unavailable; targets use unknown.');
  if (!options.check) {
    await assertAnnotationWritable(sheet);
    await mkdir(options.out, { recursive: true });
    for (const pair of results) {
      const directory = join(options.out, pair.id);
      const existing = await readdir(directory).catch((error: unknown) => {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        return [];
      });
      if (
        existing.some((name) => !['silent', 'control', 'gold'].includes(name))
      )
        throw new Error('OUTPUT_NOT_A_MASK_BUILD');
      await rm(directory, { recursive: true, force: true });
      for (const [name, text] of artifacts(pair)) {
        const path = join(directory, name);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, text);
      }
    }
    await assertAnnotationWritable(sheet);
    await writeFile(sheet, annotationSheet(results));
  }
  const lock: Lock = {
    seed: corpus.seed,
    eligibility,
    targets,
    ...(refused.length ? { refusals: refused } : {}),
    papers: Object.fromEntries(
      results.map((pair) => [
        pair.id,
        {
          seed: pair.seed,
          files: Object.fromEntries(
            [...artifacts(pair)].map(([file, value]) => [
              file,
              createHash('sha256').update(value).digest('hex'),
            ]),
          ),
        },
      ]),
    ),
  };
  await options.lock(
    join(options.out, 'benchmark.lock.json'),
    options.split,
    lock,
  );
  return refused.length === 0;
}
