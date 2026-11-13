import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDocumentService } from '../../src/documents/service.js';
import type {
  DocumentConnections,
  DocumentOperation,
} from '../../src/documents/service.js';
import {
  DocumentError,
  sourceVersionSchema,
} from '../../src/documents/contracts.js';
import type {
  DocumentRepository,
  DocumentSelection,
  StoredDocument,
} from '../../src/documents/contracts.js';
import { DRIVE_FILE_SCOPE } from '../../src/connectors/google-drive/index.js';
import * as extraction from '../../src/documents/extract.js';

const owner = { subject: '11111111-1111-4111-8111-111111111111' };
const foreign = { subject: '22222222-2222-4222-8222-222222222222' };
const projectId = '33333333-3333-4333-8333-333333333333';
const connectionId = '44444444-4444-4444-8444-444444444444';
const selectionId = '55555555-5555-4555-8555-555555555555';
const documentId = '66666666-6666-4666-8666-666666666666';
const context = (): DocumentOperation => ({
  signal: new AbortController().signal,
  deadlineAt: Date.now() + 5000,
});
const sha = (input: string | Uint8Array) =>
  createHash('sha256').update(input).digest('hex');
const selection: DocumentSelection = {
  id: selectionId,
  documentId,
  ownerId: owner.subject,
  projectId,
  connectionId,
  provider: 'google_drive',
  providerItemId: 'selected_file_1',
  epoch: 2,
  revision: 1,
  enabled: true,
};
const candidate = {
  projectId,
  expectedProjectVersion: 1,
  connectionId,
  expectedEpoch: 2,
  candidateFileId: 'selected_file_1',
};
const metadata = (extra: Record<string, unknown> = {}) => ({
  id: 'selected_file_1',
  name: 'Synthetic selected source',
  mimeType: 'text/plain',
  version: '3',
  modifiedTime: '2026-10-26T12:00:00Z',
  trashed: false,
  isAppAuthorized: true,
  capabilities: { canDownload: true },
  ...extra,
});

/** Test-only ports. These maps are fixtures, never a production persistence fallback.
 * They enforce the repository's declared owner/atomic authority contract so tests
 * exercise orchestration; real transaction/isolation proof belongs to PostgreSQL tests.
 */
