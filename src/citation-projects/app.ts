import { randomUUID } from 'node:crypto';
import type { Server, IncomingMessage, ServerResponse } from 'node:http';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import type { Logger } from 'pino';
import type { ReadinessProbe } from '../health.js';
import { getHealth } from '../health.js';
import { ApplicationError, errorStatus } from '../domain/errors.js';
import {
  registerIdentityRoutes,
  browserCredentials,
} from '../identity/http.js';
import type { IdentityService } from '../identity/service.js';
import type { McpAuthorization } from '../mcp/oauth.js';
import { z } from 'zod';
import type { Actor } from '../domain/context.js';
import type { ImportReceipt } from './contracts.js';
import type { CitationProjectService } from './service.js';
import type { SelectedFileFetcher } from './file-fetch.js';
import { registerCitationProjectRoutes } from './http.js';
import { createCitationProjectServer } from './mcp.js';
import { registerPublicationRoutes } from '../publication/http.js';
import { registerCitationProjectMcp } from './remote-mcp.js';
import type { OwnedReviewSessions } from './owned-review.js';
import type { SupportingPaperService } from './supporting-papers.js';
import type { ChatReviewService } from '../chatgpt-review/service.js';
import type { UiCapabilities } from '../chatgpt-review/capabilities.js';
import type { ReviewDownloads } from '../chatgpt-review/downloads.js';
import { registerReviewDownloadRoute } from '../chatgpt-review/downloads.js';
import type { GitHubIntake } from '../chatgpt-review/github-intake.js';
import type { createGitHubFilesFetcher } from '../chatgpt-review/github-files.js';
import type { UsageMetrics } from '../observability/usage-metrics.js';

