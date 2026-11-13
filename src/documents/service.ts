import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Actor } from '../domain/context.js';
import { actorSchema } from '../domain/context.js';
import {
  GoogleDriveCandidateVerifier,
  GoogleDriveProvider,
  DRIVE_FILE_SCOPE,
  GoogleDriveError,
} from '../connectors/google-drive/index.js';
import type { GoogleFetch } from '../connectors/google-drive/index.js';
import { readManualProjectZip } from '../connectors/overleaf-git/index.js';
import { extractDocument } from './extract.js';
import {
  DocumentError,
  parseDocument,
  selectDocumentSchema,
  listDocumentsSchema,
} from './contracts.js';
import type { DocumentRepository, DocumentSelection } from './contracts.js';

/** Structural server-only port of PR51. Never mount this value in browser/MCP output. */
export interface DocumentConnections {
  get(
    actor: Actor,
    id: string,
  ): Promise<{
    provider: string;
    status: string;
    scopes: string[];
    localAccessEnabled: boolean;
  }>;
  credential(
    actor: Actor,
    id: string,
  ): Promise<{ credentials: { accessToken: string }; epoch: number }>;
  assertEpoch(actor: Actor, id: string, epoch: number): Promise<void>;
}
export interface DocumentOperation {
  readonly signal: AbortSignal;
  readonly deadlineAt: number;
  /** Trusted worker's dispatch-time revision; never taken from provider data. */
  readonly selectionRevision?: number;
}
const selectionIdSchema = z.uuid();
const selectGoogleSchema = z.strictObject({
  projectId: z.uuid(),
  expectedProjectVersion: z.number().int().positive(),
  connectionId: z.uuid(),
  expectedEpoch: z.number().int().positive(),
  candidateFileId: z.string().regex(/^[A-Za-z0-9_-]{1,256}$/),
});
function check(context: DocumentOperation): void {
  if (context.signal.aborted)
    throw new DocumentError(
      context.signal.reason?.name === 'TimeoutError'
        ? 'TIMED_OUT'
        : 'CANCELLED',
    );
  if (!Number.isFinite(context.deadlineAt))
    throw new DocumentError('INVALID_INPUT');
  if (context.deadlineAt <= Date.now()) throw new DocumentError('TIMED_OUT');
}
function bounded(context: DocumentOperation): DocumentOperation {
  check(context);
  return {
    ...context,
    signal: AbortSignal.any([
      context.signal,
      AbortSignal.timeout(
        Math.max(1, Math.min(60_000, context.deadlineAt - Date.now())),
      ),
    ]),
  };
}
/** No fixture adapters, workers or runtime registrations are installed implicitly. */
export function createDocumentService(options: {
  repository: DocumentRepository;
  connections: DocumentConnections;
  /** Server configuration, never a submitted browser/model flag. */
  googleMode: 'live' | 'fixture';
  googleFetch?: GoogleFetch;
}) {
  if (!['live', 'fixture'].includes(options.googleMode))
    throw new DocumentError('INVALID_INPUT');
  const { repository, connections } = options;
  const googleCredential = async (
    actor: Actor,
    connectionId: string,
    epoch: number,
    signal: AbortSignal,
  ) => {
    if (signal.aborted) throw new DocumentError('CANCELLED');
    const current = await connections.get(actor, connectionId);
    if (
      current.provider !== 'google_drive' ||
      (current.status !== 'active' && current.status !== 'expired') ||
      current.scopes.length !== 1 ||
      current.scopes[0] !== DRIVE_FILE_SCOPE
    )
      throw new DocumentError('SOURCE_UNAVAILABLE');
    const grant = await connections.credential(actor, connectionId);
    if (grant.epoch !== epoch) throw new DocumentError('AUTHORITY_CHANGED');
    await connections.assertEpoch(actor, connectionId, epoch);
    const refreshed = await connections.get(actor, connectionId);
    if (
      refreshed.provider !== 'google_drive' ||
      refreshed.status !== 'active' ||
      !refreshed.localAccessEnabled ||
      refreshed.scopes.length !== 1 ||
      refreshed.scopes[0] !== DRIVE_FILE_SCOPE
    )
      throw new DocumentError('SOURCE_UNAVAILABLE');
    if (signal.aborted) throw new DocumentError('CANCELLED');
    return { epoch: grant.epoch, accessToken: grant.credentials.accessToken };
  };
  const budget = (context: DocumentOperation) => {
    check(context);
    return {
      maxBytes: 10_485_760,
      maxRequests: 6,
      deadlineMs: Math.max(
        1,
        Math.min(15_000, context.deadlineAt - Date.now()),
      ),
    };
  };
  return {
    async list(actorInput: Actor, raw: unknown, context: DocumentOperation) {
      context = bounded(context);
      return repository.list(
        parseDocument(actorSchema, actorInput),
        parseDocument(listDocumentsSchema, raw),
        context.signal,
      );
    },
    async read(
      actorInput: Actor,
      rawSelectionId: unknown,
      context: DocumentOperation,
    ) {
      context = bounded(context);
      return repository.read(
        parseDocument(actorSchema, actorInput),
        parseDocument(selectionIdSchema, rawSelectionId),
        context.signal,
      );
    },
    async unselect(
      actorInput: Actor,
      rawSelectionId: unknown,
      context: DocumentOperation,
    ) {
      context = bounded(context);
      return repository.unselect(
        parseDocument(actorSchema, actorInput),
        parseDocument(selectionIdSchema, rawSelectionId),
        context.signal,
      );
    },
    async selectGoogle(
      actorInput: Actor,
      raw: unknown,
      context: DocumentOperation,
    ) {
      context = bounded(context);
      const actor = parseDocument(actorSchema, actorInput);
      const input = parseDocument(selectGoogleSchema, raw);
      check(context);
      // Reject foreign projects before any provider dispatch; select() repeats authority/version checks.
      await repository.list(
        actor,
        { projectId: input.projectId, limit: 1 },
        context.signal,
      );
      check(context);
      const verifier = new GoogleDriveCandidateVerifier(
        {
          authorize: (request, signal) =>
            googleCredential(
              actor,
              request.connectionId,
              request.expectedEpoch,
              signal,
            ),
        },
        options.googleFetch,
      );
      const verified = await verifier.verifyPickerCandidate(
        { ...input, ownerId: actor.subject },
        { signal: context.signal, budget: budget(context) },
      );
      if (verified.status !== 'verified')
        throw new DocumentError('UNSUPPORTED');
      check(context);
      // Repository rechecks owner/project/version, active connection and epoch atomically.
      return repository.select(
        actor,
        parseDocument(selectDocumentSchema, {
          projectId: input.projectId,
          expectedProjectVersion: input.expectedProjectVersion,
          connectionId: input.connectionId,
          epoch: input.expectedEpoch,
          provider: 'google_drive',
          providerItemId: verified.metadata.canonicalId,
        }),
        context.signal,
      );
    },
    async syncGoogle(
      actorInput: Actor,
      rawSelectionId: unknown,
      context: DocumentOperation,
    ) {
      context = bounded(context);
      const actor = parseDocument(actorSchema, actorInput);
      const selectionId = parseDocument(selectionIdSchema, rawSelectionId);
      check(context);
      const expected = await repository.loadSelectionForRefresh(
        actor,
        selectionId,
        context.signal,
      );
      if (
        context.selectionRevision !== undefined &&
        expected.revision !== context.selectionRevision
      )
        throw new DocumentError('AUTHORITY_CHANGED');
      if (expected.provider !== 'google_drive' || !expected.connectionId)
        throw new DocumentError('INVALID_INPUT');
      const provider = new GoogleDriveProvider(
        {
          async authorize(request, signal) {
            if (
              request.ownerId !== actor.subject ||
              request.selectionId !== selectionId ||
              request.connectionId !== expected.connectionId ||
              request.expectedEpoch !== expected.epoch
            )
              throw new DocumentError('AUTHORITY_CHANGED');
            const current = await repository.loadSelectionForRefresh(
              actor,
              selectionId,
              signal,
            );
            assertSameSelection(expected, current);
            const credential = await googleCredential(
              actor,
              current.connectionId!,
              current.epoch,
              signal,
            );
            // Expiry is bypassed only for metadata needed to refresh. Ordinary
            // authority must be current before dispatching provider content.
            assertSameSelection(
              expected,
              await repository.loadSelection(actor, selectionId, signal),
            );
            return {
              ...credential,
              fileId: current.providerItemId,
            };
          },
        },
        options.googleFetch,
      );
      // Refresh before the ordinary checkpoint read, which continues to deny
      // expired grants just like content reads and commits.
      await googleCredential(
        actor,
        expected.connectionId,
        expected.epoch,
        context.signal,
      );
      const checkpoint = await repository.checkpoint(
        actor,
        selectionId,
        context.signal,
      );
      const read = (cursor?: string) =>
        provider.readSelected(
          {
            ownerId: actor.subject,
            connectionId: expected.connectionId!,
            selectionId,
            expectedEpoch: expected.epoch,
          },
          {
            signal: context.signal,
            budget: budget(context),
            ...(cursor ? { checkpoint: cursor } : {}),
          },
        );
      let output;
      try {
        try {
          output = await read(
            typeof checkpoint === 'string' ? checkpoint : undefined,
          );
        } catch (error) {
          // A stale cursor is never authority. Restart this one selected file once,
          // retaining the durable cursor until a fully authorized atomic commit.
          if (
            !(error instanceof GoogleDriveError) ||
            error.code !== 'cursor_invalid' ||
            typeof checkpoint !== 'string'
          )
            throw error;
          check(context);
          output = await read();
        }
      } catch (error) {
        if (
          error instanceof GoogleDriveError &&
          (error.code === 'permission_denied' || error.code === 'not_found')
        )
          await repository.setUnavailable(actor, expected, context.signal);
        throw error;
      }
      if (output.status === 'deleted' || output.status === 'unsupported') {
        check(context);
        await repository.setUnavailable(actor, expected, context.signal);
        return { status: output.status, selectionId };
      }
      if (output.status === 'unchanged') {
        check(context);
        // Even a checkpoint hit must use the current owned, available stored version.
        const document = await repository.read(
          actor,
          selectionId,
          context.signal,
        );
        if (!document?.available) throw new DocumentError('SOURCE_UNAVAILABLE');
        return { status: 'unchanged' as const, document };
      }
      let extracted;
      try {
        check(context);
        extracted = await extractDocument(
          { bytes: output.bytes, mediaType: output.mimeType },
          context,
        );
        check(context);
      } catch (error) {
        // readSelected confirmed the same provider revision before and after download.
        // Even cancellation after that confirmation must stop serving older bytes.
        // Give this authority-checked cleanup its own short, bounded lifetime.
        await repository.setExtractionUnavailable(
          actor,
          expected,
          output.metadata.revision,
          AbortSignal.timeout(2000),
        );
        throw error;
      }
      const document = await repository.commit(
        actor,
        expected,
        {
          revision: output.metadata.revision,
          observedAt: output.metadata.observedAt,
          modifiedAt: output.metadata.modifiedAt,
          providerMediaType: output.metadata.mimeType,
          mode: options.googleMode,
        },
        extracted,
        output.checkpoint,
        context.signal,
      );
      return { status: 'updated' as const, document };
    },
    /** Authenticated upload, independently labeled manual; never invent an Overleaf connection. */
    async importManual(
      actorInput: Actor,
      raw: unknown,
      archive: Uint8Array,
      context: DocumentOperation,
    ) {
      context = bounded(context);
      const actor = parseDocument(actorSchema, actorInput);
      const input = parseDocument(
        z.strictObject({
          projectId: z.uuid(),
          expectedProjectVersion: z.number().int().positive(),
        }),
        raw,
      );
      check(context);
      await repository.list(
        actor,
        { projectId: input.projectId, limit: 1 },
        context.signal,
      );
      check(context);
      const observation = await readManualProjectZip(archive, {
        signal: context.signal,
      });
      if (!observation.files.length) throw new DocumentError('UNSUPPORTED');
      // Validate/extract all files before the first durable write. Each file/checkpoint remains atomic.
      const files = [];
      for (const file of observation.files) {
        check(context);
        files.push({
          file,
          extracted: await extractDocument(
            { bytes: file.bytes, mediaType: file.mediaType },
            context,
          ),
        });
      }
      const documents = [];
      for (const { file, extracted } of files) {
        try {
          check(context);
          const itemId =
            'manual:' +
            input.projectId +
            ':' +
            createHash('sha256').update(file.path).digest('hex');
          const selection = await repository.select(
            actor,
            {
              ...input,
              connectionId: null,
              epoch: 0,
              provider: 'manual_zip',
              providerItemId: itemId,
            },
            context.signal,
          );
          documents.push(
            await repository.commit(
              actor,
              selection,
              {
                revision: observation.revision,
                observedAt: observation.observedAt,
                mode: 'manual',
                providerPath: file.path,
                providerMediaType: file.mediaType,
              },
              extracted,
              { revision: observation.revision },
              context.signal,
            ),
          );
        } catch (error) {
          if (!documents.length) throw error;
          // A completed per-document transaction cannot be retracted by a later cancellation.
          return {
            status: 'partial' as const,
            mode: 'manual' as const,
            sourceId: observation.sourceId,
            documents,
            failedFiles: files.length - documents.length,
            errorCode:
              error instanceof DocumentError
                ? error.code
                : 'STORAGE_UNAVAILABLE',
          };
        }
      }
      return {
        status: 'complete' as const,
        mode: 'manual' as const,
        sourceId: observation.sourceId,
        documents,
      };
    },
  };
}
function assertSameSelection(
  expected: DocumentSelection,
  current: DocumentSelection,
): void {
  if (
    !current.enabled ||
    current.revision !== expected.revision ||
    current.epoch !== expected.epoch ||
    current.connectionId !== expected.connectionId ||
    current.documentId !== expected.documentId ||
    current.providerItemId !== expected.providerItemId
  )
    throw new DocumentError('AUTHORITY_CHANGED');
}
