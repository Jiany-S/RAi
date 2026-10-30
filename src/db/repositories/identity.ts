import { randomUUID } from 'node:crypto';
import { and, eq, gt, sql } from 'drizzle-orm';
import type { createDatabase } from '../client.js';
import {
  browserSessions,
  identities,
  loginTransactions,
  users,
} from '../schema/identity.js';
import type { IdentityStore } from '../../identity/contracts.js';
import { ApplicationError } from '../../domain/errors.js';

export function createIdentityStore(
  db: ReturnType<typeof createDatabase>['db'],
): IdentityStore {
  return {
    async saveLogin(digest, stateDigest, encrypted, expiresAt) {
      await db.execute(sql`delete from ${loginTransactions} where ${loginTransactions.digest} in
        (select ${loginTransactions.digest} from ${loginTransactions} where ${loginTransactions.expiresAt}<now() limit 100)`);
      await db
        .insert(loginTransactions)
        .values({ digest, stateDigest, encrypted, expiresAt });
    },
    async consumeLogin(digest, stateDigest, now) {
      const [row] = await db
        .delete(loginTransactions)
        .where(
          and(
            eq(loginTransactions.digest, digest),
            eq(loginTransactions.stateDigest, stateDigest),
            gt(loginTransactions.expiresAt, now),
          ),
        )
        .returning();
      return row?.encrypted;
    },
    async resolveIdentity(identity) {
      return db.transaction(async (tx) => {
        // Serializes first-login races without ever linking on mutable email.
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify([identity.issuer, identity.subject])},0))`,
        );
        const [existing] = await tx
          .select({ id: users.id, status: users.status })
          .from(identities)
          .innerJoin(users, eq(users.id, identities.userId))
          .where(
            and(
              eq(identities.issuer, identity.issuer),
              eq(identities.subject, identity.subject),
            ),
          )
          .for('share', { of: users });
        if (existing) {
          if (existing.status !== 'active')
            throw new ApplicationError('UNAUTHORIZED');
          return { subject: existing.id };
        }
        const id = randomUUID();
        await tx.insert(users).values({ id });
        await tx.insert(identities).values({ ...identity, userId: id });
        return { subject: id };
      });
    },
    async createSession(digest, csrfDigest, actor, expiresAt, idleExpiresAt) {
      await db.transaction(async (tx) => {
        await tx.execute(sql`delete from ${browserSessions} where ${browserSessions.digest} in
          (select ${browserSessions.digest} from ${browserSessions} where ${browserSessions.expiresAt}<now() limit 100)`);
        const [user] = await tx
          .select()
          .from(users)
          .where(and(eq(users.id, actor.subject), eq(users.status, 'active')))
          .for('share');
        if (!user) throw new ApplicationError('UNAUTHORIZED');
        await tx.insert(browserSessions).values({
          digest,
          csrfDigest,
          userId: actor.subject,
          expiresAt,
          idleExpiresAt,
        });
      });
    },
    async session(digest, now, idle) {
      return db.transaction(async (tx) => {
        const [session] = await tx
          .select({
            subject: users.id,
            csrfDigest: browserSessions.csrfDigest,
            expiresAt: browserSessions.expiresAt,
          })
          .from(browserSessions)
          .innerJoin(users, eq(users.id, browserSessions.userId))
          .where(
            and(
              eq(browserSessions.digest, digest),
              eq(users.status, 'active'),
              gt(browserSessions.expiresAt, now),
              gt(browserSessions.idleExpiresAt, now),
            ),
          )
          .for('share', { of: users });
        if (!session) return undefined;
        const [updated] = await tx
          .update(browserSessions)
          .set({
            idleExpiresAt: new Date(
              Math.min(idle.getTime(), session.expiresAt.getTime()),
            ),
          })
          .where(
            and(
              eq(browserSessions.digest, digest),
              gt(browserSessions.idleExpiresAt, now),
            ),
          )
          .returning({ digest: browserSessions.digest });
        return updated
          ? {
              subject: session.subject,
              csrfDigest: session.csrfDigest,
              expiresAt: session.expiresAt,
            }
          : undefined;
      });
    },
    async revokeSession(digest) {
      await db
        .delete(browserSessions)
        .where(eq(browserSessions.digest, digest));
    },
  };
}
