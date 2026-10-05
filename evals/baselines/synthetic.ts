import type { DecisionStrategy } from '../../src/decisioning/types.js';

/** Tests evaluation plumbing only; not a paper/email/collaborator baseline. */
export const syntheticParity: DecisionStrategy<number, 'even' | 'odd'> = {
  id: 'synthetic-parity',
  version: '1',
  async decide(input, context) {
    context.signal.throwIfAborted();
    if (!Number.isSafeInteger(input))
      throw new Error('INVALID_SYNTHETIC_INPUT');
    return {
      value: input % 2 === 0 ? 'even' : 'odd',
      confidence: 1,
      explanation: 'Deterministic integer parity.',
      sourceIds: [],
    };
  },
};
