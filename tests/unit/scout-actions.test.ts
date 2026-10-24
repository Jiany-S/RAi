import { expect, it } from 'vitest';
import {
  ACTION_TOOL_MAP,
  TERMINAL_ACTIONS,
  checkAction,
  parseAction,
  type ActionRunView,
} from '../../src/workflows/collaborator-scout/actions.js';
import {
  isIsoDate,
  isWithinWindow,
  subtractYears,
  workWindow,
} from '../../src/workflows/collaborator-scout/dates.js';

const rationale = 'need uncertainty expertise';
const view: ActionRunView = {
  discoveredAuthorIds: new Set([
    'https://openalex.org/A1',
    'https://openalex.org/A2',
    'https://openalex.org/A3',
    'https://openalex.org/A4',
  ]),
  inspectedAuthorIds: new Set([
    'https://openalex.org/A1',
    'https://openalex.org/A2',
  ]),
  evidenceIds: new Set(['E1', 'E2']),
  keywordCount: 3,
  methodCount: 2,
  window: { start: '2021-10-21', end: '2026-10-21' },
  maxInspected: 3,
  maxRecommendations: 3,
};
const search = {
  action: 'search_authors',
  keywordIndexes: [0, 1],
  methodIndexes: [0],
  limit: 10,
  rationale,
};
const inspectAuthor = {
  action: 'inspect_author',
  authorId: 'https://openalex.org/A3',
  rationale,
};
const inspectWorks = {
  action: 'inspect_works',
  authorId: 'https://openalex.org/A1',
  limit: 5,
  since: '2022-01-01',
  rationale,
};
const finish = {
  action: 'finish',
  recommendations: [
    { authorId: 'https://openalex.org/A1', evidenceIds: ['E1'] },
  ],
  rationale,
};

it('parses each action type and defaults optional lists', () => {
  expect(parseAction(search)).toMatchObject({
    action: 'search_authors',
    evidenceIds: [],
  });
  expect(parseAction(inspectAuthor).action).toBe('inspect_author');
  expect(parseAction(inspectWorks).action).toBe('inspect_works');
  expect(parseAction(finish).action).toBe('finish');
  expect(
    parseAction({ action: 'abstain', reason: 'NO_CANDIDATES', rationale }),
  ).toMatchObject({ reason: 'NO_CANDIDATES' });
  expect(
    parseAction({ action: 'escalate', reason: 'STALE_EVIDENCE', rationale }),
  ).toMatchObject({ authorIds: [] });
});

it.each([
  ['an arbitrary query string', { ...search, query: 'private text' }],
  ['a send field', { ...inspectAuthor, send: true }],
  ['a recipient', { ...finish, to: 'x@y.com' }],
  ['an actions list', { ...inspectWorks, actions: [] }],
  [
    'a free-text tool name',
    { action: 'fetch_url', url: 'https://evil.example' },
  ],
  ['no action name', { limit: 3 }],
  ['an array', []],
  ['null', null],
  ['a string', 'search_authors'],
])('rejects %s as OUTPUT_INVALID', (_name, raw) => {
  expect(() => parseAction(raw)).toThrowError(
    expect.objectContaining({ code: 'OUTPUT_INVALID' }),
  );
});

