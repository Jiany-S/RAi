import { and, eq, lte, sql } from 'drizzle-orm';
import type { createDatabase } from '../client.js';
import { users, identities } from '../schema/identity.js';
import { mcpAuthorizations } from '../schema/mcp-authorizations.js';
import type { McpAuthorizationStore } from '../../mcp/oauth.js';
import { MCP_CLOCK_TOLERANCE_SECONDS } from '../../mcp/oauth.js';
import { ApplicationError } from '../../domain/errors.js';
import { createIdentityStore } from './identity.js';

export function createMcpAuthorizationStore(
  db: ReturnType<typeof createDatabase>['db'],
): McpAuthorizationStore {
  const identityStore = createIdentityStore(db);
  return {
    async authorize(identity, clientId, issuedAt) {
      // A validated OAuth identity can start in ChatGPT or the portal. Both use the same mapping.
      try {
        await identityStore.resolveIdentity(identity);
      } catch (error) {
        if (error instanceof ApplicationError && error.code === 'UNAUTHORIZED')
          return undefined;
        throw error;
      }
      return db.transaction(async (tx) => {
        const [user] = await tx
          .select({ id: users.id })
          .from(identities)
          .innerJoin(users, eq(users.id, identities.userId))
          .where(
            and(
              eq(identities.issuer, identity.issuer),
              eq(identities.subject, identity.subject),
              eq(users.status, 'active'),
            ),
          )
          .for('share', { of: users });
        // The identity mapping above uses the validated issuer/subject, never mutable email or a model field.
        if (!user) return undefined;
        await tx
          .insert(mcpAuthorizations)
          .values({ ownerId: user.id, clientId })
          .onConflictDoNothing();
        const [grant] = await tx
          .select()
          .from(mcpAuthorizations)
          .where(
            and(
              eq(mcpAuthorizations.ownerId, user.id),
              eq(mcpAuthorizations.clientId, clientId),
              eq(mcpAuthorizations.enabled, true),
              lte(mcpAuthorizations.notBefore, issuedAt),
            ),
          )
          .for('share');
        return grant ? { subject: user.id } : undefined;
      });
    },
    async list(actor) {
      const rows = await db
        .select({
          clientId: mcpAuthorizations.clientId,
          enabled: mcpAuthorizations.enabled,
          notBefore: mcpAuthorizations.notBefore,
        })
        .from(mcpAuthorizations)
        .innerJoin(users, eq(users.id, mcpAuthorizations.ownerId))
        .where(and(eq(users.id, actor.subject), eq(users.status, 'active')))
        .limit(20);
      return rows.map((r) => ({ ...r, notBefore: r.notBefore.toISOString() }));
    },
    async setEnabled(actor, clientId, enabled) {
      await db.transaction(async (tx) => {
        const [user] = await tx
          .select()
          .from(users)
          .where(and(eq(users.id, actor.subject), eq(users.status, 'active')))
          .for('share');
        if (!user) throw new ApplicationError('UNAUTHORIZED');
        // A token already accepted before revocation can have a future iat within
        // verifier tolerance. Fence beyond that entire integer-second window.
        const notBefore = new Date(
          (Math.floor(Date.now() / 1000) + MCP_CLOCK_TOLERANCE_SECONDS + 1) *
            1000,
        );
        await tx
          .insert(mcpAuthorizations)
          .values({ ownerId: actor.subject, clientId, enabled, notBefore })
          .onConflictDoUpdate({
            target: [mcpAuthorizations.ownerId, mcpAuthorizations.clientId],
            // Clock rollback and overlapping toggles cannot lower an old fence.
            set: {
              enabled,
              notBefore: sql`greatest(${mcpAuthorizations.notBefore}, ${notBefore})`,
            },
          });
      });
    },
  };
}
