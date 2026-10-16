import { ApplicationError } from '../../domain/errors.js';
import { requireActor } from '../../domain/context.js';
import { validated } from '../../domain/project-profile/service.js';
import type { ProjectService } from '../../domain/project-profile/service.js';
import type { EmailLookup } from '../../domain/email/lookup.js';
import { draftContentSchema } from '../../domain/approvals/content.js';
import { externalText } from '../../security/input.js';
import { usageSchema, workflowInputs, workflowOutputs } from '../contracts.js';
import type { WorkflowBindings } from '../contracts.js';
import type { createPostgresDraftRepository } from '../../db/repositories/drafts.js';
import { generateDraft } from './draft.js';
import type { DraftModel } from './model.js';

export function createInboxWorkflows(
  projects: ProjectService,
  emails: EmailLookup,
  drafts: ReturnType<typeof createPostgresDraftRepository>,
  model?: DraftModel,
): Pick<Required<WorkflowBindings>, 'draftReply' | 'reviewDraft'> {
  return {
    async draftReply(context, suppliedProject, raw) {
      const owner = requireActor(context).subject;
      const input = validated(workflowInputs.draftReply, raw);
      const project = await projects.get(context, {
        projectId: input.projectId,
      });
      context.signal.throwIfAborted();
      if (
        suppliedProject.id !== project.id ||
        suppliedProject.ownerId !== owner
      )
        throw new ApplicationError('PROJECT_NOT_FOUND');
      if (
        suppliedProject.version !== project.version ||
        project.version !== input.expectedProjectVersion
      )
        throw new ApplicationError('STALE_PROJECT');
      const email = await emails.getOwned(owner, project.id, input.emailId);
      context.signal.throwIfAborted();
      if (!email) throw new ApplicationError('EMAIL_NOT_FOUND');
      const generated = await generateDraft({
        email,
        project,
        signal: context.signal,
        mode: input.mode,
        model,
      });
      context.signal.throwIfAborted();
      if (
        !draftContentSchema.safeParse(generated.text).success ||
        !usageSchema.safeParse(generated.usage).success
      )
        throw new ApplicationError('OUTPUT_INVALID');
      const draft = await drafts.create(context, {
        projectId: project.id,
        projectVersion: project.version,
        emailId: email.id,
        content: generated.text,
        mode: input.mode,
        usage:
          input.mode === 'offline_template'
            ? {
                ...generated.usage,
                inputTokens: 0,
                outputTokens: 0,
                costUsd: 0,
              }
            : generated.usage,
      });
      return workflowOutputs.draftReply.parse({
        projectId: project.id,
        projectVersion: project.version,
        draftId: draft.id,
        emailId: email.id,
        content: externalText(draft.content, 'draft:' + draft.id),
        contentHash: draft.contentHash,
        status: 'pending_review',
        mode: draft.mode,
        expiresAt: draft.expiresAt.toISOString(),
        usage: draft.usage,
      });
    },
    async reviewDraft(context, suppliedProject, raw) {
      const input = validated(workflowInputs.reviewDraft, raw);
      const project = await projects.get(context, {
        projectId: input.projectId,
      });
      context.signal.throwIfAborted();
      if (
        suppliedProject.id !== project.id ||
        suppliedProject.ownerId !== requireActor(context).subject
      )
        throw new ApplicationError('PROJECT_NOT_FOUND');
      return workflowOutputs.reviewDraft.parse(
        await drafts.review(context, input),
      );
    },
  };
}
