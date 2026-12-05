import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  CitationProjectError,
  MAX_UPLOAD_BYTES,
  documentSnapshotSchema,
  extractionPayloadSchema,
  hashExtraction,
  processingOutcomeSchema,
} from '../../src/citation-projects/contracts.js';
import type {
  CitationProject,
  ExtractionData,
  IntakeResult,
  SnapshotMetadata,
} from '../../src/citation-projects/contracts.js';
import type {
  CitationProjectRepository,
  PreparedImport,
} from '../../src/citation-projects/repository.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';

const actor = { subject: '10000000-0000-4000-8000-000000000001' };
const other = { subject: '10000000-0000-4000-8000-000000000002' };
const project: CitationProject = {
  id: '20000000-0000-4000-8000-000000000001',
  ownerId: actor.subject,
  documentId: '30000000-0000-4000-8000-000000000001',
  title: 'My draft',
  version: 1,
  activeSnapshotId: '40000000-0000-4000-8000-000000000001',
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:00:00Z',
};
const importId = '50000000-0000-4000-8000-000000000001';
const bytes = Buffer.from('%PDF-1.7\nSynthetic fixture data.');
const rawHash = createHash('sha256').update(bytes).digest('hex');
const snapshot: SnapshotMetadata = {
  id: project.activeSnapshotId!,
  importId,
  projectId: project.id,
  documentId: project.documentId,
  role: 'draft',
  rawHash,
  byteLength: bytes.byteLength,
  mediaType: 'application/pdf',
  filename: 'original.pdf',
  state: 'received',
  createdAt: project.createdAt,
  derivedHash: null,
  extractorVersion: null,
  limitations: [],
};
const receipt = {
  id: importId,
  projectId: project.id,
  documentId: project.documentId,
  snapshotId: snapshot.id,
  state: 'received' as const,
  createdAt: project.createdAt,
  updatedAt: project.updatedAt,
  errorCode: null,
};
const signal = () => new AbortController().signal;
function result(
  upload?: PreparedImport,
): Exclude<IntakeResult, { status: 'needs_target' }> {
  return {
    status: 'created',
    project: { ...project },
    snapshot: {
      ...snapshot,
      ...(upload
        ? {
            rawHash: upload.rawHash,
            byteLength: upload.byteLength,
            mediaType: upload.mediaType,
          }
        : {}),
    },
    receipt: { ...receipt },
  };
}
function harness() {
  const repository = {
    importFile: vi.fn<CitationProjectRepository['importFile']>(
      async (_owner, upload) => result(upload),
    ),
    list: vi.fn<CitationProjectRepository['list']>(async () => ({
      projects: [project],
    })),
    get: vi.fn<CitationProjectRepository['get']>(async () => ({
      project,
      snapshots: [snapshot],
    })),
    rename: vi.fn<CitationProjectRepository['rename']>(
      async (_owner, input) => ({
        ...project,
        title: input.title,
        version: input.expectedVersion + 1,
      }),
    ),
    delete: vi.fn<CitationProjectRepository['delete']>(async () => true),
    getImport: vi.fn<CitationProjectRepository['getImport']>(
      async () => receipt,
    ),
    getSnapshot: vi.fn<CitationProjectRepository['getSnapshot']>(async () => ({
      ...snapshot,
      extraction: null,
    })),
  } satisfies CitationProjectRepository;
  return { repository, service: createCitationProjectService(repository) };
}
const error = (code: string) =>
  expect.objectContaining({
    name: 'CitationProjectError',
    code,
    message: code,
  });

