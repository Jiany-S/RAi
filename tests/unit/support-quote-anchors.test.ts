import { expect, it } from 'vitest';
import { anchorSupportAnswer } from '../../src/references/support/quote-anchors.js';
it('locates exact Unicode quotes without requiring model-computed offsets and refuses nonunique text', () => {
  const answer = {
    label: 'supported' as const,
    explanation: 'Engineering fixture only.',
    sentenceQuotes: [{ text: 'Improved recall' }],
    abstractQuotes: [{ text: 'Improved recall' }],
  };
  const located = anchorSupportAnswer(
    '🧪 Improved recall.',
    'Result: Improved recall.',
    answer,
  )!;
  expect(located.sentenceQuotes).toEqual([
    { text: 'Improved recall', start: 3, end: 18 },
  ]);
  expect(located.abstractQuotes).toEqual([
    { text: 'Improved recall', start: 8, end: 23 },
  ]);
  expect(
    anchorSupportAnswer(
      'Improved recall. Improved recall.',
      'Result: Improved recall.',
      answer,
    ),
  ).toBeUndefined();
  expect(
    anchorSupportAnswer('Improved recall.', 'No matching source text.', answer),
  ).toBeUndefined();
});
