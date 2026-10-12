import { expect, it, vi } from 'vitest';
import type {
  ConverseCommand,
  ConverseCommandOutput,
} from '@aws-sdk/client-bedrock-runtime';
import type { BedrockConverseClient } from '../../src/workflows/academic-inbox/bedrock.js';
import {
  MAX_BEDROCK_RETRIES,
  createBedrockDraftModel,
  createBedrockDraftModelFromEnv,
} from '../../src/workflows/academic-inbox/bedrock.js';
import {
  buildDraftPrompt,
  parseDraftOutput,
} from '../../src/workflows/academic-inbox/model.js';
import { email, project } from '../helpers/inbox.js';

const prompt = buildDraftPrompt({ email: email(), project: project() });
const signal = () => new AbortController().signal;
const noSleep = vi.fn(async () => {});
function reply(
  text: string,
  usage: { inputTokens?: number; outputTokens?: number } = {
    inputTokens: 120,
    outputTokens: 40,
  },
): ConverseCommandOutput {
  return {
    output: { message: { role: 'assistant', content: [{ text }] } },
    usage,
    stopReason: 'end_turn',
    metrics: { latencyMs: 1 },
    $metadata: {},
  } as ConverseCommandOutput;
}
function failure(name: string): Error {
  const error = new Error('secret provider detail do not leak');
  error.name = name;
  return error;
}
function modelWith(send: unknown, modelId = 'example-model') {
  return createBedrockDraftModel({
    client: { send: send as BedrockConverseClient['send'] },
    modelId,
    maxTokens: 512,
    sleep: noSleep,
  });
}

it('returns text, maps token usage and leaves cost absent', async () => {
  const send = vi.fn().mockResolvedValue(reply('{"body":"Thanks."}'));
  const model = modelWith(send);
  const result = await model.generate({ signal: signal() }, prompt);
  expect(model.model).toBe('example-model');
  expect(parseDraftOutput(result.raw)).toEqual({ body: 'Thanks.' });
  expect(result.usage).toEqual({
    retries: 0,
    inputTokens: 120,
    outputTokens: 40,
  });
  expect(result.usage).not.toHaveProperty('costUsd');
});

it('sends a Converse request with the configured model, prompt and abort signal', async () => {
  const send = vi.fn().mockResolvedValue(reply('{"body":"x"}'));
  const controller = new AbortController();
  await modelWith(send).generate({ signal: controller.signal }, prompt);
  const [command, options] = send.mock.calls[0] as [
    ConverseCommand,
    { abortSignal: AbortSignal },
  ];
  expect(command.input.modelId).toBe('example-model');
  expect(command.input.system).toEqual([{ text: prompt.system }]);
  expect(command.input.messages?.[0]?.content).toEqual([{ text: prompt.user }]);
  expect(command.input.inferenceConfig?.maxTokens).toBe(512);
  expect(options.abortSignal).toBe(controller.signal);
});

it('omits usage counts the response does not report', async () => {
  const send = vi.fn().mockResolvedValue(reply('{"body":"x"}', {}));
  const result = await modelWith(send).generate({ signal: signal() }, prompt);
  expect(result.usage).toEqual({ retries: 0 });
});

it('retries throttling then succeeds, counting retries with bounded backoff', async () => {
  const sleep = vi.fn<(ms: number) => Promise<void>>(async () => {});
  const send = vi
    .fn()
    .mockRejectedValueOnce(failure('ThrottlingException'))
    .mockRejectedValueOnce(failure('ServiceUnavailableException'))
    .mockResolvedValue(reply('{"body":"ok"}'));
  const model = createBedrockDraftModel({
    client: { send },
    modelId: 'm',
    sleep,
  });
  const result = await model.generate({ signal: signal() }, prompt);
  expect(result.usage.retries).toBe(2);
  expect(send).toHaveBeenCalledTimes(3);
  expect(sleep.mock.calls.map((c) => c[0])).toEqual([200, 400]);
});

it.each([
  'ThrottlingException',
  'ServiceUnavailableException',
  'InternalServerException',
  'ModelNotReadyException',
])('retries %s', async (name) => {
  const send = vi
    .fn()
    .mockRejectedValueOnce(failure(name))
    .mockResolvedValue(reply('{"body":"ok"}'));
  const result = await modelWith(send).generate({ signal: signal() }, prompt);
  expect(result.usage.retries).toBe(1);
});

