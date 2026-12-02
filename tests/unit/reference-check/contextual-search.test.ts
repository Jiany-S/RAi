import { expect, it } from 'vitest';
import {
  CONTEXTUAL_SEARCH_CONFIG,
  createContextualSearch,
} from '../../../src/references/retrieval/contextual-search.js';
import {
  createLexicalIndex,
  SOURCE_RANKING,
  validSourceQuery,
} from '../../../src/references/retrieval/lexical-index.js';

it('uses the neighboring claim to disambiguate a focused term while retaining focused hits', () => {
  const documents = [
    { id: 'language-model', text: 'transformer transformer classification' },
    {
      id: 'phase-model',
      text: 'transformer impedance split phase electrical circuit model',
    },
    { id: 'cable', text: 'impedance broadband cable' },
  ];
  const search = createContextualSearch(documents);

  expect(search.focused('transformer')).toEqual({
    focusQuery: 'transformer',
    contextQuery: null,
    contextQueryLimited: false,
    rankingPasses: 1,
    hits: [
      { id: 'language-model', focusRank: 1, contextRank: null },
      { id: 'phase-model', focusRank: 2, contextRank: null },
    ],
  });
  expect(
    search.contextual(
      'transformer',
      'An electrical circuit with a split phase has different impedance [CITATION].',
    ),
  ).toEqual({
    focusQuery: 'transformer',
    contextQuery: 'circuit electrical phase split impedance',
    contextQueryLimited: false,
    rankingPasses: 2,
    hits: [
      { id: 'phase-model', focusRank: 2, contextRank: 1 },
      { id: 'language-model', focusRank: 1, contextRank: null },
      { id: 'cable', focusRank: null, contextRank: 2 },
    ],
  });
});

it('matches the existing focused ranker and falls back to it with empty or unindexed context', () => {
  const documents = [
    { id: 'one', text: 'ocean colour depth' },
    { id: 'two', text: 'ocean colour colour mapping' },
    { id: 'three', text: 'sea ice coverage' },
  ];
  const search = createContextualSearch(documents);
  const focus = search.focused('ocean colour');
  expect(focus.hits.map(({ id }) => id)).toEqual(
    createLexicalIndex(documents)('ocean colour').map(({ id }) => id),
  );
  expect(search.contextual('ocean colour', '')).toEqual(focus);
  expect(search.contextual('ocean colour', 'alienvocabulary')).toEqual(focus);
  expect(search.contextual('unindexed', 'alienvocabulary').hits).toEqual([]);
  expect(search.contextual('', '[CITATION]').hits).toEqual([]);
  expect(createContextualSearch([]).contextual('ocean', 'colour').hits).toEqual(
    [],
  );
});

it('gives equal fused scores to the focused result first with stable results for any input order', () => {
  const documents = [
    { id: 'z-focus', text: 'pulse' },
    { id: 'm-focus', text: 'pulse' },
    { id: 'a-context', text: 'timing' },
  ];
  const forward = createContextualSearch(documents);
  const reversed = createContextualSearch([...documents].reverse());
  const result = forward.contextual('pulse', 'timing');
  expect(result.hits).toEqual([
    { id: 'm-focus', focusRank: 1, contextRank: null },
    { id: 'a-context', focusRank: null, contextRank: 1 },
    { id: 'z-focus', focusRank: 2, contextRank: null },
  ]);
  expect(reversed.contextual('pulse', 'timing')).toEqual(result);
});

it('uses document rarity with lexical ties and discloses the 32-term bound', () => {
  const terms = Array.from(
    { length: 34 },
    (_, index) => 'rare' + String(index).padStart(2, '0'),
  );
  const search = createContextualSearch([
    { id: 'one', text: ['aaa', ...terms, ...terms].join(' ') },
    { id: 'two', text: 'aaa' },
  ]);
  const result = search.contextual(
    '',
    ['aaa', ...terms.toReversed()].join(' '),
  );
  expect(result.contextQuery?.split(' ')).toEqual(
    terms.slice(0, SOURCE_RANKING.maxQueryTokens),
  );
  expect(result.contextQueryLimited).toBe(true);
  expect(result.rankingPasses).toBe(2);
});