describe('owned citation project boundary', () => {
  it('hashes private bytes, auto-names without profile facts and delegates admission atomically', async () => {
    const { service, repository } = harness();
    const imported = await service.importFile(
      actor,
      { idempotencyKey: 'first', filename: 'draft.pdf' },
      bytes,
      signal(),
    );
    const [ownerId, prepared] = repository.importFile.mock.calls[0]!;
    expect(ownerId).toBe(actor.subject);
    expect(prepared).toMatchObject({
      title: 'draft',
      rawHash,
      mediaType: 'application/pdf',
      role: 'draft',
      byteLength: bytes.byteLength,
    });
    expect(prepared.bytes).not.toBe(bytes);
    expect(repository.list).not.toHaveBeenCalled();
    expect(repository.get).not.toHaveBeenCalled();
    expect(imported).toMatchObject({
      status: 'created',
      receipt: { state: 'received' },
    });
    expect(JSON.stringify(imported)).not.toContain('Synthetic fixture data');
    expect(Object.hasOwn(imported, 'bytes')).toBe(false);
  });

  it('keeps content identity across transport names/keys and returns historical reuse without changing newer active state', async () => {
    const { service, repository } = harness();
    await service.importFile(
      actor,
      { idempotencyKey: 'first', filename: 'draft.pdf' },
      bytes,
      signal(),
    );
    repository.importFile.mockResolvedValueOnce({
      ...result(),
      status: 'reused',
      project: {
        ...project,
        version: 3,
        activeSnapshotId: '40000000-0000-4000-8000-000000000003',
      },
    });
    const repeated = await service.importFile(
      actor,
      { idempotencyKey: 'different-key', filename: 'renamed.pdf' },
      bytes,
      signal(),
    );
    const prior = repository.importFile.mock.calls[0]![1],
      next = repository.importFile.mock.calls[1]![1];
    expect(next.rawHash).toBe(prior.rawHash);
    expect(next.requestHash).toBe(prior.requestHash);
    expect(repeated).toMatchObject({
      status: 'reused',
      receipt: { id: importId },
      snapshot: { id: snapshot.id },
      project: { version: 3 },
    });
    expect(repository.rename).not.toHaveBeenCalled();
  });

  it('binds target, new-project intent and explicit title into request identity', async () => {
    const { service, repository } = harness();
    await service.importFile(
      actor,
      {
        idempotencyKey: 'a',
        projectId: project.id,
        expectedVersion: 1,
        title: 'My title',
      },
      bytes,
      signal(),
    );
    await service.importFile(
      actor,
      { idempotencyKey: 'b', newProject: true, title: 'My title' },
      bytes,
      signal(),
    );
    await service.importFile(
      actor,
      { idempotencyKey: 'c', newProject: true, title: 'Other title' },
      bytes,
      signal(),
    );
    expect(
      new Set(
        repository.importFile.mock.calls.map((call) => call[1].requestHash),
      ).size,
    ).toBe(3);
    expect(repository.importFile.mock.calls[0]![1]).toMatchObject({
      projectId: project.id,
      expectedVersion: 1,
    });
  });

  it.each(['multiple_exact_matches', 'target_required'] as const)(
    'returns %s without a fallback project',
    async (reason) => {
      const { service, repository } = harness();
      repository.importFile.mockResolvedValueOnce({
        status: 'needs_target',
        reason,
        projects: [project],
      });
      expect(
        await service.importFile(
          actor,
          { idempotencyKey: 'choice' },
          bytes,
          signal(),
        ),
      ).toEqual({ status: 'needs_target', reason, projects: [project] });
      expect(repository.importFile).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    { ownerId: other.subject },
    { actor: other },
    { approved: true },
    { path: 'private.pdf' },
    { file_id: 'transport-file' },
    { download_url: 'https://example.org/private?token=secret' },
    { projectId: project.id, newProject: true },
    { expectedVersion: 1 },
  ])('rejects authority and contradictory input fields: %j', async (extra) => {
    const { service, repository } = harness();
    await expect(
      service.importFile(
        actor,
        { idempotencyKey: 'bad', ...extra },
        bytes,
        signal(),
      ),
    ).rejects.toEqual(error('INVALID_INPUT'));
    expect(repository.importFile).not.toHaveBeenCalled();
  });

  it('rejects invalid actors, unsupported/oversized bytes and deceptive MIME or URL names', async () => {
    const { service, repository } = harness();
    await expect(
      service.importFile(
        { subject: 'model-owner' },
        { idempotencyKey: 'bad' },
        bytes,
        signal(),
      ),
    ).rejects.toEqual(error('UNAUTHORIZED'));
    await expect(
      service.importFile(
        actor,
        { idempotencyKey: 'bad' },
        new Uint8Array(),
        signal(),
      ),
    ).rejects.toEqual(error('INVALID_INPUT'));
    await expect(
      service.importFile(
        actor,
        { idempotencyKey: 'bad' },
        new Uint8Array(MAX_UPLOAD_BYTES + 1),
        signal(),
      ),
    ).rejects.toEqual(error('UPLOAD_TOO_LARGE'));
    await expect(
      service.importFile(
        actor,
        { idempotencyKey: 'bad' },
        Buffer.from('not PDF'),
        signal(),
      ),
    ).rejects.toEqual(error('UNSUPPORTED_MEDIA_TYPE'));
    await expect(
      service.importFile(
        actor,
        { idempotencyKey: 'bad', mediaType: 'application/zip' },
        bytes,
        signal(),
      ),
    ).rejects.toEqual(error('UNSUPPORTED_MEDIA_TYPE'));
    await expect(
      service.importFile(
        actor,
        {
          idempotencyKey: 'bad',
          filename: 'https://example.org/file?token=secret',
        },
        bytes,
        signal(),
      ),
    ).rejects.toEqual(error('INVALID_INPUT'));
    expect(repository.importFile).not.toHaveBeenCalled();
  });

  it('recognizes ZIP magic before embedded PDF content', async () => {
    const { service, repository } = harness();
    await service.importFile(
      actor,
      {
        idempotencyKey: 'zip',
        mediaType: 'application/x-zip-compressed',
        filename: 'source.zip',
      },
      Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), bytes]),
      signal(),
    );
    expect(repository.importFile.mock.calls[0]![1]).toMatchObject({
      mediaType: 'application/zip',
      title: 'source',
    });
  });

  it('detaches bytes and returns promptly on cancellation even if an injected repository stalls', async () => {
    const { service, repository } = harness();
    const controller = new AbortController();
    let started!: () => void;
    const called = new Promise<void>((resolve) => {
      started = resolve;
    });
    repository.importFile.mockImplementationOnce(async () => {
      started();
      return new Promise(() => {});
    });
    const mutable = Buffer.from(bytes),
      pending = service.importFile(
        actor,
        { idempotencyKey: 'copy' },
        mutable,
        controller.signal,
      );
    await called;
    mutable.fill(0);
    expect(repository.importFile.mock.calls[0]![1].bytes).toEqual(
      Uint8Array.from(bytes),
    );
    controller.abort();
    await expect(pending).rejects.toEqual(error('CANCELLED'));
    await expect(
      service.importFile(
        actor,
        { idempotencyKey: 'stopped' },
        bytes,
        AbortSignal.abort(),
      ),
    ).rejects.toEqual(error('CANCELLED'));
  });

  it('preserves typed target/quota/idempotency errors and sanitizes storage failures', async () => {
    const { service, repository } = harness();
    for (const code of [
      'NOT_FOUND',
      'VERSION_CONFLICT',
      'IDEMPOTENCY_CONFLICT',
      'QUOTA_EXCEEDED',
    ] as const) {
      repository.importFile.mockRejectedValueOnce(
        new CitationProjectError(code),
      );
      await expect(
        service.importFile(
          actor,
          { idempotencyKey: 'same', projectId: project.id },
          bytes,
          signal(),
        ),
      ).rejects.toEqual(error(code));
    }
    repository.importFile.mockRejectedValueOnce(
      new Error('PRIVATE_CONNECTION_AND_TOKEN'),
    );
    await expect(
      service.importFile(actor, { idempotencyKey: 'storage' }, bytes, signal()),
    ).rejects.toEqual(error('STORAGE_UNAVAILABLE'));
  });

  it('scopes catalog, rename, deletion, receipt and snapshot reads to the injected actor', async () => {
    const { service, repository } = harness();
    expect((await service.list(actor, {}, signal())).projects).toEqual([
      project,
    ]);
    expect(
      (await service.get(actor, project.id, signal())).snapshots[0]!.importId,
    ).toBe(importId);
    expect((await service.getImport(actor, importId, signal())).id).toBe(
      importId,
    );
    expect(
      (await service.getSnapshot(actor, project.id, snapshot.id, signal()))
        .extraction,
    ).toBeNull();
    expect(
      (
        await service.rename(
          actor,
          { projectId: project.id, expectedVersion: 1, title: 'Renamed' },
          signal(),
        )
      ).title,
    ).toBe('Renamed');
    expect(
      await service.delete(
        actor,
        { projectId: project.id, expectedVersion: 2 },
        signal(),
      ),
    ).toEqual({ deleted: true });
    for (const method of [
      repository.list,
      repository.get,
      repository.getImport,
      repository.getSnapshot,
      repository.rename,
      repository.delete,
    ])
      expect(method.mock.calls[0]![0]).toBe(actor.subject);
    repository.get.mockResolvedValueOnce(undefined);
    await expect(service.get(other, project.id, signal())).rejects.toEqual(
      error('NOT_FOUND'),
    );
  });

  it('fails closed on foreign or raw-byte-bearing public repository outputs', async () => {
    const { service, repository } = harness();
    repository.list.mockResolvedValueOnce({
      projects: [{ ...project, ownerId: other.subject }],
    });
    await expect(service.list(actor, {}, signal())).rejects.toEqual(
      error('STORAGE_UNAVAILABLE'),
    );
    repository.importFile.mockResolvedValueOnce({
      ...result(),
      bytes,
    } as unknown as IntakeResult);
    await expect(
      service.importFile(actor, { idempotencyKey: 'leak' }, bytes, signal()),
    ).rejects.toEqual(error('STORAGE_UNAVAILABLE'));
  });
});

