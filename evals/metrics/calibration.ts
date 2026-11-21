/** One scored prediction: probability in [0, 1] and the outcome (1 or 0). */
export interface Prediction {
  probability: number;
  outcome: 0 | 1;
}

function check(predictions: readonly Prediction[]): void {
  for (const { probability, outcome } of predictions) {
    if (!Number.isFinite(probability) || probability < 0 || probability > 1)
      throw new Error('PROBABILITY_OUT_OF_RANGE');
    if (outcome !== 0 && outcome !== 1) throw new Error('OUTCOME_NOT_BINARY');
  }
}

/**
 * Expected calibration error with equal-width bins over [0, 1]. Bin b holds
 * probabilities in [b/bins, (b+1)/bins); probability 1 falls in the last bin.
 * ECE = sum over bins of (bin size / n) * |mean probability - mean outcome|.
 * Returns null for no predictions.
 */
export function expectedCalibrationError(
  predictions: readonly Prediction[],
  bins = 15,
): number | null {
  if (!Number.isInteger(bins) || bins < 1) throw new Error('INVALID_BINS');
  check(predictions);
  if (predictions.length === 0) return null;
  const sums = Array.from({ length: bins }, () => ({ n: 0, p: 0, y: 0 }));
  for (const { probability, outcome } of predictions) {
    const bin = sums[Math.min(Math.floor(probability * bins), bins - 1)]!;
    bin.n += 1;
    bin.p += probability;
    bin.y += outcome;
  }
  let ece = 0;
  for (const { n, p, y } of sums)
    if (n > 0) ece += (n / predictions.length) * Math.abs(p / n - y / n);
  return ece;
}

/** Mean squared difference between probability and outcome; null when empty. */
export function brierScore(predictions: readonly Prediction[]): number | null {
  check(predictions);
  if (predictions.length === 0) return null;
  let sum = 0;
  for (const { probability, outcome } of predictions)
    sum += (probability - outcome) ** 2;
  return sum / predictions.length;
}
