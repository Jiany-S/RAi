import { and, desc, eq, isNull, ne, or, sql } from 'drizzle-orm';
import type { createDatabase } from '../db/client.js';
import { users } from '../db/schema/identity.js';
import {
  citationProjects as projects,
  citationDocumentSnapshots as snapshots,
  citationAssets as assets,
  citationReviewCheckpoints as checkpoints,
} from '../db/schema/citation-projects.js';
import type { ReviewJournal } from './review-journal.js';
import { OwnedReviewError } from './review-contracts.js';

type Database = ReturnType<typeof createDatabase>['db'];
const live = (ownerId: string, projectId: string) =>
  and(
    eq(projects.ownerId, ownerId),
    eq(projects.id, projectId),
    isNull(projects.deletedAt),
  );
const stop = (signal: AbortSignal) => {
  if (signal.aborted) throw new OwnedReviewError('CANCELLED');
};

const checkpointBudget = {
  totalMs: 4000,
  statementMs: 1000,
  lockMs: 750,
};

export function createPostgresReviewJournal(
  db: Database,
  now: () => number = () => performance.now(),
): ReviewJournal {
  return {
    async save(actor, checkpoint, signal) {
      stop(signal);
      if (
        checkpoint.savedBy !== actor.subject ||
        !Number.isSafeInteger(checkpoint.saveSequence) ||
        checkpoint.saveSequence < 1 ||
        Buffer.byteLength(JSON.stringify(checkpoint)) > 900000
      )
        throw new OwnedReviewError('REVIEW_STORAGE_LIMIT');
      // Keep SQL work below the host's five-second automatic acknowledgment wait.
      const deadline = now() + checkpointBudget.totalMs;
      await db.transaction(async (tx) => {
        let statementMs = 0;
        const remaining = () => {
          stop(signal);
          const milliseconds = Math.floor(deadline - now());
          if (milliseconds < 1)
            throw new OwnedReviewError('REVIEW_STORAGE_UNAVAILABLE');
          return milliseconds;
        };
        const query = async <T>(action: () => PromiseLike<T>) => {
          const available = remaining();
          if (!statementMs || statementMs > available) {
            // Reserve part of the remaining time for this configuration round trip.
            const next = Math.min(
              checkpointBudget.statementMs,
              Math.max(1, Math.floor(available / 2)),
            );
            await tx.execute(
              sql`select set_config('statement_timeout',${String(next)},true),set_config('lock_timeout',${String(Math.min(checkpointBudget.lockMs, next))},true)`,
            );
            statementMs = next;
          }
          if (statementMs > remaining())
            throw new OwnedReviewError('REVIEW_STORAGE_UNAVAILABLE');
          const result = await action();
          remaining();
          return result;
        };
        // Same lock order as intake: owner before project. Serialize per-owner storage admission.
        const [owner] = await query(() =>
          tx
            .select({ status: users.status })
            .from(users)
            .where(eq(users.id, actor.subject))
            .for('update'),
        );
        if (owner?.status !== 'active')
          throw new OwnedReviewError('OWNED_REVIEW_STALE');
        const [project] = await query(() =>
          tx
            .select()
            .from(projects)
            .where(live(actor.subject, checkpoint.projectId))
            .for('update'),
        );
        if (
          !project ||
          project.activeSnapshotId !== checkpoint.snapshotId ||
          (project.sourceGeneration ?? 0) !==
            (checkpoint.source.sourceGeneration ?? 0)
        )
          throw new OwnedReviewError('OWNED_REVIEW_STALE');
        const [source] = await query(() =>
          tx
            .select({
              derivedHash: snapshots.derivedHash,
              rawHash: assets.rawHash,
            })
            .from(snapshots)
            .innerJoin(
              assets,
              and(
                eq(assets.id, snapshots.assetId),
                eq(assets.ownerId, snapshots.ownerId),
                eq(assets.projectId, snapshots.projectId),
              ),
            )
            .where(
              and(
                eq(snapshots.ownerId, actor.subject),
                eq(snapshots.projectId, project.id),
                eq(snapshots.id, checkpoint.snapshotId),
              ),
            ),
        );
        if (
          !source ||
          source.rawHash !== checkpoint.rawHash ||
          source.derivedHash !== checkpoint.derivedHash
        )
          throw new OwnedReviewError('OWNED_REVIEW_STALE');
        const [previous] = await query(() =>
          tx
            .select()
            .from(checkpoints)
            .where(
              and(
                eq(checkpoints.ownerId, actor.subject),
                eq(checkpoints.reviewId, checkpoint.reviewId),
              ),
            ),
        );
        if (
          previous &&
          (previous.projectId !== project.id ||
            previous.snapshotId !== checkpoint.snapshotId ||
            previous.revision !== checkpoint.revision)
        )
          throw new OwnedReviewError('OWNED_REVIEW_STALE');
        // A delayed write can acquire these locks after a newer save has committed.
        if (
          previous &&
          (checkpoint.saveSequence <= (previous.artifact.saveSequence ?? 0) ||
            checkpoint.report.coverage.assessed <
              previous.artifact.report.coverage.assessed)
        )
          throw new OwnedReviewError('REVIEW_STORAGE_SUPERSEDED');
        // Reads already reject retired snapshots and hashes. Reclaim only this
        // owned project's unreadable checkpoints under the same intake locks,
        // so replacing a draft cannot exhaust its report slots or owner bytes.
        await query(() =>
          tx
            .delete(checkpoints)
            .where(
              and(
                eq(checkpoints.ownerId, actor.subject),
                eq(checkpoints.projectId, project.id),
                or(
                  ne(checkpoints.snapshotId, checkpoint.snapshotId),
                  ne(checkpoints.rawHash, source.rawHash),
                  ne(checkpoints.derivedHash, checkpoint.derivedHash),
                  sql`coalesce((${checkpoints.artifact}->'source'->>'sourceGeneration')::integer,0)<>${project.sourceGeneration ?? 0}`,
                ),
              ),
            ),
        );
        const [usage] = await query(() =>
          tx
            .select({
              bytes: sql<number>`coalesce(sum(octet_length(${checkpoints.artifact}::text)),0)::int`,
              count: sql<number>`count(*) filter (where ${checkpoints.projectId}=${project.id})::int`,
            })
            .from(checkpoints)
            .where(eq(checkpoints.ownerId, actor.subject)),
        );
        const [sizes] = (
          await query(() =>
            tx.execute<{ incoming: number; previous: number }>(
              sql`select octet_length(${JSON.stringify(checkpoint)}::jsonb::text) as incoming, coalesce((select octet_length(artifact::text) from citation_review_checkpoints where owner_id=${actor.subject} and review_id=${checkpoint.reviewId}),0) as previous`,
            ),
          )
        ).rows;
        const serializedBytes = sizes!.incoming;
        const previousBytes = sizes!.previous;
        if (
          serializedBytes > 1048576 ||
          (!previous && (usage?.count ?? 0) >= 20) ||
          (usage?.bytes ?? 0) - previousBytes + serializedBytes > 10000000
        )
          throw new OwnedReviewError('REVIEW_STORAGE_LIMIT');
        await query(() =>
          tx
            .insert(checkpoints)
            .values({
              ownerId: actor.subject,
              projectId: project.id,
              documentId: project.documentId,
              snapshotId: checkpoint.snapshotId,
              reviewId: checkpoint.reviewId,
              revision: checkpoint.revision,
              rawHash: checkpoint.rawHash,
              derivedHash: checkpoint.derivedHash,
              artifact: checkpoint,
              savedAt: new Date(checkpoint.savedAt),
            })
            .onConflictDoUpdate({
              target: [checkpoints.ownerId, checkpoints.reviewId],
              set: {
                artifact: checkpoint,
                savedAt: new Date(checkpoint.savedAt),
              },
            }),
        );
      });
    },
    async list(actor, projectId, signal) {
      stop(signal);
      const rows = await db
        .select({
          reviewId: checkpoints.reviewId,
          revision: checkpoints.revision,
          snapshotId: checkpoints.snapshotId,
          savedAt: checkpoints.savedAt,
          current: sql<boolean>`${projects.activeSnapshotId}=${checkpoints.snapshotId} and ${projects.sourceGeneration}=coalesce((${checkpoints.artifact}->'source'->>'sourceGeneration')::integer,0)`,
          sourceDownloadAvailable: sql<boolean>`coalesce(${projects.activeSnapshotId}=${checkpoints.snapshotId} and ${projects.sourceGeneration}=coalesce((${checkpoints.artifact}->'source'->>'sourceGeneration')::integer,0) and jsonb_path_exists(${checkpoints.artifact}, '$ ? (@.schemaVersion == "rai-owned-review-checkpoint@2" && @.report.resolution.accepted > 0)'), false)`,
        })
        .from(checkpoints)
        .innerJoin(
          projects,
          and(
            eq(projects.id, checkpoints.projectId),
            eq(projects.ownerId, checkpoints.ownerId),
          ),
        )
        .where(
          and(
            live(actor.subject, projectId),
            eq(checkpoints.ownerId, actor.subject),
          ),
        )
        .orderBy(desc(checkpoints.savedAt))
        .limit(20);
      stop(signal);
      return rows.map((row) => ({
        ...row,
        savedAt: row.savedAt.toISOString(),
      }));
    },
    async read(actor, projectId, reviewId, signal) {
      stop(signal);
      const [row] = await db
        .select({ artifact: checkpoints.artifact })
        .from(checkpoints)
        .innerJoin(
          projects,
          and(
            eq(projects.id, checkpoints.projectId),
            eq(projects.ownerId, checkpoints.ownerId),
          ),
        )
        .innerJoin(
          snapshots,
          and(
            eq(snapshots.id, checkpoints.snapshotId),
            eq(snapshots.ownerId, checkpoints.ownerId),
            eq(snapshots.projectId, checkpoints.projectId),
          ),
        )
        .innerJoin(
          assets,
          and(
            eq(assets.id, snapshots.assetId),
            eq(assets.ownerId, snapshots.ownerId),
            eq(assets.projectId, snapshots.projectId),
          ),
        )
        .where(
          and(
            live(actor.subject, projectId),
            eq(checkpoints.ownerId, actor.subject),
            eq(checkpoints.reviewId, reviewId),
            eq(projects.activeSnapshotId, checkpoints.snapshotId),
            sql`${projects.sourceGeneration}=coalesce((${checkpoints.artifact}->'source'->>'sourceGeneration')::integer,0)`,
            eq(snapshots.derivedHash, checkpoints.derivedHash),
            eq(assets.rawHash, checkpoints.rawHash),
          ),
        );
      stop(signal);
      return row?.artifact;
    },
  };
}
