import { describe, expect, it } from 'vitest';
import {
  createSnapshotSearch,
  SNAPSHOT_QUERY_MAX_CHARS,
  SNAPSHOT_QUERY_MAX_TOKENS,
  SNAPSHOT_SEARCH_K,
} from '../../evals/runners/citation-review-search.js';
import type { ResolvedRecord } from '../../src/connectors/resolver.js';

function record(
  doi: string,
  title: string,
  abstract: string | null = null,
): ResolvedRecord {
  return {
    doi,
    arxivId: null,
    title,
    abstract,
    authors: [],
    year: null,
    venue: null,
    type: 'journal-article',
    source: 'fixture',
    sourceUrl: 'https://example.invalid/reference',
    retrievedAt: '2026-11-28T00:00:00Z',
  };
}
const identifiers = (records: readonly ResolvedRecord[]) =>
  records.map(({ doi }) => doi);

describe('frozen snapshot BM25 discovery', () => {
  it('ranks score ties by canonical identifier regardless of input order or other metadata', () => {
    const highId = {
      ...record('10.0000/b', 'Café seed germination'),
      year: 2026,
    };
    const lowId = {
      ...record('https://doi.org/10.0000/A', 'Cafe seed germination'),
      authors: ['Example'],
    };
    const expected = [lowId.doi, highId.doi];
    expect(
      identifiers(createSnapshotSearch([highId, lowId])('germination cafe')),
    ).toEqual(expected);
    expect(
      identifiers(createSnapshotSearch([lowId, highId])('CAFE germination')),
    ).toEqual(expected);
  });

  it('limits positive results to five distinct works and fills slots beyond duplicate aliases', () => {
    const records = Array.from({ length: 8 }, (_, index) =>
      record('10.0000/work-' + index, 'Marine ecology'),
    );
    const duplicate = record(
      'https://doi.org/10.0000/WORK-0',
      'Marine ecology',
    );
    const match = createSnapshotSearch(
      [...records].reverse().concat(duplicate),
    )('marine');
    expect(SNAPSHOT_SEARCH_K).toBe(5);
    expect(match).toHaveLength(SNAPSHOT_SEARCH_K);
    expect(identifiers(match).slice(1)).toEqual(
      records.slice(1, SNAPSHOT_SEARCH_K).map(({ doi }) => doi),
    );
    expect(match[0]?.doi?.toLowerCase()).toMatch(/10\.0000\/work-0$/u);
  });

  it('filters stopwords before applying the 48-token limit and rejects oversized queries', () => {
    const source = record('10.0000/seeds', 'Seed germination');
    const search = createSnapshotSearch([source]);
    expect(search('')).toEqual([]);
    expect(search('— !')).toEqual([]);
    expect(search('the and of with')).toEqual([]);
    expect(SNAPSHOT_QUERY_MAX_TOKENS).toBe(48);
    expect(search('a '.repeat(50) + 'seed')).toEqual([source]);
    expect(search('seed'.padEnd(SNAPSHOT_QUERY_MAX_CHARS))).toEqual([source]);
    expect(() => search('seed'.padEnd(SNAPSHOT_QUERY_MAX_CHARS + 1))).toThrow(
      /^SNAPSHOT_SEARCH_QUERY_TOO_LARGE$/u,
    );
    const terms = (count: number) =>
      Array.from({ length: count }, () => 'seed').join(' ');
    expect(search(terms(SNAPSHOT_QUERY_MAX_TOKENS))).toEqual([source]);
    expect(() => search(terms(SNAPSHOT_QUERY_MAX_TOKENS + 1))).toThrow(
      /^SNAPSHOT_SEARCH_QUERY_TOO_LARGE$/u,
    );
    expect(createSnapshotSearch([])('seed')).toEqual([]);
  });

  it('uses title and abstract to rank a paraphrased query and omits unrelated records', () => {
    const target = record(
      '10.0000/target',
      'Cold exposure changes seed germination',
      'Seeds germinate sooner when exposed to chilled conditions.',
    );
    const distractor = record(
      '10.0000/distractor',
      'Cold storage of macroalgae',
      'Chilled storage is monitored over time.',
    );
    const unrelated = {
      ...record('10.0000/unrelated', 'City housing economics'),
      authors: ['Chilled Conditions'],
    };
    const search = createSnapshotSearch([unrelated, distractor, target]);
    expect(search('germination under chilled conditions')).toEqual([
      target,
      distractor,
    ]);
    expect(search('chilled chilled germination under conditions')).toEqual([
      target,
      distractor,
    ]);
    expect(search('quantum superconductivity')).toEqual([]);
  });
});
