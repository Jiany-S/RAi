import { randomUUID } from 'node:crypto';
import { and, eq, gt, lt, or, sql } from 'drizzle-orm';
import type { createDatabase } from '../client.js';
import {
  connectionConsents,
  connections,
  connectionTransactions,
} from '../schema/connections.js';
import { users } from '../schema/identity.js';
import { providerSchema, statusSchema } from '../../connections/contracts.js';
import type {
  ConnectionRecord,
  ConnectionStore,
} from '../../connections/contracts.js';
import { ApplicationError } from '../../domain/errors.js';

export function createConnectionStore(
  db: ReturnType<typeof createDatabase>['db'],
): ConnectionStore {
  const active = (owner: string) =>
    sql`exists(select 1 from ${users} where ${users.id}=${owner} and ${users.status}='active')`;
  const own = (owner: string, id: string) =>
    and(eq(connections.ownerId, owner), eq(connections.id, id), active(owner));
  const version = (
    owner: string,
    id: string,
    revision: number,
    epoch: number,
  ) =>
    and(
      own(owner, id),
      eq(connections.revision, revision),
      eq(connections.epoch, epoch),
    );
  const record = (row: typeof connections.$inferSelect): ConnectionRecord => ({
    ...row,
    provider: providerSchema.parse(row.provider),
    status: statusSchema.parse(row.status),
  });
  return {
    async create(row) {
      await db.transaction(async (tx) => {
        const [user] = await tx
          .select()
          .from(users)
          .where(and(eq(users.id, row.ownerId), eq(users.status, 'active')))
          .for('share');
        if (!user) throw new ApplicationError('UNAUTHORIZED');
        await tx.insert(connections).values(row);
      });
    },
    async get(owner, id) {
      const [row] = await db.select().from(connections).where(own(owner, id));
      return row ? record(row) : undefined;
    },
    async list(owner, after) {
      return (
        await db
          .select()
          .from(connections)
          .where(
            and(
              eq(connections.ownerId, owner),
              active(owner),
              after ? gt(connections.id, after) : undefined,
            ),
          )
          .orderBy(connections.id)
          .limit(50)
      ).map(record);
    },
    async saveTransaction(input) {
      await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(connections)
          .where(
            version(
              input.ownerId,
              input.connectionId,
              input.revision,
              input.epoch,
            ),
          )
          .for('update');
        if (!row || row.status === 'revoking')
          throw new ApplicationError('CONNECTION_CONFLICT');
        await tx.insert(connectionTransactions).values(input);
      });
    },
    async consumeTransaction(owner, sessionDigest, digest, now) {
      const [row] = await db
        .delete(connectionTransactions)
        .where(
          and(
            eq(connectionTransactions.ownerId, owner),
            eq(connectionTransactions.sessionDigest, sessionDigest),
            eq(connectionTransactions.digest, digest),
            gt(connectionTransactions.expiresAt, now),
            active(owner),
          ),
        )
        .returning();
      return row;
    },
    async activate(owner, id, revision, epoch, grant, encrypted, policy, now) {
      return db.transaction(async (tx) => {
        const [row] = await tx
          .update(connections)
          .set({
            accountId: grant.accountId,
            scopes: grant.scopes,
            status: 'active',
            encrypted,
            expiresAt: grant.expiresAt ? new Date(grant.expiresAt) : null,
            revision: revision + 1,
            epoch: epoch + 1,
            consentVersion: policy,
            consentAt: now,
            updatedAt: now,
            leaseId: null,
            leaseUntil: null,
            revokePending: false,
          })
          .where(
            and(
              version(owner, id, revision, epoch),
              sql`${connections.status}<>'revoking'`,
            ),
          )
          .returning();
        if (!row) return false;
        await tx.insert(connectionConsents).values({
          id: randomUUID(),
          ownerId: owner,
          connectionId: id,
          action: 'connect',
          scopes: grant.scopes,
          policyVersion: policy,
          recordedAt: now,
        });
        return true;
      });
    },
    async claimRefresh(owner, id, revision, epoch, lease, now) {
      const [row] = await db
        .update(connections)
        .set({ leaseId: lease, leaseUntil: new Date(now.getTime() + 30_000) })
        .where(
          and(
            version(owner, id, revision, epoch),
            eq(connections.status, 'active'),
            or(
              sql`${connections.leaseUntil} is null`,
              lt(connections.leaseUntil, now),
            ),
          ),
        )
        .returning();
      return !!row;
    },
    async finishRefresh(owner, id, revision, epoch, lease, update, now) {
      const [row] = await db
        .update(connections)
        .set({
          ...(update ?? {}),
          status: update ? 'active' : 'reconnect_required',
          // Pause on failure, retaining encrypted credentials only for reconnect/revocation.
          revision: revision + 1,
          updatedAt: now,
          leaseId: null,
          leaseUntil: null,
        })
        .where(
          and(
            version(owner, id, revision, epoch),
            eq(connections.status, 'active'),
            eq(connections.leaseId, lease),
            gt(connections.leaseUntil, now),
          ),
        )
        .returning();
      return !!row;
    },
    async disconnect(owner, id, now) {
      return db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(connections)
          .where(own(owner, id))
          .for('update');
        if (!row) return undefined;
        const [updated] = await tx
          .update(connections)
          .set({
            status: row.encrypted ? 'revoking' : 'revoked',
            revokePending: !!row.encrypted,
            revision: row.revision + 1,
            epoch: row.epoch + 1,
            leaseId: null,
            leaseUntil: null,
            updatedAt: now,
          })
          .where(own(owner, id))
          .returning();
        await tx
          .delete(connectionTransactions)
          .where(
            and(
              eq(connectionTransactions.ownerId, owner),
              eq(connectionTransactions.connectionId, id),
            ),
          );
        await tx.insert(connectionConsents).values({
          id: randomUUID(),
          ownerId: owner,
          connectionId: id,
          action: 'disconnect',
          scopes: row.scopes,
          policyVersion: row.consentVersion,
          recordedAt: now,
        });
        return record(updated!);
      });
    },
    async finishRevoke(owner, id, revision, epoch, now) {
      const [row] = await db
        .update(connections)
        .set({
          encrypted: null,
          status: 'revoked',
          revokePending: false,
          updatedAt: now,
          revision: revision + 1,
        })
        .where(
          and(
            version(owner, id, revision, epoch),
            eq(connections.status, 'revoking'),
          ),
        )
        .returning();
      return !!row;
    },
    async rotate(owner, id, revision, epoch, encrypted) {
      const [row] = await db
        .update(connections)
        .set({ encrypted, revision: revision + 1 })
        .where(
          and(
            version(owner, id, revision, epoch),
            sql`${connections.leaseId} is null`,
            sql`${connections.encrypted} is not null`,
          ),
        )
        .returning();
      return !!row;
    },
    async remove(owner, id) {
      return db.transaction(async (tx) => {
        await tx.execute(
          sql`select p.id from projects p where p.owner_id=${owner} and exists(select 1 from document_selections s join selected_documents d on d.owner_id=s.owner_id and d.id=s.document_id where s.owner_id=p.owner_id and s.project_id=p.id and d.connection_id=${id}) order by p.id for update`,
        );
        await tx.execute(
          sql`select id from users where id=${owner} for update`,
        );
        const [connection] = await tx
          .select()
          .from(connections)
          .where(own(owner, id))
          .for('update');
        if (
          !connection ||
          connection.status !== 'revoked' ||
          connection.revokePending
        )
          return false;
        await tx.execute(
          sql`delete from document_selections s using selected_documents d where s.owner_id=${owner} and d.owner_id=s.owner_id and s.document_id=d.id and d.connection_id=${id}`,
        );
        await tx.execute(
          sql`update selected_documents set current_revision=null,available=false where owner_id=${owner} and connection_id=${id}`,
        );
        await tx.execute(
          sql`delete from selected_document_versions v using selected_documents d where v.owner_id=${owner} and d.owner_id=v.owner_id and d.id=v.document_id and d.connection_id=${id}`,
        );
        await tx.execute(
          sql`delete from selected_documents where owner_id=${owner} and connection_id=${id}`,
        );
        const [row] = await tx
          .delete(connections)
          .where(
            and(
              own(owner, id),
              eq(connections.status, 'revoked'),
              eq(connections.revokePending, false),
            ),
          )
          .returning();
        return !!row;
      });
    },
  };
}
