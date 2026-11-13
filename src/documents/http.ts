import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Server, IncomingMessage, ServerResponse } from 'node:http';
import type { Logger } from 'pino';
import { z } from 'zod';
import type { IdentityService } from '../identity/service.js';
import type { ConnectionService } from '../connections/service.js';
import { browserCredentials } from '../identity/http.js';
import type { createDocumentService } from './service.js';
import { DocumentError } from './contracts.js';
import { SyncError } from '../sync/contracts.js';
import { getGooglePickerAccess } from './picker-access.js';

/** Browser mutations require the same digested session, Origin and CSRF checks as connections. */
export function registerSourceRoutes(
  app: FastifyInstance<Server, IncomingMessage, ServerResponse, Logger>,
  options: {
    identity: IdentityService;
    connections: ConnectionService;
    documents: ReturnType<typeof createDocumentService>;
    enabled: boolean;
  },
) {
  const authorize = async (request: FastifyRequest) => {
    const input = browserCredentials(
      request,
      options.identity.sessionCookieName,
    );
    const actor = await options.identity.authenticate(input);
    if (!options.enabled) throw new DocumentError('SOURCE_UNAVAILABLE');
    return { actor, session: input.session as string };
  };
  app.register(async (scope) => {
    const operations = new WeakMap<
      FastifyRequest,
      { signal: AbortSignal; deadlineAt: number; dispose: () => void }
    >();
    scope.addHook('onRequest', async (request, reply) => {
      const controller = new AbortController(),
        deadlineAt = Date.now() + 30000;
      const abort = () => controller.abort(),
        close = () => {
          if (!reply.raw.writableFinished) abort();
        };
      const timer = setTimeout(abort, 30000);
      timer.unref();
      request.raw.once('aborted', abort);
      reply.raw.once('close', close);
      operations.set(request, {
        signal: controller.signal,
        deadlineAt,
        dispose: () => {
          clearTimeout(timer);
          request.raw.off('aborted', abort);
          reply.raw.off('close', close);
        },
      });
    });
    scope.addHook('onResponse', async (request) =>
      operations.get(request)?.dispose(),
    );
    scope.addHook('onRequest', async (_request, reply) => {
      reply
        .header('cache-control', 'no-store')
        .header('referrer-policy', 'no-referrer');
    });
    scope.setErrorHandler((error, _request, reply) => {
      if (error instanceof DocumentError || error instanceof SyncError)
        return reply
          .code(
            error.code === 'NOT_FOUND'
              ? 404
              : error.code === 'INVALID_INPUT'
                ? 400
                : error.code === 'STORAGE_UNAVAILABLE'
                  ? 503
                  : 409,
          )
          .send({ code: error.code });
      throw error;
    });
    scope.post('/workspace-api/connections/begin', async (request) => {
      const { actor, session } = await authorize(request);
      const input = z
        .strictObject({
          provider: z.literal('google_drive'),
          connectionId: z.uuid().optional(),
        })
        .parse(request.body);
      const result = await options.connections.begin(actor, session, {
        ...input,
        consentVersion: 'research-connections-v1',
      });
      return { authorizationUrl: result.authorizationUrl };
    });
    scope.post(
      '/workspace-api/connections/:connectionId/google-picker-token',
      { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
      async (request) => {
        const { actor } = await authorize(request),
          { connectionId } = z
            .strictObject({ connectionId: z.uuid() })
            .parse(request.params),
          { expectedEpoch } = z
            .strictObject({ expectedEpoch: z.number().int().positive().safe() })
            .parse(request.body);
        return getGooglePickerAccess(
          options.connections,
          actor,
          { connectionId, expectedEpoch },
          operations.get(request)!.signal,
        );
      },
    );
    scope.post(
      '/workspace-api/projects/:projectId/sources/google',
      async (request) => {
        const { actor } = await authorize(request),
          { projectId } = z
            .strictObject({ projectId: z.uuid() })
            .parse(request.params);
        const input = z
          .strictObject({
            expectedProjectVersion: z.number().int().positive(),
            connectionId: z.uuid(),
            expectedEpoch: z.number().int().positive(),
            candidateFileId: z.string().regex(/^[A-Za-z0-9_-]{1,256}$/),
          })
          .parse(request.body);
        const selected = await options.documents.selectGoogle(
          actor,
          { ...input, projectId },
          operations.get(request)!,
        );
        return {
          documentId: selected.documentId,
          selectionId: selected.id,
          status: 'selected',
        };
      },
    );
    scope.post(
      '/workspace-api/projects/:projectId/sources/manual',
      { bodyLimit: 14_000_000 },
      async (request) => {
        const { actor } = await authorize(request),
          { projectId } = z
            .strictObject({ projectId: z.uuid() })
            .parse(request.params);
        const input = z
          .strictObject({
            expectedProjectVersion: z.number().int().positive(),
            archive: z
              .string()
              .max(13_981_016)
              .regex(/^[A-Za-z0-9+/]*={0,2}$/),
          })
          .parse(request.body);
        const archive = Buffer.from(input.archive, 'base64');
        if (
          !archive.length ||
          archive.length > 10 * 1024 * 1024 ||
          archive.toString('base64') !== input.archive
        )
          throw new DocumentError('INVALID_INPUT');
        const result = await options.documents.importManual(
          actor,
          { projectId, expectedProjectVersion: input.expectedProjectVersion },
          archive,
          operations.get(request)!,
        );
        return {
          status: result.status,
          mode: 'manual',
          documents: result.documents.map((d) => ({
            id: d.id,
            selectionId: d.selectionId,
            status: d.status,
          })),
          ...(result.status === 'partial'
            ? { failedFiles: result.failedFiles, errorCode: result.errorCode }
            : {}),
        };
      },
    );
  });
}
