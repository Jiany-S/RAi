import { ApplicationError } from '../domain/errors.js';
import { requireActor } from '../domain/context.js';
import type { ProjectService } from '../domain/project-profile/service.js';
import { validated } from '../domain/project-profile/service.js';
import { externalText } from '../security/input.js';
import { workflowInputs, workflowOutputs } from '../workflows/contracts.js';
import type { WorkflowBindings } from '../workflows/contracts.js';
import type { EmailRepository } from './repository.js';
import { parseEml } from './parse.js';
import { triage } from './triage.js';

export function createEmailImportWorkflow(
  projects: ProjectService,
  repository: EmailRepository,
): NonNullable<WorkflowBindings['importEmail']> {
  return async (context, suppliedProject, raw) => {
    const actor = requireActor(context);
    context.signal.throwIfAborted();
    const input = validated(workflowInputs.importEmail, raw);
    const project = await projects.get(context, { projectId: input.projectId });
    context.signal.throwIfAborted();
    if (
      project.ownerId !== actor.subject ||
      suppliedProject.id !== project.id ||
      suppliedProject.ownerId !== actor.subject
    )
      throw new ApplicationError('PROJECT_NOT_FOUND');
    if (suppliedProject.version !== project.version)
      throw new ApplicationError('STALE_PROJECT');
    const parsed = await parseEml(input.eml, context.signal);
    const classified = triage(parsed, project);
    context.signal.throwIfAborted();
    const stored = await repository.import(context, {
      projectId: project.id,
      projectVersion: project.version,
      authorized: true,
      identityHash: parsed.identityHash,
      contentHash: parsed.contentHash,
      subject: parsed.subject,
      body: parsed.body,
    });
    return workflowOutputs.importEmail.parse({
      projectId: project.id,
      projectVersion: project.version,
      ...stored,
      ...classified,
      explanation: externalText(
        classified.explanation,
        stored.email.source.reference,
      ),
      usage: {
        provider: 'deterministic_eml',
        retries: 0,
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
      },
    });
  };
}
