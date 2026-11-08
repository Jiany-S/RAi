import { timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { FastifyInstance, FastifyBaseLogger } from 'fastify';
import type { Server, IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import {
  profileSchema,
  updateProjectSchema,
} from '../domain/project-profile/contracts.js';
import {
  MemoryError,
  parseMemory,
  reviewSchema,
} from '../domain/project-memory/contracts.js';
import { ApplicationError, errorStatus } from '../domain/errors.js';
import type { RequestContext } from '../domain/context.js';
import { createRunContext } from '../observability/context.js';
import type { WorkspaceBackend } from './backend.js';
import { workspaceResponseSchema } from './public.js';

const statuses = {
  NOT_FOUND: 404,
  SOURCE_UNAVAILABLE: 409,
  VERSION_CONFLICT: 409,
  REVIEW_CONFLICT: 409,
  INVALID_INPUT: 400,
  CANCELLED: 408,
  STORAGE_UNAVAILABLE: 503,
  REVIEW_REQUIRED: 409,
} as const;
function bounded<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new MemoryError('CANCELLED'));
    if (signal.aborted) {
      work.catch(() => undefined);
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', abort);
        reject(error);
      },
    );
  });
}
export function registerWorkspaceRoutes<L extends FastifyBaseLogger>(
  app: FastifyInstance<Server, IncomingMessage, ServerResponse, L>,
  backend: WorkspaceBackend,
  origin: string,
  assetsRoot = new URL('../../dist/workspace/public/', import.meta.url),
  localDevelopment = false,
) {
  const base = new URL(origin);
  if (
    base.origin !== origin ||
    (backend.mode === 'fixture' &&
      !['127.0.0.1', 'localhost'].includes(base.hostname)) ||
    (backend.loginPath !== null &&
      (!backend.loginPath.startsWith('/') ||
        new URL(backend.loginPath, base).origin !== origin)) ||
    (base.protocol !== 'https:' &&
      !(
        (backend.mode === 'fixture' ||
          (localDevelopment && origin === 'http://localhost:3000')) &&
        ['127.0.0.1', 'localhost'].includes(base.hostname)
      ))
  )
    throw new Error('INVALID_WORKSPACE_ORIGIN');
  // The view paths below all return the same static, data-free shell (see web/router.ts). Data is
  // only ever returned by the authorized /workspace-api routes, so a path grants nothing itself.
  const assets = {
    '/workspace': ['index.html', 'text/html'],
    '/workspace/connections': ['index.html', 'text/html'],
    '/workspace/chatgpt': ['index.html', 'text/html'],
    '/workspace/evaluation': ['index.html', 'text/html'],
    '/workspace/projects/:projectId': ['index.html', 'text/html'],
    '/workspace/client.js': ['client.js', 'text/javascript'],
    '/workspace/labels.js': ['labels.js', 'text/javascript'],
    '/workspace/router.js': ['router.js', 'text/javascript'],
    '/workspace/announce.js': ['announce.js', 'text/javascript'],
    '/workspace/styles.css': ['styles.css', 'text/css'],
  } as const;
  for (const [url, [file, type]] of Object.entries(assets))
    app.get(url, async (_request, reply) => {
      reply.headers({
        'content-type': `${type}; charset=utf-8`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'content-security-policy':
          "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      });
      return readFile(new URL(file, assetsRoot));
    });
  app.get('/workspace-api/bootstrap', async (_request, reply) => {
    reply.header('cache-control', 'no-store');
    return {
      mode: backend.mode,
      loginPath: backend.loginPath,
      ...(backend.liveRadar ? { liveRadar: true } : {}),
    };
  });
  const definitions = [
    ['GET', '/session'],
    ['POST', '/logout'],
    ['GET', '/projects'],
    ['POST', '/projects'],
    ['GET', '/projects/:projectId'],
    ['PUT', '/projects/:projectId'],
    ['DELETE', '/projects/:projectId'],
    ['GET', '/connections'],
    ['POST', '/connections/:connectionId'],
    ['GET', '/projects/:projectId/documents'],
    ['POST', '/projects/:projectId/selections'],
    ['POST', '/projects/:projectId/ingest'],
    ['GET', '/projects/:projectId/proposals'],
    ['POST', '/projects/:projectId/reviews'],
    ['POST', '/projects/:projectId/search'],
    ['POST', '/projects/:projectId/run/:kind'],
    ['POST', '/scout/:kind'],
  ] as const;
  for (const [method, path] of definitions)
    app.route({
      method,
      url: '/workspace-api' + path,
      bodyLimit: 524288,
      async preSerialization(request, reply, payload) {
        if (reply.statusCode >= 400) return payload;
        const result = workspaceResponseSchema(
          path,
          method,
          backend.mode,
          (request.params as Record<string, unknown>)?.kind,
          backend.liveRadar === true,
        ).safeParse(payload);
        if (!result.success) {
          reply.code(502);
          return { code: 'OUTPUT_INVALID' };
        }
        return result.data;
      },
      async handler(request, reply) {
        reply.headers({
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        });
        const controller = new AbortController();
        const abort = () => controller.abort();
        const disconnected = () => {
          if (!reply.raw.writableFinished) abort();
        };
        request.raw.once('aborted', abort);
        reply.raw.once('close', disconnected);
        const deadlineAt = Date.now() + 60000;
        const deadline = setTimeout(abort, 60000);
        deadline.unref();
        try {
          const work = async () => {
            const session = await backend.session(
              request.headers.cookie,
              controller.signal,
            );
            if (
              !session ||
              !z.uuid().safeParse(session.actor.subject).success ||
              !Number.isFinite(Date.parse(session.expiresAt)) ||
              Date.parse(session.expiresAt) <= Date.now()
            )
              return reply.code(401).send({ code: 'UNAUTHORIZED' });
            if (method !== 'GET') {
              const token = request.headers['x-csrf-token'];
              if (
                request.headers.origin !== origin ||
                typeof token !== 'string' ||
                !/^[A-Za-z0-9_-]{32,256}$/.test(token) ||
                !/^[A-Za-z0-9_-]{32,256}$/.test(session.csrfToken) ||
                token.length !== session.csrfToken.length ||
                !timingSafeEqual(
                  Buffer.from(token),
                  Buffer.from(session.csrfToken),
                )
              )
                return reply.code(403).send({ code: 'FORBIDDEN' });
            }
            const ctx: RequestContext = {
              ...createRunContext(),
              actor: session.actor,
              signal: controller.signal,
              deadlineAt,
              transport: 'rest',
            };
            const raw = (request.params ?? {}) as Record<string, unknown>;
            const projectId =
              raw.projectId === undefined
                ? undefined
                : parseMemory(z.uuid(), raw.projectId);
            const body = request.body;
            if (path === '/session')
              return {
                name: session.name,
                csrfToken: session.csrfToken,
                expiresAt: session.expiresAt,
                mode: backend.mode,
              };
            if (path === '/logout') {
              const result = await backend.logout(
                request.headers.cookie,
                controller.signal,
              );
              if (backend.mode === 'live') {
                const secure = base.protocol === 'https:';
                const names = secure
                  ? ['__Host-rai_session', '__Host-rai_csrf']
                  : ['rai_local_session', 'rai_local_csrf'];
                reply
                  .clearCookie(names[0]!, {
                    path: '/',
                    secure,
                    httpOnly: true,
                    sameSite: 'lax',
                  })
                  .clearCookie(names[1]!, {
                    path: '/',
                    secure,
                    httpOnly: false,
                    sameSite: 'strict',
                  });
              }
              return { loggedOut: true, ...result };
            }
            if (path === '/projects')
              return await (method === 'GET'
                ? backend.projects(ctx)
                : backend.createProject(ctx, parseMemory(profileSchema, body)));
            if (path === '/projects/:projectId') {
              if (method === 'GET')
                return await backend.project(ctx, projectId!);
              if (method === 'DELETE') {
                const { expectedVersion } = parseMemory(
                  z.strictObject({
                    expectedVersion: z.number().int().positive(),
                  }),
                  body,
                );
                await backend.deleteProject(ctx, projectId!, expectedVersion);
                return { deleted: true };
              }
              const { expectedVersion, ...profile } = parseMemory(
                updateProjectSchema,
                body,
              );
              return await backend.updateProject(
                ctx,
                projectId!,
                expectedVersion,
                profile,
              );
            }
            if (path === '/connections') return await backend.connections(ctx);
            if (path === '/connections/:connectionId') {
              const { action } = parseMemory(
                z.strictObject({
                  action: z.enum([
                    'reconnect',
                    'disconnect',
                    'enable_sync',
                    'pause_sync',
                    'retry',
                  ]),
                }),
                body,
              );
              await backend.connection(
                ctx,
                parseMemory(z.uuid(), raw.connectionId),
                action,
              );
              return { updated: true };
            }
            if (path === '/projects/:projectId/documents')
              return await backend.documents(ctx, projectId!);
            if (path === '/projects/:projectId/selections') {
              const selection = parseMemory(
                z.strictObject({ documentId: z.uuid(), selected: z.boolean() }),
                body,
              );
              await backend.select(
                ctx,
                projectId!,
                selection.documentId,
                selection.selected,
              );
              return { updated: true };
            }
            if (path === '/projects/:projectId/proposals')
              return await backend.memory.list(ctx, { projectId });
            if (path === '/projects/:projectId/ingest') {
              const input = parseMemory(
                z.strictObject({
                  documentId: z.uuid(),
                  expectedProjectVersion: z.number().int().positive(),
                }),
                body,
              );
              return await backend.memory.ingest(ctx, { ...input, projectId });
            }
            if (path === '/projects/:projectId/reviews') {
              const input = parseMemory(
                reviewSchema.omit({ projectId: true }),
                body,
              );
              return await backend.memory.review(ctx, { ...input, projectId });
            }
            if (path === '/projects/:projectId/search') {
              const input = parseMemory(
                z.strictObject({
                  query: z.string().trim().min(1).max(200),
                  limit: z.number().int().min(1).max(20).optional(),
                }),
                body,
              );
              return await backend.memory.retrieve(ctx, {
                ...input,
                projectId: projectId!,
              });
            }
            if (path === '/projects/:projectId/run/:kind') {
              const input = parseMemory(
                z.strictObject({
                  expectedProjectVersion: z.number().int().positive(),
                  eml: z.string().max(400000).optional(),
                  authorized: z.boolean().optional(),
                }),
                body,
              );
              const project = await backend.project(ctx, projectId!);
              if (project.version !== input.expectedProjectVersion)
                throw new MemoryError('VERSION_CONFLICT');
              await backend.memory.workflowProject(ctx, project);
              return await backend.run(
                ctx,
                projectId!,
                parseMemory(z.enum(['radar', 'inbox', 'scout']), raw.kind),
                input,
              );
            }
            return await backend.scoutEvent(
              ctx,
              parseMemory(z.enum(['present', 'feedback']), raw.kind),
              body,
            );
          };
          return await bounded(work(), controller.signal);
        } catch (error) {
          if (error instanceof MemoryError)
            return reply.code(statuses[error.code]).send({ code: error.code });
          if (error instanceof ApplicationError)
            return reply
              .code(errorStatus[error.code])
              .send({ code: error.code });
          return reply.code(503).send({ code: 'WORKSPACE_UNAVAILABLE' });
        } finally {
          clearTimeout(deadline);
          request.raw.off('aborted', abort);
          reply.raw.off('close', disconnected);
        }
      },
    });
}
