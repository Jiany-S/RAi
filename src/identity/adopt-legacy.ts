import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { createDatabase } from '../db/client.js';
import { identities, users, browserSessions } from '../db/schema/identity.js';
import { projects } from '../db/schema/projects.js';
import { connections } from '../db/schema/connections.js';
import { ApplicationError } from '../domain/errors.js';

export const legacyAdoptionInput = z.strictObject({
  issuer: z.url(),
  subject: z.string().min(1).max(512),
  currentUserId: z.uuid(),
  legacyOwnerId: z.uuid(),
  confirmLegacyOwnerId: z.uuid(),
});
/** Privileged operator-only function. No HTTP/MCP path. Never infer ownership from email. */
export async function adoptLegacyOwner(
  db: ReturnType<typeof createDatabase>['db'],
  input: unknown,
) {
  const data = legacyAdoptionInput.parse(input);
  if (
    data.legacyOwnerId !== data.confirmLegacyOwnerId ||
    data.legacyOwnerId === data.currentUserId
  )
    throw new ApplicationError('FORBIDDEN');
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify([data.issuer, data.subject])},0))`,
    );
    const [identity] = await tx
      .select()
      .from(identities)
      .where(
        and(
          eq(identities.issuer, data.issuer),
          eq(identities.subject, data.subject),
          eq(identities.userId, data.currentUserId),
        ),
      )
      .for('update');
    const [current] = await tx
      .select()
      .from(users)
      .where(and(eq(users.id, data.currentUserId), eq(users.status, 'active')))
      .for('update');
    const [alreadyClaimed] = await tx
      .select()
      .from(users)
      .where(eq(users.id, data.legacyOwnerId));
    const [legacyProject] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.ownerId, data.legacyOwnerId))
      .limit(1);
    const [newProject] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.ownerId, data.currentUserId))
      .limit(1);
    const [connection] = await tx
      .select({ id: connections.id })
      .from(connections)
      .where(eq(connections.ownerId, data.currentUserId))
      .limit(1);
    const links = await tx
      .select()
      .from(identities)
      .where(eq(identities.userId, data.currentUserId));
    if (
      !identity ||
      !current ||
      alreadyClaimed ||
      !legacyProject ||
      newProject ||
      connection ||
      links.length !== 1
    )
      throw new ApplicationError('CONNECTION_CONFLICT');
    await tx.insert(users).values({ id: data.legacyOwnerId });
    await tx
      .update(identities)
      .set({ userId: data.legacyOwnerId })
      .where(
        and(
          eq(identities.issuer, data.issuer),
          eq(identities.subject, data.subject),
          eq(identities.userId, data.currentUserId),
        ),
      );
    await tx
      .delete(browserSessions)
      .where(eq(browserSessions.userId, data.currentUserId));
    await tx
      .update(users)
      .set({ status: 'disabled' })
      .where(eq(users.id, data.currentUserId));
  });
  return { adopted: true };
}