it('stops after the retry budget and reports PROVIDER_UNAVAILABLE', async () => {
  const send = vi.fn().mockRejectedValue(failure('ThrottlingException'));
  await expect(
    modelWith(send).generate({ signal: signal() }, prompt),
  ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });
  expect(send).toHaveBeenCalledTimes(MAX_BEDROCK_RETRIES + 1);
});

it.each(['AccessDeniedException', 'ValidationException', 'SomethingElse'])(
  'does not retry %s',
  async (name) => {
    const send = vi.fn().mockRejectedValue(failure(name));
    await expect(
      modelWith(send).generate({ signal: signal() }, prompt),
    ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });
    expect(send).toHaveBeenCalledTimes(1);
  },
);

it('does not leak provider error details', async () => {
  const send = vi.fn().mockRejectedValue(failure('AccessDeniedException'));
  const error = await modelWith(send)
    .generate({ signal: signal() }, prompt)
    .catch((e: unknown) => e);
  expect(JSON.stringify(error)).not.toContain('secret provider detail');
  expect((error as Error).message).toBe('PROVIDER_UNAVAILABLE');
});

it('maps an abort during the call to OPERATION_CANCELLED without retrying', async () => {
  const controller = new AbortController();
  const send = vi.fn().mockImplementation(async () => {
    controller.abort();
    throw failure('AbortError');
  });
  await expect(
    modelWith(send).generate({ signal: controller.signal }, prompt),
  ).rejects.toMatchObject({ code: 'OPERATION_CANCELLED' });
  expect(send).toHaveBeenCalledTimes(1);
});

it('aborts the backoff wait instead of sleeping past the deadline', async () => {
  const controller = new AbortController();
  const send = vi.fn().mockRejectedValue(failure('ThrottlingException'));
  const model = createBedrockDraftModel({ client: { send }, modelId: 'm' });
  const pending = model.generate({ signal: controller.signal }, prompt);
  setTimeout(() => controller.abort(), 20);
  await expect(pending).rejects.toMatchObject({ code: 'OPERATION_CANCELLED' });
  expect(send).toHaveBeenCalledTimes(1);
});

it('does not call the client when already aborted', async () => {
  const send = vi.fn();
  const controller = new AbortController();
  controller.abort();
  await expect(
    modelWith(send).generate({ signal: controller.signal }, prompt),
  ).rejects.toMatchObject({ code: 'OPERATION_CANCELLED' });
  expect(send).not.toHaveBeenCalled();
});

it('rejects malformed model text via parseDraftOutput', async () => {
  const send = vi.fn().mockResolvedValue(reply('Here is your reply!'));
  const result = await modelWith(send).generate({ signal: signal() }, prompt);
  expect(() => parseDraftOutput(result.raw)).toThrowError(
    expect.objectContaining({ code: 'OUTPUT_INVALID' }),
  );
});

it('reports OUTPUT_INVALID when the response has no text', async () => {
  const send = vi.fn().mockResolvedValue({
    output: { message: { role: 'assistant', content: [] } },
    $metadata: {},
  });
  await expect(
    modelWith(send).generate({ signal: signal() }, prompt),
  ).rejects.toMatchObject({ code: 'OUTPUT_INVALID' });
});

it.each([undefined, '', '   '])(
  'is PROVIDER_UNAVAILABLE without a model id (%j)',
  (modelId) => {
    expect(() =>
      createBedrockDraftModel({ client: { send: vi.fn() }, modelId }),
    ).toThrowError(expect.objectContaining({ code: 'PROVIDER_UNAVAILABLE' }));
    expect(() =>
      createBedrockDraftModelFromEnv({ AWS_REGION: 'x' }),
    ).toThrowError(expect.objectContaining({ code: 'PROVIDER_UNAVAILABLE' }));
  },
);

it('rejects an invalid maxTokens', () => {
  for (const maxTokens of [0, 1.5, 100_000])
    expect(() =>
      createBedrockDraftModel({
        client: { send: vi.fn() },
        modelId: 'm',
        maxTokens,
      }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_INPUT' }));
});

it('builds a model from environment config without network access', () => {
  const model = createBedrockDraftModelFromEnv({
    BEDROCK_DRAFT_MODEL_ID: 'example-model-id',
    AWS_REGION: 'us-east-1',
  });
  expect(model.model).toBe('example-model-id');
});