it.each([
  ['search limit above 10', { ...search, limit: 11 }],
  ['search limit 0', { ...search, limit: 0 }],
  ['fractional search limit', { ...search, limit: 2.5 }],
  ['works limit above 5', { ...inspectWorks, limit: 6 }],
  ['works limit 0', { ...inspectWorks, limit: 0 }],
  ['negative fact index', { ...search, keywordIndexes: [-1] }],
  ['non-integer fact index', { ...search, methodIndexes: [0.5] }],
  [
    'too many fact indexes',
    { ...search, keywordIndexes: Array.from({ length: 51 }, (_, i) => i) },
  ],
  ['since that is not a date', { ...inspectWorks, since: '2022-13-40' }],
  ['since in the wrong format', { ...inspectWorks, since: '01/01/2022' }],
  [
    'a rationale over 200 characters',
    { ...inspectAuthor, rationale: 'x'.repeat(201) },
  ],
  ['an empty rationale', { ...inspectAuthor, rationale: '  ' }],
  ['an author ID with spaces', { ...inspectAuthor, authorId: 'A 3' }],
  [
    'more than 3 recommendations',
    {
      ...finish,
      recommendations: Array.from({ length: 4 }, (_, i) => ({
        authorId: `https://openalex.org/A${i + 1}`,
        evidenceIds: ['E1'],
      })),
    },
  ],
  ['finish without recommendations', { ...finish, recommendations: [] }],
  [
    'a recommendation without evidence',
    {
      ...finish,
      recommendations: [
        { authorId: 'https://openalex.org/A1', evidenceIds: [] },
      ],
    },
  ],
  [
    'an unknown abstain reason',
    { action: 'abstain', reason: 'BECAUSE', rationale },
  ],
  [
    'an escalate reason used as abstain',
    { action: 'abstain', reason: 'STALE_EVIDENCE', rationale },
  ],
  [
    'an abstain reason used as escalate',
    { action: 'escalate', reason: 'NO_CANDIDATES', rationale },
  ],
])('rejects widened or malformed arguments: %s', (_name, raw) => {
  expect(() => parseAction(raw)).toThrowError(
    expect.objectContaining({ code: 'OUTPUT_INVALID' }),
  );
});

it('maps each action to a provider method and marks terminal actions', () => {
  expect(ACTION_TOOL_MAP).toEqual({
    search_authors: 'searchAuthors',
    inspect_author: 'getAuthor',
    inspect_works: 'listAuthorWorks',
    finish: null,
    abstain: null,
    escalate: null,
  });
  expect(TERMINAL_ACTIONS).toEqual(['finish', 'abstain', 'escalate']);
  // There is no action that sends, fetches an arbitrary URL, or issues an approval.
  expect(Object.keys(ACTION_TOOL_MAP).join(' ')).not.toMatch(
    /send|email|url|fetch|approve/,
  );
});

const check = (raw: unknown, v: ActionRunView = view) =>
  checkAction(parseAction(raw), v);

it('accepts actions that refer only to things already in the run', () => {
  for (const raw of [search, inspectAuthor, inspectWorks, finish])
    expect(check(raw)).toMatchObject({ ok: true });
  expect(check({ ...inspectAuthor, evidenceIds: ['E1', 'E2'] })).toMatchObject({
    ok: true,
  });
});

it.each([
  [
    'an out-of-range keyword index',
    { ...search, keywordIndexes: [3] },
    'fact_index_out_of_range',
  ],
  [
    'an out-of-range method index',
    { ...search, keywordIndexes: [], methodIndexes: [2] },
    'fact_index_out_of_range',
  ],
  [
    'a duplicate keyword index',
    { ...search, keywordIndexes: [1, 1] },
    'duplicate_fact_index',
  ],
  [
    'no selected facts',
    { ...search, keywordIndexes: [], methodIndexes: [] },
    'empty_selection',
  ],
  [
    'an author that was never discovered',
    { ...inspectAuthor, authorId: 'https://openalex.org/A9' },
    'unknown_author',
  ],
  [
    'an author already inspected',
    { ...inspectAuthor, authorId: 'https://openalex.org/A1' },
    'author_already_inspected',
  ],
  [
    'works for an author not inspected',
    { ...inspectWorks, authorId: 'https://openalex.org/A3' },
    'author_not_inspected',
  ],
  [
    'works for an undiscovered author',
    { ...inspectWorks, authorId: 'https://openalex.org/A9' },
    'unknown_author',
  ],
  [
    'since before the window',
    { ...inspectWorks, since: '2021-10-20' },
    'since_out_of_window',
  ],
  [
    'since after the as-of date',
    { ...inspectWorks, since: '2026-10-22' },
    'since_out_of_window',
  ],
  [
    'evidence that does not exist',
    { ...inspectAuthor, evidenceIds: ['E404'] },
    'unknown_evidence',
  ],
  [
    'a recommendation with unknown evidence',
    {
      ...finish,
      recommendations: [
        { authorId: 'https://openalex.org/A1', evidenceIds: ['E404'] },
      ],
    },
    'unknown_evidence',
  ],
  [
    'a recommendation for an uninspected author',
    {
      ...finish,
      recommendations: [
        { authorId: 'https://openalex.org/A3', evidenceIds: ['E1'] },
      ],
    },
    'uninspected_recommendation',
  ],
  [
    'a duplicate recommendation',
    {
      ...finish,
      recommendations: [
        { authorId: 'https://openalex.org/A1', evidenceIds: ['E1'] },
        { authorId: 'https://openalex.org/A1', evidenceIds: ['E2'] },
      ],
    },
    'duplicate_recommendation',
  ],
  [
    'an escalation naming an undiscovered author',
    {
      action: 'escalate',
      reason: 'AMBIGUOUS_IDENTITY',
      authorIds: ['https://openalex.org/A9'],
      rationale,
    },
    'unknown_author',
  ],
])('rejects %s', (_name, raw, reason) => {
  expect(check(raw)).toEqual({ ok: false, reason });
});