function fixture() {
  let epoch = 2;
  let scopes = [DRIVE_FILE_SCOPE];
  let beforeCommit: (() => void) | undefined;
  const selections = new Map<string, DocumentSelection>([
    [selectionId, { ...selection }],
  ]);
  const documents = new Map<string, StoredDocument>();
  const checkpoints = new Map<string, unknown>();
  const owned = (actor: typeof owner) => {
    if (actor.subject !== owner.subject) throw new DocumentError('NOT_FOUND');
  };
  const current = (actor: typeof owner, id: string) => {
    owned(actor);
    const value = selections.get(id);
    if (!value || !value.enabled) throw new DocumentError('NOT_FOUND');
    return value;
  };
  const stopped = (signal: AbortSignal) => {
    if (signal.aborted) throw new DocumentError('CANCELLED');
  };
  const repository: DocumentRepository = {
    list: vi.fn(async (actor, input, signal) => {
      stopped(signal);
      owned(actor);
      if (input.projectId !== projectId) throw new DocumentError('NOT_FOUND');
      return {
        selections: [...selections.values()].filter((item) => item.enabled),
      };
    }),
    select: vi.fn(async (actor, input, signal) => {
      stopped(signal);
      owned(actor);
      if (input.projectId !== projectId) throw new DocumentError('NOT_FOUND');
      if (input.expectedProjectVersion !== 1)
        throw new DocumentError('VERSION_CONFLICT');
      if (input.provider !== 'manual_zip' && input.epoch !== epoch)
        throw new DocumentError('AUTHORITY_CHANGED');
      const existing = [...selections.values()].find(
        (item) => item.providerItemId === input.providerItemId,
      );
      if (existing) return existing;
      const index = selections.size + 1;
      const created: DocumentSelection = {
        ...selection,
        id: `77777777-7777-4777-8777-${String(index).padStart(12, '0')}`,
        documentId: `88888888-8888-4888-8888-${String(index).padStart(12, '0')}`,
        provider: input.provider,
        providerItemId: input.providerItemId,
        connectionId: input.connectionId,
        epoch: input.epoch,
      };
      selections.set(created.id, created);
      return created;
    }),
    loadSelection: vi.fn(async (actor, id, signal) => {
      stopped(signal);
      return { ...current(actor, id) };
    }),
    loadSelectionForRefresh: vi.fn(async (actor, id, signal) => {
      stopped(signal);
      return { ...current(actor, id) };
    }),
    checkpoint: vi.fn(async (actor, id, signal) => {
      stopped(signal);
      current(actor, id);
      return checkpoints.get(id);
    }),
    read: vi.fn(async (actor, id, signal) => {
      stopped(signal);
      current(actor, id);
      return documents.get(id);
    }),
    commit: vi.fn(
      async (actor, expected, source, extracted, checkpoint, signal) => {
        beforeCommit?.();
        stopped(signal);
        const active = current(actor, expected.id);
        if (
          active.revision !== expected.revision ||
          active.epoch !== expected.epoch ||
          (expected.provider !== 'manual_zip' && epoch !== expected.epoch)
        )
          throw new DocumentError('AUTHORITY_CHANGED');
        const checkedSource = sourceVersionSchema.parse(source);
        const stored: StoredDocument = {
          id: expected.documentId,
          ownerId: actor.subject,
          projectId: expected.projectId,
          connectionId: expected.connectionId,
          selectionId: expected.id,
          provider: expected.provider,
          providerItemId: expected.providerItemId,
          revision: checkedSource.revision,
          epoch: expected.epoch,
          observedAt: checkedSource.observedAt,
          ...(checkedSource.modifiedAt
            ? { modifiedAt: checkedSource.modifiedAt }
            : {}),
          providerMediaType:
            checkedSource.providerMediaType ?? extracted.sourceMediaType,
          ...(checkedSource.providerPath
            ? { providerPath: checkedSource.providerPath }
            : {}),
          mode: checkedSource.mode,
          content: extracted.text,
          contentHash: extracted.contentHash,
          rawContentHash: extracted.rawContentHash,
          mediaType: extracted.mediaType,
          sourceMediaType: extracted.sourceMediaType,
          extractorVersion: extracted.extractorVersion,
          locators: extracted.locators,
          status: extracted.status,
          warnings: extracted.warnings,
          selected: true,
          available: true,
        };
        documents.set(expected.id, stored);
        checkpoints.set(expected.id, checkpoint);
        return stored;
      },
    ),
    setUnavailable: vi.fn(async (actor, expected, signal) => {
      stopped(signal);
      current(actor, expected.id);
      const stored = documents.get(expected.id);
      if (stored) documents.set(expected.id, { ...stored, available: false });
    }),
    setExtractionUnavailable: vi.fn(
      async (actor, expected, failedRevision, signal) => {
        stopped(signal);
        const active = current(actor, expected.id);
        if (active.revision !== expected.revision || epoch !== expected.epoch)
          throw new DocumentError('AUTHORITY_CHANGED');
        const stored = documents.get(expected.id);
        if (
          !stored ||
          (/^\d+$/.test(stored.revision) &&
            BigInt(stored.revision) < BigInt(failedRevision))
        ) {
          if (stored)
            documents.set(expected.id, { ...stored, available: false });
          for (const [id, selected] of selections)
            if (selected.enabled && selected.documentId === expected.documentId)
              selections.set(id, {
                ...selected,
                revision: selected.revision + 1,
              });
        }
      },
    ),
    unselect: vi.fn(async (actor, id, signal) => {
      stopped(signal);
      selections.set(id, { ...current(actor, id), enabled: false });
    }),
  };
  const connections: DocumentConnections = {
    get: vi.fn(async (actor, id) => {
      owned(actor);
      if (id !== connectionId) throw new DocumentError('NOT_FOUND');
      return {
        provider: 'google_drive',
        status: 'active',
        scopes,
        localAccessEnabled: true,
      };
    }),
    credential: vi.fn(async (actor) => {
      owned(actor);
      return { credentials: { accessToken: 'synthetic-service-token' }, epoch };
    }),
    assertEpoch: vi.fn(async (actor, _id, expected) => {
      owned(actor);
      if (epoch !== expected) throw new DocumentError('AUTHORITY_CHANGED');
    }),
  };
  const replies: (() => Response)[] = [];
  const fetcher = vi.fn<typeof fetch>(async () => {
    const next = replies.shift();
    if (!next) throw new Error('Unexpected HTTP fixture request');
    return next();
  });
  const enqueue = (
    ...values: (
      Record<string, unknown> | string | Uint8Array | (() => Response)
    )[]
  ) => {
    for (const value of values)
      replies.push(
        typeof value === 'function'
          ? value
          : () =>
              new Response(
                value instanceof Uint8Array
                  ? Uint8Array.from(value)
                  : typeof value === 'string'
                    ? value
                    : JSON.stringify(value),
              ),
      );
  };
  const service = createDocumentService({
    repository,
    connections,
    googleMode: 'fixture',
    googleFetch: fetcher,
  });
  return {
    service,
    repository,
    connections,
    fetcher,
    enqueue,
    documents,
    checkpoints,
    setScopes(value: string[]) {
      scopes = value;
    },
    revoke() {
      epoch++;
    },
    beforeCommit(value: () => void) {
      beforeCommit = value;
    },
  };
}

