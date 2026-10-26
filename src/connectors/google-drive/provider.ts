import { createHash } from 'node:crypto';
import {
  boundedString,
  GoogleDriveError,
  GoogleOperation,
} from './transport.js';
import type { DriveBudget, GoogleFetch } from './transport.js';

export interface DriveSelectionRequest {
  ownerId: string;
  connectionId: string;
  selectionId: string;
  expectedEpoch: number;
}
export interface DriveAuthority {
  /** Server-owned selection + active connection + scope check. Never resolve an arbitrary browser file ID here. */
  authorize(
    input: DriveSelectionRequest,
    signal: AbortSignal,
  ): Promise<{ fileId: string; epoch: number; accessToken: string }>;
}
export interface DriveMetadata {
  provider: 'google_drive';
  canonicalId: string;
  revision: string;
  name: string;
  mimeType: string;
  modifiedAt: string;
  observedAt: string;
}
export type DriveReadResult =
  | {
      status: 'ready';
      metadata: DriveMetadata;
      bytes: Uint8Array;
      mimeType: 'text/plain' | 'application/pdf';
      checkpoint: string;
      mode: 'selected_revision_polling';
    }
  | {
      status: 'unchanged';
      metadata: DriveMetadata;
      checkpoint: string;
      mode: 'selected_revision_polling';
    }
  | {
      status: 'deleted';
      canonicalId: string;
      observedAt: string;
      mode: 'selected_revision_polling';
    }
  | {
      status: 'unsupported';
      canonicalId: string;
      reason:
        | 'folder_requires_individual_selection'
        | 'shortcut_not_followed'
        | 'unsupported_mime';
      mode: 'selected_revision_polling';
    };

const FILE_ID = /^[A-Za-z0-9_-]{1,256}$/;
const fields =
  'id,name,mimeType,version,modifiedTime,trashed,size,capabilities(canDownload)';
