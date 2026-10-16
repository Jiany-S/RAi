import { randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { RequestContext } from '../../domain/context.js';
import { requireActor } from '../../domain/context.js';
import { ApplicationError } from '../../domain/errors.js';
import { sha256Hex } from '../../domain/approvals/hash.js';
import {
  issueToken,
  hashToken,
  DRAFT_TTL_MS,
  REVIEW_TOKEN_TTL_MS,
} from '../../domain/approvals/token.js';
import { systemClock } from '../../domain/approvals/clock.js';
import type { Clock } from '../../domain/approvals/clock.js';
import { validateReview } from '../../domain/approvals/validate.js';
import { draftContentSchema } from '../../domain/approvals/content.js';
import { validated } from '../../domain/project-profile/service.js';
import { usageSchema } from '../../workflows/contracts.js';
import type { WorkflowInput } from '../../workflows/contracts.js';
import type { createDatabase } from '../client.js';
import { replyDrafts, humanReviewProofs } from '../schema/drafts.js';
import { projects } from '../schema/projects.js';
import { projectEmails } from '../schema/emails.js';

type Database = ReturnType<typeof createDatabase>['db'];
export type StoredDraft = typeof replyDrafts.$inferSelect;
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
const scope = (context: RequestContext, projectId: string, draftId: string) =>
  and(
    eq(replyDrafts.ownerId, requireActor(context).subject),
    eq(replyDrafts.projectId, projectId),
    eq(replyDrafts.id, draftId),
  );

export function createPostgresDraftRepository(
  db: Database,
  clock: Clock = systemClock,
) {
  async function lockDraft(
    tx: Transaction,
    context: RequestContext,
    projectId: string,
    draftId: string,
  ) {
    context.signal.throwIfAborted();
    const owner = requireActor(context).subject;
    // Every mutating path uses project -> draft -> proof lock order.
    const [project] = await tx
      .select()
      .from(projects)
      .where(and(eq(projects.ownerId, owner), eq(projects.id, projectId)))
      .limit(1)
      .for('share');
    context.signal.throwIfAborted();
    const [draft] = await tx
      .select()
      .from(replyDrafts)
      .where(scope(context, projectId, draftId))
      .limit(1)
      .for('update');
    context.signal.throwIfAborted();
    if (!project || !draft) throw new ApplicationError('DRAFT_NOT_FOUND');
    return { project, draft };
  }
  function pending(draft: StoredDraft, version: number, now: Date) {
    if (
      draft.status !== 'pending_review' ||
      draft.expiresAt <= now ||
      draft.projectVersion !== version ||
      sha256Hex(draft.content) !== draft.contentHash ||
      !draftContentSchema.safeParse(draft.content).success
    )
      throw new ApplicationError('APPROVAL_INVALID');
  }
  return {
    async create(
      context: RequestContext,
      input: {
        projectId: string;
        projectVersion: number;
        emailId: string;
        content: string;
        mode: 'pretrained' | 'offline_template';
        usage: unknown;
      },
    ): Promise<StoredDraft> {
      const ownerId = requireActor(context).subject;
      const content = validated(draftContentSchema, input.content);
      const usage = validated(usageSchema, input.usage);
      if (
        usage.provider !==
        (input.mode === 'pretrained' ? 'pretrained' : 'offline_template')
      )
        throw new ApplicationError('OUTPUT_INVALID');
      context.signal.throwIfAborted();
      return db.transaction(async (tx) => {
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
        context.signal.throwIfAborted();
        if (!project) throw new ApplicationError('PROJECT_NOT_FOUND');
        if (project.version !== input.projectVersion)
          throw new ApplicationError('STALE_PROJECT');
        const [link] = await tx
          .select()
          .from(projectEmails)
          .where(
            and(
              eq(projectEmails.ownerId, ownerId),
              eq(projectEmails.projectId, project.id),
              eq(projectEmails.emailId, input.emailId),
            ),
          )
          .limit(1);
        context.signal.throwIfAborted();
        if (!link) throw new ApplicationError('EMAIL_NOT_FOUND');
        const now = clock();
        const [draft] = await tx
          .insert(replyDrafts)
          .values({
            id: randomUUID(),
            ownerId,
            projectId: project.id,
            projectVersion: project.version,
            emailId: input.emailId,
            mode: input.mode,
            content,
            contentHash: sha256Hex(content),
            usage,
            createdAt: now,
            expiresAt: new Date(now.getTime() + DRAFT_TTL_MS),
          })
          .returning();
        context.signal.throwIfAborted();
        if (!draft) throw new ApplicationError('INTERNAL_ERROR');
        return draft;
      });
    },
    async getOwned(
      context: RequestContext,
      projectId: string,
      draftId: string,
    ): Promise<StoredDraft | undefined> {
      context.signal.throwIfAborted();
      const [draft] = await db
        .select()
        .from(replyDrafts)
        .where(scope(context, projectId, draftId))
        .limit(1);
      context.signal.throwIfAborted();
      return draft;
    },
    /** Only the authenticated manual CLI uses this path; no proof issuance tool/HTTP route exists. */
    async issueProof(
      context: RequestContext,
      input: {
        projectId: string;
        draftId: string;
        expectedProjectVersion: number;
        contentHash: string;
      },
    ) {
      return db.transaction(async (tx) => {
        const { project, draft } = await lockDraft(
          tx,
          context,
          input.projectId,
          input.draftId,
        );
        const now = clock();
        pending(draft, project.version, now);
        if (
          input.expectedProjectVersion !== project.version ||
          input.contentHash !== draft.contentHash
        )
          throw new ApplicationError('APPROVAL_INVALID');
        await tx
          .delete(humanReviewProofs)
          .where(
            and(
              eq(humanReviewProofs.ownerId, project.ownerId),
              eq(humanReviewProofs.draftId, draft.id),
              isNull(humanReviewProofs.consumedAt),
            ),
          );
        context.signal.throwIfAborted();
        const { token, tokenHash } = issueToken();
        await tx.insert(humanReviewProofs).values({
          tokenHash,
          ownerId: project.ownerId,
          projectId: project.id,
          draftId: draft.id,
          projectVersion: project.version,
          contentHash: draft.contentHash,
          createdAt: now,
          expiresAt: new Date(
            Math.min(
              now.getTime() + REVIEW_TOKEN_TTL_MS,
              draft.expiresAt.getTime(),
            ),
          ),
        });
        context.signal.throwIfAborted();
        return token;
      });
    },
    async edit(
      context: RequestContext,
      input: {
        projectId: string;
        draftId: string;
        contentHash: string;
        content: string;
      },
    ) {
      const content = validated(draftContentSchema, input.content);
      return db.transaction(async (tx) => {
        const { project, draft } = await lockDraft(
          tx,
          context,
          input.projectId,
          input.draftId,
        );
        pending(draft, project.version, clock());
        if (draft.contentHash !== input.contentHash)
          throw new ApplicationError('APPROVAL_INVALID');
        await tx
          .delete(humanReviewProofs)
          .where(
            and(
              eq(humanReviewProofs.ownerId, project.ownerId),
              eq(humanReviewProofs.draftId, draft.id),
              isNull(humanReviewProofs.consumedAt),
            ),
          );
        context.signal.throwIfAborted();
        const [updated] = await tx
          .update(replyDrafts)
          .set({ content, contentHash: sha256Hex(content) })
          .where(scope(context, project.id, draft.id))
          .returning();
        context.signal.throwIfAborted();
        if (!updated) throw new ApplicationError('INTERNAL_ERROR');
        return updated;
      });
    },
    async review(
      context: RequestContext,
      request: WorkflowInput<'reviewDraft'>,
    ) {
      try {
        return await db.transaction(async (tx) => {
          const { project, draft } = await lockDraft(
            tx,
            context,
            request.projectId,
            request.draftId,
          );
          const [proof] = await tx
            .select()
            .from(humanReviewProofs)
            .where(
              and(
                eq(
                  humanReviewProofs.tokenHash,
                  hashToken(request.humanReviewToken),
                ),
                eq(humanReviewProofs.ownerId, project.ownerId),
                eq(humanReviewProofs.projectId, project.id),
                eq(humanReviewProofs.draftId, draft.id),
              ),
            )
            .limit(1)
            .for('update');
          context.signal.throwIfAborted();
          if (!proof || sha256Hex(draft.content) !== draft.contentHash)
            throw new ApplicationError('APPROVAL_INVALID');
          const now = clock();
          const outcome = validateReview({
            proof,
            draft,
            project,
            request,
            actor: requireActor(context),
            now,
          });
          if (outcome !== 'ok') throw outcome;
          const [used] = await tx
            .select({ id: replyDrafts.id })
            .from(replyDrafts)
            .where(
              and(
                eq(replyDrafts.ownerId, project.ownerId),
                eq(replyDrafts.decisionId, request.decisionId),
              ),
            )
            .limit(1);
          if (used) throw new ApplicationError('APPROVAL_REPLAYED');
          const status =
            request.decision === 'approve' ? 'approved' : 'rejected';
          await tx
            .update(humanReviewProofs)
            .set({ consumedAt: now, decisionId: request.decisionId })
            .where(eq(humanReviewProofs.tokenHash, proof.tokenHash));
          context.signal.throwIfAborted();
          await tx
            .update(replyDrafts)
            .set({ status, decisionId: request.decisionId, decidedAt: now })
            .where(scope(context, project.id, draft.id));
          context.signal.throwIfAborted();
          return {
            projectId: project.id,
            projectVersion: project.version,
            draftId: draft.id,
            contentHash: draft.contentHash,
            decisionId: request.decisionId,
            status,
            delivery: 'internal_only' as const,
            usage: {
              provider: 'internal_review' as const,
              retries: 0,
              inputTokens: 0,
              outputTokens: 0,
              costUsd: 0,
            },
          };
        });
      } catch (error) {
        let cause: unknown = error;
        for (
          let depth = 0;
          depth < 4 && typeof cause === 'object' && cause !== null;
          depth++
        ) {
          const pg = cause as {
            code?: string;
            constraint?: string;
            cause?: unknown;
          };
          if (
            pg.code === '23505' &&
            [
              'draft_owner_decision_unique',
              'proof_owner_decision_unique',
            ].includes(pg.constraint ?? '')
          )
            throw new ApplicationError('APPROVAL_REPLAYED');
          cause = pg.cause;
        }
        throw error;
      }
    },
  };
}