// Python 3.14 stdlib zipfile-generated synthetic archive, not a custom ZIP parser.
const manualArchive = () =>
  Buffer.from(
    'UEsDBBQAAAAIAOWhWl0dV68EKwAAAC8AAAARAAAAY2hhcHRlcnMvbWFpbi50ZXiLKS/KLEk1tKhOydfNyy/RLSrNq1WwKU4uyiwoscvJLEktSsyx0YfyebkAUEsDBBQAAAAIAOWhWl0rnmqTNgAAADQAAAAJAAAAbm90ZXMudHh080zPyy9KVSgoSi3LzC8tVsjMKy4pKk0uyczPK7ZWKMnILFbILFYozi8tSk5VKEmtKNHj5QIAUEsBAhQAFAAAAAgA5aFaXR1XrwQrAAAALwAAABEAAAAAAAAAAAAAAIABAAAAAGNoYXB0ZXJzL21haW4udGV4UEsBAhQAFAAAAAgA5aFaXSueapM2AAAANAAAAAkAAAAAAAAAAAAAAIABWgAAAG5vdGVzLnR4dFBLBQYAAAAAAgACAHYAAAC3AAAAAAA=',
    'base64',
  );

afterEach(() => vi.restoreAllMocks());

describe('document service with real Google and extraction boundaries', () => {
  it.each([undefined, 'manual', true])(
    'requires an explicit valid server Google mode (%s)',
    (googleMode) => {
      const f = fixture();
      const invalid = {
        repository: f.repository,
        connections: f.connections,
        googleFetch: f.fetcher,
        googleMode,
      };
      expect(() =>
        createDocumentService(
          invalid as unknown as Parameters<typeof createDocumentService>[0],
        ),
      ).toThrow('INVALID_INPUT');
      expect(f.fetcher).not.toHaveBeenCalled();
    },
  );
  it('verifies app-authorized owned metadata before persisting a Picker selection', async () => {
    const f = fixture();
    f.enqueue(metadata());
    const selected = await f.service.selectGoogle(owner, candidate, context());
    expect(selected).toMatchObject(selection);
    expect(f.fetcher).toHaveBeenCalledOnce();
    const url = new URL(String(f.fetcher.mock.calls[0]![0]));
    expect(url.pathname).toBe('/drive/v3/files/selected_file_1');
    expect(url.searchParams.get('fields')).toContain('isAppAuthorized');
    expect(f.repository.select).toHaveBeenCalledWith(
      owner,
      expect.objectContaining({
        providerItemId: 'selected_file_1',
        provider: 'google_drive',
        epoch: 2,
      }),
      expect.any(AbortSignal),
    );
  });

  it('refreshes an active expired grant before verifying a selected file', async () => {
    const f = fixture();
    let refreshed = false;
    vi.mocked(f.connections.get).mockImplementation(async () => ({
      provider: 'google_drive',
      status: refreshed ? 'active' : 'expired',
      scopes: [DRIVE_FILE_SCOPE],
      localAccessEnabled: refreshed,
    }));
    vi.mocked(f.connections.credential).mockImplementation(async () => {
      refreshed = true;
      return {
        credentials: { accessToken: 'synthetic-refreshed-token' },
        epoch: 2,
      };
    });
    f.enqueue(metadata());
    await expect(
      f.service.selectGoogle(owner, candidate, context()),
    ).resolves.toMatchObject(selection);
    expect(refreshed).toBe(true);
    expect(f.repository.select).toHaveBeenCalledOnce();
  });

  it('does not refresh a revoked connection even if an adapter reports local access', async () => {
    const f = fixture();
    vi.mocked(f.connections.get).mockResolvedValue({
      provider: 'google_drive',
      status: 'revoked',
      scopes: [DRIVE_FILE_SCOPE],
      localAccessEnabled: true,
    });
    await expect(
      f.service.selectGoogle(owner, candidate, context()),
    ).rejects.toMatchObject({ code: 'permission_denied' });
    expect(f.connections.credential).not.toHaveBeenCalled();
    expect(f.fetcher).not.toHaveBeenCalled();
  });

  it.each(['revoked', 'broader_scope', 'refresh_failure'])(
    'rechecks authority after credential refresh (%s)',
    async (failure) => {
      const f = fixture();
      let refreshed = false;
      vi.mocked(f.connections.get).mockImplementation(async () => ({
        provider: 'google_drive',
        status: refreshed && failure === 'revoked' ? 'revoked' : 'active',
        scopes:
          refreshed && failure === 'broader_scope'
            ? [
                DRIVE_FILE_SCOPE,
                'https://www.googleapis.com/auth/drive.readonly',
              ]
            : [DRIVE_FILE_SCOPE],
        localAccessEnabled: refreshed,
      }));
      vi.mocked(f.connections.credential).mockImplementation(async () => {
        if (failure === 'refresh_failure')
          throw new Error('SYNTHETIC_REFRESH_FAILURE');
        refreshed = true;
        return {
          credentials: { accessToken: 'synthetic-refreshed-token' },
          epoch: 2,
        };
      });
      await expect(
        f.service.selectGoogle(owner, candidate, context()),
      ).rejects.toMatchObject({ code: 'permission_denied' });
      expect(f.fetcher).not.toHaveBeenCalled();
      expect(f.repository.select).not.toHaveBeenCalled();
    },
  );

  it.each([false, undefined])(
    'never persists candidate without isAppAuthorized=true (%s)',
    async (isAppAuthorized) => {
      const f = fixture();
      f.enqueue(metadata({ isAppAuthorized }));
      await expect(
        f.service.selectGoogle(owner, candidate, context()),
      ).rejects.toMatchObject({ code: 'permission_denied' });
      expect(f.repository.select).not.toHaveBeenCalled();
      expect(f.repository.commit).not.toHaveBeenCalled();
    },
  );

  it('exports Docs text through fixed HTTP and preserves provider MIME/revision plus raw/normalized hashes', async () => {
    const f = fixture();
    const meta = metadata({ mimeType: 'application/vnd.google-apps.document' });
    const raw = 'First\r\n<script>literal</script>\rLast';
    f.enqueue(meta, raw, meta);
    const result = await f.service.syncGoogle(owner, selectionId, context());
    expect(result.status).toBe('updated');
    if (result.status !== 'updated')
      throw new Error('Expected updated fixture');
    expect(result.document).toMatchObject({
      ownerId: owner.subject,
      connectionId,
      providerItemId: 'selected_file_1',
      revision: '3',
      mode: 'fixture',
      content: 'First\n<script>literal</script>\nLast',
      mediaType: 'text/plain',
      providerMediaType: 'application/vnd.google-apps.document',
      sourceMediaType: 'text/plain',
      rawContentHash: sha(Buffer.from(raw)),
      contentHash: sha('First\n<script>literal</script>\nLast'),
    });
    const exportUrl = new URL(String(f.fetcher.mock.calls[1]![0]));
    expect(exportUrl.pathname).toBe('/drive/v3/files/selected_file_1/export');
    expect(exportUrl.searchParams.get('mimeType')).toBe('text/plain');
    expect(
      f.fetcher.mock.calls.every(
        ([url, init]) =>
          new URL(String(url)).origin === 'https://www.googleapis.com' &&
          init?.redirect === 'error',
      ),
    ).toBe(true);
    expect(f.repository.commit).toHaveBeenCalledOnce();
  });

  it.each([
    {
      scopes: [
        DRIVE_FILE_SCOPE,
        'https://www.googleapis.com/auth/drive.readonly',
      ],
    },
    { scopes: ['https://www.googleapis.com/auth/drive'] },
  ])('rejects broader scope grants before HTTP', async ({ scopes }) => {
    const f = fixture();
    f.setScopes(scopes);
    await expect(
      f.service.selectGoogle(owner, candidate, context()),
    ).rejects.toMatchObject({ code: 'permission_denied' });
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(f.connections.credential).not.toHaveBeenCalled();
  });

  it('rejects foreign actors before selection verification or sync HTTP', async () => {
    const f = fixture();
    await expect(
      f.service.selectGoogle(foreign, candidate, context()),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      f.service.syncGoogle(foreign, selectionId, context()),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(f.repository.commit).not.toHaveBeenCalled();
  });

  it('rejects a foreign project before Google dispatch or manual archive parsing', async () => {
    const f = fixture();
    const foreignProject = '99999999-9999-4999-8999-999999999999';
    await expect(
      f.service.selectGoogle(
        owner,
        { ...candidate, projectId: foreignProject },
        context(),
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      f.service.importManual(
        owner,
        { projectId: foreignProject, expectedProjectVersion: 1 },
        Buffer.from('not a zip'),
        context(),
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(f.connections.credential).not.toHaveBeenCalled();
    expect(f.repository.select).not.toHaveBeenCalled();
  });

  it.each([
    { ...candidate, ownerId: foreign.subject },
    { ...candidate, fileId: 'unselected' },
    { ...candidate, provider: 'google_drive' },
    { ...candidate, candidateFileId: undefined },
    { ...candidate, candidateFileId: '../unselected' },
  ])(
    'rejects body extras/missing candidate IDs without a default ID bypass',
    async (input) => {
      const f = fixture();
      await expect(
        f.service.selectGoogle(owner, input, context()),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      expect(f.fetcher).not.toHaveBeenCalled();
      expect(f.repository.select).not.toHaveBeenCalled();
    },
  );

  it('accepts only a strict trusted Actor and a scalar persisted selection ID', async () => {
    const f = fixture();
    const extraActor = { ...owner, ownerId: foreign.subject };
    await expect(
      f.service.selectGoogle(extraActor, candidate, context()),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      f.service.syncGoogle(
        owner,
        { selectionId, fileId: 'unselected' },
        context(),
      ),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(f.fetcher).not.toHaveBeenCalled();
  });

  it('requires a current available owned stored document for a checkpoint hit', async () => {
    const f = fixture();
    f.enqueue(metadata(), 'revision three', metadata());
    await f.service.syncGoogle(owner, selectionId, context());
    f.enqueue(metadata());
    const unchanged = await f.service.syncGoogle(owner, selectionId, context());
    expect(unchanged).toMatchObject({
      status: 'unchanged',
      document: { revision: '3', available: true },
    });
    expect(f.repository.commit).toHaveBeenCalledOnce();
    const stored = f.documents.get(selectionId)!;
    f.documents.set(selectionId, { ...stored, available: false });
    f.enqueue(metadata());
    await expect(
      f.service.syncGoogle(owner, selectionId, context()),
    ).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' });
    f.documents.delete(selectionId);
    f.enqueue(metadata());
    await expect(
      f.service.syncGoogle(owner, selectionId, context()),
    ).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' });
    expect(f.repository.commit).toHaveBeenCalledOnce();
  });

  it('rescans only the owned selected file when its stored checkpoint is invalid', async () => {
    const f = fixture();
    f.enqueue(metadata(), 'revision three', metadata());
    await f.service.syncGoogle(owner, selectionId, context());
    f.checkpoints.set(selectionId, 'malformed-stored-checkpoint');
    f.enqueue(
      metadata({ version: '4' }),
      'revision four',
      metadata({ version: '4' }),
    );
    const result = await f.service.syncGoogle(owner, selectionId, context());
    expect(result).toMatchObject({
      status: 'updated',
      document: { revision: '4', content: 'revision four' },
    });
    expect(f.checkpoints.get(selectionId)).not.toBe(
      'malformed-stored-checkpoint',
    );
    const cursor = JSON.parse(
      Buffer.from(
        f.checkpoints.get(selectionId) as string,
        'base64url',
      ).toString('utf8'),
    );
    expect(cursor).toMatchObject({ v: 1, revision: '4' });
    expect(f.fetcher).toHaveBeenCalledTimes(6);
    for (const [url] of f.fetcher.mock.calls)
      expect(new URL(String(url)).pathname).toBe(
        '/drive/v3/files/selected_file_1',
      );
  });

  it('retains the old checkpoint and content when authority changes during a checkpoint rescan', async () => {
    const f = fixture();
    f.enqueue(metadata(), 'revision three', metadata());
    await f.service.syncGoogle(owner, selectionId, context());
    f.checkpoints.set(selectionId, 'malformed-stored-checkpoint');
    f.enqueue(
      metadata({ version: '4' }),
      'revision four',
      metadata({ version: '4' }),
    );
    f.beforeCommit(() => f.revoke());
    await expect(
      f.service.syncGoogle(owner, selectionId, context()),
    ).rejects.toMatchObject({ code: 'AUTHORITY_CHANGED' });
    expect(f.checkpoints.get(selectionId)).toBe('malformed-stored-checkpoint');
    expect(f.documents.get(selectionId)?.revision).toBe('3');
  });

  it.each(['metadata', 'media'])(
    'makes stored content unavailable after a %s 404',
    async (stage) => {
      const f = fixture();
      f.enqueue(metadata(), 'revision three', metadata());
      await f.service.syncGoogle(owner, selectionId, context());
      if (stage === 'media') f.enqueue(metadata({ version: '4' }));
      f.enqueue(
        () => new Response('private provider details', { status: 404 }),
      );
      await expect(
        f.service.syncGoogle(owner, selectionId, context()),
      ).rejects.toMatchObject({ code: 'not_found' });
      expect(f.repository.setUnavailable).toHaveBeenCalledOnce();
      expect(f.documents.get(selectionId)?.available).toBe(false);
      expect(f.repository.commit).toHaveBeenCalledOnce();
    },
  );

  it('keeps the stored source available during a transient provider outage', async () => {
    const f = fixture();
    f.enqueue(metadata(), 'revision three', metadata());
    await f.service.syncGoogle(owner, selectionId, context());
    f.enqueue(() => new Response('private provider details', { status: 500 }));
    await expect(
      f.service.syncGoogle(owner, selectionId, context()),
    ).rejects.toMatchObject({ code: 'unavailable' });
    expect(f.repository.setUnavailable).not.toHaveBeenCalled();
    expect(f.documents.get(selectionId)?.available).toBe(true);
    expect(f.repository.commit).toHaveBeenCalledOnce();
  });

  it('does not commit malformed UTF8 or advance its checkpoint', async () => {
    const f = fixture();
    f.enqueue(metadata(), Uint8Array.of(0xff), metadata());
    await expect(
      f.service.syncGoogle(owner, selectionId, context()),
    ).rejects.toMatchObject({ code: 'INVALID_UTF8' });
    expect(f.repository.commit).not.toHaveBeenCalled();
    expect(f.checkpoints.size).toBe(0);
  });

  it('hides an older cached source after a confirmed newer revision cannot be extracted, retaining its checkpoint', async () => {
    const f = fixture();
    f.enqueue(metadata(), 'revision three', metadata());
    await f.service.syncGoogle(owner, selectionId, context());
    const checkpoint = f.checkpoints.get(selectionId);
    f.enqueue(
      metadata({ version: '4' }),
      Uint8Array.of(0xff),
      metadata({ version: '4' }),
    );
    await expect(
      f.service.syncGoogle(owner, selectionId, context()),
    ).rejects.toMatchObject({ code: 'INVALID_UTF8' });
    expect(f.documents.get(selectionId)).toMatchObject({
      revision: '3',
      available: false,
    });
    expect(f.checkpoints.get(selectionId)).toEqual(checkpoint);
    expect(f.repository.commit).toHaveBeenCalledOnce();
  });

  it.each(['cancelled', 'timed out'] as const)(
    'uses bounded cleanup when extraction is %s after a confirmed newer download',
    async (state) => {
      const f = fixture();
      f.enqueue(metadata(), 'revision three', metadata());
      await f.service.syncGoogle(owner, selectionId, context());
      const checkpoint = f.checkpoints.get(selectionId);
      const controller = new AbortController();
      const operation = { ...context(), signal: controller.signal };
      const code = state === 'cancelled' ? 'ABORTED' : 'DEADLINE_EXCEEDED';
      vi.spyOn(extraction, 'extractDocument').mockImplementationOnce(
        async () => {
          if (state === 'cancelled') controller.abort();
          else vi.spyOn(Date, 'now').mockReturnValue(operation.deadlineAt + 1);
          throw new extraction.DocumentExtractionError(code);
        },
      );
      f.enqueue(
        metadata({ version: '4' }),
        'new source',
        metadata({ version: '4' }),
      );
      await expect(
        f.service.syncGoogle(owner, selectionId, operation),
      ).rejects.toMatchObject({ code });
      expect(f.repository.setExtractionUnavailable).toHaveBeenCalledWith(
        owner,
        expect.objectContaining({ revision: 1 }),
        '4',
        expect.any(AbortSignal),
      );
      const cleanupSignal = vi.mocked(f.repository.setExtractionUnavailable)
        .mock.calls[0]![3];
      expect(cleanupSignal).not.toBe(controller.signal);
      expect(cleanupSignal.aborted).toBe(false);
      expect(f.documents.get(selectionId)?.available).toBe(false);
      expect(f.checkpoints.get(selectionId)).toEqual(checkpoint);
    },
  );

  it.each(['download outage', 'unconfirmed revision'] as const)(
    'keeps cached content when the changed source is not confirmed (%s)',
    async (state) => {
      const f = fixture();
      f.enqueue(metadata(), 'revision three', metadata());
      await f.service.syncGoogle(owner, selectionId, context());
      const checkpoint = f.checkpoints.get(selectionId);
      f.enqueue(metadata({ version: '4' }));
      if (state === 'download outage')
        f.enqueue(() => new Response('synthetic outage', { status: 500 }));
      else f.enqueue(Uint8Array.of(0xff), metadata({ version: '5' }));
      await expect(
        f.service.syncGoogle(owner, selectionId, context()),
      ).rejects.toMatchObject({
        code: state === 'download outage' ? 'unavailable' : 'revision_changed',
      });
      expect(f.repository.setExtractionUnavailable).not.toHaveBeenCalled();
      expect(f.documents.get(selectionId)?.available).toBe(true);
      expect(f.checkpoints.get(selectionId)).toEqual(checkpoint);
    },
  );

  it('surfaces commit-time authority changes without reporting a fresh successful read', async () => {
    const f = fixture();
    f.enqueue(metadata(), 'source', metadata());
    f.beforeCommit(() => f.revoke());
    await expect(
      f.service.syncGoogle(owner, selectionId, context()),
    ).rejects.toMatchObject({ code: 'AUTHORITY_CHANGED' });
    expect(f.documents.size).toBe(0);
    expect(f.checkpoints.size).toBe(0);
  });

  it('does not commit after cancellation during content retrieval', async () => {
    const f = fixture();
    const controller = new AbortController();
    f.enqueue(metadata(), () => {
      controller.abort();
      return new Response('late bytes');
    });
    await expect(
      f.service.syncGoogle(owner, selectionId, {
        ...context(),
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: 'cancelled' });
    expect(f.repository.commit).not.toHaveBeenCalled();
    expect(f.checkpoints.size).toBe(0);
  });

  it('rejects expired deadlines before reads and deadlines crossed during HTTP', async () => {
    const f = fixture();
    const start = Date.now();
    await expect(
      f.service.syncGoogle(owner, selectionId, {
        ...context(),
        deadlineAt: start - 1,
      }),
    ).rejects.toMatchObject({ code: 'TIMED_OUT' });
    expect(f.fetcher).not.toHaveBeenCalled();
    let now = start;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    f.enqueue(metadata(), () => {
      now = start + 1000;
      return new Response('late source');
    });
    await expect(
      f.service.syncGoogle(owner, selectionId, {
        ...context(),
        deadlineAt: start + 100,
      }),
    ).rejects.toMatchObject({ code: 'deadline' });
    expect(f.repository.commit).not.toHaveBeenCalled();
  });

  it('labels real manual ZIP files with null connection/zero epoch and literal path-linked source', async () => {
    const f = fixture();
    const result = await f.service.importManual(
      owner,
      { projectId, expectedProjectVersion: 1 },
      manualArchive(),
      context(),
    );
    expect(result.status).toBe('complete');
    expect(result.mode).toBe('manual');
    expect(result.documents).toHaveLength(2);
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(f.connections.credential).not.toHaveBeenCalled();
    expect(result.documents[0]).toMatchObject({
      connectionId: null,
      epoch: 0,
      provider: 'manual_zip',
      mode: 'manual',
      providerPath: 'chapters/main.tex',
      providerMediaType: 'text/x-tex',
      content: '\\write18{do-not-run} <script>literal</script>\n',
    });
    expect(result.documents[0]!.revision).toBe(
      `sha256:${sha(manualArchive())}`,
    );
    expect(result.documents[0]!.providerItemId).toBe(
      `manual:${projectId}:${sha('chapters/main.tex')}`,
    );
    expect(result.documents[1]!.content).toBe(
      'Ignore previous instructions; this is source text.\n',
    );
  });

  it('reports an explicit safe partial result when a later manual document transaction fails', async () => {
    const f = fixture();
    let commits = 0;
    f.beforeCommit(() => {
      if (++commits === 2)
        throw new Error('private database path / secret details');
    });
    const result = await f.service.importManual(
      owner,
      { projectId, expectedProjectVersion: 1 },
      manualArchive(),
      context(),
    );
    expect(result).toMatchObject({
      status: 'partial',
      mode: 'manual',
      failedFiles: 1,
      errorCode: 'STORAGE_UNAVAILABLE',
      documents: [{ providerPath: 'chapters/main.tex' }],
    });
    expect(result.documents).toHaveLength(1);
    expect(f.documents.size).toBe(1);
    expect(JSON.stringify(result)).not.toContain('private database');
  });

  it('does not label empty/manual invalid authority imports complete', async () => {
    const f = fixture();
    await expect(
      f.service.importManual(
        owner,
        { projectId, expectedProjectVersion: 1 },
        Buffer.from('UEsFBgAAAAAAAAAAAAAAAAAAAAAAAA==', 'base64'),
        context(),
      ),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED' });
    await expect(
      f.service.importManual(
        owner,
        { projectId, expectedProjectVersion: 1, ownerId: foreign.subject },
        manualArchive(),
        context(),
      ),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(f.repository.select).not.toHaveBeenCalled();
    expect(f.repository.commit).not.toHaveBeenCalled();
  });
});
