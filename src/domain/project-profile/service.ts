import type { z } from 'zod';
import { ApplicationError } from '../errors.js';
import type { RequestContext } from '../context.js';
import { requireActor } from '../context.js';
import {
  profileSchema,
  projectSchema,
  projectIdSchema,
  updateProjectSchema,
  listProjectsSchema,
  projectPageSchema,
} from './contracts.js';
import type { Project, ProjectPage } from './contracts.js';
import type { ProjectRepository } from './repository.js';

export function validated<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new ApplicationError('INVALID_INPUT');
  return result.data;
}
export function createProjectService(repository: ProjectRepository) {
  return {
    async create(context: RequestContext, input: unknown): Promise<Project> {
      const actor = requireActor(context);
      context.signal.throwIfAborted();
      const profile = validated(profileSchema, input);
      const project = projectSchema.parse(
        await repository.create(actor.subject, profile),
      );
      if (project.ownerId !== actor.subject)
        throw new ApplicationError('INTERNAL_ERROR');
      return project;
    },
    async get(context: RequestContext, input: unknown): Promise<Project> {
      const actor = requireActor(context);
      context.signal.throwIfAborted();
      const { projectId } = validated(projectIdSchema, input);
      const project = await repository.get(actor.subject, projectId);
      if (!project || project.ownerId !== actor.subject)
        throw new ApplicationError('PROJECT_NOT_FOUND');
      return projectSchema.parse(project);
    },
    async list(context: RequestContext, input: unknown): Promise<ProjectPage> {
      const actor = requireActor(context);
      context.signal.throwIfAborted();
      const query = validated(listProjectsSchema, input);
      const rows = await repository.list(actor.subject, {
        ...query,
        limit: query.limit + 1,
      });
      if (rows.some((row) => row.ownerId !== actor.subject))
        throw new ApplicationError('INTERNAL_ERROR');
      const more = rows.length > query.limit;
      const projects = rows.slice(0, query.limit);
      const nextCursor = more ? projects.at(-1)?.id : undefined;
      return projectPageSchema.parse({
        projects,
        ...(nextCursor ? { nextCursor } : {}),
      });
    },
    async update(
      context: RequestContext,
      idInput: unknown,
      input: unknown,
    ): Promise<Project> {
      const actor = requireActor(context);
      context.signal.throwIfAborted();
      const { projectId } = validated(projectIdSchema, idInput);
      const { expectedVersion, ...profile } = validated(
        updateProjectSchema,
        input,
      );
      const existing = await repository.get(actor.subject, projectId);
      if (!existing || existing.ownerId !== actor.subject)
        throw new ApplicationError('PROJECT_NOT_FOUND');
      context.signal.throwIfAborted();
      const updated = await repository.update(
        actor.subject,
        projectId,
        expectedVersion,
        profile,
      );
      if (!updated) throw new ApplicationError('VERSION_CONFLICT');
      if (updated.ownerId !== actor.subject)
        throw new ApplicationError('INTERNAL_ERROR');
      return projectSchema.parse(updated);
    },
  };
}
export type ProjectService = ReturnType<typeof createProjectService>;
