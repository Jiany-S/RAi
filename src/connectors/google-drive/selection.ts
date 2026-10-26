import {
  boundedString,
  GoogleDriveError,
  GoogleOperation,
} from './transport.js';
import type { DriveBudget, GoogleFetch } from './transport.js';
import type { DriveMetadata } from './provider.js';

export interface DriveConnectionRequest {
  ownerId: string;
  connectionId: string;
  expectedEpoch: number;
}
export interface DriveConnectionAuthority {
  /** Active owned Google connection with exactly drive.file. This port never authorizes content reads. */
  authorize(
    input: DriveConnectionRequest,
    signal: AbortSignal,
  ): Promise<{ epoch: number; accessToken: string }>;
}
export type DriveCandidateResult =
  | { status: 'verified'; metadata: DriveMetadata }
  | {
      status: 'unsupported';
      canonicalId: string;
      reason:
        | 'folder_requires_individual_selection'
        | 'shortcut_not_followed'
        | 'unsupported_mime';
    };

/** Metadata-only verification of an untrusted Picker candidate. The caller must still persist user intent atomically. */
export class GoogleDriveCandidateVerifier {
  constructor(
    private readonly authority: DriveConnectionAuthority,
    private readonly fetcher: GoogleFetch = fetch,
  ) {}
  async verifyPickerCandidate(
    input: DriveConnectionRequest & { candidateFileId: string },
    options: { signal: AbortSignal; budget: DriveBudget },
  ): Promise<DriveCandidateResult> {
    if (
      !input.ownerId ||
      !input.connectionId ||
      !Number.isSafeInteger(input.expectedEpoch) ||
      input.expectedEpoch < 1 ||
      !/^[A-Za-z0-9_-]{1,256}$/.test(input.candidateFileId)
    )
      throw new GoogleDriveError('invalid_input');
    const op = new GoogleOperation(
      this.fetcher,
      options.budget,
      options.signal,
    );
    const connection = {
      ownerId: input.ownerId,
      connectionId: input.connectionId,
      expectedEpoch: input.expectedEpoch,
    };
    const authorize = async () => {
      op.check();
      try {
        const current = await op.run(
          this.authority.authorize(connection, op.signal),
        );
        op.check();
        if (current.epoch !== input.expectedEpoch)
          throw new GoogleDriveError('reconnect_required');
        return current;
      } catch (error) {
        op.check();
        throw error instanceof GoogleDriveError
          ? error
          : new GoogleDriveError('permission_denied');
      }
    };
    const credentials = await authorize();
    const url = new URL(
      'https://www.googleapis.com/drive/v3/files/' + input.candidateFileId,
    );
    url.search = new URLSearchParams({
      fields:
        'id,name,mimeType,version,modifiedTime,trashed,isAppAuthorized,capabilities(canDownload)',
      supportsAllDrives: 'true',
    }).toString();
    const raw = await op.json(url, {
      headers: {
        authorization: 'Bearer ' + boundedString(credentials.accessToken),
      },
    });
    await authorize();
    if (raw.id !== input.candidateFileId || typeof raw.trashed !== 'boolean')
      throw new GoogleDriveError('invalid_response');
    if (raw.isAppAuthorized !== true)
      throw new GoogleDriveError('permission_denied');
    if (raw.trashed) throw new GoogleDriveError('unavailable');
    const mimeType = boundedString(raw.mimeType, 256);
    const reason =
      mimeType === 'application/vnd.google-apps.folder'
        ? 'folder_requires_individual_selection'
        : mimeType === 'application/vnd.google-apps.shortcut'
          ? 'shortcut_not_followed'
          : ![
                'application/vnd.google-apps.document',
                'application/pdf',
                'text/plain',
              ].includes(mimeType)
            ? 'unsupported_mime'
            : null;
    if (reason)
      return {
        status: 'unsupported',
        canonicalId: input.candidateFileId,
        reason,
      };
    if (
      (raw.capabilities as Record<string, unknown> | undefined)?.canDownload !==
      true
    )
      throw new GoogleDriveError('permission_denied');
    const revision = boundedString(raw.version, 30),
      modifiedAt = boundedString(raw.modifiedTime, 64);
    if (
      !/^\d{1,30}$/.test(revision) ||
      !Number.isFinite(Date.parse(modifiedAt))
    )
      throw new GoogleDriveError('invalid_response');
    return {
      status: 'verified',
      metadata: {
        provider: 'google_drive',
        canonicalId: input.candidateFileId,
        revision,
        name: boundedString(raw.name, 1024),
        mimeType,
        modifiedAt,
        observedAt: new Date().toISOString(),
      },
    };
  }
}
