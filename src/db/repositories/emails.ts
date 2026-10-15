import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { createDatabase } from '../client.js';
import { importedEmails, projectEmails } from '../schema/emails.js';
import { projects } from '../schema/projects.js';
import { ApplicationError } from '../../domain/errors.js';
import { requireActor } from '../../domain/context.js';
import { emailSchema } from '../../workflows/contracts.js';
import { externalText } from '../../security/input.js';
import type { EmailRepository } from '../../email/repository.js';

export function createPostgresEmailRepository(
  db: ReturnType<typeof createDatabase>['db'],
): EmailRepository {
  return {
    async import(context, input) {
      const actor = requireActor(context);
      if (input.authorized !== true)
        throw new ApplicationError('INVALID_INPUT');
      context.signal.throwIfAborted();
      return db.transaction(async (tx) => {
        // Shared lock prevents profile edits while validating and linking an import.
        const [project] = await tx
          .select()
          .from(projects)
          .where(
            and(
              eq(projects.ownerId, actor.subject),
              eq(projects.id, input.projectId),
            ),
          )
          .limit(1)
          .for('share');
        context.signal.throwIfAborted();
        if (!project) throw new ApplicationError('PROJECT_NOT_FOUND');
        if (project.version !== input.projectVersion)
          throw new ApplicationError('STALE_PROJECT');
        const reference = 'eml:' + input.identityHash;
        const email = emailSchema.parse({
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
        });
        const inserted = await tx
          .insert(importedEmails)
          .values({
            id: email.id,
            ownerId: actor.subject,
            identityHash: input.identityHash,
            email,
          })
          .onConflictDoNothing({
            target: [importedEmails.ownerId, importedEmails.identityHash],
          })
          .returning();
        const [existing] = inserted.length
          ? inserted
          : await tx
              .select()
              .from(importedEmails)
              .where(
                and(
                  eq(importedEmails.ownerId, actor.subject),
                  eq(importedEmails.identityHash, input.identityHash),
                ),
              )
              .limit(1);
        if (!existing) throw new ApplicationError('INTERNAL_ERROR');
        context.signal.throwIfAborted();
        await tx
          .insert(projectEmails)
          .values({
            ownerId: actor.subject,
            projectId: project.id,
            emailId: existing.id,
            projectVersion: project.version,
            authorized: true,
          })
          .onConflictDoNothing();
        context.signal.throwIfAborted();
        return {
          email: emailSchema.parse(existing.email),
          duplicate: inserted.length === 0,
        };
      });
    },
    async getOwned(ownerId, projectId, emailId) {
      const [row] = await db
        .select({ email: importedEmails.email })
        .from(importedEmails)
        .innerJoin(
          projectEmails,
          and(
            eq(projectEmails.ownerId, importedEmails.ownerId),
            eq(projectEmails.emailId, importedEmails.id),
          ),
        )
        .where(
          and(
            eq(projectEmails.ownerId, ownerId),
            eq(projectEmails.projectId, projectId),
            eq(projectEmails.emailId, emailId),
          ),
        )
        .limit(1);
      return row ? emailSchema.parse(row.email) : undefined;
    },
  };
}
