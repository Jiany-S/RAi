// Seeded sampling and the 60-paper selection (RC-02).
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ML_CATEGORIES, type Candidate, type MlCategory } from './oai.js';
import type { SourceStats } from './eprint.js';

// Measured October 2026 primaries (reference-checker plan, section 4.5).
export const CATEGORY_SHARES: Record<MlCategory, number> = {
  'cs.LG': 0.41,
  'cs.CV': 0.33,
  'cs.CL': 0.21,
  'stat.ML': 0.05,
};
export const SPLIT_SIZES = { development: 10, validation: 10, 'held-out': 40 };
export const REFERENCE_RANGE = { min: 20, max: 150 };

export const rank = (seed: number, id: string) =>
  createHash('sha256').update(`reference-check@1:${seed}:${id}`).digest('hex');
const byRank = (seed: number) => (a: { id: string }, b: { id: string }) =>
  rank(seed, a.id).localeCompare(rank(seed, b.id));

// Largest-remainder quotas, ties broken in CATEGORY_SHARES order.
export function quotas(total: number): Record<MlCategory, number> {
  // Integer arithmetic in hundredths so float noise cannot break ties.
  const raw = ML_CATEGORIES.map(
    (category) => total * Math.round(CATEGORY_SHARES[category] * 100),
  );
  const out = raw.map((value) => Math.floor(value / 100));
  const order = raw
    .map((value, index) => ({ index, rest: value % 100 }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (
    let left = total - out.reduce((a, b) => a + b, 0), i = 0;
    left > 0;
    left--, i++
  )
    out[order[i % order.length]!.index]!++;
  return Object.fromEntries(
    ML_CATEGORIES.map((c, i) => [c, out[i]!]),
  ) as Record<MlCategory, number>;
}

// Stratified by primary category. A short stratum is filled from the others
// in rank order, so the total is min(total, candidates).
export function sampleStratified<
  T extends { id: string; primaryCategory: MlCategory },
>(items: readonly T[], total: number, seed: number): T[] {
  const ranked = [...items].sort(byRank(seed));
  const quota = quotas(total);
  const picked = new Set<T>();
  for (const category of ML_CATEGORIES)
    for (const item of ranked.filter((i) => i.primaryCategory === category))
      if (
        [...picked].filter((p) => p.primaryCategory === category).length <
        quota[category]
      )
        picked.add(item);
  for (const item of ranked) if (picked.size < total) picked.add(item);
  return ranked.filter((item) => picked.has(item)).slice(0, total);
}

export const qualifies = (stats: SourceStats) =>
  stats.hasTex &&
  stats.hasBib &&
  stats.citedEntries >= REFERENCE_RANGE.min &&
  stats.citedEntries <= REFERENCE_RANGE.max;

export const corpusPaperSchema = z.strictObject({
  id: z.string().regex(/^\d{4}\.\d{4,5}$/),
  version: z.number().int().positive(),
  primaryCategory: z.enum(ML_CATEGORIES),
  created: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  license: z.enum(['CC-BY-4.0', 'CC0-1.0']),
  split: z.enum(['development', 'validation', 'held-out']),
  bibEntries: z.number().int().nonnegative(),
  citedEntries: z.number().int().nonnegative(),
});
export const corpusSchema = z
  .strictObject({
    schemaVersion: z.literal('reference-check-corpus@1'),
    seed: z.number().int().nonnegative(),
    sampleSize: z.number().int().positive(),
    candidatesSha256: z.string().regex(/^[0-9a-f]{64}$/),
    rule: z.string(),
    papers: z.array(corpusPaperSchema).length(60),
  })
  .superRefine((corpus, ctx) => {
    if (new Set(corpus.papers.map((p) => p.id)).size !== corpus.papers.length)
      ctx.addIssue({ code: 'custom', message: 'DUPLICATE_PAPER' });
    for (const [split, size] of Object.entries(SPLIT_SIZES))
      if (corpus.papers.filter((p) => p.split === split).length !== size)
        ctx.addIssue({ code: 'custom', message: `SPLIT_SIZE ${split}` });
    const heldOut = corpus.papers.filter((p) => p.split === 'held-out');
    const latestOther = corpus.papers
      .filter((p) => p.split !== 'held-out')
      .reduce((max, p) => (p.created > max ? p.created : max), '');
    if (heldOut.some((p) => p.created < latestOther))
      ctx.addIssue({ code: 'custom', message: 'HELD_OUT_NOT_MOST_RECENT' });
  });
export type CorpusPaper = z.infer<typeof corpusPaperSchema>;

export class ShortfallError extends Error {
  constructor(readonly qualified: number) {
    super(`ONLY_${qualified}_OF_60_PAPERS_QUALIFY`);
  }
}

// Picks 60 qualifying papers, stratified, then splits them: the 40 most
// recently created are held out; the other 20 are split 10/10 by rank.
export function selectBenchmark(
  qualified: readonly (Candidate & { stats: SourceStats })[],
  seed: number,
): CorpusPaper[] {
  const total = Object.values(SPLIT_SIZES).reduce((a, b) => a + b, 0);
  if (qualified.length < total) throw new ShortfallError(qualified.length);
  const chosen = sampleStratified(qualified, total, seed);
  const byRecency = [...chosen].sort(
    (a, b) => b.created.localeCompare(a.created) || a.id.localeCompare(b.id),
  );
  const heldOut = new Set(byRecency.slice(0, SPLIT_SIZES['held-out']));
  const rest = chosen.filter((paper) => !heldOut.has(paper));
  const development = new Set(rest.slice(0, SPLIT_SIZES.development));
  return byRecency
    .map((paper) => ({
      id: paper.id,
      version: paper.version,
      primaryCategory: paper.primaryCategory,
      created: paper.created,
      license: paper.license,
      split: heldOut.has(paper)
        ? ('held-out' as const)
        : development.has(paper)
          ? ('development' as const)
          : ('validation' as const),
      bibEntries: paper.stats.bibEntries,
      citedEntries: paper.stats.citedEntries,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}
