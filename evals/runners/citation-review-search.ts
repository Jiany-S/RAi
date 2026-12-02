import type { ResolvedRecord } from '../../src/connectors/resolver.js';
import { workIdentifiers } from '../../src/references/audit/evidence.js';
import { normalizeText } from '../../src/references/match/index.js';

export const SNAPSHOT_DISCOVERY_VERSION = 'snapshot-bm25@1';
export const SNAPSHOT_SEARCH_K = 5;
export const SNAPSHOT_BM25_K1 = 1.2;
export const SNAPSHOT_BM25_B = 0.75;
export const SNAPSHOT_QUERY_MAX_CHARS = 300;
export const SNAPSHOT_QUERY_MAX_TOKENS = 48;

export const snapshotDiscoveryConfig = {
  discovery: SNAPSHOT_DISCOVERY_VERSION,
  k: SNAPSHOT_SEARCH_K,
  k1: SNAPSHOT_BM25_K1,
  b: SNAPSHOT_BM25_B,
} as const;

// Drop this fixed set of English function words from documents and queries.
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

const tokens = (normalized: string) =>
  normalized ? normalized.split(' ') : [];
const searchable = (term: string) => !stopwords.has(term);
const compare = (left: string, right: string) =>
  left < right ? -1 : left > right ? 1 : 0;

/** Index snapshot text once, with fixed BM25 parameters and no per-record weighting. */
export function createSnapshotSearch(records: readonly ResolvedRecord[]) {
  const postings = new Map<string, { doc: number; weight: number }[]>();
  const documents = records.map((record, doc) => {
    const text = normalizeText(record.title + '\n' + (record.abstract ?? ''));
    const words = tokens(text).filter(searchable);
    const frequencies = new Map<string, number>();
    for (const term of words)
      frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
    for (const [term, frequency] of frequencies) {
      const posting = { doc, weight: frequency };
      const existing = postings.get(term);
      if (existing) existing.push(posting);
      else postings.set(term, [posting]);
    }

    // Identifiers break ties and prevent duplicate works. They never affect scores.
    const identifiers = workIdentifiers(record);
    const fallback = 'text:' + text;
    const identifier =
      identifiers.find((id) => id.startsWith('doi:')) ??
      identifiers.at(-1) ??
      fallback;
    return {
      record,
      text,
      identifier,
      aliases: identifiers.length ? identifiers : [fallback],
      length: words.length,
    };
  });

  const meanLength =
    documents.reduce((sum, doc) => sum + doc.length, 0) / documents.length || 1;
  for (const list of postings.values()) {
    const frequency = list.length;
    const idf = Math.log1p(
      (documents.length - frequency + 0.5) / (frequency + 0.5),
    );
    for (const posting of list) {
      const termFrequency = posting.weight;
      const lengthRatio = documents[posting.doc]!.length / meanLength;
      const norm =
        SNAPSHOT_BM25_K1 *
        (1 - SNAPSHOT_BM25_B + SNAPSHOT_BM25_B * lengthRatio);
      posting.weight =
        (idf * termFrequency * (SNAPSHOT_BM25_K1 + 1)) / (termFrequency + norm);
    }
  }

  return (query: string): ResolvedRecord[] => {
    if (query.length > SNAPSHOT_QUERY_MAX_CHARS)
      throw new Error('SNAPSHOT_SEARCH_QUERY_TOO_LARGE');
    const words = tokens(normalizeText(query)).filter(searchable);
    if (words.length > SNAPSHOT_QUERY_MAX_TOKENS)
      throw new Error('SNAPSHOT_SEARCH_QUERY_TOO_LARGE');

    // Sort distinct query terms to make floating-point accumulation deterministic.
    const scores = new Map<number, number>();
    for (const term of [...new Set(words)].sort()) {
      for (const { doc, weight } of postings.get(term) ?? [])
        scores.set(doc, (scores.get(doc) ?? 0) + weight);
    }
    const ranked = [...scores].sort(
      ([left, a], [right, b]) =>
        b - a ||
        compare(documents[left]!.identifier, documents[right]!.identifier) ||
        compare(documents[left]!.text, documents[right]!.text),
    );
    const seen = new Set<string>();
    const results: ResolvedRecord[] = [];
    for (const [index, score] of ranked) {
      const { aliases, record } = documents[index]!;
      if (score <= 0 || aliases.some((alias) => seen.has(alias))) continue;
      for (const alias of aliases) seen.add(alias);
      results.push(record);
      if (results.length === SNAPSHOT_SEARCH_K) break;
    }
    return results;
  };
}
