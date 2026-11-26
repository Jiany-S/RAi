import { normalizeText } from '../inject/metadata.js';
import type { MaskGold } from './schema.js';

export function citationIntent(
  sentence: string,
): MaskGold['targets'][number]['intent'] {
  const words = ` ${normalizeText(sentence)} `;
  const includes = (phrases: readonly string[]) =>
    phrases.some((phrase) => words.includes(` ${phrase} `));
  if (
    includes([
      'dataset',
      'datasets',
      'benchmark',
      'benchmarks',
      'corpus',
      'corpora',
    ])
  )
    return 'dataset';
  if (includes(['we use', 'following', 'based on'])) return 'method';
  if (includes(['compared with', 'compared to', 'outperforms']))
    return 'comparison';
  return 'background';
}
