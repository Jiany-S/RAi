import { createHash } from 'node:crypto';
import type { z } from 'zod';
import { actorSchema } from '../domain/context.js';
import type { Actor } from '../domain/context.js';
import {
  CitationProjectError,
  MAX_UPLOAD_BYTES,
  citationProjectSchema,
  deleteProjectInputSchema,
  documentSnapshotSchema,
  importIdSchema,
  importInputSchema,
  importReceiptSchema,
  intakeResultSchema,
  listProjectsInputSchema,
  projectDetailSchema,
  projectIdSchema,
  projectPageSchema,
  renameProjectInputSchema,
} from './contracts.js';
import type {
  CitationProject,
  DocumentSnapshot,
  ImportReceipt,
  IntakeResult,
  ProjectDetail,
  ProjectPage,
  UploadMediaType,
} from './contracts.js';
import type {
  CitationProjectRepository,
  PreparedImport,
} from './repository.js';

function owner(actor: Actor): string {
  const parsed = actorSchema.safeParse(actor);
  if (!parsed.success) throw new CitationProjectError('UNAUTHORIZED');
  return parsed.data.subject;
}
function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new CitationProjectError('INVALID_INPUT');
  return result.data;
}
function output<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new CitationProjectError('STORAGE_UNAVAILABLE');
  return result.data;
}
function check(signal: AbortSignal) {
  if (signal.aborted) throw new CitationProjectError('CANCELLED');
}
/** A lost response after commit is retried with the same owner-bound key. */
async function call<T>(
  signal: AbortSignal,
  action: () => Promise<T>,
): Promise<T> {
  check(signal);
  let abort!: () => void;
  const stopped = new Promise<never>((_resolve, reject) => {
    abort = () => reject(new CitationProjectError('CANCELLED'));
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([
      stopped,
      Promise.resolve().then(() => {
        check(signal);
        return action();
      }),
    ]);
  } catch (error) {
    if (signal.aborted) throw new CitationProjectError('CANCELLED');
    if (error instanceof CitationProjectError) throw error;
    throw new CitationProjectError('STORAGE_UNAVAILABLE');
  } finally {
    signal.removeEventListener('abort', abort);
  }
}
function mediaType(bytes: Uint8Array, hint?: string): UploadMediaType {
  const header = Buffer.from(bytes.subarray(0, 1024));
  const detected =
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 3 && bytes[3] === 4) || (bytes[2] === 5 && bytes[3] === 6))
      ? 'application/zip'
      : header.indexOf('%PDF-') >= 0
        ? 'application/pdf'
        : undefined;
  const supplied = hint?.toLowerCase().split(';')[0]?.trim();
  const normalized =
    supplied === 'application/x-zip-compressed' ? 'application/zip' : supplied;
  if (
    !detected ||
    (normalized &&
      normalized !== 'application/octet-stream' &&
      normalized !== detected)
  )
    throw new CitationProjectError('UNSUPPORTED_MEDIA_TYPE');
  return detected;
}
function filename(value: string | undefined, type: UploadMediaType): string {
  if (!value) return type === 'application/pdf' ? 'draft.pdf' : 'source.zip';
  if (
    value.includes('://') ||
    /[\x00-\x1f\x7f?#]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
      value,
    )
  )
    throw new CitationProjectError('INVALID_INPUT');
  const name = value
    .replace(/\\/gu, '/')
    .split('/')
    .at(-1)!
    .normalize('NFC')
    .trim();
  if (!name || name === '.' || name === '..')
    throw new CitationProjectError('INVALID_INPUT');
  return name;
}
function ownedProject(
  project: CitationProject,
  ownerId: string,
  projectId?: string,
) {
  if (
    project.ownerId !== ownerId ||
    (projectId !== undefined && project.id !== projectId)
  )
    throw new CitationProjectError('STORAGE_UNAVAILABLE');
}

/**
 * Selected-upload boundary, not a URL downloader or an inference/extraction
 * runner. The transport must authorize the native file handoff before supplying
 * these bytes. Neither filenames nor host file IDs establish manuscript identity.
 */
