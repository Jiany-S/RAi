export type ModelTier = 'small' | 'mid' | 'flagship';
export type ModelVendor = 'openai' | 'anthropic';
export interface CompletionRequest {
  tier: ModelTier;
  system: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  jsonSchema?: Record<string, unknown>;
  maxOutputTokens: number;
  signal?: AbortSignal;
}
export interface ModelUsage {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
}
export type CompletionResult =
  | {
      status: 'completed';
      text: string;
      model: string;
      usage: ModelUsage;
      usd: number;
    }
  | { status: 'budget-exhausted' }
  | {
      status: 'unavailable';
      reason:
        | 'invalid-input'
        | 'configuration'
        | 'cancelled'
        | 'timeout'
        | 'provider-error'
        | 'invalid-response';
    };
export interface ModelAdapter {
  complete(input: CompletionRequest): Promise<CompletionResult>;
}
export interface LedgerEntry {
  sequence: number;
  tier: ModelTier;
  vendor: ModelVendor;
  model: string;
  status: CompletionResult['status'];
  usage: ModelUsage | null;
  usd: number | null;
  reservedUsd: number;
}
export interface PaperModel extends ModelAdapter {
  ledger(): {
    entries: LedgerEntry[];
    spentUsd: number;
    committedUsd: number;
    capUsd: number;
  };
}
