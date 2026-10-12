import { expect, it, vi } from 'vitest';
import { ApplicationError } from '../../src/domain/errors.js';
import { generateDraft } from '../../src/workflows/academic-inbox/draft.js';
import type { DraftModel } from '../../src/workflows/academic-inbox/model.js';
import { email, project } from '../helpers/inbox.js';

const base = {
  email: email(),
  project: project(),
  mode: 'pretrained',
} as const;
const ok = { raw: '{"body":"x"}', usage: { retries: 0 } };
const modelOf = (generate: DraftModel['generate']): DraftModel => ({
  model: 'example-model',
  generate,
});

it('fails with PROVIDER_UNAVAILABLE when pretrained mode has no model', async () => {
  await expect(
    generateDraft({ ...base, signal: new AbortController().signal }),
  ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });
});

it('never falls back to the template when the model fails', async () => {
  const generate = vi
    .fn()
    .mockRejectedValue(new ApplicationError('PROVIDER_UNAVAILABLE'));
  await expect(
    generateDraft({
      ...base,
      model: modelOf(generate),
      signal: new AbortController().signal,
    }),
  ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });
});

it('reduces unknown model errors to PROVIDER_UNAVAILABLE without leaking details', async () => {
  const generate = vi.fn().mockRejectedValue(new Error('prompt text: secret'));
  const error = await generateDraft({
    ...base,
    model: modelOf(generate),
    signal: new AbortController().signal,
  }).catch((e: unknown) => e);
  expect(error).toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });
  expect((error as Error).message).not.toContain('secret');
});

it('propagates typed provider codes such as RATE_LIMITED', async () => {
  const generate = vi
    .fn()
    .mockRejectedValue(new ApplicationError('RATE_LIMITED'));
  await expect(
    generateDraft({
      ...base,
      model: modelOf(generate),
      signal: new AbortController().signal,
    }),
  ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
});

it('rejects invalid model output with OUTPUT_INVALID', async () => {
  for (const raw of ['not json', '{"body":"x","send":true}', '{"body":""}']) {
    const generate = vi.fn().mockResolvedValue({ ...ok, raw });
    await expect(
      generateDraft({
        ...base,
        model: modelOf(generate),
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: 'OUTPUT_INVALID' });
  }
});

it('throws before calling the model when already aborted', async () => {
  const generate = vi.fn().mockResolvedValue(ok);
  const controller = new AbortController();
  controller.abort();
  await expect(
    generateDraft({
      ...base,
      model: modelOf(generate),
      signal: controller.signal,
    }),
  ).rejects.toThrow();
  expect(generate).not.toHaveBeenCalled();
});

it('reports OPERATION_CANCELLED when aborted during generation', async () => {
  const controller = new AbortController();
  const generate = vi.fn().mockImplementation(async () => {
    controller.abort();
    return ok;
  });
  await expect(
    generateDraft({
      ...base,
      model: modelOf(generate),
      signal: controller.signal,
    }),
  ).rejects.toMatchObject({ code: 'OPERATION_CANCELLED' });
});

it('maps a provider error raised by an abort to OPERATION_CANCELLED', async () => {
  const controller = new AbortController();
  const generate = vi.fn().mockImplementation(async () => {
    controller.abort();
    throw new Error('AbortError');
  });
  await expect(
    generateDraft({
      ...base,
      model: modelOf(generate),
      signal: controller.signal,
    }),
  ).rejects.toMatchObject({ code: 'OPERATION_CANCELLED' });
});