it('allows the since boundary dates and refuses a fourth inspected candidate', () => {
  expect(check({ ...inspectWorks, since: '2021-10-21' })).toMatchObject({
    ok: true,
  });
  expect(check({ ...inspectWorks, since: '2026-10-21' })).toMatchObject({
    ok: true,
  });
  const full: ActionRunView = {
    ...view,
    inspectedAuthorIds: new Set([
      'https://openalex.org/A1',
      'https://openalex.org/A2',
      'https://openalex.org/A3',
    ]),
    discoveredAuthorIds: new Set([
      'https://openalex.org/A1',
      'https://openalex.org/A2',
      'https://openalex.org/A3',
      'https://openalex.org/A4',
    ]),
  };
  expect(
    check({ ...inspectAuthor, authorId: 'https://openalex.org/A4' }, full),
  ).toEqual({
    ok: false,
    reason: 'inspection_limit',
  });
});

it('limits the number of recommendations to the run maximum', () => {
  const two: ActionRunView = { ...view, maxRecommendations: 1 };
  const result = check(
    {
      ...finish,
      recommendations: [
        { authorId: 'https://openalex.org/A1', evidenceIds: ['E1'] },
        { authorId: 'https://openalex.org/A2', evidenceIds: ['E2'] },
      ],
    },
    two,
  );
  expect(result).toEqual({ ok: false, reason: 'too_many_recommendations' });
});

it('validates calendar dates and builds the works window', () => {
  expect(isIsoDate('2024-02-29')).toBe(true);
  expect(isIsoDate('2023-02-29')).toBe(false);
  expect(isIsoDate('2024-2-9')).toBe(false);
  expect(subtractYears('2026-10-21', 5)).toBe('2021-10-21');
  expect(subtractYears('2024-02-29', 1)).toBe('2023-02-28');
  expect(subtractYears('2024-02-29', 4)).toBe('2020-02-29');
  expect(workWindow('2026-10-21')).toEqual({
    start: '2021-10-21',
    end: '2026-10-21',
  });
  expect(workWindow('2026-10-21', 10).start).toBe('2016-10-21');
  expect(() => workWindow('2026-10-21', 11)).toThrow(RangeError);
  expect(() => workWindow('2026-10-21', 0)).toThrow(RangeError);
  expect(() => subtractYears('not-a-date', 1)).toThrow(RangeError);
  const window = workWindow('2026-10-21');
  expect(isWithinWindow('2021-10-21', window)).toBe(true);
  expect(isWithinWindow('2021-10-20', window)).toBe(false);
  expect(isWithinWindow('2026-10-22', window)).toBe(false);
});
