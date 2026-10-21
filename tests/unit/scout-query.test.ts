import { expect, it } from 'vitest';
import {
  SCOUT_QUERY_MAX_LENGTH,
  buildAuthorQuery,
  prepareSearchRequest,
} from '../../src/workflows/collaborator-scout/query.js';
import { scoutProject, source } from '../helpers/scout.js';

const project = scoutProject();
const fact = (text: string) => ({ text, source });

it('builds the query from the selected keywords and methods only', () => {
  expect(
    buildAuthorQuery(project, { keywordIndexes: [1], methodIndexes: [] }),
  ).toEqual({
    ok: true,
    query: 'microscopy',
  });
  expect(
    buildAuthorQuery(project, { keywordIndexes: [], methodIndexes: [1] }),
  ).toEqual({
    ok: true,
    query: 'image analysis',
  });
});

it('normalizes terms: case, punctuation, stopwords and duplicates', () => {
  const p = {
    keywords: [fact('The Cell-Segmentation, of CELLS'), fact('cells')],
    methods: [fact('Deep Learning and deep learning')],
  };
  expect(
    buildAuthorQuery(p, { keywordIndexes: [0, 1], methodIndexes: [0] }),
  ).toEqual({
    ok: true,
    query: 'cell segmentation cells deep learning',
  });
});

it('truncates at a word boundary within 200 characters', () => {
  const words = Array.from(
    { length: 40 },
    (_, i) => `termnumber${String(i).padStart(3, '0')}`,
  );
  const p = {
    keywords: [
      fact(words.slice(0, 20).join(' ')),
      fact(words.slice(20).join(' ')),
    ],
    methods: [fact('x')],
  };
  const result = buildAuthorQuery(p, {
    keywordIndexes: [0, 1],
    methodIndexes: [],
  });
  if (!result.ok) throw new Error('unexpected');
  expect(result.query.length).toBeLessThanOrEqual(SCOUT_QUERY_MAX_LENGTH);
  expect(result.query.length).toBeGreaterThan(180);
  for (const word of result.query.split(' ')) expect(words).toContain(word);
});

it.each([
  [
    'an empty selection',
    { keywordIndexes: [], methodIndexes: [] },
    'EMPTY_SELECTION',
  ],
  [
    'a keyword index beyond the profile',
    { keywordIndexes: [3], methodIndexes: [] },
    'INDEX_OUT_OF_RANGE',
  ],
  [
    'a method index beyond the profile',
    { keywordIndexes: [], methodIndexes: [2] },
    'INDEX_OUT_OF_RANGE',
  ],
  [
    'a negative index',
    { keywordIndexes: [-1], methodIndexes: [] },
    'INDEX_OUT_OF_RANGE',
  ],
  [
    'a fractional index',
    { keywordIndexes: [0.5], methodIndexes: [] },
    'INDEX_OUT_OF_RANGE',
  ],
  [
    'a repeated index',
    { keywordIndexes: [0, 0], methodIndexes: [] },
    'DUPLICATE_INDEX',
  ],
])('rejects %s', (_name, selection, reason) => {
  expect(buildAuthorQuery(project, selection)).toEqual({ ok: false, reason });
});

it('rejects a selection whose terms normalize to nothing', () => {
  const p = { keywords: [fact('a of the'), fact('!!')], methods: [fact('x')] };
  expect(
    buildAuthorQuery(p, { keywordIndexes: [0, 1], methodIndexes: [0] }),
  ).toEqual({
    ok: false,
    reason: 'EMPTY_QUERY',
  });
  const huge = { keywords: [fact('z'.repeat(250))], methods: [] };
  expect(
    buildAuthorQuery(huge, { keywordIndexes: [0], methodIndexes: [] }),
  ).toEqual({
    ok: false,
    reason: 'EMPTY_QUERY',
  });
});

it('prepares the exact request for the transport', () => {
  expect(
    prepareSearchRequest(project, {
      keywordIndexes: [0],
      methodIndexes: [0],
      limit: 7,
    }),
  ).toEqual({ ok: true, query: 'cell segmentation deep learning', limit: 7 });
  expect(
    prepareSearchRequest(project, {
      keywordIndexes: [9],
      methodIndexes: [],
      limit: 7,
    }),
  ).toEqual({ ok: false, reason: 'INDEX_OUT_OF_RANGE' });
});
