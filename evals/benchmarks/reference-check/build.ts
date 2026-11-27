// Benchmark builder (RC-06): inject then blind every paper of one split.
//   pnpm exec tsx evals/benchmarks/reference-check/build.ts --split development
// Reads sources from .tools/reference-check/sources/<id>/ and writes to
// .tools/reference-check/benchmark/<id>/:
//   v0/    injected sources, original keys      (what a system is given)
//   v2/    injected and blinded sources         (what a system is given)
//   gold/  manifests, key map and reports       (never given to a system)
// A successful build records file hashes in --out/benchmark.lock.json.
// Add --check to compare a fresh build against that split's lock without writing.
// Only papers of the requested split are opened.
import { createHash } from 'node:crypto';
import {
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { z } from 'zod';
import {
  CITATION_MARKER,
  locate,
  replaceKey,
} from '../../../src/references/latex/index.js';
import { parse, renameKey } from '../../../src/references/bibtex/index.js';
import { blindPaper, type BlindReport } from './blind/index.js';
import { corpusSchema } from './corpus/sample.js';
import {
  assertSameErrors,
  buildControls,
  transferSpotCheck,
  type ControlsReport,
} from './controls/index.js';
import { poolFrom, readSources } from './inject/cli.js';
import { fabricationEvidence, literalField } from './inject/fabricate.js';
import {
  ERROR_FAMILIES,
  injectPaper,
  poolNames,
  type DEFAULT_LIMITS,
  type InjectReport,
  type InjectOptions,
} from './inject/index.js';
import { createRng } from './inject/rng.js';
import { assertMaskSplit, runMaskBuild } from './mask/build.js';
import {
  goldManifestSchema,
  type GoldItem,
  type GoldManifest,
} from './schema.js';

export type Split = 'development' | 'validation' | 'held-out';
export interface BuildPaper {
  id: string;
  version: number;
  split: Split;
}
export interface LoadedPaper {
  sources: Record<string, string>;
  /** Top-level TeX file, when the source package names one. */
  root?: string;
}
export interface BuiltPaper {
  ok: true;
  id: string;
  seed: number;
  v0: { files: Record<string, string>; manifest: GoldManifest };
  v2: { files: Record<string, string>; manifest: GoldManifest };
  keymap: Record<string, string>;
  reports: { inject: InjectReport; blind: BlindReport };
  controls?: ControlsReport;
}
export interface FailedPaper {
  ok: false;
  id: string;
  stage: 'load' | 'inject' | 'blind';
  code: string;
  message: string;
}
export type BuildResult = BuiltPaper | FailedPaper;

/** Per-paper seed: fixed by the corpus seed and the paper ID. */
export const paperSeed = (corpusSeed: number, id: string) =>
  createHash('sha256')
    .update(`reference-check-build@1:${corpusSeed}:${id}`)
    .digest()
    .readUInt32BE(0);

export interface BuildOptions {
  split: Split;
  load: (paper: BuildPaper) => Promise<LoadedPaper>;
  /** Fabricated titles found to exist, by paper ID. */
  bannedTitles?: Readonly<Record<string, readonly string[]>>;
  injectLimits?: Partial<typeof DEFAULT_LIMITS>;
  realistic?: boolean;
  templateFirst?: ReadonlyMap<
    string,
    NonNullable<InjectOptions['templateFirst']>
  >;
  fabricationSnapshots?: readonly unknown[];
  fluentContent?: boolean;
  e1Donor?: (paper: string, visibleKey: string, donorKey: string) => void;
}

export function renameFabricatedV0(
  files: Record<string, string>,
  manifest: GoldManifest,
  keymap: Record<string, string>,
  names: Readonly<Record<string, string>>,
  root?: string,
  allowWidthChange = false,
) {
  let project = locate(files, root ? { root } : {});
  const renamedEntries = new Map<string, string>();
  for (const [key, name] of Object.entries(names)) {
    if (!project.ok) throw new Error('E1_RENAME_LOCATE_FAILED');
    if (key.length !== name.length && !allowWidthChange)
      throw new Error('E1_RENAME_WIDTH_CHANGED');
    const cite = project.project.citations.find(
      (citation) => citation.key === key,
    );
    if (!cite) throw new Error('E1_RENAME_CITATION_MISSING');
    if (
      key.length !== name.length &&
      project.project.citations.some(
        (other) =>
          other.file === cite.file &&
          other.keyLocation.line === cite.keyLocation.line &&
          other.keySpan.start > cite.keySpan.start,
      )
    )
      throw new Error('E1_RENAME_WIDTH_MOVES_CITATION');
    const edited = replaceKey(project.project, cite, name);
    if (!edited.ok) throw new Error('E1_RENAME_CITATION_FAILED');
    const sources = { ...edited.project.sources };
    for (const file of edited.project.bibliographies) {
      const document = parse(sources[file]!);
      if (!document.ok) throw new Error('E1_RENAME_BIBLIOGRAPHY_FAILED');
      if (!document.document.entries.some((entry) => entry.key === key))
        continue;
      const next = renameKey(document.document, key, name);
      if (!next.ok) throw new Error('E1_RENAME_ENTRY_FAILED');
      const entry = next.document.entries.find((entry) => entry.key === name)!;
      sources[file] = next.document.source;
      renamedEntries.set(
        key,
        next.document.source.slice(entry.span.start, entry.span.end),
      );
      break;
    }
    if (!renamedEntries.has(key)) throw new Error('E1_RENAME_ENTRY_MISSING');
    project = locate(sources, { root: edited.project.root });
  }
  if (!project.ok) throw new Error('E1_RENAME_LOCATE_FAILED');
  const items = manifest.items.map((item) =>
    item.kind === 'E1' && names[item.citeKey]
      ? {
          ...item,
          citeKey: names[item.citeKey]!,
          injected: renamedEntries.get(item.citeKey)!,
        }
      : item,
  );
  return {
    v0: {
      files: { ...project.project.sources },
      manifest: goldManifestSchema.parse({ ...manifest, items }),
    },
    keymap: Object.fromEntries(
      Object.entries(keymap).map(([key, value]) => [names[key] ?? key, value]),
    ),
  };
}

/** Move only fabricated records. V0 keeps the stored E2 locations stable. */
export function positionFabricatedEntries(
  view: BuiltPaper['v0'],
  seed: number,
  blinded: boolean,
): BuiltPaper['v0'] {
  const files = { ...view.files };
  const items = [...view.manifest.items];
  const fabricated = new Set(
    items.filter(({ kind }) => kind === 'E1').map(({ citeKey }) => citeKey),
  );
  for (const [file, original] of Object.entries(files)) {
    if (!/\.bib$/i.test(file)) continue;
    const document = parse(original);
    if (!document.ok) throw new Error('E1_REORDER_PARSE_FAILED');
    const entries = document.document.entries;
    const moved = entries.filter(({ key }) => fabricated.has(key));
    const retained = entries.filter(({ key }) => !fabricated.has(key));
    if (!moved.length || !retained.length) continue;
    const parts = [
      (entry: (typeof entries)[number]) => entry.key,
      (entry: (typeof entries)[number]) =>
        literalField(entry, 'author')
          .split(/\s+and\s+/i)[0]!
          .split(/\s*,\s*/)[0]!,
      (entry: (typeof entries)[number]) => literalField(entry, 'year'),
    ];
    const order = blinded
      ? undefined
      : parts.find(
          (get) =>
            retained.every(
              (entry, i) =>
                get(entry) &&
                (!i ||
                  get(retained[i - 1]!).localeCompare(get(entry), 'en', {
                    sensitivity: 'base',
                  }) <= 0),
            ) && new Set(retained.map(get)).size > 1,
        );
    const fixed = new Set(
      items
        .filter(
          (item) => item.kind.startsWith('E2-') && item.location.file === file,
        )
        .map(({ citeKey }) => citeKey),
    );
    const lastFixed = blinded
      ? -1
      : retained.findLastIndex(({ key }) => fixed.has(key));
    const stream = createRng(
      seed,
      'EV05R4:position:' + (blinded ? 'v2:' : 'v0:') + file,
    );
    const insertions = new Map<number, string[]>();
    for (const entry of moved) {
      const sorted =
        order &&
        retained.findIndex(
          (other) =>
            order(other).localeCompare(order(entry), 'en', {
              sensitivity: 'base',
            }) > 0,
        );
      const index =
        sorted === undefined
          ? stream.between(lastFixed + 1, retained.length)
          : Math.max(lastFixed + 1, sorted < 0 ? retained.length : sorted);
      const boundary = retained[index]?.span.start ?? retained.at(-1)!.span.end;
      const blocks = insertions.get(boundary) ?? [];
      blocks.push(original.slice(entry.span.start, entry.span.end));
      if (order)
        blocks.sort((left, right) => {
          const a = parse(left);
          const b = parse(right);
          return a.ok && b.ok
            ? order(a.document.entries[0]!).localeCompare(
                order(b.document.entries[0]!),
                'en',
                { sensitivity: 'base' },
              )
            : 0;
        });
      insertions.set(boundary, blocks);
    }
    const newline = original.includes('\r\n') ? '\r\n' : '\n';
    const edits = [
      ...moved.map(({ span }) => ({ ...span, text: '' })),
      ...[...insertions].map(([start, blocks]) => ({
        start,
        end: start,
        text:
          start === retained.at(-1)!.span.end
            ? newline.repeat(2) + blocks.join(newline.repeat(2))
            : blocks.join(newline.repeat(2)) + newline.repeat(2),
      })),
    ].sort((a, b) => b.start - a.start || b.end - a.end);
    let source = original;
    for (const { start, end, text } of edits)
      source = source.slice(0, start) + text + source.slice(end);
    files[file] = source;
    const updated = parse(source);
    if (!updated.ok) throw new Error('E1_REORDER_OUTPUT_FAILED');
    const offsets = new Map(
      updated.document.entries.map(({ key, span }) => [key, span.start]),
    );
    for (const [index, item] of items.entries()) {
      if (item.location.file !== file) continue;
      const at = offsets.get(item.citeKey);
      if (at === undefined) continue;
      const lines = source.slice(0, at).split('\n');
      items[index] = {
        ...item,
        location: {
          file,
          line: lines.length,
          column: lines.at(-1)!.length + 1,
        },
      };
    }
  }
  return {
    files,
    manifest: goldManifestSchema.parse({ ...view.manifest, items }),
  };
}

/**
 * Build every paper of one split. A paper that fails is reported and does
 * not stop the others. E4 entries come from other papers of the same split,
 * so two splits never share an entry by construction.
 */
export async function buildSplit(
  corpus: { seed: number; papers: readonly BuildPaper[] },
  options: BuildOptions,
): Promise<BuildResult[]> {
  const papers = corpus.papers
    .filter((paper) => paper.split === options.split)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const loaded = new Map<string, LoadedPaper>();
  const results = new Map<string, BuildResult>();
  for (const paper of papers) {
    try {
      loaded.set(paper.id, await options.load(paper));
    } catch (error) {
      results.set(paper.id, {
        ok: false,
        id: paper.id,
        stage: 'load',
        code: 'LOAD_FAILED',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  const freshContent =
    options.fabricationSnapshots &&
    fabricationEvidence(
      [...loaded].flatMap(([id, { sources }]) =>
        poolFrom(id, sources).flatMap(({ source }) => {
          const entry = parse(source);
          return entry.ok ? [...entry.document.entries] : [];
        }),
      ),
      options.fabricationSnapshots,
    );
  for (const paper of papers) {
    const own = loaded.get(paper.id);
    if (!own) continue;
    const seed = paperSeed(corpus.seed, paper.id);
    const pool = papers
      .filter((other) => other.id !== paper.id && loaded.has(other.id))
      .flatMap((other) => poolFrom(other.id, loaded.get(other.id)!.sources));
    const templateFirst = options.templateFirst?.get(paper.id);
    const injected = injectPaper(own.sources, {
      paper: { id: paper.id, version: paper.version },
      seed,
      pool,
      ...(own.root ? { root: own.root } : {}),
      ...(options.bannedTitles?.[paper.id]
        ? { bannedTitles: options.bannedTitles[paper.id]! }
        : {}),
      ...(options.injectLimits ? { limits: options.injectLimits } : {}),
      realistic: options.realistic ?? false,
      ...(templateFirst ? { templateFirst } : {}),
      ...(freshContent ? { freshContent } : {}),
      ...(options.e1Donor
        ? {
            e1Donor: (key: string, donor: string) =>
              options.e1Donor!(paper.id, key, donor),
          }
        : {}),
      ...(options.fluentContent ? { fluentContent: true } : {}),
    });
    if (!injected.ok) {
      results.set(paper.id, {
        ok: false,
        id: paper.id,
        stage: 'inject',
        ...injected.error,
      });
      continue;
    }
    // Scrambled surnames come from the same authors as injected names.
    const blinded = blindPaper(injected.files, injected.manifest, {
      seed,
      names: poolNames(pool),
      ...(own.root ? { root: own.root } : {}),
    });
    if (!blinded.ok) {
      results.set(paper.id, {
        ok: false,
        id: paper.id,
        stage: 'blind',
        ...blinded.error,
      });
      continue;
    }
    const renamed = injected.report.e1KeyRenames
      ? renameFabricatedV0(
          injected.files,
          injected.manifest,
          blinded.keymap,
          injected.report.e1KeyRenames,
          own.root,
        )
      : {
          v0: { files: injected.files, manifest: injected.manifest },
          keymap: blinded.keymap,
        };
    results.set(paper.id, {
      ok: true,
      id: paper.id,
      seed,
      v0: options.fluentContent
        ? positionFabricatedEntries(renamed.v0, seed, false)
        : renamed.v0,
      v2: options.fluentContent
        ? positionFabricatedEntries(
            { files: blinded.files, manifest: blinded.manifest },
            seed,
            true,
          )
        : { files: blinded.files, manifest: blinded.manifest },
      keymap: renamed.keymap,
      reports: { inject: injected.report, blind: blinded.report },
    });
  }
  return papers.map((paper) => results.get(paper.id)!);
}

const KIND_COLUMNS = [
  'E1',
  'E2',
  'E3',
  'E4',
  'repair-target',
  'control',
] as const;
const column = (item: GoldItem) =>
  item.kind.startsWith('E2') ? 'E2' : item.kind;

/** One row per paper: items per kind in the blinded view, and what to check. */
export function summaryTable(results: readonly BuildResult[]) {
  const header = [
    'paper',
    'cited',
    ...KIND_COLUMNS,
    'short',
    'review',
    'status',
  ];
  const rows = results.map((result) => {
    if (!result.ok)
      return [
        result.id,
        '',
        ...KIND_COLUMNS.map(() => ''),
        '',
        '',
        `FAILED ${result.stage}: ${result.code}`,
      ];
    const counts = Object.fromEntries(KIND_COLUMNS.map((kind) => [kind, 0]));
    for (const item of result.v2.manifest.items) counts[column(item)]!++;
    const { inject, blind } = result.reports;
    const review = [
      ...blind.unhandledIdentity.map((name) => `\\${name}`),
      ...(blind.titleChecked ? [] : ['no-title']),
      ...(blind.titleWordsInText ? ['title-words'] : []),
      ...(blind.keyLikeWords.length
        ? [`${blind.keyLikeWords.length} word-keys`]
        : []),
      ...(blind.removedCitations
        ? [`${blind.removedCitations} cites removed`]
        : []),
    ];
    return [
      result.id,
      String(inject.citedEntries),
      ...KIND_COLUMNS.map((kind) => String(counts[kind])),
      String(ERROR_FAMILIES.reduce((sum, f) => sum + inject.shortfall[f], 0)),
      review.join(', ') || '-',
      inject.belowMinimum ? 'below minimum' : 'ok',
    ];
  });
  return [
    `| ${header.join(' | ')} |`,
    `|${header.map(() => '---').join('|')}|`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n');
}

/** Fabricated entries, for the existence check against the indexes. */
export function fabricatedEntries(results: readonly BuildResult[]) {
  return results.flatMap((result) =>
    result.ok
      ? result.v0.manifest.items
          .filter((item) => item.kind === 'E1')
          .map((item) => {
            const parsed = parse(item.injected ?? '');
            return {
              paper: result.id,
              key: item.citeKey,
              title:
                parsed.ok && parsed.document.entries[0]
                  ? literalField(parsed.document.entries[0], 'title')
                  : '',
              entry: item.injected ?? '',
            };
          })
      : [],
  );
}

// Human judgement matters most for misplaced and irrelevant citations.
export const SPOT_CHECK_MIX = { E3: 12, E4: 8, E2: 6, E1: 4 } as const;

interface SpotRow {
  paper: string;
  item: GoldItem;
  sentence: string;
}
const cell = (text: string) =>
  text.replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim().slice(0, 420);

/**
 * A seeded sample of injected errors for two people to judge by hand, taken
 * from the unblinded view so the keys are readable.
 */
export function spotCheckSheet(results: readonly BuildResult[], seed: number) {
  const rng = createRng(seed, 'spot-check');
  const rows: SpotRow[] = [];
  for (const [family, wanted] of Object.entries(SPOT_CHECK_MIX)) {
    // Round-robin over papers, so no paper dominates a family.
    const perPaper = results
      .filter((result) => result.ok)
      .map((result) => ({
        result,
        items: rng
          .fork(`${family}:${result.id}`)
          .shuffle(
            result.v0.manifest.items.filter((item) => column(item) === family),
          ),
      }));
    const order = rng.fork(family).shuffle(perPaper);
    let taken = 0;
    for (let round = 0; taken < wanted; round++) {
      let any = false;
      for (const { result, items } of order) {
        const item = items[round];
        if (!item || taken >= wanted) continue;
        any = true;
        taken++;
        const project = locate({ ...result.v0.files });
        const citation = project.ok
          ? project.project.citations.find((c) =>
              family === 'E2'
                ? c.key === item.citeKey
                : c.key === item.citeKey &&
                  c.keyLocation.file === item.location.file &&
                  c.keyLocation.line === item.location.line &&
                  c.keyLocation.column === item.location.column,
            )
          : undefined;
        rows.push({
          paper: result.id,
          item,
          // Show every key of the command; the item's key is in bold.
          sentence:
            citation && project.ok
              ? citation.sentence.replace(
                  CITATION_MARKER,
                  `[CITE: ${project.project.citations
                    .filter(
                      (c) =>
                        c.file === citation.file &&
                        c.commandSpan.start === citation.commandSpan.start,
                    )
                    .map((c) => (c === citation ? `**${c.key}**` : c.key))
                    .join(', ')}]`,
                )
              : '(sentence not found)',
        });
      }
      if (!any) break;
    }
  }
  const what = (item: GoldItem) => {
    if (item.kind === 'E3')
      return `cites ${item.injected}; the paper cited ${item.original}`;
    if (item.kind === 'E1') return `fabricated entry: ${item.injected}`;
    if (item.kind === 'E4') return `entry from another paper: ${item.injected}`;
    return `${item.kind.slice(3)} is "${item.injected}"; the paper has "${item.original}"`;
  };
  return [
    '# Spot-check of injected errors',
    '',
    'For each row: is this really an error in this sentence? Answer yes, no or unsure.',
    'E3: the cited work must not support the sentence. E4: the added work must be irrelevant to it.',
    'E2: the changed field must be wrong for that work. E1: the entry must not exist.',
    '',
    '| # | paper | item | kind | sentence | what was injected | Jad | Amir |',
    '|---|---|---|---|---|---|---|---|',
    ...rows.map(
      (row, i) =>
        `| ${i + 1} | ${row.paper} | ${row.item.id} | ${row.item.kind} | ${cell(row.sentence)} | ${cell(what(row.item))} |  |  |`,
    ),
    '',
  ].join('\n');
}

/** Protect the two reviewer columns before regenerating the development sheet. */
export async function assertSpotCheckWritable(
  path: string,
  force = false,
  answerColumns = 2,
) {
  if (force) return;

  let sheet: string;
  try {
    sheet = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  const hasAnswers = sheet.split('\n').some((line) => {
    const row = line.trim();
    if (!/^\|\s*\d+\s*\|/.test(row)) return false;
    const cells = row.replace(/\|$/, '').split(/(?<!\\)\|/);
    return cells.slice(-answerColumns).some((cell) => cell.trim() !== '');
  });
  if (hasAnswers)
    throw new Error(
      `Spot-check sheet contains reviewer answers: ${path}. Pass --force-sheet to replace it.`,
    );
}

function* paperFiles(paper: BuiltPaper): Iterable<[string, string]> {
  for (const view of ['v0', 'v2'] as const)
    for (const [file, text] of Object.entries(paper[view].files))
      yield [`${view}/${file}`, text];
  yield ['gold/v0.json', json(paper.v0.manifest)];
  yield ['gold/v2.json', json(paper.v2.manifest)];
  yield ['gold/keymap.json', json(paper.keymap)];
  yield [
    'gold/report.json',
    json({
      seed: paper.seed,
      ...paper.reports,
      ...(paper.controls ? { controls: paper.controls } : {}),
    }),
  ];
  if (paper.controls) yield ['gold/benign.json', json(paper.controls.benign)];
}

const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

const lockedSplitSchema = z.strictObject({
  seed: z.number().int().nonnegative(),
  eligibility: z.enum(['strict', 'sentence']).optional(),
  targets: z.number().int().min(4).max(5).optional(),
  e1Generation: z
    .strictObject({
      model: z.strictObject({
        id: z.string().min(1),
        region: z.string().min(1),
      }),
      existenceSnapshot: z.hash('sha256'),
      fallbacks: z.array(z.string()).max(3).optional(),
      fallbackSnapshot: z.hash('sha256').optional(),
      method: z.literal('v7-bibliography-context-with-field-fixes').optional(),
    })
    .optional(),
  refusals: z
    .array(z.strictObject({ id: z.string(), code: z.string() }))
    .optional(),
  papers: z.record(
    z.string(),
    z.strictObject({
      seed: z.number().int().nonnegative(),
      files: z.record(z.string(), z.string().regex(/^[0-9a-f]{64}$/)),
    }),
  ),
});
const lockSchema = z.strictObject({
  schemaVersion: z.literal('reference-check-lock@1'),
  splits: z.strictObject({
    development: lockedSplitSchema.optional(),
    validation: lockedSplitSchema.optional(),
    'held-out': lockedSplitSchema.optional(),
  }),
});
type BenchmarkLock = z.infer<typeof lockSchema>;
type LockedSplit = z.infer<typeof lockedSplitSchema>;

export function lockSplit(seed: number, results: readonly BuildResult[]) {
  const papers: LockedSplit['papers'] = {};
  for (const result of results) {
    if (!result.ok)
      throw new Error(
        `BENCHMARK_LOCK_BUILD_FAILED ${result.id} ${result.code}`,
      );
    papers[result.id] = {
      seed: result.seed,
      files: Object.fromEntries(
        Array.from(paperFiles(result), ([path, text]) => [path, sha256(text)]),
      ),
    };
  }
  return { seed, papers };
}

export async function readBenchmarkLock(path: string): Promise<BenchmarkLock> {
  const text = await readFile(path, 'utf8');
  try {
    return lockSchema.parse(JSON.parse(text));
  } catch {
    throw new Error('BENCHMARK_LOCK_INVALID');
  }
}

export async function checkBenchmarkLock(
  path: string,
  split: Split,
  rebuilt: LockedSplit,
) {
  const lock = await readBenchmarkLock(path);
  if (!lock.splits[split])
    throw new Error(`BENCHMARK_LOCK_SPLIT_MISSING ${split}`);
  if (!isDeepStrictEqual(lock.splits[split], rebuilt))
    throw new Error(`BENCHMARK_LOCK_MISMATCH ${split}`);
}

export async function writeBenchmarkLock(
  path: string,
  split: Split,
  built: LockedSplit,
) {
  // An exclusive temporary file serializes updates and keeps readers on a
  // complete lockfile if a write fails before the rename.
  const temporary = `${path}.tmp`;
  const file = await open(temporary, 'wx');
  try {
    try {
      const lock = await readBenchmarkLock(path).catch((error: unknown) => {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        return {
          schemaVersion: 'reference-check-lock@1',
          splits: {},
        } satisfies BenchmarkLock;
      });
      const splits = { ...lock.splits, [split]: built };
      await file.writeFile(
        json({
          ...lock,
          splits: {
            development: splits.development,
            validation: splits.validation,
            'held-out': splits['held-out'],
          },
        }),
      );
    } finally {
      await file.close();
    }
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

/** Write one built paper. Gold files go beside, not inside, the views. */
export async function writePaper(directory: string, paper: BuiltPaper) {
  // The directory is replaced, so it must be this paper's own and hold
  // nothing but an earlier build.
  if (basename(directory) !== paper.id)
    throw new Error('OUTPUT_NOT_THIS_PAPER');
  const existing = await readdir(directory).catch(() => [] as string[]);
  if (existing.some((name) => !['gold', 'v0', 'v2'].includes(name)))
    throw new Error('OUTPUT_NOT_A_BUILD');
  await rm(directory, { recursive: true, force: true });
  for (const [path, text] of paperFiles(paper)) {
    const target = join(directory, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, text);
  }
}

/** Sources of one downloaded paper, with the root arXiv names for it. */
export async function loadFromDisk(directory: string): Promise<LoadedPaper> {
  const sources = await readSources(directory);
  if (!Object.keys(sources).length) throw new Error('NO_SOURCES');
  try {
    const readme = JSON.parse(
      await readFile(join(directory, '00README.json'), 'utf8'),
    ) as { sources?: { usage?: string; filename?: string }[] };
    const top = readme.sources?.filter((s) => s.usage === 'toplevel') ?? [];
    const root = top.length === 1 ? top[0]!.filename : undefined;
    if (root && root in sources) return { sources, root };
  } catch {
    // No readable 00README.json: the locator picks the root.
  }
  return { sources };
}

export function carrySpotCheck(
  oldSheet: string,
  newSheet: string,
  unchanged?: ReadonlySet<string>,
  answeredOnly = false,
  assistedSheet?: string,
  retainAssisted?: ReadonlySet<string>,
) {
  const rows = (sheet: string) =>
    sheet.split('\n').filter((line) => /^\|\s*\d+\s*\|/.test(line));
  const columns = (line: string) =>
    line
      .trim()
      .slice(1, -1)
      .split(/(?<!\\)\|/)
      .map((cell) => cell.trim());
  const identity = (parts: readonly string[]) => parts[1] + '/' + parts[2];
  const prior = new Map(
    rows(oldSheet).map((row) => {
      const parts = columns(row);
      return [identity(parts), parts];
    }),
  );
  for (const row of assistedSheet ? rows(assistedSheet) : []) {
    const parts = columns(row);
    const id = parts[2]!;
    parts[2] = id.split('/').at(-1)!;
    if (parts.slice(6, 9).some(Boolean)) prior.set(id, parts);
  }
  const redo: { id: string; kind: string }[] = [];
  const redoLines: string[] = [];
  let carried = 0;
  const render = (parts: readonly string[]) => '| ' + parts.join(' | ') + ' |';
  const text = newSheet
    .split('\n')
    .map((line) => {
      if (!/^\|\s*\d+\s*\|/.test(line)) {
        if (assistedSheet && line.startsWith('| #'))
          return line + ' Assisted |';
        if (assistedSheet && line.startsWith('|---')) return line + '---|';
        return line;
      }
      const parts = columns(line);
      const id = identity(parts);
      const original = prior.get(id);
      if (
        original &&
        (!answeredOnly || original.slice(6, 9).some(Boolean)) &&
        (!unchanged || unchanged.has(id)) &&
        isDeepStrictEqual(original.slice(1, 6), parts.slice(1, 6))
      ) {
        carried++;
        return render([
          ...parts.slice(0, 6),
          ...original.slice(6, 8),
          ...(assistedSheet ? [original[8] ?? ''] : []),
        ]);
      }
      redo.push({ id, kind: parts[3]! });
      const assisted = retainAssisted?.has(id) ? (original?.[8] ?? '') : '';
      redoLines.push(
        render([
          String(redo.length),
          parts[1]!,
          id,
          ...parts.slice(3, 6),
          '',
          '',
          assisted,
        ]),
      );
      return render([
        ...parts.slice(0, 6),
        '',
        '',
        ...(assistedSheet ? [assisted] : []),
      ]);
    })
    .join('\n');
  const preface = newSheet.split('\n').filter((line) => !line.startsWith('|'));
  return {
    carried,
    text,
    redo,
    redoSheet: [
      ...preface,
      '| # | paper | item | kind | sentence | what was injected | Jad | Amir | Assisted |',
      '|---|---|---|---|---|---|---|---|---|',
      ...redoLines,
      '',
    ].join('\n'),
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      split: { type: 'string' },
      track: { type: 'string', default: 'injection' },
      corpus: {
        type: 'string',
        default: 'evals/benchmarks/reference-check/corpus.json',
      },
      sources: { type: 'string', default: '.tools/reference-check/sources' },
      out: { type: 'string' },
      offline: { type: 'boolean' },
      targets: { type: 'string' },
      eligibility: { type: 'string' },
      'survey-eligibility': { type: 'boolean' },
      banned: { type: 'string' },
      'force-sheet': { type: 'boolean' },
      check: { type: 'boolean' },
      controls: { type: 'boolean' },
      realistic: { type: 'boolean' },
      'template-first': { type: 'boolean' },
      'fresh-content': { type: 'boolean' },
      'fluent-content': { type: 'boolean' },
      'e1-titles': { type: 'string' },
      'e1-mode': { type: 'string' },
      'e1-version': { type: 'string', default: 'v7b' },
    },
  });
  if (
    values.split !== 'development' &&
    values.split !== 'validation' &&
    values.split !== 'held-out'
  )
    throw new Error('Usage: --split development|validation|held-out');
  if (values.track !== 'injection' && values.track !== 'mask')
    throw new Error('INVALID_TRACK');
  if (values['e1-titles'] || values['e1-mode']) {
    const mode = values['e1-mode'];
    if (
      !values['e1-titles'] ||
      (values['e1-version'] !== 'v7' &&
        values['e1-version'] !== 'v7b' &&
        values['e1-version'] !== 'v8') ||
      (mode !== 'cold' && mode !== 'replay') ||
      values.split !== 'development' ||
      values.track !== 'injection' ||
      (mode === 'cold' && (values.offline || values.check)) ||
      values.out ||
      values['force-sheet'] ||
      values.corpus !== 'evals/benchmarks/reference-check/corpus.json' ||
      values.sources !== '.tools/reference-check/sources'
    )
      throw new Error('E1_REQUIRES_DEFAULT_DEVELOPMENT_INPUTS_AND_VALID_MODE');
    const { runE1V7 } = await import('./e1-v7.js');
    await runE1V7(values['e1-titles'], mode, values['e1-version']);
    return;
  }
  const priorControlOutput = resolve('.tools/reference-check/benchmark-ev06');
  const previousRealisticOutput = resolve(
    '.tools/reference-check/benchmark-v3',
  );
  const previousTemplateOutput = resolve('.tools/reference-check/benchmark-v4');
  const previousFreshOutput = resolve('.tools/reference-check/benchmark-v5');
  const controlOutput = values['fluent-content']
    ? resolve('.tools/reference-check/benchmark-v6')
    : values.realistic
      ? values['template-first']
        ? values['fresh-content']
          ? previousFreshOutput
          : previousTemplateOutput
        : previousRealisticOutput
      : priorControlOutput;
  if (values['template-first'] && !values.realistic)
    throw new Error('EV05R2_REQUIRES_REALISTIC');
  if (values['fresh-content'] && !values['template-first'])
    throw new Error('EV05R3_REQUIRES_TEMPLATE_FIRST');
  if (values['fluent-content'] && !values['fresh-content'])
    throw new Error('EV05R4_REQUIRES_FRESH_CONTENT');
  if (
    values.realistic &&
    (values.split !== 'development' || !values.controls || !values.offline)
  )
    throw new Error('EV05R_REQUIRES_OFFLINE_DEVELOPMENT_CONTROLS');
  const controlsSplit = values.split === 'held-out' ? undefined : values.split;
  if (
    values.controls &&
    (values.track !== 'injection' ||
      !controlsSplit ||
      values.check ||
      values['force-sheet'] ||
      (values.out && resolve(values.out) !== controlOutput))
  )
    throw new Error('EV06_REQUIRES_SEPARATE_INJECTION_BUILD');
  if (values.track === 'mask') {
    assertMaskSplit(values.split);
    if (values['force-sheet']) throw new Error('MASK_FORCE_SHEET_FORBIDDEN');
    const out = resolve(values.out ?? '.tools/reference-check/benchmark-mask');
    const injection = resolve('.tools/reference-check/benchmark').toLowerCase();
    const destination = out.toLowerCase();
    const separator = process.platform === 'win32' ? '\\' : '/';
    if (
      destination === injection ||
      destination.startsWith(injection + separator) ||
      injection.startsWith(destination + separator)
    )
      throw new Error('MASK_OUTPUT_OVERLAPS_INJECTION');
    const targets =
      values.targets === undefined ? undefined : Number(values.targets);
    if (targets !== undefined && targets !== 4 && targets !== 5)
      throw new Error('INVALID_MASK_TARGET_COUNT');
    const eligibility = values.eligibility;
    if (
      eligibility !== undefined &&
      eligibility !== 'strict' &&
      eligibility !== 'sentence'
    )
      throw new Error('INVALID_MASK_ELIGIBILITY');
    if (values['survey-eligibility'] && values.split !== 'development')
      throw new Error('MASK_ELIGIBILITY_SURVEY_DEVELOPMENT_ONLY');
    const development =
      values.split === 'validation' &&
      (targets === undefined || eligibility === undefined)
        ? (await readBenchmarkLock(join(out, 'benchmark.lock.json'))).splits
            .development
        : undefined;
    const selectedTargets = targets ?? development?.targets;
    const selectedEligibility = eligibility ?? development?.eligibility;
    const corpus = corpusSchema.parse(
      JSON.parse(await readFile(resolve(values.corpus), 'utf8')),
    );
    const succeeded = await runMaskBuild(corpus, {
      split: values.split,
      out,
      cacheDirectory: resolve('.tools/reference-check/cache'),
      offline: values.offline ?? false,
      check: values.check ?? false,
      survey: values['survey-eligibility'] ?? false,
      ...(selectedTargets !== undefined ? { targets: selectedTargets } : {}),
      ...(selectedEligibility !== undefined
        ? { eligibility: selectedEligibility }
        : {}),
      load: (paper) => loadFromDisk(join(resolve(values.sources), paper.id)),
      paperSeed,
      lock: values.check ? checkBenchmarkLock : writeBenchmarkLock,
    });
    if (!succeeded) process.exitCode = 1;
    return;
  }
  const out = values.controls
    ? controlOutput
    : resolve(values.out ?? '.tools/reference-check/benchmark');
  const prefix = join(out, values.split);
  const sheetPath = `${prefix}-spotcheck.md`;
  const lockPath = join(out, 'benchmark.lock.json');
  if (values.split === 'development' && !values.check && !values.controls)
    await assertSpotCheckWritable(sheetPath, values['force-sheet']);

  const corpus = corpusSchema.parse(
    JSON.parse(await readFile(resolve(values.corpus), 'utf8')),
  );
  const bannedTitles = values.banned
    ? (JSON.parse(await readFile(resolve(values.banned), 'utf8')) as Record<
        string,
        string[]
      >)
    : undefined;
  const templateFirst = new Map<
    string,
    NonNullable<InjectOptions['templateFirst']>
  >();
  if (values['template-first']) {
    for (const paper of corpus.papers.filter(
      ({ split }) => split === 'development',
    )) {
      const dir = join(previousRealisticOutput, paper.id, 'gold');
      const manifest = goldManifestSchema.parse(
        JSON.parse(await readFile(join(dir, 'v2.json'), 'utf8')),
      );
      const keymap = z
        .record(z.string(), z.string())
        .parse(JSON.parse(await readFile(join(dir, 'keymap.json'), 'utf8')));
      const ordinary = new Set(
        manifest.items
          .filter(({ kind }) => kind === 'control')
          .map(({ citeKey }) => citeKey),
      );
      templateFirst.set(paper.id, {
        ordinary: new Set(
          Object.entries(keymap)
            .filter(([, key]) => ordinary.has(key))
            .map(([key]) => key),
        ),
        manuscriptYear: Number(paper.created.slice(0, 4)),
        manuscriptDate: paper.created,
      });
    }
  }
  let results = await buildSplit(corpus, {
    split: values.split,
    load: (paper) => loadFromDisk(join(resolve(values.sources), paper.id)),
    ...(bannedTitles ? { bannedTitles } : {}),
    realistic: values.realistic ?? false,
    fluentContent: values['fluent-content'] ?? false,
    ...(values['template-first'] ? { templateFirst } : {}),
    ...(values['fresh-content']
      ? {
          fabricationSnapshots: await Promise.all(
            [
              'ev06-hard-development-empirical.json',
              'ev06-ev07-empirical.json',
            ].map(
              async (name) =>
                JSON.parse(
                  await readFile(
                    resolve('.tools/reference-check/cache', name),
                    'utf8',
                  ),
                ) as unknown,
            ),
          ),
        }
      : {}),
  });
  if (values.check) {
    await checkBenchmarkLock(
      lockPath,
      values.split,
      lockSplit(corpus.seed, results),
    );
    console.log(
      `Benchmark lock matches for ${values.split} (${results.length} papers).`,
    );
    return;
  }
  let copiedSheet: ReturnType<typeof transferSpotCheck> | undefined;
  let realismSheet: ReturnType<typeof carrySpotCheck> | undefined;
  let sourceFindings: string | undefined;
  if (values.controls && controlsSplit) {
    const papers = results.filter((paper) => paper.ok);
    const oldManifests = new Map<string, GoldManifest>();
    if (controlsSplit === 'development') {
      const older = values['fluent-content']
        ? previousFreshOutput
        : values.realistic
          ? values['template-first']
            ? values['fresh-content']
              ? previousTemplateOutput
              : previousRealisticOutput
            : priorControlOutput
          : resolve('.tools/reference-check/benchmark');
      if (papers.length !== 10 || results.length !== 10)
        throw new Error('EV06_DEVELOPMENT_BUILD_INCOMPLETE');
      const oldSheet = await readFile(
        join(older, 'development-spotcheck.md'),
        'utf8',
      );
      const newSheet = spotCheckSheet(results, corpus.seed);
      if (values.realistic) {
        await assertSpotCheckWritable(sheetPath);
        await assertSpotCheckWritable(
          join(out, 'spotcheck-redo-development.md'),
          false,
          3,
        );
        const unchanged = new Set<string>();
        for (const paper of papers) {
          const prior = goldManifestSchema.parse(
            JSON.parse(
              await readFile(join(older, paper.id, 'gold/v0.json'), 'utf8'),
            ),
          );
          const previous = new Map(prior.items.map((item) => [item.id, item]));
          for (const item of paper.v0.manifest.items)
            if (isDeepStrictEqual(previous.get(item.id), item))
              unchanged.add(paper.id + '/' + item.id);
          const protectedItems = (manifest: GoldManifest) =>
            manifest.items.filter(({ kind }) =>
              values['template-first']
                ? kind === 'E3' || kind === 'E4' || kind.startsWith('E2-')
                : kind === 'E3' || (kind.startsWith('E2-') && kind !== 'E2-id'),
            );
          if (
            !isDeepStrictEqual(
              protectedItems(prior),
              protectedItems(paper.v0.manifest),
            )
          )
            throw new Error('EV05R_PROTECTED_ITEMS_CHANGED ' + paper.id);
          if (values['template-first']) {
            const priorV2 = goldManifestSchema.parse(
              JSON.parse(
                await readFile(join(older, paper.id, 'gold/v2.json'), 'utf8'),
              ),
            );
            const stable = (manifest: GoldManifest) =>
              protectedItems(manifest).map((item) => ({
                ...item,
                location: null,
              }));
            const placements = (manifest: GoldManifest) =>
              manifest.items
                .filter(({ kind }) => kind === 'E1')
                .map(({ id, citeKey, location }) => ({
                  id,
                  citeKey,
                  location,
                }));
            if (
              !isDeepStrictEqual(stable(priorV2), stable(paper.v2.manifest)) ||
              (!values['fresh-content'] &&
                !isDeepStrictEqual(
                  placements(prior),
                  placements(paper.v0.manifest),
                )) ||
              !isDeepStrictEqual(
                placements(priorV2),
                placements(paper.v2.manifest),
              )
            )
              throw new Error(
                'EV05R2_PLACEMENT_OR_PROTECTED_ITEM_CHANGED ' + paper.id,
              );
          }
        }
        realismSheet = carrySpotCheck(
          oldSheet,
          newSheet,
          unchanged,
          values['template-first'],
          values['fresh-content']
            ? await readFile(
                join(older, 'spotcheck-redo-development.md'),
                'utf8',
              )
            : undefined,
        );
      } else {
        copiedSheet = transferSpotCheck(oldSheet, newSheet);
        // The original answered sheet remains the authority for the EV-06 copy.
        try {
          const previous = await readFile(sheetPath, 'utf8');
          const checked = transferSpotCheck(previous, copiedSheet.text);
          if (checked.text !== copiedSheet.text)
            throw new Error('EV06_EXISTING_ANSWERS_CHANGED');
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        for (const paper of papers) {
          const prior = goldManifestSchema.parse(
            JSON.parse(
              await readFile(join(older, paper.id, 'gold/v2.json'), 'utf8'),
            ),
          );
          assertSameErrors(prior.items, paper.v2.manifest.items, paper.id);
          oldManifests.set(paper.id, prior);
        }
      }
    }
    const dates = new Map(
      corpus.papers
        .filter(({ split }) => split === controlsSplit)
        .map(({ id, created }) => [id, created]),
    );
    const snapshotName =
      controlsSplit === 'development'
        ? 'ev06-hard-development-empirical.json'
        : 'ev06-hard-validation.json';
    const controlled =
      papers.length > 0
        ? await buildControls(
            papers,
            dates,
            resolve('.tools/reference-check/benchmark-mask'),
            resolve('.tools/reference-check/cache', snapshotName),
            join(
              values.realistic ? priorControlOutput : out,
              `hard-control-confirmation-${controlsSplit}.json`,
            ),
            controlsSplit,
            values.offline ?? false,
          )
        : [];
    const byId = new Map(controlled.map((paper) => [paper.id, paper]));
    let surveyed = 0;
    let wrong = 0;
    let possiblyFabricated = 0;
    results = results.map((result) => {
      if (!result.ok) return result;
      const paper = byId.get(result.id);
      if (!paper?.controls) throw new Error('EV06_CONTROLS_MISSING');
      surveyed += paper.controls.surveyed;
      wrong += paper.controls.sourceReferenceFindings.wrongMetadata;
      possiblyFabricated +=
        paper.controls.sourceReferenceFindings.possiblyFabricated;
      const original = oldManifests.get(paper.id) ?? result.v2.manifest;
      assertSameErrors(original.items, paper.v2.manifest.items, paper.id);
      console.log(
        'EV06 ' +
          paper.id +
          ' hard=' +
          paper.controls.hard.length +
          ' benign=' +
          paper.controls.benign.length +
          ' unverifiable=' +
          paper.controls.unverifiable.length +
          ' surveyed=' +
          paper.controls.surveyed +
          ' eligible=' +
          paper.controls.hardEligible,
      );
      return paper;
    });
    if (controlsSplit === 'development') {
      const findings = wrong + possiblyFabricated;
      sourceFindings =
        findings +
        ' of ' +
        surveyed +
        ' clean development entries (' +
        ((100 * findings) / surveyed).toFixed(1) +
        '%) were wrong or possibly fabricated in the source papers. ' +
        'EV-13b should measure natural label noise in the ordinary controls.';
      console.log(sourceFindings);
    }
  }
  for (const result of results)
    if (result.ok) await writePaper(join(out, result.id), result);
  await mkdir(out, { recursive: true });
  await writeFile(
    `${prefix}-summary.md`,
    summaryTable(results) +
      '\n' +
      (sourceFindings ? '\n' + sourceFindings + '\n' : ''),
  );
  await writeFile(
    `${prefix}-e1-to-check.jsonl`,
    fabricatedEntries(results)
      .map((entry) => JSON.stringify(entry))
      .join('\n') + '\n',
  );
  // The sheet shows sentences and gold answers: development papers only.
  if (values.split === 'development') {
    const sheet =
      realismSheet?.text ??
      copiedSheet?.text ??
      spotCheckSheet(results, corpus.seed);
    if (!values.controls)
      await assertSpotCheckWritable(sheetPath, values['force-sheet']);
    await writeFile(sheetPath, sheet);
    if (realismSheet) {
      await writeFile(
        join(out, 'spotcheck-redo-development.md'),
        realismSheet.redoSheet,
      );
      await writeFile(
        join(out, 'spotcheck-redo-items.json'),
        json({ items: realismSheet.redo }),
      );
      console.log(
        'EV05R spot-check carried=' +
          realismSheet.carried +
          ' redo=' +
          realismSheet.redo.length,
      );
    }
    if (copiedSheet)
      console.log(
        'EV06 spot-check matched ' +
          copiedSheet.rows +
          ' rows; copied ' +
          copiedSheet.answers +
          ' nonempty answers',
      );
  }
  console.log(summaryTable(results));
  const failed = results.filter((result) => !result.ok);
  // A failure message can quote the paper: show it for development only.
  for (const failure of failed)
    console.error(
      `${failure.id}: ${failure.stage} ${failure.code}` +
        (values.split === 'development' ? `: ${failure.message}` : ''),
    );
  console.log(
    `\n${results.length - failed.length} of ${results.length} ${values.split} papers built in ${out}`,
  );
  if (failed.length) process.exitCode = 1;
  else
    await writeBenchmarkLock(
      lockPath,
      values.split,
      lockSplit(corpus.seed, results),
    );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
