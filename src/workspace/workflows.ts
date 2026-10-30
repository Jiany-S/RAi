import type { Platform } from '../platform.js';
import type { WorkspaceBackend } from './backend.js';
import { MemoryError } from '../domain/project-memory/contracts.js';

/** Reuses installed services; defaults make no paid inference or live discovery request. */
export function platformWorkspaceWorkflows(
  platform: Platform,
): Pick<WorkspaceBackend, 'run' | 'scoutEvent'> {
  return {
    async run(context, projectId, kind, input) {
      if (kind === 'radar')
        return platform.run(context, 'radar', {
          projectId,
          mode: 'offline',
          limit: 5,
        });
      if (kind === 'scout')
        return platform.run(context, 'scout', {
          projectId,
          expectedProjectVersion: input.expectedProjectVersion,
          mode: 'offline',
          strategy: 'deterministic',
          limit: 3,
        });
      if (!input.authorized || !input.eml)
        throw new MemoryError('INVALID_INPUT');
      const email = await platform.run(context, 'importEmail', {
        projectId,
        authorized: true,
        eml: input.eml,
      });
      const draft = await platform.run(context, 'draftReply', {
        projectId,
        emailId: email.email.id,
        expectedProjectVersion: input.expectedProjectVersion,
        mode: 'offline_template',
      });
      return { email, draft };
    },
    async scoutEvent(context, kind, input) {
      return kind === 'present'
        ? platform.scoutPresent(context, input)
        : platform.scoutFeedback(context, input);
    },
  };
}
