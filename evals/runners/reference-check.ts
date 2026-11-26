import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import {
  additionsSchema,
  type Additions,
} from '../benchmarks/reference-check/additions/schema.js';
import {
  maskGoldSchema,
  heldOutMaskGoldAtFreezeSchema,
  maskModeSchema,
  type MaskGold,
} from '../benchmarks/reference-check/mask/schema.js';
import { bibliography } from '../benchmarks/reference-check/mask/select.js';
import {
  formatMaskReport,
  maskHumanSchema,
  maskPatchChecksSchema,
  scoreAdditions,
  type MaskPaperInput,
} from '../benchmarks/reference-check/score/additions.js';
import { locate, type Citation } from '../../src/references/latex/index.js';
import { readSources } from '../benchmarks/reference-check/inject/cli.js';
import { verifyFreeze } from '../benchmarks/reference-check/run/freeze.js';
import { systemsSchema } from '../benchmarks/reference-check/run/systems.js';
import {
  thresholdsSchema,
  writeThresholds,
} from '../benchmarks/reference-check/run/thresholds.js';
import {
  runLogSchema,
  type RunLog,
} from '../benchmarks/reference-check/run/log.js';
import {
  goldManifestSchema,
  paperIdSchema,
  splitSchema,
  systemVerdictsSchema,
  viewSchema,
  type GoldManifest,
  type SystemVerdicts,
} from '../benchmarks/reference-check/schema.js';
import { formatReport } from '../benchmarks/reference-check/score/report.js';
import {
  summarise,
  type Issue,
  type Report,
} from '../benchmarks/reference-check/score/summary.js';

// Reference Checker scorer (RC-20). Reads gold manifests and verdict files,
// validates every one, and scores them. Matching and metric rules are in
// evals/benchmarks/reference-check/score/README.md.
//
// Gold:  <gold>/<paperId>/gold/<view>.json      (view lower-case: v0, v2)
// Runs:  <runs>/<system>/<paperId>/<VIEW>/run-<n>.json
// Logs:  <runs>/<system>/<paperId>/<VIEW>/run-<n>.runlog.json

type View = GoldManifest['view'];
type Split = 'development' | 'validation' | 'held-out';

export const CORPUS_FILE = fileURLToPath(
  new URL('../benchmarks/reference-check/corpus.json', import.meta.url),
);

interface ProtocolOptions {
  registry?: string;
  thresholds?: string;
  freeze?: string;
  prompts?: string;
}

export interface ScoreOptions extends ProtocolOptions {
  goldDir: string;
  runsDir: string;
  view: View;
  /** Only papers of this corpus split are read. Omit to read every gold directory. */
  split?: Split;
  reference?: string;
  seed?: number;
  resamples?: number;
  corpusFile?: string;
  thresholdsOutput?: string;
}

const show = (path: string) =>
  relative(process.cwd(), path).replace(/\\/g, '/');

