import type {
  FastifyBaseLogger,
  FastifyInstance,
  FastifyRequest,
} from 'fastify';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { z } from 'zod';
import type { Actor } from '../domain/context.js';
import { ApplicationError, errorStatus } from '../domain/errors.js';
import { parseProjectLoginReturnPath } from '../identity/project-return.js';
import { browserCredentials } from '../identity/http.js';
import type { IdentityService } from '../identity/service.js';
import {
  CitationProjectError,
  MAX_UPLOAD_BYTES,
  importInputSchema,
  renameProjectInputSchema,
  deleteProjectInputSchema,
} from './contracts.js';
import type { ImportReceipt } from './contracts.js';
import type { CitationProjectService } from './service.js';
import type { OwnedReviewSessions } from './owned-review.js';
import { registerOwnedReviewRoutes } from './review-http.js';
import { registerChatReviewListRoute } from '../chatgpt-review/http.js';
import type { ChatReviewService } from '../chatgpt-review/service.js';
import type { SupportingPaperService } from './supporting-papers.js';
import { paperUploadInput } from './supporting-papers.js';
import { paperPageScript } from './supporting-papers-view.js';
import {
  projectPageHtml,
  projectPageScript,
  projectPageStyle,
} from './view.js';

export interface CitationProjectHttpDependencies {
  papers?: SupportingPaperService;
  reviews?: OwnedReviewSessions;
  chatReviews?: ChatReviewService;
  service: CitationProjectService;
  identity: IdentityService;
  origin: string;
  onImport?: (actor: Actor, receipt: ImportReceipt) => void | Promise<void>;
}
const maxBase64 = 4 * Math.ceil(MAX_UPLOAD_BYTES / 3);
const uploadSchema = z.strictObject({
  input: importInputSchema,
  contentBase64: z.string().min(4).max(maxBase64),
});
const listQuery = z.strictObject({
  limit: z
    .string()
    .regex(/^[1-9]\d{0,2}$/)
    .transform(Number)
    .optional(),
  after: z.uuid().optional(),
});
const statuses = {
  INVALID_INPUT: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  VERSION_CONFLICT: 409,
  IDEMPOTENCY_CONFLICT: 409,
  QUOTA_EXCEEDED: 429,
  UPLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  CANCELLED: 408,
  STORAGE_UNAVAILABLE: 503,
  PROCESSING_CONFLICT: 409,
  TEXT_UNAVAILABLE: 409,
} as const;
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new CitationProjectError('INVALID_INPUT');
  return result.data;
}
/** Length and alphabet are checked before allocating decoded file bytes. */
export function decodeProjectUpload(value: unknown) {
  const upload = parse(uploadSchema, value),
    text = upload.contentBase64;
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  if (text.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text))
    throw new CitationProjectError('INVALID_INPUT');
  if ((text.length / 4) * 3 - padding > MAX_UPLOAD_BYTES)
    throw new CitationProjectError('UPLOAD_TOO_LARGE');
  const bytes = Buffer.from(text, 'base64');
  if (!bytes.length || bytes.toString('base64') !== text)
    throw new CitationProjectError('INVALID_INPUT');
  return { input: upload.input, bytes };
}

