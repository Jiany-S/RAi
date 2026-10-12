import { expect, it } from 'vitest';
import { normalizeTerms } from '../../src/workflows/research-radar/text.js';

it('lowercases and strips punctuation', () => {
  expect(normalizeTerms('Cell-Segmentation, (Deep) Learning!')).toEqual([
    'cell',
    'segmentation',
    'deep',
    'learning',
  ]);
});

it('folds full-width and compatibility characters with NFKC', () => {
  expect(normalizeTerms('ＭＩＣＲＯＳＣＯＰＹ ﬁlter')).toEqual([
    'microscopy',
    'filter',
  ]);
});

it('drops stopwords and single-character tokens', () => {
  expect(normalizeTerms('The a of x y cells and Q')).toEqual(['cells']);
});

it('dedupes preserving first-seen order', () => {
  expect(normalizeTerms('beta alpha Beta alpha gamma')).toEqual([
    'beta',
    'alpha',
    'gamma',
  ]);
});

it('returns an empty list for empty or symbol-only input', () => {
  expect(normalizeTerms('')).toEqual([]);
  expect(normalizeTerms('  --- !!! ')).toEqual([]);
});

it('is deterministic', () => {
  const input = 'Computer Vision, computer-vision & microscopy 2025';
  expect(normalizeTerms(input)).toEqual(normalizeTerms(input));
  expect(normalizeTerms(input)).toEqual([
    'computer',
    'vision',
    'microscopy',
    '2025',
  ]);
});
