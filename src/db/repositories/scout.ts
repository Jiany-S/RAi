import { randomUUID } from 'node:crypto';
import { and, eq, lt, inArray, asc } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { createDatabase } from '../client.js';
import { projects } from '../schema/projects.js';
import {
  scoutRuns,
  scoutSteps,
  scoutCandidates,
  scoutRecommendations,
  scoutResponses,
  scoutExposures,
  scoutExposureItems,
  scoutFeedback,
  scoutOutcomes,
} from '../schema/scout.js';
import { requireActor, type RequestContext } from '../../domain/context.js';
import { ApplicationError } from '../../domain/errors.js';
import { validated } from '../../domain/project-profile/service.js';
import {
  scoutRefSchema,
  scoutOutputSchema,
  scoutRunViewSchema,
  runMetadataSchema,
  storedStepSchema,
  presentationSchema,
  feedbackSchema,
  outcomeSchema,
  recommendationSetHash,
  hashRecord,
} from '../../scout/contracts.js';
import type { ScoutRepository, ScoutRef } from '../../scout/repository.js';

type Database = ReturnType<typeof createDatabase>['db'];
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
const RETENTION_MS = 90 * 86400000;
type Scoped = {
  ownerId: AnyPgColumn;
  projectId: AnyPgColumn;
  runId: AnyPgColumn;
};
const where = (t: Scoped, owner: string, ref: ScoutRef) =>
  and(
    eq(t.ownerId, owner),
    eq(t.projectId, ref.projectId),
    eq(t.runId, ref.runId),
  );
const runWhere = (owner: string, ref: ScoutRef) =>
  and(
    eq(scoutRuns.ownerId, owner),
    eq(scoutRuns.projectId, ref.projectId),
    eq(scoutRuns.id, ref.runId),
  );
async function storage<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ApplicationError) throw error;
    throw new ApplicationError('STORAGE_UNAVAILABLE');
  }
}