export function createCitationProjectService(
  repository: CitationProjectRepository,
) {
  return {
    async importFile(
      actor: Actor,
      raw: unknown,
      bytes: Uint8Array,
      signal: AbortSignal,
    ): Promise<IntakeResult> {
      const ownerId = owner(actor);
      check(signal);
      const input = parse(importInputSchema, raw);
      if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0)
        throw new CitationProjectError('INVALID_INPUT');
      if (bytes.byteLength > MAX_UPLOAD_BYTES)
        throw new CitationProjectError('UPLOAD_TOO_LARGE');
      const privateBytes = Uint8Array.from(bytes);
      const type = mediaType(privateBytes, input.mediaType);
      const displayName = filename(input.filename, type);
      const rawHash = createHash('sha256').update(privateBytes).digest('hex');
      const title =
        input.title ??
        (displayName
          .replace(/\.(?:pdf|zip)$/iu, '')
          .slice(0, 200)
          .replace(/[\uD800-\uDBFF]$/u, '')
          .trim() ||
          'Untitled project');
      const requestHash = createHash('sha256')
        .update(
          JSON.stringify([
            'citation-project-import@1',
            ownerId,
            input.projectId ?? null,
            input.newProject ?? false,
            'draft',
            type,
            rawHash,
            input.title ?? null,
          ]),
        )
        .digest('hex');
      const prepared: PreparedImport = {
        idempotencyKey: input.idempotencyKey,
        ...(input.projectId === undefined
          ? {}
          : { projectId: input.projectId }),
        ...(input.expectedVersion === undefined
          ? {}
          : { expectedVersion: input.expectedVersion }),
        newProject: input.newProject ?? false,
        title,
        filename: displayName,
        role: 'draft',
        mediaType: type,
        byteLength: privateBytes.byteLength,
        rawHash,
        requestHash,
        bytes: privateBytes,
      };
      const result = output(
        intakeResultSchema,
        await call(signal, () =>
          repository.importFile(ownerId, prepared, signal),
        ),
      );
      if (result.status === 'needs_target') {
        for (const project of result.projects) ownedProject(project, ownerId);
        if (
          input.projectId ||
          input.newProject ||
          new Set(result.projects.map((project) => project.id)).size !==
            result.projects.length
        )
          throw new CitationProjectError('STORAGE_UNAVAILABLE');
      } else {
        ownedProject(result.project, ownerId, input.projectId);
        if (
          result.snapshot.projectId !== result.project.id ||
          result.snapshot.documentId !== result.project.documentId ||
          result.snapshot.rawHash !== rawHash ||
          result.snapshot.byteLength !== privateBytes.byteLength ||
          result.snapshot.mediaType !== type ||
          result.receipt.projectId !== result.project.id ||
          result.receipt.documentId !== result.project.documentId ||
          result.receipt.snapshotId !== result.snapshot.id ||
          result.receipt.id !== result.snapshot.importId
        )
          throw new CitationProjectError('STORAGE_UNAVAILABLE');
      }
      return result;
    },
    async list(
      actor: Actor,
      raw: unknown,
      signal: AbortSignal,
    ): Promise<ProjectPage> {
      const ownerId = owner(actor),
        input = parse(listProjectsInputSchema, raw);
      const result = output(
        projectPageSchema,
        await call(signal, () => repository.list(ownerId, input, signal)),
      );
      for (const project of result.projects) ownedProject(project, ownerId);
      if (
        result.projects.length > input.limit ||
        new Set(result.projects.map((project) => project.id)).size !==
          result.projects.length
      )
        throw new CitationProjectError('STORAGE_UNAVAILABLE');
      return result;
    },
    async get(
      actor: Actor,
      rawId: unknown,
      signal: AbortSignal,
    ): Promise<ProjectDetail> {
      const ownerId = owner(actor),
        id = parse(projectIdSchema, rawId);
      const value = await call(signal, () =>
        repository.get(ownerId, id, signal),
      );
      if (!value) throw new CitationProjectError('NOT_FOUND');
      const result = output(projectDetailSchema, value);
      ownedProject(result.project, ownerId, id);
      if (
        result.snapshots.some(
          (snapshot) =>
            snapshot.projectId !== id ||
            snapshot.documentId !== result.project.documentId,
        )
      )
        throw new CitationProjectError('STORAGE_UNAVAILABLE');
      return result;
    },
    async rename(
      actor: Actor,
      raw: unknown,
      signal: AbortSignal,
    ): Promise<CitationProject> {
      const ownerId = owner(actor),
        input = parse(renameProjectInputSchema, raw);
      const value = await call(signal, () =>
        repository.rename(ownerId, input, signal),
      );
      if (!value) throw new CitationProjectError('NOT_FOUND');
      const result = output(citationProjectSchema, value);
      ownedProject(result, ownerId, input.projectId);
      return result;
    },
    async delete(
      actor: Actor,
      raw: unknown,
      signal: AbortSignal,
    ): Promise<{ deleted: true }> {
      const ownerId = owner(actor),
        input = parse(deleteProjectInputSchema, raw);
      if (
        !(await call(signal, () => repository.delete(ownerId, input, signal)))
      )
        throw new CitationProjectError('NOT_FOUND');
      return { deleted: true };
    },
    async getImport(
      actor: Actor,
      rawId: unknown,
      signal: AbortSignal,
    ): Promise<ImportReceipt> {
      const ownerId = owner(actor),
        id = parse(importIdSchema, rawId);
      const value = await call(signal, () =>
        repository.getImport(ownerId, id, signal),
      );
      if (!value) throw new CitationProjectError('NOT_FOUND');
      const result = output(importReceiptSchema, value);
      if (result.id !== id)
        throw new CitationProjectError('STORAGE_UNAVAILABLE');
      return result;
    },
    async getSnapshot(
      actor: Actor,
      rawProjectId: unknown,
      rawSnapshotId: unknown,
      signal: AbortSignal,
    ): Promise<DocumentSnapshot> {
      const ownerId = owner(actor),
        projectId = parse(projectIdSchema, rawProjectId),
        snapshotId = parse(projectIdSchema, rawSnapshotId);
      const value = await call(signal, () =>
        repository.getSnapshot(ownerId, projectId, snapshotId, signal),
      );
      if (!value) throw new CitationProjectError('NOT_FOUND');
      const result = output(documentSnapshotSchema, value);
      if (result.id !== snapshotId || result.projectId !== projectId)
        throw new CitationProjectError('STORAGE_UNAVAILABLE');
      return result;
    },
  };
}
export type CitationProjectService = ReturnType<
  typeof createCitationProjectService
>;
