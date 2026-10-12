import { expect, it } from 'vitest';
import { buildRadarQuery } from '../../src/workflows/research-radar/query.js';
import { profile } from '../helpers/platform.js';

const source = profile.keywords[0]!.source;
const fact = (text: string) => ({ text, source });

it('uses keywords before methods', () => {
  expect(buildRadarQuery(profile)).toBe('microscopy computer vision');
});

it('dedupes terms across keywords and methods', () => {
  expect(
    buildRadarQuery({
      keywords: [fact('Vision'), fact('vision systems')],
      methods: [fact('Computer VISION')],
    }),
  ).toBe('vision systems computer');
});

it('truncates at a word boundary within 200 characters', () => {
  const words = Array.from({ length: 60 }, (_, i) => `term${i}xyz`);
  const query = buildRadarQuery({
    keywords: [fact(words.slice(0, 50).join(' '))],
    methods: [fact(words.slice(50).join(' '))],
  });
  expect(query.length).toBeLessThanOrEqual(200);
  expect(query.length).toBeGreaterThan(150);
  for (const part of query.split(' ')) expect(words).toContain(part);
});

it('throws INVALID_INPUT when no usable terms remain', () => {
  expect(() =>
    buildRadarQuery({ keywords: [fact('a')], methods: [fact('!!')] }),
  ).toThrowError(expect.objectContaining({ code: 'INVALID_INPUT' }));
  expect(() =>
    buildRadarQuery({
      keywords: [fact('x'.repeat(100))],
      methods: [],
    }),
  ).not.toThrow();
});

it('throws INVALID_INPUT when the first term alone exceeds the limit', () => {
  const huge = { text: 'z'.repeat(250), source };
  expect(() => buildRadarQuery({ keywords: [huge], methods: [] })).toThrowError(
    expect.objectContaining({ code: 'INVALID_INPUT' }),
  );
});
