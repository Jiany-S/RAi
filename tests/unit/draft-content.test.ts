import { expect, it } from 'vitest';
import { draftContentSchema } from '../../src/domain/approvals/content.js';

const rejected: [string, string][] = [
  ['C1 control CSI U+009B', '\u009b'],
  ['C1 control NEL U+0085', '\u0085'],
  ['C1 control start U+0080', '\u0080'],
  ['C1 control end U+009F', '\u009f'],
  ['DEL U+007F', '\u007f'],
  ['escape U+001B', '\u001b'],
  ['NUL U+0000', '\u0000'],
  ['left-to-right mark U+200E', '\u200e'],
  ['right-to-left mark U+200F', '\u200f'],
  ['zero width space U+200B', '\u200b'],
  ['zero width joiner U+200D', '\u200d'],
  ['Arabic letter mark U+061C', '\u061c'],
  ['line separator U+2028', '\u2028'],
  ['paragraph separator U+2029', '\u2029'],
  ['byte order mark U+FEFF', '\ufeff'],
  ['bidi override U+202E', '\u202e'],
  ['bidi isolate U+2066', '\u2066'],
];

it.each(rejected)('rejects %s anywhere in the text', (_name, character) => {
  for (const text of [
    character,
    `Dear colleague${character}`,
    `${character}Dear colleague`,
    `Dear ${character} colleague`,
  ])
    expect(draftContentSchema.safeParse(text).success).toBe(false);
});

it('allows tab and newline', () => {
  expect(draftContentSchema.safeParse('Hello,\n\tWorld\n').success).toBe(true);
});

it('still accepts ordinary text, accented letters, non-Latin scripts and emoji', () => {
  for (const text of [
    'Thank you for your message. I will reply next week.',
    'Café résumé naïve Zoë Ångström',
    '你好，世界 Привет мир שלום',
    'Great news 🎉👍😀 see you soon',
    'Line one\nLine two\n\n> quoted',
  ])
    expect(draftContentSchema.safeParse(text).success).toBe(true);
});

it('rejects zero-width joiner emoji sequences as a known cost of the filter', () => {
  // Composite emoji such as the woman scientist use U+200D, inside the rejected U+200B-U+200F range.
  expect(
    draftContentSchema.safeParse('Thanks \u{1F469}\u200d\u{1F52C}').success,
  ).toBe(false);
});

it('keeps the existing length bounds', () => {
  expect(draftContentSchema.safeParse('').success).toBe(false);
  expect(draftContentSchema.safeParse('x'.repeat(8000)).success).toBe(true);
  expect(draftContentSchema.safeParse('x'.repeat(8001)).success).toBe(false);
});