/** Authenticated project hub only. Historical Scout/Inbox/Radar and the local approval panel are absent. */
export function createCitationProjectApp(options: {
  logger: Logger;
  readiness: ReadinessProbe;
  identity: IdentityService;
  service: CitationProjectService;
  origin: string;
  publication?: {
    domainChallenge?: string;
    policyApproved?: boolean;
    backupRetentionDays?: number;
    logRetentionDays?: number;
  };
  authorization?: McpAuthorization;
  fileFetcher?: SelectedFileFetcher;
  trustProxyHops?: 0 | 1;
  onImport?: (actor: Actor, receipt: ImportReceipt) => void | Promise<void>;
  reviews?: OwnedReviewSessions;
  papers?: SupportingPaperService;
  chatgptUi?: boolean;
  chatReviews?: ChatReviewService;
  uiCapabilities?: UiCapabilities;
  reviewDownloads?: ReviewDownloads;
  githubIntake?: GitHubIntake;
  githubFiles?: ReturnType<typeof createGitHubFilesFetcher>;
  usage?: UsageMetrics;
}) {
  const { origin, identity, service, authorization, logger } = options;
  const app = Fastify<Server, IncomingMessage, ServerResponse>({
    loggerInstance: logger,
    genReqId: () => randomUUID(),
    bodyLimit: 16384,
    // Receiving a permitted 10 MiB upload can take minutes. Handler, extraction and
    // authorization deadlines stay independently bounded after body receipt.
    requestTimeout: 300000,
    forceCloseConnections: true,
    trustProxy:
      options.trustProxyHops === 1
        ? (_address: string, hop: number) => hop < 1
        : false,
  });
  // Preserve the prior header deadline while permitting the longer bounded body transfer.
  app.server.headersTimeout = 30000;
  if (options.reviews)
    app.addHook('onClose', async () => {
      options.reviews!.close();
    });
  if (options.reviewDownloads) {
    registerReviewDownloadRoute(app, options.reviewDownloads);
    app.addHook('onClose', async () => {
      options.reviewDownloads!.close();
    });
  }
  app.register(cookie);
  app.register(rateLimit, {
    max: 300,
    timeWindow: 60000,
    cache: 10000,
    errorResponseBuilder: () => ({ status: 'error', code: 'RATE_LIMITED' }),
  });
  app.addHook('onRequest', async (request, reply) => {
    reply
      .header('cache-control', 'no-store')
      .header('referrer-policy', 'no-referrer')
      .header('x-content-type-options', 'nosniff');
    const path = request.url.split('?')[0];
    if (
      path !== '/health' &&
      path !== '/ready' &&
      request.headers.host !== new URL(origin).host
    )
      return reply.code(403).send({ status: 'error', code: 'FORBIDDEN' });
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApplicationError)
      return reply
        .code(errorStatus[error.code])
        .send({ status: 'error', code: error.code });
    request.log.error({ event: 'request_error', errorCode: 'REQUEST_ERROR' });
    const status = (error as { statusCode?: unknown }).statusCode;
    return reply
      .code(
        typeof status === 'number' && status >= 400 && status < 500
          ? status
          : 500,
      )
      .send({ status: 'error', code: 'REQUEST_ERROR' });
  });
  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send({ status: 'error', code: 'NOT_FOUND' }),
  );
  app.get('/health', async () => getHealth());
  registerPublicationRoutes(app, { origin, ...options.publication });
  if (options.chatgptUi)
    app.get(
      '/chatgpt/download-check',
      { exposeHeadRoute: false },
      async (_request, reply) =>
        reply
          .type('text/plain; charset=utf-8')
          .header(
            'content-disposition',
            'attachment; filename="rai-chatgpt-connection.txt"',
          )
          .send(
            'RAi ChatGPT connection check. No manuscript review was run.\n',
          ),
    );
  app.get('/ready', async (_request, reply) => {
    try {
      await options.readiness.check();
      return { status: 'ready' };
    } catch {
      return reply
        .code(503)
        .send({ status: 'not_ready', code: 'DB_UNAVAILABLE' });
    }
  });
  registerIdentityRoutes(app, identity, origin, '/projects');
  registerCitationProjectRoutes(app, {
    service,
    identity,
    origin,
    ...(options.onImport ? { onImport: options.onImport } : {}),
    ...(options.reviews ? { reviews: options.reviews } : {}),
    ...(options.chatReviews ? { chatReviews: options.chatReviews } : {}),
    ...(options.papers ? { papers: options.papers } : {}),
  });
  if (authorization) {
    app.get('/auth/mcp-authorizations', async (request) => {
      const actor = await identity.authenticate(
        browserCredentials(request, identity.sessionCookieName),
      );
      return { authorizations: await authorization.store.list(actor) };
    });
    app.post('/auth/mcp-authorizations/:clientId', async (request) => {
      const actor = await identity.authenticate(
        browserCredentials(request, identity.sessionCookieName),
      );
      const params = z
        .strictObject({ clientId: z.string().min(1).max(512) })
        .safeParse(request.params);
      const body = z
        .strictObject({ enabled: z.boolean() })
        .safeParse(request.body);
      if (
        !params.success ||
        !body.success ||
        !authorization.clientIds.includes(params.data.clientId)
      )
        throw new ApplicationError('INVALID_INPUT');
      await authorization.store.setEnabled(
        actor,
        params.data.clientId,
        body.data.enabled,
      );
      return {
        enabled: body.data.enabled,
        requiresNewAuthorization: body.data.enabled,
      };
    });
    registerCitationProjectMcp(app, {
      origin,
      authorization,
      publicReviewUi: options.chatgptUi === true,
      ...(options.usage ? { usage: options.usage } : {}),
      createServer: (authorize, signal) =>
        createCitationProjectServer({
          service,
          origin,
          authorize,
          signal,
          ...(options.fileFetcher ? { fileFetcher: options.fileFetcher } : {}),
          ...(options.onImport ? { onImport: options.onImport } : {}),
          ...(options.reviews ? { reviews: options.reviews } : {}),
          ...(options.chatgptUi ? { chatgptUi: true } : {}),
          ...(options.chatReviews ? { chatReviews: options.chatReviews } : {}),
          ...(options.uiCapabilities
            ? { uiCapabilities: options.uiCapabilities }
            : {}),
          ...(options.reviewDownloads
            ? { reviewDownloads: options.reviewDownloads }
            : {}),
          ...(options.githubIntake
            ? { githubIntake: options.githubIntake }
            : {}),
          ...(options.papers ? { papers: options.papers } : {}),
          ...(options.githubFiles ? { githubFiles: options.githubFiles } : {}),
          ...(options.usage ? { usage: options.usage } : {}),
        }),
    });
  }
  return app;
}
