import {
  BedrockRuntimeClient,
  ConverseCommand,
} from '@aws-sdk/client-bedrock-runtime';
import type { ConverseCommandOutput } from '@aws-sdk/client-bedrock-runtime';
import { ApplicationError } from '../../domain/errors.js';
import type { DraftModel } from './model.js';

/** Minimal client surface so tests can inject a fake without network access. */
export interface BedrockConverseClient {
  send(
    command: ConverseCommand,
    options?: { abortSignal?: AbortSignal },
  ): Promise<ConverseCommandOutput>;
}

export const MAX_BEDROCK_RETRIES = 5;
const RETRYABLE = new Set([
  'ThrottlingException',
  'ServiceUnavailableException',
  'InternalServerException',
  'ModelNotReadyException',
]);
const BACKOFF_BASE_MS = 200;
const BACKOFF_CAP_MS = 2_000;

function sleepUnlessAborted(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted)
      return reject(new ApplicationError('OPERATION_CANCELLED'));
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new ApplicationError('OPERATION_CANCELLED'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * DraftModel over the Bedrock Converse API. The model is chosen by ID from configuration, so a
 * stronger model can be evaluated without code changes. No prompt, output or raw error is logged
 * or surfaced: failures map to coarse ApplicationError codes only.
 */
export function createBedrockDraftModel(options: {
  client: BedrockConverseClient;
  modelId: string | undefined;
  maxTokens?: number;
  /** Injected for tests; defaults to a real abortable timer. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}): DraftModel {
  const modelId = options.modelId?.trim();
  if (!modelId) throw new ApplicationError('PROVIDER_UNAVAILABLE');
  const maxTokens = options.maxTokens ?? 1024;
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 8192)
    throw new ApplicationError('INVALID_INPUT');
  const sleep = options.sleep ?? sleepUnlessAborted;
  return {
    model: modelId,
    async generate({ signal }, prompt) {
      const command = new ConverseCommand({
        modelId,
        system: [{ text: prompt.system }],
        messages: [{ role: 'user', content: [{ text: prompt.user }] }],
        inferenceConfig: { maxTokens, temperature: 0 },
      });
      for (let retries = 0; ; retries++) {
        if (signal.aborted) throw new ApplicationError('OPERATION_CANCELLED');
        let response: ConverseCommandOutput;
        try {
          response = await options.client.send(command, {
            abortSignal: signal,
          });
        } catch (error) {
          if (signal.aborted) throw new ApplicationError('OPERATION_CANCELLED');
          const name = error instanceof Error ? error.name : '';
          if (!RETRYABLE.has(name) || retries >= MAX_BEDROCK_RETRIES)
            throw new ApplicationError('PROVIDER_UNAVAILABLE');
          await sleep(
            Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** retries),
            signal,
          );
          continue;
        }
        const raw = (response.output?.message?.content ?? [])
          .map((block) => block.text ?? '')
          .join('');
        if (!raw) throw new ApplicationError('OUTPUT_INVALID');
        const { inputTokens, outputTokens } = response.usage ?? {};
        return {
          raw,
          usage: {
            retries,
            ...(typeof inputTokens === 'number' ? { inputTokens } : {}),
            ...(typeof outputTokens === 'number' ? { outputTokens } : {}),
            // Cost is unknown: Converse reports tokens only, so costUsd stays absent.
          },
        };
      }
    },
  };
}

/**
 * Enables pretrained mode only when BEDROCK_DRAFT_MODEL_ID is set. Credentials come from the
 * standard AWS credential chain; this module never reads or stores keys.
 */
export function createBedrockDraftModelFromEnv(
  env: Record<string, string | undefined> = process.env,
): DraftModel {
  const region = env.AWS_REGION?.trim();
  return createBedrockDraftModel({
    modelId: env.BEDROCK_DRAFT_MODEL_ID,
    client: new BedrockRuntimeClient({
      maxAttempts: 1,
      ...(region ? { region } : {}),
    }),
  });
}