async function subdirectories(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

async function files(dir: string): Promise<string[]> {
  return (await readdir(dir, { withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
}

/** The split of every corpus paper. */
export async function corpusSplits(
  corpusFile = CORPUS_FILE,
): Promise<Map<string, Split>> {
  const corpus = JSON.parse(await readFile(corpusFile, 'utf8')) as {
    papers: { id: string; split: string }[];
  };
  return new Map(
    corpus.papers.map((paper) => [paper.id, splitSchema.parse(paper.split)]),
  );
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8')) as unknown;
}

const zodProblem = (error: {
  issues: { path: PropertyKey[]; message: string }[];
}) =>
  error.issues
    .slice(0, 3)
    .map(
      (issue) =>
        `${issue.path.map(String).join('.') || '(root)'}: ${issue.message}`,
    )
    .join('; ');

async function loadGold(
  options: ScoreOptions,
  splits: Map<string, Split> | null,
  issues: Issue[],
): Promise<GoldManifest[]> {
  const ids = splits
    ? [...splits]
        .filter(([, split]) => split === options.split)
        .map(([id]) => id)
        .sort()
    : (await subdirectories(options.goldDir)).filter(
        (name) => paperIdSchema.safeParse(name).success,
      );
  const golds: GoldManifest[] = [];
  for (const id of ids) {
    const path = join(
      options.goldDir,
      id,
      'gold',
      `${options.view.toLowerCase()}.json`,
    );
    let raw: unknown;
    try {
      raw = await readJson(path);
    } catch (error) {
      issues.push({
        file: show(path),
        problem: `gold file not readable (${(error as Error).message.split('\n')[0]}); paper skipped`,
      });
      continue;
    }
    const parsed = goldManifestSchema.safeParse(raw);
    if (!parsed.success) {
      issues.push({
        file: show(path),
        problem: `invalid gold manifest: ${zodProblem(parsed.error)}; skipped`,
      });
      continue;
    }
    if (parsed.data.paper.id !== id || parsed.data.view !== options.view) {
      issues.push({
        file: show(path),
        problem: 'gold paper ID or view does not match its path; skipped',
      });
      continue;
    }
    golds.push(parsed.data);
  }
  return golds;
}

async function loadCitations(
  options: ScoreOptions,
  golds: readonly GoldManifest[],
  issues: Issue[],
): Promise<Map<string, readonly Citation[]>> {
  const citations = new Map<string, readonly Citation[]>();
  for (const gold of golds) {
    if (!gold.items.some((item) => item.kind === 'E3')) continue;
    const id = gold.paper.id;
    const dir = join(options.goldDir, id, gold.view.toLowerCase());
    let problem: string;
    try {
      const result = locate(await readSources(dir));
      if (result.ok) {
        citations.set(id, result.project.citations);
        continue;
      }
      problem = result.error.code;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (!code) throw error;
      problem = code;
    }
    issues.push({
      file: show(dir),
      problem: `citation locations unavailable (${problem}); matching exact gold key positions only`,
    });
  }
  return citations;
}

async function loadRuns(
  options: ScoreOptions,
  golds: ReadonlyMap<string, GoldManifest>,
  splits: Map<string, Split> | null,
  issues: Issue[],
) {
  const runs: SystemVerdicts[] = [];
  const runLogs: RunLog[] = [];
  for (const system of await subdirectories(options.runsDir))
    for (const paper of await subdirectories(join(options.runsDir, system))) {
      const views = await subdirectories(join(options.runsDir, system, paper));
      if (!views.includes(options.view)) continue; // other views are not requested
      const dir = join(options.runsDir, system, paper, options.view);
      if (splits && splits.get(paper) !== options.split) {
        issues.push({
          file: show(dir),
          problem: `paper is not in the ${options.split} split; skipped`,
        });
        continue;
      }
      const gold = golds.get(paper);
      if (!gold) {
        issues.push({
          file: show(dir),
          problem: `no gold manifest for ${paper} ${options.view}; skipped`,
        });
        continue;
      }
      const names = await files(dir);
      const byRun = new Map<number, SystemVerdicts>();
      for (const name of names) {
        if (/^run-[1-9][0-9]*\.runlog\.json$/.test(name)) continue;
        const path = join(dir, name);
        const match = /^run-([1-9][0-9]*)\.json$/.exec(name);
        if (!match) {
          issues.push({
            file: show(path),
            problem: 'not named run-<n>.json; skipped',
          });
          continue;
        }
        let raw: unknown;
        try {
          raw = await readJson(path);
        } catch (error) {
          issues.push({
            file: show(path),
            problem: `not readable JSON (${(error as Error).message.split('\n')[0]}); skipped`,
          });
          continue;
        }
        const parsed = systemVerdictsSchema.safeParse(raw);
        if (!parsed.success) {
          issues.push({
            file: show(path),
            problem: `invalid verdicts: ${zodProblem(parsed.error)}; skipped`,
          });
          continue;
        }
        const run = parsed.data;
        if (
          run.system.name !== system ||
          run.paper.id !== paper ||
          run.view !== options.view ||
          run.run !== Number(match[1])
        ) {
          issues.push({
            file: show(path),
            problem:
              'system, paper, view or run does not match the path; skipped',
          });
          continue;
        }
        if (run.paper.version !== gold.paper.version) {
          issues.push({
            file: show(path),
            problem: `paper version ${run.paper.version} does not match gold version ${gold.paper.version}; skipped`,
          });
          continue;
        }
        runs.push(run);
        byRun.set(run.run, run);
      }
      for (const name of names) {
        const match = /^run-([1-9][0-9]*)\.runlog\.json$/.exec(name);
        if (!match) continue;
        const path = join(dir, name);
        try {
          const parsed = runLogSchema.safeParse(await readJson(path));
          if (!parsed.success) {
            issues.push({
              file: show(path),
              problem: `invalid run log: ${zodProblem(parsed.error)}; telemetry unknown`,
            });
            continue;
          }
          const log = parsed.data;
          const verdict = byRun.get(log.run);
          if (
            log.system.name !== system ||
            log.paper.id !== paper ||
            log.paper.version !== gold.paper.version ||
            log.run !== Number(match[1]) ||
            (verdict && log.system.version !== verdict.system.version)
          ) {
            issues.push({
              file: show(path),
              problem:
                'run log identity does not match the path or verdict; telemetry unknown',
            });
            continue;
          }
          runLogs.push(log);
        } catch (error) {
          issues.push({
            file: show(path),
            problem: `run log not readable JSON (${(error as Error).message.split('\n')[0]}); telemetry unknown`,
          });
        }
      }
    }
  return { runs, runLogs };
}

export async function scoreReferenceCheck(
  options: ScoreOptions,
): Promise<Report> {
  if (options.split === 'held-out' && options.thresholdsOutput)
    throw new Error('THRESHOLD_SELECTION_HELD_OUT');
  const protocol = await evaluationProtocol(options);
  const issues: Issue[] = [];
  const splits = options.split ? await corpusSplits(options.corpusFile) : null;
  const golds = await loadGold(options, splits, issues);
  const citationsByPaper = await loadCitations(options, golds, issues);
  const { runs, runLogs } = await loadRuns(
    options,
    new Map(golds.map((gold) => [gold.paper.id, gold])),
    splits,
    issues,
  );
  if (protocol.sha256)
    requireFrozenSystems(protocol.registry, [...runs, ...runLogs]);
  return summarise({
    view: options.view,
    split: options.split ?? null,
    golds,
    citationsByPaper,
    runs,
    runLogs,
    reference: options.reference ?? null,
    scoreTypes: new Map(
      protocol.registry.map(({ name, scoreType }) => [name, scoreType]),
    ),
    ...(protocol.thresholds ? { thresholds: protocol.thresholds } : {}),
    ...(protocol.sha256 ? { freezeHash: protocol.sha256 } : {}),
    ...(options.thresholdsOutput ? { selectThresholds: true } : {}),
    ...(options.seed !== undefined ? { seed: options.seed } : {}),
    ...(options.resamples !== undefined
      ? { resamples: options.resamples }
      : {}),
    issues,
  });
}

async function evaluationProtocol(
  options: ProtocolOptions & { runsDir: string; split?: Split },
) {
  const registry = options.registry ?? join(options.runsDir, 'systems.json');
  if (options.split === 'held-out' && !options.freeze)
    throw new Error('FREEZE_REQUIRED');
  const prompts = options.prompts
    ? z.record(z.string(), z.string()).parse(await readJson(options.prompts))
    : undefined;
  if (options.split === 'held-out' || options.freeze)
    return verifyFreeze(options.freeze, {
      registry,
      ...(options.thresholds ? { thresholds: options.thresholds } : {}),
      ...(prompts ? { prompts } : {}),
    });
  const specs = await readJson(registry).catch((error: unknown) => {
    if (!options.registry && (error as NodeJS.ErrnoException).code === 'ENOENT')
      return [];
    throw error;
  });
  return {
    registry: systemsSchema.parse(specs),
    thresholds: options.thresholds
      ? thresholdsSchema.parse(await readJson(options.thresholds))
      : undefined,
    sha256: undefined,
  };
}

function requireFrozenSystems(
  registry: ReturnType<typeof systemsSchema.parse>,
  runs: readonly { system: { name: string; version: string } }[],
) {
  const allowed = new Map(registry.map(({ name, version }) => [name, version]));
  if (runs.some(({ system }) => allowed.get(system.name) !== system.version))
    throw new Error('FREEZE_MISMATCH');
}

const usage =
  'Usage: tsx evals/runners/reference-check.ts --gold <dir> --runs <dir> [--view V2] [--split development] [--reference <system>] [--seed <n>] [--json out.json]\n' +
  'Mask: add --track mask [--view silent|control] [--paper <id>] [--systems <name,...>] [--human <json>] [--patch-checks <json>]';

function readOptions(args: readonly string[], trackFlags: readonly string[]) {
  const values = new Map<string, string>();
  const known = [
    '--gold',
    '--runs',
    '--view',
    '--split',
    '--seed',
    '--json',
    '--registry',
    '--thresholds',
    '--freeze',
    '--prompts',
    ...trackFlags,
  ];
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i]!,
      value = args[i + 1];
    if (
      !known.includes(flag) ||
      value === undefined ||
      value.startsWith('--') ||
      values.has(flag)
    )
      throw new Error(usage);
    values.set(flag, value);
  }
  const gold = values.get('--gold'),
    runs = values.get('--runs');
  if (!gold || !runs) throw new Error(usage);
  const seed = values.get('--seed');
  if (seed !== undefined && !/^[0-9]+$/.test(seed)) throw new Error(usage);
  return {
    values,
    goldDir: resolve(gold),
    runsDir: resolve(runs),
    ...(seed !== undefined ? { seed: Number(seed) } : {}),
    ...(values.has('--json') ? { json: resolve(values.get('--json')!) } : {}),
    ...(Object.fromEntries(
      ['registry', 'thresholds', 'freeze', 'prompts'].flatMap((name) => {
        const path = values.get('--' + name);
        return path ? [[name, resolve(path)]] : [];
      }),
    ) as ProtocolOptions),
  };
}

export function parseArgs(
  args: readonly string[],
): ScoreOptions & { json?: string } {
  const { values, ...paths } = readOptions(args, [
    '--reference',
    '--thresholds-out',
  ]);
  return {
    ...paths,
    view: viewSchema.parse(values.get('--view') ?? 'V2'),
    split: splitSchema.parse(values.get('--split') ?? 'development'),
    ...(values.has('--thresholds-out')
      ? { thresholdsOutput: resolve(values.get('--thresholds-out')!) }
      : {}),
    ...(values.has('--reference')
      ? { reference: values.get('--reference')! }
      : {}),
  };
}

export function parseMaskArgs(args: readonly string[]) {
  const { values, ...paths } = readOptions(args, [
    '--track',
    '--paper',
    '--systems',
    '--human',
    '--patch-checks',
    '--reference',
  ]);
  if (values.get('--track') !== 'mask') throw new Error(usage);
  const split = splitSchema.parse(values.get('--split') ?? 'development');
  const systems = values.get('--systems')?.split(',');
  for (const name of systems ?? [])
    systemVerdictsSchema.shape.system.shape.name.parse(name);
  return {
    ...paths,
    split,
    systems,
    mode: maskModeSchema.parse(values.get('--view') ?? 'silent'),
    reference: values.get('--reference') ?? null,
    paper: paperIdSchema.optional().parse(values.get('--paper')),
    human: values.get('--human'),
    patchChecks: values.get('--patch-checks'),
  };
}

export async function scoreReferenceCheckMask(
  options: ReturnType<typeof parseMaskArgs>,
) {
  const protocol = await evaluationProtocol(options);
  const issues: string[] = [];
  const splits = await corpusSplits();
  if (options.paper && splits.get(options.paper) !== options.split)
    throw new Error('MASK_PAPER_SPLIT_MISMATCH');
  const ids = [...splits]
    .filter(
      ([id, split]) =>
        split === options.split && (!options.paper || id === options.paper),
    )
    .map(([id]) => id);
  const papers = new Map<string, MaskPaperInput>();
  for (const id of ids) {
    const dir = join(options.goldDir, id);
    const path = join(dir, 'gold', 'mask-' + options.mode + '.json');
    let gold: MaskGold;
    try {
      gold = (
        options.split === 'held-out'
          ? heldOutMaskGoldAtFreezeSchema
          : maskGoldSchema
      ).parse(await readJson(path));
      if (gold.paper.id !== id || gold.mode !== options.mode)
        throw new Error('MASK_GOLD_PATH_MISMATCH');
    } catch {
      issues.push(show(path) + ': invalid or missing mask gold');
      continue;
    }
    let sources: Readonly<Record<string, string>> = {};
    let references: number | null = null;
    try {
      sources = await readSources(join(dir, options.mode));
      const result = locate(sources);
      if (!result.ok) throw new Error(result.error.code);
      references = bibliography(result.project).size;
    } catch {
      issues.push(show(dir) + ': reference count unavailable');
    }
    papers.set(id, { gold, sources, references });
  }
  const runs: Additions[] = [];
  const logs: RunLog[] = [];
  const discovered = new Set(options.systems ?? []);
  for (const system of options.systems ??
    (await subdirectories(options.runsDir))) {
    for (const [id, { gold }] of papers) {
      const parent = join(options.runsDir, system, id);
      if (!(await subdirectories(parent)).includes(options.mode)) continue;
      const dir = join(parent, options.mode);
      discovered.add(system);
      for (const filename of await files(dir)) {
        const match = /^run-([1-9][0-9]*)(\.runlog)?\.json$/.exec(filename);
        if (!match) continue;
        const path = join(dir, filename);
        const run = Number(match[1]);
        try {
          const raw = await readJson(path);
          const output = match[2]
            ? runLogSchema.parse(raw)
            : additionsSchema.parse(raw);
          if (
            output.system.name !== system ||
            output.paper.id !== id ||
            output.paper.version !== gold.paper.version ||
            output.run !== run ||
            ('mode' in output && output.mode !== options.mode)
          )
            throw new Error('MASK_RUN_PATH_MISMATCH');
          if ('mode' in output) runs.push(output);
          else logs.push(output);
        } catch {
          issues.push(show(path) + ': invalid mask output or run log');
        }
      }
    }
  }
  const human = options.human
    ? maskHumanSchema.parse(await readJson(options.human))
    : [];
  const patchChecks = options.patchChecks
    ? maskPatchChecksSchema.parse(await readJson(options.patchChecks))
    : [];
  if (protocol.sha256)
    requireFrozenSystems(protocol.registry, [...runs, ...logs]);
  return scoreAdditions({
    papers: [...papers.values()],
    mode: options.mode,
    split: options.split,
    reference: options.reference,
    ...(protocol.sha256 ? { freezeHash: protocol.sha256 } : {}),
    systems: [...discovered],
    runs,
    logs,
    issues,
    human,
    patchChecks,
    ...(options.seed === undefined ? {} : { seed: options.seed }),
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const args = process.argv.slice(2);
  if (args.includes('--track')) {
    const options = parseMaskArgs(args);
    const report = await scoreReferenceCheckMask(options);
    process.stdout.write(formatMaskReport(report));
    if (options.json)
      await writeFile(options.json, JSON.stringify(report, null, 2) + '\n');
  } else {
    const options = parseArgs(args);
    const report = await scoreReferenceCheck(options);
    if (options.thresholdsOutput && report.thresholds)
      await writeThresholds(options.thresholdsOutput, report.thresholds);
    process.stdout.write(formatReport(report));
    if (options.json)
      await writeFile(options.json, JSON.stringify(report, null, 2) + '\n');
  }
}
