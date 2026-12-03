import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Actor } from '../domain/context.js';
import type { CitationProjectService } from './service.js';
import { projectIdSchema } from './contracts.js';
import type { OwnedReviewSessions } from './owned-review.js';
import { OwnedReviewError } from './review-contracts.js';
import { ApplicationError, errorStatus } from '../domain/errors.js';
import {
  reviewPageHtml,
  reviewPageStyle,
  reviewPageScript,
} from './review-view.js';
import {
  ownedReviewRefInput,
  safeOwnedReviewError,
} from './review-contracts.js';

function sendSourceDownload(reply: FastifyReply, archive: Buffer) {
  return reply
    .type('application/zip')
    .header('cache-control', 'private, no-store')
    .header(
      'content-disposition',
      'attachment; filename="rai-accepted-source-changes.zip"',
    )
    .send(archive);
}

/** This router inherits the browser-session/CSRF/origin hooks; MCP bearer tokens do not authorize it. */
export function registerOwnedReviewRoutes(
  app: FastifyInstance,
  options: {
    service: CitationProjectService;
    reviews: OwnedReviewSessions;
    context(request: FastifyRequest): { actor: Actor; signal: AbortSignal };
    reauthorize(request: FastifyRequest): Promise<Actor>;
  },
) {
  app.get('/assets/citation-review.js', async (_request, reply) =>
    reply.type('text/javascript; charset=utf-8').send(reviewPageScript),
  );
  app.get('/assets/citation-review.css', async (_request, reply) =>
    reply.type('text/css; charset=utf-8').send(reviewPageStyle),
  );
  app.get('/projects/:projectId/review', async (request, reply) => {
    const { actor, signal } = options.context(request);
    await options.service.get(
      actor,
      (request.params as { projectId: string }).projectId,
      signal,
    );
    return reply.type('text/html; charset=utf-8').send(reviewPageHtml);
  });
  app.register(async (scope) => {
    const currentSourceChecks = new WeakMap<
      FastifyRequest,
      () => Promise<void>
    >();
    scope.setErrorHandler((error, _request, reply) => {
      reply.removeHeader('content-disposition');
      if (error instanceof ApplicationError)
        return reply
          .code(errorStatus[error.code])
          .send({ status: 'error', code: error.code });
      const safe = safeOwnedReviewError(error);
      const status =
        safe === 'INVALID_INPUT' || safe === 'REVIEW_SELECTION_INVALID'
          ? 400
          : safe === 'OWNED_REVIEW_NOT_FOUND'
            ? 404
            : safe === 'OWNED_REVIEW_STALE' ||
                safe === 'OWNED_REVIEW_BUSY' ||
                safe === 'REVIEW_NO_ACCEPTED_EDITS'
              ? 409
              : safe.includes('LIMIT')
                ? 429
                : 503;
      return reply.code(status).send({ status: 'error', code: safe });
    });
    scope.addHook('preSerialization', async (request, reply, payload) => {
      if (reply.statusCode >= 400) return payload;
      const before = options.context(request).actor;
      if ((await options.reauthorize(request)).subject !== before.subject)
        throw new ApplicationError('UNAUTHORIZED');
      // The final browser auth can await storage while an owned upload changes.
      await currentSourceChecks.get(request)?.();
      return payload;
    });
    const base = '/api/citation-projects/:projectId/reviews';
    scope.get(base, async (request) => {
      const { actor, signal } = options.context(request);
      const projectId = (request.params as { projectId: string }).projectId;
      const detail = await options.service.get(actor, projectId, signal);
      return {
        project: detail.project,
        snapshots: detail.snapshots,
        sourceGeneration: detail.project.activeSnapshotId
          ? await options.reviews.sourceGeneration(
              actor,
              projectId,
              detail.project.activeSnapshotId,
              signal,
            )
          : 0,
        active: await options.reviews.list(actor, projectId, signal),
        saved: await options.reviews.saved(actor, projectId, signal),
      };
    });
    scope.get(base + '/saved/:reviewId', async (request) => {
      const { actor, signal } = options.context(request);
      const { projectId, reviewId } = request.params as {
        projectId: string;
        reviewId: string;
      };
      await options.service.get(actor, projectId, signal);
      const { report, checkpointHash } =
        await options.reviews.readSavedForDelivery(
          actor,
          projectId,
          reviewId,
          signal,
        );
      currentSourceChecks.set(request, () =>
        options.reviews.assertSavedCurrent(
          actor,
          projectId,
          reviewId,
          checkpointHash,
          signal,
        ),
      );
      return report;
    });
    scope.post(base + '/saved-source-download', async (request, reply) => {
      const { actor, signal } = options.context(request);
      const projectId = (request.params as { projectId: string }).projectId;
      const ref = ownedReviewRefInput.safeParse(request.body);
      if (!ref.success || !projectIdSchema.safeParse(projectId).success)
        throw new OwnedReviewError('INVALID_INPUT');
      const { archive, checkpointHash } =
        await options.reviews.downloadSavedSources(
          actor,
          projectId,
          ref.data,
          signal,
        );
      // Fastify skips preSerialization for buffers.
      if ((await options.reauthorize(request)).subject !== actor.subject)
        throw new ApplicationError('UNAUTHORIZED');
      await options.reviews.assertSavedCurrent(
        actor,
        projectId,
        ref.data.reviewId,
        checkpointHash,
        signal,
      );
      return sendSourceDownload(reply, archive);
    });
    for (const operation of [
      'view',
      'warnings',
      'evidence',
      'cited',
      'decision',
      'save',
      'download',
      'source-download',
    ] as const) {
      scope.post(base + '/' + operation, async (request, reply) => {
        const { actor, signal } = options.context(request);
        const projectId = (request.params as { projectId: string }).projectId;
        // Validate both IDs before the project/run cross-binding check. Additional fields
        // are validated by the operation's strict schema, never interpreted as authority.
        const ref = ownedReviewRefInput.safeParse({
          reviewId: (request.body as Record<string, unknown> | undefined)
            ?.reviewId,
          revision: (request.body as Record<string, unknown> | undefined)
            ?.revision,
        });
        if (!ref.success) throw new OwnedReviewError('INVALID_INPUT');
        await options.reviews.assertProject(actor, ref.data, projectId, signal);
        if (operation !== 'source-download')
          currentSourceChecks.set(request, () =>
            options.reviews.assertCurrent(actor, ref.data, signal),
          );
        switch (operation) {
          case 'view':
            return options.reviews.operatorView(actor, request.body, signal);
          case 'warnings':
            return options.reviews.report(actor, request.body, signal);
          case 'evidence':
            return options.reviews.operatorEvidence(
              actor,
              request.body,
              signal,
            );
          case 'cited':
            return options.reviews.citedReport(actor, request.body, signal);
          case 'decision':
            return options.reviews.decide(actor, request.body, signal);
          case 'save':
            return options.reviews.checkpoint(actor, request.body, signal);
          case 'download':
            return reply
              .header(
                'content-disposition',
                'attachment; filename="rai-citation-review.json"',
              )
              .send(
                await options.reviews.download(actor, request.body, signal),
              );
          case 'source-download': {
            const archive = await options.reviews.downloadSources(
              actor,
              request.body,
              signal,
            );
            // Fastify skips preSerialization for buffers.
            if ((await options.reauthorize(request)).subject !== actor.subject)
              throw new ApplicationError('UNAUTHORIZED');
            await options.reviews.assertProject(
              actor,
              ref.data,
              projectId,
              signal,
            );
            return sendSourceDownload(reply, archive);
          }
        }
      });
    }
  });
}
