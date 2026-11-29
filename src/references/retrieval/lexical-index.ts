import { normalizeText } from '../match/index.js';

/** Rehomed from Jad's #163 createSnapshotSearch at f650c358d311e9e9077f0529523ccabbfa376b26
 * (evals/runners/citation-review-search.ts). The BM25 weights, stopwords, query
 * bounds and sorted query accumulation are retained. Documents here are exact
 * source windows: stable window IDs replace publication-alias deduplication.
 * No runner/provider/model dependency is introduced. */
export const SOURCE_RANKING = {
  version: 'source-window-bm25@1',
  upstreamCommit: 'f650c358d311e9e9077f0529523ccabbfa376b26',
  k1: 1.2,
  b: 0.75,
  maxQueryChars: 300,
  maxQueryTokens: 32,
} as const;
const stopwords = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'for',
  'from',
  'in',
  'is',
  'it',
  'of',
  'on',
  'or',
  'that',
  'the',
  'to',
  'was',
  'were',
  'with',
]);
const words = (value: string) => {
  const normalized = normalizeText(value);
  return normalized ? normalized.split(' ') : [];
};
export const validSourceQuery = (query: string) =>
  query.length <= SOURCE_RANKING.maxQueryChars &&
  words(query).length <= SOURCE_RANKING.maxQueryTokens;

export function createLexicalIndex(
  input: readonly { id: string; text: string }[],
) {
  const postings = new Map<string, { doc: number; weight: number }[]>();
  const documents = [...input]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((item, doc) => {
      const tokens = words(item.text).filter((term) => !stopwords.has(term));
      const frequencies = new Map<string, number>();
      for (const term of tokens)
        frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
      for (const [term, frequency] of frequencies) {
        const posting = { doc, weight: frequency };
        const existing = postings.get(term);
        if (existing) existing.push(posting);
        else postings.set(term, [posting]);
      }
      return { ...item, length: tokens.length };
    });
  const meanLength =
    documents.reduce((sum, doc) => sum + doc.length, 0) / documents.length || 1;
  for (const list of postings.values()) {
    const idf = Math.log1p(
      (documents.length - list.length + 0.5) / (list.length + 0.5),
    );
    for (const posting of list) {
      const frequency = posting.weight;
      const lengthRatio = documents[posting.doc]!.length / meanLength;
      const norm =
        SOURCE_RANKING.k1 *
        (1 - SOURCE_RANKING.b + SOURCE_RANKING.b * lengthRatio);
      posting.weight =
        (idf * frequency * (SOURCE_RANKING.k1 + 1)) / (frequency + norm);
    }
  }
  return (query: string) => {
    const scores = new Map<number, number>();
    for (const term of [
      ...new Set(words(query).filter((term) => !stopwords.has(term))),
    ].sort())
      for (const { doc, weight } of postings.get(term) ?? [])
        scores.set(doc, (scores.get(doc) ?? 0) + weight);
    return [...scores]
      .filter(([, score]) => score > 0)
      .sort(
        ([left, a], [right, b]) =>
          b - a ||
          (documents[left]!.id < documents[right]!.id
            ? -1
            : documents[left]!.id > documents[right]!.id
              ? 1
              : 0),
      )
      .map(([index, score]) => ({ id: documents[index]!.id, score }));
  };
}