/** The browser identity service owns sessions, CSRF and exact-origin admission. */
export function registerCitationProjectRoutes<Log extends FastifyBaseLogger>(
  app: FastifyInstance<Server, IncomingMessage, ServerResponse, Log>,
  options: CitationProjectHttpDependencies,
): void {
  const contexts = new WeakMap<
    FastifyRequest,
    { actor: Actor; signal: AbortSignal; cleanup(): void }
  >();
  function context(request: FastifyRequest) {
    const value = contexts.get(request);
    if (!value) throw new CitationProjectError('UNAUTHORIZED');
    return value;
  }
  function schedule(actor: Actor, receipt: ImportReceipt) {
    if (receipt.state !== 'received' && receipt.state !== 'processing') return;
    try {
      void Promise.resolve(
        options.onImport?.(actor, structuredClone(receipt)),
      ).catch(() => undefined);
    } catch {
      /* scheduling is best effort; committed state remains unchanged */
    }
  }
  app.register(async (scope) => {
    scope.get('/assets/citation-papers.js', async (_request, reply) =>
      reply.type('text/javascript; charset=utf-8').send(paperPageScript),
    );
    if (options.papers)
      scope.register(async (paperScope) => {
        const papers = options.papers!;
        const checks = new WeakMap<FastifyRequest, () => Promise<void>>();
        const reauthorize = async (request: FastifyRequest) => {
          const actor = await options.identity.authenticate(
            browserCredentials(request, options.identity.sessionCookieName),
          );
          if (actor.subject !== context(request).actor.subject)
            throw new ApplicationError('UNAUTHORIZED');
        };
        paperScope.addHook(
          'preSerialization',
          async (request, reply, payload) => {
            if (reply.statusCode < 400) {
              await reauthorize(request);
              await checks.get(request)?.();
            }
            return payload;
          },
        );
        const base = '/api/citation-projects/:projectId/papers';
        const guard = (
          request: FastifyRequest,
          value: { snapshotId: string; sourceGeneration: number },
        ) => {
          const { actor, signal } = context(request),
            id = (request.params as { projectId: string }).projectId;
          checks.set(request, () =>
            papers.assertCurrent(
              actor,
              id,
              value.snapshotId,
              value.sourceGeneration,
              signal,
            ),
          );
        };
        paperScope.get(base, async (request) => {
          const { actor, signal } = context(request),
            id = (request.params as { projectId: string }).projectId;
          const result = await papers.context(actor, id, signal);
          guard(request, result);
          return result;
        });
        paperScope.post(
          base,
          { bodyLimit: Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 32768 },
          async (request) => {
            const { actor, signal } = context(request),
              id = (request.params as { projectId: string }).projectId;
            const body = parse(
              z.strictObject({
                input: paperUploadInput,
                contentBase64: z.string().min(4).max(maxBase64),
              }),
              request.body,
            );
            const decoded = decodeProjectUpload({
              input: { idempotencyKey: 'paper-upload' },
              contentBase64: body.contentBase64,
            });
            const result = await papers.add(
              actor,
              id,
              body.input,
              decoded.bytes,
              signal,
              () => reauthorize(request),
            );
            guard(request, result);
            return result;
          },
        );
        paperScope.delete(base + '/:paperId', async (request) => {
          const { actor, signal } = context(request),
            params = request.params as { projectId: string; paperId: string };
          await reauthorize(request);
          const result = await papers.remove(
            actor,
            params.projectId,
            params.paperId,
            request.body,
            signal,
          );
          guard(request, result);
          return result;
        });
      });
    if (options.reviews)
      registerOwnedReviewRoutes(scope, {
        service: options.service,
        reviews: options.reviews,
        context,
        reauthorize: (request) =>
          options.identity.authenticate(
            browserCredentials(request, options.identity.sessionCookieName),
          ),
      });
    if (options.chatReviews)
      registerChatReviewListRoute(scope, {
        reviews: options.chatReviews,
        context,
        reauthorize: (request) =>
          options.identity.authenticate(
            browserCredentials(request, options.identity.sessionCookieName),
          ),
      });
    scope.setErrorHandler((error, _request, reply) => {
      const fastifyCode = (error as { code?: string }).code;
      const code =
        error instanceof CitationProjectError
          ? error.code
          : error instanceof ApplicationError
            ? error.code
            : fastifyCode === 'FST_ERR_CTP_BODY_TOO_LARGE'
              ? 'UPLOAD_TOO_LARGE'
              : fastifyCode === 'FST_ERR_CTP_INVALID_JSON_BODY' ||
                  fastifyCode === 'FST_ERR_CTP_EMPTY_JSON_BODY' ||
                  fastifyCode === 'FST_ERR_CTP_INVALID_MEDIA_TYPE'
                ? 'INVALID_INPUT'
                : 'PROJECT_OPERATION_FAILED';
      const status =
        code in statuses
          ? statuses[code as keyof typeof statuses]
          : code in errorStatus
            ? errorStatus[code as keyof typeof errorStatus]
            : 500;
      return reply.code(status).send({ status: 'error', code });
    });
    scope.addHook('onRequest', async (request, reply) => {
      reply
        .header('cache-control', 'no-store')
        .header('referrer-policy', 'no-referrer')
        .header('x-content-type-options', 'nosniff')
        .header(
          'content-security-policy',
          "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
        );
      if (request.routeOptions.url?.startsWith('/assets/')) return;
      try {
        const actor = await options.identity.authenticate(
          browserCredentials(request, options.identity.sessionCookieName),
        );
        const controller = new AbortController();
        const stop = () => controller.abort();
        const close = () => {
          if (!reply.raw.writableEnded) stop();
        };
        request.raw.once('aborted', stop);
        reply.raw.once('close', close);
        if (request.raw.aborted) stop();
        contexts.set(request, {
          actor,
          signal: controller.signal,
          cleanup() {
            request.raw.removeListener('aborted', stop);
            reply.raw.removeListener('close', close);
          },
        });
      } catch (error) {
        if (
          request.routeOptions.url?.startsWith('/projects') &&
          error instanceof ApplicationError &&
          error.code === 'UNAUTHORIZED'
        ) {
          const target = parseProjectLoginReturnPath(
            request.method === 'GET' ? request.url : '',
          );
          return reply.redirect(
            target.success
              ? '/auth/login?returnTo=' + encodeURIComponent(target.data)
              : '/auth/login',
          );
        }
        throw error;
      }
    });
    scope.addHook('onResponse', async (request) => {
      contexts.get(request)?.cleanup();
      contexts.delete(request);
    });
    scope.get('/assets/citation-projects.js', async (_request, reply) =>
      reply.type('text/javascript; charset=utf-8').send(projectPageScript),
    );
    scope.get('/assets/citation-projects.css', async (_request, reply) =>
      reply.type('text/css; charset=utf-8').send(projectPageStyle),
    );
    for (const path of ['/projects', '/projects/:projectId'])
      scope.get(path, async (request, reply) => {
        if (path.includes(':')) {
          const { actor, signal } = context(request);
          await options.service.get(
            actor,
            (request.params as { projectId: string }).projectId,
            signal,
          );
        }
        return reply.type('text/html; charset=utf-8').send(projectPageHtml);
      });
    scope.get('/api/citation-account', async (request) => ({
      id: context(request).actor.subject,
    }));
    scope.get('/api/citation-projects', async (request) => {
      const { actor, signal } = context(request);
      return options.service.list(
        actor,
        parse(listQuery, request.query),
        signal,
      );
    });
    scope.get('/api/citation-projects/:projectId', async (request) => {
      const { actor, signal } = context(request);
      return options.service.get(
        actor,
        (request.params as { projectId: string }).projectId,
        signal,
      );
    });
    scope.patch('/api/citation-projects/:projectId', async (request) => {
      const { actor, signal } = context(request),
        body = parse(
          z.strictObject({
            expectedVersion: renameProjectInputSchema.shape.expectedVersion,
            title: renameProjectInputSchema.shape.title,
          }),
          request.body,
        );
      return options.service.rename(
        actor,
        {
          ...body,
          projectId: (request.params as { projectId: string }).projectId,
        },
        signal,
      );
    });
    scope.delete('/api/citation-projects/:projectId', async (request) => {
      const { actor, signal } = context(request),
        body = parse(
          z.strictObject({
            expectedVersion: deleteProjectInputSchema.shape.expectedVersion,
          }),
          request.body,
        );
      return options.service.delete(
        actor,
        {
          ...body,
          projectId: (request.params as { projectId: string }).projectId,
        },
        signal,
      );
    });
    scope.post(
      '/api/citation-projects/import',
      { bodyLimit: Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 8192 },
      async (request) => {
        const { actor, signal } = context(request),
          { input, bytes } = decodeProjectUpload(request.body);
        const result = await options.service.importFile(
          actor,
          input,
          bytes,
          signal,
        );
        if (result.status !== 'needs_target') schedule(actor, result.receipt);
        return result;
      },
    );
    scope.get('/api/citation-imports/:importId', async (request) => {
      const { actor, signal } = context(request),
        receipt = await options.service.getImport(
          actor,
          (request.params as { importId: string }).importId,
          signal,
        );
      schedule(actor, receipt);
      return receipt;
    });
  });
}
