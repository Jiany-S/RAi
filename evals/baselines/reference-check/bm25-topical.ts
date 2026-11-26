import type { Citation } from '../../../src/references/latex/index.js';
import type { Verdict } from '../../benchmarks/reference-check/schema.js';
import { tokens, type Reference } from './input.js';

// Topical ranking mismatch. The margin is in BM25 score units.
// Margin 6 maximized recall minus the control flag rate over 1–12 on development.
export const TOPICAL_MARGIN = 6;

export function bm25Topical(
  references: readonly Reference[],
  citations: readonly Citation[],
  margin = TOPICAL_MARGIN,
): Verdict[] {
  const frequency = new Map<string, number>();
  const docs = references.map(({ key, title, abstract }) => {
    const terms = tokens(title + ' ' + abstract);
    const counts = new Map<string, number>();
    for (const term of terms) counts.set(term, (counts.get(term) ?? 0) + 1);
    for (const term of counts.keys())
      frequency.set(term, (frequency.get(term) ?? 0) + 1);
    return { key, length: terms.length, counts };
  });
  const average =
    docs.reduce((total, doc) => total + doc.length, 0) / docs.length;
  if (!average) return [];
  return citations.flatMap((citation) => {
    if (!citation.inText || citation.wildcard) return [];
    const query = new Set(tokens(citation.sentence));
    query.delete('citation');
    const scored = docs.map(({ key, length, counts }) => {
      const normalizer = 1.2 * (0.25 + (0.75 * length) / average);
      let score = 0;
      for (const term of query) {
        const tf = counts.get(term);
        if (tf) {
          const df = frequency.get(term)!;
          score +=
            (Math.log1p((docs.length - df + 0.5) / (df + 0.5)) * (2.2 * tf)) /
            (tf + normalizer);
        }
      }
      return { key, score };
    });
    const cited = scored.find(({ key }) => key === citation.key);
    if (!cited) return [];
    const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
    if (best.key === cited.key || best.score - cited.score < margin) return [];
    return [
      {
        citeKey: cited.key,
        location: citation.keyLocation,
        verdict: 'misplaced',
        probability: null,
        proposedFix: { action: 'replace-key', key: best.key },
        evidence: [],
        indexRecords: [],
      },
    ];
  });
}
