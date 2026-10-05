import type { RunContext } from '../observability/context.js';
import type { UntrustedInput } from '../security/input.js';

export interface DecisionContext extends RunContext {
  readonly signal: AbortSignal;
}

export interface Decision<T> {
  readonly value: T;
  readonly confidence: number;
  readonly explanation: string;
  readonly sourceIds: readonly string[];
}

export interface DecisionStrategy<TInput, TOutput> {
  readonly id: string;
  readonly version: string;
  /** Providers must enforce budgets, cancellation, and output validation.
   * Decisions propose results; they do not authorize consequential actions.
   */
  decide(input: TInput, context: DecisionContext): Promise<Decision<TOutput>>;
}

export type ExternalDecisionInput = UntrustedInput;
