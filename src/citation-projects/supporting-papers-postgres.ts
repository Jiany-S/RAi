import { createHash } from 'node:crypto';
import { and, eq, isNull, isNotNull, sql } from 'drizzle-orm';
import type { createDatabase } from '../db/client.js';
import { users } from '../db/schema/identity.js';
import {
  citationProjects as projects,
  citationSupportingPapers as papers,
  citationAssets as assets,
} from '../db/schema/citation-projects.js';
import { CitationProjectError } from './contracts.js';
import type {
  SupportingPaperRepository,
  SupportingPaper,
} from './supporting-papers.js';

export const paperMetadata = {
  id: papers.id,
  filename: papers.filename,
  rawHash: papers.rawHash,
  byteLength: papers.byteLength,
  identity: papers.identity,
  projection: papers.projection,
  createdAt: papers.createdAt,
};
export const paperDto = (
  row: Omit<SupportingPaper, 'createdAt'> & { createdAt: Date },
): SupportingPaper => ({ ...row, createdAt: row.createdAt.toISOString() });
export function createPostgresSupportingPapers(
  db: ReturnType<typeof createDatabase>['db'],
): SupportingPaperRepository {
  const live = (owner: string, id: string) =>
    and(
      eq(projects.ownerId, owner),
      eq(projects.id, id),
      isNull(projects.deletedAt),
    );
  return {
    async list(owner, id, signal) {
      if (signal.aborted) throw new CitationProjectError('CANCELLED');
      return db.transaction(async (tx) => {
        const [project] = await tx
          .select()
          .from(projects)
          .where(live(owner, id))
          .for('share');
        if (!project) throw new CitationProjectError('NOT_FOUND');
        const rows = await tx
          .select(paperMetadata)
          .from(papers)
          .where(
            and(
              eq(papers.ownerId, owner),
              eq(papers.projectId, id),
              isNull(papers.removedAt),
            ),
          );
        return {
          sourceGeneration: project.sourceGeneration,
          papers: rows.map(paperDto),
        };
      });
    },
    async mutate(owner, id, fence, change, signal) {
      try {
        await db.transaction(async (tx) => {
          await tx.execute(sql`set local lock_timeout='1000ms'`);
          await tx.execute(sql`set local statement_timeout='5000ms'`);
          const key = createHash('sha256')
            .update('rai-citation-owner:' + owner)
            .digest()
            .readBigInt64BE(0)
            .toString();
          await tx.execute(sql`select pg_advisory_xact_lock(${key}::bigint)`);
          const [user] = await tx
            .select()
            .from(users)
            .where(and(eq(users.id, owner), eq(users.status, 'active')))
            .for('share');
          if (!user) throw new CitationProjectError('UNAUTHORIZED');
          const [project] = await tx
            .select()
            .from(projects)
            .where(live(owner, id))
            .for('update');
          if (!project) throw new CitationProjectError('NOT_FOUND');
          if (
            project.version !== fence.expectedVersion ||
            project.activeSnapshotId !== fence.snapshotId ||
            project.sourceGeneration !== fence.sourceGeneration
          )
            throw new CitationProjectError('VERSION_CONFLICT');
          const rows = await tx
            .select()
            .from(papers)
            .where(and(eq(papers.ownerId, owner), eq(papers.projectId, id)));
          if (
            change.removeId &&
            !rows.some((p) => p.id === change.removeId && !p.removedAt)
          )
            throw new CitationProjectError('NOT_FOUND');
          if (change.add) {
            const [usage] = await tx
              .select({
                bytes: sql<string>`coalesce(sum(octet_length(${assets.data})),0)::text`,
              })
              .from(assets)
              .where(eq(assets.ownerId, owner));
            const [supportUsage] = await tx
              .select({
                bytes: sql<string>`coalesce(sum(octet_length(${papers.data})),0)::text`,
              })
              .from(papers)
              .where(eq(papers.ownerId, owner));
            if (rows.length >= 50)
              await tx
                .delete(papers)
                .where(
                  and(
                    eq(papers.ownerId, owner),
                    eq(papers.projectId, id),
                    isNotNull(papers.removedAt),
                  ),
                );
            if (
              rows.filter((p) => !p.removedAt && p.id !== change.removeId)
                .length >= 10 ||
              Number(usage?.bytes ?? 0) +
                Number(supportUsage?.bytes ?? 0) +
                -(
                  rows.find((p) => p.id === change.removeId)?.data?.length ?? 0
                ) +
                change.add.byteLength >
                100 * 1024 * 1024
            )
              throw new CitationProjectError('QUOTA_EXCEEDED');
            const p = change.add;
            if (
              p.bytes.length !== p.byteLength ||
              createHash('sha256').update(p.bytes).digest('hex') !== p.rawHash
            )
              throw new CitationProjectError('INVALID_INPUT');
            await tx.insert(papers).values({
              id: p.id,
              ownerId: owner,
              projectId: id,
              filename: p.filename,
              rawHash: p.rawHash,
              byteLength: p.byteLength,
              data: Buffer.from(p.bytes),
              identity: p.identity,
              projection: p.projection,
              createdAt: new Date(p.createdAt),
            });
          }
          if (change.removeId)
            await tx
              .update(papers)
              .set({ removedAt: new Date(), data: null })
              .where(
                and(
                  eq(papers.ownerId, owner),
                  eq(papers.projectId, id),
                  eq(papers.id, change.removeId),
                ),
              );
          if (signal.aborted) throw new CitationProjectError('CANCELLED');
          await tx
            .update(projects)
            .set({
              sourceGeneration: project.sourceGeneration + 1,
              version: project.version + 1,
              updatedAt: new Date(),
            })
            .where(live(owner, id));
        });
      } catch (error) {
        if (error instanceof CitationProjectError) throw error;
        throw new CitationProjectError(
          signal.aborted ? 'CANCELLED' : 'STORAGE_UNAVAILABLE',
        );
      }
    },
  };
}
