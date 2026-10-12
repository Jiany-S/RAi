import type { z } from 'zod';
import { ApplicationError } from '../../domain/errors.js';
import type { Project } from '../../domain/project-profile/contracts.js';
import type { emailSchema, usageSchema } from '../contracts.js';
import { buildDraftPrompt, parseDraftOutput } from './model.js';
import type { DraftModel } from './model.js';
import { renderTemplateDraft } from './template.js';

export interface GeneratedDraft {
  text: string;
  usage: z.infer<typeof usageSchema>;
}

/**
 * Pure orchestration. The two modes are never substituted for each other: a missing or failing
 * model is an error, not a reason to quietly return the offline template.
 */
export async function generateDraft(input: {
  mode: 'pretrained' | 'offline_template';
  email: Pick<z.infer<typeof emailSchema>, 'subject' | 'body'>;
  project: Pick<Project, 'title' | 'aims' | 'methods'>;
  model?: DraftModel | undefined;
  signal: AbortSignal;
}): Promise<GeneratedDraft> {
  const { mode, email, project, model, signal } = input;
  signal.throwIfAborted();
  if (mode === 'offline_template')
    return {
      text: renderTemplateDraft({ email, project }),
      usage: { provider: 'offline_template', retries: 0 },
    };
  if (!model) throw new ApplicationError('PROVIDER_UNAVAILABLE');
  let result: Awaited<ReturnType<DraftModel['generate']>>;
  try {
    result = await model.generate(
      { signal },
      buildDraftPrompt({ email, project }),
    );
  } catch (error) {
    if (signal.aborted) throw new ApplicationError('OPERATION_CANCELLED');
    // Provider errors are reduced to a code; raw messages may echo prompts or credentials.
    throw error instanceof ApplicationError
      ? error
      : new ApplicationError('PROVIDER_UNAVAILABLE');
  }
  if (signal.aborted) throw new ApplicationError('OPERATION_CANCELLED');
  const { body } = parseDraftOutput(result.raw);
  const { inputTokens, outputTokens, costUsd, retries } = result.usage;
  // Only measured values are reported; absent counts stay absent.
  return {
    text: body,
    usage: {
      provider: 'pretrained',
      model: model.model,
      retries,
      ...(inputTokens !== undefined ? { inputTokens } : {}),
      ...(outputTokens !== undefined ? { outputTokens } : {}),
      ...(costUsd !== undefined ? { costUsd } : {}),
    },
  };
}
