import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createPlatform } from '../../src/platform.js';
import { createProjectService } from '../../src/domain/project-profile/service.js';
import { requireActor } from '../../src/domain/context.js';
import { ApplicationError } from '../../src/domain/errors.js';
import { externalText } from '../../src/security/input.js';
import { createEmailImportWorkflow } from '../../src/email/service.js';
import type { Email, EmailRepository } from '../../src/email/repository.js';
import { memoryRepository } from './platform.js';
export const fixture = readFileSync('evals/fixtures/eml/research.eml', 'utf8');
export function eml(
  subject = 'Microscopy manuscript deadline',
  body = 'Please review the cell segmentation dataset.',
  headers = '',
) {
  return `From: Synthetic Researcher <researcher@example.invalid>\nTo: pi@example.invalid\nMessage-ID: <synthetic-1@example.invalid>\nSubject: ${subject}\nMIME-Version: 1.0\nContent-Type: text/plain; charset=utf-8\nContent-Transfer-Encoding: 8bit\n${headers ? headers + '\n' : ''}\n${body}`;
}
/** Explicit test double. Production persistence uses PostgreSQL transactions. */
export function emailHarness() {
  const projectsRepository = memoryRepository();
  const projects = createProjectService(projectsRepository);
  const emails = new Map<string, Email>();
  const links = new Set<string>();
  const repository: EmailRepository = {
    async import(context, input) {
      const actor = requireActor(context);
      const project = await projects.get(context, {
        projectId: input.projectId,
      });
      context.signal.throwIfAborted();
      if (input.authorized !== true)
        throw new ApplicationError('INVALID_INPUT');
      if (project.version !== input.projectVersion)
        throw new ApplicationError('STALE_PROJECT');
      const key = actor.subject + ':' + input.identityHash;
      let email = emails.get(key);
      const duplicate = !!email;
      if (!email) {
        const reference = 'eml:' + input.identityHash;
        email = {
          id: randomUUID(),
          contentHash: input.contentHash,
          subject: externalText(input.subject, reference),
          body: externalText(input.body, reference),
          source: {
            kind: 'eml',
            reference,
            recordedAt: new Date().toISOString(),
            locator: 'manual-authorized-import',
          },
        };
        emails.set(key, email);
      }
      links.add(actor.subject + ':' + project.id + ':' + email.id);
      return { email: structuredClone(email), duplicate };
    },
    async getOwned(owner, project, id) {
      if (!links.has(owner + ':' + project + ':' + id)) return undefined;
      return structuredClone(
        [...emails.values()].find((email) => email.id === id),
      );
    },
  };
  const workflow = createEmailImportWorkflow(projects, repository);
  const platform = createPlatform(projects, {
    workflows: { importEmail: workflow },
    timeoutMs: 1000,
    metrics: { record() {} },
  });
  return { platform, projects, projectsRepository, repository, workflow };
}
