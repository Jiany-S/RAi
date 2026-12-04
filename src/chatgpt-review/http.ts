import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Actor } from '../domain/context.js';
import { ApplicationError } from '../domain/errors.js';
import { chatListInput } from './review-list-contracts.js';
import type { ChatReviewService } from './service.js';
import { ChatReviewError } from './workflow-contracts.js';

const querySchema = z.strictObject({
  limit: z
    .string()
    .regex(/^[1-9]\d?$/u)
    .transform(Number)
    .optional(),
  after: chatListInput.shape.after,
});

/** Inherits the citation-project browser session and request cancellation hooks. */
export function registerChatReviewListRoute(
  app: FastifyInstance,
  options: {
    reviews: ChatReviewService;
    context(request: FastifyRequest): { actor: Actor; signal: AbortSignal };
    reauthorize(request: FastifyRequest): Promise<Actor>;
  },
) {
  app.register(async (scope) => {
    scope.setErrorHandler((error, _request, reply) => {
      if (error instanceof ApplicationError && error.code === 'UNAUTHORIZED')
        return reply.code(401).send({ code: 'UNAUTHORIZED' });
      if (error instanceof ChatReviewError) {
        if (
          error.code === 'REVIEW_NOT_FOUND' ||
          error.code === 'REVIEW_INVALID_INPUT'
        )
          return reply.code(404).send({ code: 'REVIEW_NOT_FOUND' });
        if (error.code === 'REVIEW_LIST_CHANGED')
          return reply.code(409).send({ code: 'REVIEW_LIST_CHANGED' });
      }
      return reply.code(503).send({ code: 'REVIEW_STORAGE_UNAVAILABLE' });
    });
    scope.get(
      '/api/citation-projects/:projectId/chat-reviews',
      async (request) => {
        const { actor, signal } = options.context(request);
        const query = querySchema.safeParse(request.query);
        if (!query.success) throw new ChatReviewError('REVIEW_INVALID_INPUT');
        const { projectId } = request.params as { projectId: string };
        const result = await options.reviews.list(
          actor,
          { ...query.data, projectId },
          signal,
        );
        if ((await options.reauthorize(request)).subject !== actor.subject)
          throw new ApplicationError('UNAUTHORIZED');
        if (signal.aborted) throw new ChatReviewError('CANCELLED');
        return result;
      },
    );
  });
}
