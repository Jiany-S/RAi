import { expect, it } from 'vitest';
import { ndcgAtK, precisionAtK } from '../../evals/metrics/ranking.js';

it('computes precision@k, counting missing slots as misses', () => {
  expect(precisionAtK([3, 0, 2, 0], 4)).toBe(0.5);
  expect(precisionAtK([3, 0, 2, 0], 1)).toBe(1);
  expect(precisionAtK([3], 4)).toBe(0.25);
  expect(precisionAtK([1, 2, 3], 3, 2)).toBeCloseTo(2 / 3);
  expect(precisionAtK([], 3)).toBe(0);
});

it('rejects an invalid k', () => {
  expect(() => precisionAtK([1], 0)).toThrow('INVALID_K');
  expect(() => ndcgAtK([1], [1], 1.5)).toThrow('INVALID_K');
});

it('computes nDCG@k against hand-calculated values', () => {
  // DCG = 3/log2(2) + 7/log2(3) = 7.41649; ideal [3,2] = 7 + 3/log2(3) = 8.89279.
  expect(ndcgAtK([2, 3], [3, 2], 2)).toBeCloseTo(0.83399, 4);
  // Ranked [3,0,2] vs ideal [3,2,0]: DCG = 7 + 3/2 = 8.5; ideal = 7 + 3/log2(3) = 8.89279.
  expect(ndcgAtK([3, 0, 2], [3, 2, 0], 3)).toBeCloseTo(0.95583, 4);
});

it('is 1 for an ideal ranking and 0 when nothing relevant is retrieved', () => {
  expect(ndcgAtK([3, 2, 1, 0], [0, 1, 2, 3], 4)).toBe(1);
  expect(ndcgAtK([0, 0], [3, 2], 2)).toBe(0);
  expect(ndcgAtK([], [3], 3)).toBe(0);
});

it('returns 0 when no labelled grade is relevant', () => {
  expect(ndcgAtK([0, 0], [0, 0], 2)).toBe(0);
});

it('truncates both rankings at k', () => {
  expect(ndcgAtK([3, 0, 0, 3], [3, 3], 2)).toBeCloseTo(
    7 / (7 + 7 / Math.log2(3)),
    6,
  );
});