function fileId(value: string) {
  if (!FILE_ID.test(value)) throw new GoogleDriveError('invalid_input');
  return value;
}
function identity(input: DriveSelectionRequest, id: string) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        input.ownerId,
        input.connectionId,
        input.selectionId,
        input.expectedEpoch,
        id,
      ]),
    )
    .digest('hex');
}
const mode = 'selected_revision_polling' as const;
/** Raw payload boundary: PDF parsing/pages/encryption and UTF-8 validation belong to the shared extractor. */
export class GoogleDriveProvider {
  constructor(
    private readonly authority: DriveAuthority,
    private readonly fetcher: GoogleFetch = fetch,
  ) {}
  async readSelected(
    input: DriveSelectionRequest,
    options: { signal: AbortSignal; budget: DriveBudget; checkpoint?: string },
  ): Promise<DriveReadResult> {
    if (
      !input.ownerId ||
      !input.connectionId ||
      !input.selectionId ||
      !Number.isSafeInteger(input.expectedEpoch) ||
      input.expectedEpoch < 1
    )
      throw new GoogleDriveError('invalid_input');
    const op = new GoogleOperation(
      this.fetcher,
      options.budget,
      options.signal,
    );
    op.check();
    const authorize = async () => {
      try {
        return await op.run(this.authority.authorize(input, op.signal));
      } catch (error) {
        op.check();
        throw error instanceof GoogleDriveError
          ? error
          : new GoogleDriveError('permission_denied');
      }
    };
    const auth = await authorize();
    op.check();
    if (auth.epoch !== input.expectedEpoch)
      throw new GoogleDriveError('reconnect_required');
    const id = fileId(auth.fileId),
      binding = identity(input, id);
    const headers = {
      authorization: 'Bearer ' + boundedString(auth.accessToken),
    };
    let previous: string | undefined;
    if (options.checkpoint !== undefined) {
      if (options.checkpoint.length > 1024)
        throw new GoogleDriveError('cursor_invalid');
      try {
        const cursor: unknown = JSON.parse(
          Buffer.from(options.checkpoint, 'base64url').toString('utf8'),
        );
        if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor))
          throw new Error();
        const data = cursor as Record<string, unknown>;
        if (
          data.v !== 1 ||
          data.binding !== binding ||
          typeof data.revision !== 'string' ||
          !/^\d{1,30}$/.test(data.revision) ||
          Object.keys(data).length !== 3
        )
          throw new Error();
        previous = data.revision;
      } catch {
        throw new GoogleDriveError('cursor_invalid');
      }
    }
    const metadataURL = new URL(
      'https://www.googleapis.com/drive/v3/files/' + id,
    );
    metadataURL.search = new URLSearchParams({
      fields,
      supportsAllDrives: 'true',
    }).toString();
    const raw = await op.json(metadataURL, { headers });
    if (raw.id !== id || typeof raw.trashed !== 'boolean')
      throw new GoogleDriveError('invalid_response');
    const recheck = async () => {
      op.check();
      const current = await authorize();
      op.check();
      if (current.epoch !== auth.epoch || current.fileId !== id)
        throw new GoogleDriveError('reconnect_required');
    };
    await recheck();
    if (raw.trashed)
      return {
        status: 'deleted',
        canonicalId: id,
        observedAt: new Date().toISOString(),
        mode,
      };
    const mimeType = boundedString(raw.mimeType, 256);
    if (mimeType === 'application/vnd.google-apps.folder')
      return {
        status: 'unsupported',
        canonicalId: id,
        reason: 'folder_requires_individual_selection',
        mode,
      };
    if (mimeType === 'application/vnd.google-apps.shortcut')
      return {
        status: 'unsupported',
        canonicalId: id,
        reason: 'shortcut_not_followed',
        mode,
      };
    if (
      ![
        'application/vnd.google-apps.document',
        'application/pdf',
        'text/plain',
      ].includes(mimeType)
    )
      return {
        status: 'unsupported',
        canonicalId: id,
        reason: 'unsupported_mime',
        mode,
      };
    const capabilities = raw.capabilities as
      Record<string, unknown> | undefined;
    if (capabilities?.canDownload !== true)
      throw new GoogleDriveError('permission_denied');
    const revision = boundedString(raw.version, 30),
      modifiedAt = boundedString(raw.modifiedTime, 64);
    if (
      !/^\d{1,30}$/.test(revision) ||
      !Number.isFinite(Date.parse(modifiedAt))
    )
      throw new GoogleDriveError('invalid_response');
    const metadata: DriveMetadata = {
      provider: 'google_drive',
      canonicalId: id,
      revision,
      name: boundedString(raw.name, 1024),
      mimeType,
      modifiedAt,
      observedAt: new Date().toISOString(),
    };
    const checkpoint = Buffer.from(
      JSON.stringify({ v: 1, binding, revision }),
    ).toString('base64url');
    if (previous === revision)
      return { status: 'unchanged', metadata, checkpoint, mode };
    if (
      raw.size !== undefined &&
      (typeof raw.size !== 'string' ||
        !/^\d+$/.test(raw.size) ||
        Number(raw.size) > options.budget.maxBytes)
    )
      throw new GoogleDriveError('budget_exceeded');
    const docs = mimeType === 'application/vnd.google-apps.document';
    const contentURL = new URL(
      'https://www.googleapis.com/drive/v3/files/' +
        id +
        (docs ? '/export' : ''),
    );
    contentURL.search = new URLSearchParams(
      docs
        ? { mimeType: 'text/plain' }
        : { alt: 'media', supportsAllDrives: 'true' },
    ).toString();
    await recheck();
    const bytes = await op.request(contentURL, { headers });
    await recheck();
    const after = await op.json(metadataURL, { headers });
    await recheck();
    if (
      after.id !== id ||
      after.version !== revision ||
      after.trashed !== false ||
      after.mimeType !== mimeType
    )
      throw new GoogleDriveError('revision_changed');
    return {
      status: 'ready',
      metadata,
      bytes,
      mimeType: docs
        ? 'text/plain'
        : (mimeType as 'text/plain' | 'application/pdf'),
      checkpoint,
      mode,
    };
  }
}

/** Picker callback IDs are candidates, not authorization. Persist only after server ownership/scope checks. */
export function parseGooglePickerSelection(value: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new GoogleDriveError('invalid_input');
  const data = value as Record<string, unknown>;
  if (
    data.action !== 'picked' ||
    !Array.isArray(data.docs) ||
    !data.docs.length ||
    data.docs.length > 20
  )
    throw new GoogleDriveError('invalid_input');
  return [
    ...new Set(
      data.docs.map((doc: unknown) => {
        if (!doc || typeof doc !== 'object' || Array.isArray(doc))
          throw new GoogleDriveError('invalid_input');
        const id = (doc as Record<string, unknown>).id;
        if (typeof id !== 'string') throw new GoogleDriveError('invalid_input');
        return fileId(id);
      }),
    ),
  ];
}
