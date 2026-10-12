import { expect, it, vi } from 'vitest';
import { generateDraft } from '../../src/workflows/academic-inbox/draft.js';
import type { DraftModel } from '../../src/workflows/academic-inbox/model.js';
import { renderTemplateDraft } from '../../src/workflows/academic-inbox/template.js';
import { usageSchema } from '../../src/workflows/contracts.js';
import { email, project } from '../helpers/inbox.js';

const signal = () => new AbortController().signal;
const base = { email: email(), project: project() };
function model(
  raw: string,
  usage: Awaited<ReturnType<DraftModel['generate']>>['usage'] = {
    retries: 1,
    inputTokens: 90,
    outputTokens: 30,
  },
): DraftModel & { generate: ReturnType<typeof vi.fn> } {
  return {
    model: 'example-model',
    generate: vi.fn().mockResolvedValue({ raw, usage }),
  };
}

it('renders the offline template with template usage and no model call', async () => {
  const m = model('{"body":"unused"}');
  const result = await generateDraft({
    ...base,
    mode: 'offline_template',
    model: m,
    signal: signal(),
  });
  expect(result.text).toBe(renderTemplateDraft(base));
  expect(result.usage).toEqual({ provider: 'offline_template', retries: 0 });
  expect(m.generate).not.toHaveBeenCalled();
});

it('uses the model body for pretrained mode and reports measured usage only', async () => {
  const result = await generateDraft({
    ...base,
    mode: 'pretrained',
    model: model('{"body":"Thanks for writing."}'),
    signal: signal(),
  });
  expect(result.text).toBe('Thanks for writing.');
  expect(result.usage).toEqual({
    provider: 'pretrained',
    model: 'example-model',
    retries: 1,
    inputTokens: 90,
    outputTokens: 30,
  });
  expect(usageSchema.safeParse(result.usage).success).toBe(true);
});

it('does not invent token counts or cost the model did not report', async () => {
  const { usage } = await generateDraft({
    ...base,
    mode: 'pretrained',
    model: model('{"body":"x"}', { retries: 0 }),
    signal: signal(),
  });
  expect(usage).toEqual({
    provider: 'pretrained',
    model: 'example-model',
    retries: 0,
  });
});

it('passes the abort signal and an untrusted-delimited prompt to the model', async () => {
  const m = model('{"body":"x"}');
  const controller = new AbortController();
  await generateDraft({
    ...base,
    mode: 'pretrained',
    model: m,
    signal: controller.signal,
  });
  const [ctx, prompt] = m.generate.mock.calls[0]!;
  expect(ctx.signal).toBe(controller.signal);
  expect(prompt.user).toContain('<untrusted_email>');
});