it('keeps complete terms within the shared character bound and rejects an oversized focused query', () => {
  const first = 'a'.repeat(180);
  const second = 'b'.repeat(180);
  const oversizedTerm = 'c'.repeat(SOURCE_RANKING.maxQueryChars + 1);
  const paragraph = [second, oversizedTerm, first, 'zebra'].join(' ');
  const search = createContextualSearch([{ id: 'one', text: paragraph }]);
  const result = search.contextual('', paragraph);
  expect(result.contextQuery).toBe(first + ' zebra');
  expect(search.queryForContext(paragraph)).toBe(result.contextQuery);
  expect(search.queryForContext(oversizedTerm)).toBe('');
  expect(result.contextQueryLimited).toBe(true);
  expect(validSourceQuery(result.contextQuery!)).toBe(true);
  expect(search.contextual('', oversizedTerm)).toMatchObject({
    contextQuery: null,
    contextQueryLimited: true,
    rankingPasses: 1,
    hits: [],
  });
  expect(() => search.focused(oversizedTerm)).toThrow(
    'CONTEXTUAL_SEARCH_INVALID_QUERY',
  );
  expect(() =>
    search.focused('word '.repeat(SOURCE_RANKING.maxQueryTokens + 1)),
  ).toThrow('CONTEXTUAL_SEARCH_INVALID_QUERY');
});

it('preserves Unicode through the shared normalizer and excludes neutral citation markers', () => {
  const search = createContextualSearch([
    { id: '文献𐐀', text: 'Résumé βήτα 中科 𐐀' },
    { id: 'neutral', text: 'citation cite references ref other' },
  ]);
  const focus = 're\u0301sume\u0301';
  const result = search.contextual(
    focus,
    '[Citation] [OTHER CITATION] βήτα 中科 [REF] 𐐀',
  );
  expect(result.focusQuery).toBe(focus);
  expect(result.contextQuery?.split(' ')).toEqual(['βητα', '中科', '𐐨']);
  expect(result.hits).toEqual([{ id: '文献𐐀', focusRank: 1, contextRank: 1 }]);
  expect(search.contextual('', '[CITATION] [CITATIONS] [REF]').hits).toEqual(
    [],
  );
});

it('keeps independent top-50 views and a five-hit response cap', () => {
  const documents = Array.from({ length: 50 }, (_, index) => ({
    id: 'source-' + String(index).padStart(2, '0'),
    text: 'focus',
  }));
  const search = createContextualSearch([
    ...documents,
    { id: 'source-50', text: 'focus rare' },
  ]);
  expect(search.focused('focus').hits).toHaveLength(
    CONTEXTUAL_SEARCH_CONFIG.maxResults,
  );
  expect(search.contextual('focus', 'rare', 2).hits).toEqual([
    { id: 'source-00', focusRank: 1, contextRank: null },
    { id: 'source-50', focusRank: null, contextRank: 1 },
  ]);
});

it('rejects duplicate IDs and out-of-bounds corpus, context and result limits', () => {
  const document = { id: 'one', text: 'word' };
  expect(() => createContextualSearch([document, document])).toThrow(
    'CONTEXTUAL_SEARCH_DUPLICATE_ID',
  );
  expect(() =>
    createContextualSearch(
      Array.from(
        { length: CONTEXTUAL_SEARCH_CONFIG.maxDocuments + 1 },
        () => document,
      ),
    ),
  ).toThrow('CONTEXTUAL_SEARCH_CORPUS_LIMIT');
  expect(() =>
    createContextualSearch([
      {
        id: 'one',
        text: 'a'.repeat(CONTEXTUAL_SEARCH_CONFIG.maxDocumentChars + 1),
      },
    ]),
  ).toThrow('CONTEXTUAL_SEARCH_CORPUS_LIMIT');
  const text = '中'.repeat(CONTEXTUAL_SEARCH_CONFIG.maxDocumentChars);
  expect(() =>
    createContextualSearch(
      Array.from(
        {
          length:
            Math.floor(
              CONTEXTUAL_SEARCH_CONFIG.maxCorpusTextBytes /
                Buffer.byteLength(text),
            ) + 1,
        },
        (_, index) => ({ id: String(index), text }),
      ),
    ),
  ).toThrow('CONTEXTUAL_SEARCH_CORPUS_LIMIT');
  const search = createContextualSearch([document]);
  expect(
    search.contextual(
      'word',
      ' '.repeat(CONTEXTUAL_SEARCH_CONFIG.maxContextChars),
    ),
  ).toEqual(search.focused('word'));
  expect(() =>
    search.contextual(
      'word',
      ' '.repeat(CONTEXTUAL_SEARCH_CONFIG.maxContextChars + 1),
    ),
  ).toThrow('CONTEXTUAL_SEARCH_CONTEXT_LIMIT');
  expect(() =>
    search.focused('word', CONTEXTUAL_SEARCH_CONFIG.maxResults + 1),
  ).toThrow('CONTEXTUAL_SEARCH_RESULT_LIMIT');
  expect(() => search.focused('word', 0)).toThrow(
    'CONTEXTUAL_SEARCH_RESULT_LIMIT',
  );
});
