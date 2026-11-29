import { z } from 'zod';
import { answerSchema } from './index.js';
import type { SupportAnswer } from './index.js';

const quote = z.union([
  answerSchema.shape.sentenceQuotes.element,
  z.strictObject({ text: z.string().min(1).max(800) }),
]);
/** Optional text-only quotes avoid making the host guess UTF-16 offsets. */
export const anchoredSupportAnswerSchema = answerSchema.extend({
  sentenceQuotes: z.array(quote).max(3),
  abstractQuotes: z.array(quote).max(3),
});
export function anchorSupportAnswer(
  claim: string,
  inspected: string,
  answer: z.infer<typeof anchoredSupportAnswerSchema>,
): SupportAnswer | undefined {
  function locate(source: string, values: z.infer<typeof quote>[]) {
    const result: SupportAnswer['sentenceQuotes'] = [];
    for (const value of values) {
      if ('start' in value) {
        result.push(value);
        continue;
      }
      const start = source.indexOf(value.text);
      if (start < 0 || source.lastIndexOf(value.text) !== start)
        return undefined;
      result.push({ text: value.text, start, end: start + value.text.length });
    }
    return result;
  }
  const sentenceQuotes = locate(claim, answer.sentenceQuotes),
    abstractQuotes = locate(inspected, answer.abstractQuotes);
  return sentenceQuotes && abstractQuotes
    ? { ...answer, sentenceQuotes, abstractQuotes }
    : undefined;
}