export function createPostgresScoutRepository(db: Database): ScoutRepository {
  async function lock(
    tx: Transaction,
    ctx: RequestContext,
    ref: ScoutRef,
    version?: number,
    allowExpired = false,
  ) {
    ctx.signal.throwIfAborted();
    const owner = requireActor(ctx).subject;
    const [project] = await tx
      .select()
      .from(projects)
      .where(and(eq(projects.ownerId, owner), eq(projects.id, ref.projectId)))
      .limit(1)
      .for('share');
    const [run] = await tx
      .select()
      .from(scoutRuns)
      .where(runWhere(owner, ref))
      .limit(1)
      .for('update');
    if (!project || !run || (!allowExpired && run.expiresAt <= new Date()))
      throw new ApplicationError('SCOUT_RUN_NOT_FOUND');
    if (
      version !== undefined &&
      (version !== project.version || version !== run.projectVersion)
    )
      throw new ApplicationError('STALE_PROJECT');
    ctx.signal.throwIfAborted();
    return { project, run, owner };
  }
  const repo: ScoutRepository = {
    begin(ctx, input) {
      return storage(() =>
        db.transaction(async (tx) => {
          const ownerId = requireActor(ctx).subject;
          const metadata = validated(runMetadataSchema, input.metadata);
          validated(scoutRefSchema, {
            projectId: input.projectId,
            runId: input.runId,
          });
          const [project] = await tx
            .select()
            .from(projects)
            .where(
              and(
                eq(projects.ownerId, ownerId),
                eq(projects.id, input.projectId),
              ),
            )
            .limit(1)
            .for('share');
          ctx.signal.throwIfAborted();
          if (!project) throw new ApplicationError('PROJECT_NOT_FOUND');
          if (project.version !== input.projectVersion)
            throw new ApplicationError('STALE_PROJECT');
          const now = new Date();
          if (!(input.deadlineAt > now))
            throw new ApplicationError('OPERATION_TIMEOUT');
          const rows = await tx
            .insert(scoutRuns)
            .values({
              id: input.runId,
              ownerId,
              projectId: input.projectId,
              projectVersion: input.projectVersion,
              correlationId: ctx.correlationId,
              status: 'running',
              startedAt: now,
              deadlineAt: input.deadlineAt,
              expiresAt: new Date(now.getTime() + RETENTION_MS),
              metadata,
            })
            .onConflictDoNothing()
            .returning();
          if (!rows.length) throw new ApplicationError('SCOUT_EVENT_CONFLICT');
          ctx.signal.throwIfAborted();
        }),
      );
    },
    step(ctx, ref, raw) {
      return storage(() =>
        db.transaction(async (tx) => {
          const payload = validated(storedStepSchema, raw);
          const { owner, run } = await lock(tx, ctx, ref);
          const [existing] = await tx
            .select()
            .from(scoutSteps)
            .where(
              and(
                where(scoutSteps, owner, ref),
                eq(scoutSteps.sequence, payload.sequence),
              ),
            )
            .limit(1);
          if (existing) {
            if (hashRecord(existing.payload) !== hashRecord(payload))
              throw new ApplicationError('SCOUT_EVENT_CONFLICT');
            return;
          }
          if (run.status !== 'running')
            throw new ApplicationError('SCOUT_EVENT_CONFLICT');
          await tx.insert(scoutSteps).values({
            ownerId: owner,
            ...ref,
            sequence: payload.sequence,
            parentSequence: payload.parentSequence,
            payload,
          });
          ctx.signal.throwIfAborted();
        }),
      );
    },
    finish(ctx, raw, transport) {
      return storage(() =>
        db.transaction(async (tx) => {
          let output = validated(scoutOutputSchema, raw);
          const ref = { projectId: output.projectId, runId: output.runId };
          const { owner, run, project } = await lock(tx, ctx, ref);
          if (run.status !== 'running') {
            if (run.output && hashRecord(run.output) === hashRecord(output))
              return run.output;
            throw new ApplicationError('SCOUT_EVENT_CONFLICT');
          }
          if (output.projectVersion !== run.projectVersion)
            throw new ApplicationError('OUTPUT_INVALID');
          if (project.version !== run.projectVersion)
            output = {
              ...output,
              status: 'stale_project',
              stopReason: 'stale_project',
              errorCode: 'STALE_PROJECT',
              recommendations: [],
              contentHash: recommendationSetHash([]),
              stale: true,
            };
          const candidates = new Map(
            output.considered.map((c) => [c.researcherId, c]),
          );
          for (const r of output.recommendations)
            if (!candidates.has(r.researcherId))
              throw new ApplicationError('OUTPUT_INVALID');
          if (
            output.contentHash !== recommendationSetHash(output.recommendations)
          )
            throw new ApplicationError('OUTPUT_INVALID');
          if (candidates.size)
            await tx.insert(scoutCandidates).values(
              [...candidates.values()].map((c, i) => ({
                ownerId: owner,
                ...ref,
                researcherId: c.researcherId,
                ordinal: i + 1,
                payload: { schemaVersion: 1, ...c },
              })),
            );
          if (output.recommendations.length)
            await tx.insert(scoutRecommendations).values(
              output.recommendations.map((r) => ({
                ownerId: owner,
                ...ref,
                id: r.id,
                researcherId: r.researcherId,
                rank: r.rank,
                score: r.score,
                contentHash: r.contentHash,
              })),
            );
          await tx.insert(scoutResponses).values({
            ownerId: owner,
            ...ref,
            id: randomUUID(),
            transport,
            status: 'prepared',
            createdAt: new Date(),
            recommendationIds: output.recommendations.map((r) => r.id),
            contentHash: output.contentHash,
          });
          await tx
            .update(scoutRuns)
            .set({ status: output.status, output, finishedAt: new Date() })
            .where(runWhere(owner, ref));
          ctx.signal.throwIfAborted();
          return output;
        }),
      );
    },
    get(ctx, raw) {
      return storage(async () => {
        const ref = validated(scoutRefSchema, raw),
          owner = requireActor(ctx).subject;
        ctx.signal.throwIfAborted();
        // A crashed process cannot leave a run looking live indefinitely. No usage is invented.
        await db
          .update(scoutRuns)
          .set({ status: 'timed_out', finishedAt: new Date() })
          .where(
            and(
              runWhere(owner, ref),
              eq(scoutRuns.status, 'running'),
              lt(scoutRuns.deadlineAt, new Date(Date.now() - 5000)),
            ),
          );
        const [joined] = await db
          .select({ run: scoutRuns, currentVersion: projects.version })
          .from(scoutRuns)
          .innerJoin(
            projects,
            and(
              eq(projects.ownerId, scoutRuns.ownerId),
              eq(projects.id, scoutRuns.projectId),
            ),
          )
          .where(runWhere(owner, ref))
          .limit(1);
        if (!joined || joined.run.expiresAt <= new Date())
          throw new ApplicationError('SCOUT_RUN_NOT_FOUND');
        const { run, currentVersion } = joined,
          stale = currentVersion !== run.projectVersion;
        const [steps, responses, exposures, feedback, outcomes] =
          await Promise.all([
            db
              .select()
              .from(scoutSteps)
              .where(where(scoutSteps, owner, ref))
              .orderBy(asc(scoutSteps.sequence))
              .limit(32),
            db
              .select()
              .from(scoutResponses)
              .where(where(scoutResponses, owner, ref))
              .limit(128),
            db
              .select()
              .from(scoutExposures)
              .where(where(scoutExposures, owner, ref))
              .limit(128),
            db
              .select()
              .from(scoutFeedback)
              .where(where(scoutFeedback, owner, ref))
              .limit(128),
            db
              .select()
              .from(scoutOutcomes)
              .where(where(scoutOutcomes, owner, ref))
              .limit(128),
          ]);
        ctx.signal.throwIfAborted();
        return scoutRunViewSchema.parse({
          schemaVersion: 1,
          runId: run.id,
          projectId: run.projectId,
          projectVersion: run.projectVersion,
          status: run.status,
          stale,
          startedAt: run.startedAt.toISOString(),
          finishedAt: run.finishedAt?.toISOString() ?? null,
          metadata: run.metadata,
          output: run.output ? { ...run.output, stale } : null,
          steps: steps.map((s) => s.payload),
          responses: responses.map((r) => ({
            ...r,
            createdAt: r.createdAt.toISOString(),
          })),
          exposures: exposures.map((r) => ({
            eventId: r.id,
            actorId: r.actorId,
            recordedAt: r.createdAt.toISOString(),
            ...r.payload,
          })),
          feedback: feedback.map((r) => ({
            eventId: r.id,
            actorId: r.actorId,
            recordedAt: r.createdAt.toISOString(),
            ...r.payload,
          })),
          outcomes: outcomes.map((r) => ({
            eventId: r.id,
            verifiedAt: r.createdAt.toISOString(),
            verifierId: r.verifierId,
            ...r.payload,
          })),
        });
      });
    },
    present(ctx, raw) {
      return storage(() =>
        db.transaction(async (tx) => {
          const input = validated(presentationSchema, raw),
            ref = { projectId: input.projectId, runId: input.runId };
          const { owner, run } = await lock(
            tx,
            ctx,
            ref,
            input.expectedProjectVersion,
          );
          if (!run.output || !['completed', 'partial'].includes(run.status))
            throw new ApplicationError('INVALID_INPUT');
          const rows = input.recommendationIds.map((id) =>
            run.output!.recommendations.find((r) => r.id === id),
          );
          if (
            rows.some((r) => !r) ||
            recommendationSetHash(rows.filter((r) => r !== undefined)) !==
              input.contentHash
          )
            throw new ApplicationError('INVALID_INPUT');
          const payload = { schemaVersion: 1, ...input };
          const [existing] = await tx
            .select()
            .from(scoutExposures)
            .where(
              and(
                where(scoutExposures, owner, ref),
                eq(scoutExposures.id, input.eventId),
              ),
            )
            .limit(1);
          if (existing) {
            if (hashRecord(existing.payload) !== hashRecord(payload))
              throw new ApplicationError('SCOUT_EVENT_CONFLICT');
            return;
          }
          const count = await tx
            .select({ id: scoutExposures.id })
            .from(scoutExposures)
            .where(where(scoutExposures, owner, ref))
            .limit(128);
          if (count.length >= 128) throw new ApplicationError('INVALID_INPUT');
          await tx.insert(scoutExposures).values({
            ownerId: owner,
            ...ref,
            id: input.eventId,
            actorId: owner,
            createdAt: new Date(),
            payload,
          });
          await tx.insert(scoutExposureItems).values(
            input.recommendationIds.map((recommendationId, i) => ({
              ownerId: owner,
              ...ref,
              exposureId: input.eventId,
              recommendationId,
              ordinal: i + 1,
            })),
          );
          ctx.signal.throwIfAborted();
        }),
      );
    },
    feedback(ctx, raw) {
      return storage(() =>
        db.transaction(async (tx) => {
          const input = validated(feedbackSchema, raw),
            ref = { projectId: input.projectId, runId: input.runId };
          const { owner } = await lock(
            tx,
            ctx,
            ref,
            input.expectedProjectVersion,
          );
          const items = await tx
            .select()
            .from(scoutExposureItems)
            .where(
              and(
                where(scoutExposureItems, owner, ref),
                eq(scoutExposureItems.exposureId, input.exposureId),
              ),
            )
            .limit(3);
          if (
            ![
              input.recommendationId,
              ...(input.otherRecommendationId
                ? [input.otherRecommendationId]
                : []),
            ].every((id) => items.some((r) => r.recommendationId === id))
          )
            throw new ApplicationError('INVALID_INPUT');
          const payload = { schemaVersion: 1, ...input };
          const [existing] = await tx
            .select()
            .from(scoutFeedback)
            .where(
              and(
                where(scoutFeedback, owner, ref),
                eq(scoutFeedback.id, input.eventId),
              ),
            )
            .limit(1);
          if (existing) {
            if (hashRecord(existing.payload) !== hashRecord(payload))
              throw new ApplicationError('SCOUT_EVENT_CONFLICT');
            return;
          }
          const count = await tx
            .select({ id: scoutFeedback.id })
            .from(scoutFeedback)
            .where(where(scoutFeedback, owner, ref))
            .limit(128);
          if (count.length >= 128) throw new ApplicationError('INVALID_INPUT');
          await tx.insert(scoutFeedback).values({
            ownerId: owner,
            ...ref,
            id: input.eventId,
            exposureId: input.exposureId,
            recommendationId: input.recommendationId,
            otherRecommendationId: input.otherRecommendationId ?? null,
            actorId: owner,
            createdAt: new Date(),
            payload,
          });
          ctx.signal.throwIfAborted();
        }),
      );
    },
    outcome(ctx, raw) {
      return storage(() =>
        db.transaction(async (tx) => {
          // Trusted verifier repository path only; deliberately not installed as a REST/MCP tool.
          const input = validated(outcomeSchema, raw),
            ref = { projectId: input.projectId, runId: input.runId };
          const { owner } = await lock(tx, ctx, ref);
          const payload = {
            schemaVersion: 1,
            ...input,
            verificationStatus: 'verified',
          };
          const [existing] = await tx
            .select()
            .from(scoutOutcomes)
            .where(
              and(
                where(scoutOutcomes, owner, ref),
                eq(scoutOutcomes.id, input.eventId),
              ),
            )
            .limit(1);
          if (existing) {
            if (hashRecord(existing.payload) !== hashRecord(payload))
              throw new ApplicationError('SCOUT_EVENT_CONFLICT');
            return;
          }
          const count = await tx
            .select({ id: scoutOutcomes.id })
            .from(scoutOutcomes)
            .where(where(scoutOutcomes, owner, ref))
            .limit(128);
          if (count.length >= 128) throw new ApplicationError('INVALID_INPUT');
          await tx.insert(scoutOutcomes).values({
            ownerId: owner,
            ...ref,
            id: input.eventId,
            verifierId: owner,
            createdAt: new Date(),
            payload,
          });
          ctx.signal.throwIfAborted();
        }),
      );
    },
    delete(ctx, raw) {
      return storage(() =>
        db.transaction(async (tx) => {
          const ref = validated(scoutRefSchema, raw);
          const { owner } = await lock(tx, ctx, ref, undefined, true);
          await tx.delete(scoutRuns).where(runWhere(owner, ref));
          ctx.signal.throwIfAborted();
        }),
      );
    },
    purgeExpired(ctx) {
      return storage(async () => {
        const owner = requireActor(ctx).subject;
        ctx.signal.throwIfAborted();
        const ids = await db
          .select({ id: scoutRuns.id })
          .from(scoutRuns)
          .where(
            and(
              eq(scoutRuns.ownerId, owner),
              lt(scoutRuns.expiresAt, new Date()),
            ),
          )
          .limit(100);
        if (!ids.length) return 0;
        const rows = await db
          .delete(scoutRuns)
          .where(
            and(
              eq(scoutRuns.ownerId, owner),
              inArray(
                scoutRuns.id,
                ids.map((r) => r.id),
              ),
              lt(scoutRuns.expiresAt, new Date()),
            ),
          )
          .returning({ id: scoutRuns.id });
        return rows.length;
      });
    },
  };
  return repo;
}
