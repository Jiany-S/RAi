import { expect, it } from 'vitest';
import type { ResolvedRecord } from '../../src/connectors/resolver.js';
import { candidateFromRecord } from '../../src/references/audit/evidence.js';
import {
  cachedSourceMatches,
  exactSourceMatches,
  exactSourceQuery,
} from '../../src/chatgpt-review/source-query.js';

const record = (
  supplied: Partial<ResolvedRecord> & { version?: unknown } = {},
): ResolvedRecord & { version?: unknown } => ({
  title: 'CONTROL ONLY versioned source',
  authors: ['Synthetic Researcher'],
  year: 2017,
  venue: null,
  type: 'preprint',
  doi: null,
  arxivId: '1706.03762',
  source: 'arxiv',
  sourceUrl: 'https://arxiv.org/abs/1706.03762v7',
  retrievedAt: '2026-12-04T00:00:00Z',
  ...supplied,
});

it.each([
  { name: 'separate version', supplied: { version: 1 } },
  { name: 'versioned identifier', supplied: { arxivId: '1706.03762v1' } },
  {
    name: 'identifier and separate version',
    supplied: { arxivId: '1706.03762v1', version: 1 },
  },
  {
    name: 'separate version contradicts identifier and URL',
    supplied: { arxivId: '1706.03762v7', version: 1 },
  },
  {
    name: 'URL contradicts identifier and separate version',
    supplied: {
      arxivId: '1706.03762v7',
      version: 7,
      sourceUrl: 'https://arxiv.org/abs/1706.03762v1',
    },
  },
])(
  'refuses conflicting $name for both pinned and latest selection',
  ({ supplied }) => {
    const observed = record(supplied);
    for (const terms of ['1706.03762v7', '1706.03762'])
      expect(exactSourceMatches(exactSourceQuery(terms)!, observed)).toBe(
        false,
      );
    expect(
      cachedSourceMatches('1706.03762v7', {
        title: observed.title,
        text: 'Synthetic abstract.',
        record: observed,
      }),
    ).toBe(false);
  },
);

it.each([0, -1, 7.5, 100000, NaN, Infinity, '7'])(
  'refuses invalid supplied version %s instead of ignoring it',
  (version) => {
    expect(
      exactSourceMatches(
        exactSourceQuery('1706.03762v7')!,
        record({ version }),
      ),
    ).toBe(false);
  },
);

it.each([
  {},
  { version: undefined },
  { version: null },
  { version: 7 },
  { arxivId: '1706.03762v7' },
  { arxivId: '1706.03762v7', version: 7 },
])(
  'accepts consistent or absent markers %j without altering the record',
  (supplied) => {
    const observed = record(supplied);
    const before = structuredClone(observed);
    expect(
      exactSourceMatches(exactSourceQuery('1706.03762v7')!, observed),
    ).toBe(true);
    expect(observed).toEqual(before);
  },
);

it('retains the pinned URL requirement and does not infer a missing version for candidates', () => {
  const unversionedUrl = record({
    arxivId: '1706.03762v7',
    version: 7,
    sourceUrl: 'https://arxiv.org/abs/1706.03762',
  });
  expect(
    exactSourceMatches(exactSourceQuery('1706.03762v7')!, unversionedUrl),
  ).toBe(false);
  const legacy = record();
  expect(candidateFromRecord(legacy).reference.arxivId).toBe('1706.03762');
  expect(legacy).not.toHaveProperty('version');
});

it.each(['hep-th/9901001', 'math.GT/0309136'])(
  'retains consistent legacy bare identifier %s and refreshes latest queries',
  (id) => {
    const observed = record({
      arxivId: id,
      sourceUrl: `https://arxiv.org/abs/${id}v3`,
    });
    expect(exactSourceMatches(exactSourceQuery(`${id}v3`)!, observed)).toBe(
      true,
    );
    expect(exactSourceMatches(exactSourceQuery(id)!, observed)).toBe(true);
    expect(
      cachedSourceMatches(id, {
        title: observed.title,
        text: 'Synthetic.',
        record: observed,
      }),
    ).toBe(false);
  },
);

it('retains matching unversioned identity when every version marker is absent', () => {
  expect(
    exactSourceMatches(
      exactSourceQuery('1706.03762')!,
      record({ sourceUrl: 'https://arxiv.org/abs/1706.03762' }),
    ),
  ).toBe(true);
});
