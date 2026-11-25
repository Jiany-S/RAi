// Seeded generator for error injection (RC-04). Counter-mode SHA-256, so the
// stream depends only on the seed and the label. No Math.random, no clock.
import { createHash } from 'node:crypto';

export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform integer in [0, n). */
  int(n: number): number;
  /** Uniform integer in [min, max], both inclusive. */
  between(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: readonly T[]): T[];
  /** Independent stream, so adding draws in one step never shifts another. */
  fork(label: string): Rng;
}

export function createRng(seed: number, label: string): Rng {
  let counter = 0;
  const next = () => {
    const digest = createHash('sha256')
      .update(`reference-check-inject@1:${seed}:${label}:${counter++}`)
      .digest();
    // 48 bits fit a double exactly.
    return digest.readUIntBE(0, 6) / 2 ** 48;
  };
  const int = (n: number) => {
    if (!Number.isInteger(n) || n <= 0) throw new Error('RNG_BAD_RANGE');
    return Math.floor(next() * n);
  };
  return {
    next,
    int,
    between: (min, max) => min + int(max - min + 1),
    pick(items) {
      if (!items.length) throw new Error('RNG_EMPTY_PICK');
      return items[int(items.length)]!;
    },
    shuffle(items) {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(i + 1);
        [out[i], out[j]] = [out[j]!, out[i]!];
      }
      return out;
    },
    fork: (child) => createRng(seed, `${label}/${child}`),
  };
}
