import type { EvaluationCase } from '../types.js';

export const smokeCases: readonly EvaluationCase<number, 'even' | 'odd'>[] = [
  {
    id: 'zero',
    input: 0,
    expected: 'even',
    split: 'development',
    provenance: 'synthetic',
  },
  {
    id: 'positive',
    input: 3,
    expected: 'odd',
    split: 'development',
    provenance: 'synthetic',
  },
  {
    id: 'negative',
    input: -2,
    expected: 'even',
    split: 'development',
    provenance: 'synthetic',
  },
  {
    id: 'larger',
    input: 17,
    expected: 'odd',
    split: 'development',
    provenance: 'synthetic',
  },
];
