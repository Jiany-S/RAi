import { describe, expect, it } from 'vitest';
import {
  brierScore,
  expectedCalibrationError,
} from '../../../evals/metrics/calibration.js';

describe('calibration metrics', () => {
  const predictions = [
    { probability: 0.1, outcome: 0 },
    { probability: 0.2, outcome: 1 },
    { probability: 0.9, outcome: 1 },
    { probability: 0.95, outcome: 1 },
    { probability: 1, outcome: 0 },
  ] as const;

  it('computes ECE over 15 equal-width bins by hand', () => {
    // Bins: 0.1 -> 1, 0.2 -> 3, 0.9 -> 13, 0.95 and 1.0 -> 14 (last bin).
    // Gaps: 0.1, 0.8, 0.1, |0.975 - 0.5| = 0.475 (two items).
    const expected = (0.1 + 0.8 + 0.1 + 2 * 0.475) / 5;
    expect(expectedCalibrationError(predictions)).toBeCloseTo(expected, 12);
    expect(expectedCalibrationError(predictions)).toBeCloseTo(0.39, 12);
  });

  it('computes the Brier score by hand', () => {
    const expected = (0.01 + 0.64 + 0.01 + 0.0025 + 1) / 5;
    expect(brierScore(predictions)).toBeCloseTo(expected, 12);
    expect(brierScore(predictions)).toBeCloseTo(0.3325, 12);
  });

  it('is zero for perfect predictions and one for perfectly wrong ones', () => {
    const perfect = [
      { probability: 1, outcome: 1 },
      { probability: 0, outcome: 0 },
    ] as const;
    expect(expectedCalibrationError(perfect)).toBe(0);
    expect(brierScore(perfect)).toBe(0);
    const wrong = [
      { probability: 0, outcome: 1 },
      { probability: 1, outcome: 0 },
    ] as const;
    expect(expectedCalibrationError(wrong)).toBe(1);
    expect(brierScore(wrong)).toBe(1);
  });

  it('pools a bin before taking the gap', () => {
    // Both in bin 7 (0.5): mean probability 0.5, mean outcome 0.5, gap 0.
    const pooled = [
      { probability: 0.5, outcome: 1 },
      { probability: 0.5, outcome: 0 },
    ] as const;
    expect(expectedCalibrationError(pooled)).toBe(0);
    expect(brierScore(pooled)).toBe(0.25);
  });

  it('returns null when empty and rejects bad input', () => {
    expect(expectedCalibrationError([])).toBeNull();
    expect(brierScore([])).toBeNull();
    expect(() => brierScore([{ probability: 1.2, outcome: 1 }])).toThrow(
      'PROBABILITY_OUT_OF_RANGE',
    );
    expect(() =>
      expectedCalibrationError([{ probability: 0.5, outcome: 1 }], 0),
    ).toThrow('INVALID_BINS');
  });
});
