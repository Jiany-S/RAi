/** Grades are graded relevance labels (0 = not relevant). Inputs are in ranked order. */

/** Fraction of the top k that is relevant (grade >= minRelevantGrade); missing slots count as misses. */
export function precisionAtK(
  rankedGrades: readonly number[],
  k: number,
  minRelevantGrade = 1,
): number {
  if (!Number.isInteger(k) || k < 1) throw new Error('INVALID_K');
  return (
    rankedGrades.slice(0, k).filter((grade) => grade >= minRelevantGrade)
      .length / k
  );
}

function dcg(grades: readonly number[], k: number): number {
  return grades
    .slice(0, k)
    .reduce(
      (sum, grade, index) => sum + (2 ** grade - 1) / Math.log2(index + 2),
      0,
    );
}

/** nDCG@k with gain 2^grade - 1; the ideal ranking is built from every labelled grade. Returns 0 if nothing is relevant. */
export function ndcgAtK(
  rankedGrades: readonly number[],
  allGrades: readonly number[],
  k: number,
): number {
  if (!Number.isInteger(k) || k < 1) throw new Error('INVALID_K');
  const ideal = dcg(
    [...allGrades].sort((a, b) => b - a),
    k,
  );
  return ideal === 0 ? 0 : dcg(rankedGrades, k) / ideal;
}
