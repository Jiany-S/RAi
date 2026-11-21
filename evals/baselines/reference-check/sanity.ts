import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  VERDICTS_SCHEMA_VERSION,
  goldManifestSchema,
  splitSchema,
  systemVerdictsSchema,
  viewSchema,
  type GoldItem,
  type GoldManifest,
  type SystemVerdicts,
  type Verdict,
} from '../../benchmarks/reference-check/schema.js';
import { seededRandom } from '../../benchmarks/reference-check/score/bootstrap.js';
import {
  isError,
  rightLabel,
} from '../../benchmarks/reference-check/score/match.js';
import { corpusSplits } from '../../runners/reference-check.js';

// Sanity systems for the Reference Checker scorer. They check the scorer, not
// any method: always-ok and always-flag bound the metrics, oracle reads the
// gold manifest and must score perfectly, random flags 15% of keys.
//
// Usage: tsx evals/baselines/reference-check/sanity.ts --gold <dir> --view V2 --out <dir> [--split development]
// Writes <out>/<system>/<paperId>/<view>/run-<n>.json.

export const sanitySystems = [
  'always-ok',
  'always-flag',
  'oracle',
  'random',
] as const;
export type SanitySystem = (typeof sanitySystems)[number];
export const RANDOM_FLAG_RATE = 0.15;
export const RANDOM_RUNS = 3;
const RANDOM_SEED = 20261115;
const entryLabels = ['fabricated', 'wrong-metadata', 'irrelevant'] as const;

type Label = Verdict['verdict'];

/** Every bibliography key named by the gold manifest, in item order. */
export function goldKeys(gold: GoldManifest): string[] {
  return [...new Set(gold.items.map((item) => item.citeKey))];
}

const verdict = (
  citeKey: string,
  label: Label,
  probability: number | null,
  proposedFix: Verdict['proposedFix'] = null,
  location?: GoldItem['location'],
): Verdict => ({
  citeKey,
  ...(location ? { location } : {}),
  verdict: label,
  probability,
  proposedFix,
  evidence: [],
  indexRecords: [],
});

/** The label most common among the paper's entry-level error items (wrong-metadata on a tie or none). */
export function commonEntryLabel(gold: GoldManifest): Label {
  const counts = new Map<Label, number>();
  for (const item of gold.items) {
    const label = rightLabel(item.kind);
    if (label && item.kind !== 'E3')
      counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  let chosen: Label = 'wrong-metadata';
  for (const label of ['wrong-metadata', 'fabricated', 'irrelevant'] as const)
    if ((counts.get(label) ?? 0) > (counts.get(chosen) ?? 0)) chosen = label;
  return chosen;
}

function oracle(gold: GoldManifest): Verdict[] {
  const out: Verdict[] = [];
  const entries = new Set<string>();
  for (const item of gold.items) {
    if (item.kind === 'E3') {
      out.push(
        verdict(item.citeKey, 'misplaced', 1, item.goldRepair, item.location),
      );
      continue;
    }
    if (entries.has(item.citeKey)) continue;
    entries.add(item.citeKey);
    if (item.kind === 'repair-target')
      out.push(verdict(item.citeKey, 'wrong-metadata', 1, item.goldRepair));
    else if (isError(item.kind))
      out.push(
        verdict(item.citeKey, rightLabel(item.kind)!, 1, item.goldRepair),
      );
    else out.push(verdict(item.citeKey, 'ok', 0));
  }
  return out;
}

// FNV-1a, so each paper, view and run gets its own random stream.
function hashSeed(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++)
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash ^ RANDOM_SEED) >>> 0;
}

function random(gold: GoldManifest, run: number): Verdict[] {
  const next = seededRandom(hashSeed(`${gold.paper.id}|${gold.view}|${run}`));
  return goldKeys(gold).map((key) => {
    const flag = next() < RANDOM_FLAG_RATE;
    const label = entryLabels[Math.floor(next() * entryLabels.length)]!;
    return verdict(key, flag ? label : 'ok', RANDOM_FLAG_RATE);
  });
}

export function sanityVerdicts(
  system: SanitySystem,
  gold: GoldManifest,
  run = 1,
): SystemVerdicts {
  const references =
    system === 'always-ok'
      ? goldKeys(gold).map((key) => verdict(key, 'ok', 0))
      : system === 'always-flag'
        ? goldKeys(gold).map((key) => verdict(key, commonEntryLabel(gold), 1))
        : system === 'oracle'
          ? oracle(gold)
          : random(gold, run);
  return systemVerdictsSchema.parse({
    schemaVersion: VERDICTS_SCHEMA_VERSION,
    system: { name: system, version: '1' },
    paper: gold.paper,
    view: gold.view,
    run,
    references,
    usage: {
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      searches: 0,
      usd: 0,
      seconds: 0,
      fetchedUrls: [],
    },
  });
}

/** Writes every sanity system's runs for the given manifests; returns the written paths. */
export async function writeSanityRuns(
  golds: readonly GoldManifest[],
  outDir: string,
): Promise<string[]> {
  const written: string[] = [];
  for (const gold of golds)
    for (const system of sanitySystems) {
      const dir = join(outDir, system, gold.paper.id, gold.view);
      await mkdir(dir, { recursive: true });
      const runs = system === 'random' ? RANDOM_RUNS : 1;
      for (let run = 1; run <= runs; run++) {
        const path = join(dir, `run-${run}.json`);
        await writeFile(
          path,
          JSON.stringify(sanityVerdicts(system, gold, run), null, 2) + '\n',
        );
        written.push(path);
      }
    }
  return written;
}

/** Reads and validates <goldDir>/<id>/gold/<view>.json for each paper. */
export async function readGold(
  goldDir: string,
  ids: readonly string[],
  view: GoldManifest['view'],
): Promise<GoldManifest[]> {
  const golds: GoldManifest[] = [];
  for (const id of ids) {
    const path = join(goldDir, id, 'gold', `${view.toLowerCase()}.json`);
    const gold = goldManifestSchema.parse(
      JSON.parse(await readFile(path, 'utf8')),
    );
    if (gold.paper.id !== id || gold.view !== view)
      throw new Error(`GOLD_PATH_MISMATCH ${path}`);
    golds.push(gold);
  }
  return golds;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const args = process.argv.slice(2);
  const value = (flag: string) => {
    const i = args.indexOf(flag);
    return i < 0 ? undefined : args[i + 1];
  };
  const gold = value('--gold'),
    out = value('--out');
  if (!gold || !out)
    throw new Error(
      'Usage: tsx evals/baselines/reference-check/sanity.ts --gold <dir> --view V2 --out <dir> [--split development]',
    );
  const view = viewSchema.parse(value('--view') ?? 'V2');
  const split = splitSchema.parse(value('--split') ?? 'development');
  const ids = [...(await corpusSplits())]
    .filter(([, paperSplit]) => paperSplit === split)
    .map(([id]) => id)
    .sort();
  const written = await writeSanityRuns(
    await readGold(resolve(gold), ids, view),
    resolve(out),
  );
  process.stdout.write(
    `Wrote ${written.length} verdict files for ${ids.length} ${split} papers.\n`,
  );
}
