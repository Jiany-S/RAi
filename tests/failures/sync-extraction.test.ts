import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { createSyncHandler } from '../../src/sync/worker.js';
import { DocumentExtractionError } from '../../src/documents/extract.js';
import { DocumentError } from '../../src/documents/contracts.js';
import { GoogleDriveError } from '../../src/connectors/google-drive/index.js';

function fixture() {
  const payload = {
    attemptId: randomUUID(),
    ownerId: randomUUID(),
    connectionId: randomUUID(),
    selectionId: randomUUID(),
    epoch: 1,
    preferenceRevision: 1,
  };
  const leaseId = randomUUID();
  const repository = {
    claim: vi.fn(async () => ({ leaseId, selectionRevision: 2 })),
    cancel: vi.fn(async () => {}),
    finish: vi.fn(async () => true),
  };
  const credential = vi.fn(async () => ({
    credentials: { accessToken: 'synthetic-only-access' },
    epoch: 1,
  }));
  const syncGoogle = vi.fn(async () => {
    throw new DocumentExtractionError('INVALID_UTF8');
  });
  const handler = createSyncHandler({
    repository,
    connections: { credential },
    documents: { syncGoogle },
  });
  return { payload, leaseId, repository, credential, syncGoogle, handler };
}

it.each(['INVALID_UTF8', 'PDF_ENCRYPTED', 'SCANNED_OR_EMPTY'] as const)(
  'reports %s as partial without replaying a fenced attempt or cancelling consent',
  async (code) => {
    const f = fixture();
    f.syncGoogle.mockRejectedValue(new DocumentExtractionError(code));
    await f.handler(f.payload, new AbortController().signal);
    expect(f.repository.finish).toHaveBeenCalledExactlyOnceWith(
      f.payload,
      f.leaseId,
      'partial',
      'EXTRACTION_FAILED',
    );
    expect(f.repository.cancel).not.toHaveBeenCalled();
  },
);

it('keeps provider outages on their retry path', async () => {
  const f = fixture();
  f.syncGoogle.mockRejectedValue(new GoogleDriveError('unavailable'));
  await expect(
    f.handler(f.payload, new AbortController().signal),
  ).rejects.toThrow('SYNC_RETRY');
  expect(f.repository.finish).toHaveBeenCalledExactlyOnceWith(
    f.payload,
    f.leaseId,
    'retry',
    'PROVIDER_UNAVAILABLE',
  );
});

it('records cancelled extraction distinctly from partial success', async () => {
  const f = fixture();
  f.syncGoogle.mockRejectedValue(new DocumentExtractionError('ABORTED'));
  await f.handler(f.payload, new AbortController().signal);
  expect(f.repository.finish).toHaveBeenCalledExactlyOnceWith(
    f.payload,
    f.leaseId,
    'cancelled',
    'CANCELLED',
  );
  expect(f.repository.cancel).not.toHaveBeenCalled();
});

it('retains revocation as an authority cancellation rather than extraction recovery', async () => {
  const f = fixture();
  f.syncGoogle.mockRejectedValue(new GoogleDriveError('reconnect_required'));
  await f.handler(f.payload, new AbortController().signal);
  expect(f.repository.finish).toHaveBeenCalledExactlyOnceWith(
    f.payload,
    f.leaseId,
    'cancelled',
    'AUTHORITY_CHANGED',
  );
});

it.each(['CANCELLED', 'TIMED_OUT'] as const)(
  'does not replay a source attempt stopped with %s after revision fencing',
  async (code) => {
    const f = fixture();
    f.syncGoogle.mockRejectedValue(new DocumentError(code));
    await f.handler(f.payload, new AbortController().signal);
    expect(f.repository.finish).toHaveBeenCalledExactlyOnceWith(
      f.payload,
      f.leaseId,
      'cancelled',
      code,
    );
    expect(f.repository.cancel).not.toHaveBeenCalled();
  },
);