describe('immutable extraction provenance', () => {
  const extraction: ExtractionData = {
    rawHash,
    extractorVersion: 'fixture@1',
    extractorConfigHash: 'f'.repeat(64),
    format: 'pdf',
    text: 'First page.\n\nSecond page.',
    blocks: [
      { kind: 'page', page: 1, start: 0, end: 11 },
      { kind: 'page', page: 2, start: 13, end: 25 },
    ],
    limitations: [],
  };
  const payload = () => ({
    ...extraction,
    derivedHash: hashExtraction(extraction),
  });
  it('binds raw bytes, extractor config and physical locations without inventing approval', () => {
    expect(
      processingOutcomeSchema.safeParse({
        state: 'ready',
        extraction: payload(),
      }).success,
    ).toBe(true);
    const changed = {
      ...extraction,
      blocks: [
        { kind: 'page' as const, page: 3, start: 0, end: 11 },
        extraction.blocks[1]!,
      ],
    };
    expect(hashExtraction(changed)).not.toBe(hashExtraction(extraction));
    expect(
      extractionPayloadSchema.safeParse({
        ...payload(),
        blocks: changed.blocks,
      }).success,
    ).toBe(false);
    expect(
      processingOutcomeSchema.safeParse({
        state: 'ready',
        extraction: { ...payload(), approved: true },
      }).success,
    ).toBe(false);
  });
  it('rejects unlocated text, invalid pages/paths and dishonest complete/partial states', () => {
    const omitted = { ...extraction, blocks: [extraction.blocks[0]!] };
    expect(
      extractionPayloadSchema.safeParse({
        ...omitted,
        derivedHash: hashExtraction(omitted),
      }).success,
    ).toBe(false);
    const invalidPage = {
      ...extraction,
      blocks: [{ kind: 'page' as const, page: 51, start: 0, end: 25 }],
    };
    expect(
      extractionPayloadSchema.safeParse({
        ...invalidPage,
        derivedHash: hashExtraction(invalidPage),
      }).success,
    ).toBe(false);
    const invalidPath = {
      ...extraction,
      format: 'source_zip' as const,
      blocks: [
        { kind: 'file' as const, path: '../secret.tex', start: 0, end: 25 },
      ],
    };
    expect(
      extractionPayloadSchema.safeParse({
        ...invalidPath,
        derivedHash: hashExtraction(invalidPath),
      }).success,
    ).toBe(false);
    expect(
      processingOutcomeSchema.safeParse({
        state: 'partial',
        extraction: payload(),
      }).success,
    ).toBe(false);
    const partial = { ...extraction, limitations: ['PAGE_LIMIT'] };
    expect(
      processingOutcomeSchema.safeParse({
        state: 'ready',
        extraction: { ...partial, derivedHash: hashExtraction(partial) },
      }).success,
    ).toBe(false);
    expect(
      processingOutcomeSchema.safeParse({
        state: 'partial',
        extraction: { ...partial, derivedHash: hashExtraction(partial) },
      }).success,
    ).toBe(true);
  });
  it('bounds UTF-8 bytes and verifies snapshot/representation identity', () => {
    const oversized = {
      ...extraction,
      text: 'é'.repeat(70_000),
      blocks: [{ kind: 'page' as const, page: 1, start: 0, end: 70_000 }],
    };
    expect(
      extractionPayloadSchema.safeParse({
        ...oversized,
        derivedHash: hashExtraction(oversized),
      }).success,
    ).toBe(false);
    const source = {
      ...oversized,
      format: 'source_zip' as const,
      rootPath: 'main.tex',
      blocks: [
        { kind: 'file' as const, path: 'main.tex', start: 0, end: 70_000 },
      ],
    };
    expect(
      extractionPayloadSchema.safeParse({
        ...source,
        derivedHash: hashExtraction(source),
      }).success,
    ).toBe(true);
    const largeSource = {
      ...source,
      text: 'é'.repeat(530_000),
      blocks: [
        { kind: 'file' as const, path: 'main.tex', start: 0, end: 530_000 },
      ],
    };
    expect(
      extractionPayloadSchema.safeParse({
        ...largeSource,
        derivedHash: hashExtraction(largeSource),
      }).success,
    ).toBe(false);
    expect(
      documentSnapshotSchema.safeParse({
        ...snapshot,
        state: 'ready',
        derivedHash: payload().derivedHash,
        extractorVersion: extraction.extractorVersion,
        extraction: payload(),
      }).success,
    ).toBe(true);
    expect(
      documentSnapshotSchema.safeParse({
        ...snapshot,
        state: 'ready',
        extraction: payload(),
      }).success,
    ).toBe(false);
  });
});
