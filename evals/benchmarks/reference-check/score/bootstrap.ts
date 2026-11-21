import type { Counts } from './metrics.js';

export const DEFAULT_BOOTSTRAP_SEED = 20261115;
export const DEFAULT_RESAMPLES = 10_000;

/** mulberry32: small, fast, deterministic 32-bit generator returning [0, 1). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Percentile with linear interpolation between order statistics (type 7). */
export function percentile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) throw new Error('EMPTY_PERCENTILE');
  const h = (sorted.length - 1) * q;
  const low = Math.floor(h);
  const high = Math.min(low + 1, sorted.length - 1);
  return sorted[low]! + (h - low) * (sorted[high]! - sorted[low]!);
}

/** One paper's counts for the system and for the reference. */
export interface PairedPaper {
  system: Counts;
  reference: Counts;
}

export interface BootstrapInterval {
  /** System minus reference on the full sample (items pooled). */
  difference: number | null;
  low: number | null;
  high: number | null;
  /** Resamples where both ratios were defined. */
  resamples: number;
  papers: number;
}

const pooled = (papers: readonly PairedPaper[], side: keyof PairedPaper) => {
  let num = 0,
    den = 0;
  for (const paper of papers) {
    num += paper[side].num;
    den += paper[side].den;
  }
  return den === 0 ? null : num / den;
};

const difference = (papers: readonly PairedPaper[]) => {
  const system = pooled(papers, 'system'),
    reference = pooled(papers, 'reference');
  return system === null || reference === null ? null : system - reference;
};

/**
 * Paired bootstrap over papers: resample papers with replacement, pool items
 * across the sampled papers, and take the 95% percentile interval of
 * (system - reference). Deterministic for a seed.
 */
export function pairedBootstrap(
  papers: readonly PairedPaper[],
  { seed = DEFAULT_BOOTSTRAP_SEED, resamples = DEFAULT_RESAMPLES } = {},
): BootstrapInterval {
  const point = difference(papers);
  if (papers.length === 0 || point === null)
    return {
      difference: point,
      low: null,
      high: null,
      resamples: 0,
      papers: papers.length,
    };
  const random = seededRandom(seed);
  const diffs: number[] = [];
  const sample: PairedPaper[] = new Array<PairedPaper>(papers.length);
  for (let r = 0; r < resamples; r++) {
    for (let i = 0; i < papers.length; i++)
      sample[i] = papers[Math.floor(random() * papers.length)]!;
    const diff = difference(sample);
    if (diff !== null) diffs.push(diff);
  }
  diffs.sort((a, b) => a - b);
  return {
    difference: point,
    low: diffs.length ? percentile(diffs, 0.025) : null,
    high: diffs.length ? percentile(diffs, 0.975) : null,
    resamples: diffs.length,
    papers: papers.length,
  };
}
