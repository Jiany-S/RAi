import type { EvaluationStrategy } from '../types.js';

/** Tests evaluation plumbing only; not a paper/email/collaborator baseline. */
export const syntheticParity: EvaluationStrategy<number, 'even' | 'odd'> = {
  id: 'synthetic-parity',
  version: '1',
  observeEvaluation: () => ({
    schemaVersion: 1,
    mode: 'synthetic',
    attemptsComplete: true,
    attempts: [],
  }),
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
